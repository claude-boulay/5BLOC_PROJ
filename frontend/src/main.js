import { connectWallet, hasWallet, onWalletChange } from "./wallet.js";
import { errorMessage } from "./errors.js";
import { shortAddress } from "./format.js";
import { state, setChainTime } from "./state.js";
import { $, showToast, showWarning } from "./ui.js";
import { loadRoles, renderAccount } from "./account.js";
import { renderMyTokens } from "./tokens.js";
import { renderSwaps } from "./swaps.js";
import { showToken } from "./tokenDetails.js";
import { handleAction } from "./actions.js";
import { onMint, onCertify, onSetLocation, onGrantRole, onGroup } from "./forms.js";

async function connect() {
  if (!hasWallet()) {
    showWarning("MetaMask n'est pas installé dans ce navigateur.");
    return;
  }

  try {
    state.wallet = await connectWallet();
  } catch (error) {
    showToast(errorMessage(error), "error");
    return;
  }

  $("connect-button").textContent = shortAddress(state.wallet.account);

  if (!state.wallet.contract) {
    showWarning(`Aucun contrat déployé sur ce réseau (chainId ${state.wallet.chainId}).`, true);
    return;
  }

  $("welcome").classList.add("hidden");
  for (const section of ["account", "verify", "mine", "swaps"]) {
    $(section).classList.remove("hidden");
  }

  await loadRoles();
  await refresh();
}

async function refresh() {
  try {
    const block = await state.wallet.provider.getBlock("latest");
    setChainTime(block.timestamp);
    await Promise.all([renderAccount(), renderMyTokens(), renderSwaps()]);
  } catch (error) {
    console.error(error);
    showToast(`Impossible de lire le contrat : ${errorMessage(error, state.wallet.contract)}`, "error");
  }
}

state.refresh = refresh;

$("connect-button").addEventListener("click", connect);
$("refresh-button").addEventListener("click", refresh);
$("group-button").addEventListener("click", onGroup);
$("mint-form").addEventListener("submit", onMint);
$("certify-form").addEventListener("submit", onCertify);
$("location-form").addEventListener("submit", onSetLocation);
$("role-form").addEventListener("submit", onGrantRole);

$("verify-form").addEventListener("submit", (event) => {
  event.preventDefault();
  showToken(BigInt($("verify-id").value));
});

document.addEventListener("click", (event) => {
  const button = event.target.closest("[data-action]");
  if (button && state.wallet?.contract) {
    handleAction(button);
  }
});

if (!hasWallet()) {
  showWarning("MetaMask n'est pas installé dans ce navigateur.");
}

onWalletChange(() => window.location.reload());
