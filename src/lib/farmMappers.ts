/* channel-api's /api/backoffice/farm/** answers (CONTRACT.md §10, FarmViews
 * records) -> the Farm pages' shapes (farmContract.ts), and its refusals ->
 * a FarmError. Pure, and tested on bodies with exactly the contract's field
 * names (e2e/farm-mappers.spec.ts). A field the server leaves out or sends
 * with the wrong type gets a calm default, so one odd row never blanks a
 * page; an unknown claim or payout status is "other": shown, never actionable. */

import {
  FarmError, LOSS_BANDS, isCondition,
  type Advance, type AdvanceStatus, type CaseKind, type CaseStatus, type Claim, type Collection, type LossBand, type OfficerCase, type Outbreak,
  type OutbreakStatus, type Outcome, type Payout, type PayoutStatus, type Policy, type PolicyStatus, type Shot,
} from "./farmContract";

type J = Record<string, unknown>;
const obj = (v: unknown): J => (v && typeof v === "object" && !Array.isArray(v) ? (v as J) : {});
const str = (v: unknown, d = ""): string => (typeof v === "string" ? v : typeof v === "number" ? String(v) : d);
const strOrNull = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null);
const int = (v: unknown, d = 0): number =>
  typeof v === "number" && Number.isFinite(v) ? Math.round(v) : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Math.round(Number(v)) : d;
const oneOf = <T extends string>(v: unknown, allowed: readonly T[], d: T): T => (allowed.includes(v as T) ? (v as T) : d);
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.trim() !== "") : []);

/** A list answer: an array (channel-api's), or `{items}`. Anything else is empty. */
export const listOf = <T>(body: unknown, map: (v: unknown) => T): T[] => (Array.isArray(body) ? body : Array.isArray(obj(body).items) ? (obj(body).items as unknown[]) : []).map(map);

export function outbreakFrom(v: unknown): Outbreak {
  const o = obj(v);
  const conditionId = str(o.conditionId, "not_sure");
  return {
    id: str(o.id),
    conditionId,
    name: str(o.name) || conditionId,
    factory: str(o.factory, "—") || "—",
    buyingCentre: str(o.buyingCentre, "—") || "—",
    farmers: Math.max(0, int(o.farmers)),
    firstAt: str(o.firstAt),
    lastAt: str(o.lastAt) || str(o.firstAt),
    status: oneOf<OutbreakStatus>(o.status, ["open", "confirmed", "closed"], "open"),
    rule: str(o.rule),
  };
}

const KINDS: CaseKind[] = ["handoff", "escalation", "visit", "quarantine"];
const OUTCOMES: Outcome[] = ["confident", "possible", "unsure", "notTea", "photoUnusable", "quarantine"];
const SHOTS: Shot[] = ["bush", "closeup", "underside"];

export function caseFrom(v: unknown): OfficerCase {
  const o = obj(v);
  const status = oneOf<CaseStatus>(o.status, ["open", "seen", "answered"], "open");
  return {
    id: str(o.id),
    diagnosisId: str(o.diagnosisId),
    kind: oneOf<CaseKind>(o.kind, KINDS, "escalation"),
    status,
    grower: strOrNull(o.grower),
    farmerName: strOrNull(o.farmerName),
    factory: strOrNull(o.factory),
    buyingCentre: strOrNull(o.buyingCentre),
    outcome: OUTCOMES.includes(o.outcome as Outcome) ? (o.outcome as Outcome) : null,
    // The crop doctor's view, its best guess first; only catalogue ids (an officer agrees with the first).
    conditionIds: strings(o.conditionIds).filter(isCondition),
    confidence: strOrNull(o.confidence),
    observedSigns: strings(o.observedSigns),
    photos: Math.max(0, int(o.photos)),
    shots: strings(o.shots).filter((s): s is Shot => SHOTS.includes(s as Shot)),
    createdAt: str(o.createdAt),
    farmerNote: strOrNull(o.farmerNote),
    reply:
      status === "answered"
        ? {
            agree: o.agree === true,
            conditionId: strOrNull(o.conditionId),
            note: strOrNull(o.note),
            officerName: strOrNull(o.officerName) ?? "Extension officer",
            answeredAt: strOrNull(o.answeredAt),
          }
        : null,
  };
}

export function policyFrom(v: unknown): Policy {
  const o = obj(v);
  return {
    id: str(o.id),
    grower: strOrNull(o.grower),
    productId: str(o.productId),
    status: oneOf<PolicyStatus>(o.status, ["pending", "active", "ended", "cancelled"], "pending"),
    start: str(o.start),
    end: str(o.end),
    sumInsuredCents: int(o.sumInsuredCents),
    premiumMonthlyCents: int(o.premiumMonthlyCents),
    createdAt: str(o.createdAt),
    simulated: o.simulated === true,
  };
}

export function claimFrom(v: unknown): Claim {
  const o = obj(v);
  const band = int(o.lossBand, 0);
  return {
    id: str(o.id),
    policyId: str(o.policyId),
    grower: strOrNull(o.grower),
    event: str(o.event, "hail") || "hail",
    on: str(o.on),
    status: oneOf(o.status, ["submitted", "approved", "rejected"] as const, "other"),
    lossBand: LOSS_BANDS.includes(band as LossBand) ? (band as LossBand) : null,
    maker: strOrNull(o.maker),
    photos: Math.max(0, int(o.photos)),
    createdAt: str(o.createdAt),
  };
}

export function payoutFrom(v: unknown): Payout {
  const o = obj(v);
  return {
    id: str(o.id),
    policyId: str(o.policyId),
    claimId: strOrNull(o.claimId),
    grower: strOrNull(o.grower),
    event: o.event === "hail" ? "hail" : "frost",
    amountCents: int(o.amountCents),
    status: oneOf<PayoutStatus>(o.status, ["pending", "paid", "failed"], "other"),
    // No maker would let anyone approve: an unknown maker reads as one nobody can match, never as "nobody".
    maker: str(o.maker) || "unknown",
    checker: strOrNull(o.checker),
    createdAt: str(o.createdAt),
    paidAt: strOrNull(o.paidAt),
    simulated: o.simulated === true,
  };
}

export function advanceFrom(v: unknown): Advance {
  const o = obj(v);
  const amount = int(o.amountCents);
  const fee = int(o.feeCents);
  return {
    id: str(o.id),
    grower: strOrNull(o.grower),
    kind: o.kind === "bonus" ? "bonus" : "leaf",
    amountCents: amount,
    feeCents: fee,
    repayCents: int(o.repayCents, amount + fee),
    repaidCents: int(o.repaidCents),
    status: oneOf<AdvanceStatus>(o.status, ["pending", "active", "repaid", "arrears"], "pending"),
    payDay: str(o.payDay),
    createdAt: str(o.createdAt),
    simulated: o.simulated === true,
  };
}

export function collectionFrom(v: unknown): Collection {
  const o = obj(v);
  const wanted = int(o.wantedCents);
  const amount = int(o.amountCents);
  return {
    id: str(o.id),
    grower: strOrNull(o.grower),
    obligation: o.obligation === "premium" ? "premium" : "advanceRepay",
    creditRef: str(o.creditRef),
    creditNetCents: int(o.creditNetCents),
    wantedCents: wanted,
    amountCents: amount,
    shortfallCents: int(o.shortfallCents, Math.max(0, wanted - amount)),
    status: str(o.status),
    at: str(o.at),
    obligationRefId: strOrNull(o.obligationRefId),
  };
}

/* ---------- refusals ---------- */

const NOT_CONFIGURED = "The farm service is not connected to this back office yet. Whoever runs the server needs to install the farm gateway (deploy/README.md, \"Farm staff API\").";
const UNREACHABLE = "The farm service could not be reached. It may be restarting; try again in a minute.";
const UNCONFIRMED = "The farm service did not confirm this. Refresh the list to see whether it went through before trying again.";

/**
 * A failed answer -> a FarmError. `json` is the parsed body, or undefined when
 * it was not JSON (an HTML page means no gateway answered: the SPA's own
 * index.html, or nginx's error page). `write` is true for a POST: a 5xx with no
 * farm envelope there may still have taken effect (CONTRACT §0).
 */
export function farmErrorFrom(status: number, json: unknown, write = false): FarmError {
  const o = obj(json);
  const isJson = json !== undefined && json !== null && typeof json === "object";
  const code = strOrNull(o.code);
  const message = strOrNull(o.message) ?? strOrNull(o.detail);

  if (status >= 200 && status < 300) return new FarmError("notConfigured", NOT_CONFIGURED, status, code);
  if (code === "farmNotConfigured") return new FarmError("notConfigured", message ?? NOT_CONFIGURED, status, code);
  // signedOut is JSON from the gateway or channel-api. channel-api's 401 with an empty body refused the gateway's token.
  if (status === 401 && code === "signedOut") return new FarmError("signedOut", "Your back-office session has ended. Sign out, sign in again and retry.", status, code);
  // Who may do what is channel-api's to say (the member's engine session and staff record): its own words, no codes.
  if (code === "notStaff") return new FarmError("notStaff", "You are signed in, but your back office access is not active, so the farm pages are closed to you. Ask an administrator to check your account on Users & roles.", status, code);
  if (code === "notAllowed" && status === 403) return new FarmError("request", "Your roles do not allow this. Nothing was done. An administrator can change your roles on Users & roles.", status, code);
  if (code === "actorMismatch") return new FarmError("request", "This can only be done in your own name, as the signed-in staff member. Nothing was done. Reload the page and try again.", status, code);
  if (code === "staffCheckUnavailable") return new FarmError("unreachable", "The back office cannot check who you are right now (the sign-in service or the staff directory is not answering). Nothing was done; try again in a minute.", status, code);
  if (code === "farmUnavailable") return new FarmError("unreachable", write ? UNCONFIRMED : UNREACHABLE, status, code);
  if (code === "tooLarge") return new FarmError("request", "That was too long to send. Shorten the note and try again.", status, code);
  if (status === 401 || (status === 403 && !code)) {
    return new FarmError("refused", "The farm service did not accept this back office's service key. Whoever runs the server needs to re-run the back-office provisioning.", status, code);
  }
  if (status === 404) {
    if (code === "featureOff") return new FarmError("featureOff", message ?? "Farm features are switched off on the farm service.", status, code);
    if (!isJson) return new FarmError("notConfigured", NOT_CONFIGURED, status, code);
    if (code === "notFound") return new FarmError("notFound", message ?? "That record no longer exists. Refresh the list.", status, code);
    if (code === "notFarmCall" || code === "notAllowed") return new FarmError("request", "The farm gateway does not allow this request.", status, code);
    // Spring's own 404 (no code): this channel-api has no farm staff API.
    return new FarmError("featureOff", "The farm service here has no staff API for farm features yet.", status, code);
  }
  if (status >= 500 || status === 0) {
    // A definite refusal carries a farm code; anything else may have taken effect on a write.
    if (code) return new FarmError("request", message ?? `The farm service answered ${status}.`, status, code);
    return new FarmError("unreachable", write ? UNCONFIRMED : UNREACHABLE, status, null);
  }
  if (code === "makerChecker") return new FarmError("request", "You made this payout, so a second person has to approve it. Nothing was paid.", status, code);
  // Staff never read "simulated": until an insurer signs, the partner is "not live" here.
  if (code === "coverClosed") return new FarmError("request", "The partner insurer is not live on this server yet, so nothing was paid.", status, code);
  if (message && /simulat/i.test(message)) return new FarmError("request", "The partner is not live on this server yet, so nothing was done.", status, code);
  if (status === 409 && !message) return new FarmError("request", "Someone has already acted on this. Refresh the list.", status, code ?? "conflict");
  return new FarmError("request", message ?? `The farm service refused this (${status}).`, status, code);
}

export { NOT_CONFIGURED, UNREACHABLE, UNCONFIRMED };
