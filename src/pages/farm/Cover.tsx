import { useState } from "react";
import { Check, CheckCircle2, ChevronRight, CloudHail, Lock, Snowflake, Umbrella, X } from "lucide-react";
import { Badge, Button, DataTable, Modal, NotePanel, PageHeader, Tabs, useToast, type Column } from "../../ui";
import { calendarDate, dateTime, shortId } from "../../lib/tokenConsole/format";
import { useAuth } from "../../lib/auth";
import { ACT } from "../../lib/staffContract";
import { farmApi } from "../../lib/api.farm";
import {
  FarmError, CLAIM_STATUS, LOSS_BANDS, NOT_YET_SIGNED, PARTNER_INSURER, PAYOUT_STATUS, POLICY_STATUS, SHOT_LABEL, awaitingChecker, beingPaid, checkerBlock, productName, staffName,
  type Claim, type LossBand, type Payout, type PayoutStatus, type Policy,
} from "../../lib/farmContract";
import { FarmPhotos } from "./FarmPhotos";
import { Choice, Fact, FarmEmpty, FarmProblem, GrowerLink, ListSkeleton, NoRole, PartnerStrip } from "./shared";
import { kes, message, useFarm, useFarmActor } from "./farmHooks";

/* Cover (CONTRACT §10): frost and hail cover for tea. Frost pays from the
   temperature index by itself; hail is claimed with photos and a maker
   approves it with a loss band (25, 50 or 75% of the sum insured) or rejects
   it. Every payout then needs a second person, the checker, to approve it:
   channel-api refuses a checker who is the maker (422 makerChecker), and the
   page says so before anyone tries. The maker and the checker are the
   signed-in staff member. Until an insurer signs, staff see "Partner insurer"
   and "Not yet signed", never "simulated". */

type View = "payouts" | "claims" | "policies";
const VIEWS: View[] = ["payouts", "claims", "policies"];

export default function Cover() {
  const [view, setView] = useState<View>("payouts");
  const pending = useFarm(() => farmApi.payouts("pending"));
  const claims = useFarm(() => farmApi.claims());
  const policies = useFarm(() => farmApi.policies());
  const refresh = () => {
    void pending.reload();
    void claims.reload();
  };
  return (
    <div>
      <PageHeader
        eyebrow="Nawiri · Farm"
        title="Cover"
        subtitle="Frost and hail cover for tea. Frost pays from the temperature index by itself; hail is claimed with photos and decided by a maker. Every payout needs a second person to approve it."
      />
      <PartnerStrip
        icon={<Umbrella size={16} />}
        items={[
          ["Insurer", PARTNER_INSURER],
          ["Licence", NOT_YET_SIGNED],
          ["Product", "Frost and hail cover · Dec–Apr and the rains"],
        ]}
      />
      <Tabs
        className="mb-4"
        active={view}
        onChange={(k) => VIEWS.includes(k as View) && setView(k as View)}
        tabs={[
          { key: "payouts", label: "Payouts to approve", count: pending.data?.filter(awaitingChecker).length },
          { key: "claims", label: "Hail claims", count: claims.data?.filter((c) => c.status === "submitted").length },
          { key: "policies", label: "Policies", count: policies.data?.length },
        ]}
      />
      {view === "payouts" ? <Payouts onChanged={refresh} /> : view === "claims" ? <Claims q={claims} policies={policies.data} onChanged={refresh} /> : <Policies q={policies} />}
    </div>
  );
}

/* ---------- payouts: the checker ---------- */

type PayoutView = Exclude<PayoutStatus, "other">;
const PAYOUT_VIEWS: PayoutView[] = ["pending", "paid", "failed"];
const NO_PAYOUTS: Record<PayoutView, [string, string]> = {
  pending: ["No payouts waiting", "Frost index payouts and approved hail claims wait here for a second person."],
  paid: ["No payouts paid yet", "Approved payouts paid to farmers' wallets are listed here."],
  failed: ["No refused payments", "A payout the ledger refused shows here to be approved again."],
};

function Payouts({ onChanged }: { onChanged: () => void }) {
  const [show, setShow] = useState<PayoutView>("pending");
  // channel-api lists one status at a time (pending when none is given).
  const q = useFarm(() => farmApi.payouts(show), [show]);
  return (
    <div>
      <Tabs
        className="mb-3"
        active={show}
        onChange={(k) => PAYOUT_VIEWS.includes(k as PayoutView) && setShow(k as PayoutView)}
        tabs={[{ key: "pending", label: "Waiting" }, { key: "paid", label: "Paid" }, { key: "failed", label: "Refused" }]}
      />
      {q.loading && !q.data ? (
        <ListSkeleton />
      ) : q.error ? (
        <FarmProblem error={q.error} what="the payouts" onRetry={() => void q.reload()} />
      ) : !q.data?.length ? (
        <FarmEmpty icon={<CheckCircle2 size={20} />} title={NO_PAYOUTS[show][0]} body={NO_PAYOUTS[show][1]} />
      ) : (
        <ul className="m-0 grid list-none gap-2.5 p-0" data-testid="payouts">
          {q.data.map((p) => (
            <PayoutRow key={p.id} p={p} onDone={() => (void q.reload(), onChanged())} />
          ))}
        </ul>
      )}
    </div>
  );
}

function PayoutRow({ p, onDone }: { p: Payout; onDone: () => void }) {
  const actor = useFarmActor();
  const { can } = useAuth();
  const toast = useToast();
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const actionable = awaitingChecker(p);
  const blocked = !actionable ? null : !can(ACT.payoutsRelease) ? "Your roles do not allow releasing payouts. An administrator can change that on Users & roles." : checkerBlock(p, actor.id);
  const reasonId = `payout-${p.id}-reason`;
  const approve = async () => {
    if (!actor.id) return;
    setBusy(true);
    setErr(null);
    try {
      const done = await farmApi.approvePayout(p.id, actor.id);
      toast.push(done.status === "paid" ? `${kes(p.amountCents)} paid to ${p.grower ?? "the farmer"}'s wallet.` : done.status === "failed" ? "Approved, but the ledger refused the payment. It is listed under Refused." : "Approved. The payment is on its way.");
      onDone();
    } catch (e) {
      setErr(message(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <li className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3 rounded-[var(--radius-lg)] border border-border bg-surface px-4 py-3.5 shadow-sm sm:grid-cols-[auto_minmax(0,1fr)_auto]" data-payout={p.id}>
      <span className={"grid h-10 w-10 place-items-center rounded-xl " + (p.event === "frost" ? "bg-info-bg text-info" : "bg-warning-bg text-warning")}>
        {p.event === "frost" ? <Snowflake size={18} /> : <CloudHail size={18} />}
      </span>
      <div className="grid min-w-0 gap-1">
        <p className="flex flex-wrap items-center gap-2">
          <b className="font-display text-[17px] font-semibold tabular text-text">{kes(p.amountCents)}</b>
          <Badge tone={beingPaid(p) ? "info" : PAYOUT_STATUS[p.status].tone}>{beingPaid(p) ? "Approved, being paid" : PAYOUT_STATUS[p.status].label}</Badge>
        </p>
        <div className="flex flex-wrap items-center gap-x-2 text-[13px] text-text-soft">
          <GrowerLink grower={p.grower} />
          <span>· {p.event === "frost" ? "Frost index" : "Hail claim"}</span>
          <span className="font-mono text-[11.5px] text-text-faint" title={p.id}>{shortId(p.id)}</span>
        </div>
        <p className="text-[12px] text-text-faint">
          Made by <span className="text-text-soft" data-testid="payout-maker">{staffName(p.maker, actor.id)}</span> · {dateTime(p.createdAt)}
          {p.checker && <> · checked by <span className="text-text-soft">{staffName(p.checker, actor.id)}</span></>}
          {p.paidAt && <> · paid {dateTime(p.paidAt)}</>}
        </p>
        {blocked && (
          <p id={reasonId} className="mt-1 flex items-start gap-1.5 text-[12.5px] text-text-soft" data-testid="payout-blocked">
            <Lock size={13} className="mt-0.5 shrink-0" aria-hidden="true" /> {blocked}
          </p>
        )}
        {err && <p className="mt-1 text-[12.5px] font-medium text-danger" role="alert" data-testid="payout-error">{err}</p>}
      </div>
      {actionable && (
        <Button
          variant="outline"
          className="col-start-2 min-h-11 justify-self-start sm:col-start-3 sm:min-h-0 sm:justify-self-end"
          disabled={!!blocked || busy}
          aria-describedby={blocked ? reasonId : undefined}
          onClick={() => void approve()}
        >
          <Check size={15} /> {busy ? "Approving…" : p.status === "failed" ? "Approve again to retry" : "Approve payout"}
        </Button>
      )}
    </li>
  );
}

/* ---------- hail claims: the maker ---------- */

type ClaimsQuery = ReturnType<typeof useFarm<Claim[]>>;

function Claims({ q, policies, onChanged }: { q: ClaimsQuery; policies: Policy[] | null; onChanged: () => void }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const current = q.data?.find((c) => c.id === openId) ?? null;
  if (q.loading && !q.data) return <ListSkeleton />;
  if (q.error) return <FarmProblem error={q.error} what="the hail claims" onRetry={() => void q.reload()} />;
  const rows = q.data ?? [];
  if (!rows.length) return <FarmEmpty icon={<CloudHail size={20} />} title="No hail claims" body="Frost needs no claim: the index pays by itself. Farmers claim hail from the app with photos." />;
  const waiting = [...rows].sort((a, b) => (a.status === "submitted") !== (b.status === "submitted") ? (a.status === "submitted" ? -1 : 1) : b.createdAt.localeCompare(a.createdAt));
  return (
    <>
      <ul className="m-0 grid list-none gap-2.5 p-0" data-testid="claims">
        {waiting.map((c) => (
          <li key={c.id}>
            <button
              type="button"
              onClick={() => setOpenId(c.id)}
              data-claim={c.id}
              className="grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-3 rounded-[var(--radius-lg)] border border-border bg-surface px-4 py-3.5 text-left shadow-sm outline-none transition-colors hover:border-primary-300/70 focus-visible:ring-2 focus-visible:ring-primary-500/50"
            >
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-warning-bg text-warning"><CloudHail size={18} /></span>
              <span className="grid min-w-0 gap-1">
                <span className="flex flex-wrap items-center gap-2">
                  <b className="font-mono text-[14px] font-semibold text-text">{c.grower ?? "Unknown grower"}</b>
                  <Badge tone={CLAIM_STATUS[c.status].tone}>{CLAIM_STATUS[c.status].label}</Badge>
                  {c.lossBand && <Badge tone="neutral">Loss band {c.lossBand}%</Badge>}
                </span>
                <span className="text-[13px] text-text-soft">
                  Hail on {calendarDate(c.on)} · <span className="tabular">{c.photos}</span> {c.photos === 1 ? "photo" : "photos"}
                </span>
                <span className="text-[12px] text-text-faint">Claimed {dateTime(c.createdAt)}{c.maker && <> · decided by {staffName(c.maker)}</>}</span>
              </span>
              <ChevronRight size={16} className="self-center text-text-faint" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
      {current && (
        <ClaimDialog
          key={current.id}
          c={current}
          policy={policies?.find((p) => p.id === current.policyId) ?? null}
          onClose={() => setOpenId(null)}
          onDone={() => {
            setOpenId(null);
            onChanged();
          }}
        />
      )}
    </>
  );
}

function ClaimDialog({ c, policy, onClose, onDone }: { c: Claim; policy: Policy | null; onClose: () => void; onDone: () => void }) {
  const actor = useFarmActor();
  const toast = useToast();
  const [band, setBand] = useState<`${LossBand}`>("50");
  const [rejecting, setRejecting] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const lossBand = Number(band) as LossBand;
  const open = c.status === "submitted";
  const allowed = actor.may(ACT.approvalsDecide);

  const decide = async (approve: boolean) => {
    if (!actor.id) return setErr("Sign in again: the maker is the signed-in staff member.");
    setBusy(true);
    setErr(null);
    try {
      await farmApi.decideClaim(c.id, { approve, lossBand: approve ? lossBand : null, maker: actor.id });
      toast.push(approve ? "Claim approved. The payout now waits for a second person under Payouts to approve." : "Claim rejected. The farmer is told in the app.");
      onDone();
    } catch (e) {
      // Already decided by someone else: say so and show the list as it is now.
      if (e instanceof FarmError && e.status === 409) return void (toast.push(message(e), "warning"), onDone());
      setErr(message(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      size="lg"
      onClose={busy ? () => undefined : onClose}
      title={`Hail claim · ${c.grower ?? "unknown grower"}`}
      footer={
        !open ? undefined : rejecting ? (
          <div className="flex w-full flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="outline" className="min-h-11 sm:min-h-0" disabled={busy} onClick={() => setRejecting(false)}>Keep it open</Button>
            <Button variant="danger" className="min-h-11 sm:min-h-0" disabled={busy} onClick={() => void decide(false)}>
              <X size={15} /> {busy ? "Rejecting…" : "Reject claim"}
            </Button>
          </div>
        ) : (
          <div className="flex w-full flex-col-reverse flex-wrap gap-2 sm:flex-row sm:justify-end">
            {!allowed && <NoRole id="claim-no-role" what="deciding hail claims" />}
            <Button variant="outline" className="min-h-11 sm:min-h-0" disabled={busy || !allowed} aria-describedby={allowed ? undefined : "claim-no-role"} onClick={() => setRejecting(true)}>
              <X size={15} /> Reject
            </Button>
            <Button className="min-h-11 sm:min-h-0" disabled={busy || !allowed} aria-describedby={allowed ? undefined : "claim-no-role"} onClick={() => void decide(true)}>
              <Check size={15} /> {busy ? "Approving…" : `Approve at ${band}%`}
            </Button>
          </div>
        )
      }
    >
      <div className="grid gap-5" data-testid="claim-dialog">
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
          <Fact term="Grower"><GrowerLink grower={c.grower} /></Fact>
          <Fact term="Hail on">{calendarDate(c.on)}</Fact>
          <Fact term="Claimed">{dateTime(c.createdAt)}</Fact>
          <Fact term="Sum insured"><span className="tabular">{policy ? kes(policy.sumInsuredCents) : "—"}</span></Fact>
          <Fact term="Status"><Badge tone={CLAIM_STATUS[c.status].tone}>{CLAIM_STATUS[c.status].label}</Badge></Fact>
          <Fact term="Policy"><span className="font-mono text-[12.5px]" title={c.policyId}>{shortId(c.policyId)}</span></Fact>
        </dl>
        <FarmPhotos owner="claim" id={c.id} count={c.photos} labels={Array.from({ length: c.photos }, () => SHOT_LABEL.damage)} who={c.grower ?? "the farmer"} />
        {open ? (
          <>
            <NotePanel tone="info">Check the photos against the hail cluster on Crop health. The loss band sets the payout: 25, 50 or 75% of the sum insured.</NotePanel>
            {rejecting ? (
              <div className="rounded-[var(--radius-lg)] bg-danger-bg px-4 py-3 text-[13px] text-danger" data-testid="reject-confirm">
                <b>Reject this claim?</b> The farmer is told in the app that the claim was not accepted. Nothing is paid, and the decision is recorded as yours.
              </div>
            ) : (
              <div className="grid gap-2">
                <span className="text-[13px] font-medium text-text-soft">Loss band</span>
                <Choice label="Loss band" value={band} onChange={(v) => (setBand(v), setErr(null))} options={LOSS_BANDS.map((b) => ({ value: `${b}` as `${LossBand}`, label: `${b}%` }))} disabled={busy || !allowed} />
                <p className="text-[13px] text-text-soft">
                  {policy ? (
                    <>Payout <b className="tabular text-text" data-testid="claim-payout">{kes(Math.floor((policy.sumInsuredCents * lossBand) / 100))}</b>, paid once a second person approves it.</>
                  ) : (
                    "The payout is the band's share of the sum insured, paid once a second person approves it."
                  )}
                </p>
              </div>
            )}
            <p className="text-[12px] text-text-faint">You decide as the maker ({actor.id ?? "not signed in"}). You cannot also approve the payout this creates.</p>
            {err && <p className="text-[12.5px] font-medium text-danger" role="alert">{err}</p>}
          </>
        ) : (
          c.maker && (
            <div className={"rounded-[var(--radius-lg)] px-4 py-3 text-[13.5px] " + (c.status === "approved" ? "bg-success-bg" : "bg-danger-bg")}>
              <b className="text-text">{c.status === "approved" ? `Approved at ${c.lossBand ?? "?"}%` : "Rejected"} by {staffName(c.maker, actor.id)}</b>
              {c.status === "approved" && <p className="mt-1 text-[13px] text-text-soft">Its payout is under Payouts.</p>}
            </div>
          )
        )}
      </div>
    </Modal>
  );
}

/* ---------- policies ---------- */

type PoliciesQuery = ReturnType<typeof useFarm<Policy[]>>;

const POLICY_COLS: Column<Policy>[] = [
  { key: "grower", header: "Grower", render: (p) => <GrowerLink grower={p.grower} /> },
  { key: "product", header: "Cover", render: (p) => <span className="whitespace-nowrap">{productName(p.productId)}</span>, hideOnMobile: true },
  { key: "status", header: "Status", render: (p) => <Badge tone={POLICY_STATUS[p.status].tone}>{POLICY_STATUS[p.status].label}</Badge> },
  { key: "sum", header: "Sum insured", className: "text-right", render: (p) => <span className="tabular whitespace-nowrap">{kes(p.sumInsuredCents)}</span> },
  { key: "premium", header: "Premium a month", className: "text-right", render: (p) => <span className="tabular whitespace-nowrap">{kes(p.premiumMonthlyCents)}</span> },
  { key: "term", header: "Runs", render: (p) => <span className="whitespace-nowrap">{calendarDate(p.start)} – {calendarDate(p.end)}</span> },
  { key: "id", header: "Policy", render: (p) => <span className="font-mono text-[12px] text-text-soft" title={p.id}>{shortId(p.id)}</span>, hideOnMobile: true, defaultHidden: false },
];

function Policies({ q }: { q: PoliciesQuery }) {
  if (q.loading && !q.data) return <ListSkeleton rows={4} />;
  if (q.error) return <FarmProblem error={q.error} what="the policies" onRetry={() => void q.reload()} />;
  if (!q.data?.length) return <FarmEmpty icon={<Umbrella size={20} />} title="No policies yet" body="Farmers enrol from the farmer app after reading the key facts." />;
  return (
    <div data-testid="policies">
      <DataTable columns={POLICY_COLS} rows={q.data} newest={(p) => p.createdAt} />
    </div>
  );
}
