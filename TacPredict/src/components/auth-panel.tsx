import { useEffect, useRef } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useDynamicContext } from "@dynamic-labs/sdk-react-core";
import { ArrowRight, Loader2 } from "lucide-react";
import { FarcasterSignIn } from "@/components/farcaster-sign-in";
import { safeAuthNext, type AuthNext } from "@/lib/auth-config";
import { useBaseWallet } from "@/lib/onchain/use-base-wallet";

/**
 * Opens the official Dynamic auth popup (centred modal — Console branding and
 * login methods) and sends the user on once a wallet/session exists.
 * No custom or fake form: the sign-in UI itself is always Dynamic's.
 */
export function AuthPanel({
  next = "/",
  onSuccess,
}: {
  next?: AuthNext;
  onSuccess?: () => void;
  forceWallet?: boolean;
}) {
  const navigate = useNavigate();
  const wallet = useBaseWallet();
  const { user, primaryWallet, setShowAuthFlow, showAuthFlow, sdkHasLoaded } =
    useDynamicContext();
  const connected = Boolean(wallet.address || primaryWallet?.address);
  const autoOpened = useRef(false);

  // Fresh visit: pop the official modal once. A restored connection never gets a popup.
  useEffect(() => {
    if (autoOpened.current) return;
    if (!sdkHasLoaded || wallet.restoring || user || connected) return;
    autoOpened.current = true;
    sessionStorage.setItem("tac-auth-next", safeAuthNext(next));
    setShowAuthFlow(true);
  }, [sdkHasLoaded, wallet.restoring, user, connected, next, setShowAuthFlow]);

  useEffect(() => {
    if (!user && !connected) return;
    if (onSuccess) onSuccess();
    else void navigate({ to: safeAuthNext(next) });
  }, [user, connected, navigate, next, onSuccess]);

  const signedIn = Boolean(user) || connected;
  const loading = !sdkHasLoaded || wallet.restoring;
  const disabled = loading || signedIn;

  return (
    <>
    <button
      type="button"
      className="auth-cta"
      disabled={disabled}
      onClick={() => {
        sessionStorage.setItem("tac-auth-next", safeAuthNext(next));
        setShowAuthFlow(true);
      }}
      aria-haspopup="dialog"
      aria-expanded={showAuthFlow}
    >
      {disabled ? (
        <>
          <Loader2 className="size-4 animate-spin" aria-hidden />
          {signedIn ? "Signed in — opening TacPredict" : "Getting ready…"}
        </>
      ) : (
        <>
          Continue to sign in
          <ArrowRight className="size-4" aria-hidden />
        </>
      )}
    </button>
    <div className="mt-3">
      <FarcasterSignIn
        disabled={disabled}
        compact
        onSuccess={async () => {
          if (onSuccess) onSuccess();
          else void navigate({ to: safeAuthNext(next) });
        }}
        onError={() => {}}
      />
    </div>
    </>
  );
}
