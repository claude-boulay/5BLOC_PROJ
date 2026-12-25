import { state } from "./state.js";
import { $ } from "./ui.js";
import { errorMessage } from "./errors.js";
import { statusBadges } from "./tokens.js";
import { TOKEN_TYPES, WINE_TYPES, liters, dateTime, ipfsUrl, isZeroAddress, escapeHtml } from "./format.js";

async function loadMetadata(cid) {
  if (!cid) return null;
  try {
    const response = await fetch(ipfsUrl(cid));
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

export async function showToken(id) {
  const { contract } = state.wallet;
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
