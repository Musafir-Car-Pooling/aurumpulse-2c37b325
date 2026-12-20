import { Firestore, type Transaction } from "./firestore.server";
import type { Alert, Link, Order, Position, PositionsDoc, Profile, SavedScan } from "./models";
import { marketIds, type Market } from "../markets";
import { scanMarket, type Scan } from "../market-data";
import { alertEntry, canTrade, hashKey, isStale, newKey } from "../mt5";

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
    t.delete(positionsPath(userId)); // trades reported by the previous connection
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
    t.delete(positionsPath(userId));
  });
}
// The storage plan has a daily read/write allowance and the bot asks every few seconds,
// so answers that cannot have changed are remembered briefly instead of being read again.
const IDLE_MS = 8000, LINK_MS = 10000, SEEN_MS = 20000, BOARD_MS = 20000, POSITIONS_MS = 20000;
const keyOwners = new Map<string, string>(), idleUntil = new Map<string, number>(), linkCache = new Map<string, { link: Link; until: number }>();
let boardCache: { value: Awaited<ReturnType<typeof readBoard>>; until: number } | undefined;
const positionsSaved = new Map<string, { tickets: string; at: number }>();
export function clearReadCaches() { keyOwners.clear(); idleUntil.clear(); linkCache.clear(); positionsSaved.clear(); boardCache = undefined; }
async function ownerOf(db: Firestore, hash: string) {
  const known = keyOwners.get(hash);
  if (known) return known;
  const entry = await db.get<{ user_id: string }>(`mt5_keys/${hash}`);
  if (entry) keyOwners.set(hash, entry.user_id);
  return entry?.user_id ?? null;
}
export async function linkForKey(db: Firestore, key: string) {
  const hash = await hashKey(key), cached = linkCache.get(hash);
  if (cached && cached.until > Date.now()) return cached.link;
  const userId = await ownerOf(db, hash);
  if (!userId) return null;
  const link = await db.get<Link>(`mt5_links/${userId}`);
  if (link?.key_hash !== hash) { keyOwners.delete(hash); linkCache.delete(hash); return null; }
  linkCache.set(hash, { link, until: Date.now() + LINK_MS });
  return link;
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
    linkCache.delete(link.key_hash);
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
    const id = crypto.randomUUID();
    const alert = freshScan(scan) && canTrade(r) && r && (previous?.alert_direction !== r.direction || !previous.alert_until || Date.parse(previous.alert_until) <= Date.now());
    t.set(`market_scans/${scan.market}`, { ...scan, alert_direction: alert ? r.direction : previous?.alert_direction ?? "WAIT", alert_until: alert ? r.validUntil : previous?.alert_until ?? "", alert_id: alert ? id : previous?.alert_id ?? "", alert_at: alert ? scan.scanned_at : previous?.alert_at ?? "" });
    if (alert) {
      t.set(`signal_alerts/${id}`, { id, market: scan.market, direction: r.direction, result: r, created_at: scan.scanned_at, valid_until: r.validUntil });
    }
  });
}
function newOrder(userId: string, market: Market, direction: "BUY" | "SELL", signal: Record<string, unknown>, source: "auto" | "manual"): Order {
  return { id: crypto.randomUUID(), user_id: userId, market, direction, lot: 0.01, signal, source, status: "pending", ticket: null, price: null, error: null, created_at: new Date().toISOString(), done_at: null };
}
function slotPath(userId: string, market: Market) { return `auto_slots/${userId}_${market}`; }
export function orderPath(userId: string, orderId: string) { return `mt5_links/${userId}/trade_orders/${orderId}`; }
/** Auto Trade follows notifications: one 0.01 order per saved BUY/SELL alert, per link and market. */
export async function queueScan(db: Firestore, scan: Scan, userId?: string) {
  if (!freshScan(scan) || !scan.result || !canTrade(scan.result)) return 0;
  const s = scan.result;
  const entry = alertEntry(await db.get<SavedScan>(`market_scans/${scan.market}`));
  if (!entry || entry.direction !== s.direction) return 0;
  const links = userId ? [await db.get<Link>(`mt5_links/${userId}`)].filter((x): x is Link => !!x) : await db.list<Link>("mt5_links", { field: "auto_trade", value: true });
  let count = 0;
  for (const candidate of links) {
    count += await db.transaction(async t => {
      const link = await t.get<Link>(`mt5_links/${candidate.user_id}`);
      if (!link?.auto_trade || !link.auto_markets.includes(scan.market) || !alertEntry(entry.saved)) return 0;
      const slot = await t.get<{ alert_id?: string }>(slotPath(link.user_id, scan.market));
      if (slot?.alert_id === entry.id) return 0;
      const order = newOrder(link.user_id, scan.market, entry.direction, { kind: "alert", alert_id: entry.id, confidence: s.confidence, entry: s.entry, time: s.time, validUntil: s.validUntil }, "auto");
      t.set(orderPath(link.user_id, order.id), order);
      t.set(slotPath(link.user_id, scan.market), { id: order.id, alert_id: entry.id });
      // Write the link even if settings do not change: serialize claims/queue/settings.
      t.set(`mt5_links/${link.user_id}`, { ...link, pending: true });
      idleUntil.delete(link.key_hash);
      return 1;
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
    t.set(`mt5_links/${userId}`, { ...link, pending: true });
    idleUntil.delete(link.key_hash);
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
function positionsPath(userId: string) { return `mt5_positions/${userId}`; }
/** The bot's open trades for the dashboard. Saved at once when the set of trades changes, otherwise at most every 20s. */
export async function savePositions(db: Firestore, key: string, positions: Position[], now = Date.now()) {
  const hash = await hashKey(key), tickets = positions.map(p => p.ticket).sort().join(",");
  const last = positionsSaved.get(hash);
  if (last && last.tickets === tickets && now - last.at < POSITIONS_MS) return false;
  const link = await linkForKey(db, key);
  if (!link) throw new Error("INVALID_KEY");
  const state: PositionsDoc = { user_id: link.user_id, positions, updated_at: new Date(now).toISOString() };
  await db.set(positionsPath(link.user_id), state);
  positionsSaved.set(hash, { tickets, at: now });
  return true;
}
export async function readPositions(db: Firestore, userId: string) {
  const state = await db.get<PositionsDoc>(positionsPath(userId));
  if (state) return { linked: true, positions: state.positions, updated_at: state.updated_at as string | null };
  return { linked: !!(await db.get<Link>(`mt5_links/${userId}`)), positions: [] as Position[], updated_at: null as string | null };
}
/** The owner closes a trade from the dashboard: only a trade their own bot reported can be asked for. */
export async function requestClose(db: Firestore, userId: string, ticket: string) {
  return db.transaction(async t => {
    const link = await t.get<Link>(`mt5_links/${userId}`);
    if (!link) throw new Error("MT5_NOT_CONNECTED");
    const state = await t.get<PositionsDoc>(positionsPath(userId));
    if (!state?.positions.some(p => p.ticket === ticket)) throw new Error("POSITION_NOT_FOUND");
    t.set(`mt5_links/${userId}`, { ...link, close: [...new Set([...(link.close ?? []), ticket])].slice(-20) });
    idleUntil.delete(link.key_hash); linkCache.delete(link.key_hash);
    return { ok: true };
  });
}
/** The bot's check-in. An idle link costs one read; orders are only searched when one is waiting. */
export async function claimOrder(db: Firestore, key: string, withClose = false): Promise<Order | { close: string[] } | null> {
  const hash = await hashKey(key), started = Date.now();
  if ((idleUntil.get(hash) ?? 0) > started) return null;
  const userId = await ownerOf(db, hash);
  if (!userId) throw new Error("INVALID_KEY");
  const order = await db.transaction(async t => {
    const link = await t.get<Link>(`mt5_links/${userId}`);
    if (!link || link.key_hash !== hash) { keyOwners.delete(hash); throw new Error("INVALID_KEY"); }
    const now = new Date().toISOString();
    // Dashboard close requests go out first and exactly once; older bots never receive them.
    if (withClose && link.close?.length) {
      t.set(`mt5_links/${userId}`, { ...link, close: [], last_seen: now });
      return { close: link.close };
    }
    if (link.pending === false) {
      if (!link.last_seen || started - Date.parse(link.last_seen) >= SEEN_MS) t.set(`mt5_links/${userId}`, { ...link, last_seen: now });
      return null;
    }
    const pending = await t.list<Order>("trade_orders", { parent: `mt5_links/${userId}`, field: "status", value: "pending" });
    const rows = pending.filter(o => o.status === "pending").sort((a, b) => a.created_at.localeCompare(b.created_at));
    let chosen: Order | null = null, waiting = false;
    for (const o of rows) {
      if (isStale(o.created_at) || o.created_at < link.created_at || !marketIds.includes(o.market) || !canTrade({ direction: o.direction, validUntil: String(o.signal['validUntil'] ?? "") }) || (o.source === "auto" && (!link.auto_trade || !link.auto_markets.includes(o.market)))) {
        t.set(orderPath(userId, o.id), { ...o, status: "expired", done_at: now, error: "Expired signal, disabled pair or replaced connection" });
      } else if (!chosen) {
        chosen = { ...o, status: "sent" };
        t.set(orderPath(userId, o.id), chosen);
      } else waiting = true;
    }
    t.set(`mt5_links/${userId}`, { ...link, last_seen: now, pending: waiting });
    return chosen;
  });
  if (!order) idleUntil.set(hash, started + IDLE_MS);
  return order;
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
async function readBoard(db: Firestore) {
  const [scans, alerts] = await Promise.all([db.list<SavedScan>("market_scans"), db.list<Alert>("signal_alerts", { order: "created_at", descending: true, limit: 12 })]);
  // Only public market data leaves this function; never keys, owners or recipients.
  return { scans: scans.filter(s => marketIds.includes(s.market)).map(({ market, result, status, scanned_at, error }) => ({ market, result, status, scanned_at, error })), alerts: alerts.filter(a => marketIds.includes(a.market)) };
}
/** Public market data only, shared by every signed-in reader for a few seconds. */
export async function board(db: Firestore) {
  if (boardCache && boardCache.until > Date.now()) return boardCache.value;
  const value = await readBoard(db);
  boardCache = { value, until: Date.now() + BOARD_MS };
  return value;
}
export async function scanAndSave(db: Firestore, market: Market, userId?: string) {
  const scan = await scanMarket(market);
  await recordScan(db, scan);
  boardCache = undefined;
  const queued = await queueScan(db, scan, userId);
  return { scan, queued };
}
const SCAN_FRESH_MS = 50000;
const scanning = new Map<Market, Promise<Scan>>();
/** The saved scan, re-scanned (with alerts and auto orders) when older than ~50s. One scan per market at a time. */
export async function liveScan(db: Firestore, market: Market, now = Date.now()): Promise<Scan | null> {
  const saved = await db.get<SavedScan>(`market_scans/${market}`);
  if (saved && now - Date.parse(saved.scanned_at) < SCAN_FRESH_MS) return saved;
  let run = scanning.get(market);
  if (!run) {
    run = scanAndSave(db, market).then(r => r.scan).finally(() => scanning.delete(market));
    scanning.set(market, run);
  }
  try { return await run; } catch { return saved; }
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
