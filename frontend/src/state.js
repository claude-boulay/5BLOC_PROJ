// État partagé entre les modules de l'interface
export const state = {
  wallet: null, // { provider, account, chainId, deployment, contract }
  roles: { admin: false, producer: false, certifier: false },
  selectedBottles: new Set(),
  // fonction de rafraîchissement, branchée par main.js
  refresh: async () => {},
};

// Écart entre l'heure de la blockchain et celle du PC. Utile en local, où
// les tests avancent le temps de la chaîne (sur Sepolia il reste proche de 0).
let chainTimeOffset = 0;

export function setChainTime(blockTimestamp) {
  chainTimeOffset = Math.max(0, blockTimestamp - Math.floor(Date.now() / 1000));
}

export function nowInSeconds() {
  return Math.floor(Date.now() / 1000) + chainTimeOffset;
}
