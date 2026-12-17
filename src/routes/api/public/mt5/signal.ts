import { createFileRoute } from "@tanstack/react-router";
import { scalpLine, signalLine } from "@/lib/mt5";
import { marketIds, type Market } from "@/lib/markets";
import type { SavedScan } from "@/lib/firebase/models";
export const Route = createFileRoute("/api/public/mt5/signal")({ server: { handlers: { GET: async ({ request }) => {
  const key = request.headers.get("x-ap-key") ?? "";
  if (!/^ap_[0-9a-f]{48}$/.test(key)) return new Response("Unauthorized", { status: 401 });
  const url = new URL(request.url), market = url.searchParams.get("market") ?? "";
  if (!(marketIds as string[]).includes(market)) return new Response("Bad market", { status: 400 });
  try {
    const { Firestore } = await import("@/lib/firebase/firestore.server");
    const { linkForKey, freshScan } = await import("@/lib/firebase/trading.server");
    const db = Firestore.fromSecret(process.env['FIREBASE_SERVICE_ACCOUNT_JSON']);
    const link = await linkForKey(db, key);
    if (!link) return new Response("Unauthorized", { status: 401 });
    const version = url.searchParams.get("v");
    const text = (body: string) => new Response(body, { headers: { "Content-Type": "text/plain", "Cache-Control": "no-store" } });
    if (version === "4") {
      // Bridge v24 scalper. The connected bot also keeps this market scanned (and its alerts and
      // notification orders flowing), so trading does not depend on a separate scheduled job.
      if (!link.auto_trade || !link.auto_markets.includes(market as Market)) return text("OFF");
      const { liveScan } = await import("@/lib/firebase/trading.server");
      const live = await liveScan(db, market as Market);
      return text(live && freshScan(live) ? scalpLine(live.result) : "WAIT|0|0");
    }
    const scan = await db.get<SavedScan>(`market_scans/${market}`);
    return new Response(scan && freshScan(scan) ? signalLine(scan.result, Date.now(), version === "3" ? 3 : version === "2") : "NONE", { headers: { "Content-Type": "text/plain", "Cache-Control": "no-store" } });
  } catch { return new Response("Unavailable", { status: 503 }); }
} } } });
