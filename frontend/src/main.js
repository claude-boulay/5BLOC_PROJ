import { ZeroHash, isAddress } from "ethers";
import { connectWallet, hasWallet, switchToSepolia, onWalletChange } from "./wallet.js";
import { errorMessage } from "./errors.js";
import {
  TOKEN_TYPES,
  WINE_TYPES,
  liters,
  shortAddress,
  dateTime,
  clock,
  ipfsUrl,
  isZeroAddress,
  sameAddress,
  escapeHtml,
} from "./format.js";

const BARREL = 0;
const CASE = 1;
const BOTTLE = 2;
const BOTTLES_PER_CASE = 12;

let wallet = null; // { account, chainId, deployment, contract }
let roles = { admin: false, producer: false, certifier: false };
const selectedBottles = new Set();
let cooldownTimer = null;
let toastTimer = null;
// Écart entre l'heure de la blockchain et celle du PC. Utile en local, où
// les tests avancent le temps de la chaîne (sur Sepolia il reste proche de 0).
let chainTimeOffset = 0;

const $ = (id) => document.getElementById(id);
const nowInSeconds = () => Math.floor(Date.now() / 1000) + chainTimeOffset;

// ---------- Notifications ----------

function showToast(message, type = "info") {
  const toast = $("toast");
  toast.textContent = message;
  toast.className = `toast ${type}`;
  clearTimeout(toastTimer);
  if (type !== "info") {
    toastTimer = setTimeout(() => toast.classList.add("hidden"), 7000);
  }
}

// Envoie une transaction, attend qu'elle soit minée puis rafraîchit la page
async function sendTransaction(label, action) {
  try {
    showToast(`${label} : confirmez dans MetaMask…`);
    const tx = await action();
    showToast(`${label} : transaction envoyée, en attente de confirmation…`);
    await tx.wait();
    await refresh();
    showToast(`${label} : c'est fait.`, "success");
    return true;
  } catch (error) {
    console.error(error);
    showToast(errorMessage(error, wallet?.contract), "error");
    return false;
  }
}

// ---------- Connexion ----------

function showWarning(message, offerSepolia = false) {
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

async function connect() {
  if (!hasWallet()) {
    showWarning("MetaMask n'est pas installé dans ce navigateur.");
    return;
  }

  try {
    wallet = await connectWallet();
  } catch (error) {
    showToast(errorMessage(error), "error");
    return;
  }

  $("connect-button").textContent = shortAddress(wallet.account);

  if (!wallet.contract) {
    showWarning(`Aucun contrat déployé sur ce réseau (chainId ${wallet.chainId}).`, true);
    return;
  }

  $("welcome").classList.add("hidden");
  for (const section of ["account", "verify", "mine", "swaps"]) {
    $(section).classList.remove("hidden");
  }

  await loadRoles();
  await refresh();
}

async function loadRoles() {
  const { contract, account } = wallet;
  const [producerRole, certifierRole] = await Promise.all([contract.PRODUCER_ROLE(), contract.CERTIFIER_ROLE()]);
  const [admin, producer, certifier] = await Promise.all([
    contract.hasRole(ZeroHash, account),
    contract.hasRole(producerRole, account),
    contract.hasRole(certifierRole, account),
  ]);
  roles = { admin, producer, certifier };

  $("producer").classList.toggle("hidden", !producer);
  $("certifier").classList.toggle("hidden", !certifier);
  $("admin").classList.toggle("hidden", !admin);
}

async function refresh() {
  try {
    const block = await wallet.provider.getBlock("latest");
    chainTimeOffset = Math.max(0, block.timestamp - Math.floor(Date.now() / 1000));
    await Promise.all([renderAccount(), renderMyTokens(), renderSwaps()]);
  } catch (error) {
    console.error(error);
    showToast(`Impossible de lire le contrat : ${errorMessage(error, wallet.contract)}`, "error");
  }
}

// ---------- Compte ----------

async function renderAccount() {
  const { contract, account, deployment } = wallet;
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
    deployment.network === "sepolia" ? "Sepolia" : `${deployment.network} (chainId ${wallet.chainId})`;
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

// ---------- Mes tokens ----------

// Le contrat n'a pas d'énumération : on part des events Transfer reçus
// puis on garde les tokens dont on est encore propriétaire.
async function findMyTokenIds() {
  const { contract, account, deployment } = wallet;
  const events = await contract.queryFilter(contract.filters.Transfer(null, account), deployment.blockNumber);
  const ids = [...new Set(events.map((event) => event.args.tokenId))];
  const owners = await Promise.all(ids.map((id) => contract.ownerOf(id).catch(() => null)));
  return ids.filter((id, index) => sameAddress(owners[index], account)).sort((a, b) => (a < b ? -1 : 1));
}

async function renderMyTokens() {
  const { contract } = wallet;
  const list = $("my-tokens");
  const ids = await findMyTokenIds();

  selectedBottles.clear();
  updateGroupButton();

  if (ids.length === 0) {
    list.innerHTML = `<p class="empty">Vous n'avez aucun token pour l'instant.</p>`;
    return;
  }

  const tokens = await Promise.all(
    ids.map(async (id) => {
      const [info, volume, lockedUntil] = await Promise.all([
        contract.getWineInfo(id),
        contract.tokenVolume(id),
        contract.lockedUntil(id),
      ]);
      return { id, info, volume, lockedUntil };
    })
  );

  list.innerHTML = tokens.map(tokenCard).join("");
}

function statusBadges(info, lockedUntil) {
  let badges = isZeroAddress(info.certifiedBy)
    ? `<span class="badge warn">Non certifié</span>`
    : `<span class="badge ok">Certifié</span>`;
  if (Number(lockedUntil) > nowInSeconds()) {
    badges += `<span class="badge warn">Verrouillé jusqu'à ${clock(lockedUntil)}</span>`;
  }
  return badges;
}

function tokenCard({ id, info, volume, lockedUntil }) {
  const type = Number(info.tokenType);

  let conversion = "";
  if (type === BARREL && roles.producer) {
    conversion = `
      <div class="actions">
        <button data-action="to-cases" data-id="${id}">Mettre en 25 caisses</button>
      </div>
      <div class="actions">
        <input name="count" type="number" min="1" max="25" value="25" />
        <button data-action="to-bottles" data-id="${id}">Tirer des bouteilles</button>
      </div>`;
  } else if (type === CASE) {
    conversion = `
      <div class="actions">
        <button data-action="split" data-id="${id}">Éclater en 12 bouteilles</button>
      </div>`;
  } else if (type === BOTTLE) {
    conversion = `
      <div class="actions">
        <button class="secondary" data-action="select" data-id="${id}">Sélectionner pour une caisse</button>
      </div>`;
  }

  return `
    <article class="token" data-token="${id}">
      <div class="token-title">
        <strong>${escapeHtml(info.name)}</strong>
        <span class="badge">#${id} · ${TOKEN_TYPES[type]}</span>
      </div>
      <div>${statusBadges(info, lockedUntil)}</div>
      <dl>
        <dt>Volume</dt><dd>${liters(volume)}</dd>
        <dt>Valeur</dt><dd>${info.value} €</dd>
        <dt>Localisation</dt><dd>${escapeHtml(info.currentLocation || "-")}</dd>
      </dl>
      <div class="actions">
        <button class="secondary" data-action="details" data-id="${id}">Voir la fiche</button>
      </div>
      ${conversion}
      <div class="actions">
        <input name="to" placeholder="Adresse 0x…" />
        <button data-action="transfer" data-id="${id}">Transférer</button>
      </div>
      <div class="actions">
        <input name="requested" type="number" min="1" placeholder="Token voulu" />
        <button data-action="propose" data-id="${id}">Proposer un échange</button>
      </div>
    </article>`;
}

function updateGroupButton() {
  const button = $("group-button");
  button.textContent = `Regrouper 12 bouteilles (${selectedBottles.size}/${BOTTLES_PER_CASE})`;
  button.disabled = selectedBottles.size !== BOTTLES_PER_CASE;
}

function toggleBottle(id, button) {
  const key = id.toString();
  const card = button.closest(".token");
  if (selectedBottles.has(key)) {
    selectedBottles.delete(key);
    card.classList.remove("selected");
    button.textContent = "Sélectionner pour une caisse";
  } else {
    if (selectedBottles.size >= BOTTLES_PER_CASE) {
      showToast("Une caisse contient exactement 12 bouteilles.", "error");
      return;
    }
    selectedBottles.add(key);
    card.classList.add("selected");
    button.textContent = "Retirer de la sélection";
  }
  updateGroupButton();
}

// ---------- Échanges ----------

async function renderSwaps() {
  const { contract, account, deployment } = wallet;
  const list = $("swap-list");

  const events = await contract.queryFilter(contract.filters.SwapProposed(), deployment.blockNumber);
  const offers = await Promise.all(
    events.map(async (event) => {
      const swapId = event.args.swapId;
      const offer = await contract.getSwap(swapId);
      return { swapId, offer };
    })
  );
  const openOffers = offers.filter(({ offer }) => offer.open);

  if (openOffers.length === 0) {
    list.innerHTML = `<p class="empty">Aucune offre ouverte.</p>`;
    return;
  }

  const rows = await Promise.all(
    openOffers.map(async ({ swapId, offer }) => {
      const requestedOwner = await contract.ownerOf(offer.requestedTokenId).catch(() => null);
      let buttons = "";
      if (sameAddress(requestedOwner, account)) {
        buttons += `<button data-action="accept" data-id="${swapId}">Accepter</button>`;
      }
      if (sameAddress(offer.proposer, account)) {
        buttons += `<button class="secondary" data-action="cancel" data-id="${swapId}">Annuler</button>`;
      }
      return `
        <div class="swap">
          <span>
            Offre #${swapId} : ${shortAddress(offer.proposer)} propose le
            <button class="link-button" data-action="details" data-id="${offer.offeredTokenId}">token #${offer.offeredTokenId}</button>
            contre le
            <button class="link-button" data-action="details" data-id="${offer.requestedTokenId}">token #${offer.requestedTokenId}</button>
            ${requestedOwner ? `de ${shortAddress(requestedOwner)}` : "(token converti)"}
          </span>
          <span class="actions">${buttons}</span>
        </div>`;
    })
  );

  list.innerHTML = rows.join("");
}

// ---------- Fiche d'un token ----------

async function loadMetadata(cid) {
  if (!cid) return null;
  try {
    const response = await fetch(ipfsUrl(cid));
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

async function showToken(id) {
  const { contract } = wallet;
  const result = $("verify-result");
  result.innerHTML = `<p class="empty">Chargement…</p>`;

  let info;
  try {
    info = await contract.getWineInfo(id);
  } catch (error) {
    result.innerHTML = `<p class="warning">${escapeHtml(errorMessage(error, contract))}</p>`;
    return;
  }

  const [owner, volume, lockedUntil, metadata] = await Promise.all([
    contract.ownerOf(id).catch(() => null),
    contract.tokenVolume(id),
    contract.lockedUntil(id),
    loadMetadata(info.metadataCid),
  ]);

  const certified = !isZeroAddress(info.certifiedBy);
  const parentId = info.parentTokenId;
  const previousOwners = info.previousOwners.length
    ? `<ol>${info.previousOwners.map((address) => `<li class="mono">${address}</li>`).join("")}</ol>`
    : `<span class="empty">Aucun, le token n'a jamais changé de main.</span>`;

  result.innerHTML = `
    <div class="details">
      <div>
        <span class="label">Vin</span>
        <strong>${escapeHtml(info.name)}</strong><br />
        ${WINE_TYPES[Number(info.wineType)]}, ${info.vintage}, ${escapeHtml(info.origin)}
        ${metadata?.description ? `<p>${escapeHtml(metadata.description)}</p>` : ""}
      </div>
      <div>
        <span class="label">Format</span>
        ${TOKEN_TYPES[Number(info.tokenType)]} #${id} · ${liters(volume)} · ${info.value} €<br />
        ${owner ? "" : `<span class="badge warn">Converti : ce token n'existe plus</span>`}
        ${statusBadges(info, lockedUntil)}
      </div>
      <div>
        <span class="label">Propriétaire actuel</span>
        <span class="mono">${owner ?? "-"}</span>
      </div>
      <div>
        <span class="label">Certification</span>
        ${
          certified
            ? `par <span class="mono">${info.certifiedBy}</span><br />
               <a href="${ipfsUrl(info.certificateCid)}" target="_blank" rel="noopener">Voir le certificat (IPFS)</a>`
            : `<span class="warning">Pas encore certifié : ce token ne peut pas être échangé.</span>`
        }
      </div>
      <div>
        <span class="label">Localisation</span>
        ${escapeHtml(info.currentLocation || "-")}
      </div>
      <div>
        <span class="label">Fût d'origine</span>
        ${
          parentId > 0n
            ? `<button class="link-button" data-action="details" data-id="${parentId}">Fût #${parentId}</button>`
            : "-"
        }
      </div>
      <div>
        <span class="label">Dates</span>
        Créé le ${dateTime(info.createdAt)}<br />
        Dernier transfert le ${dateTime(info.lastTransferAt)}
      </div>
      <div>
        <span class="label">Métadonnées</span>
        <a href="${ipfsUrl(info.metadataCid)}" target="_blank" rel="noopener">JSON sur IPFS</a>
        ${metadata ? "" : `<br /><span class="empty">(passerelle IPFS injoignable)</span>`}
      </div>
      <div>
        <span class="label">Anciens propriétaires</span>
        ${previousOwners}
      </div>
    </div>`;
}

// ---------- Actions sur les tokens ----------

async function handleAction(button) {
  const { contract, account } = wallet;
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

// ---------- Formulaires ----------

function formValues(form) {
  return Object.fromEntries(new FormData(form).entries());
}

async function onMint(event) {
  event.preventDefault();
  const form = event.target;
  const values = formValues(form);
  const done = await sendTransaction("Création du fût", () =>
    wallet.contract.mintBarrel(
      values.name,
      BigInt(values.value),
      Number(values.wineType),
      Number(values.vintage),
      values.origin,
      values.metadataCid
    )
  );
  if (done) form.reset();
}

async function onCertify(event) {
  event.preventDefault();
  const form = event.target;
  const { tokenId, location, certificateCid } = formValues(form);
  const done = await sendTransaction(`Certification du token #${tokenId}`, () =>
    wallet.contract.certify(BigInt(tokenId), location, certificateCid)
  );
  if (done) form.reset();
}

async function onSetLocation(event) {
  event.preventDefault();
  const form = event.target;
  const { tokenId, location } = formValues(form);
  const done = await sendTransaction(`Nouvelle localisation du token #${tokenId}`, () =>
    wallet.contract.setLocation(BigInt(tokenId), location)
  );
  if (done) form.reset();
}

async function onGrantRole(event) {
  event.preventDefault();
  const form = event.target;
  const { account, role } = formValues(form);
  if (!isAddress(account)) {
    showToast("Adresse invalide.", "error");
    return;
  }
  const roleHash = await wallet.contract[role]();
  const done = await sendTransaction("Attribution du rôle", () => wallet.contract.grantRole(roleHash, account));
  if (done) form.reset();
}

async function onGroup() {
  const ids = [...selectedBottles].map((id) => BigInt(id));
  await sendTransaction("Regroupement en caisse", () => wallet.contract.groupBottles(ids));
}

// ---------- Démarrage ----------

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
  if (button && wallet?.contract) {
    handleAction(button);
  }
});

if (!hasWallet()) {
  showWarning("MetaMask n'est pas installé dans ce navigateur.");
}

onWalletChange(() => window.location.reload());
