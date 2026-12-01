/* The Farm section's client: channel-api's staff farm API (CONTRACT.md §10)
 * at `${VITE_FARM_BASE ?? "/admin/farm"}/<path>`. The browser path
 * /admin/farm/X is channel-api's /api/backoffice/farm/X: on the UAT box
 * nginx's /admin/farm/ location forwards it (deploy/nginx/ktda-bo-admin.conf),
 * in dev the Vite proxy does (vite.config.ts). Both check the caller's engine
 * session first and add the farm staff token themselves; this file never sees
 * that token and never sends an Authorization header.
 *
 * VITE_FARM_BASE=mock runs the section on the in-browser demo (src/mock/farm.ts)
 * instead, with the same answers and refusals, and the footer says "Demo
 * data" as on the other demo pages (dataSource.ts). There is no silent
 * fallback from live to the demo: a live back office that cannot reach the
 * farm service says so, because staff here approve real payouts.
 *
 * Writes carry an Idempotency-Key that stays the same for the same intent
 * until an answer is definite, so retrying after "did not confirm" can never
 * pay twice (CONTRACT §0). Who is acting is channel-api's to say: the gateway
 * forwards the member's engine session (X-Staff-Cookie), and channel-api
 * checks it, the member's staff permissions, and that any maker, checker or
 * officer name in the body is the member's own (403 actorMismatch). */

import { FarmError, type LossBand, type OutbreakStatus, type PayoutStatus } from "./farmContract";
import { advanceFrom, caseFrom, claimFrom, collectionFrom, farmErrorFrom, listOf, outbreakFrom, payoutFrom, policyFrom } from "./farmMappers";
import { farmMockCall, farmMockPhoto } from "../mock/farm";
import { FARM_BASE as BASE, FARM_MOCK } from "./farmSource";

export { FARM_MOCK };
const TIMEOUT_MS = 30_000;

export type PhotoOwner = "case" | "claim";
type Answer = { status: number; json: unknown };

const newKey = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 14)}`;
/** One key per intent until a definite answer (success or a refusal with a code). */
const pendingKeys = new Map<string, string>();

async function live(method: "GET" | "POST", path: string, body: unknown, key: string | null): Promise<Answer> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  const headers: Record<string, string> = { accept: "application/json" };
  if (method === "POST") headers["content-type"] = "application/json";
  if (key) headers["idempotency-key"] = key;
  try {
    let r: Response;
    try {
      r = await fetch(`${BASE}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), credentials: "same-origin", cache: "no-store", signal: ctl.signal });
    } catch {
      return { status: 0, json: undefined };
    }
    const type = r.headers.get("content-type") ?? "";
    const text = await r.text().catch(() => "");
    let json: unknown = undefined;
    if (/\bjson\b/i.test(type)) {
      try {
        json = text ? JSON.parse(text) : null;
      } catch {
        json = undefined;
      }
    }
    return { status: r.status, json };
  } finally {
    clearTimeout(t);
  }
}

async function call(method: "GET" | "POST", path: string, opts: { body?: unknown; intent?: string } = {}): Promise<unknown> {
  const write = method === "POST";
  const intent = write ? opts.intent ?? `${path}|${JSON.stringify(opts.body ?? null)}` : null;
  let key: string | null = null;
  if (intent) {
    key = pendingKeys.get(intent) ?? newKey();
    pendingKeys.set(intent, key);
  }
  const a = FARM_MOCK ? await farmMockCall(method, path, opts.body) : await live(method, path, opts.body, key);
  const ok = a.status >= 200 && a.status < 300 && a.json !== undefined;
  if (ok) {
    if (intent) pendingKeys.delete(intent);
    return a.json;
  }
  const err = farmErrorFrom(a.status, a.json, write);
  // Keep the key only while the outcome is unknown (CONTRACT §0: a 5xx with no farm code, or no answer).
  const unsure = err.kind === "unreachable" || err.code === "idempotencyInProgress" || err.code === "idempotencyUnknown";
  if (intent && !unsure) pendingKeys.delete(intent);
  throw err;
}

const q = (status?: string | null) => (status ? `?status=${encodeURIComponent(status)}` : "");
const id = (v: string) => encodeURIComponent(v);

export const farmApi = {
  outbreaks: async (status: OutbreakStatus) => listOf(await call("GET", `/outbreaks${q(status)}`), outbreakFrom),
  confirmOutbreak: async (outbreakId: string, note: string) => outbreakFrom(await call("POST", `/outbreaks/${id(outbreakId)}/confirm`, { body: { note } })),
  closeOutbreak: async (outbreakId: string, body: { falseAlarm: boolean; note: string }) => outbreakFrom(await call("POST", `/outbreaks/${id(outbreakId)}/close`, { body })),

  cases: async () => listOf(await call("GET", "/cases"), caseFrom),
  /** `officerName`, when sent, must be the member's own full name (channel-api fills it in when left out). */
  replyCase: async (caseId: string, body: { agree: boolean; conditionId: string; note: string; officerName?: string }) =>
    caseFrom(await call("POST", `/cases/${id(caseId)}/reply`, { body })),

  policies: async () => listOf(await call("GET", "/cover/policies"), policyFrom),
  claims: async () => listOf(await call("GET", "/cover/claims"), claimFrom),
  /** The maker: approve with a loss band, or reject (no band). */
  decideClaim: async (claimId: string, body: { approve: boolean; lossBand: LossBand | null; maker: string }) =>
    claimFrom(await call("POST", `/cover/claims/${id(claimId)}/decide`, { body })),

  payouts: async (status: PayoutStatus) => listOf(await call("GET", `/payouts${q(status)}`), payoutFrom),
  /** The checker: never the maker (channel-api answers 422 makerChecker). */
  approvePayout: async (payoutId: string, checker: string) =>
    payoutFrom(await call("POST", `/payouts/${id(payoutId)}/approve`, { body: { checker } })),

  advances: async (status?: string | null) => listOf(await call("GET", `/advances${q(status)}`), advanceFrom),
  collections: async (status?: "arrears" | null) => listOf(await call("GET", `/collections${q(status)}`), collectionFrom),

  /**
   * One photo of a case's check or a hail claim, by upload order. An <img>
   * can't carry headers and the answer must not be cached, so it is fetched
   * here and handed over as an object URL (the caller revokes it).
   */
  photo: async (owner: PhotoOwner, ownerId: string, index: number): Promise<string> => {
    const path = `${owner === "case" ? "/cases" : "/cover/claims"}/${id(ownerId)}/photos/${Math.max(0, Math.floor(index))}`;
    if (FARM_MOCK) return farmMockPhoto(owner, ownerId, index);
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), TIMEOUT_MS);
    try {
      let r: Response;
      try {
        r = await fetch(`${BASE}${path}`, { headers: { accept: "image/*" }, credentials: "same-origin", cache: "no-store", signal: ctl.signal });
      } catch {
        throw farmErrorFrom(0, undefined);
      }
      const type = r.headers.get("content-type") ?? "";
      if (!r.ok || !type.startsWith("image/")) {
        let json: unknown = undefined;
        if (/\bjson\b/i.test(type)) json = await r.json().catch(() => undefined);
        throw farmErrorFrom(r.ok ? 200 : r.status, json);
      }
      return URL.createObjectURL(await r.blob());
    } finally {
      clearTimeout(t);
    }
  },
};

export { FarmError };
