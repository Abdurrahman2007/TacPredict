import { useEffect, useState } from "react";
import { createWalletClient, custom, type Address } from "viem";
import { base } from "viem/chains";
import { Mail } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { accountApi } from "@/lib/accounts/client";
import { normalizeUsername } from "@/lib/accounts/rules.mjs";
import { useBaseWallet } from "@/lib/onchain/use-base-wallet";
import { getWalletLinkChallenge, proveWalletLink } from "@/lib/protocol/wallet-link.functions";
import { FarcasterSignIn } from "@/components/farcaster-sign-in";
import { WalletConnectButton } from "@/components/wallet-connect-button";
import { BRAND_LOGO_URL } from "@/lib/brand";

type Step = "pick" | "email" | "code" | "username" | "wallet";

/** Black sign-in: Email, Gmail, or Farcaster, then a username and one bound wallet. */
export function AuthPopup({ open, onClose }: { open: boolean; onClose: () => void }) {
  const wallet = useBaseWallet();
  const [step, setStep] = useState<Step>("pick");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [username, setUsername] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!open) return;
    let live = true;
    setMessage("");
    void supabase.auth.getSession().then(async ({ data }) => {
      if (!live) return;
      if (!data.session) {
        setStep("pick");
        return;
      }
      try {
        const account = await accountApi();
        if (!live) return;
        if (account.profile.username) {
          setUsername(account.profile.username);
          setStep("wallet");
        } else setStep("username");
      } catch {
        if (live) setStep("username");
      }
    });
    return () => {
      live = false;
    };
  }, [open]);

  if (!open) return null;

  async function sendCode() {
    const next = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(next)) {
      setMessage("Enter a valid email");
      return;
    }
    setBusy(true);
    setMessage("");
    const { error } = await supabase.auth.signInWithOtp({ email: next, options: { shouldCreateUser: true } });
    setBusy(false);
    if (error) {
      setMessage(error.message);
      return;
    }
    setEmail(next);
    setStep("code");
  }

  async function verifyCode() {
    setBusy(true);
    setMessage("");
    const { error } = await supabase.auth.verifyOtp({ email, token: code.trim(), type: "email" });
    setBusy(false);
    if (error) {
      setMessage(error.message);
      return;
    }
    setStep("username");
  }

  async function google() {
    setBusy(true);
    setMessage("");
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${window.location.origin}/auth` },
    });
    if (error) {
      setBusy(false);
      setMessage(error.message);
    }
  }

  async function saveName() {
    setBusy(true);
    setMessage("");
    try {
      const name = normalizeUsername(username);
      await accountApi("/username", { username: name });
      setUsername(name);
      setStep("wallet");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not save username");
    } finally {
      setBusy(false);
    }
  }

  async function bind() {
    if (!wallet.provider || !wallet.address) {
      setMessage("Connect a wallet first");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const challenge = await getWalletLinkChallenge({ data: { address: wallet.address } });
      const client = createWalletClient({
        chain: base,
        account: wallet.address as Address,
        transport: custom(wallet.provider),
      });
      const signature = await client.signMessage({ message: challenge.message });
      await proveWalletLink({ data: { id: challenge.id, signature } });
      onClose();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Wallet could not be bound");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[80] grid place-items-end bg-black/75 p-3 sm:place-items-center" role="presentation">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-popup-title"
        className="w-full max-w-md rounded-3xl border border-white/10 bg-black px-5 pb-6 pt-5 text-white shadow-2xl"
      >
        <div className="mb-4 flex items-center justify-between">
          <img src={BRAND_LOGO_URL} alt="" className="size-9 rounded-xl" />
          <button type="button" className="text-sm text-white/60" onClick={onClose}>
            Close
          </button>
        </div>
        <h2 id="auth-popup-title" className="text-2xl font-semibold tracking-tight">
          {step === "username" ? "Pick a username" : step === "wallet" ? "Bind your wallet" : "Log in"}
        </h2>
        <p className="mt-1 text-sm text-white/55">
          {step === "wallet"
            ? "This wallet stays linked to this account."
            : "Email, Gmail, or Farcaster. Then a username and one wallet."}
        </p>

        {step === "pick" && (
          <div className="mt-6 space-y-3">
            <button type="button" className="flex h-12 w-full items-center justify-center gap-2 rounded-full bg-white text-sm font-semibold text-black" onClick={() => setStep("email")}>
              <Mail className="size-4" /> Email
            </button>
            <button type="button" disabled={busy} className="h-12 w-full rounded-full border border-white/20 text-sm font-semibold" onClick={() => void google()}>
              Gmail
            </button>
            <FarcasterSignIn
              disabled={busy}
              walletRow
              onSuccess={async () => setStep("username")}
              onError={setMessage}
            />
          </div>
        )}

        {step === "email" && (
          <form className="mt-6 space-y-3" onSubmit={(event) => { event.preventDefault(); void sendCode(); }}>
            <input
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="Email"
              className="h-12 w-full rounded-2xl border border-white/15 bg-white/5 px-4 text-sm outline-none"
            />
            <button type="submit" disabled={busy} className="h-12 w-full rounded-full bg-white text-sm font-semibold text-black">
              {busy ? "Sending…" : "Send code"}
            </button>
          </form>
        )}

        {step === "code" && (
          <form className="mt-6 space-y-3" onSubmit={(event) => { event.preventDefault(); void verifyCode(); }}>
            <input
              inputMode="numeric"
              autoComplete="one-time-code"
              value={code}
              onChange={(event) => setCode(event.target.value)}
              placeholder="Code"
              className="h-12 w-full rounded-2xl border border-white/15 bg-white/5 px-4 text-sm outline-none"
            />
            <button type="submit" disabled={busy} className="h-12 w-full rounded-full bg-white text-sm font-semibold text-black">
              {busy ? "Checking…" : "Continue"}
            </button>
          </form>
        )}

        {step === "username" && (
          <form className="mt-6 space-y-3" onSubmit={(event) => { event.preventDefault(); void saveName(); }}>
            <input
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              placeholder="username"
              className="h-12 w-full rounded-2xl border border-white/15 bg-white/5 px-4 text-sm outline-none"
            />
            <button type="submit" disabled={busy} className="h-12 w-full rounded-full bg-white text-sm font-semibold text-black">
              {busy ? "Saving…" : "Save username"}
            </button>
          </form>
        )}

        {step === "wallet" && (
          <div className="mt-6 space-y-4">
            <p className="text-sm text-white/70">@{username}</p>
            <div className="flex justify-center">
              <WalletConnectButton />
            </div>
            <button type="button" disabled={busy || !wallet.address} className="h-12 w-full rounded-full bg-white text-sm font-semibold text-black disabled:opacity-40" onClick={() => void bind()}>
              {busy ? "Binding…" : "Bind this wallet"}
            </button>
          </div>
        )}

        {message && <p className="mt-4 text-sm text-red-300">{message}</p>}
      </div>
    </div>
  );
}
