/**
 * One Virtual USDC trade from the user's own wallet, start to finish.
 *
 * Gas is sponsored via Pimlico paymaster (EIP-5792) when the wallet supports it; otherwise the user
 * pays Base ETH. The server only adds the maker's signed price; the wallet calls Exchange.fillOrder.
 * Order of work: approvals first (one time each), then a fresh quote, then fill.
 */
import {
  createPublicClient,
  createWalletClient,
  custom,
  getAddress,
  type Abi,
  type Address,
  type Hex,
} from "viem";
import { base } from "viem/chains";
import type { WalletProvider } from "@/lib/onchain/wallet";
import { BASE_BUILDER_DATA_SUFFIX } from "@/lib/web3/builder-code";
import {
  gasSponsorshipAvailable,
  sponsoredWriteContract,
} from "@/lib/web3/sponsored-send";
import { executeTacBuy, executeTacSell, checkInOnchain } from "@/lib/tac-set/actions";
import { VIRTUAL_SET_ADDRESSES } from "./deployment.mjs";
import { confirmOnchainTrade, quoteOnchain } from "./functions";
import {
  APPROVE_AMOUNT,
  MIN_GAS_WEI,
  MIN_QUOTE_LIFE_SEC,
  errorText,
  neededApprovals,
  quoteTooFar,
  reasonText,
  toAtomic,
} from "./trade-plan.mjs";

export type OnchainTradeInput = {
  provider: WalletProvider;
  address: string;
  chainId: number | null;
  switchToBase: () => Promise<unknown>;
  /** reference-<asset>-<startMs>-<minutes>, the id the page already uses for a window. */
  key: string;
  outcome: 0 | 1;
  side: "buy" | "sell";
  /** Buy: dollars as typed, e.g. "5" or "12.50". */
  amount?: string;
  /** Sell: the exact shares held, in 6-decimal units. */
  sharesAtomic?: bigint;
  /** The price (cents) the page was showing, used only to refuse a quote that is far off. */
  shownCents?: number | null;
  onStatus?: (text: string) => void;
};

export type OnchainTradeResult =
  | { ok: true; hash: Hex; side: "buy" | "sell"; shares: number; usdc: number; priceCents: number }
  | { ok: false; message: string; ledger?: boolean };

const EXCHANGE = VIRTUAL_SET_ADDRESSES.exchange as Address;
const POSITIONS = VIRTUAL_SET_ADDRESSES.positions as Address;
const USDC = VIRTUAL_SET_ADDRESSES.usdc as Address;
const ONE = 1_000_000;

const fail = (message: string, ledger = false): OnchainTradeResult => ({ ok: false, message, ledger });

const LEDGER_REASONS = new Set([
  "no_market",
  "not_created",
  "not_ready",
  "market_failed",
  "unavailable",
  "no_liquidity",
  "gas",
]);

export async function executeOnchainTrade(input: OnchainTradeInput): Promise<OnchainTradeResult> {
  const sideName = input.outcome === 0 ? "Up" : "Down";
  const bits = {
    provider: input.provider,
    address: input.address,
    chainId: input.chainId,
    switchToBase: input.switchToBase,
    onStatus: input.onStatus,
    key: input.key,
  };
  const res =
    input.side === "sell"
      ? await executeTacSell({ ...bits, side: sideName })
      : await executeTacBuy({ ...bits, side: sideName, amount: input.amount ?? "0" });
  if (!res.ok) return fail(res.message);
  return {
    ok: true,
    hash: res.hash,
    side: input.side,
    shares: res.usdc,
    usdc: res.usdc,
    priceCents: input.shownCents ?? 50,
  };
}

/** Opens the daily check-in from the user's own wallet (the contract pays the reward to the sender). */
export async function sendCheckIn(input: Pick<OnchainTradeInput, "provider" | "address" | "chainId" | "switchToBase">) {
  const sent = await checkInOnchain(input);
  if (!sent.ok) return { ok: false as const, message: sent.message, ledger: false };
  return { ok: true as const, hash: sent.hash };
}

