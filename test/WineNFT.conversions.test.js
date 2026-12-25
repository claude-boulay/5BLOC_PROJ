const { expect } = require("chai");
const { ethers } = require("hardhat");
const { loadFixture, time } = require("@nomicfoundation/hardhat-toolbox/network-helpers");
const {
  COOLDOWN,
  LOCK,
  BARREL,
  CASE,
  BOTTLE,
  ROUGE,
  deployFixture,
  mintBarrel,
  mintCertifiedBarrel,
} = require("./fixtures");

// Recupere les arguments d'un event emis par une transaction
async function eventArgs(wine, tx, eventName) {
  const receipt = await tx.wait();
  const event = receipt.logs
    .map((log) => wine.interface.parseLog(log))
    .find((parsed) => parsed && parsed.name === eventName);
  return event.args;
}

async function certifiedBarrelFixture() {
  const base = await deployFixture();
  const barrelId = await mintCertifiedBarrel(base.wine, base.producer, base.certifier);
  return { ...base, barrelId };
}

// Fut deja converti en 25 caisses, cooldown du producteur passe
async function casesFixture() {
  const base = await certifiedBarrelFixture();
  const tx = await base.wine.connect(base.producer).bottleBarrelToCases(base.barrelId);
  const { newTokenIds } = await eventArgs(base.wine, tx, "BarrelBottled");
  await time.increase(COOLDOWN);
  return { ...base, caseIds: [...newTokenIds] };
}

// 12 bouteilles tirees d'un fut certifie
async function bottlesFixture() {
  const base = await certifiedBarrelFixture();
  const tx = await base.wine.connect(base.producer).bottleBarrelToBottles(base.barrelId, 12);
  const { newTokenIds } = await eventArgs(base.wine, tx, "BarrelBottled");
  await time.increase(COOLDOWN);
  return { ...base, bottleIds: [...newTokenIds] };
}

describe("WineNFT - conversions", function () {
  describe("bottleBarrelToCases", function () {
    it("remplace le fût par 25 caisses", async function () {
      const { wine, producer, barrelId } = await loadFixture(certifiedBarrelFixture);

      const tx = await wine.connect(producer).bottleBarrelToCases(barrelId);
      const { newTokenIds } = await eventArgs(wine, tx, "BarrelBottled");

      expect(newTokenIds.length).to.equal(25);
      await expect(wine.ownerOf(barrelId)).to.be.revertedWithCustomError(wine, "ERC721NonexistentToken");
      expect(await wine.balanceOf(producer.address)).to.equal(25);
      expect(await wine.holdingOf(producer.address)).to.equal(22500);
    });

    it("émet BarrelBottled avec le type Caisse", async function () {
      const { wine, producer, barrelId } = await loadFixture(certifiedBarrelFixture);
      await expect(wine.connect(producer).bottleBarrelToCases(barrelId))
        .to.emit(wine, "BarrelBottled")
        .withArgs(barrelId, CASE, (ids) => ids.length === 25);
    });

    it("donne aux caisses le vin, la certification et le lien vers le fût", async function () {
      const { wine, certifier, barrelId, caseIds } = await loadFixture(casesFixture);

      const info = await wine.getWineInfo(caseIds[0]);
      expect(info.tokenType).to.equal(CASE);
      expect(info.name).to.equal("Chateau Test 2015");
      expect(info.vintage).to.equal(2015);
      expect(info.certifiedBy).to.equal(certifier.address);
      expect(info.certificateCid).to.equal("bafyCertificatCid");
      expect(info.currentLocation).to.equal("Cave de Lyon");
      expect(info.parentTokenId).to.equal(barrelId);
      expect(await wine.tokenVolume(caseIds[0])).to.equal(900);
    });

    it("répartit la valeur du fût entre les caisses", async function () {
      const { wine, caseIds } = await loadFixture(casesFixture);
      let total = 0n;
      for (const id of caseIds) {
        total += (await wine.getWineInfo(id)).value;
      }
      expect(total).to.equal(1000);
      expect((await wine.getWineInfo(caseIds[1])).value).to.equal(40);
    });

    it("garde les infos du fût brûlé lisibles", async function () {
      const { wine, barrelId } = await loadFixture(casesFixture);
      expect((await wine.getWineInfo(barrelId)).tokenType).to.equal(BARREL);
    });

    it("fonctionne sur un fût encore verrouillé et verrouille les caisses", async function () {
      const { wine, producer, certifier } = await loadFixture(deployFixture);
      const barrelId = await mintBarrel(wine, producer);
      await wine.connect(certifier).certify(barrelId, "Cave", "bafy");

      const tx = await wine.connect(producer).bottleBarrelToCases(barrelId);
      const { newTokenIds } = await eventArgs(wine, tx, "BarrelBottled");
      expect(await wine.lockedUntil(newTokenIds[0])).to.equal((await time.latest()) + LOCK);
    });

    it("refuse un compte qui n'est pas producteur", async function () {
      const { wine, producer, alice, barrelId } = await loadFixture(certifiedBarrelFixture);
      await wine.connect(producer).transferFrom(producer.address, alice.address, barrelId);
      await time.increase(COOLDOWN);

      await expect(
        wine.connect(alice).bottleBarrelToCases(barrelId)
      ).to.be.revertedWithCustomError(wine, "AccessControlUnauthorizedAccount");
    });

    it("refuse un producteur qui n'est pas propriétaire du fût", async function () {
      const { wine, otherProducer, barrelId } = await loadFixture(certifiedBarrelFixture);
      await expect(wine.connect(otherProducer).bottleBarrelToCases(barrelId))
        .to.be.revertedWithCustomError(wine, "NotTokenOwner")
        .withArgs(barrelId, otherProducer.address);
    });

    it("refuse un token qui n'est pas un fût", async function () {
      const { wine, producer, caseIds } = await loadFixture(casesFixture);
      await expect(wine.connect(producer).bottleBarrelToCases(caseIds[0]))
        .to.be.revertedWithCustomError(wine, "InvalidTokenType")
        .withArgs(caseIds[0]);
    });

    it("refuse un fût déjà entamé", async function () {
      const { wine, producer, barrelId } = await loadFixture(certifiedBarrelFixture);
      await wine.connect(producer).bottleBarrelToBottles(barrelId, 1);
      await time.increase(COOLDOWN);

      await expect(
        wine.connect(producer).bottleBarrelToCases(barrelId)
      ).to.be.revertedWithCustomError(wine, "InvalidConversion");
    });

    it("déclenche le cooldown", async function () {
      const { wine, producer, certifier, barrelId } = await loadFixture(certifiedBarrelFixture);
      const otherBarrel = await mintCertifiedBarrel(wine, producer, certifier);
      await wine.connect(producer).bottleBarrelToCases(barrelId);

      await expect(
        wine.connect(producer).bottleBarrelToCases(otherBarrel)
      ).to.be.revertedWithCustomError(wine, "CooldownActive");
    });
  });

  describe("bottleBarrelToBottles", function () {
    it("tire des bouteilles et réduit le volume du fût", async function () {
      const { wine, producer, barrelId } = await loadFixture(certifiedBarrelFixture);

      const tx = await wine.connect(producer).bottleBarrelToBottles(barrelId, 25);
      const { newTokenIds } = await eventArgs(wine, tx, "BarrelBottled");

      expect(newTokenIds.length).to.equal(25);
      expect(await wine.ownerOf(barrelId)).to.equal(producer.address);
      expect(await wine.tokenVolume(barrelId)).to.equal(22500 - 25 * 75);
      expect(await wine.holdingOf(producer.address)).to.equal(22500);

      const bottle = await wine.getWineInfo(newTokenIds[0]);
      expect(bottle.tokenType).to.equal(BOTTLE);
      expect(bottle.parentTokenId).to.equal(barrelId);
      expect(await wine.tokenVolume(newTokenIds[0])).to.equal(75);
    });

    it("prend la valeur au prorata du volume tiré", async function () {
      const { wine, producer, barrelId } = await loadFixture(certifiedBarrelFixture);

      const tx = await wine.connect(producer).bottleBarrelToBottles(barrelId, 7);
      const { newTokenIds } = await eventArgs(wine, tx, "BarrelBottled");

      // 1000 * 525 / 22500 = 23, reparti en 5 + 6 x 3
      let bottlesValue = 0n;
      for (const id of newTokenIds) {
        bottlesValue += (await wine.getWineInfo(id)).value;
      }
      expect(bottlesValue).to.equal(23);
      expect((await wine.getWineInfo(newTokenIds[0])).value).to.equal(5);
      expect((await wine.getWineInfo(newTokenIds[1])).value).to.equal(3);
      expect((await wine.getWineInfo(barrelId)).value).to.equal(977);
    });

    it("brûle le fût quand il est vide, en plusieurs transactions", async function () {
      const { wine, producer, barrelId } = await loadFixture(certifiedBarrelFixture);

      // 11 x 25 + 20 = 295 bouteilles, il en reste 5
      for (let i = 0; i < 11; i++) {
        await wine.connect(producer).bottleBarrelToBottles(barrelId, 25);
        await time.increase(COOLDOWN);
      }
      await wine.connect(producer).bottleBarrelToBottles(barrelId, 20);
      await time.increase(COOLDOWN);
      expect(await wine.tokenVolume(barrelId)).to.equal(5 * 75);

      await expect(
        wine.connect(producer).bottleBarrelToBottles(barrelId, 6)
      ).to.be.revertedWithCustomError(wine, "InvalidConversion");

      await wine.connect(producer).bottleBarrelToBottles(barrelId, 5);

      await expect(wine.ownerOf(barrelId)).to.be.revertedWithCustomError(wine, "ERC721NonexistentToken");
      expect(await wine.tokenVolume(barrelId)).to.equal(0);
      expect(await wine.balanceOf(producer.address)).to.equal(300);
      expect(await wine.holdingOf(producer.address)).to.equal(22500);
      expect((await wine.getWineInfo(barrelId)).value).to.equal(0);
    });

    it("refuse 0 bouteille ou plus que le maximum par appel", async function () {
      const { wine, producer, barrelId } = await loadFixture(certifiedBarrelFixture);
      const max = await wine.MAX_BOTTLES_PER_CALL();

      await expect(
        wine.connect(producer).bottleBarrelToBottles(barrelId, 0)
      ).to.be.revertedWithCustomError(wine, "InvalidConversion");
      await expect(
        wine.connect(producer).bottleBarrelToBottles(barrelId, max + 1n)
      ).to.be.revertedWithCustomError(wine, "InvalidConversion");
    });

    it("déclenche le cooldown entre deux tirages", async function () {
      const { wine, producer, barrelId } = await loadFixture(certifiedBarrelFixture);
      await wine.connect(producer).bottleBarrelToBottles(barrelId, 10);

      await expect(
        wine.connect(producer).bottleBarrelToBottles(barrelId, 10)
      ).to.be.revertedWithCustomError(wine, "CooldownActive");
    });

    it("refuse un token qui n'est pas un fût", async function () {
      const { wine, producer, caseIds } = await loadFixture(casesFixture);
      await expect(
        wine.connect(producer).bottleBarrelToBottles(caseIds[0], 1)
      ).to.be.revertedWithCustomError(wine, "InvalidTokenType");
    });

    it("refuse un compte qui n'est pas producteur", async function () {
      const { wine, producer, alice, barrelId } = await loadFixture(certifiedBarrelFixture);
      await wine.connect(producer).transferFrom(producer.address, alice.address, barrelId);
      await time.increase(COOLDOWN);

      await expect(
        wine.connect(alice).bottleBarrelToBottles(barrelId, 1)
      ).to.be.revertedWithCustomError(wine, "AccessControlUnauthorizedAccount");
    });

    it("refuse un producteur qui n'est pas propriétaire", async function () {
      const { wine, otherProducer, barrelId } = await loadFixture(certifiedBarrelFixture);
      await expect(
        wine.connect(otherProducer).bottleBarrelToBottles(barrelId, 1)
      ).to.be.revertedWithCustomError(wine, "NotTokenOwner");
    });

    it("compte le volume restant d'un fût entamé chez son acheteur", async function () {
      const { wine, producer, alice, barrelId } = await loadFixture(certifiedBarrelFixture);
      await wine.connect(producer).bottleBarrelToBottles(barrelId, 25);
      await time.increase(LOCK);

      await wine.connect(producer).transferFrom(producer.address, alice.address, barrelId);
      expect(await wine.holdingOf(alice.address)).to.equal(22500 - 25 * 75);
    });
  });

  describe("splitCase", function () {
    it("remplace la caisse par 12 bouteilles liées au fût", async function () {
      const { wine, producer, barrelId, caseIds } = await loadFixture(casesFixture);
      const caseId = caseIds[0];

      const tx = await wine.connect(producer).splitCase(caseId);
      const { bottleIds } = await eventArgs(wine, tx, "CaseSplit");

      expect(bottleIds.length).to.equal(12);
      await expect(wine.ownerOf(caseId)).to.be.revertedWithCustomError(wine, "ERC721NonexistentToken");
      expect(await wine.holdingOf(producer.address)).to.equal(22500);

      const bottle = await wine.getWineInfo(bottleIds[0]);
      expect(bottle.tokenType).to.equal(BOTTLE);
      expect(bottle.parentTokenId).to.equal(barrelId);
    });

    it("répartit la valeur de la caisse", async function () {
      const { wine, producer, caseIds } = await loadFixture(casesFixture);
      const tx = await wine.connect(producer).splitCase(caseIds[0]);
      const { bottleIds } = await eventArgs(wine, tx, "CaseSplit");

      // 40 / 12 = 3, reste 4 sur la premiere bouteille
      expect((await wine.getWineInfo(bottleIds[0])).value).to.equal(7);
      expect((await wine.getWineInfo(bottleIds[1])).value).to.equal(3);
    });

    it("donne aux bouteilles la localisation actuelle de la caisse", async function () {
      const { wine, producer, certifier, caseIds } = await loadFixture(casesFixture);
      await wine.connect(certifier).setLocation(caseIds[0], "Cave de Paris");

      const tx = await wine.connect(producer).splitCase(caseIds[0]);
      const { bottleIds } = await eventArgs(wine, tx, "CaseSplit");
      expect((await wine.getWineInfo(bottleIds[0])).currentLocation).to.equal("Cave de Paris");
    });

    it("peut être fait par un acheteur", async function () {
      const { wine, producer, alice, caseIds } = await loadFixture(casesFixture);
      await time.increase(LOCK);
      await wine.connect(producer).transferFrom(producer.address, alice.address, caseIds[0]);
      await time.increase(COOLDOWN);

      await wine.connect(alice).splitCase(caseIds[0]);
      expect(await wine.balanceOf(alice.address)).to.equal(12);
      expect(await wine.holdingOf(alice.address)).to.equal(900);
    });

    it("refuse un token qui n'est pas une caisse", async function () {
      const { wine, producer, barrelId } = await loadFixture(certifiedBarrelFixture);
      await expect(wine.connect(producer).splitCase(barrelId))
        .to.be.revertedWithCustomError(wine, "InvalidTokenType")
        .withArgs(barrelId);
    });

    it("refuse un compte qui n'est pas propriétaire", async function () {
      const { wine, alice, caseIds } = await loadFixture(casesFixture);
      await expect(wine.connect(alice).splitCase(caseIds[0]))
        .to.be.revertedWithCustomError(wine, "NotTokenOwner")
        .withArgs(caseIds[0], alice.address);
    });
  });

  describe("groupBottles", function () {
    it("regroupe 12 bouteilles en une caisse", async function () {
      const { wine, producer, certifier, barrelId, bottleIds } = await loadFixture(bottlesFixture);

      const tx = await wine.connect(producer).groupBottles(bottleIds);
      const { caseId } = await eventArgs(wine, tx, "BottlesGrouped");

      const info = await wine.getWineInfo(caseId);
      expect(info.tokenType).to.equal(CASE);
      expect(info.parentTokenId).to.equal(barrelId);
      expect(info.certifiedBy).to.equal(certifier.address);
      expect(await wine.tokenVolume(caseId)).to.equal(900);
      expect(await wine.ownerOf(caseId)).to.equal(producer.address);
      await expect(wine.ownerOf(bottleIds[0])).to.be.revertedWithCustomError(wine, "ERC721NonexistentToken");
      expect(await wine.holdingOf(producer.address)).to.equal(22500);
    });

    it("additionne la valeur des bouteilles", async function () {
      const { wine, producer, bottleIds } = await loadFixture(bottlesFixture);
      let expected = 0n;
      for (const id of bottleIds) {
        expected += (await wine.getWineInfo(id)).value;
      }

      const tx = await wine.connect(producer).groupBottles(bottleIds);
      const { caseId } = await eventArgs(wine, tx, "BottlesGrouped");
      expect((await wine.getWineInfo(caseId)).value).to.equal(expected);
    });

    it("accepte des bouteilles de fûts différents et met parentTokenId à 0", async function () {
      const { wine, producer, certifier, bottleIds } = await loadFixture(bottlesFixture);
      const otherBarrel = await mintCertifiedBarrel(wine, producer, certifier);
      const tx = await wine.connect(producer).bottleBarrelToBottles(otherBarrel, 1);
      const { newTokenIds } = await eventArgs(wine, tx, "BarrelBottled");
      await time.increase(COOLDOWN);

      const mixed = [...bottleIds.slice(0, 11), newTokenIds[0]];
      const groupTx = await wine.connect(producer).groupBottles(mixed);
      const { caseId } = await eventArgs(wine, groupTx, "BottlesGrouped");
      expect((await wine.getWineInfo(caseId)).parentTokenId).to.equal(0);
    });

    it("refuse des bouteilles d'un autre vin", async function () {
      const { wine, producer, certifier, bottleIds } = await loadFixture(bottlesFixture);
      const otherBarrel = await mintBarrel(wine, producer, "Autre Chateau 2015");
      await wine.connect(certifier).certify(otherBarrel, "Cave", "bafy");
      const tx = await wine.connect(producer).bottleBarrelToBottles(otherBarrel, 1);
      const { newTokenIds } = await eventArgs(wine, tx, "BarrelBottled");
      await time.increase(COOLDOWN);

      await expect(
        wine.connect(producer).groupBottles([...bottleIds.slice(0, 11), newTokenIds[0]])
      ).to.be.revertedWithCustomError(wine, "InvalidConversion");
    });

    it("refuse des bouteilles d'un autre millésime", async function () {
      const { wine, producer, bottleIds } = await loadFixture(bottlesFixture);
      const mintTx = await wine
        .connect(producer)
        .mintBarrel("Chateau Test 2015", 1000, ROUGE, 2016, "Pauillac, Bordeaux, France", "bafyMetadataCid");
      const { tokenId } = await eventArgs(wine, mintTx, "BarrelMinted");
      const tx = await wine.connect(producer).bottleBarrelToBottles(tokenId, 1);
      const { newTokenIds } = await eventArgs(wine, tx, "BarrelBottled");
      await time.increase(COOLDOWN);

      await expect(
        wine.connect(producer).groupBottles([...bottleIds.slice(0, 11), newTokenIds[0]])
      ).to.be.revertedWithCustomError(wine, "InvalidConversion");
    });

    it("refuse un nombre de bouteilles différent de 12", async function () {
      const { wine, producer, bottleIds } = await loadFixture(bottlesFixture);
      await expect(
        wine.connect(producer).groupBottles(bottleIds.slice(0, 11))
      ).to.be.revertedWithCustomError(wine, "InvalidConversion");
    });

    it("refuse la même bouteille passée plusieurs fois", async function () {
      const { wine, producer, bottleIds } = await loadFixture(bottlesFixture);
      await expect(
        wine.connect(producer).groupBottles(Array(12).fill(bottleIds[0]))
      ).to.be.revertedWithCustomError(wine, "ERC721NonexistentToken");
    });

    it("refuse un token qui n'est pas une bouteille", async function () {
      const { wine, producer, barrelId, bottleIds } = await loadFixture(bottlesFixture);
      await expect(
        wine.connect(producer).groupBottles([barrelId, ...bottleIds.slice(0, 11)])
      ).to.be.revertedWithCustomError(wine, "InvalidTokenType");
    });

    it("refuse des bouteilles qui ne sont pas à l'appelant", async function () {
      const { wine, alice, bottleIds } = await loadFixture(bottlesFixture);
      await expect(wine.connect(alice).groupBottles(bottleIds))
        .to.be.revertedWithCustomError(wine, "NotTokenOwner")
        .withArgs(bottleIds[0], alice.address);
    });

    it("ne certifie pas la caisse si une bouteille ne l'est pas", async function () {
      const { wine, producer, bottleIds } = await loadFixture(bottlesFixture);
      const uncertified = await mintBarrel(wine, producer);
      const tx = await wine.connect(producer).bottleBarrelToBottles(uncertified, 1);
      const { newTokenIds } = await eventArgs(wine, tx, "BarrelBottled");
      await time.increase(COOLDOWN);

      const groupTx = await wine.connect(producer).groupBottles([...bottleIds.slice(0, 11), newTokenIds[0]]);
      const { caseId } = await eventArgs(wine, groupTx, "BottlesGrouped");

      const info = await wine.getWineInfo(caseId);
      expect(info.certifiedBy).to.equal(ethers.ZeroAddress);
      expect(info.certificateCid).to.equal("");
    });

    it("déclenche le cooldown", async function () {
      const { wine, producer, barrelId, bottleIds } = await loadFixture(bottlesFixture);
      await wine.connect(producer).groupBottles(bottleIds);

      await expect(
        wine.connect(producer).bottleBarrelToBottles(barrelId, 1)
      ).to.be.revertedWithCustomError(wine, "CooldownActive");
    });

    it("permet à un acheteur de reformer sa caisse", async function () {
      const { wine, producer, alice, caseIds } = await loadFixture(casesFixture);
      await time.increase(LOCK);
      await wine.connect(producer).transferFrom(producer.address, alice.address, caseIds[0]);
      await time.increase(COOLDOWN);

      const tx = await wine.connect(alice).splitCase(caseIds[0]);
      const { bottleIds } = await eventArgs(wine, tx, "CaseSplit");
      await time.increase(COOLDOWN);

      await wine.connect(alice).groupBottles([...bottleIds]);
      expect(await wine.balanceOf(alice.address)).to.equal(1);
      expect(await wine.holdingOf(alice.address)).to.equal(900);
    });
  });
});
