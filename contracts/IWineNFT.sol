// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

interface IWineNFT {
    enum TokenType { Fut, Caisse, Bouteille }
    enum WineType { Rouge, Blanc, Rose }

    struct WineInfo {
        string name;
        TokenType tokenType;
        uint256 value;
        string certificateCid;
        string metadataCid;
        address[] previousOwners;
        uint64 createdAt;
        uint64 lastTransferAt;
        WineType wineType;
        uint16 vintage;
        string origin;
        string currentLocation;
        address certifiedBy;
        uint256 parentTokenId;
    }

    struct SwapOffer {
        address proposer;
        uint256 offeredTokenId;
        uint256 requestedTokenId;
        bool open;
    }

    event BarrelMinted(uint256 indexed tokenId, address indexed producer);
    event TokenCertified(uint256 indexed tokenId, address indexed certifier, string certificateCid);
    event LocationUpdated(uint256 indexed tokenId, address indexed certifier, string location);
    event BarrelBottled(uint256 indexed barrelId, TokenType target, uint256[] newTokenIds);
    event BottlesGrouped(uint256[] bottleIds, uint256 indexed caseId);
    event CaseSplit(uint256 indexed caseId, uint256[] bottleIds);
    event SwapProposed(uint256 indexed swapId, address indexed proposer, uint256 offeredTokenId, uint256 requestedTokenId);
    event SwapAccepted(uint256 indexed swapId);
    event SwapCancelled(uint256 indexed swapId);

    error NotCertified(uint256 tokenId);
    error AlreadyCertified(uint256 tokenId);
    error HoldingLimitExceeded(address account, uint256 volume, uint256 limit);
    error CooldownActive(address account, uint256 availableAt);
    error TokenLocked(uint256 tokenId, uint256 unlockAt);
    error NotTokenOwner(uint256 tokenId, address caller);
    error InvalidTokenType(uint256 tokenId);
    error InvalidConversion();
    error VolumeMismatch();
    error SwapNotOpen(uint256 swapId);
    error NotSwapParty(uint256 swapId, address caller);
    error InvalidSwap();

    // Production et certification
    function mintBarrel(
        string calldata name,
        uint256 value,
        WineType wineType,
        uint16 vintage,
        string calldata origin,
        string calldata metadataCid
    ) external returns (uint256 tokenId);

    function certify(uint256 tokenId, string calldata location, string calldata certificateCid) external;
    function setLocation(uint256 tokenId, string calldata location) external;

    // Conversions

    /// @notice Convertit un fut en 25 caisses (irreversible).
    /// @dev La valeur du fut est repartie equitablement entre les caisses creees.
    function bottleBarrelToCases(uint256 barrelId) external returns (uint256[] memory caseIds);

    /// @notice Tire `count` bouteilles d'un fut (irreversible).
    /// @dev 300 bouteilles d'un coup depassent la limite de gas d'un bloc, donc
    /// on appelle la fonction plusieurs fois. Le fut garde son volume restant
    /// et il est brule quand il est vide.
    function bottleBarrelToBottles(uint256 barrelId, uint256 count) external returns (uint256[] memory bottleIds);

    /// @notice Regroupe 12 bouteilles identiques en une caisse.
    /// @dev La valeur de la caisse est la somme de la valeur des bouteilles.
    function groupBottles(uint256[] calldata bottleIds) external returns (uint256 caseId);

    /// @notice Eclate une caisse en 12 bouteilles.
    /// @dev La valeur de la caisse est repartie equitablement entre les bouteilles.
    function splitCase(uint256 caseId) external returns (uint256[] memory bottleIds);

    // Echange direct
    function proposeSwap(uint256 offeredTokenId, uint256 requestedTokenId) external returns (uint256 swapId);
    function acceptSwap(uint256 swapId) external;
    function cancelSwap(uint256 swapId) external;
    function getSwap(uint256 swapId) external view returns (SwapOffer memory);

    // Lecture
    function getWineInfo(uint256 tokenId) external view returns (WineInfo memory);
    function volumeOf(TokenType tokenType) external pure returns (uint256 centiliters);
    function holdingOf(address account) external view returns (uint256 centiliters);
    function tokenVolume(uint256 tokenId) external view returns (uint256 centiliters);
    function nextActionAt(address account) external view returns (uint256 timestamp);

    // Configuration
    function cooldownDuration() external view returns (uint256 seconds_);
    function lockDuration() external view returns (uint256 seconds_);
    function holdingLimit() external view returns (uint256 centiliters);
    function lockedUntil(uint256 tokenId) external view returns (uint256 timestamp);
}
