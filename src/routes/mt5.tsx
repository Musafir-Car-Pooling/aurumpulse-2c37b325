import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useCallback, useEffect, useState } from "react";
import { Copy, Download, Plug } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/useAuth";
import { AppMenu } from "@/components/AppMenu";
import { AutoTradeControls } from "@/components/AutoTradeControls";
import { createMt5Key, getBotStatus, getMt5Link, listMt5Orders, revokeMt5Key } from "@/lib/mt5.functions";

export const Route = createFileRoute("/mt5")({
  head: () => ({ meta: [
    { title: "Connect MT5 — AurumPulse" },
    { name: "description", content: "Link your MetaTrader 5 bot to AurumPulse and take signal entries with one tap." },
    { property: "og:title", content: "Connect MT5 — AurumPulse" },
    { property: "og:description", content: "One-tap signal entries straight into MetaTrader 5." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  component: Mt5Page,
});

// The MT5 bot talks to the Netlify address only, whichever address the page was opened from.
const BRIDGE_URL = "https://apfxbot.netlify.app";
const ago = (iso: string) => { const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000); return s < 60 ? `${s}s ago` : s < 3600 ? `${Math.round(s / 60)} min ago` : new Date(iso).toLocaleString(); };

function Mt5Page() {
  const { user, ready } = useAuth();
  const readLink = useServerFn(getMt5Link), create = useServerFn(createMt5Key), revoke = useServerFn(revokeMt5Key), list = useServerFn(listMt5Orders), readStatus = useServerFn(getBotStatus);
  const [bot, setBot] = useState<Awaited<ReturnType<typeof getBotStatus>> | null>(null);
  const [link, setLink] = useState<Awaited<ReturnType<typeof getMt5Link>>>(null);
  const [orders, setOrders] = useState<Awaited<ReturnType<typeof listMt5Orders>>>([]);
  const [key, setKey] = useState(""), [msg, setMsg] = useState("");
  const load = useCallback(async () => { try { const [l, o, b] = await Promise.all([readLink(), list(), readStatus().catch(() => null)]); setLink(l); setOrders(o); setBot(b); } catch { /* signed out */ } }, [readLink, list, readStatus]);
  useEffect(() => { if (!user) return; void load(); const id = setInterval(() => { if (!document.hidden) void load(); }, 20000); return () => clearInterval(id); }, [user, load]);
  const online = !!link?.last_seen && Date.now() - new Date(link.last_seen).getTime() < 60000;
  const origin = BRIDGE_URL;
  const autoOrders = orders.filter(o => o.market === bot?.market && o.source === "auto").slice(0, 3);

  return <main className="min-h-screen bg-background px-5 py-8 text-foreground">
    <div className="mx-auto max-w-xl space-y-5">
      <div className="flex items-center gap-2">{user && <AppMenu email={user.email ?? ""} isAdmin={false} status="MT5 bridge" />}<h1 className="font-display text-4xl">Connect MT5</h1></div>
      {ready && !user && <p className="text-sm">Please <Link to="/auth" className="text-gold underline">sign in</Link>.</p>}
      {user && <>
        <section className="card-glow rounded-xl p-5">
          <div className="flex items-center justify-between"><p className="flex items-center gap-2 font-semibold"><Plug className="h-4 w-4" />MT5 bot</p>
            <span className={`text-sm ${online ? "text-bull" : "text-muted-foreground"}`}>{!link ? "Not connected" : online ? "Online" : link.last_seen ? `Offline · seen ${ago(link.last_seen)}` : "Waiting for first check-in"}</span></div>
          {key && <div className="mt-4 rounded-lg border border-gold/40 bg-card p-3"><p className="text-xs text-muted-foreground">Your connect key — copy it now, it's shown only once:</p>
            <div className="mt-2 flex items-center gap-2"><code className="min-w-0 flex-1 break-all text-xs">{key}</code><Button size="icon" variant="ghost" aria-label="Copy key" onClick={() => { void navigator.clipboard.writeText(key); setMsg("Key copied."); }}><Copy /></Button></div></div>}
          {msg && <p role="status" className="mt-2 text-xs text-gold">{msg}</p>}
          <div className="mt-4 flex gap-2">
            <Button className="btn-gold flex-1" onClick={async () => { try { const r = await create(); setKey(r.key); setMsg(""); void load(); } catch { setMsg("Could not create key. Try again."); } }}>{link ? "Generate new key" : "Generate connect key"}</Button>
            {link && <Button variant="outline" onClick={async () => { await revoke(); setKey(""); setMsg("Disconnected."); void load(); }}>Disconnect</Button>}
          </div>
        </section>
        {link && <AutoTradeControls />}
        {bot && <section className="card-glow space-y-2 rounded-xl p-5 text-sm">
          <p className="font-semibold">Bot status — {bot.market}</p>
          {bot.session && <p className="text-xs text-muted-foreground">Session: <span className="text-gold capitalize">{bot.session}</span> · Strategy: <span className="text-gold">{bot.setup}</span></p>}
          <p>Trend signal: <span className={bot.trend === "BUY" ? "text-bull" : bot.trend === "SELL" ? "text-bear" : "text-muted-foreground"}>{bot.trend} {bot.trendConf ? `${bot.trendConf}%` : ""}</span></p>
          <p>Retracement / scalp (5m): <span className={bot.scalp === "BUY" ? "text-bull" : bot.scalp === "SELL" ? "text-bear" : "text-muted-foreground"}>{bot.scalp} {bot.scalpConf ? `${bot.scalpConf}%` : ""}</span>{bot.retracement && <span className="text-gold"> · against trend</span>}</p>
          {bot.reasons.length > 0 && <p className="text-xs text-muted-foreground">{bot.reasons.slice(0, 6).join(" · ")}</p>}
          {bot.status !== "ready" && <p className="text-xs text-bear">Market feed: {bot.status} — no auto entries right now.</p>}
          <div className="space-y-1 pt-1">{autoOrders.length === 0 ? <p className="text-xs text-muted-foreground">No auto entries yet.</p> : autoOrders.map(o => <p key={o.created_at} className="text-xs"><span className={o.direction === "BUY" ? "text-bull" : "text-bear"}>{o.direction}</span> {o.lot} · {o.status}{o.error ? ` — wajah: ${o.error}` : ""} · {ago(o.created_at)}</p>)}</div>
        </section>}
        <section className="rounded-xl border border-border bg-card p-5 text-sm leading-relaxed">
          <p className="font-semibold">Setup (one time)</p>
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-muted-foreground">
            <li>Download the <span className="text-foreground">AurumPulse Bridge EA v23</span> and copy it into MT5 → File → Open Data Folder → MQL5/Experts.</li>
            <li>MT5 → Tools → Options → Expert Advisors → tick "Allow WebRequest" and add: <code className="break-all text-gold">{origin}</code></li>
            <li>Attach the EA to any chart, paste your connect key, keep App URL as the address above, and enable Algo Trading. Remove the old aurumpulse.lovable.app address from the list.</li>
          </ol>
          <Button asChild variant="outline" className="mt-4 w-full"><a href="/api/public/mt5/bridge" download="AurumPulse_Bridge_EA_v23.mq5"><Download />Download Bridge EA v23</a></Button>
          <p className="mt-3 flex items-center gap-2 text-xs text-muted-foreground"><Download className="h-3 w-3" />Then tap "Take entry now" under any BUY/SELL signal.</p>
        </section>
        <section className="divide-y divide-border rounded-xl border border-border bg-card">
          <p className="p-4 font-semibold">Recent entries</p>
          {orders.length === 0 && <p className="p-4 text-sm text-muted-foreground">No entries yet.</p>}
          {orders.map(o => <div key={o.id} className="flex items-center justify-between gap-3 p-4 text-sm">
            <span className="font-mono">{o.market} <span className={o.direction === "BUY" ? "text-bull" : "text-bear"}>{o.direction}</span> {o.lot} <span className="text-xs text-muted-foreground">{o.source === "auto" ? "Auto" : "Manual"}</span></span>
            <span className={`text-xs ${o.status === "executed" ? "text-bull" : o.status === "failed" || o.status === "expired" ? "text-bear" : "text-gold"}`}>{o.status}{o.price ? ` @ ${o.price}` : ""}{o.error ? ` · ${o.error}` : ""}</span>
          </div>)}
        </section>
      </>}
    </div>
  </main>;
}
