import { state } from "./state.js";
import { errorMessage } from "./errors.js";
import { showToast } from "./ui.js";

// Envoie une transaction, attend qu'elle soit minée puis rafraîchit la page
export async function sendTransaction(label, action) {
  try {
    showToast(`${label} : confirmez dans MetaMask…`);
    const tx = await action();
    showToast(`${label} : transaction envoyée, en attente de confirmation…`);
    await tx.wait();
    await state.refresh();
    showToast(`${label} : c'est fait.`, "success");
    return true;
  } catch (error) {
    console.error(error);
    showToast(errorMessage(error, state.wallet?.contract), "error");
    return false;
  }
}
