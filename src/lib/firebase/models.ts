import type { Scan } from "../market-data";
import type { SignalResult } from "../signal-engine";
import type { Market } from "../markets";
export type Link = { user_id: string; key_hash: string; created_at: string; last_seen: string | null; auto_trade: boolean; auto_markets: Market[]; pending?: boolean; close?: string[] };
/** An open trade as the MT5 bot last reported it. `profit` is net of swap and commission. */
export type Position = { ticket: string; symbol: string; direction: "BUY" | "SELL"; lot: number; open: number; current: number; profit: number; opened_at: string };
export type PositionsDoc = { user_id: string; positions: Position[]; updated_at: string };
export type Order = { id: string; user_id: string; market: Market; direction: "BUY" | "SELL"; lot: number; signal: Record<string, unknown>; source: "manual" | "auto"; status: "pending" | "sent" | "executed" | "failed" | "expired"; ticket: string | null; price: number | null; error: string | null; created_at: string; done_at: string | null };
export type Alert = { id: string; market: Market; direction: "BUY" | "SELL"; result: SignalResult; created_at: string; valid_until: string };
export type SavedScan = Scan & { alert_direction?: string; alert_until?: string; alert_id?: string; alert_at?: string };
export type Profile = { user_id: string; email: string; created_at: string };
