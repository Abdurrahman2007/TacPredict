import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { useEffect, useState, type ComponentType } from "react";
import { useWeb3Ready } from "@/components/providers/web3-ready";
import { safeAuthNext, type AuthNext } from "@/lib/auth-config";

/** Browser-only: undefined on the server so the wallet SDK stays out of the Worker bundle. */
const loadAuthPanel = import.meta.env.SSR ? undefined : () => import("@/components/auth-panel");

export const Route = createFileRoute("/auth")({
  validateSearch: (search: Record<string, unknown>) => ({ next: safeAuthNext(search["next"]) }),
  head: () => ({
    meta: [
      { title: "Sign in — TacPredict" },
      {
        name: "description",
        content: "Sign in with Dynamic — email, Google, Farcaster, or wallet.",
      },
    ],
  }),
  component: AuthPage,
});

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
    <section className="mx-auto max-w-[420px] py-4 sm:py-8">
      <Link to="/" className="mb-5 inline-flex items-center gap-2 text-sm text-muted-foreground">
        <ArrowLeft className="size-4" />
        Back home
      </Link>
      <div className="overflow-hidden rounded-[32px] border border-white/10 bg-[#0b0f14]/80 p-2 shadow-2xl">
        {web3Ready && Panel ? (
          <Panel next={next} />
        ) : (
          <div className="px-6 py-12 text-center text-sm text-slate-400">Loading Dynamic…</div>
        )}
      </div>
    </section>
  );
}
