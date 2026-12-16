import { createFileRoute } from "@tanstack/react-router";
// "quota" = the storage plan's daily allowance is used up; the credential itself is fine.
// Setup check for self-hosted deployments: reports only status codes, never credential contents or user data.
export const Route = createFileRoute("/api/public/health")({ server: { handlers: { GET: async () => {
  const { Firestore } = await import("@/lib/firebase/firestore.server");
  const raw = process.env['FIREBASE_SERVICE_ACCOUNT_JSON'];
  let firebase: string = Firestore.secretProblem(raw) ?? "ok";
  if (firebase === "ok") { try { await Firestore.fromSecret(raw).get("health/ping"); } catch (e) { firebase = e instanceof Error && e.message.includes("(429)") ? "quota" : "rejected"; } }
  return Response.json({ firebase }, { status: firebase === "ok" ? 200 : 503, headers: { "Cache-Control": "no-store" } });
} } } });
