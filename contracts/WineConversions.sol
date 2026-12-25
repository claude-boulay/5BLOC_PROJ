// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {WineBase} from "./WineBase.sol";

// Conversions entre fut, caisses et bouteilles.
// Chaque conversion brule les tokens d'origine puis cree les nouveaux dans la meme transaction.
abstract contract WineConversions is WineBase {
    // Chaque token recopie les infos du vin, environ 450 000 gas avec de vrais CID.
    // A 25 par appel on reste sous le plafond de gas par transaction (2^24 depuis Fusaka).
    uint256 public constant MAX_BOTTLES_PER_CALL = 25;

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
}
