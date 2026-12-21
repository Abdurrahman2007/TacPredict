import { useCallback, useState } from "react";
import { useLoginDialog } from "@/components/login-dialog";
import { type AuthNext } from "@/lib/auth-config";
import { useBaseWallet } from "@/lib/onchain/use-base-wallet";
import { signInWithEthereumWallet } from "@/lib/onchain/wallet-auth";
import { markSiweAttempt } from "@/lib/onchain/siwe-attempt.mjs";
import { ACCESS_LABEL, walletAccess } from "@/lib/onchain/wallet-access.mjs";
import { useProtocolUser } from "@/lib/protocol/use-auth-user";
import { showWalletNotice } from "@/lib/wallet-notice";

/**
 * On-chain gate: email/Google alone is not enough — a wallet must be connected.
 * `run()` opens Dynamic's official auth UI when no wallet is linked.
 */
export function useWalletAccess(next: AuthNext = "/") {
  const wallet = useBaseWallet();
  const auth = useProtocolUser();
  const login = useLoginDialog();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const restoring = wallet.restoring;
  const state = walletAccess({ address: wallet.address, signedIn: Boolean(auth.user) });
  const { provider, address, chainId } = wallet;

  const run = useCallback(async (): Promise<{ ok: true } | { ok: false; message: string }> => {
    setError("");
    if (restoring) return { ok: false, message: "" };
    if (state === "connect") {
      // Email/Google users hit forceWallet so they must link a wallet before trading.
      login(next, { forceWallet: Boolean(auth.user) });
      return { ok: false, message: "" };
    }
    if (state !== "verify") return { ok: true };
    const injected = (window as unknown as { ethereum?: typeof provider }).ethereum;
    const signer = provider ?? (injected?.request ? injected : null);
    const fail = (message: string) => {
      setError(message);
      showWalletNotice(message);
      return { ok: false as const, message };
    };
    if (!signer) {
      login(next, { forceWallet: true });
      return { ok: false, message: "" };
    }
    setBusy(true);
    try {
      if (address) markSiweAttempt(address);
      await signInWithEthereumWallet(signer, address, chainId);
      return { ok: true };
    } catch (cause) {
      const text = cause instanceof Error ? cause.message : "";
      return fail(
        text.length > 0 && text.length < 220
          ? text
          : "Verification was not completed. Please try again.",
      );
    } finally {
      setBusy(false);
    }
  }, [restoring, state, provider, address, chainId, login, next, auth.user]);

  return {
    state,
    restoring,
    busy,
    error,
    run,
    ready: auth.ready,
    label: restoring ? "Connecting…" : busy ? "Waiting for wallet…" : ACCESS_LABEL[state],
  };
}
