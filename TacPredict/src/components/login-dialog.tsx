import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { AuthPopup } from "./auth-popup";
import { WalletConnectButton } from "@/components/wallet-connect-button";
import { useBaseWallet } from "@/lib/onchain/use-base-wallet";
import { safeAuthNext, type AuthNext } from "@/lib/auth-config";

const LoginContext = createContext<(next?: AuthNext) => void>(() => {});

export const useLoginDialog = () => useContext(LoginContext);

/** Black login: Email, Gmail, Farcaster, then username and a bound wallet. */
export function LoginDialogProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const openLogin = useCallback((target?: AuthNext) => {
    sessionStorage.setItem("tac-auth-next", safeAuthNext(target));
    setOpen(true);
  }, []);

  return (
    <LoginContext.Provider value={openLogin}>
      {children}
      <AuthPopup open={open} onClose={() => setOpen(false)} />
    </LoginContext.Provider>
  );
}

/** Header control. Connected wallets stay on the wallet button. Everyone else gets the black login. */
export function LoginButton() {
  const open = useLoginDialog();
  const wallet = useBaseWallet();
  if (wallet.address) return <WalletConnectButton />;
  return (
    <button
      type="button"
      onClick={() => open("/")}
      className="h-10 rounded-full bg-white px-4 text-sm font-semibold text-black"
    >
      Log in
    </button>
  );
}
