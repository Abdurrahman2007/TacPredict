import { useCallback, type ReactNode } from "react";
import { useDynamicContext } from "@dynamic-labs/sdk-react-core";
import { LoginContext } from "@/components/login-context";
import { useBaseWallet } from "@/lib/onchain/use-base-wallet";
import { safeAuthNext, type AuthNext } from "@/lib/auth-config";

/**
 * Opens Dynamic's official auth modal (Console-configured UI).
 * No custom AuthPanel / fake copy.
 */
export function LoginDynamicBridge({ children }: { children: ReactNode }) {
  const wallet = useBaseWallet();
  const { user, primaryWallet, setShowAuthFlow, sdkHasLoaded } = useDynamicContext();
  const connected = Boolean(wallet.address || primaryWallet?.address);

  const openDialog = useCallback(
    (target: AuthNext = "/", opts?: { forceWallet?: boolean }) => {
      sessionStorage.setItem("tac-auth-next", safeAuthNext(target));
      const needWallet = Boolean(opts?.forceWallet) || (Boolean(user) && !connected);
      if (connected && !needWallet) return;
      if (!sdkHasLoaded) {
        // SDK still booting — retry once it mounts the modal host.
        window.setTimeout(() => setShowAuthFlow(true), 300);
        return;
      }
      setShowAuthFlow(true);
    },
    [connected, sdkHasLoaded, setShowAuthFlow, user],
  );

  return <LoginContext.Provider value={openDialog}>{children}</LoginContext.Provider>;
}
