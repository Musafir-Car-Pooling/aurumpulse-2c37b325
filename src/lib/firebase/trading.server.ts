import { Firestore, type Transaction } from "./firestore.server";
import type { Alert, Link, Order, Profile, SavedScan } from "./models";
import { marketIds, type Market } from "../markets";
import { scanMarket, type Scan } from "../market-data";
import { autoEntries, canTrade, hashKey, isStale, lotForConfidence, newKey } from "../mt5";

export async function ensureProfile(db: Firestore, userId: string, email: string) {
  await db.transaction(async t => {
    const old = await t.get<Profile>(`profiles/${userId}`);
    if (!old) t.set(`profiles/${userId}`, { user_id: userId, email, created_at: new Date().toISOString() });
  });
}
export async function createKey(db: Firestore, userId: string) {
  const key = newKey(), hash = await hashKey(key);
  await db.transaction(async t => {
    const previous = await t.get<Link>(`mt5_links/${userId}`);
    if (previous) t.delete(`mt5_keys/${previous.key_hash}`);
    t.set(`mt5_keys/${hash}`, { user_id: userId });
    t.set(`mt5_links/${userId}`, { user_id: userId, key_hash: hash, created_at: new Date().toISOString(), last_seen: null, auto_trade: previous?.auto_trade ?? false, auto_markets: previous?.auto_markets ?? ["XAUUSD"] });
  });
  return { key };
}
export async function revokeKey(db: Firestore, userId: string) {
  await db.transaction(async t => {
    const link = await t.get<Link>(`mt5_links/${userId}`);
    if (link) t.delete(`mt5_keys/${link.key_hash}`);
    t.delete(`mt5_links/${userId}`);
  });
}
export async function linkForKey(db: Firestore, key: string) {
  const hash = await hashKey(key);
  const entry = await db.get<{ user_id: string }>(`mt5_keys/${hash}`);
  if (!entry) return null;
  const link = await db.get<Link>(`mt5_links/${entry.user_id}`);
  return link?.key_hash === hash ? link : null;
}
export async function saveSettings(db: Firestore, userId: string, on: boolean, markets?: Market[]) {
  return db.transaction(async t => {
    const link = await t.get<Link>(`mt5_links/${userId}`);
    if (!link) throw new Error("MT5_NOT_CONNECTED");
    const selected = [...new Set(markets ?? link.auto_markets)];
    if (selected.some(m => !marketIds.includes(m))) throw new Error("INVALID_MARKETS");
    if (on && !selected.length) throw new Error("SELECT_MARKET");
    // Queueing and claiming read this same document in their transaction.
    // Changing it conflicts with concurrent claims, so disabled pairs cannot slip through.
    t.set(`mt5_links/${userId}`, { ...link, auto_trade: on, auto_markets: selected });
    return { on, markets: selected };
  });
}
export function freshScan(scan: Scan, now = Date.now()) {
  const age = now - Date.parse(scan.scanned_at);
  return scan.status === "ready" && age >= -60000 && age < 120000 && !!scan.result && Date.parse(scan.result.validUntil) > now;
}
export async function recordScan(db: Firestore, scan: Scan) {
  await db.transaction(async t => {
    const previous = await t.get<SavedScan>(`market_scans/${scan.market}`);
    if (previous && previous.scanned_at > scan.scanned_at) return;
    const r = scan.result;
    const alert = freshScan(scan) && canTrade(r) && r && (previous?.alert_direction !== r.direction || !previous.alert_until || Date.parse(previous.alert_until) <= Date.now());
    t.set(`market_scans/${scan.market}`, { ...scan, alert_direction: alert ? r.direction : previous?.alert_direction ?? "WAIT", alert_until: alert ? r.validUntil : previous?.alert_until ?? "" });
    if (alert) {
      const id = crypto.randomUUID();
      t.set(`signal_alerts/${id}`, { id, market: scan.market, direction: r.direction, result: r, created_at: scan.scanned_at, valid_until: r.validUntil });
    }
  });
}
function newOrder(userId: string, market: Market, direction: "BUY" | "SELL", signal: Record<string, unknown>, source: "auto" | "manual"): Order {
  return { id: crypto.randomUUID(), user_id: userId, market, direction, lot: source === "manual" ? 0.01 : lotForConfidence(Number(signal['confidence'] ?? 0)), signal, source, status: "pending", ticket: null, price: null, error: null, created_at: new Date().toISOString(), done_at: null };
}
function slotPath(userId: string, market: Market, side: string) { return `auto_slots/${userId}_${market}_${side}`; }
export function orderPath(userId: string, orderId: string) { return `mt5_links/${userId}/trade_orders/${orderId}`; }
export async function queueScan(db: Firestore, scan: Scan, userId?: string) {
  if (!freshScan(scan) || !scan.result) return 0;
  const s = scan.result, entries = autoEntries(s);
  if (!entries.length) return 0;
  const links = userId ? [await db.get<Link>(`mt5_links/${userId}`)].filter((x): x is Link => !!x) : await db.list<Link>("mt5_links", { field: "auto_trade", value: true });
  let count = 0;
  for (const candidate of links) {
    count += await db.transaction(async t => {
      const link = await t.get<Link>(`mt5_links/${candidate.user_id}`);
      if (!link?.auto_trade || !link.auto_markets.includes(scan.market) || !freshScan(scan)) return 0;
      const existing = await Promise.all(entries.map(async e => {
        const slot = await t.get<{ id: string }>(slotPath(link.user_id, scan.market, e.direction));
        return slot ? t.get<Order>(orderPath(link.user_id, slot.id)) : null;
      }));
      let queued = 0;
      entries.forEach((e, i) => {
        const old = existing[i];
        if (old && ["pending", "sent"].includes(old.status) && !isStale(old.created_at) && old.created_at >= link.created_at) return;
        if (old && ["pending", "sent"].includes(old.status)) t.set(orderPath(link.user_id, old.id), { ...old, status: "expired", done_at: new Date().toISOString(), error: "Order expired or connection replaced" });
        const order = newOrder(link.user_id, scan.market, e.direction, { kind: e.kind, setup: e.setup ?? null, confidence: e.confidence, entry: s.entry, time: s.time, validUntil: s.validUntil }, "auto");
        t.set(orderPath(link.user_id, order.id), order);
        t.set(slotPath(link.user_id, scan.market, e.direction), { id: order.id });
        queued++;
      });
      // Write the link even if settings do not change: serialize claims/queue/settings.
      if (queued) t.set(`mt5_links/${link.user_id}`, link);
      return queued;
    });
  }
  return count;
}
export async function manualOrder(db: Firestore, userId: string, market: Market) {
  const scan = await scanMarket(market);
  if (!freshScan(scan) || !canTrade(scan.result) || !scan.result) throw new Error("NO_LIVE_SIGNAL");
  const s = scan.result;
  const order = newOrder(userId, market, s.direction as "BUY" | "SELL", { entry: s.entry, stopLoss: s.stopLoss, tp1: s.tp1, tp2: s.tp2, time: s.time, validUntil: s.validUntil }, "manual");
  await db.transaction(async t => {
    const link = await t.get<Link>(`mt5_links/${userId}`);
    if (!link) throw new Error("MT5_NOT_CONNECTED");
    t.set(orderPath(userId, order.id), order);
    t.set(`mt5_links/${userId}`, link);
  });
  return { id: order.id, direction: order.direction };
}
async function transactionLink(t: Transaction, hash: string) {
  const entry = await t.get<{ user_id: string }>(`mt5_keys/${hash}`);
  if (!entry) throw new Error("INVALID_KEY");
  const link = await t.get<Link>(`mt5_links/${entry.user_id}`);
  if (!link || link.key_hash !== hash) throw new Error("INVALID_KEY");
  return link;
}
export async function claimOrder(db: Firestore, key: string): Promise<Order | null> {
  const hash = await hashKey(key);
  return db.transaction(async t => {
    const link = await transactionLink(t, hash);
    const pending = await t.list<Order>("trade_orders", { parent: `mt5_links/${link.user_id}`, order: "created_at", descending: true, limit: 200 });
    const now = new Date().toISOString();
    const rows = pending.filter(o => o.status === "pending").sort((a, b) => a.created_at.localeCompare(b.created_at));
    let chosen: Order | null = null;
    for (const o of rows) {
      if (isStale(o.created_at) || o.created_at < link.created_at || !marketIds.includes(o.market) || !canTrade({ direction: o.direction, validUntil: String(o.signal['validUntil'] ?? "") }) || (o.source === "auto" && (!link.auto_trade || !link.auto_markets.includes(o.market)))) {
        t.set(orderPath(link.user_id, o.id), { ...o, status: "expired", done_at: now, error: "Expired signal, disabled pair or replaced connection" });
      } else if (!chosen) {
        chosen = { ...o, status: "sent" };
        t.set(orderPath(link.user_id, o.id), chosen);
      }
    }
    t.set(`mt5_links/${link.user_id}`, { ...link, last_seen: now });
    return chosen;
  });
}
export async function reportOrder(db: Firestore, key: string, data: { id: string; ok: boolean; ticket?: string; price?: number; error?: string }) {
  const hash = await hashKey(key);
  await db.transaction(async t => {
    const link = await transactionLink(t, hash);
    const order = await t.get<Order>(orderPath(link.user_id, data.id));
    if (!order || order.user_id !== link.user_id || order.created_at < link.created_at) throw new Error("INVALID_ORDER");
    if (order.status !== "sent") return;
    t.set(orderPath(link.user_id, order.id), { ...order, status: data.ok ? "executed" : "failed", ticket: data.ticket ?? null, price: data.price ?? null, error: data.error ?? null, done_at: new Date().toISOString() });
  });
}
export async function board(db: Firestore) {
  const [scans, alerts] = await Promise.all([db.list<SavedScan>("market_scans"), db.list<Alert>("signal_alerts", { order: "created_at", descending: true, limit: 30 })]);
  // Only public market data leaves this function; never keys, owners or recipients.
  return { scans: scans.filter(s => marketIds.includes(s.market)).map(({ market, result, status, scanned_at, error }) => ({ market, result, status, scanned_at, error })), alerts: alerts.filter(a => marketIds.includes(a.market)) };
}
export async function scanAndSave(db: Firestore, market: Market, userId?: string) {
  const scan = await scanMarket(market);
  await recordScan(db, scan);
  const queued = await queueScan(db, scan, userId);
  return { scan, queued };
}
export async function scanAll(db: Firestore) {
  const lease = crypto.randomUUID();
  const acquired = await db.transaction(async t => {
    const current = await t.get<{ until: number }>("jobs/market-scan");
    if (current && current.until > Date.now()) return false;
    t.set("jobs/market-scan", { id: lease, until: Date.now() + 120000 });
    return true;
  });
  if (!acquired) return { ok: true, skipped: true };
  try {
    for (let i = 0; i < marketIds.length; i += 3) await Promise.all(marketIds.slice(i, i + 3).map(m => scanAndSave(db, m)));
    return { ok: true, skipped: false };
  } finally {
    await db.transaction(async t => {
      const current = await t.get<{ id: string }>("jobs/market-scan");
      if (current?.id === lease) t.delete("jobs/market-scan");
    });
  }
}
