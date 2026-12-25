const { expect } = require("chai");
const { loadFixture, time } = require("@nomicfoundation/hardhat-toolbox/network-helpers");
const {
  COOLDOWN,
  LOCK,
  deployFixture,
  smallLimitFixture,
  mintBarrel,
  mintCertifiedBarrel,
} = require("./fixtures");

// Alice et Bob ont chacun une caisse du meme fut, deverrouillee
async function swapFixture() {
  const base = await deployFixture();
  const { wine, producer, certifier, alice, bob } = base;

  const barrelId = await mintCertifiedBarrel(wine, producer, certifier);
  const tx = await wine.connect(producer).bottleBarrelToCases(barrelId);
  const receipt = await tx.wait();
  const caseIds = receipt.logs
    .map((log) => wine.interface.parseLog(log))
    .find((parsed) => parsed && parsed.name === "BarrelBottled").args.newTokenIds;

  await time.increase(LOCK);
  await wine.connect(producer).transferFrom(producer.address, alice.address, caseIds[0]);
  await time.increase(COOLDOWN);
  await wine.connect(producer).transferFrom(producer.address, bob.address, caseIds[1]);
  await time.increase(LOCK);

  return { ...base, aliceCase: caseIds[0], bobCase: caseIds[1], producerCase: caseIds[2] };
}

// Alice propose sa caisse contre celle de Bob
async function openSwapFixture() {
  const base = await swapFixture();
  await base.wine.connect(base.alice).proposeSwap(base.aliceCase, base.bobCase);
  return { ...base, swapId: 1n };
}

describe("WineNFT - échange direct", function () {
  describe("proposeSwap", function () {
    it("enregistre l'offre et émet SwapProposed", async function () {
      const { wine, alice, aliceCase, bobCase } = await loadFixture(swapFixture);

      await expect(wine.connect(alice).proposeSwap(aliceCase, bobCase))
        .to.emit(wine, "SwapProposed")
        .withArgs(1, alice.address, aliceCase, bobCase);

      const offer = await wine.getSwap(1);
      expect(offer.proposer).to.equal(alice.address);
      expect(offer.offeredTokenId).to.equal(aliceCase);
      expect(offer.requestedTokenId).to.equal(bobCase);
      expect(offer.open).to.be.true;
    });

    it("ne déplace aucun token et ne déclenche pas de cooldown", async function () {
      const { wine, alice, aliceCase, bobCase } = await loadFixture(swapFixture);
      const before = await wine.nextActionAt(alice.address);

      await wine.connect(alice).proposeSwap(aliceCase, bobCase);

      expect(await wine.ownerOf(aliceCase)).to.equal(alice.address);
      expect(await wine.nextActionAt(alice.address)).to.equal(before);
    });

    it("refuse de proposer un token qu'on n'a pas", async function () {
      const { wine, alice, bobCase, producerCase } = await loadFixture(swapFixture);
      await expect(wine.connect(alice).proposeSwap(producerCase, bobCase))
        .to.be.revertedWithCustomError(wine, "NotTokenOwner")
        .withArgs(producerCase, alice.address);
    });

    it("refuse de demander un de ses propres tokens", async function () {
      const { wine, producer, certifier, producerCase } = await loadFixture(swapFixture);
      const otherBarrel = await mintCertifiedBarrel(wine, producer, certifier);
      await expect(
        wine.connect(producer).proposeSwap(producerCase, otherBarrel)
      ).to.be.revertedWithCustomError(wine, "InvalidSwap");
    });

    it("refuse deux tokens de volumes différents", async function () {
      const { wine, producer, certifier, alice, aliceCase } = await loadFixture(swapFixture);
      const barrelId = await mintCertifiedBarrel(wine, producer, certifier);
      await expect(
        wine.connect(alice).proposeSwap(aliceCase, barrelId)
      ).to.be.revertedWithCustomError(wine, "VolumeMismatch");
    });

    it("refuse un token demandé qui n'est pas certifié", async function () {
      const { wine, producer, alice, aliceCase } = await loadFixture(swapFixture);
      const barrelId = await mintBarrel(wine, producer);
      await time.increase(COOLDOWN);
      const tx = await wine.connect(producer).bottleBarrelToCases(barrelId);
      const receipt = await tx.wait();
      const uncertifiedCase = receipt.logs
        .map((log) => wine.interface.parseLog(log))
        .find((parsed) => parsed && parsed.name === "BarrelBottled").args.newTokenIds[0];

      await expect(wine.connect(alice).proposeSwap(aliceCase, uncertifiedCase))
        .to.be.revertedWithCustomError(wine, "NotCertified")
        .withArgs(uncertifiedCase);
    });

    it("refuse d'offrir un token qui n'est pas certifié", async function () {
      const { wine, producer, aliceCase } = await loadFixture(swapFixture);
      const barrelId = await mintBarrel(wine, producer);
      await time.increase(COOLDOWN);
      const tx = await wine.connect(producer).bottleBarrelToCases(barrelId);
      const receipt = await tx.wait();
      const uncertifiedCase = receipt.logs
        .map((log) => wine.interface.parseLog(log))
        .find((parsed) => parsed && parsed.name === "BarrelBottled").args.newTokenIds[0];

      await expect(wine.connect(producer).proposeSwap(uncertifiedCase, aliceCase))
        .to.be.revertedWithCustomError(wine, "NotCertified")
        .withArgs(uncertifiedCase);
    });

    it("refuse un token demandé qui n'existe pas", async function () {
      const { wine, alice, aliceCase } = await loadFixture(swapFixture);
      await expect(
        wine.connect(alice).proposeSwap(aliceCase, 999)
      ).to.be.revertedWithCustomError(wine, "ERC721NonexistentToken");
    });
  });

  describe("acceptSwap", function () {
    it("échange les deux tokens et ferme l'offre", async function () {
      const { wine, alice, bob, aliceCase, bobCase, swapId } = await loadFixture(openSwapFixture);

      await expect(wine.connect(bob).acceptSwap(swapId)).to.emit(wine, "SwapAccepted").withArgs(swapId);

      expect(await wine.ownerOf(aliceCase)).to.equal(bob.address);
      expect(await wine.ownerOf(bobCase)).to.equal(alice.address);
      expect((await wine.getSwap(swapId)).open).to.be.false;
    });

    it("met à jour l'historique des deux tokens", async function () {
      const { wine, producer, alice, bob, aliceCase, bobCase, swapId } = await loadFixture(openSwapFixture);
      await wine.connect(bob).acceptSwap(swapId);

      expect((await wine.getWineInfo(aliceCase)).previousOwners).to.deep.equal([producer.address, alice.address]);
      expect((await wine.getWineInfo(bobCase)).previousOwners).to.deep.equal([producer.address, bob.address]);
    });

    it("ne change pas le volume détenu par chacun", async function () {
      const { wine, alice, bob, swapId } = await loadFixture(openSwapFixture);
      await wine.connect(bob).acceptSwap(swapId);

      expect(await wine.holdingOf(alice.address)).to.equal(900);
      expect(await wine.holdingOf(bob.address)).to.equal(900);
    });

    it("verrouille les tokens reçus et déclenche le cooldown des deux parties", async function () {
      const { wine, alice, bob, aliceCase, bobCase, swapId } = await loadFixture(openSwapFixture);
      await wine.connect(bob).acceptSwap(swapId);
      const now = await time.latest();

      expect(await wine.lockedUntil(aliceCase)).to.equal(now + LOCK);
      expect(await wine.lockedUntil(bobCase)).to.equal(now + LOCK);
      expect(await wine.nextActionAt(alice.address)).to.equal(now + COOLDOWN);
      expect(await wine.nextActionAt(bob.address)).to.equal(now + COOLDOWN);
    });

    it("refuse un compte qui n'a pas le token demandé", async function () {
      const { wine, producer, swapId } = await loadFixture(openSwapFixture);
      await expect(wine.connect(producer).acceptSwap(swapId))
        .to.be.revertedWithCustomError(wine, "NotSwapParty")
        .withArgs(swapId, producer.address);
    });

    it("refuse une offre déjà acceptée", async function () {
      const { wine, alice, bob, swapId } = await loadFixture(openSwapFixture);
      await wine.connect(bob).acceptSwap(swapId);
      await time.increase(LOCK);

      // Alice a maintenant le token demandé, mais l'offre est fermée
      await expect(wine.connect(alice).acceptSwap(swapId))
        .to.be.revertedWithCustomError(wine, "SwapNotOpen")
        .withArgs(swapId);
    });

    it("refuse une offre qui n'existe pas", async function () {
      const { wine, bob } = await loadFixture(openSwapFixture);
      await expect(wine.connect(bob).acceptSwap(42))
        .to.be.revertedWithCustomError(wine, "SwapNotOpen")
        .withArgs(42);
    });

    it("refuse si le proposeur n'a plus son token", async function () {
      const { wine, producer, alice, bob, aliceCase, swapId } = await loadFixture(openSwapFixture);
      await wine.connect(alice).transferFrom(alice.address, producer.address, aliceCase);
      await time.increase(COOLDOWN);

      await expect(wine.connect(bob).acceptSwap(swapId))
        .to.be.revertedWithCustomError(wine, "NotTokenOwner")
        .withArgs(aliceCase, alice.address);
    });

    it("refuse si un des tokens est encore verrouillé", async function () {
      const { wine, producer, alice, bob, aliceCase, producerCase } = await loadFixture(swapFixture);
      // Bob recoit une caisse toute neuve, verrouillee 10 minutes
      await wine.connect(producer).transferFrom(producer.address, bob.address, producerCase);
      await wine.connect(alice).proposeSwap(aliceCase, producerCase);
      await time.increase(COOLDOWN);

      await expect(wine.connect(bob).acceptSwap(1)).to.be.revertedWithCustomError(wine, "TokenLocked");
    });

    it("refuse si une des parties est en cooldown", async function () {
      const { wine, producer, alice, bob, producerCase, swapId } = await loadFixture(openSwapFixture);
      // Alice recoit une autre caisse juste avant l'acceptation
      await wine.connect(producer).transferFrom(producer.address, alice.address, producerCase);

      await expect(wine.connect(bob).acceptSwap(swapId))
        .to.be.revertedWithCustomError(wine, "CooldownActive")
        .withArgs(alice.address, (await time.latest()) + COOLDOWN);
    });
  });

  describe("cancelSwap", function () {
    it("ferme l'offre et émet SwapCancelled", async function () {
      const { wine, alice, swapId } = await loadFixture(openSwapFixture);
      await expect(wine.connect(alice).cancelSwap(swapId)).to.emit(wine, "SwapCancelled").withArgs(swapId);
      expect((await wine.getSwap(swapId)).open).to.be.false;
    });

    it("empêche d'accepter une offre annulée", async function () {
      const { wine, alice, bob, swapId } = await loadFixture(openSwapFixture);
      await wine.connect(alice).cancelSwap(swapId);
      await expect(wine.connect(bob).acceptSwap(swapId))
        .to.be.revertedWithCustomError(wine, "SwapNotOpen")
        .withArgs(swapId);
    });

    it("est réservé au proposeur", async function () {
      const { wine, bob, swapId } = await loadFixture(openSwapFixture);
      await expect(wine.connect(bob).cancelSwap(swapId))
        .to.be.revertedWithCustomError(wine, "NotSwapParty")
        .withArgs(swapId, bob.address);
    });

    it("refuse d'annuler deux fois", async function () {
      const { wine, alice, swapId } = await loadFixture(openSwapFixture);
      await wine.connect(alice).cancelSwap(swapId);
      await expect(wine.connect(alice).cancelSwap(swapId)).to.be.revertedWithCustomError(wine, "SwapNotOpen");
    });
  });

  describe("Limite de possession", function () {
    it("laisse échanger un compte qui est déjà à sa limite", async function () {
      const { wine, producer, certifier, alice, bob } = await loadFixture(smallLimitFixture);
      const first = await mintCertifiedBarrel(wine, producer, certifier);
      const second = await mintCertifiedBarrel(wine, producer, certifier);

      await wine.connect(producer).transferFrom(producer.address, alice.address, first);
      await time.increase(COOLDOWN);
      await wine.connect(producer).transferFrom(producer.address, bob.address, second);
      await time.increase(LOCK);

      await wine.connect(alice).proposeSwap(first, second);
      await wine.connect(bob).acceptSwap(1);

      expect(await wine.ownerOf(first)).to.equal(bob.address);
      expect(await wine.holdingOf(alice.address)).to.equal(22500);
      expect(await wine.holdingOf(bob.address)).to.equal(22500);
    });
  });
});
