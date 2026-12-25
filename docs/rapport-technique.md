# Rapport technique : certification de grands crus sur blockchain

Projet 5BLOC, développement d'une DApp, janvier 2027.

## Sommaire

1. [Rappel du cas d'usage](#1-rappel-du-cas-dusage)
2. [Architecture](#2-architecture)
3. [Acteurs et rôles](#3-acteurs-et-rôles)
4. [Tokenisation](#4-tokenisation)
5. [Conversions entre tokens](#5-conversions-entre-tokens)
6. [Règles métier et leur mise en œuvre](#6-règles-métier-et-leur-mise-en-œuvre)
7. [Respect des contraintes du sujet](#7-respect-des-contraintes-du-sujet)
8. [Décisions prises pendant le projet](#8-décisions-prises-pendant-le-projet)
9. [IPFS et métadonnées](#9-ipfs-et-métadonnées)
10. [Sécurité](#10-sécurité)
11. [Tests et couverture](#11-tests-et-couverture)
12. [Interface web](#12-interface-web)
13. [Déploiement et coût en gas](#13-déploiement-et-coût-en-gas)
14. [Limites et pistes d'amélioration](#14-limites-et-pistes-damélioration)
15. [Écarts avec le document de présentation](#15-écarts-avec-le-document-de-présentation)
16. [Conclusion](#16-conclusion)

## 1. Rappel du cas d'usage

Le marché des grands crus manque de confiance : un acheteur ne peut pas vérifier seul
qu'une bouteille est authentique, d'où elle vient ni comment elle a été conservée.
Les étiquettes se copient, l'historique tient dans des factures papier et un même lot
passe du fût aux caisses puis aux bouteilles sans lien traçable entre ces formats.

Nous avons donc fait une DApp où chaque fût, caisse et bouteille est un token ERC-721.
Le token porte l'identité du vin, son origine, sa localisation et l'historique de ses
propriétaires. Un certificat PDF est stocké sur IPFS et lié au token par son CID.

La blockchain se justifie parce qu'il n'existe pas d'acteur unique en qui tout le monde
a confiance : producteurs, négociants, cavistes et collectionneurs ont des intérêts
différents. Avec un smart contract :

- l'historique ne peut plus être modifié après coup ;
- les règles (limite de possession, cooldown, verrouillage) sont publiques et appliquées
  par le contrat, pas par la bonne volonté d'un opérateur ;
- n'importe qui peut lire un token et son historique, sans demander d'accès ;
- le registre survit à la disparition de n'importe quel acteur.

Le certificateur reste un point de confiance assumé : la blockchain ne peut pas constater
qu'une bouteille est physiquement dans une cave. Elle garantit en revanche que chaque
affirmation du certificateur est signée, horodatée et non modifiable.

## 2. Architecture

```
  Navigateur                          Ethereum (Sepolia ou nœud local)
 ┌──────────────────────┐   ethers   ┌─────────────────────────────┐
 │ frontend/ (Vite)     │ ─────────► │ WineNFT                     │
 │ - lecture des tokens │  MetaMask  │  ERC721 + AccessControl     │
 │ - actions par rôle   │ ◄───────── │  règles métier, events      │
 └──────────┬───────────┘            └──────────────┬──────────────┘
            │ fetch JSON                            │ CID stockés
            ▼                                       ▼
 ┌─────────────────────────────────────────────────────────────────┐
 │ IPFS (Pinata) : JSON de métadonnées du vin + certificats PDF    │
 └─────────────────────────────────────────────────────────────────┘
```

| Dossier | Contenu |
|---|---|
| `contracts/IWineNFT.sol` | Interface : enums, structs, events, custom errors, signatures |
| `contracts/WineBase.sol` | Contrat abstrait : stockage, règles appliquées à chaque transfert, lectures |
| `contracts/WineConversions.sol` | Contrat abstrait : les quatre conversions |
| `contracts/WineSwaps.sol` | Contrat abstrait : l'échange direct |
| `contracts/WineNFT.sol` | Contrat déployé : constructeur, création des fûts, certification |
| `test/` | Fixture commune et 95 tests Hardhat |
| `scripts/` | Upload IPFS, déploiement, seed |
| `ipfs/` | Vins de démo, certificats PDF fictifs, CID obtenus |
| `deployments/` | Adresse et ABI du contrat par réseau |
| `frontend/` | Interface web |

Nous avons séparé l'interface (`IWineNFT`) de l'implémentation dès le début. Cela a
permis de commencer le front et les tests en parallèle du contrat, à partir de la même ABI.

L'implémentation est découpée en contrats abstraits qui héritent les uns des autres :

```
ERC721 + AccessControl + IWineNFT
            │
        WineBase            stockage, _update, cooldown, lectures
        ┌───┴────┐
WineConversions  WineSwaps
        └───┬────┘
         WineNFT            constructeur, mintBarrel, certify, setLocation
```

Un seul contrat est déployé (`WineNFT`). Le découpage sert seulement à la lecture : chaque
fichier correspond à une partie du cas d'usage.

Choix techniques :

| Élément | Choix | Raison |
|---|---|---|
| Blockchain | Ethereum, testnet Sepolia | Écosystème mature, beaucoup d'outils et de documentation |
| Langage | Solidity 0.8.28 | Langage standard, overflow vérifié par défaut |
| Token | ERC-721 d'OpenZeppelin 5 | Chaque fût, caisse ou bouteille est unique avec son propre historique |
| Rôles | AccessControl d'OpenZeppelin | Séparer admin, producteur et certificateur |
| Fichiers | IPFS via Pinata | Contenu identifié par son hash, donc infalsifiable |
| Tests | Hardhat + chai + network helpers | Exigé par le sujet, permet d'avancer le temps |
| Front | Vite, ethers v6, MetaMask | Léger, sans framework, facile à expliquer |

## 3. Acteurs et rôles

| Acteur | Rôle dans le contrat | Ce qu'il peut faire |
|---|---|---|
| Admin | `DEFAULT_ADMIN_ROLE` (le déployeur) | Attribuer et retirer les autres rôles |
| Producteur | `PRODUCER_ROLE` | Créer des fûts, les mettre en caisses ou en bouteilles. Exempté de la limite de possession |
| Certificateur | `CERTIFIER_ROLE` | Certifier un token (certificat + localisation), changer sa localisation |
| Acheteur | aucun rôle | Acheter, revendre, échanger, éclater ou reformer des caisses dans la limite de ses droits |

Les fonctions protégées utilisent le modificateur `onlyRole`. Un appel sans le bon rôle
échoue avec l'erreur `AccessControlUnauthorizedAccount` d'OpenZeppelin.

## 4. Tokenisation

### Trois niveaux de tokens

| Type | Volume | Équivalence |
|---|---|---|
| Fût | 225 L | 25 caisses ou 300 bouteilles |
| Caisse | 9 L | 12 bouteilles |
| Bouteille | 0,75 L | |

Les volumes sont stockés en **centilitres** (22 500, 900 et 75). Solidity ne gère pas
les nombres à virgule, et en centilitres toutes les conversions tombent juste.

Les IDs commencent à 1, pour que `parentTokenId = 0` veuille dire « pas de parent ».

### Données d'un token

Chaque token a une structure `WineInfo` stockée dans le contrat. Elle contient les champs
exigés par le sujet et ceux propres au vin :

| Champ du sujet | Champ dans `WineInfo` | Mis à jour par |
|---|---|---|
| `name` | `name` | mint, recopié lors des conversions |
| `type` | `tokenType` (Fût, Caisse, Bouteille) | mint et conversions |
| `value` | `value` (en euros) | mint, réparti lors des conversions |
| `hash` | `certificateCid` (CID IPFS du certificat) | `certify` |
| `previousOwners` | `previousOwners` | le contrat, à chaque transfert |
| `createdAt` | `createdAt` | mint |
| `lastTransferAt` | `lastTransferAt` | le contrat, à chaque transfert |
| (ajout) | `metadataCid`, `wineType`, `vintage`, `origin` | mint |
| (ajout) | `currentLocation`, `certifiedBy` | certificateur uniquement |
| (ajout) | `parentTokenId` | conversions |

`getWineInfo(id)` renvoie toute la structure, et `tokenURI(id)` renvoie `ipfs://<metadataCid>`.

Les infos d'un token brûlé par une conversion restent lisibles : une bouteille garde
ainsi la trace du fût dont elle vient, même si ce fût n'existe plus.

## 5. Conversions entre tokens

Une conversion détruit les tokens d'origine (burn) puis crée les nouveaux (mint) dans la
même transaction. Le volume total ne change jamais.

| Fonction | Qui | Effet |
|---|---|---|
| `bottleBarrelToCases(fût)` | producteur propriétaire | Fût plein → 25 caisses (irréversible) |
| `bottleBarrelToBottles(fût, n)` | producteur propriétaire | Tire n bouteilles (1 à 25 par appel). Le fût est brûlé quand il est vide |
| `splitCase(caisse)` | propriétaire | Caisse → 12 bouteilles |
| `groupBottles(12 bouteilles)` | propriétaire | 12 bouteilles du même vin et du même millésime → 1 caisse |

Règles communes :

- **Héritage** : un token créé reprend le nom, le type de vin, le millésime, l'origine,
  le CID des métadonnées, la certification et la localisation de son parent. Il n'a pas
  besoin d'être certifié de nouveau.
- **Lien avec le fût** : `parentTokenId` pointe toujours vers le fût d'origine, même
  après plusieurs conversions (une bouteille issue d'une caisse pointe vers le fût de la caisse).
- **Valeur** : elle est répartie à parts égales. S'il reste un reste après la division,
  il va au premier token, pour que la somme soit toujours égale à la valeur de départ.
  Pour un tirage partiel, la valeur prise au fût est proportionnelle au volume tiré.
- **Fût entamé** : un fût dont on a déjà tiré des bouteilles ne peut plus donner 25 caisses.

Règles propres au regroupement :

- les 12 bouteilles doivent avoir le même nom, la même origine, le même type et le même
  millésime, mais peuvent venir de fûts différents ;
- la caisse a pour `parentTokenId` le fût commun des bouteilles, ou 0 s'ils sont différents ;
- la caisse n'est certifiée que si **toutes** les bouteilles le sont. Sans cette règle,
  on pourrait glisser une bouteille non certifiée parmi 11 certifiées pour la « blanchir ».

## 6. Règles métier et leur mise en œuvre

### Un point d'entrée unique : `_update`

Dans OpenZeppelin 5, tous les mouvements de tokens (mint, transfert, burn) passent par la
fonction interne `_update`. Nous la surchargeons pour y appliquer les règles, ce qui évite
qu'un `transferFrom` ou un `safeTransferFrom` standard les contourne :

- **certification** : un transfert entre deux comptes échoue si le token n'est pas certifié ;
- **lock** : un transfert échoue si le token est encore verrouillé ;
- **historique** : l'ancien propriétaire est ajouté à `previousOwners` et `lastTransferAt` est mis à jour ;
- **volume détenu** : le volume du token est retiré à l'émetteur et ajouté au destinataire ;
- **limite de possession** : vérifiée sur le destinataire, sauf s'il est producteur ;
- **nouveau lock** : tout token reçu (transfert ou mint) est verrouillé pour la durée du lock.

### Certification préalable

`certify(id, localisation, cid)` est réservée au certificateur. Elle enregistre son
adresse, le CID du certificat et la localisation. Un token ne peut être certifié qu'une
fois (`AlreadyCertified`). Tant qu'il ne l'est pas, il ne peut ni être transféré ni être
proposé dans un échange. `setLocation` permet ensuite au certificateur de le déplacer.

### Limite de possession

La limite se calcule en **volume** et non en nombre de tokens, parce qu'une caisse
représente douze fois plus de vin qu'une bouteille. Elle vaut 1750 L par adresse, soit
7 fûts, 194 caisses ou 2333 bouteilles. Les producteurs en sont exemptés, puisqu'ils
créent les fûts. Le volume détenu est suivi dans `_holdings` et lisible avec `holdingOf`.

### Cooldown

Le cooldown (30 s par défaut) s'applique à **l'émetteur et au destinataire** de chaque
transaction. Il est géré par `_useCooldown(compte)`, appelée :

- dans `transferFrom`, que nous surchargeons (`safeTransferFrom` passe aussi par elle) ;
- une fois au début de chaque conversion ;
- une fois par partie dans `acceptSwap`.

Il n'est volontairement **pas** dans `_update` : une conversion fait un burn suivi de
25 mints dans la même transaction, et elle bloquerait sur son propre cooldown dès le
deuxième mint. `mintBarrel` ne déclenche pas de cooldown, et `proposeSwap` non plus
puisqu'aucun token ne bouge encore.

### Lock après acquisition

Chaque token reçu est verrouillé pendant 10 minutes (`lockedUntil`), y compris les
tokens créés par une conversion. Pendant ce temps il ne peut pas être revendu.
En revanche, un token verrouillé peut être **converti** : une conversion n'est pas une
revente, et les nouveaux tokens sont de toute façon verrouillés à leur tour.

### Échange direct

| Étape | Vérifications |
|---|---|
| `proposeSwap(offert, demandé)` | L'appelant possède le token offert, le token demandé appartient à quelqu'un d'autre, même volume (`VolumeMismatch`), les deux sont certifiés |
| `acceptSwap(id)` | Offre ouverte, l'appelant possède le token demandé, le proposeur possède toujours le sien, cooldown des deux parties, lock et certification via `_update` |
| `cancelSwap(id)` | Offre ouverte, appelant = proposeur |

Il n'y a pas de dépôt : chacun garde son token jusqu'à l'acceptation, et c'est le contrat
qui fait les deux transferts avec `_transfer`. L'offre vaut autorisation, aucun `approve`
n'est nécessaire. L'offre est fermée **avant** les transferts.

Pendant l'échange, la limite de possession est suspendue (`_swapInProgress`). Les deux
tokens ont le même volume, donc le volume détenu par chacun ne change pas à la fin. Sans
cette suspension, un compte déjà à sa limite ne pourrait jamais échanger : il recevrait
le token de l'autre avant d'avoir cédé le sien. Un test vérifie ce cas, et il échoue bien
quand on retire la suspension.

## 7. Respect des contraintes du sujet

| Contrainte du sujet | Mise en œuvre | Tests |
|---|---|---|
| 1. Tokens à plusieurs niveaux | Fût, caisse, bouteille (`TokenType`), ERC-721 | `WineNFT.socle.test.js` (mint), `WineNFT.conversions.test.js` |
| 2. Échange de tokens | Transferts ERC-721 + échange direct `proposeSwap` / `acceptSwap` / `cancelSwap` | `WineNFT.socle.test.js` (Transferts), `WineNFT.swap.test.js` |
| 2. Règles de validation | Certification obligatoire, même volume pour un échange, conversions encadrées | Tests `NotCertified`, `VolumeMismatch`, `InvalidConversion`, `InvalidTokenType` |
| 3. Limite de possession | 1750 L par adresse, en volume, producteurs exemptés | « Limite de possession » dans socle et swap |
| 4. Cooldown | 30 s entre deux transactions, émetteur et destinataire | « Cooldown » dans socle, cooldown dans conversions et swap |
| 4. Lock après acquisition | 10 min sur chaque token reçu | « refuse de transférer un token encore verrouillé », lock dans swap |
| 5. IPFS | Certificats PDF et JSON de métadonnées sur Pinata, CID dans le contrat, `tokenURI` | `tokenURI`, `certify` ; scripts `upload.js` |
| 6. Tests Hardhat | 95 tests, couverture 100 % | `npm test`, `npm run coverage` |
| Format des métadonnées | `WineInfo` contient name, type, value, hash, previousOwners, createdAt, lastTransferAt et nos champs | « remplit les informations du vin », historique dans les transferts |

## 8. Décisions prises pendant le projet

Plusieurs points n'étaient pas tranchés par le document de présentation. Nous les avons
décidés le 16/12 puis le 25/12 :

| Question | Décision | Raison |
|---|---|---|
| Un token converti doit-il être recertifié ? | Non, il hérite de la certification de son parent | Le vin est le même, seul le contenant change |
| Que veut dire « 12 bouteilles identiques » ? | Même vin et même millésime, fût d'origine libre | Un caviste peut reformer une caisse avec des bouteilles de lots différents |
| Le cooldown vise qui ? | L'émetteur et le destinataire | Freiner aussi les achats en rafale |
| Comment créer 300 bouteilles ? | En plusieurs transactions, 25 au maximum par appel | 300 mints en une transaction dépassent le plafond de gas (voir partie 13) |
| Les conversions déclenchent-elles cooldown et lock ? | Oui | Une conversion est une transaction comme une autre |
| Quelle limite de possession ? | 1750 L au lieu de 50 L | Avec 50 L, un acheteur ne pouvait détenir ni un fût, ni plus de 5 caisses |
| Quel cooldown ? | 30 s au lieu de 5 min | Mettre un fût entier en bouteilles demande 12 appels : 55 min avec 5 min de cooldown, 5 min 30 avec 30 s |

Nous avons aussi étudié une autre piste pour les bouteilles : n'autoriser que la
conversion d'un fût en caisses, puis les caisses en bouteilles. Elle simplifiait le
contrat, mais nous l'avons abandonnée au profit de la réduction du cooldown, pour garder
la possibilité de tirer des bouteilles directement d'un fût.

## 9. IPFS et métadonnées

Deux types de fichiers sont stockés sur IPFS via l'API v3 de Pinata (réseau public) :

- **le certificat PDF**, émis lors de la certification. Son CID est enregistré par le
  certificateur dans `certificateCid` (le champ `hash` du sujet) ;
- **le JSON de métadonnées**, dont le CID est donné au mint et renvoyé par `tokenURI`.

Le JSON décrit **le vin**, pas le format :

```json
{
  "name": "Château Vent d'Ouest, grand cru 2015",
  "description": "Pauillac à dominante cabernet sauvignon, millésime solaire, élevé 20 mois en fût neuf.",
  "wineType": "Rouge",
  "vintage": 2015,
  "origin": "Pauillac, Bordeaux, France",
  "grapes": ["Cabernet sauvignon", "Merlot"],
  "attributes": [
    { "trait_type": "Type de vin", "value": "Rouge" },
    { "trait_type": "Millésime", "value": 2015 },
    { "trait_type": "Origine", "value": "Pauillac, Bordeaux, France" },
    { "trait_type": "Cépages", "value": "Cabernet sauvignon, Merlot" }
  ]
}
```

Les caisses et les bouteilles réutilisent le CID de leur fût. Écrire « Fût » ou une valeur
dans ce JSON serait donc faux pour une bouteille. Les données qui changent (format,
valeur, propriétaires, localisation, certificat) sont lues dans le contrat. Le tableau
`attributes` suit le format habituel des NFT, pour que les wallets affichent les infos.

Un fichier IPFS est identifié par son hash : modifier un certificat produit un autre CID,
ce qui se verrait immédiatement en le comparant à celui stocké dans le contrat.

Les trois vins de démo (`ipfs/wines.json`) et leurs certificats sont fictifs. Le script
`npm run upload` envoie les certificats puis les JSON, et enregistre les CID dans
`ipfs/cids.json`.

## 10. Sécurité

- **Contrôle d'accès** : chaque fonction sensible est protégée par `onlyRole`. Les
  conversions et les offres vérifient en plus que l'appelant est propriétaire (`NotTokenOwner`).
- **Pas de contournement** : les règles sont dans `_update` et `transferFrom`, par où
  passent tous les transferts ERC-721.
- **Ordre des opérations** : dans `acceptSwap`, l'offre est fermée avant les transferts.
  Nous utilisons `_mint` et `_transfer`, qui n'appellent pas de contrat externe
  (contrairement à `_safeMint`), et le contrat ne détient jamais d'ETH.
- **Offres périmées** : si le proposeur a cédé son token depuis son offre, l'acceptation
  échoue au lieu de prendre le token de quelqu'un d'autre.
- **Regroupement** : la caisse perd la certification si une seule bouteille n'est pas
  certifiée, et une même bouteille passée deux fois fait échouer la transaction.
- **Custom errors** : plus économes en gas que des messages texte, et décodées par le front.
- **Front** : le texte venant de la blockchain est échappé avant d'être inséré dans la page.
- **Secrets** : clé privée et clé Pinata uniquement dans `.env`, exclu de git.

## 11. Tests et couverture

Les tests utilisent une fixture commune (`test/fixtures.js`) qui déploie le contrat,
attribue les rôles et fournit des fonctions pour créer et certifier un fût. Le temps est
avancé avec `time.increase` pour tester le cooldown et le lock sans attendre.

| Fichier | Tests | Contenu |
|---|---|---|
| `WineNFT.socle.test.js` | 34 | Déploiement, mint, `tokenURI`, certification, localisation, transferts, cooldown, limite |
| `WineNFT.conversions.test.js` | 38 | Mise en caisses, tirage de bouteilles, éclatement, regroupement |
| `WineNFT.swap.test.js` | 23 | Proposition, acceptation, annulation, limite pendant un échange |
| **Total** | **95** | |

Chaque règle est testée dans le cas nominal et dans ses cas d'échec : certification
manquante, limite dépassée, cooldown, lock, conversion invalide, mauvais type de token,
appelant non propriétaire, rôle manquant, offre fermée ou annulée.

Couverture mesurée avec `npm run coverage` (solidity-coverage) :

| Fichier | Instructions | Branches | Fonctions | Lignes |
|---|---|---|---|---|
| `IWineNFT.sol` | 100 % | 100 % | 100 % | 100 % |
| `WineNFT.sol` | 100 % | 100 % | 100 % | 100 % |

## 12. Interface web

L'interface (`frontend/`) est en JavaScript simple avec Vite et ethers v6. Elle lit
l'adresse et l'ABI dans `deployments/` et choisit le fichier selon le réseau de MetaMask.
Le code est découpé en un module par partie de l'écran (`account.js`, `tokens.js`,
`swaps.js`, `tokenDetails.js`, `forms.js`), plus des modules communs pour MetaMask
(`wallet.js`), les transactions, les messages d'erreur et l'affichage.

| Partie | Contenu |
|---|---|
| Mon compte | Adresse, réseau, rôles, volume détenu sur la limite, compte à rebours du cooldown |
| Vérifier un token | Fiche complète d'un token pour n'importe quel compte : vin, format, propriétaire, certificateur, localisation, fût d'origine, anciens propriétaires, liens IPFS |
| Mes tokens | Transfert, mise en caisses ou en bouteilles, éclatement, sélection de 12 bouteilles, proposition d'échange |
| Échanges ouverts | Boutons accepter ou annuler selon le compte |
| Producteur, certificateur, admin | Formulaires affichés seulement si le compte a le rôle |

Le contrat n'a pas de fonction d'énumération : la liste des tokens d'un compte est
reconstruite à partir des events `Transfer`, puis filtrée avec `ownerOf`. Les offres
d'échange sont retrouvées de la même façon avec `SwapProposed`.

Les custom errors du contrat sont traduites en messages lisibles, par exemple
« Le token #4 est verrouillé jusqu'à 11:23:54 » ou « Limite de possession dépassée ».

L'interface a été testée de bout en bout sur un nœud Hardhat local, dans un navigateur
automatisé : mise en caisses, fiche d'un token, transfert, erreurs de cooldown et
d'adresse, offre et acceptation d'échange, éclatement puis regroupement, création de fût.

## 13. Déploiement et coût en gas

Le contrat est déployé sur Sepolia :

| | |
|---|---|
| Adresse | `0x3A2168BE46743cF691785aE9bFFA8f12a3B2015D` |
| Bloc | 12409180 |
| Paramètres | cooldown 30 s, lock 600 s, limite 175 000 cl |

Une première version, identique mais écrite en un seul fichier, avait été déployée à
`0xe2B21B9ac2c9DFc8C8179B46F258A8c37D64e652`. Nous l'avons redéployée après avoir découpé le contrat, pour que le
code en ligne corresponde exactement aux sources du dépôt. L'ancienne adresse n'est plus utilisée.

`scripts/deploy.js` déploie et écrit `deployments/<réseau>.json`. `scripts/seed.js`
attribue les rôles puis crée et certifie un fût par vin de démo. Sur Sepolia, il n'y a
qu'un compte : le déployeur a donc les rôles admin, producteur et certificateur.

Coût mesuré des conversions, avec des noms et des CID de taille réelle :

| Opération | Gas |
|---|---|
| Fût → 25 caisses | 11 447 012 |
| 30 bouteilles tirées d'un fût | 13 703 396 |
| Caisse → 12 bouteilles | 5 534 983 |
| 12 bouteilles → caisse | 877 621 |

Chaque token créé coûte environ 450 000 gas, parce qu'il recopie les chaînes du vin
(nom, origine, CID, localisation). Depuis la mise à jour Fusaka, une transaction est
plafonnée à 2^24 gas, soit environ 16,7 millions. C'est pour cela que nous limitons le
tirage à 25 bouteilles par appel (`MAX_BOTTLES_PER_CALL`).

Sur Sepolia, MetaMask estimait les frais d'un tirage de 25 bouteilles à environ 146 $,
en convertissant les SepoliaETH comme s'ils étaient de vrais ETH. Sur le réseau principal,
ce serait le vrai prix.

## 14. Limites et pistes d'amélioration

- **Confiance dans le certificateur** : la blockchain ne vérifie pas le monde physique.
  On pourrait exiger plusieurs certificateurs indépendants, ou relier chaque bouteille à
  une puce NFC.
- **Coût du gas** : les conversions sont chères (partie 13). Deux pistes : déployer sur un
  réseau de couche 2 (Arbitrum, Optimism, Base…), et ne plus recopier les infos du vin
  dans chaque bouteille mais les lire depuis le fût d'origine.
- **Historique des propriétaires** : stocker la liste dans le contrat coûte du gas à
  chaque transfert. C'est un compromis assumé pour la lire directement on-chain.
- **Pas d'énumération** : le front reconstruit les listes à partir des events. Avec
  beaucoup de tokens, il faudrait `ERC721Enumerable` ou un indexeur comme The Graph.
- **Offres d'échange sans expiration** : une offre reste ouverte jusqu'à son acceptation
  ou son annulation. On pourrait ajouter une date limite.
- **Paiement** : la première version gère les transferts et les échanges, pas la vente
  contre de l'ETH.
- **Formats simplifiés** : une vraie palette contient des centaines de bouteilles ; nous
  nous arrêtons à la caisse de 12.
- **Hébergement IPFS** : les fichiers sont épinglés chez un seul service (Pinata). Il
  faudrait les épingler aussi ailleurs pour ne pas dépendre de lui.

## 15. Écarts avec le document de présentation

Le document de présentation et la première version de l'interface `IWineNFT` ont été
écrits avant le développement. Ces points ont changé :

| Point | Prévu au départ | Version finale |
|---|---|---|
| Limite de possession | 50 L | 1750 L |
| Cooldown | 5 minutes | 30 secondes |
| Mise en bouteille | 300 bouteilles d'un coup | 25 bouteilles au maximum par appel, fût brûlé quand il est vide |
| `mintBarrel` | localisation et certificat au mint | fixés par le certificateur avec `certify` |
| Métadonnées | JSON avec type et valeur | JSON du vin uniquement, type et valeur lus dans le contrat |

## 16. Conclusion

Le contrat répond aux six contraintes du sujet : tokens à trois niveaux, échanges et
conversions encadrés, limite de possession, cooldown et lock, métadonnées et certificats
sur IPFS, et 95 tests avec une couverture de 100 %. La DApp est déployée sur Sepolia et
utilisable depuis l'interface web avec MetaMask.

Le principal enseignement du projet est le coût du stockage on-chain : recopier les
infos du vin dans chaque bouteille rend la lecture simple, mais coûte cher en gas.
C'est le premier point que nous changerions dans une version suivante.
