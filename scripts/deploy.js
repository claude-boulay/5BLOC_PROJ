// Déploie WineNFT et écrit l'adresse et l'ABI dans deployments/<réseau>.json pour le front.
// Usage : npx hardhat run scripts/deploy.js --network localhost|sepolia
// Les paramètres peuvent être changés avec COOLDOWN, LOCK et HOLDING_LIMIT dans le .env.
const fs = require("fs");
const path = require("path");
const hre = require("hardhat");

const COOLDOWN = Number(process.env.COOLDOWN || 30); // secondes
const LOCK = Number(process.env.LOCK || 10 * 60); // secondes
const HOLDING_LIMIT = Number(process.env.HOLDING_LIMIT || 175000); // centilitres (1750 L)

async function main() {
  const [deployer] = await hre.ethers.getSigners();
  console.log(`Déploiement sur ${hre.network.name} avec ${deployer.address}`);

  const WineNFT = await hre.ethers.getContractFactory("WineNFT");
  const wine = await WineNFT.deploy(COOLDOWN, LOCK, HOLDING_LIMIT);
  await wine.waitForDeployment();
  const receipt = await wine.deploymentTransaction().wait();

  const address = await wine.getAddress();
  console.log(`WineNFT déployé à ${address}`);
  console.log(`cooldown ${COOLDOWN} s, lock ${LOCK} s, limite ${HOLDING_LIMIT} cl`);

  if (hre.network.name === "hardhat") {
    console.log("Réseau éphémère : pas de fichier de déploiement écrit.");
    return;
  }

  const { chainId } = await hre.ethers.provider.getNetwork();
  const artifact = await hre.artifacts.readArtifact("WineNFT");
  const deployment = {
    network: hre.network.name,
    chainId: Number(chainId),
    address,
    deployer: deployer.address,
    blockNumber: receipt.blockNumber,
    params: { cooldown: COOLDOWN, lock: LOCK, holdingLimit: HOLDING_LIMIT },
    abi: artifact.abi,
  };

  const folder = path.join(__dirname, "..", "deployments");
  fs.mkdirSync(folder, { recursive: true });
  const file = path.join(folder, `${hre.network.name}.json`);
  fs.writeFileSync(file, JSON.stringify(deployment, null, 2) + "\n");
  console.log(`Déploiement enregistré dans ${path.relative(process.cwd(), file)}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
