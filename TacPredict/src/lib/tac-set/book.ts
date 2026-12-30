import { useQuery } from "@tanstack/react-query";
import { createPublicClient, getAddress, http } from "viem";
import { base } from "viem/chains";
import {
  ASSETS,
  ASSET_KEYS,
  DAY_DURATION,
  HOME_MINUTES,
  windowStartFor,
  type UpDownAsset,
} from "@/lib/updown/window.mjs";
import { TAC, marketIdOf, tacPredictionsAbi } from "./contracts";

export type TacSideBook = { shares: number; cost: number };
export type TacHolding = {
  key: string;
  title: string;
  side: "Up" | "Down";
  shares: number;
  cost: number;
};

function pub() {
  return createPublicClient({ chain: base, transport: http("https://mainnet.base.org") });
}

function pair(row: unknown): TacSideBook {
  const value = row as { shares?: bigint; cost?: bigint } & readonly bigint[];
  const shares = value?.shares ?? value?.[0] ?? 0n;
  const cost = value?.cost ?? value?.[1] ?? 0n;
  return { shares: Number(shares) / 1_000_000, cost: Number(cost) / 1_000_000 };
}

export async function readTacMarket(address: string, key: string) {
  const account = getAddress(address);
  const id = marketIdOf(key);
  const client = pub();
  const [up, down] = await Promise.all([
    client.readContract({
      address: TAC.predictions,
      abi: tacPredictionsAbi,
      functionName: "positions",
      args: [id, account, 0],
    }),
    client.readContract({
      address: TAC.predictions,
      abi: tacPredictionsAbi,
      functionName: "positions",
      args: [id, account, 1],
    }),
  ]);
  return { up: pair(up), down: pair(down) };
}

export function useTacMarket(address: string | null | undefined, key: string) {
  return useQuery({
    queryKey: ["tac-market", address?.toLowerCase() ?? null, key],
    enabled: Boolean(address && key),
    queryFn: () => readTacMarket(address as string, key),
    refetchInterval: 8_000,
    staleTime: 3_000,
  });
}

export async function readOpenTacPositions(address: string): Promise<TacHolding[]> {
  const account = getAddress(address);
  const now = Date.now();
  const keys: { key: string; title: string }[] = [];
  const seen = new Set<string>();
  for (const asset of ASSET_KEYS as UpDownAsset[]) {
    const name = ASSETS[asset].short;
    for (let i = 0; i < 8; i += 1) {
      const start = windowStartFor(now - i * HOME_MINUTES * 60_000, HOME_MINUTES);
      const key = `reference-${asset}-${start}-${HOME_MINUTES}`;
      if (seen.has(key)) continue;
      seen.add(key);
      keys.push({ key, title: `${name} · 10m` });
    }
    const day = windowStartFor(now, DAY_DURATION);
    const dayKey = `reference-${asset}-${day}-${DAY_DURATION}`;
    if (!seen.has(dayKey)) {
      seen.add(dayKey);
      keys.push({ key: dayKey, title: `${name} · 1 day` });
    }
  }
  const contracts = keys.flatMap((item) =>
    ([0, 1] as const).map((side) => ({
      address: TAC.predictions,
      abi: tacPredictionsAbi,
      functionName: "positions" as const,
      args: [marketIdOf(item.key), account, side] as const,
    })),
  );
  const results = await pub().multicall({ contracts, allowFailure: true });
  const open: TacHolding[] = [];
  results.forEach((result, index) => {
    if (result.status !== "success") return;
    const book = pair(result.result);
    if (!(book.shares > 0.01)) return;
    const item = keys[Math.floor(index / 2)];
    if (!item) return;
    open.push({
      key: item.key,
      title: item.title,
      side: index % 2 === 0 ? "Up" : "Down",
      shares: book.shares,
      cost: book.cost,
    });
  });
  return open;
}

export function useOpenTacPositions(address: string | null | undefined) {
  return useQuery({
    queryKey: ["tac-open", address?.toLowerCase() ?? null],
    enabled: Boolean(address),
    queryFn: () => readOpenTacPositions(address as string),
    refetchInterval: 12_000,
    staleTime: 4_000,
  });
}
