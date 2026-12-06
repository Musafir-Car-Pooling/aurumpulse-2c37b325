import { createMiddleware } from "@tanstack/react-start";
import { getRequestHeader } from "@tanstack/react-start/server";

export const attachFirebaseAuth = createMiddleware({ type: "function" }).client(async ({ next }) => {
  const { browserAuth } = await import("./browser");
  const auth = browserAuth();
  await auth.authStateReady();
  const token = await auth.currentUser?.getIdToken();
  return next({ headers: token ? { Authorization: `Bearer ${token}` } : {} });
});
export const requireFirebaseAuth = createMiddleware({ type: "function" }).server(async ({ next }) => {
  const header = getRequestHeader("Authorization") ?? "";
  if (!header.startsWith("Bearer ")) throw new Error("Unauthorized");
  const { verifyFirebaseToken, Firestore } = await import("./firestore.server");
  let user;
  try { user = await verifyFirebaseToken(header.slice(7)); } catch { throw new Error("Unauthorized"); }
  const db = Firestore.fromSecret(process.env['FIREBASE_SERVICE_ACCOUNT_JSON']);
  return next({ context: { ...user, db } });
});
