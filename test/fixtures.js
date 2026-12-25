const { ethers } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-toolbox/network-helpers");

// Valeurs par defaut du cas d'usage
const COOLDOWN = 30;
const LOCK = 10 * 60;
const HOLDING_LIMIT = 175000; // 1750 L en centilitres

const BARREL = 0;
const CASE = 1;
const BOTTLE = 2;

const ROUGE = 0;

async function deployWine(holdingLimit = HOLDING_LIMIT) {
  const [admin, producer, otherProducer, certifier, alice, bob] = await ethers.getSigners();

  const WineNFT = await ethers.getContractFactory("WineNFT");
  const wine = await WineNFT.deploy(COOLDOWN, LOCK, holdingLimit);

  const producerRole = await wine.PRODUCER_ROLE();
  await wine.grantRole(producerRole, producer.address);
  await wine.grantRole(producerRole, otherProducer.address);
  await wine.grantRole(await wine.CERTIFIER_ROLE(), certifier.address);

  return { wine, admin, producer, otherProducer, certifier, alice, bob };
}

// Cree un fut et renvoie son id
async function mintBarrel(wine, producer, name = "Chateau Test 2015") {
  const tx = await wine
    .connect(producer)
    .mintBarrel(name, 1000, ROUGE, 2015, "Pauillac, Bordeaux, France", "bafyMetadataCid");
  const receipt = await tx.wait();
  const event = receipt.logs
    .map((log) => wine.interface.parseLog(log))
    .find((parsed) => parsed && parsed.name === "BarrelMinted");
  return event.args.tokenId;
}

// Fut certifie dont le lock de creation est passe, pret a etre transfere
async function mintCertifiedBarrel(wine, producer, certifier) {
  const tokenId = await mintBarrel(wine, producer);
  await wine.connect(certifier).certify(tokenId, "Cave de Lyon", "bafyCertificatCid");
  await time.increase(LOCK);
  return tokenId;
}

async function deployFixture() {
  return deployWine();
}

// Limite reduite a un seul fut pour tester le depassement sans multiplier les tokens
async function smallLimitFixture() {
  return deployWine(22500);
}

module.exports = {
  COOLDOWN,
  LOCK,
  HOLDING_LIMIT,
  BARREL,
  CASE,
  BOTTLE,
  ROUGE,
  deployFixture,
  smallLimitFixture,
  mintBarrel,
  mintCertifiedBarrel,
};
