import { describe, expect, it } from "vitest";
import { alertEntry, notificationExit } from "@/lib/mt5";

describe("Bridge v22 notification trading", () => {
  it("closes at USD 1 profit", () => {
    expect(notificationExit(1)).toBe("CLOSE");
    expect(notificationExit(0.99)).toBe("KEEP");
  });
  it("closes at USD 2 loss", () => {
    expect(notificationExit(-2)).toBe("CLOSE");
    expect(notificationExit(-1.99)).toBe("KEEP");
  });

  const now = Date.parse("2026-12-09T10:00:00Z");
  const alert = { alert_id: "a1", alert_direction: "SELL", alert_at: "2026-12-09T09:59:00Z", alert_until: "2026-12-09T10:59:00Z" };
  it("a fresh BUY/SELL notification becomes one entry in the same direction", () => {
    expect(alertEntry(alert, now)).toMatchObject({ id: "a1", direction: "SELL" });
  });
  it("no notification means no auto entry", () => {
    expect(alertEntry(null, now)).toBeNull();
    expect(alertEntry({ ...alert, alert_direction: "WAIT" }, now)).toBeNull();
    expect(alertEntry({ ...alert, alert_id: "" }, now)).toBeNull();
  });
  it("an old or expired notification is not traded late", () => {
    expect(alertEntry({ ...alert, alert_at: "2026-12-09T09:56:00Z" }, now)).toBeNull();
    expect(alertEntry({ ...alert, alert_until: "2026-12-09T09:59:30Z" }, now)).toBeNull();
  });
});
