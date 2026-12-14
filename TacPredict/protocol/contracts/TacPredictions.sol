// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;

import {TacUSDC} from "./TacUSDC.sol";

/// @title TacPredictions
/// @notice Instant virtual-USDC buy and sell. The user's own tokens move in the same transaction.
///         Nothing is pulled from an admin wallet. Sell pays back that position's cost from escrow.
contract TacPredictions {
    enum Side {
        Up,
        Down
    }

    struct Position {
        uint256 shares;
        uint256 cost;
    }

    TacUSDC public immutable usdc;
    address public admin;
    mapping(uint256 => bool) public marketOpen;
    mapping(uint256 => mapping(address => mapping(Side => Position))) public positions;

    event MarketSet(uint256 indexed marketId, bool open);
    event Bought(address indexed user, uint256 indexed marketId, Side side, uint256 usdcIn, uint256 shares);
    event Sold(address indexed user, uint256 indexed marketId, Side side, uint256 shares, uint256 usdcOut);

    error OnlyAdmin();
    error MarketClosed();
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

    function setMarket(uint256 marketId, bool open) external onlyAdmin {
        marketOpen[marketId] = open;
        emit MarketSet(marketId, open);
    }

    /// @notice Spend virtual USDC and receive shares 1:1 (6 decimals). Requires the user's approval and a transaction.
    function buy(uint256 marketId, Side side, uint256 usdcIn) external returns (uint256 shares) {
        if (!marketOpen[marketId] || usdcIn == 0) revert InvalidAmount();
        usdc.transferFrom(msg.sender, address(this), usdcIn);
        Position storage position = positions[marketId][msg.sender][side];
        position.shares += usdcIn;
        position.cost += usdcIn;
        emit Bought(msg.sender, marketId, side, usdcIn, usdcIn);
        return usdcIn;
    }

    /// @notice Return cost for the shares sold, in the same transaction, from this contract's escrow.
    function sell(uint256 marketId, Side side, uint256 shares) external returns (uint256 usdcOut) {
        if (shares == 0) revert InvalidAmount();
        Position storage position = positions[marketId][msg.sender][side];
        if (shares > position.shares || position.shares == 0) revert Insufficient();
        usdcOut = (position.cost * shares) / position.shares;
        position.shares -= shares;
        position.cost -= usdcOut;
        usdc.transfer(msg.sender, usdcOut);
        emit Sold(msg.sender, marketId, side, shares, usdcOut);
    }
}
