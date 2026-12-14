import { keccak256, toBytes, type Address } from "viem";

/** Verified Tac set on Base mainnet. Not Circle USDC. */
export const TAC_ADMIN = "0x57828f1aa32fd6be3988f240068df53ed94b7aef" as Address;

export const TAC = {
  roles: "0x9ABb13B653A7cE2f700F24017F4D0Bf8EF881E61",
  usdc: "0x536D3d93F576e2F2a2e618B58BCcb1d60074CC05",
  ledger: "0x074D54C221DEdfB3A6D5C382bdB29e526f5d69f8",
  treasury: "0x513A175c23fff0433Ed95814bb9A9b6efc2B078A",
  predictions: "0x3C48c320Cc25eef4DA5fE7e67d0460C8cA995453",
  perps: "0xE3a62184cEF735d42Fc17cDEe04Df2d70FaF1c17",
  rewards: "0x73dF974d8a690DA638491abDc58ba18F549A120f",
} as const satisfies Record<string, Address>;

export const TAC_DECIMALS = 6;

export function marketIdOf(key: string): bigint {
  return BigInt(keccak256(toBytes(key)));
}

export const tacUsdcAbi = [
  {
    type: "function",
    name: "balanceOf",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ type: "uint256" }],
  },
  {
    type: "function",
    name: "allowance",
    stateMutability: "view",
    inputs: [
      { name: "owner", type: "address" },
      { name: "spender", type: "address" },
    ],
    outputs: [{ type: "uint256" }],
  },
  {
    type: "function",
    name: "approve",
    stateMutability: "nonpayable",
    inputs: [
      { name: "spender", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [{ type: "bool" }],
  },
  {
    type: "function",
    name: "decimals",
    stateMutability: "pure",
    inputs: [],
    outputs: [{ type: "uint8" }],
  },
] as const;

export const tacPredictionsAbi = [
  {
    type: "function",
    name: "marketOpen",
    stateMutability: "view",
    inputs: [{ name: "marketId", type: "uint256" }],
    outputs: [{ type: "bool" }],
  },
  {
    type: "function",
    name: "positions",
    stateMutability: "view",
    inputs: [
      { name: "marketId", type: "uint256" },
      { name: "user", type: "address" },
      { name: "side", type: "uint8" },
    ],
    outputs: [
      { name: "shares", type: "uint256" },
      { name: "cost", type: "uint256" },
    ],
  },
  {
    type: "function",
    name: "setMarket",
    stateMutability: "nonpayable",
    inputs: [
      { name: "marketId", type: "uint256" },
      { name: "open", type: "bool" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "buy",
    stateMutability: "nonpayable",
    inputs: [
      { name: "marketId", type: "uint256" },
      { name: "side", type: "uint8" },
      { name: "usdcIn", type: "uint256" },
    ],
    outputs: [{ type: "uint256" }],
  },
  {
    type: "function",
    name: "sell",
    stateMutability: "nonpayable",
    inputs: [
      { name: "marketId", type: "uint256" },
      { name: "side", type: "uint8" },
      { name: "shares", type: "uint256" },
    ],
    outputs: [{ type: "uint256" }],
  },
] as const;

export const tacTreasuryAbi = [
  {
    type: "function",
    name: "claim",
    stateMutability: "nonpayable",
    inputs: [],
    outputs: [],
  },
  {
    type: "function",
    name: "claimed",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ type: "bool" }],
  },
  {
    type: "function",
    name: "claimAmount",
    stateMutability: "view",
    inputs: [],
    outputs: [{ type: "uint256" }],
  },
  {
    type: "function",
    name: "claimsOpen",
    stateMutability: "view",
    inputs: [],
    outputs: [{ type: "bool" }],
  },
] as const;

export const tacRewardsAbi = [
  {
    type: "function",
    name: "checkIn",
    stateMutability: "nonpayable",
    inputs: [],
    outputs: [{ type: "uint256" }],
  },
  {
    type: "function",
    name: "claimMystery",
    stateMutability: "nonpayable",
    inputs: [],
    outputs: [],
  },
  {
    type: "function",
    name: "claimCampaign",
    stateMutability: "nonpayable",
    inputs: [],
    outputs: [],
  },
  {
    type: "function",
    name: "streak",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ type: "uint256" }],
  },
  {
    type: "function",
    name: "mysteryClaimed",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ type: "bool" }],
  },
  {
    type: "function",
    name: "mysteryAmount",
    stateMutability: "view",
    inputs: [],
    outputs: [{ type: "uint256" }],
  },
] as const;
