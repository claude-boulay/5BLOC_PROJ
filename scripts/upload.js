// Envoie les certificats et les métadonnées des vins de démo sur IPFS.
// Usage : node scripts/upload.js            -> envoi sur Pinata, écrit ipfs/cids.json
//         node scripts/upload.js --dry-run  -> affiche les métadonnées sans rien envoyer
const fs = require("fs");
const path = require("path");
const { uploadFile, uploadJson } = require("./ipfs");

const IPFS_DIR = path.join(__dirname, "..", "ipfs");
const CIDS_FILE = path.join(IPFS_DIR, "cids.json");

// Le JSON décrit le vin, pas le format : les caisses et les bouteilles
// réutilisent le CID de leur fût. Le type, la valeur, l'historique, la
// localisation et le certificat se lisent dans le contrat (getWineInfo).
function buildMetadata(wine) {
  return {
    name: wine.name,
    description: wine.description,
    wineType: wine.wineType,
    vintage: wine.vintage,
    origin: wine.origin,
    grapes: wine.grapes,
    attributes: [
      { trait_type: "Type de vin", value: wine.wineType },
      { trait_type: "Millésime", value: wine.vintage },
      { trait_type: "Origine", value: wine.origin },
      { trait_type: "Cépages", value: wine.grapes.join(", ") },
    ],
  };
}

async function main() {
  const dryRun = process.argv.includes("--dry-run");
  const wines = JSON.parse(fs.readFileSync(path.join(IPFS_DIR, "wines.json"), "utf8"));

  if (dryRun) {
    for (const wine of wines) {
      console.log(JSON.stringify(buildMetadata(wine), null, 2));
    }
    return;
  }

  const cids = {};
  for (const wine of wines) {
    const certificateCid = await uploadFile(path.join(IPFS_DIR, wine.certificate));
    const metadataCid = await uploadJson(buildMetadata(wine), `${wine.id}.json`);
    cids[wine.id] = { metadataCid, certificateCid };
    console.log(`${wine.id} : métadonnées ${metadataCid}, certificat ${certificateCid}`);
  }

  fs.writeFileSync(CIDS_FILE, JSON.stringify(cids, null, 2) + "\n");
  console.log(`CID enregistrés dans ${path.relative(process.cwd(), CIDS_FILE)}`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
