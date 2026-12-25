import { state, nowInSeconds } from "./state.js";
import { $, showToast } from "./ui.js";
import { TOKEN_TYPES, liters, clock, isZeroAddress, sameAddress, escapeHtml } from "./format.js";

const BARREL = 0;
const CASE = 1;
const BOTTLE = 2;
const BOTTLES_PER_CASE = 12;

// Le contrat n'a pas d'énumération : on part des events Transfer reçus
// puis on garde les tokens dont on est encore propriétaire.
async function findMyTokenIds() {
  const { contract, account, deployment } = state.wallet;
  const events = await contract.queryFilter(contract.filters.Transfer(null, account), deployment.blockNumber);
  const ids = [...new Set(events.map((event) => event.args.tokenId))];
  const owners = await Promise.all(ids.map((id) => contract.ownerOf(id).catch(() => null)));
  return ids.filter((id, index) => sameAddress(owners[index], account)).sort((a, b) => (a < b ? -1 : 1));
}

export async function renderMyTokens() {
  const { contract } = state.wallet;
  const list = $("my-tokens");
  const ids = await findMyTokenIds();

  state.selectedBottles.clear();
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

export function statusBadges(info, lockedUntil) {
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
  if (type === BARREL && state.roles.producer) {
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

export function updateGroupButton() {
  const button = $("group-button");
  button.textContent = `Regrouper 12 bouteilles (${state.selectedBottles.size}/${BOTTLES_PER_CASE})`;
  button.disabled = state.selectedBottles.size !== BOTTLES_PER_CASE;
}

export function toggleBottle(id, button) {
  const key = id.toString();
  const card = button.closest(".token");
  if (state.selectedBottles.has(key)) {
    state.selectedBottles.delete(key);
    card.classList.remove("selected");
    button.textContent = "Sélectionner pour une caisse";
  } else {
    if (state.selectedBottles.size >= BOTTLES_PER_CASE) {
      showToast("Une caisse contient exactement 12 bouteilles.", "error");
      return;
    }
    state.selectedBottles.add(key);
    card.classList.add("selected");
    button.textContent = "Retirer de la sélection";
  }
  updateGroupButton();
}
