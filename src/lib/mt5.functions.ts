import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireFirebaseAuth } from "./firebase/middleware";
import type { Link, Order, SavedScan } from "./firebase/models";
const marketEnum = z.enum(["XAUUSD", "EURUSD", "GBPUSD", "USDJPY", "USDCHF", "BTCUSD"]);
export const getMt5Link = createServerFn({ method: "GET" }).middleware([requireFirebaseAuth]).handler(async ({ context }) => {
  const link = await context.db.get<Link>(`mt5_links/${context.userId}`);
  return link ? { created_at: link.created_at, last_seen: link.last_seen, auto_trade: link.auto_trade, auto_markets: link.auto_markets } : null;
});
export const createMt5Key = createServerFn({ method: "POST" }).middleware([requireFirebaseAuth]).handler(async ({ context }) => {
  const { createKey } = await import("./firebase/trading.server");
  return createKey(context.db, context.userId);
});
export const revokeMt5Key = createServerFn({ method: "POST" }).middleware([requireFirebaseAuth]).handler(async ({ context }) => {
  const { revokeKey } = await import("./firebase/trading.server");
  await revokeKey(context.db, context.userId); return { ok: true };
});
export const setAutoTrade = createServerFn({ method: "POST" }).middleware([requireFirebaseAuth])
  .inputValidator((i: unknown) => z.object({ on: z.boolean(), markets: z.array(marketEnum).max(6).optional() }).parse(i)).handler(async ({ data, context }) => {
    const { saveSettings } = await import("./firebase/trading.server");
    return saveSettings(context.db, context.userId, data.on, data.markets);
  });
export const placeMt5Order = createServerFn({ method: "POST" }).middleware([requireFirebaseAuth])
  .inputValidator((i: unknown) => z.object({ market: marketEnum }).parse(i)).handler(async ({ data, context }) => {
    const { manualOrder } = await import("./firebase/trading.server");
    return manualOrder(context.db, context.userId, data.market);
  });
export const listMt5Orders = createServerFn({ method: "GET" }).middleware([requireFirebaseAuth]).handler(async ({ context }) => {
  const rows = await context.db.list<Order>("trade_orders", { parent: `mt5_links/${context.userId}`, order: "created_at", descending: true, limit: 10 });
  return rows.map(({ id, market, direction, lot, source, status, ticket, price, error, created_at }) => ({ id, market, direction, lot, source, status, ticket, price, error, created_at }));
});
export const refreshAutoTrade = createServerFn({ method: "POST" }).middleware([requireFirebaseAuth]).handler(async ({ context }) => {
  const { saveSettings, scanAndSave } = await import("./firebase/trading.server");
  const link = await context.db.get<Link>(`mt5_links/${context.userId}`);
  if (!link) throw new Error("MT5_NOT_CONNECTED");
  await saveSettings(context.db, context.userId, true, link.auto_markets);
  let queued = 0; const results: string[] = [];
  for (const market of link.auto_markets) {
    const r = await scanAndSave(context.db, market, context.userId); queued += r.queued;
    results.push(`${market}: ${r.scan.result?.direction ?? r.scan.status}`);
  }
  return { queued, online: !!link.last_seen && Date.now() - Date.parse(link.last_seen) < 60000, summary: `${results.join(" · ")}. ${queued} new entries queued.` };
});
export const getBotStatus = createServerFn({ method: "GET" }).middleware([requireFirebaseAuth]).handler(async ({ context }) => {
  const link = await context.db.get<Link>(`mt5_links/${context.userId}`);
  const market = link?.auto_markets[0] ?? "XAUUSD";
  const scan = await context.db.get<SavedScan>(`market_scans/${market}`);
  const r = scan?.result;
  return { market, status: scan?.status ?? "unavailable", scannedAt: scan?.scanned_at ?? null, trend: r?.direction ?? "WAIT", trendConf: r?.confidence ?? 0,
    scalp: r?.scalp?.direction ?? "WAIT", scalpConf: r?.scalp?.confidence ?? 0, retracement: !!r?.scalp?.retracement, reasons: r?.scalp?.reasons ?? [], session: r?.scalp?.session ?? "", setup: r?.scalp?.kind ?? "" };
});
export const getMt5Positions = createServerFn({ method: "GET" }).middleware([requireFirebaseAuth]).handler(async ({ context }) => {
  const { readPositions } = await import("./firebase/trading.server");
  return readPositions(context.db, context.userId);
});
export const closeMt5Position = createServerFn({ method: "POST" }).middleware([requireFirebaseAuth])
  .inputValidator((i: unknown) => z.object({ ticket: z.string().regex(/^\d{1,20}$/) }).parse(i)).handler(async ({ data, context }) => {
    const { requestClose } = await import("./firebase/trading.server");
    return requestClose(context.db, context.userId, data.ticket);
  });
