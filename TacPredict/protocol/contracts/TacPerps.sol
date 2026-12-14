// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;

import {TacUSDC} from "./TacUSDC.sol";

/// @title TacPerps
/// @notice Future perpetual margin for the same virtual USDC. Trading is off until the admin turns it on.
///         Deposit and withdraw stay closed while trading is off, so no balance can get stuck before launch.
contract TacPerps {
    TacUSDC public immutable usdc;
    address public admin;
    bool public live = true;
    mapping(address => uint256) public margin;

    event LiveSet(bool live);
    event Deposited(address indexed user, uint256 amount, uint256 marginAfter);
    event Withdrawn(address indexed user, uint256 amount, uint256 marginAfter);

    error OnlyAdmin();
    error NotLive();
    error InvalidAmount();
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

    function setLive(bool next) external onlyAdmin {
        live = next;
        emit LiveSet(next);
    }

    function deposit(uint256 amount) external {
        if (!live || amount == 0) revert NotLive();
        usdc.transferFrom(msg.sender, address(this), amount);
        margin[msg.sender] += amount;
        emit Deposited(msg.sender, amount, margin[msg.sender]);
    }

    function withdraw(uint256 amount) external {
        if (!live || amount == 0) revert NotLive();
        if (amount > margin[msg.sender]) revert Insufficient();
        margin[msg.sender] -= amount;
        usdc.transfer(msg.sender, amount);
        emit Withdrawn(msg.sender, amount, margin[msg.sender]);
    }
}
