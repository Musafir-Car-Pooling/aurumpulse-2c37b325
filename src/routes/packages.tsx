import { createFileRoute, redirect } from "@tanstack/react-router";
export const Route = createFileRoute("/packages")({
  head: () => ({ meta: [
    { title: "Free signal access — AurumPulse" }, { name: "description", content: "AurumPulse signals are free. Open gold, forex and Bitcoin analysis." },
    { property: "og:title", content: "Free signal access — AurumPulse" }, { property: "og:description", content: "Live gold, forex and Bitcoin analysis with MT5 auto trading." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }), beforeLoad: () => { throw redirect({ to: "/" }); },
});
