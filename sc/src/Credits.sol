// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Initializable} from "@openzeppelin/contracts-upgradeable/proxy/utils/Initializable.sol";
import {UUPSUpgradeable} from "@openzeppelin/contracts-upgradeable/proxy/utils/UUPSUpgradeable.sol";
import {AccessControlUpgradeable} from "@openzeppelin/contracts-upgradeable/access/AccessControlUpgradeable.sol";
import {PausableUpgradeable} from "@openzeppelin/contracts-upgradeable/utils/PausableUpgradeable.sol";
import {ReentrancyGuardTransient} from "@openzeppelin/contracts/utils/ReentrancyGuardTransient.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

/// @title HelloFugu prepaid credits
/// @notice Prepaid, pay-as-you-go balance for AI usage (the OpenRouter model): an account tops up with a dollar
/// stablecoin, gets credits in micro-USD (6 decimals, 1e6 = $1), and the engine's biller charges actual usage
/// (LLM tokens, tool calls) against that balance. Unused credits can be withdrawn at any time.
///
/// Top-up paths:
///  1. `deposit` - the account (EOA or Altana smart wallet) approves and deposits directly.
///  2. `creditExternal` - an x402 payment settled straight to this contract (it is the PayTo address); the
///     biller then credits the payer, bounded by the token balance the contract holds but has not accounted.
///
/// Limits the AI cannot exceed: each account sets its own daily spend cap (or inherits the default), and every
/// single charge is bounded by `maxChargePerCall`, so a compromised biller key cannot drain an account in one go.
/// Only dollar stablecoins are accepted (1 token unit = $1); local stablecoins are converted on Textile FX first.
/// @custom:oz-upgrades-from-none
contract Credits is
    Initializable,
    UUPSUpgradeable,
    AccessControlUpgradeable,
    PausableUpgradeable,
    ReentrancyGuardTransient
{
    using SafeERC20 for IERC20;

    bytes32 public constant BILLER_ROLE = keccak256("BILLER_ROLE");
    bytes32 public constant PAUSER_ROLE = keccak256("PAUSER_ROLE");
    bytes32 public constant UPGRADER_ROLE = keccak256("UPGRADER_ROLE");

    uint8 public constant CREDIT_DECIMALS = 6;
    uint256 public constant MAX_BATCH = 100;

    struct TokenConfig {
        bool accepted;
        uint8 decimals;
        uint256 reserve; // token units this contract has accounted for (credits + revenue backing)
    }

    struct Account {
        uint256 balance; // micro-USD
        uint256 dailyCap; // micro-USD per UTC day; 0 = use defaultDailyCap
        uint64 day; // day index of `spentToday`
        uint256 spentToday;
    }

    /// @custom:storage-location erc7201:hellofugu.storage.Credits
    struct CreditsStorage {
        mapping(address => TokenConfig) tokens;
        address[] tokenList;
        mapping(address => Account) accounts;
        mapping(bytes32 => bool) usedRefs; // charge refs and external-deposit refs, never reused
        uint256 revenue; // micro-USD earned from charges, withdrawable by the treasury
        uint256 totalCredits; // sum of all account balances
        uint256 defaultDailyCap;
        uint256 maxChargePerCall;
        address treasury;
    }

    // keccak256(abi.encode(uint256(keccak256("hellofugu.storage.Credits")) - 1)) & ~bytes32(uint256(0xff))
    bytes32 private constant STORAGE_SLOT = 0x369f4d4b5abf21e5fd2b4e073cf919766cd5a43d491383bdf3953ae1e4b5da00;

    event TokenSet(address indexed token, bool accepted, uint8 decimals);
    event Deposited(
        address indexed account, address indexed payer, address indexed token, uint256 amount, uint256 credits
    );
    event ExternalCredited(
        address indexed account, address indexed token, uint256 amount, uint256 credits, bytes32 ref
    );
    event Charged(address indexed account, uint256 credits, bytes32 indexed ref);
    event Withdrawn(address indexed account, address indexed token, uint256 amount, uint256 credits, address to);
    event RevenueWithdrawn(address indexed token, uint256 amount, uint256 credits, address to);
    event DailyCapSet(address indexed account, uint256 cap);
    event LimitsSet(uint256 defaultDailyCap, uint256 maxChargePerCall);
    event TreasurySet(address indexed treasury);

    error ZeroAddress();
    error ZeroAmount();
    error TokenNotAccepted();
    error UnsupportedDecimals();
    error DustAmount();
    error InsufficientCredits();
    error InsufficientReserve();
    error InsufficientRevenue();
    error DailyCapExceeded();
    error ChargeTooLarge();
    error RefUsed();
    error UnbackedCredit();
    error BatchTooLarge();
    error LengthMismatch();

    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor() {
        _disableInitializers();
    }

    function initialize(
        address admin,
        address biller,
        address treasury_,
        uint256 defaultDailyCap_,
        uint256 maxChargePerCall_
    ) external initializer {
        if (admin == address(0) || biller == address(0) || treasury_ == address(0)) {
            revert ZeroAddress();
        }
        __AccessControl_init();
        __Pausable_init();
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(UPGRADER_ROLE, admin);
        _grantRole(PAUSER_ROLE, admin);
        _grantRole(BILLER_ROLE, biller);
        CreditsStorage storage s = _s();
        s.treasury = treasury_;
        s.defaultDailyCap = defaultDailyCap_;
        s.maxChargePerCall = maxChargePerCall_;
        emit TreasurySet(treasury_);
        emit LimitsSet(defaultDailyCap_, maxChargePerCall_);
    }

    function version() external pure returns (string memory) {
        return "0.1.0";
    }

    // ---------------------------------------------------------------- admin

    /// @notice Accepts (or stops accepting) a dollar stablecoin. Decimals are read from the token.
    function setToken(address token, bool accepted) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (token == address(0)) revert ZeroAddress();
        CreditsStorage storage s = _s();
        TokenConfig storage t = s.tokens[token];
        if (t.decimals == 0) {
            uint8 d = IERC20Metadata(token).decimals();
            if (d < CREDIT_DECIMALS || d > 24) revert UnsupportedDecimals();
            t.decimals = d;
            s.tokenList.push(token);
        }
        t.accepted = accepted;
        emit TokenSet(token, accepted, t.decimals);
    }

    function setLimits(uint256 defaultDailyCap_, uint256 maxChargePerCall_) external onlyRole(DEFAULT_ADMIN_ROLE) {
        CreditsStorage storage s = _s();
        s.defaultDailyCap = defaultDailyCap_;
        s.maxChargePerCall = maxChargePerCall_;
        emit LimitsSet(defaultDailyCap_, maxChargePerCall_);
    }

    function setTreasury(address treasury_) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (treasury_ == address(0)) revert ZeroAddress();
        _s().treasury = treasury_;
        emit TreasurySet(treasury_);
    }

    function pause() external onlyRole(PAUSER_ROLE) {
        _pause();
    }

    function unpause() external onlyRole(PAUSER_ROLE) {
        _unpause();
    }

    /// @notice Sends earned revenue to the treasury in one of the accepted tokens.
    function withdrawRevenue(address token, uint256 credits) external onlyRole(DEFAULT_ADMIN_ROLE) nonReentrant {
        CreditsStorage storage s = _s();
        if (credits == 0) revert ZeroAmount();
        if (credits > s.revenue) revert InsufficientRevenue();
        s.revenue -= credits;
        uint256 amount = _payout(token, credits, s.treasury);
        emit RevenueWithdrawn(token, amount, credits, s.treasury);
    }

    function _authorizeUpgrade(address) internal override onlyRole(UPGRADER_ROLE) {}

    // ---------------------------------------------------------------- top-up

    /// @notice Tops up `account` with `amount` of an accepted dollar stablecoin (approve first).
    /// @dev Amounts that do not convert exactly to micro-USD are rejected so no dust is stranded.
    function deposit(address token, uint256 amount, address account)
        external
        whenNotPaused
        nonReentrant
        returns (uint256 credits)
    {
        if (account == address(0)) revert ZeroAddress();
        CreditsStorage storage s = _s();
        TokenConfig storage t = _accepted(token);
        credits = _toCredits(t.decimals, amount);
        t.reserve += amount;
        _credit(s, account, credits);
        emit Deposited(account, msg.sender, token, amount, credits);
        IERC20(token).safeTransferFrom(msg.sender, address(this), amount);
    }

    /// @notice Credits a top-up that already arrived as a direct transfer to this contract (x402 settlement with
    /// this contract as PayTo). `ref` is the settlement tx hash or x402 payment id and can be used only once.
    /// Bounded by tokens held but not yet accounted, so the biller cannot mint unbacked credits.
    function creditExternal(address account, address token, uint256 amount, bytes32 ref)
        external
        onlyRole(BILLER_ROLE)
        whenNotPaused
        returns (uint256 credits)
    {
        if (account == address(0)) revert ZeroAddress();
        CreditsStorage storage s = _s();
        if (s.usedRefs[ref]) revert RefUsed();
        TokenConfig storage t = _accepted(token);
        credits = _toCredits(t.decimals, amount);
        if (IERC20(token).balanceOf(address(this)) < t.reserve + amount) revert UnbackedCredit();
        s.usedRefs[ref] = true;
        t.reserve += amount;
        _credit(s, account, credits);
        emit ExternalCredited(account, token, amount, credits, ref);
    }

    // ---------------------------------------------------------------- usage

    /// @notice Charges actual usage. `ref` identifies the usage record (e.g. keccak of the engine's run id).
    function charge(address account, uint256 credits, bytes32 ref) external onlyRole(BILLER_ROLE) whenNotPaused {
        _charge(_s(), account, credits, ref);
    }

    function chargeBatch(address[] calldata accounts, uint256[] calldata credits, bytes32[] calldata refs)
        external
        onlyRole(BILLER_ROLE)
        whenNotPaused
    {
        uint256 n = accounts.length;
        if (n > MAX_BATCH) revert BatchTooLarge();
        if (credits.length != n || refs.length != n) revert LengthMismatch();
        CreditsStorage storage s = _s();
        for (uint256 i; i < n; ++i) {
            _charge(s, accounts[i], credits[i], refs[i]);
        }
    }

    /// @notice Sets the caller's own daily spend cap in micro-USD (0 = use the default).
    function setDailyCap(uint256 cap) external {
        _s().accounts[msg.sender].dailyCap = cap;
        emit DailyCapSet(msg.sender, cap);
    }

    /// @notice Withdraws unused credits as an accepted token. Works while paused so funds are never locked.
    function withdraw(address token, uint256 credits, address to) external nonReentrant returns (uint256 amount) {
        if (to == address(0)) revert ZeroAddress();
        if (credits == 0) revert ZeroAmount();
        CreditsStorage storage s = _s();
        Account storage a = s.accounts[msg.sender];
        if (credits > a.balance) revert InsufficientCredits();
        a.balance -= credits;
        s.totalCredits -= credits;
        amount = _payout(token, credits, to);
        emit Withdrawn(msg.sender, token, amount, credits, to);
    }

    // ---------------------------------------------------------------- views

    function balanceOf(address account) external view returns (uint256) {
        return _s().accounts[account].balance;
    }

    function accountOf(address account) external view returns (Account memory) {
        return _s().accounts[account];
    }

    /// @notice Effective daily cap and what is left of it today.
    function remainingToday(address account) external view returns (uint256 cap, uint256 remaining) {
        CreditsStorage storage s = _s();
        Account storage a = s.accounts[account];
        cap = a.dailyCap == 0 ? s.defaultDailyCap : a.dailyCap;
        uint256 spent = a.day == _today() ? a.spentToday : 0;
        remaining = spent >= cap ? 0 : cap - spent;
    }

    function tokenConfig(address token) external view returns (TokenConfig memory) {
        return _s().tokens[token];
    }

    function tokens() external view returns (address[] memory) {
        return _s().tokenList;
    }

    function refUsed(bytes32 ref) external view returns (bool) {
        return _s().usedRefs[ref];
    }

    function revenue() external view returns (uint256) {
        return _s().revenue;
    }

    function totalCredits() external view returns (uint256) {
        return _s().totalCredits;
    }

    function limits() external view returns (uint256 defaultDailyCap, uint256 maxChargePerCall) {
        CreditsStorage storage s = _s();
        return (s.defaultDailyCap, s.maxChargePerCall);
    }

    function treasury() external view returns (address) {
        return _s().treasury;
    }

    // ---------------------------------------------------------------- internals

    function _charge(CreditsStorage storage s, address account, uint256 credits, bytes32 ref) private {
        if (credits == 0) revert ZeroAmount();
        if (credits > s.maxChargePerCall) revert ChargeTooLarge();
        if (s.usedRefs[ref]) revert RefUsed();
        Account storage a = s.accounts[account];
        if (credits > a.balance) revert InsufficientCredits();
        uint64 today = _today();
        if (a.day != today) {
            a.day = today;
            a.spentToday = 0;
        }
        uint256 cap = a.dailyCap == 0 ? s.defaultDailyCap : a.dailyCap;
        if (a.spentToday + credits > cap) revert DailyCapExceeded();
        s.usedRefs[ref] = true;
        a.spentToday += credits;
        a.balance -= credits;
        s.totalCredits -= credits;
        s.revenue += credits;
        emit Charged(account, credits, ref);
    }

    function _credit(CreditsStorage storage s, address account, uint256 credits) private {
        s.accounts[account].balance += credits;
        s.totalCredits += credits;
    }

    /// Converts credits to `token` units, checks the reserve, and transfers. Any accepted-once token can be used
    /// for payouts even if no longer accepted for deposits, so delisting never strands balances.
    function _payout(address token, uint256 credits, address to) private returns (uint256 amount) {
        TokenConfig storage t = _s().tokens[token];
        if (t.decimals == 0) revert TokenNotAccepted();
        amount = credits * 10 ** (t.decimals - CREDIT_DECIMALS);
        if (amount > t.reserve) revert InsufficientReserve();
        t.reserve -= amount;
        IERC20(token).safeTransfer(to, amount);
    }

    function _accepted(address token) private view returns (TokenConfig storage t) {
        t = _s().tokens[token];
        if (!t.accepted) revert TokenNotAccepted();
    }

    function _toCredits(uint8 decimals, uint256 amount) private pure returns (uint256 credits) {
        if (amount == 0) revert ZeroAmount();
        uint256 scale = 10 ** (decimals - CREDIT_DECIMALS);
        if (amount % scale != 0) revert DustAmount();
        credits = amount / scale;
    }

    function _today() private view returns (uint64) {
        return uint64(block.timestamp / 1 days);
    }

    function _s() private pure returns (CreditsStorage storage s) {
        bytes32 slot = STORAGE_SLOT;
        assembly {
            s.slot := slot
        }
    }
}
