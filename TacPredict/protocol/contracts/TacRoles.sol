// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;

/// @title TacRoles
/// @notice Admin key for the TacPredict virtual set. Two-step transfer. Operators can open markets later.
/// @dev Base mainnet (8453) or Base Sepolia (84532) only. This contract holds no tokens.
contract TacRoles {
    address public admin;
    address public pendingAdmin;
    mapping(address => bool) public operators;
    bool public paused;

    event AdminProposed(address indexed pending);
    event AdminChanged(address indexed previous, address indexed current);
    event OperatorSet(address indexed account, bool allowed);
    event Paused(bool paused);

    error OnlyAdmin();
    error InvalidAddress();
    error NotPending();

    modifier onlyAdmin() {
        if (msg.sender != admin) revert OnlyAdmin();
        _;
    }

    constructor(address admin_) {
        if (block.chainid != 8453) revert InvalidAddress();
        if (admin_ == address(0)) revert InvalidAddress();
        admin = admin_;
        emit AdminChanged(address(0), admin_);
    }

    function proposeAdmin(address next) external onlyAdmin {
        if (next == address(0)) revert InvalidAddress();
        pendingAdmin = next;
        emit AdminProposed(next);
    }

    function acceptAdmin() external {
        if (msg.sender != pendingAdmin) revert NotPending();
        emit AdminChanged(admin, msg.sender);
        admin = msg.sender;
        pendingAdmin = address(0);
    }

    function setOperator(address account, bool allowed) external onlyAdmin {
        if (account == address(0)) revert InvalidAddress();
        operators[account] = allowed;
        emit OperatorSet(account, allowed);
    }

    function setPaused(bool next) external onlyAdmin {
        paused = next;
        emit Paused(next);
    }
}
