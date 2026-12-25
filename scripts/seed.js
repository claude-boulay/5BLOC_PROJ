// Donne les rôles puis crée et certifie un fût par vin de ipfs/wines.json.
// Usage : npx hardhat run scripts/seed.js --network localhost|sepolia
// A lancer après deploy.js (et après upload.js pour avoir les vrais CID).
const fs = require("fs");
const path = require("path");
const hre = require("hardhat");

const ROOT = path.join(__dirname, "..");
const WINE_TYPES = { Rouge: 0, Blanc: 1, "Rosé": 2 };

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

async function grantIfMissing(contract, role, account, label) {
  if (await contract.hasRole(role, account)) return;
  await (await contract.grantRole(role, account)).wait();
  console.log(`Rôle ${label} donné à ${account}`);
}

async function main() {
  const network = hre.network.name;
  const deploymentFile = path.join(ROOT, "deployments", `${network}.json`);
  if (!fs.existsSync(deploymentFile)) {
    throw new Error(`Pas de déploiement pour ${network}, lancez d'abord scripts/deploy.js`);
  }
  const deployment = readJson(deploymentFile);

  // En local on a 20 comptes. Sur Sepolia il n'y a que celui du .env,
  // qui prend alors les deux rôles.
  const [deployer, localProducer, localCertifier] = await hre.ethers.getSigners();
  const producer = localProducer || deployer;
  const certifier = localCertifier || deployer;

  const wine = await hre.ethers.getContractAt("WineNFT", deployment.address, deployer);
  await grantIfMissing(wine, await wine.PRODUCER_ROLE(), producer.address, "producteur");
  await grantIfMissing(wine, await wine.CERTIFIER_ROLE(), certifier.address, "certificateur");

  const wines = readJson(path.join(ROOT, "ipfs", "wines.json"));
  const cidsFile = path.join(ROOT, "ipfs", "cids.json");
  const cids = fs.existsSync(cidsFile) ? readJson(cidsFile) : {};

  for (const item of wines) {
    let cid = cids[item.id];
    if (!cid) {
      if (network !== "localhost") {
        throw new Error(`Pas de CID pour ${item.id}, lancez d'abord node scripts/upload.js`);
      }
      // en local on peut tester sans Pinata
      console.warn(`Pas de CID pour ${item.id}, valeurs factices utilisées`);
      cid = { metadataCid: `demo-${item.id}`, certificateCid: `demo-certificat-${item.id}` };
    }

    const mintTx = await wine
      .connect(producer)
      .mintBarrel(item.name, item.value, WINE_TYPES[item.wineType], item.vintage, item.origin, cid.metadataCid);
    const receipt = await mintTx.wait();
    const minted = receipt.logs
      .map((log) => wine.interface.parseLog(log))
      .find((parsed) => parsed && parsed.name === "BarrelMinted");
    const tokenId = minted.args.tokenId;

    await (await wine.connect(certifier).certify(tokenId, item.location, cid.certificateCid)).wait();
    console.log(`Fût #${tokenId} créé et certifié : ${item.name}`);
  }

  console.log(`Producteur : ${producer.address}`);
  console.log(`Certificateur : ${certifier.address}`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
