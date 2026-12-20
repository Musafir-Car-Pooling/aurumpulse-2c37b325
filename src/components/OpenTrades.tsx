import { useCallback, useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { closeMt5Position, getMt5Positions } from "@/lib/mt5.functions";
import { marketIds, price } from "@/lib/markets";

type State = Awaited<ReturnType<typeof getMt5Positions>>;
type Trade = State["positions"][number];
export const usd = (n: number) => `${n < 0 ? "−" : "+"}$${Math.abs(n).toFixed(2)}`;
const quote = (symbol: string, value: number) => { const m = marketIds.find(id => symbol.toUpperCase().includes(id)); return m ? price(m, value) : String(value); };
const CLOSE_WAIT_MS = 45000;

/** The MT5 bot's open trades with live profit/loss; the owner can close any of them from here. */
export function OpenTrades() {
  const read = useServerFn(getMt5Positions), close = useServerFn(closeMt5Position);
  const [state, setState] = useState<State | null>(null);
  const [closing, setClosing] = useState<Record<string, number>>({});
  const [ask, setAsk] = useState<Trade | null>(null), [message, setMessage] = useState(""), [now, setNow] = useState(0);
  const load = useCallback(() => read().then(s => { setState(s); setNow(Date.now()); }).catch(() => {}), [read]);
  const waiting = Object.keys(closing).length > 0, reporting = !!state?.updated_at, linked = !!state?.linked;
  // Refresh quickly only while a close is on its way; otherwise stay light on saved-data reads.
  useEffect(() => {
    void load();
    if (state && !linked) return;
    const id = setInterval(() => { if (!document.hidden) void load(); }, waiting ? 5000 : reporting ? 20000 : 60000);
    return () => clearInterval(id);
  }, [load, waiting, reporting, linked, !state]);
  useEffect(() => {
    if (!state || !waiting) return;
    const open = new Set(state.positions.map(p => p.ticket));
    const left = Object.fromEntries(Object.entries(closing).filter(([ticket, at]) => open.has(ticket) && now - at < CLOSE_WAIT_MS));
    if (Object.keys(left).length === Object.keys(closing).length) return;
    const timedOut = Object.entries(closing).some(([ticket, at]) => open.has(ticket) && now - at >= CLOSE_WAIT_MS);
    setMessage(timedOut ? "MT5 has not closed the trade yet. Check that the bot is running, then try again." : "Trade closed.");
    setClosing(left);
  }, [state, now, closing, waiting]);
  if (!state?.linked) return null;
  const send = async (trade: Trade) => {
    setMessage(""); setClosing(old => ({ ...old, [trade.ticket]: Date.now() }));
    try { await close({ data: { ticket: trade.ticket } }); }
    catch { setClosing(old => Object.fromEntries(Object.entries(old).filter(([t]) => t !== trade.ticket))); setMessage("Could not send the close request. Try again."); }
  };
  const total = state.positions.reduce((sum, p) => sum + p.profit, 0);
  const offline = !!state.updated_at && now - Date.parse(state.updated_at) > 90000;
  return <section className="mt-5 rounded-lg border border-border bg-card" aria-label="Open MT5 trades">
    <div className="flex items-center justify-between gap-3 px-4 py-3">
      <h2 className="font-semibold">Open MT5 trades</h2>
      {state.positions.length > 0 && <span className={`font-mono text-sm ${total >= 0 ? "text-bull" : "text-bear"}`}>{usd(total)}</span>}
    </div>
    {!state.updated_at ? <p className="border-t border-border px-4 py-3 text-xs text-muted-foreground">Install Bridge EA v25 from Connect MT5 to see your trades here.</p>
      : state.positions.length === 0 ? <p className="border-t border-border px-4 py-3 text-sm text-muted-foreground">No open trades.</p>
      : <ul className="divide-y divide-border border-t border-border">{state.positions.map(p => <li key={p.ticket} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3">
        <div className="min-w-0">
          <p className="truncate font-mono text-sm">{p.symbol} <span className={p.direction === "BUY" ? "text-bull" : "text-bear"}>{p.direction}</span> {p.lot}</p>
          <p className="truncate text-xs text-muted-foreground">{quote(p.symbol, p.open)} → {quote(p.symbol, p.current)} · #{p.ticket}</p>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          <span className={`font-mono text-base ${p.profit >= 0 ? "text-bull" : "text-bear"}`}>{usd(p.profit)}</span>
          <Button size="sm" variant="outline" className="border-bear/50 text-bear" disabled={p.ticket in closing || offline} aria-label={`Close ${p.symbol} ${p.direction} #${p.ticket}`} onClick={() => setAsk(p)}><X />{p.ticket in closing ? "Closing…" : "Close"}</Button>
        </div>
      </li>)}</ul>}
    {offline && <p className="border-t border-border px-4 py-2 text-xs text-bear">MT5 bot is offline — last update {new Date(state.updated_at ?? "").toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}.</p>}
    {message && <p role="status" className="border-t border-border px-4 py-2 text-xs text-gold">{message}</p>}
    <AlertDialog open={!!ask} onOpenChange={o => { if (!o) setAsk(null); }}>
      <AlertDialogContent className="border-gold/30">
        <AlertDialogHeader><AlertDialogTitle className="font-display text-3xl">Close this trade?</AlertDialogTitle>
          <AlertDialogDescription>{ask ? `${ask.symbol} ${ask.direction} ${ask.lot} at ${usd(ask.profit)}. MT5 closes it at the market price within a few seconds, so the final result can differ slightly.` : ""}</AlertDialogDescription></AlertDialogHeader>
        <AlertDialogFooter><AlertDialogCancel>Keep open</AlertDialogCancel><AlertDialogAction className="btn-gold" onClick={() => { if (ask) void send(ask); }}>Yes, close trade</AlertDialogAction></AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </section>;
}
