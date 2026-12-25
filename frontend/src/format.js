export const TOKEN_TYPES = ["Fût", "Caisse", "Bouteille"];
export const WINE_TYPES = ["Rouge", "Blanc", "Rosé"];

const GATEWAY = "https://gateway.pinata.cloud/ipfs/";

export function liters(centiliters) {
  return `${(Number(centiliters) / 100).toLocaleString("fr-FR")} L`;
}

export function shortAddress(address) {
  if (!address) return "";
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

export function dateTime(timestamp) {
  if (!timestamp || Number(timestamp) === 0) return "-";
  return new Date(Number(timestamp) * 1000).toLocaleString("fr-FR");
}

export function clock(timestamp) {
  return new Date(Number(timestamp) * 1000).toLocaleTimeString("fr-FR");
}

export function ipfsUrl(cid) {
  return GATEWAY + cid;
}

export function isZeroAddress(address) {
  return !address || /^0x0{40}$/i.test(address);
}

export function sameAddress(a, b) {
  return a && b && a.toLowerCase() === b.toLowerCase();
}

// Échappe le texte venant de la blockchain avant de l'insérer dans le HTML
export function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
