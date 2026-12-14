import { importPKCS8, SignJWT, createRemoteJWKSet, jwtVerify } from "jose";
import { firebaseConfig } from "./config";

export type Fields = Record<string, unknown>;
type Value = { nullValue?: null; booleanValue?: boolean; integerValue?: string; doubleValue?: number; stringValue?: string; arrayValue?: { values?: Value[] }; mapValue?: { fields?: Record<string, Value> } };
export function encodeValue(v: unknown): Value {
  if (v == null) return { nullValue: null };
  if (typeof v === "boolean") return { booleanValue: v };
  if (typeof v === "number") return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === "string") return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(encodeValue) } };
  if (typeof v === "object") return { mapValue: { fields: encodeFields(v as Fields) } };
  throw new Error("Unsupported stored value");
}
export function encodeFields(v: object): Record<string, Value> {
  return Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => [k, encodeValue(x)]));
}
export function decodeValue(v: Value): unknown {
  if ("nullValue" in v) return null;
  if ("booleanValue" in v) return v.booleanValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return v.doubleValue;
  if ("stringValue" in v) return v.stringValue;
  if ("arrayValue" in v) return (v.arrayValue?.values ?? []).map(decodeValue);
  return Object.fromEntries(Object.entries(v.mapValue?.fields ?? {}).map(([k, x]) => [k, decodeValue(x)]));
}
export function decodeFields(v: Record<string, Value>): Fields {
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, decodeValue(x)]));
}
const tokenKeys = createRemoteJWKSet(new URL("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"));
export async function verifyFirebaseToken(token: string) {
  const { payload } = await jwtVerify(token, tokenKeys, { issuer: `https://securetoken.google.com/${firebaseConfig.projectId}`, audience: firebaseConfig.projectId, algorithms: ["RS256"] });
  if (!payload.sub || payload.sub.length > 128) throw new Error("Unauthorized");
  return { userId: payload.sub, email: typeof payload['email'] === "string" ? payload['email'] : "", isAdmin: payload['admin'] === true };
}
let cachedToken: { email: string; token: string; until: number } | undefined;
export class Firestore {
  private constructor(private readonly email: string, private readonly privateKey: string) {}
  /** Why the server credential is unusable, as a code that reveals nothing about its value. */
  static secretProblem(raw: string | undefined): "missing" | "unreadable" | "wrong_project" | null {
    try { Firestore.fromSecret(raw); return null; } catch (e) {
      const m = e instanceof Error ? e.message : "";
      return m.includes("not configured") ? "missing" : m.includes("must match") ? "wrong_project" : "unreadable";
    }
  }
  static fromSecret(raw: string | undefined) {
    let text = (raw ?? "").trim();
    if (!text) throw new Error("Firebase server connection is not configured");
    // Hosting dashboards often wrap the pasted value in quotes or need it base64-encoded.
    if (/^(['"`]).*\1$/s.test(text) && !text.startsWith('{')) text = text.slice(1, -1).trim();
    if (!text.startsWith("{")) { try { text = atob(text.replace(/\s+/g, "")); } catch { /* handled by the parse below */ } }
    let config: { project_id?: string; client_email?: string; private_key?: string } | undefined;
    for (const candidate of [text, text.replace(/\\"/g, '"'), text.replace(/\r?\n/g, "\\n")]) {
      try { const parsed: unknown = JSON.parse(candidate); if (parsed && typeof parsed === "object") { config = parsed; break; } } catch { /* try the next shape */ }
    }
    if (!config) throw new Error("Firebase server connection is invalid");
    if (config.project_id !== firebaseConfig.projectId) throw new Error("Firebase server credential must match the configured project");
    if (!config.client_email || !config.private_key) throw new Error("Firebase server connection is invalid");
    return new Firestore(config.client_email, config.private_key.replace(/\\n/g, "\n"));
  }
  private root = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/(default)/documents`;
  private async token() {
    if (cachedToken?.email === this.email && cachedToken.until > Date.now()) return cachedToken.token;
    const key = await importPKCS8(this.privateKey, "RS256");
    const assertion = await new SignJWT({ scope: "https://www.googleapis.com/auth/datastore" }).setProtectedHeader({ alg: "RS256" }).setIssuer(this.email).setAudience("https://oauth2.googleapis.com/token").setIssuedAt().setExpirationTime("1h").sign(key);
    const response = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }), signal: AbortSignal.timeout(10000) });
    const body = await response.json() as { access_token?: string };
    if (!response.ok || !body.access_token) throw new Error("Firebase server authorization failed");
    cachedToken = { email: this.email, token: body.access_token, until: Date.now() + 50 * 60000 };
    return body.access_token;
  }
  async request(path: string, body?: unknown) {
    const response = await fetch(`${this.root}${path}`, { method: body === undefined ? "GET" : "POST", headers: { Authorization: `Bearer ${await this.token()}`, "Content-Type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(15000) });
    if (response.status === 404) return null;
    if (!response.ok) {
      const detail = await response.json().catch(() => ({})) as { error?: { status?: string } };
      if (detail.error?.status === "ABORTED") throw new Error("TRANSACTION_RETRY");
      // Never include request data, tokens or provider response in surfaced errors.
      throw new Error(`Firebase database request failed (${response.status})`);
    }
    return response.json();
  }
  async get<T>(path: string, transaction?: string): Promise<T | null> {
    const d = await this.request(`/${path}${transaction ? `?transaction=${encodeURIComponent(transaction)}` : ""}`) as { fields?: Record<string, Value> } | null;
    return d?.fields ? decodeFields(d.fields) as T : null;
  }
  async list<T>(collection: string, options: { parent?: string; field?: string; value?: unknown; order?: string; descending?: boolean; limit?: number; transaction?: string } = {}): Promise<T[]> {
    const query = { from: [{ collectionId: collection }], ...(options.field ? { where: { fieldFilter: { field: { fieldPath: options.field }, op: "EQUAL", value: encodeValue(options.value) } } } : {}), ...(options.order ? { orderBy: [{ field: { fieldPath: options.order }, direction: options.descending ? "DESCENDING" : "ASCENDING" }] } : {}), ...(options.limit ? { limit: options.limit } : {}) };
    const prefix = options.parent ? `/${options.parent}` : "";
    const rows = await this.request(`${prefix}:runQuery`, { structuredQuery: query, ...(options.transaction ? { transaction: options.transaction } : {}) }) as { document?: { fields?: Record<string, Value> } }[];
    return rows.flatMap(r => r.document?.fields ? [decodeFields(r.document.fields) as T] : []);
  }
  write(path: string, data: object) { return { update: { name: `${this.root.replace("https://firestore.googleapis.com/v1/", "")}/${path}`, fields: encodeFields(data) } }; }
  deletion(path: string) { return { delete: `${this.root.replace("https://firestore.googleapis.com/v1/", "")}/${path}` }; }
  async set(path: string, data: object) { await this.request(":commit", { writes: [this.write(path, data)] }); }
  async transaction<T>(run: (t: Transaction) => Promise<T>): Promise<T> {
    for (let attempt = 0; attempt < 5; attempt++) {
      const begun = await this.request(":beginTransaction", { options: { readWrite: {} } }) as { transaction: string };
      const t = new Transaction(this, begun.transaction);
      try {
        const value = await run(t);
        await this.request(":commit", { transaction: begun.transaction, writes: t.writes });
        return value;
      } catch (error) {
        await this.request(":rollback", { transaction: begun.transaction }).catch(() => {});
        if (!(error instanceof Error) || error.message !== "TRANSACTION_RETRY" || attempt === 4) throw error;
      }
    }
    throw new Error("Firebase transaction failed");
  }
}
export class Transaction {
  writes: unknown[] = [];
  constructor(private readonly db: Firestore, private readonly id: string) {}
  get<T>(path: string) { return this.db.get<T>(path, this.id); }
  list<T>(collection: string, options: Parameters<Firestore['list']>[1] = {}) { return this.db.list<T>(collection, { ...options, transaction: this.id }); }
  set(path: string, data: object) { this.writes.push(this.db.write(path, data)); }
  delete(path: string) { this.writes.push(this.db.deletion(path)); }
}
