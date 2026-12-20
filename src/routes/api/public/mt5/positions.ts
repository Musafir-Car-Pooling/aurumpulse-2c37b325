import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
// Bridge v25: the bot's own open trades, for the owner's dashboard. Short keys keep the EA's request small.
const num = z.number().finite();
const body = z.object({ p: z.array(z.object({
  t: z.string().regex(/^\d{1,20}$/), s: z.string().regex(/^[\w.#+-]{1,32}$/), d: z.enum(["BUY", "SELL"]),
  l: num.positive().max(100), o: num.positive(), c: num.positive(), n: num.min(-1e7).max(1e7), at: z.number().int().positive(),
})).max(30) });
export const Route = createFileRoute("/api/public/mt5/positions")({ server: { handlers: { POST: async ({ request }) => {
  const key = request.headers.get("x-ap-key") ?? "";
  if (!/^ap_[0-9a-f]{48}$/.test(key)) return new Response("Unauthorized", { status: 401 });
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return new Response("Bad request", { status: 400 });
  try {
    const { Firestore } = await import("@/lib/firebase/firestore.server");
    const { savePositions } = await import("@/lib/firebase/trading.server");
    await savePositions(Firestore.fromSecret(process.env['FIREBASE_SERVICE_ACCOUNT_JSON']), key,
      parsed.data.p.map(p => ({ ticket: p.t, symbol: p.s, direction: p.d, lot: p.l, open: p.o, current: p.c, profit: p.n, opened_at: new Date(p.at * 1000).toISOString() })));
    return new Response("OK", { headers: { "Cache-Control": "no-store" } });
  } catch (e) { const bad = e instanceof Error && e.message === "INVALID_KEY"; return new Response(bad ? "Unauthorized" : "Unavailable", { status: bad ? 401 : 503 }); }
} } } });
