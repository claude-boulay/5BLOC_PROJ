import { ZeroHash } from "ethers";
import { state, nowInSeconds } from "./state.js";
import { $ } from "./ui.js";
import { liters, clock } from "./format.js";

let cooldownTimer = null;

export async function loadRoles() {
  const { contract, account } = state.wallet;
  const [producerRole, certifierRole] = await Promise.all([contract.PRODUCER_ROLE(), contract.CERTIFIER_ROLE()]);
  const [admin, producer, certifier] = await Promise.all([
    contract.hasRole(ZeroHash, account),
    contract.hasRole(producerRole, account),
    contract.hasRole(certifierRole, account),
  ]);
  state.roles = { admin, producer, certifier };

  $("producer").classList.toggle("hidden", !producer);
  $("certifier").classList.toggle("hidden", !certifier);
  $("admin").classList.toggle("hidden", !admin);
}

export async function renderAccount() {
  const { contract, account, deployment } = state.wallet;
  const { roles } = state;
  const [holding, limit, nextAction] = await Promise.all([
    contract.holdingOf(account),
    contract.holdingLimit(),
    contract.nextActionAt(account),
  ]);

  const roleNames = [];
  if (roles.admin) roleNames.push("Admin");
  if (roles.producer) roleNames.push("Producteur");
  if (roles.certifier) roleNames.push("Certificateur");
  if (roleNames.length === 0) roleNames.push("Acheteur");

  $("account-address").textContent = account;
  $("account-network").textContent =
    deployment.network === "sepolia" ? "Sepolia" : `${deployment.network} (chainId ${state.wallet.chainId})`;
  $("account-roles").textContent = roleNames.join(", ");
  $("account-holding").textContent = roles.producer
    ? `${liters(holding)} (producteur, sans limite)`
    : `${liters(holding)} sur ${liters(limit)}`;
  $("contract-address").textContent = deployment.address;

  startCooldownTimer(Number(nextAction));
}

function startCooldownTimer(availableAt) {
  clearInterval(cooldownTimer);
  const update = () => {
    const remaining = availableAt - nowInSeconds();
    if (remaining > 0) {
      $("account-cooldown").textContent = `dans ${remaining} s (${clock(availableAt)})`;
    } else {
      $("account-cooldown").textContent = "maintenant";
      clearInterval(cooldownTimer);
    }
  };
  update();
  cooldownTimer = setInterval(update, 1000);
}
