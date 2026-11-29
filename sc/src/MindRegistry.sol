// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Initializable} from "@openzeppelin/contracts-upgradeable/proxy/utils/Initializable.sol";
import {UUPSUpgradeable} from "@openzeppelin/contracts-upgradeable/proxy/utils/UUPSUpgradeable.sol";
import {Ownable2StepUpgradeable} from "@openzeppelin/contracts-upgradeable/access/Ownable2StepUpgradeable.sol";
import {ReentrancyGuardTransient} from "@openzeppelin/contracts/utils/ReentrancyGuardTransient.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

/// @title HelloFugu Mind registry
/// @notice Records Mind <-> owner <-> wallet <-> skills, plus the Mind's ERC-8004 agent id and Self Agent ID.
/// No custody: a Mind's funds live in its Altana smart agentic wallet; this contract only records the address.
/// Skills can carry a price in an allowlisted stablecoin, paid from the owner to the publisher on equip.
/// @custom:oz-upgrades-from-none
contract MindRegistry is Initializable, UUPSUpgradeable, Ownable2StepUpgradeable, ReentrancyGuardTransient {
    using SafeERC20 for IERC20;

    uint256 public constant MAX_ID_LEN = 64;
    uint256 public constant MAX_URI_LEN = 256;
    uint256 public constant MAX_SKILLS_PER_MIND = 32;
    uint256 public constant MAX_MINDS_PER_OWNER = 100;
    uint256 public constant MAX_PAGE = 50;

    struct Mind {
        address owner;
        address wallet; // Altana smart agentic wallet (or any address the owner picks)
        uint256 agentId; // ERC-8004 identity registry token id, 0 = not linked yet
        uint256 selfAgentId; // Self Agent ID, 0 = not linked yet
        string metadataUri;
        string[] skills;
    }

    struct Skill {
        address publisher;
        address priceToken; // address(0) = free
        uint256 price; // in priceToken's own decimals
        string metadataUri;
    }

    /// @custom:storage-location erc7201:hellofugu.storage.MindRegistry
    struct RegistryStorage {
        mapping(string => Mind) minds;
        mapping(address => string[]) mindsByOwner;
        mapping(string => Skill) skills;
        mapping(address => bool) priceTokens;
        uint256 totalMinds;
    }

    // keccak256(abi.encode(uint256(keccak256("hellofugu.storage.MindRegistry")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 private constant STORAGE_SLOT = 0xe9145a20de77faca752e78979674f1aced80e050e79e1f1aa77eef780f742300;

    event MindRegistered(string mindId, address indexed owner, address indexed wallet);
    event MindLinked(string mindId, uint256 agentId, uint256 selfAgentId);
    event WalletSet(string mindId, address indexed wallet);
    event SkillPublished(string skillId, address indexed publisher, address priceToken, uint256 price);
    event SkillEquipped(string mindId, string skillId, address indexed publisher, address priceToken, uint256 price);
    event SkillUnequipped(string mindId, string skillId);
    event PriceTokenSet(address indexed token, bool allowed);

    error InvalidId();
    error UriTooLong();
    error ZeroAddress();
    error MindExists();
    error MindNotFound();
    error NotMindOwner();
    error OwnerMindLimit();
    error SkillExists();
    error SkillNotFound();
    error SkillAlreadyEquipped();
    error SkillNotEquipped();
    error SkillLimit();
    error TokenNotAllowed();

    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor() {
        _disableInitializers();
    }

    function initialize(address admin) external initializer {
        if (admin == address(0)) revert ZeroAddress();
        __Ownable_init(admin);
        __Ownable2Step_init();
    }

    function version() external pure returns (string memory) {
        return "0.1.0";
    }

    // ---------------------------------------------------------------- admin

    function setPriceToken(address token, bool allowed) external onlyOwner {
        if (token == address(0)) revert ZeroAddress();
        _s().priceTokens[token] = allowed;
        emit PriceTokenSet(token, allowed);
    }

    function _authorizeUpgrade(address) internal override onlyOwner {}

    // ---------------------------------------------------------------- minds

    function registerMind(string calldata mindId, string calldata metadataUri, address wallet) external {
        _requireValidId(mindId);
        _requireValidUri(metadataUri);
        if (wallet == address(0)) revert ZeroAddress();
        RegistryStorage storage s = _s();
        if (s.minds[mindId].owner != address(0)) revert MindExists();
        string[] storage owned = s.mindsByOwner[msg.sender];
        if (owned.length >= MAX_MINDS_PER_OWNER) revert OwnerMindLimit();

        Mind storage m = s.minds[mindId];
        m.owner = msg.sender;
        m.wallet = wallet;
        m.metadataUri = metadataUri;
        owned.push(mindId);
        unchecked {
            s.totalMinds++;
        }
        emit MindRegistered(mindId, msg.sender, wallet);
    }

    /// @notice Links the Mind to its ERC-8004 agent id and Self Agent ID (either may be 0 to leave unset).
    function linkIdentity(string calldata mindId, uint256 agentId, uint256 selfAgentId) external {
        Mind storage m = _ownedMind(mindId);
        m.agentId = agentId;
        m.selfAgentId = selfAgentId;
        emit MindLinked(mindId, agentId, selfAgentId);
    }

    function setWallet(string calldata mindId, address wallet) external {
        if (wallet == address(0)) revert ZeroAddress();
        _ownedMind(mindId).wallet = wallet;
        emit WalletSet(mindId, wallet);
    }

    // ---------------------------------------------------------------- skills

    function publishSkill(string calldata skillId, string calldata metadataUri, address priceToken, uint256 price)
        external
    {
        _requireValidId(skillId);
        _requireValidUri(metadataUri);
        RegistryStorage storage s = _s();
        if (s.skills[skillId].publisher != address(0)) revert SkillExists();
        if (price > 0 && !s.priceTokens[priceToken]) revert TokenNotAllowed();
        if (price == 0) priceToken = address(0);
        s.skills[skillId] =
            Skill({publisher: msg.sender, priceToken: priceToken, price: price, metadataUri: metadataUri});
        emit SkillPublished(skillId, msg.sender, priceToken, price);
    }

    /// @notice Equips a skill on a Mind the caller owns. A priced skill is paid from the caller to the publisher
    /// (approve this contract for the price first). Equipping again after an unequip pays again.
    function equipSkill(string calldata mindId, string calldata skillId) external nonReentrant {
        RegistryStorage storage s = _s();
        Skill memory skill = s.skills[skillId];
        if (skill.publisher == address(0)) revert SkillNotFound();
        Mind storage m = _ownedMind(mindId);
        uint256 n = m.skills.length;
        if (n >= MAX_SKILLS_PER_MIND) revert SkillLimit();
        bytes32 h = keccak256(bytes(skillId));
        for (uint256 i; i < n; ++i) {
            if (keccak256(bytes(m.skills[i])) == h) revert SkillAlreadyEquipped();
        }
        m.skills.push(skillId);
        emit SkillEquipped(mindId, skillId, skill.publisher, skill.priceToken, skill.price);
        if (skill.price > 0) {
            // Re-check: the admin may have delisted the token after publishing.
            if (!s.priceTokens[skill.priceToken]) revert TokenNotAllowed();
            IERC20(skill.priceToken).safeTransferFrom(msg.sender, skill.publisher, skill.price);
        }
    }

    function unequipSkill(string calldata mindId, string calldata skillId) external {
        Mind storage m = _ownedMind(mindId);
        bytes32 h = keccak256(bytes(skillId));
        uint256 n = m.skills.length;
        for (uint256 i; i < n; ++i) {
            if (keccak256(bytes(m.skills[i])) == h) {
                m.skills[i] = m.skills[n - 1];
                m.skills.pop();
                emit SkillUnequipped(mindId, skillId);
                return;
            }
        }
        revert SkillNotEquipped();
    }

    // ---------------------------------------------------------------- views

    function getMind(string calldata mindId) external view returns (Mind memory) {
        return _s().minds[mindId];
    }

    function getSkill(string calldata skillId) external view returns (Skill memory) {
        return _s().skills[skillId];
    }

    function isPriceToken(address token) external view returns (bool) {
        return _s().priceTokens[token];
    }

    function totalMinds() external view returns (uint256) {
        return _s().totalMinds;
    }

    /// @notice Mind ids owned by `owner`, paginated (at most 50 per call).
    function mindsOf(address owner, uint256 fromIndex, uint256 limit) external view returns (string[] memory page) {
        string[] storage ids = _s().mindsByOwner[owner];
        if (limit == 0 || limit > MAX_PAGE) limit = MAX_PAGE;
        if (fromIndex >= ids.length) return new string[](0);
        uint256 end = fromIndex + limit;
        if (end > ids.length) end = ids.length;
        page = new string[](end - fromIndex);
        for (uint256 i = fromIndex; i < end; ++i) {
            page[i - fromIndex] = ids[i];
        }
    }

    // ---------------------------------------------------------------- internals

    function _ownedMind(string calldata mindId) private view returns (Mind storage m) {
        m = _s().minds[mindId];
        if (m.owner == address(0)) revert MindNotFound();
        if (m.owner != msg.sender) revert NotMindOwner();
    }

    function _requireValidId(string calldata id) private pure {
        bytes calldata b = bytes(id);
        if (b.length == 0 || b.length > MAX_ID_LEN) revert InvalidId();
        for (uint256 i; i < b.length; ++i) {
            bytes1 c = b[i];
            bool ok = (c >= 0x61 && c <= 0x7a) || (c >= 0x30 && c <= 0x39) || c == 0x2d || c == 0x5f;
            if (!ok) revert InvalidId();
        }
    }

    function _requireValidUri(string calldata uri) private pure {
        if (bytes(uri).length > MAX_URI_LEN) revert UriTooLong();
    }

    function _s() private pure returns (RegistryStorage storage s) {
        bytes32 slot = STORAGE_SLOT;
        assembly {
            s.slot := slot
        }
    }
}
