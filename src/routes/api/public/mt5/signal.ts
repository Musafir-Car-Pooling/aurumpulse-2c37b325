import { createFileRoute } from "@tanstack/react-router";
import { signalLine } from "@/lib/mt5";
import { marketIds } from "@/lib/markets";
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
    if (!await linkForKey(db, key)) return new Response("Unauthorized", { status: 401 });
    const scan = await db.get<SavedScan>(`market_scans/${market}`);
    const version = url.searchParams.get("v");
    return new Response(scan && freshScan(scan) ? signalLine(scan.result, Date.now(), version === "3" ? 3 : version === "2") : "NONE", { headers: { "Content-Type": "text/plain", "Cache-Control": "no-store" } });
  } catch { return new Response("Unavailable", { status: 503 }); }
} } } });
