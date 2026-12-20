import { createFileRoute } from "@tanstack/react-router";
import { pollLine } from "@/lib/mt5";
export const Route = createFileRoute("/api/public/mt5/poll")({ server: { handlers: { GET: async ({ request }) => {
  const key = request.headers.get("x-ap-key") ?? "";
  if (!/^ap_[0-9a-f]{48}$/.test(key)) return new Response("Unauthorized", { status: 401 });
  try {
    const { Firestore } = await import("@/lib/firebase/firestore.server");
    const { claimOrder } = await import("@/lib/firebase/trading.server");
    const version = new URL(request.url).searchParams.get("v");
    // v5 (Bridge v25): the v3 order line, or `CLOSE|ticket,ticket` when the owner closed trades in the dashboard.
    const order = await claimOrder(Firestore.fromSecret(process.env['FIREBASE_SERVICE_ACCOUNT_JSON']), key, version === "5");
    return new Response(!order ? "NONE" : "close" in order ? `CLOSE|${order.close.join(",")}` : pollLine(order, version === "2", version === "3" || version === "5"), { headers: { "Content-Type": "text/plain", "Cache-Control": "no-store" } });
  } catch (e) { return new Response(e instanceof Error && e.message === "INVALID_KEY" ? "Unauthorized" : "Unavailable", { status: e instanceof Error && e.message === "INVALID_KEY" ? 401 : 503 }); }
} } } });
