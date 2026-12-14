// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;

import {TacUSDC} from "./TacUSDC.sol";

/// @title TacLedger
/// @notice Admin balance book for virtual USDC. Every add and every take is stored forever.
///         There is no function that deletes a user or erases this history.
///         Credit can be very large (up to 100,000,000 USDC per call). Debit can take only
///         tokens the user still holds, never more, and never tokens locked inside a module.
contract TacLedger {
    uint256 public constant MAX_CREDIT = 100_000_000 * 1_000_000;
    uint256 private constant UNIT = 1_000_000;

    TacUSDC public immutable usdc;
    address public admin;

    struct Adjustment {
        address user;
        address admin;
        int256 delta;
        uint256 balanceAfter;
        bytes32 reason;
        uint48 timestamp;
    }

    Adjustment[] public adjustments;
    mapping(address => bool) public modules;
    mapping(address => bool) public locked;

    event Credited(uint256 indexed id, address indexed user, address indexed admin, uint256 amount, bytes32 reason, uint256 balanceAfter);
    event Debited(uint256 indexed id, address indexed user, address indexed admin, uint256 amount, bytes32 reason, uint256 balanceAfter);
    event ModuleSet(address indexed account, bool allowed);
    event LockedSet(address indexed account, bool locked);

    error OnlyAdmin();
    error OnlyModule();
    error InvalidAmount();
    error LockedAddress();
    error Insufficient();

    modifier onlyAdmin() {
        if (msg.sender != admin) revert OnlyAdmin();
        _;
    }

    constructor(address admin_, TacUSDC usdc_) {
        if (block.chainid != 8453 || admin_ == address(0) || address(usdc_) == address(0)) revert InvalidAmount();
        admin = admin_;
        usdc = usdc_;
    }

    function adjustmentCount() external view returns (uint256) {
        return adjustments.length;
    }

    function setModule(address account, bool allowed) external onlyAdmin {
        modules[account] = allowed;
        emit ModuleSet(account, allowed);
    }

    /// @notice Mark a contract whose balance the admin must not debit (escrow, treasury).
    function setLocked(address account, bool next) external onlyAdmin {
        locked[account] = next;
        emit LockedSet(account, next);
    }

    function credit(address user, uint256 amount, bytes32 reason) external onlyAdmin returns (uint256 id) {
        return _credit(user, amount, reason, msg.sender);
    }

    function debit(address user, uint256 amount, bytes32 reason) external onlyAdmin returns (uint256 id) {
        if (locked[user]) revert LockedAddress();
        if (amount == 0 || amount > usdc.balanceOf(user)) revert Insufficient();
        usdc.burn(user, amount);
        return _push(user, -int256(amount), reason, msg.sender, false);
    }

    /// @notice Small, capped mints for rewards and the welcome claim. Not an admin wipe.
    function moduleCredit(address user, uint256 amount, bytes32 reason) external returns (uint256 id) {
        if (!modules[msg.sender]) revert OnlyModule();
        if (amount == 0 || amount > 500 * UNIT) revert InvalidAmount();
        return _credit(user, amount, reason, msg.sender);
    }

    function _credit(address user, uint256 amount, bytes32 reason, address actor) private returns (uint256 id) {
        if (user == address(0) || amount == 0 || amount > MAX_CREDIT) revert InvalidAmount();
        usdc.mint(user, amount);
        return _push(user, int256(amount), reason, actor, true);
    }

    function _push(address user, int256 delta, bytes32 reason, address actor, bool isCredit) private returns (uint256 id) {
        id = adjustments.length;
        uint256 afterBal = usdc.balanceOf(user);
        adjustments.push(
            Adjustment({
                user: user,
                admin: actor,
                delta: delta,
                balanceAfter: afterBal,
                reason: reason,
                timestamp: uint48(block.timestamp)
            })
        );
        if (isCredit) emit Credited(id, user, actor, uint256(delta), reason, afterBal);
        else emit Debited(id, user, actor, uint256(-delta), reason, afterBal);
    }
}
