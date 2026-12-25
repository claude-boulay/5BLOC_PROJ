import { liters, shortAddress, clock } from "./format.js";

// Messages pour les custom errors du contrat (et celles d'OpenZeppelin)
const MESSAGES = {
  NotCertified: ([id]) => `Le token #${id} n'est pas certifié.`,
  AlreadyCertified: ([id]) => `Le token #${id} est déjà certifié.`,
  HoldingLimitExceeded: ([account, volume, limit]) =>
    `Limite de possession dépassée pour ${shortAddress(account)} : ${liters(volume)} pour ${liters(limit)} autorisés.`,
  CooldownActive: ([account, availableAt]) =>
    `Cooldown actif pour ${shortAddress(account)} jusqu'à ${clock(availableAt)}.`,
  TokenLocked: ([id, unlockAt]) => `Le token #${id} est verrouillé jusqu'à ${clock(unlockAt)}.`,
  NotTokenOwner: ([id, caller]) => `${shortAddress(caller)} n'est pas propriétaire du token #${id}.`,
  InvalidTokenType: ([id]) => `Le token #${id} n'a pas le bon format pour cette action.`,
  InvalidConversion: () => "Conversion impossible avec ces tokens (nombre, format ou vin différent).",
  VolumeMismatch: () => "Les deux tokens n'ont pas le même volume.",
  SwapNotOpen: ([id]) => `L'offre #${id} n'est plus ouverte.`,
  NotSwapParty: ([id]) => `Vous ne pouvez pas agir sur l'offre #${id}.`,
  InvalidSwap: () => "Vous ne pouvez pas demander un de vos propres tokens.",
  AccessControlUnauthorizedAccount: () => "Votre compte n'a pas le rôle nécessaire pour cette action.",
  ERC721NonexistentToken: ([id]) => `Le token #${id} n'existe pas (ou a été converti).`,
  ERC721InsufficientApproval: () => "Vous n'avez pas le droit de déplacer ce token.",
  ERC721InvalidReceiver: () => "Adresse de destination invalide.",
};

export function errorMessage(error, contract) {
  if (error?.code === "ACTION_REJECTED") {
    return "Transaction refusée dans MetaMask.";
  }

  let revert = error?.revert;
  if (!revert && contract) {
    const data = error?.data ?? error?.info?.error?.data ?? error?.error?.data;
    try {
      revert = data ? contract.interface.parseError(data) : null;
    } catch {
      revert = null;
    }
  }

  if (revert) {
    const message = MESSAGES[revert.name];
    return message ? message(revert.args) : `Erreur du contrat : ${revert.name}`;
  }

  return error?.shortMessage || error?.message || "Erreur inconnue.";
}
