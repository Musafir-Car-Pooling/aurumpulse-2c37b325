import { describe, expect, it } from "vitest";
import { decodeFields, encodeFields, Firestore } from "@/lib/firebase/firestore.server";
import { freshScan } from "@/lib/firebase/trading.server";
import type { Scan } from "@/lib/market-data";

describe("Firebase Firestore codec and scan freshness", () => {
  it("round-trips nested scan and order fields", () => {
    const input = {
      market: "BTCUSD",
      auto_trade: true,
      lot: 0.01,
      count: 3,
      error: null,
      auto_markets: ["XAUUSD", "BTCUSD"],
      signal: { entry: 95000.5, direction: "BUY" },
    };
    expect(decodeFields(encodeFields(input))).toEqual(input);
  });

  it("rejects missing or mismatched Firebase service account credentials", () => {
    expect(() => Firestore.fromSecret(undefined)).toThrow("not configured");
    expect(() => Firestore.fromSecret("not-json")).toThrow("invalid");
    expect(() => Firestore.fromSecret(JSON.stringify({ project_id: "wrong-project", client_email: "a@b.c", private_key: "k" }))).toThrow("match the configured project");
  });

  it("accepts only fresh ready scans with future validity", () => {
    const now = Date.parse("2026-12-06T10:00:00.000Z");
    const base: Scan = {
      market: "BTCUSD",
      status: "ready",
      scanned_at: "2026-12-06T09:59:30.000Z",
      error: null,
      result: {
        market: "BTCUSD", direction: "BUY", spot: 95000, entry: 95000, stopLoss: 94000, tp1: 96000, tp2: 97000,
        support: 93500, resistance: 96500, confidence: 80, summary: "Bullish", time: "2026-12-06T09:59:30.000Z",
        validUntil: "2026-12-06T10:59:30.000Z", dataTime: "2026-12-06T09:45:00.000Z", indicators: [],
      },
    };
    expect(freshScan(base, now)).toBe(true);
    expect(freshScan({ ...base, scanned_at: "2026-12-06T09:55:00.000Z" }, now)).toBe(false);
    expect(freshScan({ ...base, status: "stale", result: null }, now)).toBe(false);
  });
});