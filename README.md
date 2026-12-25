# 5BLOC - Certification de grands crus sur blockchain

DApp Ethereum où chaque fût, caisse et bouteille de grand cru est un token ERC-721.
Le token garde l'origine du vin, sa localisation, l'historique de ses propriétaires
et le CID IPFS de son certificat. Un certificateur doit valider un lot avant qu'il
puisse circuler, et le contrat applique lui-même les règles métier : limite de
possession, cooldown, verrouillage après acquisition, conversions et échanges.

Le rapport technique est dans [`docs/rapport-technique.md`](docs/rapport-technique.md).

## Stack

- Solidity 0.8.28, OpenZeppelin 5 (ERC721, AccessControl)
- Hardhat 2 : tests, couverture, déploiement
- IPFS via Pinata pour les certificats et les métadonnées
- Interface web : Vite + ethers v6 + MetaMask
- Réseau de test : Sepolia

## Contrat déployé

| Réseau | Adresse |
|---|---|
| Sepolia | [`0x3A2168BE46743cF691785aE9bFFA8f12a3B2015D`](https://sepolia.etherscan.io/address/0x3A2168BE46743cF691785aE9bFFA8f12a3B2015D) |

Paramètres : cooldown de 30 s, lock de 10 min, limite de possession de 1750 L.
L'adresse et l'ABI sont dans `deployments/sepolia.json`.

## Installation

Prérequis : Node.js 22 LTS et npm. Hardhat affiche un avertissement avec Node 25, qui n'est pas supporté.

```bash
npm install
cp .env.example .env
```

Variables du `.env` (jamais commité) :

| Variable | Utilité |
|---|---|
| `SEPOLIA_RPC_URL` | URL RPC Sepolia (Alchemy, Infura...) |
| `DEPLOYER_PRIVATE_KEY` | Clé privée du compte qui déploie, préfixée par `0x` |
| `PINATA_JWT` | Clé JWT Pinata pour envoyer les fichiers sur IPFS |
| `COOLDOWN`, `LOCK`, `HOLDING_LIMIT` | Facultatif, pour changer les paramètres au déploiement |

## Commandes

| Commande | Rôle |
|---|---|
| `npm run compile` | Compile les contrats |
| `npm test` | Lance les 95 tests Hardhat |
| `npm run coverage` | Rapport de couverture (dans `coverage/`) |
| `npm run upload` | Envoie certificats et métadonnées sur Pinata, écrit `ipfs/cids.json` |
| `npm run node` | Lance un nœud Hardhat local |
| `npm run deploy:local` / `deploy:sepolia` | Déploie le contrat et écrit `deployments/<réseau>.json` |
| `npm run seed:local` / `seed:sepolia` | Donne les rôles, crée et certifie un fût par vin de démo |
| `npm run front` | Lance l'interface sur http://localhost:5173 |
| `npm run front:build` | Build de l'interface dans `frontend/dist` |

## Lancer la démo en local

Dans un premier terminal :

```bash
npm run node
```

Dans un second :

```bash
npm run deploy:local
npm run seed:local
npm run front
```

Dans MetaMask, ajoutez le réseau `http://127.0.0.1:8545` (chainId 31337) et importez
des comptes de test affichés par `npm run node` :

- compte #0 : admin
- compte #1 : producteur (propriétaire des 3 fûts de démo)
- compte #2 : certificateur
- les autres : acheteurs

Le nœud local repart de zéro à chaque redémarrage : il faut alors relancer
`deploy:local` et `seed:local`. Si MetaMask affiche ensuite une erreur de nonce, effacez les données
d'activité du compte dans les paramètres avancés de MetaMask.

## Utiliser la version Sepolia

1. Mettre MetaMask sur Sepolia avec un compte qui a un peu de SepoliaETH.
2. `npm run front` puis ouvrir http://localhost:5173.
3. Le compte du déployeur a les rôles admin, producteur et certificateur. Il peut
   attribuer ces rôles à d'autres adresses depuis l'interface.

## IPFS

- `ipfs/wines.json` : les vins de démo (domaines fictifs).
- `ipfs/certificats/` : un certificat PDF fictif par vin.
- `ipfs/cids.json` : les CID obtenus après `npm run upload`.

Le JSON envoyé sur IPFS décrit le vin (nom, description, type, millésime, origine,
cépages). Le format, la valeur, l'historique, la localisation et le certificat se
lisent dans le contrat avec `getWineInfo`. Pour ajouter un vin, compléter
`wines.json`, ajouter son certificat puis relancer `npm run upload`.

## Structure

```
contracts/    IWineNFT.sol         interface : structs, events, erreurs, signatures
              WineBase.sol         stockage, règles appliquées à chaque transfert, lectures
              WineConversions.sol  fût -> caisses / bouteilles, éclatement, regroupement
              WineSwaps.sol        échange direct entre deux tokens
              WineNFT.sol          contrat déployé : constructeur, création des fûts, certification
test/         fixtures et tests Hardhat (socle, conversions, échanges)
scripts/      upload IPFS, déploiement, seed
ipfs/         vins de démo, certificats PDF, CID
deployments/  adresse et ABI du contrat par réseau
frontend/     interface web (Vite + ethers), un module par partie de l'écran dans src/
docs/         rapport technique
```

## Organisation de l'équipe

- On ne pousse jamais directement sur `main`.
- Une branche par tâche, nommée selon son type :
  `feat/...`, `fix/...`, `test/...`, `docs/...`, `chore/...` (ex. `feat/conversions`).
- Chaque branche passe par une Pull Request vers `main`, relue par un autre membre avant le merge.
- Avant d'ouvrir une PR : `npm run compile` et `npm test` doivent passer.
- Messages de commit courts, en français, qui décrivent le changement
  (ex. « Ajout du cooldown sur les transferts »).
- Les fins de ligne sont forcées en LF par `.gitattributes`.
