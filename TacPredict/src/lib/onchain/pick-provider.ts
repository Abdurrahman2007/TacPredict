import type { WalletChoice, WalletProvider } from "./wallet";

/** A live signer: the one already held, the browser wallet, or an announced wallet. */
export function pickWalletProvider(
  current: WalletProvider | null | undefined,
  wallets: WalletChoice[] = [],
): WalletProvider | null {
  if (current?.request) return current;
  if (typeof window === "undefined") return null;
  const injected = (window as unknown as { ethereum?: WalletProvider }).ethereum;
  if (injected?.request) return injected;
  return wallets.find((wallet) => wallet.provider?.request)?.provider ?? null;
}

/** Returns a signer and asks the wallet to connect if it has not approved this site yet. */
export async function requestWalletProvider(
  current: WalletProvider | null | undefined,
  wallets: WalletChoice[] = [],
): Promise<WalletProvider | null> {
  const signer = pickWalletProvider(current, wallets);
  if (!signer) return null;
  try {
    const accounts = await signer.request({ method: "eth_accounts" });
    if (!Array.isArray(accounts) || accounts.length === 0) {
      await signer.request({ method: "eth_requestAccounts" });
    }
  } catch {
    /* The wallet can still sign; a rejected account prompt is handled by the caller. */
  }
  return signer;
}
