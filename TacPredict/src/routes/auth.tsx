import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, Fuel, Layers, ShieldCheck } from "lucide-react";
import { useEffect, useState, type ComponentType } from "react";
import { useWeb3Ready } from "@/components/providers/web3-ready";
import { safeAuthNext, type AuthNext } from "@/lib/auth-config";
import { BRAND_LOGO_URL } from "@/lib/brand";
import "@/styles/auth-dynamic.css";

/** Browser-only: undefined on the server so the wallet SDK stays out of the Worker bundle. */
const loadAuthPanel = import.meta.env.SSR ? undefined : () => import("@/components/auth-panel");

export const Route = createFileRoute("/auth")({
  validateSearch: (search: Record<string, unknown>) => ({ next: safeAuthNext(search["next"]) }),
  head: () => ({
    meta: [
      { title: "Sign in — TacPredict" },
      {
        name: "description",
        content: "Sign in to TacPredict with email, Google, Farcaster or your wallet. Base only.",
      },
    ],
  }),
  component: AuthPage,
});

const FEATURES = [
  {
    icon: ShieldCheck,
    title: "Official Dynamic sign-in",
    body: "Email, social or wallet — the secure popup is Dynamic's own.",
  },
  {
    icon: Layers,
    title: "Base only",
    body: "One network: Base mainnet. No chain switching, nothing else to pick.",
  },
  {
    icon: Fuel,
    title: "Real gas for on-chain tickets",
    body: "On-chain buys and sells need a little real ETH on Base. Paper trades are gas-free.",
  },
] as const;

function AuthPage() {
  const { next } = Route.useSearch();
  const web3Ready = useWeb3Ready();
  const [Panel, setPanel] = useState<ComponentType<{ next?: AuthNext }> | null>(null);

  useEffect(() => {
    if (!web3Ready || !loadAuthPanel) return;
    let cancelled = false;
    void loadAuthPanel().then((mod) => {
      if (!cancelled) setPanel(() => mod.AuthPanel);
    });
    return () => {
      cancelled = true;
    };
  }, [web3Ready]);

  return (
    <section className="mx-auto w-full max-w-[460px] px-1 pt-3 sm:pt-6">
      <Link
        to="/"
        className="inline-flex min-h-11 items-center gap-2 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="size-4" />
        Back home
      </Link>

      <div className="auth-stage">
        <div className="auth-card p-6 sm:p-8">
          <div className="auth-logo-wrap auth-rise">
            <img
              src={BRAND_LOGO_URL}
              alt="TacPredict"
              width={56}
              height={56}
              className="size-14 object-contain"
              decoding="async"
            />
          </div>

          <div className="auth-rise auth-rise-1 mt-6 text-center">
            <h1 className="text-[1.65rem] font-bold leading-tight tracking-tight text-white">
              Welcome to TacPredict
            </h1>
            <p className="mx-auto mt-2 max-w-[19rem] text-sm leading-relaxed text-slate-400">
              Predict BTC, ETH, SOL and BNB moves in minutes. Sign in once and you are in.
            </p>
          </div>

          <div className="auth-rise auth-rise-2 mt-5 flex flex-wrap items-center justify-center gap-2">
            <span className="auth-chip">
              <span className="size-1.5 rounded-full bg-emerald-400" aria-hidden />
              Base mainnet
            </span>
            <span className="auth-chip">Virtual USDC</span>
            <span className="auth-chip">5m – 24h</span>
          </div>

          <div className="auth-rise auth-rise-3 mt-7">
            {web3Ready && Panel ? (
              <Panel next={next} />
            ) : (
              <button type="button" className="auth-cta" disabled>
                Getting ready…
              </button>
            )}
            <p className="mt-3 text-center text-[11px] leading-relaxed text-slate-500">
              A secure sign-in window opens in the middle of your screen.
            </p>
          </div>

          <ul className="auth-rise auth-rise-4 mt-7 grid gap-2.5">
            {FEATURES.map(({ icon: Icon, title, body }) => (
              <li key={title} className="auth-feature">
                <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-xl bg-emerald-400/10 text-emerald-300">
                  <Icon className="size-4" aria-hidden />
                </span>
                <span className="min-w-0">
                  <span className="block text-[13px] font-semibold text-slate-100">{title}</span>
                  <span className="mt-0.5 block text-xs leading-relaxed text-slate-400">
                    {body}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
