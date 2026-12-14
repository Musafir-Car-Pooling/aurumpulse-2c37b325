import { describe, expect, it } from "vitest";
import { Firestore } from "@/lib/firebase/firestore.server";
import { firebaseConfig } from "@/lib/firebase/config";

const json = JSON.stringify({ project_id: firebaseConfig.projectId, client_email: "a@b.c", private_key: "-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----\n" });
describe("server credential parsing", () => {
  it("accepts plain, quoted, base64 and escaped-quote forms", () => {
    for (const v of [json, ` ${json}\n`, `'${json}'`, btoa(json), json.replace(/"/g, '\\"')]) expect(Firestore.secretProblem(v)).toBeNull();
  });
  it("accepts a key pasted with real line breaks", () => {
    expect(Firestore.secretProblem(json.replace(/\\n/g, "\n"))).toBeNull();
  });
  it("names the problem without the value", () => {
    expect(Firestore.secretProblem(undefined)).toBe("missing");
    expect(Firestore.secretProblem("  ")).toBe("missing");
    expect(Firestore.secretProblem("not json")).toBe("unreadable");
    expect(Firestore.secretProblem(JSON.stringify({ project_id: "other", client_email: "a", private_key: "b" }))).toBe("wrong_project");
  });
});
