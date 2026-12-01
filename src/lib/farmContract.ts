/* The farm staff API (ktda docs/nawiri-farm-features/CONTRACT.md §10):
 * channel-api's /api/backoffice/farm/**, reached through this back office's
 * own gateway at /admin/farm/* (deploy/nginx/ktda-bo-admin.conf), which adds
 * channel-api's farm staff token server-side and passes the session on as
 * X-Staff-Cookie. The browser never holds that token.
 *
 * `Raw*` are the answers exactly as channel-api's FarmViews records name
 * their fields; farmMappers.ts turns them into the shapes the pages read.
 * Money is integer cents (KES). Pure: e2e/farm-mappers.spec.ts runs it. */

import type { Tone } from "./tokenConsole/format";

/* ---------- raw answers (FarmViews.java) ---------- */

export type RawOutbreak = { id: string; conditionId: string; name: string; factory: string; buyingCentre: string; farmers: number; firstAt: string; lastAt: string; status: string; rule: string };
export type RawCase = {
  id: string; diagnosisId: string; kind: string; status: string; grower: string | null; farmerName: string | null; factory: string | null;
  buyingCentre: string | null; outcome: string | null; conditionIds: string[]; confidence: string | null; observedSigns: string[]; photos: number;
  createdAt: string; agree: boolean | null; conditionId: string | null; note: string | null; answeredAt: string | null; officerName: string | null;
  farmerNote: string | null; shots: string[];
};
export type RawPolicy = { id: string; grower: string | null; productId: string; status: string; start: string; end: string; sumInsuredCents: number; premiumMonthlyCents: number; createdAt: string; simulated: boolean };
export type RawClaim = { id: string; policyId: string; grower: string | null; event: string; on: string; status: string; lossBand: number | null; maker: string | null; photos: number; createdAt: string };
export type RawPayout = { id: string; policyId: string; claimId: string | null; grower: string | null; event: string; amountCents: number; status: string; maker: string; checker: string | null; createdAt: string; paidAt: string | null; simulated: boolean };
export type RawAdvance = { id: string; grower: string | null; kind: string; amountCents: number; feeCents: number; repayCents: number; repaidCents: number; status: string; payDay: string; createdAt: string; simulated: boolean };
export type RawCollection = { id: string; grower: string | null; obligation: string; creditRef: string; creditNetCents: number; wantedCents: number; amountCents: number; shortfallCents: number; status: string; at: string; obligationRefId: string | null };

/* ---------- what the pages read ---------- */

export type OutbreakStatus = "open" | "confirmed" | "closed";
export type Outbreak = { id: string; conditionId: string; name: string; factory: string; buyingCentre: string; farmers: number; firstAt: string; lastAt: string; status: OutbreakStatus; rule: string };

export type CaseKind = "handoff" | "escalation" | "visit" | "quarantine";
export type CaseStatus = "open" | "seen" | "answered";
export type Shot = "bush" | "closeup" | "underside";
export type Outcome = "confident" | "possible" | "unsure" | "notTea" | "photoUnusable" | "quarantine";
export type CaseReply = { agree: boolean; conditionId: string | null; note: string | null; officerName: string; answeredAt: string | null };
export type OfficerCase = {
  id: string; diagnosisId: string; kind: CaseKind; status: CaseStatus; grower: string | null; farmerName: string | null; factory: string | null;
  buyingCentre: string | null; outcome: Outcome | null; conditionIds: string[]; confidence: string | null; observedSigns: string[];
  /** How many photos the check has; `shots` names them in upload order where the farmer said. */
  photos: number; shots: Shot[]; createdAt: string; farmerNote: string | null; reply: CaseReply | null;
};

export type PolicyStatus = "pending" | "active" | "ended" | "cancelled";
export type Policy = { id: string; grower: string | null; productId: string; status: PolicyStatus; start: string; end: string; sumInsuredCents: number; premiumMonthlyCents: number; createdAt: string; simulated: boolean };

export type LossBand = 25 | 50 | 75;
export const LOSS_BANDS: readonly LossBand[] = [25, 50, 75];
/** "other": a status this page does not know; shown, never decided. */
export type ClaimStatus = "submitted" | "approved" | "rejected" | "other";
export type Claim = { id: string; policyId: string; grower: string | null; event: string; on: string; status: ClaimStatus; lossBand: LossBand | null; maker: string | null; photos: number; createdAt: string };

/** "other": a status this page does not know; shown, never approved. */
export type PayoutStatus = "pending" | "paid" | "failed" | "other";
export type Payout = {
  id: string; policyId: string; claimId: string | null; grower: string | null; event: "frost" | "hail"; amountCents: number; status: PayoutStatus;
  maker: string; checker: string | null; createdAt: string; paidAt: string | null; simulated: boolean;
};
/** The frost index job makes its own payouts (OPERATIONS.md §7). */
export const INDEX_MAKER = "frost-index";

export type AdvanceKind = "leaf" | "bonus";
export type AdvanceStatus = "pending" | "active" | "repaid" | "arrears";
export type Advance = { id: string; grower: string | null; kind: AdvanceKind; amountCents: number; feeCents: number; repayCents: number; repaidCents: number; status: AdvanceStatus; payDay: string; createdAt: string; simulated: boolean };

export type Obligation = "premium" | "advanceRepay";
export type Collection = {
  id: string; grower: string | null; obligation: Obligation; creditRef: string; creditNetCents: number; wantedCents: number; amountCents: number;
  shortfallCents: number; status: string; at: string; obligationRefId: string | null;
};

/* ---------- payout states staff act on ---------- */

/** Waiting for a checker: pending with no checker yet, or failed (approved
 *  again to retry). A pending payout that has a checker is being paid. */
export const awaitingChecker = (p: Payout) => (p.status === "pending" && !p.checker) || p.status === "failed";
export const beingPaid = (p: Payout) => p.status === "pending" && !!p.checker;

/** Two people for every payout: who may not approve this one. Compared the
 *  way channel-api compares (case-insensitive). Null when `me` may. */
export function checkerBlock(p: Payout, me: string | null | undefined): string | null {
  if (!me) return "Sign in again: the checker is the signed-in staff member.";
  if (p.maker.toLowerCase() === me.toLowerCase()) return "You made this payout, so a second person has to approve it.";
  return null;
}

/* ---------- the catalogue (channel-api ktda/farm/catalogue.json ids) ---------- */

export type ConditionGroup = "Normal" | "Disease" | "Pest" | "Weather" | "Nutrient" | "Chemical" | "Outcome";
export const CONDITIONS: readonly { id: string; name: string; group: ConditionGroup }[] = [
  { id: "healthy", name: "Healthy tea", group: "Normal" },
  { id: "normal_pruned", name: "Recently pruned or skiffed", group: "Normal" },
  { id: "armillaria_root_rot", name: "Armillaria root rot", group: "Disease" },
  { id: "hypoxylon_wood_rot", name: "Hypoxylon wood rot", group: "Disease" },
  { id: "stem_canker", name: "Stem canker", group: "Disease" },
  { id: "leaf_blight_grey", name: "Grey blight or leaf blight", group: "Disease" },
  { id: "algal_leaf_spot", name: "Red rust or algal leaf spot", group: "Disease" },
  { id: "suspected_blister_blight", name: "Suspected blister blight (exotic)", group: "Disease" },
  { id: "mites", name: "Tea mites", group: "Pest" },
  { id: "thrips", name: "Tea thrips", group: "Pest" },
  { id: "helopeltis", name: "Tea mosquito bug", group: "Pest" },
  { id: "termites", name: "Termites", group: "Pest" },
  { id: "nematodes_suspected", name: "Possible root nematodes", group: "Pest" },
  { id: "aphids_weevils", name: "Aphids or weevils", group: "Pest" },
  { id: "frost_damage", name: "Frost damage", group: "Weather" },
  { id: "hail_damage", name: "Hail damage", group: "Weather" },
  { id: "drought_stress", name: "Drought stress", group: "Weather" },
  { id: "def_nitrogen", name: "Nitrogen deficiency", group: "Nutrient" },
  { id: "def_potassium", name: "Potassium deficiency", group: "Nutrient" },
  { id: "def_magnesium", name: "Magnesium deficiency", group: "Nutrient" },
  { id: "def_zinc", name: "Zinc deficiency", group: "Nutrient" },
  { id: "def_sulphur", name: "Sulphur deficiency (tea yellows)", group: "Nutrient" },
  { id: "def_phosphorus", name: "Phosphorus deficiency", group: "Nutrient" },
  { id: "high_ph_site", name: "Soil not acid enough (old homestead site)", group: "Nutrient" },
  { id: "herbicide_damage", name: "Weedkiller damage", group: "Chemical" },
  { id: "not_sure", name: "Not sure", group: "Outcome" },
  { id: "not_tea", name: "Not a tea plant", group: "Outcome" },
  { id: "photo_unusable", name: "Photo unusable", group: "Outcome" },
];
export const conditionName = (id: string | null | undefined) => (id ? CONDITIONS.find((c) => c.id === id)?.name ?? id : "—");
export const isCondition = (id: unknown): id is string => typeof id === "string" && CONDITIONS.some((c) => c.id === id);
export const isQuarantine = (conditionId: string | null | undefined) => conditionId === "suspected_blister_blight";

/* ---------- words staff see ---------- */

type Meta = { label: string; tone: Tone };
export const OUTBREAK_STATUS: Record<OutbreakStatus, Meta> = {
  open: { label: "Unconfirmed", tone: "warning" },
  confirmed: { label: "Confirmed", tone: "danger" },
  closed: { label: "Closed", tone: "neutral" },
};
export const CASE_STATUS: Record<CaseStatus, Meta> = {
  open: { label: "Waiting for an officer", tone: "warning" },
  seen: { label: "Seen, not answered", tone: "info" },
  answered: { label: "Answered", tone: "success" },
};
export const CASE_KIND: Record<CaseKind, string> = { handoff: "Sent by the farmer", escalation: "Escalated by the rules", visit: "Visit requested by the rules", quarantine: "Quarantine suspect" };
export const OUTCOME_LABEL: Record<Outcome, string> = { confident: "Very likely", possible: "One of two", unsure: "Not sure", notTea: "Not tea", photoUnusable: "Photo unusable", quarantine: "Quarantine suspect" };
export const SHOT_LABEL: Record<Shot | "damage" | "photo", string> = { bush: "Whole bush", closeup: "Close-up", underside: "Underside", damage: "Hail damage", photo: "Photo" };
export const POLICY_STATUS: Record<PolicyStatus, Meta> = { pending: { label: "Starting", tone: "info" }, active: { label: "Active", tone: "success" }, ended: { label: "Ended", tone: "neutral" }, cancelled: { label: "Cancelled", tone: "neutral" } };
export const CLAIM_STATUS: Record<ClaimStatus, Meta> = { submitted: { label: "Waiting for a decision", tone: "warning" }, approved: { label: "Approved", tone: "success" }, rejected: { label: "Rejected", tone: "danger" }, other: { label: "Status not recognised", tone: "neutral" } };
export const PAYOUT_STATUS: Record<PayoutStatus, Meta> = { pending: { label: "Waiting for a checker", tone: "warning" }, paid: { label: "Paid to the wallet", tone: "success" }, failed: { label: "Payment refused", tone: "danger" }, other: { label: "Status not recognised", tone: "neutral" } };
export const ADVANCE_STATUS: Record<AdvanceStatus, Meta> = { pending: { label: "Being paid out", tone: "info" }, active: { label: "Active", tone: "accent" }, repaid: { label: "Repaid", tone: "success" }, arrears: { label: "In arrears", tone: "danger" } };
export const ADVANCE_KIND: Record<AdvanceKind, string> = { leaf: "Leaf advance", bonus: "Bonus advance" };
export const OBLIGATION_LABEL: Record<Obligation, string> = { premium: "Cover premium", advanceRepay: "Advance repayment" };
export const PRODUCT_LABEL: Record<string, string> = { "frost-hail": "Frost and hail cover" };
export const productName = (id: string) => PRODUCT_LABEL[id] ?? (id.startsWith("frost-hail") ? "Frost and hail cover" : id);

/** Partners staff see until a licensed one signs (PLAN §4.3). Never "Simulated". */
export const PARTNER_INSURER = "Partner insurer";
export const PARTNER_LENDER = "Partner lender";
export const NOT_YET_SIGNED = "Not yet signed";

/** The farmer always keeps at least a third of every tea credit (CONTRACT §8). */
export const floorCents = (netCreditCents: number) => Math.ceil(netCreditCents / 3);

/** "frost-index" → "Frost index (automatic)"; the signed-in member → "You". */
export function staffName(who: string | null | undefined, me?: string | null): string {
  if (!who) return "—";
  if (who === INDEX_MAKER) return "Frost index (automatic)";
  if (me && who.toLowerCase() === me.toLowerCase()) return "You";
  return who.replace(/^staff:/, "");
}

/* ---------- errors ---------- */

/** Why a farm call failed, for the page to choose what to show.
 *  - notConfigured: no gateway answered as the farm API (an HTML page, or the
 *    gateway/dev proxy saying it has no target or token);
 *  - unreachable: the network, or channel-api down behind the gateway;
 *  - featureOff: channel-api has the farm features switched off;
 *  - signedOut: no live back-office session (the gateway or channel-api);
 *  - notStaff: signed in, but not an active member of this back office's staff;
 *  - refused: channel-api did not accept the gateway's farm staff token;
 *  - anything else is channel-api's own `code` (makerChecker, conflict, …). */
export type FarmErrorKind = "notConfigured" | "unreachable" | "featureOff" | "signedOut" | "notStaff" | "refused" | "notFound" | "request";

export class FarmError extends Error {
  readonly kind: FarmErrorKind;
  readonly status: number;
  /** channel-api's `code` (or the gateway's), when it sent one. */
  readonly code: string | null;
  constructor(kind: FarmErrorKind, message: string, status = 0, code: string | null = null) {
    super(message);
    this.name = "FarmError";
    this.kind = kind;
    this.status = status;
    this.code = code;
  }
}

/** The four that mean the whole Farm section is out, not one record. */
export const sectionDown = (e: unknown): e is FarmError =>
  e instanceof FarmError && (e.kind === "notConfigured" || e.kind === "unreachable" || e.kind === "featureOff" || e.kind === "signedOut" || e.kind === "notStaff" || e.kind === "refused");
