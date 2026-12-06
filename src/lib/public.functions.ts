import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireFirebaseAuth } from "./firebase/middleware";
export const getPremiumMode = createServerFn({ method: "GET" }).handler(async () => ({ premium: false }));
export const getFreeSignal = createServerFn({ method: "POST" })
  .inputValidator((input: unknown) => z.object({ market: z.enum(["XAUUSD", "EURUSD", "GBPUSD", "USDJPY", "USDCHF", "BTCUSD"]) }).parse(input))
  .handler(async ({ data }) => {
    const { scanMarket } = await import("./market-data");
    // Public Signal Now does not write privileged data or enqueue orders.
    return scanMarket(data.market);
  });
export const getFreeBoard = createServerFn({ method: "GET" }).handler(async () => {
  const { Firestore } = await import("./firebase/firestore.server");
  const { board } = await import("./firebase/trading.server");
  return board(Firestore.fromSecret(process.env['FIREBASE_SERVICE_ACCOUNT_JSON']));
});
export const adminSetPremium = createServerFn({ method: "POST" }).middleware([requireFirebaseAuth])
  .inputValidator((i: unknown) => z.object({ premium: z.boolean() }).parse(i)).handler(async ({ context }) => {
    if (!context.isAdmin) throw new Error("Not allowed");
    throw new Error("Premium packages are disabled in this free app");
    return { premium: false };
  });
