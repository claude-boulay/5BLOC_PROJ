import { isAddress } from "ethers";
import { state } from "./state.js";
import { $, showToast } from "./ui.js";
import { sendTransaction } from "./transactions.js";
import { showToken } from "./tokenDetails.js";
import { toggleBottle } from "./tokens.js";

// Boutons des cartes de tokens et des offres d'échange (attribut data-action)
export async function handleAction(button) {
  const { contract, account } = state.wallet;
  const action = button.dataset.action;
  const id = BigInt(button.dataset.id);
  const card = button.closest(".token");
  const inputValue = (name) => card?.querySelector(`[name="${name}"]`)?.value.trim() ?? "";

  switch (action) {
    case "details":
      $("verify-id").value = id.toString();
      $("verify").scrollIntoView({ behavior: "smooth" });
      await showToken(id);
      break;

    case "transfer": {
      const to = inputValue("to");
      if (!isAddress(to)) {
        showToast("Adresse de destination invalide.", "error");
        return;
      }
      await sendTransaction(`Transfert du token #${id}`, () => contract.transferFrom(account, to, id));
      break;
    }

    case "propose": {
      const requested = inputValue("requested");
      if (!requested) {
        showToast("Indiquez le numéro du token que vous voulez.", "error");
        return;
      }
      await sendTransaction(`Offre d'échange du token #${id}`, () => contract.proposeSwap(id, BigInt(requested)));
      break;
    }

    case "to-cases":
      await sendTransaction(`Mise en caisses du fût #${id}`, () => contract.bottleBarrelToCases(id));
      break;

    case "to-bottles": {
      const count = Number(inputValue("count"));
      await sendTransaction(`Mise en bouteilles du fût #${id}`, () => contract.bottleBarrelToBottles(id, count));
      break;
    }

    case "split":
      await sendTransaction(`Éclatement de la caisse #${id}`, () => contract.splitCase(id));
      break;

    case "select":
      toggleBottle(id, button);
      break;

    case "accept":
      await sendTransaction(`Acceptation de l'offre #${id}`, () => contract.acceptSwap(id));
      break;

    case "cancel":
      await sendTransaction(`Annulation de l'offre #${id}`, () => contract.cancelSwap(id));
      break;
  }
}
