import {
  createPublicClient,
  createWalletClient,
  custom,
  getAddress,
  http,
  type Abi,
  type Address,
  type Hex,
  type WalletClient,
} from "viem";
import { base } from "viem/chains";
import type { WalletProvider } from "@/lib/onchain/wallet";
import { sponsoredWriteCalls, sponsoredWriteContract } from "@/lib/web3/sponsored-send";
import {
  TAC,
  TAC_ADMIN,
  marketIdOf,
  tacPredictionsAbi,
  tacRewardsAbi,
  tacTreasuryAbi,
  tacUsdcAbi,
} from "./contracts";

const MAX = (1n << 256n) - 1n;

export type TacResult = { ok: true; hash: Hex; usdc: number } | { ok: false; message: string };

type WalletBits = {
  provider: WalletProvider;
  address: string;
  chainId: number | null;
  switchToBase: () => Promise<unknown>;
  onStatus?: (text: string) => void;
  onSteps?: (steps: { label: string; state: "wait" | "active" | "done" }[]) => void;
};

function explain(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  if (/4001|rejected|denied/i.test(text)) return "Cancelled. Tap Buy to try again.";
  if (/NotMovable/i.test(text)) return "vUSDC cannot move yet — the contracts are still being wired";
  if (/MarketClosed|InvalidAmount/i.test(text)) return "This market is not open yet";
  if (/Insufficient/i.test(text)) return "Not enough vUSDC or shares";
  if (/AlreadyClaimed|AlreadyDone/i.test(text)) return "Already claimed";
  if (/Closed/i.test(text)) return "That action is closed";
  if (/TreasuryEmpty/i.test(text)) return "Claim pool is empty";
  const short = text.replace(/^Error:\s*/, "").slice(0, 140);
  return short || "Transaction failed";
}

async function clients(input: WalletBits) {
  const account = getAddress(input.address);
  const transport = custom(input.provider);
  const pub = createPublicClient({ chain: base, transport: http("https://mainnet.base.org") });
  const wallet = createWalletClient({ account, chain: base, transport });
  if (input.chainId !== base.id) {
    input.onStatus?.("Switching to Base…");
    await input.switchToBase();
  }
  return { account, pub, wallet };
}

async function write(
  input: WalletBits,
  wallet: WalletClient,
  pub: ReturnType<typeof createPublicClient>,
  account: Address,
  request: { address: Address; abi: Abi; functionName: string; args?: readonly unknown[] },
) {
  const hash = await sponsoredWriteContract({
    wallet,
    public: pub,
    account,
    chain: base,
    onStatus: input.onStatus,
    request,
  });
  const receipt = await pub.waitForTransactionReceipt({ hash, timeout: 60_000, pollingInterval: 800 });
  if (receipt.status !== "success") throw new Error("The transaction failed");
  return hash;
}

export async function readTacBalance(address: string): Promise<number> {
  const pub = createPublicClient({ chain: base, transport: http("https://mainnet.base.org") });
  const raw = await pub.readContract({
    address: TAC.usdc,
    abi: tacUsdcAbi,
    functionName: "balanceOf",
    args: [getAddress(address)],
  });
  return Number(raw) / 1_000_000;
}

export async function executeTacBuy(
  input: WalletBits & { key: string; side: "Up" | "Down"; amount: string },
): Promise<TacResult> {
  try {
    const usdc = Number(input.amount);
    if (!(usdc > 0)) return { ok: false, message: "Enter an amount" };
    const atomic = BigInt(Math.round(usdc * 1_000_000));
    const { account, pub, wallet } = await clients(input);
    const marketId = marketIdOf(input.key);
    const side = input.side === "Up" ? 0 : 1;
    const open = await pub.readContract({
      address: TAC.predictions,
      abi: tacPredictionsAbi,
      functionName: "marketOpen",
      args: [marketId],
    });
    if (!open) {
      if (account.toLowerCase() !== TAC_ADMIN.toLowerCase()) {
        return { ok: false, message: "This market is not open yet" };
      }
    }
    const allowance = await pub.readContract({
      address: TAC.usdc,
      abi: tacUsdcAbi,
      functionName: "allowance",
      args: [account, TAC.predictions],
    });
    const calls: { address: Address; abi: Abi; functionName: string; args: readonly unknown[]; label: string }[] = [];
    if (!open) {
      calls.push({
        address: TAC.predictions,
        abi: tacPredictionsAbi as unknown as Abi,
        functionName: "setMarket",
        args: [marketId, true],
        label: "Open market",
      });
    }
    if (allowance < atomic) {
      calls.push({
        address: TAC.usdc,
        abi: tacUsdcAbi as unknown as Abi,
        functionName: "approve",
        args: [TAC.predictions, MAX],
        label: "Approve vUSDC",
      });
    }
    calls.push({
      address: TAC.predictions,
      abi: tacPredictionsAbi as unknown as Abi,
      functionName: "buy",
      args: [marketId, side, atomic],
      label: `Buy ${input.side}`,
    });
    const paint = (active: number, doneThrough: number) => {
      input.onSteps?.(
        calls.map((call, index) => ({
          label: call.label,
          state: index < doneThrough ? "done" : index === active ? "active" : "wait",
        })),
      );
    };
    paint(0, 0);
    input.onStatus?.(calls.length === 1 ? "Confirm in your wallet" : "One confirmation for every step");
    try {
      const hash = await sponsoredWriteCalls({
        wallet,
        public: pub,
        account,
        chain: base,
        onStatus: input.onStatus,
        requests: calls.map(({ address, abi, functionName, args }) => ({ address, abi, functionName, args })),
      });
      paint(-1, calls.length);
      return { ok: true, hash, usdc };
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      if (!/BATCH_UNSUPPORTED|does not support|wallet_sendCalls/i.test(text)) throw error;
      let hash: Hex = "0x";
      for (let index = 0; index < calls.length; index += 1) {
        paint(index, index);
        const call = calls[index]!;
        hash = await write(input, wallet, pub, account, {
          address: call.address,
          abi: call.abi,
          functionName: call.functionName,
          args: call.args,
        });
      }
      paint(-1, calls.length);
      return { ok: true, hash, usdc };
    }
  } catch (error) {
    return { ok: false, message: explain(error) };
  }
}

export async function executeTacSell(
  input: WalletBits & { key: string; side: "Up" | "Down" },
): Promise<TacResult> {
  try {
    const { account, pub, wallet } = await clients(input);
    const marketId = marketIdOf(input.key);
    const side = input.side === "Up" ? 0 : 1;
    const position = await pub.readContract({
      address: TAC.predictions,
      abi: tacPredictionsAbi,
      functionName: "positions",
      args: [marketId, account, side],
    });
    const shares = position[0];
    if (shares === 0n) return { ok: false, message: "No on-chain position on this side" };
    input.onStatus?.("Selling…");
    const hash = await write(input, wallet, pub, account, {
      address: TAC.predictions,
      abi: tacPredictionsAbi as unknown as Abi,
      functionName: "sell",
      args: [marketId, side, shares],
    });
    return { ok: true, hash, usdc: Number(shares) / 1_000_000 };
  } catch (error) {
    return { ok: false, message: explain(error) };
  }
}

async function reward(
  input: WalletBits,
  functionName: "claim" | "checkIn" | "claimMystery" | "claimCampaign",
): Promise<TacResult> {
  try {
    const { account, pub, wallet } = await clients(input);
    const treasury = functionName === "claim";
    input.onStatus?.("Confirm in your wallet…");
    const hash = await write(input, wallet, pub, account, {
      address: treasury ? TAC.treasury : TAC.rewards,
      abi: (treasury ? tacTreasuryAbi : tacRewardsAbi) as unknown as Abi,
      functionName,
    });
    return { ok: true, hash, usdc: 0 };
  } catch (error) {
    return { ok: false, message: explain(error) };
  }
}

export const claimWelcome = (input: WalletBits) => reward(input, "claim");
export const checkInOnchain = (input: WalletBits) => reward(input, "checkIn");
export const claimMysteryOnchain = (input: WalletBits) => reward(input, "claimMystery");
export const claimCampaignOnchain = (input: WalletBits) => reward(input, "claimCampaign");
