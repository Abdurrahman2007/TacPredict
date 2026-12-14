// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;

import {TacUSDC} from "./TacUSDC.sol";

/// @title TacTreasury
/// @notice Holds virtual USDC that users claim. The admin must credit this contract first.
///         A claim fails if this contract's own balance is empty. Prediction buy and sell do not use it.
contract TacTreasury {
    TacUSDC public immutable usdc;
    address public admin;
    uint256 public claimAmount;
    bool public claimsOpen;
    mapping(address => bool) public claimed;

    event ClaimAmountSet(uint256 amount);
    event ClaimsSet(bool open);
    event Claimed(address indexed user, uint256 amount);

    error OnlyAdmin();
    error Closed();
    error AlreadyClaimed();
    error TreasuryEmpty();
    error InvalidAmount();

    modifier onlyAdmin() {
        if (msg.sender != admin) revert OnlyAdmin();
        _;
    }

    constructor(address admin_, TacUSDC usdc_, uint256 claimAmount_) {
        if (block.chainid != 8453 || admin_ == address(0) || address(usdc_) == address(0) || claimAmount_ == 0) revert InvalidAmount();
        admin = admin_;
        usdc = usdc_;
        claimAmount = claimAmount_;
        emit ClaimAmountSet(claimAmount_);
    }

    function setClaimAmount(uint256 amount) external onlyAdmin {
        if (amount == 0) revert InvalidAmount();
        claimAmount = amount;
        emit ClaimAmountSet(amount);
    }

    function setClaimsOpen(bool open) external onlyAdmin {
        claimsOpen = open;
        emit ClaimsSet(open);
    }

    /// @notice One transaction, once per wallet. Pays from this contract's virtual USDC balance.
    function claim() external {
        if (!claimsOpen) revert Closed();
        if (claimed[msg.sender]) revert AlreadyClaimed();
        uint256 amount = claimAmount;
        if (usdc.balanceOf(address(this)) < amount) revert TreasuryEmpty();
        claimed[msg.sender] = true;
        usdc.transfer(msg.sender, amount);
        emit Claimed(msg.sender, amount);
    }
}
