import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireFirebaseAuth } from "./firebase/middleware";
export type { SignalResult } from "./signal-engine";
export const getSignal = createServerFn({ method: "POST" }).middleware([requireFirebaseAuth])
  .inputValidator((i: unknown) => z.object({ market: z.enum(["XAUUSD", "EURUSD", "GBPUSD", "USDJPY", "USDCHF", "BTCUSD"]) }).parse(i))
  .handler(async ({ data, context }) => {
    const { scanAndSave } = await import("./firebase/trading.server");
    return (await scanAndSave(context.db, data.market, context.userId)).scan;
  });
export const getMarketBoard = createServerFn({ method: "GET" }).middleware([requireFirebaseAuth]).handler(async ({ context }) => {
  const { board } = await import("./firebase/trading.server");
  return board(context.db);
});
