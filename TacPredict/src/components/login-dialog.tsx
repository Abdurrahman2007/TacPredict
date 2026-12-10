import { useContext, useEffect, useState, type ComponentType, type ReactNode } from "react";
import { WalletConnectButton } from "@/components/wallet-connect-button";
import { useWeb3Ready } from "@/components/providers/web3-ready";
import { LoginContext, type LoginOpenFn } from "@/components/login-context";

export const useLoginDialog = () => useContext(LoginContext);

/**
 * Opens official Dynamic auth UI only — no custom wallet list on our pages.
 */
export function LoginDialogProvider({ children }: { children: ReactNode }) {
  const web3Ready = useWeb3Ready();
  const [Bridge, setBridge] = useState<ComponentType<{ children: ReactNode }> | null>(null);

  useEffect(() => {
    if (!web3Ready) return;
    let cancelled = false;
    void import("./login-dynamic-bridge").then((mod) => {
      if (!cancelled) setBridge(() => mod.LoginDynamicBridge);
    });
    return () => {
      cancelled = true;
    };
  }, [web3Ready]);

  if (!web3Ready || !Bridge) {
    const noop: LoginOpenFn = () => {};
    return <LoginContext.Provider value={noop}>{children}</LoginContext.Provider>;
  }
  return <Bridge>{children}</Bridge>;
}

export function LoginButton() {
  return <WalletConnectButton />;
}
