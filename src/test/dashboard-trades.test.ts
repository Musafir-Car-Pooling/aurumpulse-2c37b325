import { beforeEach, describe, expect, it } from "vitest";
import type { Firestore } from "@/lib/firebase/firestore.server";
import { claimOrder, clearReadCaches, readPositions, requestClose, savePositions } from "@/lib/firebase/trading.server";
import { hashKey } from "@/lib/mt5";
import type { Link, Position } from "@/lib/firebase/models";

const key = `ap_${"b".repeat(48)}`;
function fakeDb(docs: Record<string, unknown>) {
  const count = { writes: 0 };
  const get = async (path: string) => docs[path] ?? null;
  const set = (path: string, value: unknown) => { count.writes++; docs[path] = value; };
  const t = { get, list: async () => [], set, delete: (path: string) => { delete docs[path]; } };
  return { count, db: { get, set: async (path: string, value: unknown) => set(path, value), list: async () => [], transaction: async <T,>(fn: (tx: typeof t) => Promise<T>) => fn(t) } as unknown as Firestore };
}
const trade = (ticket: string, profit: number): Position => ({ ticket, symbol: "XAUUSDm", direction: "BUY", lot: 0.01, open: 4000, current: 4000 + profit, profit, opened_at: "2026-12-20T10:00:00.000Z" });
async function setup() {
  const hash = await hashKey(key);
  const link: Link = { user_id: "u1", key_hash: hash, created_at: "2026-01-01T00:00:00.000Z", last_seen: new Date().toISOString(), auto_trade: true, auto_markets: ["XAUUSD"], pending: false };
  const docs: Record<string, unknown> = { [`mt5_keys/${hash}`]: { user_id: "u1" }, "mt5_links/u1": link };
  return { docs, ...fakeDb(docs) };
}

describe("MT5 trades on the dashboard", () => {
  beforeEach(() => clearReadCaches());
  it("shows the bot's open trades with their profit and loss", async () => {
    const { db } = await setup();
    expect(await readPositions(db, "u1")).toEqual({ linked: true, positions: [], updated_at: null });
    await savePositions(db, key, [trade("101", 0.45), trade("102", -1.2)]);
    const shown = await readPositions(db, "u1");
    expect(shown.positions.map(p => [p.ticket, p.profit])).toEqual([["101", 0.45], ["102", -1.2]]);
    expect(await readPositions(db, "nobody")).toMatchObject({ linked: false, positions: [] });
  });
  it("saves at once when the open trades change, otherwise at most every 20 seconds", async () => {
    const { db, count } = await setup(), at = Date.now();
    expect(await savePositions(db, key, [trade("101", 0.1)], at)).toBe(true);
    expect(await savePositions(db, key, [trade("101", 0.3)], at + 10000)).toBe(false);
    expect(await savePositions(db, key, [trade("101", 0.6)], at + 20000)).toBe(true);
    expect(await savePositions(db, key, [], at + 21000)).toBe(true);
    expect(count.writes).toBe(3);
    await expect(savePositions(db, `ap_${"c".repeat(48)}`, [])).rejects.toThrow("INVALID_KEY");
  });
  it("sends a dashboard close to the bot exactly once, and only for a trade the bot reported", async () => {
    const { db, docs } = await setup();
    await savePositions(db, key, [trade("101", -0.8)]);
    await expect(requestClose(db, "u1", "999")).rejects.toThrow("POSITION_NOT_FOUND");
    await expect(requestClose(db, "u2", "101")).rejects.toThrow("MT5_NOT_CONNECTED");
    await requestClose(db, "u1", "101");
    await requestClose(db, "u1", "101");
    // An older bot never receives close requests; the request waits for the updated bot.
    expect(await claimOrder(db, key)).toBeNull();
    clearReadCaches();
    expect(await claimOrder(db, key, true)).toEqual({ close: ["101"] });
    expect((docs["mt5_links/u1"] as Link).close).toEqual([]);
    expect(await claimOrder(db, key, true)).toBeNull();
  });
});
