import { useRouter } from "@tanstack/react-router";
import { useEffect, useRef } from "react";
import { useAccount, useAccountEffect, useReconnect } from "wagmi";
import { useBaseWallet } from "@/lib/onchain/use-base-wallet";
import type { WalletProvider } from "@/lib/onchain/wallet";
import { signInWithEthereumWallet } from "@/lib/onchain/wallet-auth";
import { shouldRequestWalletSignIn } from "@/lib/onchain/wallet-signin-policy.mjs";
import {
  hasSiweAttempt,
  markSiweAttempt,
  readLastConnectedWallet,
  writeLastConnectedWallet,
} from "@/lib/onchain/siwe-attempt.mjs";
import { supabase } from "@/integrations/supabase/client";
import { sessionMatchesWallet } from "@/lib/onchain/wallet-session.mjs";
import { safeAuthNext } from "@/lib/auth-config";
import { showWalletNotice } from "@/lib/wallet-notice";

const pending = new Map<string, Promise<void>>();

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error("wallet provider timeout")), ms);
    promise.then(
      (value) => {
        window.clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        window.clearTimeout(timer);
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}

/**
 * Keeps BaseWalletProvider in sync with wagmi.
 * Reload NEVER clears a remembered wallet or opens Connect again.
 */
export function WagmiBaseBridge() {
  const { address, isConnected, connector, chainId, status } = useAccount();
  const { reconnect } = useReconnect();
  const { address: baseAddress, adopt, settleWagmi } = useBaseWallet();
  const router = useRouter();
  const siweDone = useRef<string | null>(null);
  const bridging = useRef<string | null>(null);
  const freshConnect = useRef(false);
  const initialStoredWallet = useRef<string | null>(readLastConnectedWallet());
  const reconnectTried = useRef(false);

  useAccountEffect({
    onConnect({ address: connectedAddr, isReconnected }) {
      const wasPreviouslyConnected =
        initialStoredWallet.current !== null &&
        initialStoredWallet.current.toLowerCase() === connectedAddr.toLowerCase();
      freshConnect.current = !isReconnected && !wasPreviouslyConnected;
      writeLastConnectedWallet(connectedAddr);
      initialStoredWallet.current = connectedAddr;
    },
    onDisconnect() {
      freshConnect.current = false;
    },
  });

  // One soft reconnect after reload — never hammer reconnect.
  useEffect(() => {
    if (!initialStoredWallet.current) return;
    if (status !== "disconnected") {
      if (status === "connected") reconnectTried.current = true;
      return;
    }
    if (reconnectTried.current) return;
    reconnectTried.current = true;
    try {
      reconnect();
    } catch {
      /* ignore */
    }
  }, [reconnect, status]);

  // Mirror wagmi → BaseWallet. Never auto-disconnect on transient disconnected flaps.
  useEffect(() => {
    if (isConnected && address) {
      adopt({ address, chainId: chainId ?? null });
      return;
    }
    if (status === "disconnected") {
      const stored = readLastConnectedWallet();
      const injected = (window as unknown as { ethereum?: WalletProvider }).ethereum ?? null;
      if (stored && injected?.request) {
        adopt({ address: stored, chainId: 8453, provider: injected });
      } else {
        settleWagmi();
      }
    }
  }, [status, isConnected, address, chainId, baseAddress, adopt, settleWagmi]);

  useEffect(() => {
    if (status !== "reconnecting" && status !== "connecting") return;
    const timer = window.setTimeout(() => settleWagmi(), 1_800);
    return () => window.clearTimeout(timer);
  }, [status, settleWagmi]);

  useEffect(() => {
    if (status === "disconnected") return;
    if (!isConnected || !address || !connector) return;
    const key = address.toLowerCase();
    if (bridging.current === key) return;
    if (pending.has(key)) return;

    bridging.current = key;
    void (async () => {
      try {
        const provider = (await withTimeout(connector.getProvider(), 5000).catch(
          () => (window as unknown as { ethereum?: WalletProvider }).ethereum,
        )) as WalletProvider | undefined;
        if (!provider?.request) {
          adopt({ address, chainId: chainId ?? null });
          return;
        }

        adopt({ address, chainId: chainId ?? null, provider });

        const path = window.location.pathname;
        if (path === "/admin" || path.startsWith("/admin/")) return;
        if (siweDone.current === key) return;

        const { data } = await supabase.auth.getSession();
        const signedIn = sessionMatchesWallet(data.session, key);
        if (signedIn) {
          markSiweAttempt(key);
          siweDone.current = key;
          return;
        }

        const decision = shouldRequestWalletSignIn({
          freshConnect: freshConnect.current,
          signedIn,
          alreadyAttempted: hasSiweAttempt(key),
        });

        if (decision === "skip" || decision === "none") {
          siweDone.current = key;
          return;
        }

        if (decision === "sign") {
          const inFlight = pending.get(key);
          if (inFlight) await inFlight;
          else {
            markSiweAttempt(key);
            siweDone.current = key;
            const login = signInWithEthereumWallet(provider, address, chainId ?? null)
              .then(() => undefined)
              .catch((cause: unknown) => {
                showWalletNotice(
                  cause instanceof Error && cause.message
                    ? cause.message
                    : "Verification was not completed. Open Portfolio to retry once.",
                );
                throw cause;
              });
            pending.set(key, login);
            try {
              await login;
            } finally {
              pending.delete(key);
            }
          }
        }
        siweDone.current = key;
        freshConnect.current = false;

        const next = sessionStorage.getItem("tac-auth-next");
        if (next) {
          sessionStorage.removeItem("tac-auth-next");
          const target = safeAuthNext(next);
          if (next === target && target !== window.location.pathname) {
            void router.navigate({ to: target });
          }
        }
      } catch (error) {
        console.error("[web3] wallet bridge failed", error);
      } finally {
        bridging.current = null;
      }
    })();
  }, [address, isConnected, connector, chainId, status, adopt, router]);

  return null;
}
