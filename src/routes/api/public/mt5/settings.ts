import { createFileRoute } from "@tanstack/react-router";
import { marketIds } from "@/lib/markets";
export const Route = createFileRoute("/api/public/mt5/settings")({ server: { handlers: { GET: async ({ request }) => {
  const key = request.headers.get("x-ap-key") ?? "";
  if (!/^ap_[0-9a-f]{48}$/.test(key)) return new Response("Unauthorized", { status: 401 });
  try {
    const { Firestore } = await import("@/lib/firebase/firestore.server");
    const { linkForKey } = await import("@/lib/firebase/trading.server");
    const link = await linkForKey(Firestore.fromSecret(process.env['FIREBASE_SERVICE_ACCOUNT_JSON']), key);
    if (!link) return new Response("Unauthorized", { status: 401 });
    return new Response(`${link.auto_trade ? 1 : 0}|${link.auto_markets.filter(m => marketIds.includes(m)).join(",")}`, { headers: { "Content-Type": "text/plain", "Cache-Control": "no-store" } });
  } catch { return new Response("Unavailable", { status: 503 }); }
} } } });
