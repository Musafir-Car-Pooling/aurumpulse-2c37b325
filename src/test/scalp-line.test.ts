import { describe, expect, it } from "vitest";
import { scalpLine } from "@/lib/mt5";

describe("Bridge v24 scalper signal", () => {
  const now = Date.parse("2026-12-17T12:00:00Z"), validUntil = "2026-12-17T12:30:00Z", unix = Date.parse(validUntil) / 1000;
  it("follows the app's BUY/SELL signal while it is valid", () => {
    expect(scalpLine({ direction: "BUY", confidence: 78, validUntil }, now)).toBe(`BUY|78|${unix}`);
    expect(scalpLine({ direction: "SELL", confidence: 70, validUntil }, now)).toBe(`SELL|70|${unix}`);
  });
  it("gives no entry on WAIT, an expired signal or the rollover hour", () => {
    expect(scalpLine({ direction: "WAIT", confidence: 55, validUntil }, now)).toBe("WAIT|0|0");
    expect(scalpLine({ direction: "BUY", confidence: 80, validUntil: "2026-12-17T11:59:00Z" }, now)).toBe("WAIT|0|0");
    expect(scalpLine({ direction: "BUY", confidence: 80, validUntil, scalp: { direction: "BUY", confidence: 80, session: "rollover" } }, now)).toBe("WAIT|0|0");
    expect(scalpLine(null, now)).toBe("WAIT|0|0");
  });
  it("uses the 5-minute scalp setup on WAIT only when it is strong", () => {
    expect(scalpLine({ direction: "WAIT", confidence: 50, validUntil, scalp: { direction: "SELL", confidence: 70 } }, now)).toBe(`SELL|70|${unix}`);
    expect(scalpLine({ direction: "WAIT", confidence: 50, validUntil, scalp: { direction: "SELL", confidence: 60 } }, now)).toBe("WAIT|0|0");
  });
});
