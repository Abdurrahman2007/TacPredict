import { BaseWalletContext as Context } from "./wallet-context";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { BASE_NETWORK, isAddress } from "./base";
import { pickWalletProvider } from "./pick-provider";
import {
  clearLastConnectedWallet,
  readLastConnectedWallet,
  writeLastConnectedWallet,
} from "./siwe-attempt.mjs";

export type WalletProvider = {
  request: (input: { method: string; params?: unknown[] }) => Promise<unknown>;
  on?: (event: string, callback: (...args: unknown[]) => void) => void;
  removeListener?: (event: string, callback: (...args: unknown[]) => void) => void;
};
export type WalletChoice = { id: string; name: string; provider: WalletProvider };
export type WalletState = {
  provider: WalletProvider | null;
  wallets: WalletChoice[];
  address: string | null;
  chainId: number | null;
  usdc: bigint | null;
  gasBalance: bigint | null;
  busy: boolean;
  error: string;
  /**
   * True until wagmi has reported a definitive state (connected or
   * disconnected) for this page view. While true, no UI may render a
   * "Connect wallet" control: wagmi is still restoring a stored
   * connection from localStorage, and showing "disconnected" then would
   * be a flash, not a fact. See WagmiBaseBridge.
   */
  restoring: boolean;
  /** Mark wagmi as settled without touching the address (disconnected case). */
  settleWagmi: () => void;
  connect: (wallet: WalletChoice) => Promise<void>;
  /**
   * Mirror an account that wagmi/RainbowKit already connected. Never prompts the wallet and never
   * calls eth_requestAccounts, so a restored or already-approved connection cannot ask again.
   */
  adopt: (account: { address: string; chainId: number | null; provider?: WalletProvider | null }) => void;
  disconnect: () => void;
  refresh: () => Promise<void>;
  switchToBase: () => Promise<void>;
};

const message = (error: unknown) => {
  const code = (error as { code?: number })?.code;
  return code === 4001
    ? "Wallet request cancelled."
    : "Wallet unavailable. Check your wallet and try again.";
};

export function BaseWalletProvider({ children }: { children: ReactNode }) {
  const [wallets, setWallets] = useState<WalletChoice[]>([]);
  const [provider, setProvider] = useState<WalletProvider | null>(null);
  const [address, setAddress] = useState<string | null>(() => readLastConnectedWallet());
  const [chainId, setChainId] = useState<number | null>(BASE_NETWORK.id);
  const [usdc, setUsdc] = useState<bigint | null>(null);
  const [gasBalance, setGasBalance] = useState<bigint | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [restoring, setRestoring] = useState(true);
  const settleWagmi = useCallback(() => setRestoring(false), []);
  const revision = useRef(0);
  const adopted = useRef<string | null>(readLastConnectedWallet());
  const connectionLock = useRef(false);
  const identity = useRef("");
  const invalidate = useCallback(() => {
    revision.current += 1;
  }, []);

  // Hard cap: never leave every page on "Connecting…" if wagmi never settles.
  useEffect(() => {
    const cached = readLastConnectedWallet();
    if (cached) {
      adopted.current = cached;
      setAddress((cur) => cur ?? cached);
      setRestoring(false);
    }
    const timer = window.setTimeout(() => setRestoring(false), 1_800);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const announce = (event: Event) => {
      const detail = (
        event as CustomEvent<{ info?: { uuid?: string; name?: string }; provider?: WalletProvider }>
      ).detail;
      if (!detail?.info?.uuid || !detail.provider?.request) return;
      const wallet = {
        id: detail.info.uuid,
        name: detail.info.name || "Browser wallet",
        provider: detail.provider,
      };
      setWallets((current) =>
        current.some((item) => item.id === wallet.id)
          ? current
          : [...current.filter((item) => item.provider !== wallet.provider), wallet],
      );
    };
    window.addEventListener("eip6963:announceProvider", announce);
    window.dispatchEvent(new Event("eip6963:requestProvider"));
    const injected = (window as unknown as { ethereum?: WalletProvider }).ethereum;
    if (injected?.request)
      setWallets((current) =>
        current.length ? current : [{ id: "injected", name: "Browser wallet", provider: injected }],
      );
    return () => window.removeEventListener("eip6963:announceProvider", announce);
  }, []);

  // A reload remembers the address before the signer is back. Attach the browser wallet as soon as it exists
  // so Buy, Sell and the mystery box can open a signature instead of saying the wallet is not ready.
  useEffect(() => {
    if (provider || !address) return;
    const next = pickWalletProvider(null, wallets);
    if (next) setProvider(next);
  }, [provider, address, wallets]);

  const sync = useCallback(async (wallet: WalletProvider) => {
    const version = ++revision.current;
    try {
      // An adopted account comes from wagmi: the provider's own account list may be empty after a
      // restored session, which must never turn a connected wallet into "Not connected".
      const fixed = adopted.current;
      const [accounts, chain] = await Promise.all([
        fixed ? Promise.resolve([fixed]) : wallet.request({ method: "eth_accounts" }),
        wallet.request({ method: "eth_chainId" }),
      ]);
      if (version !== revision.current) return;
      const selected = Array.isArray(accounts) && isAddress(accounts[0]) ? accounts[0] : fixed;
      const network =
        typeof chain === "string" && /^0x[0-9a-f]+$/i.test(chain)
          ? Number.parseInt(chain, 16)
          : BASE_NETWORK.id;
      const nextIdentity = `${selected ?? ""}:${network ?? ""}`;
      if (identity.current !== nextIdentity) {
        setUsdc(null);
        setGasBalance(null);
        identity.current = nextIdentity;
      }
      if (selected) writeLastConnectedWallet(selected);
      setAddress(selected);
      setChainId(network);
      if (!selected || network !== BASE_NETWORK.id) return;
      const gas = await wallet.request({ method: "eth_getBalance", params: [selected, "latest"] });
      if (version !== revision.current) return;
      setUsdc(null); // Real token balances are not a prediction-trading balance.
      if (typeof gas === "string" && /^0x[0-9a-f]+$/i.test(gas)) setGasBalance(BigInt(gas));
      setError("");
    } catch {
      if (version === revision.current) setError("");
    }
  }, []);

  useEffect(() => {
    if (!provider) return;
    const changed = () => {
      void sync(provider);
    };
    const disconnected = () => {
      // wagmi owns the connection state for an adopted account and reports its own disconnect.
      if (adopted.current) return;
      ++revision.current;
      setAddress(null);
      setChainId(null);
      setUsdc(null);
      setGasBalance(null);
    };
    provider.on?.("accountsChanged", changed);
    provider.on?.("chainChanged", changed);
    provider.on?.("disconnect", disconnected);
    void sync(provider);
    // Poll often so a fresh Base ETH / deposit shows in the header within seconds.
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void sync(provider);
    }, 4_000);
    const onFocus = () => void sync(provider);
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
      invalidate();
      provider.removeListener?.("accountsChanged", changed);
      provider.removeListener?.("chainChanged", changed);
      provider.removeListener?.("disconnect", disconnected);
    };
  }, [provider, address, sync, invalidate]);

  const adopt = useCallback<WalletState["adopt"]>((account) => {
    if (!isAddress(account.address)) return;
    if (adopted.current?.toLowerCase() !== account.address.toLowerCase()) {
      setUsdc(null);
      setGasBalance(null);
    }
    adopted.current = account.address;
    writeLastConnectedWallet(account.address);
    // An adopted address is a definitive connected state: stop restoring.
    setRestoring(false);
    setAddress((current) =>
      current?.toLowerCase() === account.address.toLowerCase() ? current : account.address,
    );
    if (account.chainId !== null) setChainId(account.chainId);
    const next =
      account.provider ?? (window as unknown as { ethereum?: WalletProvider }).ethereum ?? null;
    if (next) setProvider((current) => (current === next ? current : next));
  }, []);

  const connect = async (wallet: WalletChoice) => {
    adopted.current = null;
    if (connectionLock.current) return;
    connectionLock.current = true;
    setBusy(true);
    setError("");
    try {
      const existing = await wallet.provider.request({ method: "eth_accounts" });
      const accounts =
        Array.isArray(existing) && existing.length
          ? existing
          : await wallet.provider.request({ method: "eth_requestAccounts" });
      if (!Array.isArray(accounts) || !isAddress(accounts[0])) throw new Error("No wallet account");
      adopted.current = accounts[0];
      writeLastConnectedWallet(accounts[0]);
      setAddress(accounts[0]);
      setProvider(wallet.provider);
      setRestoring(false);
      await sync(wallet.provider);
    } catch (e) {
      setError(message(e));
    } finally {
      connectionLock.current = false;
      setBusy(false);
    }
  };
  const disconnect = useCallback(() => {
    ++revision.current;
    adopted.current = null;
    clearLastConnectedWallet();
    setRestoring(false);
    setProvider(null);
    setAddress(null);
    setChainId(null);
    setUsdc(null);
    setGasBalance(null);
    setError("");
  }, []);
  const refresh = async () => {
    if (provider && !busy) {
      setBusy(true);
      try {
        await sync(provider);
      } finally {
        setBusy(false);
      }
    }
  };
  const switchToBase = async () => {
    if (!provider || busy) return;
    setBusy(true);
    setError("");
    try {
      await provider.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId: BASE_NETWORK.hexId }],
      });
      await sync(provider);
    } catch (e) {
      setError(
        (e as { code?: number })?.code === 4902
          ? "Add Base to your wallet, then reconnect."
          : message(e),
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <Context.Provider
      value={{
        wallets,
        provider,
        address,
        chainId,
        usdc,
        gasBalance,
        busy,
        error,
        restoring,
        settleWagmi,
        connect,
        adopt,
        disconnect,
        refresh,
        switchToBase,
      }}
    >
      {children}
    </Context.Provider>
  );
}
