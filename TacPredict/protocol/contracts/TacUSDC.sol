// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @title TacUSDC
/// @notice Virtual USDC that exists only inside TacPredict. It is not Circle USDC and has no cash value.
///         A normal wallet cannot send it to another person. Only the app contracts (the movers) can move it,
///         and only the ledger can mint or burn it. Buy and sell therefore never depend on an admin wallet's balance.
contract TacUSDC is ERC20 {
    address public admin;
    address public minter;
    mapping(address => bool) public movers;
    bool public transfersOpen;
    string public logoURI;

    event MoverSet(address indexed account, bool allowed);
    event MinterSet(address indexed minter);
    event TransfersSet(bool open);
    event LogoSet(string uri);

    error OnlyAdmin();
    error OnlyMinter();
    error NotMovable();
    error InvalidAddress();

    modifier onlyAdmin() {
        if (msg.sender != admin) revert OnlyAdmin();
        _;
    }

    constructor(address admin_, string memory logoURI_) ERC20("TacPredict Virtual USDC", "vUSDC") {
        if (block.chainid != 8453) revert InvalidAddress();
        if (admin_ == address(0)) revert InvalidAddress();
        admin = admin_;
        logoURI = logoURI_;
        emit LogoSet(logoURI_);
    }

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    /// @notice The in-app name. Wallets that read this still see the on-chain symbol vUSDC, not Circle USDC.
    function isVirtualCollateral() external pure returns (bool) {
        return true;
    }

    function setMover(address account, bool allowed) external onlyAdmin {
        if (account == address(0)) revert InvalidAddress();
        movers[account] = allowed;
        emit MoverSet(account, allowed);
    }

    function setMinter(address next) external onlyAdmin {
        if (next == address(0)) revert InvalidAddress();
        minter = next;
        emit MinterSet(next);
    }

    function setTransfersOpen(bool open) external onlyAdmin {
        transfersOpen = open;
        emit TransfersSet(open);
    }

    function setLogoURI(string calldata next) external onlyAdmin {
        logoURI = next;
        emit LogoSet(next);
    }

    function mint(address to, uint256 amount) external {
        if (msg.sender != minter) revert OnlyMinter();
        _mint(to, amount);
    }

    function burn(address from, uint256 amount) external {
        if (msg.sender != minter) revert OnlyMinter();
        _burn(from, amount);
    }

    function transfer(address to, uint256 value) public override returns (bool) {
        if (!transfersOpen && !movers[msg.sender] && !movers[to]) revert NotMovable();
        return super.transfer(to, value);
    }

    function transferFrom(address from, address to, uint256 value) public override returns (bool) {
        if (!transfersOpen && !movers[msg.sender]) revert NotMovable();
        return super.transferFrom(from, to, value);
    }
}
