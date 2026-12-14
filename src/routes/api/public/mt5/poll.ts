import { createFileRoute } from "@tanstack/react-router";
import { pollLine } from "@/lib/mt5";
export const Route = createFileRoute("/api/public/mt5/poll")({ server: { handlers: { GET: async ({ request }) => {
  const key = request.headers.get("x-ap-key") ?? "";
  if (!/^ap_[0-9a-f]{48}$/.test(key)) return new Response("Unauthorized", { status: 401 });
  try {
    const { Firestore } = await import("@/lib/firebase/firestore.server");
    const { claimOrder } = await import("@/lib/firebase/trading.server");
    const order = await claimOrder(Firestore.fromSecret(process.env['FIREBASE_SERVICE_ACCOUNT_JSON']), key);
    const version = new URL(request.url).searchParams.get("v");
    return new Response(order ? pollLine(order, version === "2", version === "3") : "NONE", { headers: { "Content-Type": "text/plain", "Cache-Control": "no-store" } });
  } catch (e) { return new Response(e instanceof Error && e.message === "INVALID_KEY" ? "Unauthorized" : "Unavailable", { status: e instanceof Error && e.message === "INVALID_KEY" ? 401 : 503 }); }
} } } });
