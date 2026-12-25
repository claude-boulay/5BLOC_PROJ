// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {WineBase} from "./WineBase.sol";

// Echange direct d'un token contre un autre de meme volume.
abstract contract WineSwaps is WineBase {
    uint256 internal _nextSwapId = 1;
    mapping(uint256 => SwapOffer) internal _swaps;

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

    function getSwap(uint256 swapId) external view returns (SwapOffer memory) {
        return _swaps[swapId];
    }
}
