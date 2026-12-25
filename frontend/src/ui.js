import { switchToSepolia } from "./wallet.js";
import { errorMessage } from "./errors.js";

export const $ = (id) => document.getElementById(id);

let toastTimer = null;

export function showToast(message, type = "info") {
  const toast = $("toast");
  toast.textContent = message;
  toast.className = `toast ${type}`;
  clearTimeout(toastTimer);
  if (type !== "info") {
    toastTimer = setTimeout(() => toast.classList.add("hidden"), 7000);
  }
}

export function showWarning(message, offerSepolia = false) {
  const warning = $("wallet-warning");
  warning.textContent = message;
  if (offerSepolia) {
    const button = document.createElement("button");
    button.textContent = "Passer sur Sepolia";
    button.className = "secondary";
    button.style.marginLeft = "0.8rem";
    button.addEventListener("click", () => {
      switchToSepolia().catch((error) => showToast(errorMessage(error), "error"));
    });
    warning.append(button);
  }
  warning.classList.remove("hidden");
}
