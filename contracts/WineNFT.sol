// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {WineConversions} from "./WineConversions.sol";
import {WineSwaps} from "./WineSwaps.sol";
import {WineBase} from "./WineBase.sol";

// Contrat deploye. Il ajoute la creation des futs et la certification
// aux regles, conversions et echanges herites.
contract WineNFT is WineConversions, WineSwaps {
    constructor(uint256 cooldown_, uint256 lockDuration_, uint256 holdingLimit_)
        WineBase(cooldown_, lockDuration_, holdingLimit_)
    {}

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
}
