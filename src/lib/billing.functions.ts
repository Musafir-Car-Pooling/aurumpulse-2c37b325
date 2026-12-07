import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireFirebaseAuth } from "./firebase/middleware";
import type { Profile } from "./firebase/models";
import { accessState, planIds, type PlanId } from "./plans";
// Legacy payment screens remain redirect-only; no paid access or payment writes.
type Payment = { id: string; user_id: string; email: string | null; plan: string; amount_usd: number; method: string; manual_channel: string | null; reference: string | null; status: string; created_at: string; proof_url: string | null };
type Method = { id: string; label: string; details: string; active: boolean; sort: number };
type Access = ReturnType<typeof accessState>;
const planSchema = z.enum(planIds as [PlanId, ...PlanId[]]);
const disabled = () => { throw new Error("Premium packages and payments are disabled"); };
export const getMyAccess = createServerFn({ method: "GET" }).middleware([requireFirebaseAuth]).handler(async ({ context }) => {
  const { ensureProfile } = await import("./firebase/trading.server");
  await ensureProfile(context.db, context.userId, context.email);
  return { state: { kind: "premium", until: "2099-01-01T00:00:00.000Z", plan: null } as Access, isAdmin: context.isAdmin, payments: [] as Payment[] };
});
export const submitManualPayment = createServerFn({ method: "POST" }).middleware([requireFirebaseAuth]).inputValidator((i: unknown) => z.object({ plan: planSchema, channel: z.string(), reference: z.string(), proofPath: z.string() }).parse(i)).handler(async () => { disabled(); return { ok: false }; });
export const createCryptoInvoice = createServerFn({ method: "POST" }).middleware([requireFirebaseAuth]).inputValidator((i: unknown) => z.object({ plan: planSchema }).parse(i)).handler(async () => { disabled(); return { url: "" }; });
export const adminListPayments = createServerFn({ method: "GET" }).middleware([requireFirebaseAuth]).handler(async ({ context }) => { if (!context.isAdmin) throw new Error("Not allowed"); return [] as Payment[]; });
export const adminDecidePayment = createServerFn({ method: "POST" }).middleware([requireFirebaseAuth]).inputValidator((i: unknown) => z.object({ id: z.string(), approve: z.boolean() }).parse(i)).handler(async () => { disabled(); return { ok: false }; });
export const listPaymentMethods = createServerFn({ method: "GET" }).middleware([requireFirebaseAuth]).handler(async () => [] as Method[]);
export const adminSaveMethod = createServerFn({ method: "POST" }).middleware([requireFirebaseAuth]).inputValidator((i: unknown) => z.object({ id: z.string().optional(), label: z.string(), details: z.string(), active: z.boolean() }).parse(i)).handler(async () => { disabled(); return { ok: false }; });
export const adminDeleteMethod = createServerFn({ method: "POST" }).middleware([requireFirebaseAuth]).inputValidator((i: unknown) => z.object({ id: z.string() }).parse(i)).handler(async () => { disabled(); return { ok: false }; });
export const adminListUsers = createServerFn({ method: "GET" }).middleware([requireFirebaseAuth]).handler(async ({ context }) => {
  if (!context.isAdmin) throw new Error("Not allowed");
  const rows = await context.db.list<Profile>("profiles", { order: "created_at", descending: true, limit: 100 });
  return rows.map(r => ({ ...r, trial_ends_at: null as string | null, premium_until: null as string | null, plan: null as string | null, is_admin: r.user_id === context.userId }));
});
