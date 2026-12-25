import { state } from "./state.js";
import { $ } from "./ui.js";
import { shortAddress, sameAddress } from "./format.js";

export async function renderSwaps() {
  const { contract, account, deployment } = state.wallet;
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
