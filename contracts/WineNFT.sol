// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {IWineNFT} from "./IWineNFT.sol";

contract WineNFT is ERC721, AccessControl, IWineNFT {
    bytes32 public constant PRODUCER_ROLE = keccak256("PRODUCER_ROLE");
    bytes32 public constant CERTIFIER_ROLE = keccak256("CERTIFIER_ROLE");

    // Volumes en centilitres
    uint256 private constant BARREL_VOLUME = 22500;
    uint256 private constant CASE_VOLUME = 900;
    uint256 private constant BOTTLE_VOLUME = 75;

    // Chaque token recopie les infos du vin, environ 450 000 gas avec de vrais CID.
    // A 25 par appel on reste sous le plafond de gas par transaction (2^24 depuis Fusaka).
    uint256 public constant MAX_BOTTLES_PER_CALL = 25;

    uint256 private _cooldownDuration;
    uint256 private _lockDuration;
    uint256 private _holdingLimit;

    // On commence a 1 pour que parentTokenId = 0 veuille dire "pas de parent"
    uint256 private _nextTokenId = 1;

    mapping(uint256 => WineInfo) private _wines;
    mapping(uint256 => uint256) private _volumes;
    mapping(uint256 => uint256) private _lockedUntil;
    mapping(address => uint256) private _holdings;
    mapping(address => uint256) private _lastActionAt;

    uint256 private _nextSwapId = 1;
    mapping(uint256 => SwapOffer) private _swaps;

    // Pendant un echange les deux tokens ont le meme volume, donc le volume
    // detenu par chacun ne change pas. On coupe la verification de la limite
    // le temps des deux transferts.
    bool private _swapInProgress;

    constructor(uint256 cooldown_, uint256 lockDuration_, uint256 holdingLimit_)
        ERC721("Grand Cru", "WINE")
    {
        _cooldownDuration = cooldown_;
        _lockDuration = lockDuration_;
        _holdingLimit = holdingLimit_;
        _grantRole(DEFAULT_ADMIN_ROLE, msg.sender);
    }

    // ---------- Production et certification ----------

    function mintBarrel(
        string calldata name,
        uint256 value,
        WineType wineType,
        uint16 vintage,
        string calldata origin,
        string calldata metadataCid
    ) external onlyRole(PRODUCER_ROLE) returns (uint256 tokenId) {
        tokenId = _nextTokenId++;

        WineInfo storage wine = _wines[tokenId];
        wine.name = name;
        wine.tokenType = TokenType.Fut;
        wine.value = value;
        wine.metadataCid = metadataCid;
        wine.createdAt = uint64(block.timestamp);
        wine.lastTransferAt = uint64(block.timestamp);
        wine.wineType = wineType;
        wine.vintage = vintage;
        wine.origin = origin;

        // le volume doit etre connu avant le mint, _update s'en sert
        _volumes[tokenId] = BARREL_VOLUME;
        _mint(msg.sender, tokenId);

        emit BarrelMinted(tokenId, msg.sender);
    }

    function certify(uint256 tokenId, string calldata location, string calldata certificateCid)
        external
        onlyRole(CERTIFIER_ROLE)
    {
        _requireOwned(tokenId);
        WineInfo storage wine = _wines[tokenId];
        if (wine.certifiedBy != address(0)) revert AlreadyCertified(tokenId);

        wine.certifiedBy = msg.sender;
        wine.certificateCid = certificateCid;
        wine.currentLocation = location;

        emit TokenCertified(tokenId, msg.sender, certificateCid);
        emit LocationUpdated(tokenId, msg.sender, location);
    }

    function setLocation(uint256 tokenId, string calldata location) external onlyRole(CERTIFIER_ROLE) {
        _requireOwned(tokenId);
        if (_wines[tokenId].certifiedBy == address(0)) revert NotCertified(tokenId);

        _wines[tokenId].currentLocation = location;
        emit LocationUpdated(tokenId, msg.sender, location);
    }

    // ---------- Conversions ----------

    function bottleBarrelToCases(uint256 barrelId)
        external
        onlyRole(PRODUCER_ROLE)
        returns (uint256[] memory caseIds)
    {
        _requireOwnerOf(barrelId);
        if (_wines[barrelId].tokenType != TokenType.Fut) revert InvalidTokenType(barrelId);
        // un fut deja entame ne donne plus 25 caisses
        if (_volumes[barrelId] != BARREL_VOLUME) revert InvalidConversion();

        _useCooldown(msg.sender);

        uint256 caseCount = BARREL_VOLUME / CASE_VOLUME;
        uint256 barrelValue = _wines[barrelId].value;

        _burn(barrelId);

        caseIds = new uint256[](caseCount);
        for (uint256 i = 0; i < caseCount; i++) {
            caseIds[i] = _mintFrom(barrelId, TokenType.Caisse, _share(barrelValue, caseCount, i), barrelId);
        }

        emit BarrelBottled(barrelId, TokenType.Caisse, caseIds);
    }

    function bottleBarrelToBottles(uint256 barrelId, uint256 count)
        external
        onlyRole(PRODUCER_ROLE)
        returns (uint256[] memory bottleIds)
    {
        _requireOwnerOf(barrelId);
        if (_wines[barrelId].tokenType != TokenType.Fut) revert InvalidTokenType(barrelId);

        uint256 remaining = _volumes[barrelId];
        uint256 drawnVolume = count * BOTTLE_VOLUME;
        if (count == 0 || count > MAX_BOTTLES_PER_CALL || drawnVolume > remaining) revert InvalidConversion();

        _useCooldown(msg.sender);

        // la valeur des bouteilles tirees est prise au prorata du volume restant
        WineInfo storage barrel = _wines[barrelId];
        uint256 drawnValue = barrel.value * drawnVolume / remaining;
        barrel.value -= drawnValue;
        _volumes[barrelId] = remaining - drawnVolume;
        _holdings[msg.sender] -= drawnVolume;

        bottleIds = new uint256[](count);
        for (uint256 i = 0; i < count; i++) {
            bottleIds[i] = _mintFrom(barrelId, TokenType.Bouteille, _share(drawnValue, count, i), barrelId);
        }

        if (_volumes[barrelId] == 0) {
            _burn(barrelId);
        }

        emit BarrelBottled(barrelId, TokenType.Bouteille, bottleIds);
    }

    function groupBottles(uint256[] calldata bottleIds) external returns (uint256 caseId) {
        uint256 bottlesPerCase = CASE_VOLUME / BOTTLE_VOLUME;
        if (bottleIds.length != bottlesPerCase) revert InvalidConversion();

        uint256 firstId = bottleIds[0];
        bytes32 wineKey = _wineKey(firstId);
        uint256 parentId = _wines[firstId].parentTokenId;
        bool allCertified = true;
        uint256 totalValue;

        for (uint256 i = 0; i < bottleIds.length; i++) {
            uint256 bottleId = bottleIds[i];
            _requireOwnerOf(bottleId);

            WineInfo storage bottle = _wines[bottleId];
            if (bottle.tokenType != TokenType.Bouteille) revert InvalidTokenType(bottleId);
            if (_wineKey(bottleId) != wineKey) revert InvalidConversion();

            if (bottle.certifiedBy == address(0)) allCertified = false;
            if (bottle.parentTokenId != parentId) parentId = 0;
            totalValue += bottle.value;
        }

        _useCooldown(msg.sender);

        // On recopie le vin de la premiere bouteille avant de la bruler
        WineInfo storage model = _wines[firstId];
        caseId = _nextTokenId++;
        WineInfo storage newCase = _wines[caseId];
        _copyWine(model, newCase);
        newCase.tokenType = TokenType.Caisse;
        newCase.value = totalValue;
        newCase.parentTokenId = parentId;
        newCase.createdAt = uint64(block.timestamp);
        newCase.lastTransferAt = uint64(block.timestamp);
        if (!allCertified) {
            // une bouteille non certifiee ne doit pas profiter du certificat des autres
            newCase.certifiedBy = address(0);
            newCase.certificateCid = "";
        }

        for (uint256 i = 0; i < bottleIds.length; i++) {
            _burn(bottleIds[i]);
        }

        _volumes[caseId] = CASE_VOLUME;
        _mint(msg.sender, caseId);

        emit BottlesGrouped(bottleIds, caseId);
    }

    function splitCase(uint256 caseId) external returns (uint256[] memory bottleIds) {
        _requireOwnerOf(caseId);
        if (_wines[caseId].tokenType != TokenType.Caisse) revert InvalidTokenType(caseId);

        _useCooldown(msg.sender);

        uint256 bottleCount = CASE_VOLUME / BOTTLE_VOLUME;
        uint256 caseValue = _wines[caseId].value;
        uint256 barrelId = _wines[caseId].parentTokenId;

        _burn(caseId);

        bottleIds = new uint256[](bottleCount);
        for (uint256 i = 0; i < bottleCount; i++) {
            bottleIds[i] = _mintFrom(caseId, TokenType.Bouteille, _share(caseValue, bottleCount, i), barrelId);
        }

        emit CaseSplit(caseId, bottleIds);
    }

    // Cree un token qui reprend le vin, la certification et la localisation de `sourceId`
    function _mintFrom(uint256 sourceId, TokenType tokenType, uint256 value, uint256 parentId)
        internal
        returns (uint256 tokenId)
    {
        tokenId = _nextTokenId++;

        WineInfo storage wine = _wines[tokenId];
        _copyWine(_wines[sourceId], wine);
        wine.tokenType = tokenType;
        wine.value = value;
        wine.parentTokenId = parentId;
        wine.createdAt = uint64(block.timestamp);
        wine.lastTransferAt = uint64(block.timestamp);

        _volumes[tokenId] = volumeOf(tokenType);
        _mint(msg.sender, tokenId);
    }

    function _copyWine(WineInfo storage source, WineInfo storage target) private {
        target.name = source.name;
        target.wineType = source.wineType;
        target.vintage = source.vintage;
        target.origin = source.origin;
        target.metadataCid = source.metadataCid;
        target.certificateCid = source.certificateCid;
        target.certifiedBy = source.certifiedBy;
        target.currentLocation = source.currentLocation;
    }

    // Part numero `index` quand on divise `total` en `parts`. Le reste va a la premiere part.
    function _share(uint256 total, uint256 parts, uint256 index) private pure returns (uint256) {
        uint256 share = total / parts;
        if (index == 0) share += total % parts;
        return share;
    }

    function _wineKey(uint256 tokenId) private view returns (bytes32) {
        WineInfo storage wine = _wines[tokenId];
        return keccak256(abi.encode(wine.name, wine.origin, wine.wineType, wine.vintage));
    }

    function _requireOwnerOf(uint256 tokenId) private view {
        if (ownerOf(tokenId) != msg.sender) revert NotTokenOwner(tokenId, msg.sender);
    }

    // ---------- Echange direct ----------

    // Pas de depot: chacun garde son token jusqu'a l'acceptation.
    function proposeSwap(uint256 offeredTokenId, uint256 requestedTokenId) external returns (uint256 swapId) {
        _requireOwnerOf(offeredTokenId);
        if (ownerOf(requestedTokenId) == msg.sender) revert InvalidSwap();
        if (_volumes[offeredTokenId] != _volumes[requestedTokenId]) revert VolumeMismatch();
        if (_wines[offeredTokenId].certifiedBy == address(0)) revert NotCertified(offeredTokenId);
        if (_wines[requestedTokenId].certifiedBy == address(0)) revert NotCertified(requestedTokenId);

        swapId = _nextSwapId++;
        _swaps[swapId] = SwapOffer({
            proposer: msg.sender,
            offeredTokenId: offeredTokenId,
            requestedTokenId: requestedTokenId,
            open: true
        });

        emit SwapProposed(swapId, msg.sender, offeredTokenId, requestedTokenId);
    }

    function acceptSwap(uint256 swapId) external {
        SwapOffer storage offer = _swaps[swapId];
        if (!offer.open) revert SwapNotOpen(swapId);
        if (ownerOf(offer.requestedTokenId) != msg.sender) revert NotSwapParty(swapId, msg.sender);

        address proposer = offer.proposer;
        // le proposeur a pu ceder son token depuis l'offre
        if (ownerOf(offer.offeredTokenId) != proposer) revert NotTokenOwner(offer.offeredTokenId, proposer);

        offer.open = false;

        _useCooldown(proposer);
        _useCooldown(msg.sender);

        _swapInProgress = true;
        _transfer(proposer, msg.sender, offer.offeredTokenId);
        _transfer(msg.sender, proposer, offer.requestedTokenId);
        _swapInProgress = false;

        emit SwapAccepted(swapId);
    }

    function cancelSwap(uint256 swapId) external {
        SwapOffer storage offer = _swaps[swapId];
        if (!offer.open) revert SwapNotOpen(swapId);
        if (offer.proposer != msg.sender) revert NotSwapParty(swapId, msg.sender);

        offer.open = false;
        emit SwapCancelled(swapId);
    }

    // ---------- Transferts ----------

    // safeTransferFrom passe aussi par transferFrom dans OpenZeppelin 5,
    // donc le cooldown est verifie pour tous les transferts ERC-721.
    function transferFrom(address from, address to, uint256 tokenId) public override {
        _useCooldown(from);
        _useCooldown(to);
        super.transferFrom(from, to, tokenId);
    }

    // Appele pour chaque mint, transfert et burn.
    // Le cooldown n'est pas gere ici: une conversion fait plusieurs mints dans
    // la meme transaction et bloquerait sur son propre cooldown.
    function _update(address to, uint256 tokenId, address auth) internal override returns (address) {
        uint256 unlockAt = _lockedUntil[tokenId];
        address from = super._update(to, tokenId, auth);
        uint256 volume = _volumes[tokenId];

        if (from != address(0) && to != address(0)) {
            WineInfo storage wine = _wines[tokenId];
            if (wine.certifiedBy == address(0)) revert NotCertified(tokenId);
            if (block.timestamp < unlockAt) revert TokenLocked(tokenId, unlockAt);

            wine.previousOwners.push(from);
            wine.lastTransferAt = uint64(block.timestamp);
        }

        if (from != address(0)) {
            _holdings[from] -= volume;
        }

        if (to != address(0)) {
            _holdings[to] += volume;
            if (!_swapInProgress && !hasRole(PRODUCER_ROLE, to) && _holdings[to] > _holdingLimit) {
                revert HoldingLimitExceeded(to, _holdings[to], _holdingLimit);
            }
            _lockedUntil[tokenId] = block.timestamp + _lockDuration;
        } else {
            delete _lockedUntil[tokenId];
        }

        return from;
    }

    function _useCooldown(address account) internal {
        uint256 last = _lastActionAt[account];
        if (last != 0 && block.timestamp < last + _cooldownDuration) {
            revert CooldownActive(account, last + _cooldownDuration);
        }
        _lastActionAt[account] = block.timestamp;
    }

    // ---------- Lecture ----------

    // Les infos d'un token brule restent lisibles pour garder le lien
    // entre un fut et ses bouteilles.
    function getWineInfo(uint256 tokenId) external view returns (WineInfo memory) {
        if (_wines[tokenId].createdAt == 0) revert ERC721NonexistentToken(tokenId);
        return _wines[tokenId];
    }

    function getSwap(uint256 swapId) external view returns (SwapOffer memory) {
        return _swaps[swapId];
    }

    function tokenURI(uint256 tokenId) public view override returns (string memory) {
        _requireOwned(tokenId);
        return string.concat("ipfs://", _wines[tokenId].metadataCid);
    }

    function volumeOf(TokenType tokenType) public pure returns (uint256) {
        if (tokenType == TokenType.Fut) return BARREL_VOLUME;
        if (tokenType == TokenType.Caisse) return CASE_VOLUME;
        return BOTTLE_VOLUME;
    }

    function tokenVolume(uint256 tokenId) external view returns (uint256) {
        return _volumes[tokenId];
    }

    function holdingOf(address account) external view returns (uint256) {
        return _holdings[account];
    }

    function nextActionAt(address account) external view returns (uint256) {
        uint256 last = _lastActionAt[account];
        if (last == 0) return 0;
        return last + _cooldownDuration;
    }

    // ---------- Configuration ----------

    function cooldownDuration() external view returns (uint256) {
        return _cooldownDuration;
    }

    function lockDuration() external view returns (uint256) {
        return _lockDuration;
    }

    function holdingLimit() external view returns (uint256) {
        return _holdingLimit;
    }

    function lockedUntil(uint256 tokenId) external view returns (uint256) {
        return _lockedUntil[tokenId];
    }

    function supportsInterface(bytes4 interfaceId)
        public
        view
        override(ERC721, AccessControl)
        returns (bool)
    {
        return super.supportsInterface(interfaceId);
    }
}
