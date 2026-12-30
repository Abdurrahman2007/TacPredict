import { useSyncExternalStore } from "react";

export type ChainFill = {
  id: string;
  marketId: string;
  title: string;
  side: "Up" | "Down";
  kind: "buy" | "sell";
  usdc: number;
  shares: number;
  priceCents: number;
  at: string;
  hash?: string;
};

const KEY = "tac-chain-fills-v1";
const EVENT = "tac-chain-fills";
let snapshot: ChainFill[] = [];
let snapshotRaw: string | null = null;

function parse(raw: string | null): ChainFill[] {
  if (!raw) return [];
  try {
    const rows = JSON.parse(raw) as ChainFill[];
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}

function read(): ChainFill[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw === snapshotRaw) return snapshot;
    snapshotRaw = raw;
    snapshot = parse(raw);
    return snapshot;
  } catch {
    return snapshot;
  }
}

export function pushFill(fill: ChainFill) {
  const next = [fill, ...read().filter((row) => row.id !== fill.id)].slice(0, 80);
  const raw = JSON.stringify(next);
  localStorage.setItem(KEY, raw);
  snapshotRaw = raw;
  snapshot = next;
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(cb: () => void) {
  const onChange = () => {
    read();
    cb();
  };
  window.addEventListener(EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

export function useChainFills() {
  return useSyncExternalStore(subscribe, read, () => []);
}
