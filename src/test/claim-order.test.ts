import { beforeEach, describe, expect, it } from "vitest";
import type { Firestore } from "@/lib/firebase/firestore.server";
import { claimOrder, clearReadCaches } from "@/lib/firebase/trading.server";
import { hashKey } from "@/lib/mt5";
import type { Link, Order } from "@/lib/firebase/models";

const key = `ap_${"a".repeat(48)}`;
function fakeDb(docs: Record<string, unknown>) {
  const count = { reads: 0, searches: 0, writes: 0 };
  const get = async (path: string) => { count.reads++; return docs[path] ?? null; };
  const list = async () => { count.searches++; return Object.entries(docs).filter(([k]) => k.includes("/trade_orders/")).map(([, v]) => v as Order).filter(o => o.status === "pending"); };
  const t = { get, list, set: (path: string, value: unknown) => { count.writes++; docs[path] = value; }, delete: (path: string) => { delete docs[path]; } };
  return { count, db: { get, list, transaction: async <T,>(fn: (tx: typeof t) => Promise<T>) => fn(t) } as unknown as Firestore };
}
async function setup(pending?: boolean) {
  const hash = await hashKey(key), now = new Date().toISOString();
  const link: Link = { user_id: "u1", key_hash: hash, created_at: "2026-01-01T00:00:00.000Z", last_seen: now, auto_trade: true, auto_markets: ["XAUUSD"], ...(pending === undefined ? {} : { pending }) };
  const order: Order = { id: "o1", user_id: "u1", market: "XAUUSD", direction: "BUY", lot: 0.01, signal: { validUntil: new Date(Date.now() + 3600000).toISOString() }, source: "auto", status: "pending", ticket: null, price: null, error: null, created_at: now, done_at: null };
  return { hash, link, order };
}

describe("bot check-in stays inside the storage allowance", () => {
  beforeEach(() => clearReadCaches());
  it("an idle bot costs one read, no order search and no write, then nothing while remembered", async () => {
    const { hash, link } = await setup(false);
    const { db, count } = fakeDb({ [`mt5_keys/${hash}`]: { user_id: "u1" }, "mt5_links/u1": link });
    expect(await claimOrder(db, key)).toBeNull();
    expect(count).toEqual({ reads: 2, searches: 0, writes: 0 });
    for (let i = 0; i < 5; i++) expect(await claimOrder(db, key)).toBeNull();
    expect(count).toEqual({ reads: 2, searches: 0, writes: 0 });
  });
  it("still hands over a waiting order once and then marks the link idle", async () => {
    const { hash, link, order } = await setup(true);
    const docs: Record<string, unknown> = { [`mt5_keys/${hash}`]: { user_id: "u1" }, "mt5_links/u1": link, "mt5_links/u1/trade_orders/o1": order };
    const { db } = fakeDb(docs);
    expect(await claimOrder(db, key)).toMatchObject({ id: "o1", status: "sent" });
    expect((docs["mt5_links/u1"] as Link).pending).toBe(false);
    expect(await claimOrder(db, key)).toBeNull();
  });
  it("rejects an unknown or replaced key", async () => {
    const { hash, link } = await setup(false);
    await expect(claimOrder(fakeDb({}).db, key)).rejects.toThrow("INVALID_KEY");
    await expect(claimOrder(fakeDb({ [`mt5_keys/${hash}`]: { user_id: "u1" }, "mt5_links/u1": { ...link, key_hash: "other" } }).db, key)).rejects.toThrow("INVALID_KEY");
  });
});
