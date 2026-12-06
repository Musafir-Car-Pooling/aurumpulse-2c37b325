import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
const body = z.object({ id: z.string().uuid(), ok: z.boolean(), ticket: z.string().max(40).optional(), price: z.number().finite().positive().optional(), error: z.string().max(200).optional() });
export const Route = createFileRoute("/api/public/mt5/report")({ server: { handlers: { POST: async ({ request }) => {
  const key = request.headers.get("x-ap-key") ?? "";
  if (!/^ap_[0-9a-f]{48}$/.test(key)) return new Response("Unauthorized", { status: 401 });
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return new Response("Bad request", { status: 400 });
  try {
    const { Firestore } = await import("@/lib/firebase/firestore.server");
    const { reportOrder } = await import("@/lib/firebase/trading.server");
    // Omit absent optional fields (strict typing); keys are never placed in logs.
    const d = parsed.data;
    await reportOrder(Firestore.fromSecret(process.env['FIREBASE_SERVICE_ACCOUNT_JSON']), key, { id: d.id, ok: d.ok, ...(d.ticket !== undefined ? { ticket: d.ticket } : {}), ...(d.price !== undefined ? { price: d.price } : {}), ...(d.error !== undefined ? { error: d.error } : {}) });
    return new Response("OK", { headers: { "Cache-Control": "no-store" } });
  } catch (e) { const unauthorized = e instanceof Error && ["INVALID_KEY", "INVALID_ORDER"].includes(e.message); return new Response(unauthorized ? "Unauthorized" : "Unavailable", { status: unauthorized ? 401 : 503 }); }
} } } });
