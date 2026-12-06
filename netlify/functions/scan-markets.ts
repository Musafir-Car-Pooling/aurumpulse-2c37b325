import { Firestore } from "../../src/lib/firebase/firestore.server";
import { scanAll } from "../../src/lib/firebase/trading.server";
// Runs on Netlify, not a Lovable credit-funded schedule. No public write endpoint.
export const config = { schedule: "* * * * *" };
export default async () => {
  try {
    return Response.json(await scanAll(Firestore.fromSecret(process.env['FIREBASE_SERVICE_ACCOUNT_JSON'])));
  } catch {
    console.error("Scheduled market scan failed; check Firebase configuration and service availability.");
    return Response.json({ ok: false }, { status: 503 });
  }
};
