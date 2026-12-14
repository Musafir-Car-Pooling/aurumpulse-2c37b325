import { describe, expect, it } from "vitest";
import type { Firestore } from "@/lib/firebase/firestore.server";
import { queueScan, recordScan } from "@/lib/firebase/trading.server";
import type { Order } from "@/lib/firebase/models";
import type { Scan } from "@/lib/market-data";

function fakeDb(docs: Record<string, unknown>) {
  const get = async (path: string) => docs[path] ?? null;
  const t = { get, set: (path: string, value: unknown) => { docs[path] = value; }, delete: (path: string) => { delete docs[path]; } };
  return {
    get,
    list: async (collection: string) => Object.entries(docs).filter(([k]) => k.startsWith(`${collection}/`) && k.split("/").length === 2).map(([, v]) => v).filter(v => (v as { auto_trade?: boolean }).auto_trade),
    transaction: async <T,>(fn: (tx: typeof t) => Promise<T>) => fn(t),
  } as unknown as Firestore;
}
function scan(direction: "BUY" | "SELL" | "WAIT"): Scan {
  const at = new Date().toISOString(), until = new Date(Date.now() + 3600000).toISOString();
  return { market: "XAUUSD", status: "ready", scanned_at: at, error: null, result: { market: "XAUUSD", direction, spot: 4000, entry: 4000, stopLoss: 3990, tp1: 4010, tp2: 4020, support: 3980, resistance: 4030, confidence: 80, summary: "", time: at, validUntil: until, dataTime: at, indicators: [] } } as Scan;
}
const link = (auto_trade: boolean, auto_markets = ["XAUUSD"]) => ({ user_id: "u1", key_hash: "h", created_at: "2026-01-01T00:00:00.000Z", last_seen: null, auto_trade, auto_markets });
const orders = (docs: Record<string, unknown>) => Object.entries(docs).filter(([k]) => k.includes("/trade_orders/")).map(([, v]) => v as Order);

describe("Auto Trade follows notifications", () => {
  it("queues one 0.01 order in the notified direction, once per notification", async () => {
    const docs: Record<string, unknown> = { "mt5_links/u1": link(true) };
    const db = fakeDb(docs), s = scan("SELL");
    await recordScan(db, s);
    expect(Object.keys(docs).filter(k => k.startsWith("signal_alerts/"))).toHaveLength(1);
    expect(await queueScan(db, s)).toBe(1);
    expect(orders(docs)).toMatchObject([{ market: "XAUUSD", direction: "SELL", lot: 0.01, source: "auto", status: "pending", signal: { entry: 4000, validUntil: s.result?.validUntil } }]);
    // The same signal scanned again sends no new notification, so no second trade.
    const again = scan("SELL");
    await recordScan(db, again);
    expect(await queueScan(db, again)).toBe(0);
    expect(orders(docs)).toHaveLength(1);
  });
  it("queues nothing for WAIT, for Auto Trade off or for an unselected pair", async () => {
    const wait: Record<string, unknown> = { "mt5_links/u1": link(true) };
    await recordScan(fakeDb(wait), scan("WAIT"));
    expect(await queueScan(fakeDb(wait), scan("WAIT"))).toBe(0);
    for (const l of [link(false), link(true, ["EURUSD"])]) {
      const docs: Record<string, unknown> = { "mt5_links/u1": l };
      const db = fakeDb(docs), s = scan("BUY");
      await recordScan(db, s);
      expect(await queueScan(db, s, "u1")).toBe(0);
      expect(orders(docs)).toHaveLength(0);
    }
  });
});
