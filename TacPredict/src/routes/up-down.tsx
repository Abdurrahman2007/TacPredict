import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { parseDuration } from "@/lib/updown/window.mjs";
import updownCss from "@/styles/updown.css?url";

export const Route = createFileRoute("/up-down")({
  validateSearch: (search: Record<string, unknown>): { d?: number } =>
    search["d"] === undefined ? {} : { d: parseDuration(search["d"]) },
  head: () => ({
    links: [{ rel: "stylesheet", href: updownCss }],
    meta: [{ title: "Up/Down — TacPredict" }],
  }),
  component: UpDownPage,
});

function UpDownPage() {
  const navigate = useNavigate();
  useEffect(() => {
    void navigate({ to: "/", replace: true });
  }, [navigate]);
  return null;
}
