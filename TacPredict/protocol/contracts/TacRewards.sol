// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;

import {TacLedger} from "./TacLedger.sol";

/// @title TacRewards
/// @notice Daily check-in, one mystery box, and a campaign claim. All three stay off until the admin
///         turns that switch on. Payouts are minted through the ledger and capped, so they do not
///         spend an admin wallet. Each action is its own transaction and is stored as a ledger row.
contract TacRewards {
    uint256 private constant UNIT = 1_000_000;
    uint256 public constant CHECKIN_BASE = 20 * UNIT;
    uint256 public constant CHECKIN_STEP = 10 * UNIT;
    uint256 public constant CHECKIN_CAP_DAY = 7;

    TacLedger public immutable ledger;
    address public admin;
    bool public checkInOpen = true;
    bool public mysteryOpen = true;
    bool public campaignOpen = true;
    uint256 public mysteryAmount;
    uint256 public campaignAmount;
    bytes32 public campaignId;

    mapping(address => uint256) public lastCheckInDay;
    mapping(address => uint256) public streak;
    mapping(address => bool) public mysteryClaimed;
    mapping(bytes32 => mapping(address => bool)) public campaignClaimed;

    event Switch(bytes32 indexed kind, bool open);
    event CheckedIn(address indexed user, uint256 indexed day, uint256 streak, uint256 amount);
    event MysteryClaimed(address indexed user, uint256 amount);
    event CampaignClaimed(address indexed user, bytes32 indexed campaignId, uint256 amount);
    event CampaignConfigured(bytes32 indexed campaignId, uint256 amount);

    error OnlyAdmin();
    error Closed();
    error AlreadyDone();
    error InvalidAmount();
    error BaseOnly();

    modifier onlyAdmin() {
        if (msg.sender != admin) revert OnlyAdmin();
        _;
    }

    constructor(address admin_, TacLedger ledger_, uint256 mysteryAmount_) {
        if (block.chainid != 8453) revert BaseOnly();
        if (admin_ == address(0) || address(ledger_) == address(0) || mysteryAmount_ == 0 || mysteryAmount_ > 500 * UNIT) {
            revert InvalidAmount();
        }
        admin = admin_;
        ledger = ledger_;
        mysteryAmount = mysteryAmount_;
        campaignAmount = 50 * UNIT;
        campaignId = keccak256("tac-launch");
        emit CampaignConfigured(campaignId, campaignAmount);
    }

    function setCheckInOpen(bool open) external onlyAdmin {
        checkInOpen = open;
        emit Switch("checkin", open);
    }

    function setMysteryOpen(bool open) external onlyAdmin {
        mysteryOpen = open;
        emit Switch("mystery", open);
    }

    function setMysteryAmount(uint256 amount) external onlyAdmin {
        if (amount == 0 || amount > 500 * UNIT) revert InvalidAmount();
        mysteryAmount = amount;
    }

    function configureCampaign(bytes32 id, uint256 amount, bool open) external onlyAdmin {
        if (id == bytes32(0) || amount == 0 || amount > 500 * UNIT) revert InvalidAmount();
        campaignId = id;
        campaignAmount = amount;
        campaignOpen = open;
        emit CampaignConfigured(id, amount);
        emit Switch("campaign", open);
    }

    function checkIn() external returns (uint256 amount) {
        if (!checkInOpen) revert Closed();
        uint256 today = block.timestamp / 1 days;
        uint256 last = lastCheckInDay[msg.sender];
        if (today <= last) revert AlreadyDone();
        uint256 count = (last != 0 && today == last + 1) ? streak[msg.sender] + 1 : 1;
        streak[msg.sender] = count;
        lastCheckInDay[msg.sender] = today;
        uint256 day = count > CHECKIN_CAP_DAY ? CHECKIN_CAP_DAY : count;
        amount = CHECKIN_BASE + CHECKIN_STEP * (day - 1);
        ledger.moduleCredit(msg.sender, amount, keccak256("check-in"));
        emit CheckedIn(msg.sender, today, count, amount);
    }

    function claimMystery() external {
        if (!mysteryOpen) revert Closed();
        if (mysteryClaimed[msg.sender]) revert AlreadyDone();
        mysteryClaimed[msg.sender] = true;
        uint256 amount = mysteryAmount;
        ledger.moduleCredit(msg.sender, amount, keccak256("mystery"));
        emit MysteryClaimed(msg.sender, amount);
    }

    function claimCampaign() external {
        if (!campaignOpen) revert Closed();
        bytes32 id = campaignId;
        if (campaignClaimed[id][msg.sender]) revert AlreadyDone();
        campaignClaimed[id][msg.sender] = true;
        uint256 amount = campaignAmount;
        ledger.moduleCredit(msg.sender, amount, id);
        emit CampaignClaimed(msg.sender, id, amount);
    }
}
