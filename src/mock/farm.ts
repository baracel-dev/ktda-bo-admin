/* The Farm section's in-browser demo (VITE_FARM_BASE=mock): channel-api's
 * staff farm API (CONTRACT.md §10) answered from memory, with the same JSON
 * field names and the same refusals (409 conflict, 400 validation, 422
 * makerChecker, 404 notFound), so the pages and mappers run exactly as they
 * do live. Starts over on a reload. Names, growers and factories are
 * invented. */

import type { RawAdvance, RawCase, RawClaim, RawCollection, RawOutbreak, RawPayout, RawPolicy } from "../lib/farmContract";
import { FarmError, isCondition } from "../lib/farmContract";

type Answer = { status: number; json: unknown };

const DAY = 86_400_000;
const at = (daysAgo: number, hours = 0) => new Date(Date.now() - daysAgo * DAY - hours * 3_600_000).toISOString();
const on = (daysFromToday: number) => new Date(Date.now() + daysFromToday * DAY).toISOString().slice(0, 10);
let seq = 0;
const uuid = (prefix: string) => {
  seq += 1;
  const n = ((seq * 2654435761) >>> 0).toString(16).padStart(8, "0");
  return `${prefix}${n.slice(0, 6)}-${n.slice(6, 8)}a1-4b2c-9d3e-${(seq * 7919).toString(16).padStart(12, "0")}`;
};

const MAKER = "grace.wambui@baracel.ae";
const CHECKER = "peter.otieno@baracel.ae";

type Db = { outbreaks: RawOutbreak[]; cases: RawCase[]; policies: RawPolicy[]; claims: RawClaim[]; payouts: RawPayout[]; advances: RawAdvance[]; collections: RawCollection[] };

function seed(): Db {
  const outbreaks: RawOutbreak[] = [
    { id: uuid("0b"), conditionId: "suspected_blister_blight", name: "Suspected blister blight (exotic)", factory: "Ragati", buyingCentre: "Kianjokoma", farmers: 1, firstAt: at(0, 3), lastAt: at(0, 3), status: "open",
      rule: "Quarantine pest: one report at medium confidence or above alerts the factory officer and agronomy at once. Never shown on the farmer map." },
    { id: uuid("0b"), conditionId: "helopeltis", name: "Tea mosquito bug", factory: "Gitugi", buyingCentre: "Kiambogo", farmers: 4, firstAt: at(9, 4), lastAt: at(0, 20), status: "open",
      rule: "4 different farmers reported it at the same buying centre within 14 days (the rule needs 3)." },
    { id: uuid("0b"), conditionId: "mites", name: "Tea mites", factory: "Litein", buyingCentre: "Kapkatet", farmers: 3, firstAt: at(17, 2), lastAt: at(2, 6), status: "open",
      rule: "3 different farmers within 3 km in 21 days, during a dry spell of 24 days." },
    { id: uuid("0b"), conditionId: "hail_damage", name: "Hail damage", factory: "Kapset", buyingCentre: "Sigor", farmers: 5, firstAt: at(6, 7), lastAt: at(5, 1), status: "confirmed",
      rule: "5 different farmers within 2 km in 48 hours: a weather event, and the evidence for hail claims." },
    { id: uuid("0b"), conditionId: "thrips", name: "Tea thrips", factory: "Kiamokama", buyingCentre: "Nyansiongo", farmers: 3, firstAt: at(31, 3), lastAt: at(24, 5), status: "closed",
      rule: "3 different farmers within 3 km in 21 days." },
  ];
  const kase = (over: Partial<RawCase>): RawCase => ({
    id: uuid("ca"), diagnosisId: uuid("d1"), kind: "handoff", status: "open", grower: null, farmerName: null, factory: null, buyingCentre: null, outcome: "confident",
    conditionIds: [], confidence: "high", observedSigns: [], photos: 3, createdAt: at(0, 5), agree: null, conditionId: null, note: null, answeredAt: null, officerName: null,
    farmerNote: null, shots: ["bush", "closeup", "underside"], ...over,
  });
  const cases: RawCase[] = [
    kase({ kind: "quarantine", grower: "KG-011842", farmerName: "Wanjiru Kamau", factory: "Ragati", buyingCentre: "Kianjokoma", outcome: "quarantine", conditionIds: ["suspected_blister_blight"], confidence: "medium",
      observedSigns: ["Pale, see-through spots on young leaves", "White powder on the underside of the spots"], createdAt: at(0, 3), farmerNote: "Started after the long mist last week." }),
    kase({ kind: "handoff", grower: "GT-004417", farmerName: "Joseph Mwangi", factory: "Gitugi", buyingCentre: "Kiambogo", outcome: "confident", conditionIds: ["helopeltis"],
      observedSigns: ["Brown-red spots on young shoots", "Curled, dried shoot tips"], createdAt: at(0, 20) }),
    kase({ kind: "escalation", status: "seen", grower: "LT-020931", farmerName: "Esther Chebet", factory: "Litein", buyingCentre: "Kapkatet", outcome: "possible", conditionIds: ["def_sulphur", "def_nitrogen"], confidence: "medium",
      observedSigns: ["Young leaves pale yellow all over", "Veins as pale as the leaf"], photos: 2, shots: ["bush", "closeup"], createdAt: at(1, 2), farmerNote: "Only on the lower part of the farm." }),
    kase({ kind: "handoff", status: "answered", grower: "KP-007265", farmerName: "Daniel Kiprotich", factory: "Kapset", buyingCentre: "Sigor", outcome: "unsure", conditionIds: [], confidence: "low",
      observedSigns: ["Torn leaves across the bush"], photos: 2, shots: ["bush", "closeup"], createdAt: at(4, 1), agree: false, conditionId: "hail_damage",
      note: "This is hail from Tuesday's storm, not a disease. Pluck as normal; the bush will recover. Your cover may pay: claim it in the app.", answeredAt: at(3, 6), officerName: "Mary Njeri" }),
  ];
  const sum = 4_800_000;
  const policy = (grower: string, status: string, start: number, over: Partial<RawPolicy> = {}): RawPolicy => ({
    id: uuid("90"), grower, productId: "frost-hail-2026", status, start: on(start), end: on(start + 365), sumInsuredCents: sum, premiumMonthlyCents: 36_000, createdAt: at(-start + 2), simulated: true, ...over,
  });
  const policies: RawPolicy[] = [
    policy("KP-007265", "active", -40),
    policy("KP-003118", "active", -38),
    policy("GT-004417", "active", -21, { sumInsuredCents: 6_200_000, premiumMonthlyCents: 46_500 }),
    policy("RG-015503", "pending", 3, { sumInsuredCents: 3_600_000, premiumMonthlyCents: 27_000 }),
    policy("KM-009871", "ended", -400, { sumInsuredCents: 4_000_000, premiumMonthlyCents: 30_000 }),
  ];
  const claims: RawClaim[] = [
    { id: uuid("c1"), policyId: policies[0].id, grower: "KP-007265", event: "hail", on: on(-6), status: "submitted", lossBand: null, maker: null, photos: 3, createdAt: at(5, 3) },
    { id: uuid("c1"), policyId: policies[1].id, grower: "KP-003118", event: "hail", on: on(-6), status: "submitted", lossBand: null, maker: null, photos: 2, createdAt: at(4, 8) },
    { id: uuid("c1"), policyId: policies[2].id, grower: "GT-004417", event: "hail", on: on(-19), status: "approved", lossBand: 50, maker: MAKER, photos: 3, createdAt: at(18) },
    { id: uuid("c1"), policyId: policies[2].id, grower: "GT-004417", event: "hail", on: on(-30), status: "rejected", lossBand: null, maker: MAKER, photos: 1, createdAt: at(29) },
  ];
  const payout = (over: Partial<RawPayout>): RawPayout => ({
    id: uuid("70"), policyId: policies[0].id, claimId: null, grower: "KP-007265", event: "frost", amountCents: 1_200_000, status: "pending", maker: "frost-index", checker: null,
    createdAt: at(1, 4), paidAt: null, simulated: true, ...over,
  });
  const payouts: RawPayout[] = [
    payout({ policyId: policies[2].id, claimId: claims[2].id, grower: "GT-004417", event: "hail", amountCents: 3_100_000, maker: MAKER, createdAt: at(17, 2) }),
    payout({}),
    payout({ policyId: policies[1].id, grower: "KP-003118", amountCents: 1_200_000, createdAt: at(1, 4) }),
    payout({ policyId: policies[4].id, grower: "KM-009871", status: "paid", checker: CHECKER, createdAt: at(60), paidAt: at(59, 20), amountCents: 1_000_000 }),
    payout({ policyId: policies[1].id, grower: "KP-003118", event: "hail", status: "failed", maker: MAKER, checker: CHECKER, amountCents: 1_200_000, createdAt: at(9), claimId: null }),
  ];
  const adv = (grower: string, kind: string, amount: number, status: string, repaid: number, days: number, payDay: number): RawAdvance => {
    const fee = Math.round(amount * 0.03);
    return { id: uuid("ad"), grower, kind, amountCents: amount, feeCents: fee, repayCents: amount + fee, repaidCents: repaid, status, payDay: on(payDay), createdAt: at(days), simulated: true };
  };
  const advances: RawAdvance[] = [
    adv("KG-011842", "leaf", 500_000, "active", 0, 3, 2),
    adv("GT-004417", "leaf", 1_500_000, "pending", 0, 0, 3),
    adv("LT-020931", "bonus", 3_000_000, "arrears", 2_060_000, 41, -10),
    adv("KP-007265", "leaf", 800_000, "repaid", 824_000, 70, -40),
    adv("RG-015503", "leaf", 1_200_000, "arrears", 500_000, 35, -5),
  ];
  const coll = (grower: string, obligation: string, ref: string | null, net: number, wanted: number, amount: number, days: number): RawCollection => ({
    id: uuid("cl"), grower, obligation, creditRef: `TEA-${on(-days).replace(/-/g, "")}-${grower.slice(-4)}`, creditNetCents: net, wantedCents: wanted, amountCents: amount,
    shortfallCents: Math.max(0, wanted - amount), status: wanted > amount ? "short" : "collected", at: at(days), obligationRefId: ref,
  });
  const collections: RawCollection[] = [
    coll("LT-020931", "advanceRepay", advances[2].id, 3_090_000, 3_090_000, 2_060_000, 10),
    coll("RG-015503", "advanceRepay", advances[4].id, 750_000, 1_236_000, 500_000, 5),
    coll("RG-015503", "premium", policies[3].id, 750_000, 27_000, 0, 5),
    coll("KP-007265", "advanceRepay", advances[3].id, 6_420_000, 824_000, 824_000, 40),
  ];
  return { outbreaks, cases, policies, claims, payouts, advances, collections };
}

let db: Db | null = null;
const data = () => (db ??= seed());

const ok = (json: unknown): Answer => ({ status: 200, json });
const refuse = (status: number, code: string, message: string): Answer => ({
  status, json: { timestamp: new Date().toISOString(), status, error: status === 409 ? "Conflict" : status === 404 ? "Not Found" : status === 422 ? "Unprocessable Entity" : "Bad Request", message, code },
});
const obj = (v: unknown) => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
const person = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const pause = () => new Promise((r) => setTimeout(r, 220));

export async function farmMockCall(method: "GET" | "POST", path: string, body?: unknown): Promise<Answer> {
  await pause();
  const d = data();
  const url = new URL(path, "http://farm.local");
  const p = url.pathname;
  const status = url.searchParams.get("status");
  const b = obj(body);
  let m: RegExpMatchArray | null;

  if (method === "GET") {
    if (p === "/outbreaks") return ok(d.outbreaks.filter((o) => o.status === (status ?? o.status)));
    if (p === "/cases") return ok(d.cases);
    if (p === "/cover/policies") return ok(d.policies);
    if (p === "/cover/claims") return ok(d.claims);
    if (p === "/payouts") return ok(d.payouts.filter((x) => x.status === (status || "pending")));
    if (p === "/advances") return ok(d.advances.filter((a) => !status || a.status === status));
    if (p === "/collections") return ok(d.collections.filter((c) => status !== "arrears" || c.shortfallCents > 0));
    return refuse(404, "notFarmCall", "Not a farm staff path");
  }

  if ((m = p.match(/^\/outbreaks\/([^/]+)\/(confirm|close)$/))) {
    const o = d.outbreaks.find((x) => x.id === decodeURIComponent(m![1]));
    if (!o) return refuse(404, "notFound", "Outbreak not found");
    if (m[2] === "confirm") {
      if (o.status !== "open") return refuse(409, "conflict", "Only an open outbreak can be confirmed");
      o.status = "confirmed";
    } else {
      if (o.status === "closed") return refuse(409, "conflict", "This outbreak is already closed");
      o.status = "closed";
    }
    return ok(o);
  }
  if ((m = p.match(/^\/cases\/([^/]+)\/reply$/))) {
    if (typeof b.agree !== "boolean") return refuse(400, "validation", "agree is required");
    const cid = typeof b.conditionId === "string" ? b.conditionId : "";
    if (cid && !isCondition(cid)) return refuse(400, "validation", "conditionId must be a catalogue id");
    if (!b.agree && !cid) return refuse(400, "validation", "Name the condition when you do not agree");
    const c = d.cases.find((x) => x.id === decodeURIComponent(m![1]));
    if (!c) return refuse(404, "notFound", "Case not found");
    if (c.status === "answered") return refuse(409, "conflict", "This case has already been answered");
    Object.assign(c, { status: "answered", agree: b.agree, conditionId: cid || null, note: typeof b.note === "string" ? b.note.slice(0, 600) : null, answeredAt: new Date().toISOString(), officerName: person(b.officerName) || "Extension officer" });
    return ok(c);
  }
  if ((m = p.match(/^\/cover\/claims\/([^/]+)\/decide$/))) {
    if (typeof b.approve !== "boolean") return refuse(400, "validation", "approve is required");
    const maker = person(b.maker);
    if (!maker) return refuse(400, "validation", "maker is required");
    if (b.approve && ![25, 50, 75].includes(b.lossBand as number)) return refuse(400, "validation", "lossBand must be 25, 50 or 75");
    const c = d.claims.find((x) => x.id === decodeURIComponent(m![1]));
    if (!c) return refuse(404, "notFound", "Claim not found");
    if (c.status !== "submitted") return refuse(409, "conflict", "This claim has already been decided");
    Object.assign(c, { status: b.approve ? "approved" : "rejected", lossBand: b.approve ? b.lossBand : null, maker });
    if (b.approve) {
      const pol = d.policies.find((x) => x.id === c.policyId);
      d.payouts.unshift({ id: uuid("70"), policyId: c.policyId, claimId: c.id, grower: c.grower, event: "hail", amountCents: Math.floor(((pol?.sumInsuredCents ?? 0) * (b.lossBand as number)) / 100),
        status: "pending", maker, checker: null, createdAt: new Date().toISOString(), paidAt: null, simulated: true });
    }
    return ok(c);
  }
  if ((m = p.match(/^\/payouts\/([^/]+)\/approve$/))) {
    const checker = person(b.checker);
    if (!checker) return refuse(400, "validation", "checker is required");
    const x = d.payouts.find((y) => y.id === decodeURIComponent(m![1]));
    if (!x) return refuse(404, "notFound", "Payout not found");
    const retry = x.status === "failed";
    if (!retry && (x.status !== "pending" || x.checker)) return refuse(409, "conflict", "This payout is not waiting for approval");
    if (checker.toLowerCase() === x.maker.toLowerCase()) return refuse(422, "makerChecker", "The checker cannot be the person who made this payout");
    Object.assign(x, { status: "paid", checker, paidAt: new Date().toISOString() });
    return ok(x);
  }
  return refuse(404, "notFarmCall", "Not a farm staff path");
}

/** A leaf as an SVG path: a pointed oval with a midrib, at (x, y), turned by r degrees. */
const leaf = (x: number, y: number, r: number, s: number, fill: string, vein: string, spots = "") =>
  `<g transform="translate(${x} ${y}) rotate(${r}) scale(${s})"><path d="M0 -30 C 18 -18 18 18 0 30 C -18 18 -18 -18 0 -30 Z" fill="${fill}"/><path d="M0 -28 L0 28" stroke="${vein}" stroke-width="1.6" fill="none"/>${spots}</g>`;

/** A drawn demo photo (no network): a tea bush, a close-up, a leaf underside or hail-torn leaves. */
function demoPhoto(shot: string, index: number): string {
  const turn = (index * 37) % 60;
  let body: string;
  if (shot === "bush") {
    const leaves = Array.from({ length: 18 }, (_, i) => leaf(20 + ((i * 53 + index * 11) % 160), 40 + ((i * 29) % 110), (i * 41 + turn) % 180, 0.55 + (i % 3) * 0.1, i % 2 ? "#3f7d3a" : "#2f6b2f", "#a9cf8f")).join("");
    body = `<rect width="200" height="200" fill="#5b4632"/><ellipse cx="100" cy="110" rx="96" ry="72" fill="#244f24"/>${leaves}`;
  } else if (shot === "closeup") {
    const spots = [[-5, -8], [6, 4], [-3, 14]].map(([a, b]) => `<circle cx="${a}" cy="${b}" r="3.4" fill="#7a3b1c" opacity=".85"/>`).join("");
    body = `<rect width="200" height="200" fill="#1f3d1f"/>${leaf(100, 100, turn - 20, 2.4, "#4f8f42", "#c4e0a8", spots)}${leaf(40, 170, 40, 1, "#2d5f2a", "#9cc283")}`;
  } else if (shot === "underside") {
    const mites = Array.from({ length: 9 }, (_, i) => `<circle cx="${-8 + ((i * 7) % 16)}" cy="${-18 + i * 4.5}" r="1.3" fill="#b3261e"/>`).join("");
    body = `<rect width="200" height="200" fill="#2a3b25"/>${leaf(100, 100, turn + 10, 2.5, "#9fbf7a", "#e3efd2", mites)}`;
  } else {
    const holes = Array.from({ length: 6 }, (_, i) => `<circle cx="${-9 + ((i * 11) % 18)}" cy="${-20 + i * 8}" r="${2 + (i % 2)}" fill="#3b2a1d"/>`).join("");
    const torn = Array.from({ length: 7 }, (_, i) => leaf(30 + ((i * 47 + index * 13) % 140), 40 + ((i * 31) % 120), (i * 67 + turn) % 180, 0.9, "#567d3c", "#b9d39a", holes)).join("");
    body = `<rect width="200" height="200" fill="#4a3a2a"/>${torn}${Array.from({ length: 14 }, (_, i) => `<circle cx="${(i * 61) % 200}" cy="${(i * 43 + 17) % 200}" r="2.2" fill="#e8eef0" opacity=".9"/>`).join("")}`;
  }
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200">${body}</svg>`)}`;
}

export async function farmMockPhoto(owner: "case" | "claim", ownerId: string, index: number): Promise<string> {
  await pause();
  const d = data();
  if (owner === "case") {
    const c = d.cases.find((x) => x.id === ownerId);
    if (!c || index < 0 || index >= c.photos) throw new FarmError("notFound", "This photo is no longer available.", 404, "notFound");
    return demoPhoto(c.shots[index] ?? "closeup", index);
  }
  const c = d.claims.find((x) => x.id === ownerId);
  if (!c || index < 0 || index >= c.photos) throw new FarmError("notFound", "This photo is no longer available.", 404, "notFound");
  return demoPhoto("damage", index);
}
