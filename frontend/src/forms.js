import { isAddress } from "ethers";
import { state } from "./state.js";
import { showToast } from "./ui.js";
import { sendTransaction } from "./transactions.js";

function formValues(form) {
  return Object.fromEntries(new FormData(form).entries());
}

export async function onMint(event) {
  event.preventDefault();
  const form = event.target;
  const values = formValues(form);
  const done = await sendTransaction("Création du fût", () =>
    state.wallet.contract.mintBarrel(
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

export async function onCertify(event) {
  event.preventDefault();
  const form = event.target;
  const { tokenId, location, certificateCid } = formValues(form);
  const done = await sendTransaction(`Certification du token #${tokenId}`, () =>
    state.wallet.contract.certify(BigInt(tokenId), location, certificateCid)
  );
  if (done) form.reset();
}

export async function onSetLocation(event) {
  event.preventDefault();
  const form = event.target;
  const { tokenId, location } = formValues(form);
  const done = await sendTransaction(`Nouvelle localisation du token #${tokenId}`, () =>
    state.wallet.contract.setLocation(BigInt(tokenId), location)
  );
  if (done) form.reset();
}

export async function onGrantRole(event) {
  event.preventDefault();
  const form = event.target;
  const { account, role } = formValues(form);
  if (!isAddress(account)) {
    showToast("Adresse invalide.", "error");
    return;
  }
  const roleHash = await state.wallet.contract[role]();
  const done = await sendTransaction("Attribution du rôle", () => state.wallet.contract.grantRole(roleHash, account));
  if (done) form.reset();
}

export async function onGroup() {
  const ids = [...state.selectedBottles].map((id) => BigInt(id));
  await sendTransaction("Regroupement en caisse", () => state.wallet.contract.groupBottles(ids));
}
