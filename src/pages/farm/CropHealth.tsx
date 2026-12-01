import { useMemo, useState } from "react";
import { Bug, Check, CheckCircle2, ChevronRight, CloudHail, MessageSquareReply, ShieldAlert, Siren, Sprout, X } from "lucide-react";
import { Badge, Button, Field, Modal, NotePanel, PageHeader, Select, Tabs, Textarea, useToast } from "../../ui";
import { dateTime, shortId } from "../../lib/tokenConsole/format";
import { farmApi } from "../../lib/api.farm";
import {
  FarmError, CASE_KIND, CASE_STATUS, CONDITIONS, OUTBREAK_STATUS, OUTCOME_LABEL, SHOT_LABEL, conditionName, isQuarantine,
  type OfficerCase, type Outbreak, type OutbreakStatus,
} from "../../lib/farmContract";
import { FarmPhotos } from "./FarmPhotos";
import { Choice, Fact, FarmEmpty, FarmProblem, GrowerLink, ListSkeleton, NoRole } from "./shared";
import { ACT } from "../../lib/staffContract";
import { message, useFarm, useFarmActor } from "./farmHooks";

/* Crop health (CONTRACT §10): outbreaks the crop doctor's reports point to,
   clustered by factory and buying centre, for an officer to confirm on the
   ground or close as a false alarm; and the officer queue, the checks a
   farmer sent to an extension officer or the rules escalated, answered with
   agree or overturn. The officer is the signed-in staff member. */

type View = OutbreakStatus | "cases";
const VIEWS: View[] = ["open", "confirmed", "closed", "cases"];
const NOTE_MAX = 600;

export default function CropHealth() {
  const [view, setView] = useState<View>("open");
  const open = useFarm(() => farmApi.outbreaks("open"));
  const cases = useFarm(() => farmApi.cases());
  const waiting = cases.data?.filter((c) => c.status !== "answered").length;
  const refreshCounts = () => {
    void open.reload();
    void cases.reload();
  };
  return (
    <div>
      <PageHeader
        eyebrow="Nawiri · Farm"
        title="Crop health"
        subtitle="Outbreaks the crop doctor's reports point to, clustered by buying centre, and the checks farmers sent to an extension officer. An outbreak stays unconfirmed until someone checks it on the ground."
      />
      <Tabs
        className="mb-4"
        active={view}
        onChange={(k) => VIEWS.includes(k as View) && setView(k as View)}
        tabs={[
          { key: "open", label: "Unconfirmed", count: open.data?.length },
          { key: "confirmed", label: "Confirmed" },
          { key: "closed", label: "Closed" },
          { key: "cases", label: "Officer cases", count: waiting },
        ]}
      />
      {view === "cases" ? <CaseList q={cases} onChanged={refreshCounts} /> : <OutbreakList key={view} status={view} onChanged={refreshCounts} />}
    </div>
  );
}

/* ---------- outbreaks ---------- */

const outbreakIcon = (o: Outbreak) =>
  isQuarantine(o.conditionId) ? <Siren size={18} /> : o.conditionId === "hail_damage" || o.conditionId === "frost_damage" ? <CloudHail size={18} /> : <Bug size={18} />;

const EMPTY_OUTBREAKS: Record<OutbreakStatus, [string, string]> = {
  open: ["No unconfirmed outbreaks", "Reports that cluster at a buying centre arrive here for an officer to check."],
  confirmed: ["No confirmed outbreaks", "Outbreaks an officer has confirmed on the ground are listed here."],
  closed: ["Nothing closed yet", "Closed outbreaks and false alarms are kept here."],
};

function OutbreakList({ status, onChanged }: { status: OutbreakStatus; onChanged: () => void }) {
  const q = useFarm(() => farmApi.outbreaks(status), [status]);
  const [openId, setOpenId] = useState<string | null>(null);
  const current = q.data?.find((o) => o.id === openId) ?? null;
  if (q.loading && !q.data) return <ListSkeleton />;
  if (q.error) return <FarmProblem error={q.error} what="the outbreaks" onRetry={() => void q.reload()} />;
  const rows = q.data ?? [];
  if (!rows.length) return <FarmEmpty icon={<CheckCircle2 size={20} />} title={EMPTY_OUTBREAKS[status][0]} body={EMPTY_OUTBREAKS[status][1]} />;
  return (
    <>
      <ul className="m-0 grid list-none gap-2.5 p-0" data-testid="outbreaks">
        {rows.map((o) => {
          const urgent = isQuarantine(o.conditionId) && o.status === "open";
          return (
            <li key={o.id}>
              <button
                type="button"
                onClick={() => setOpenId(o.id)}
                data-outbreak={o.id}
                className={
                  "grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-3 rounded-[var(--radius-lg)] border bg-surface px-4 py-3.5 text-left shadow-sm outline-none transition-colors hover:border-primary-300/70 focus-visible:ring-2 focus-visible:ring-primary-500/50 " +
                  (urgent ? "border-danger/40 bg-danger-bg/40" : "border-border")
                }
              >
                <span className={"grid h-10 w-10 place-items-center rounded-xl " + (urgent ? "bg-danger text-white" : o.status === "closed" ? "bg-surface-sunken text-text-soft" : o.status === "confirmed" ? "bg-danger-bg text-danger" : "bg-warning-bg text-warning")}>
                  {outbreakIcon(o)}
                </span>
                <span className="grid min-w-0 gap-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <b className="text-[14.5px] font-semibold text-text">{o.name}</b>
                    {urgent && <Badge tone="danger">Quarantine · act today</Badge>}
                    <Badge tone={OUTBREAK_STATUS[o.status].tone}>{OUTBREAK_STATUS[o.status].label}</Badge>
                  </span>
                  <span className="text-[13px] text-text-soft">
                    {o.factory} · {o.buyingCentre} · <span className="tabular">{o.farmers}</span> {o.farmers === 1 ? "farmer" : "farmers"}
                  </span>
                  <span className="text-[12px] text-text-faint">Last report {dateTime(o.lastAt)}</span>
                </span>
                <ChevronRight size={16} className="self-center text-text-faint" aria-hidden="true" />
              </button>
            </li>
          );
        })}
      </ul>
      {current && (
        <OutbreakDialog
          key={current.id}
          o={current}
          onClose={() => setOpenId(null)}
          onDone={() => {
            setOpenId(null);
            void q.reload();
            onChanged();
          }}
        />
      )}
    </>
  );
}

function OutbreakDialog({ o, onClose, onDone }: { o: Outbreak; onClose: () => void; onDone: () => void }) {
  const actor = useFarmActor();
  const toast = useToast();
  const [note, setNote] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<"confirm" | "close" | null>(null);
  const decidable = o.status !== "closed";
  const allowed = actor.may(ACT.approvalsDecide);
  const urgent = isQuarantine(o.conditionId) && o.status === "open";

  const act = async (what: "confirm" | "close") => {
    if (!actor.id) return setErr("Sign in again: decisions are made as the signed-in staff member.");
    if (!note.trim()) return setErr("Add a note for the audit trail: what you checked and where.");
    setBusy(what);
    setErr(null);
    try {
      if (what === "confirm") await farmApi.confirmOutbreak(o.id, note.trim());
      else await farmApi.closeOutbreak(o.id, { falseAlarm: o.status === "open", note: note.trim() });
      toast.push(what === "confirm" ? `${o.name} at ${o.buyingCentre} confirmed.` : o.status === "open" ? "Closed as a false alarm." : "Outbreak closed.");
      onDone();
    } catch (e) {
      // Someone else acted first: say so and show the list as it is now.
      if (e instanceof FarmError && e.status === 409) return void (toast.push(message(e), "warning"), onDone());
      setErr(message(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Modal
      open
      size="lg"
      onClose={busy ? () => undefined : onClose}
      title={o.name}
      footer={
        decidable ? (
          <div className="flex w-full flex-col-reverse flex-wrap gap-2 sm:flex-row sm:justify-end">
            {!allowed && <NoRole id="outbreak-no-role" what="confirming or closing outbreaks" />}
            <Button variant="outline" className="min-h-11 sm:min-h-0" disabled={!!busy || !allowed} aria-describedby={allowed ? undefined : "outbreak-no-role"} onClick={() => void act("close")}>
              <X size={15} /> {o.status === "open" ? (busy === "close" ? "Closing…" : "Close as false alarm") : busy === "close" ? "Closing…" : "Close outbreak"}
            </Button>
            {o.status === "open" && (
              <Button className="min-h-11 sm:min-h-0" disabled={!!busy || !allowed} aria-describedby={allowed ? undefined : "outbreak-no-role"} onClick={() => void act("confirm")}>
                <Check size={15} /> {busy === "confirm" ? "Confirming…" : "Confirm outbreak"}
              </Button>
            )}
          </div>
        ) : undefined
      }
    >
      <div className="grid gap-5" data-testid="outbreak-dialog">
        {urgent && (
          <div className="flex items-start gap-2.5 rounded-[var(--radius-lg)] bg-danger-bg px-4 py-3 text-danger" role="alert">
            <ShieldAlert size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
            <p className="text-[13px] leading-relaxed">
              <b>Suspected exotic pest.</b> Tell the farmer not to move leaf or cuttings. Agronomy was alerted when the report came in. Confirming never puts it on the farmer map.
            </p>
          </div>
        )}
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
          <Fact term="Status"><Badge tone={OUTBREAK_STATUS[o.status].tone}>{OUTBREAK_STATUS[o.status].label}</Badge></Fact>
          <Fact term="Factory">{o.factory}</Fact>
          <Fact term="Buying centre">{o.buyingCentre}</Fact>
          <Fact term="Farmers reporting"><span className="tabular">{o.farmers}</span></Fact>
          <Fact term="First report">{dateTime(o.firstAt)}</Fact>
          <Fact term="Last report">{dateTime(o.lastAt)}</Fact>
        </dl>
        {o.rule && (
          <section className="rounded-[var(--radius-lg)] bg-surface-sunken px-4 py-3">
            <h3 className="mb-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-text-faint">Rule that fired</h3>
            <p className="text-[13.5px] text-text">{o.rule}</p>
          </section>
        )}
        <p className="font-mono text-[11.5px] text-text-faint" title={o.id}>Outbreak {shortId(o.id)}</p>
        {decidable && allowed && (
          <Field label="Note" hint={`Saved in the audit log as yours (${actor.id ?? "not signed in"}). A false alarm also goes into the crop doctor's test set.`} error={err ?? undefined}>
            <Textarea value={note} maxLength={NOTE_MAX} onChange={(e) => (setNote(e.target.value), setErr(null))} placeholder="What you checked, e.g. visited 3 farms at Kiambogo, brown spots on young shoots" aria-invalid={!!err} />
          </Field>
        )}
      </div>
    </Modal>
  );
}

/* ---------- officer cases ---------- */

type CasesQuery = ReturnType<typeof useFarm<OfficerCase[]>>;

function CaseList({ q, onChanged }: { q: CasesQuery; onChanged: () => void }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const current = q.data?.find((c) => c.id === openId) ?? null;
  if (q.loading && !q.data) return <ListSkeleton />;
  if (q.error) return <FarmProblem error={q.error} what="the officer cases" onRetry={() => void q.reload()} />;
  const rows = q.data ?? [];
  if (!rows.length) return <FarmEmpty icon={<CheckCircle2 size={20} />} title="No officer cases" body="Checks a farmer sends to an extension officer, and ones the rules escalate, arrive here." />;
  // Waiting first: a quarantine suspect at the top, then the oldest first (the queue order); answered after, the newest first.
  const urgentCase = (c: OfficerCase) => (c.kind === "quarantine" || c.outcome === "quarantine" ? 0 : 1);
  const sorted = [...rows].sort((a, b) => {
    const da = a.status === "answered", db = b.status === "answered";
    if (da !== db) return da ? 1 : -1;
    if (da) return b.createdAt.localeCompare(a.createdAt);
    return urgentCase(a) - urgentCase(b) || a.createdAt.localeCompare(b.createdAt);
  });
  return (
    <>
      <ul className="m-0 grid list-none gap-2.5 p-0" data-testid="cases">
        {sorted.map((c) => {
          const quarantine = c.kind === "quarantine" || c.outcome === "quarantine";
          return (
            <li key={c.id}>
              <button
                type="button"
                onClick={() => setOpenId(c.id)}
                data-case={c.id}
                className="grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-3 rounded-[var(--radius-lg)] border border-border bg-surface px-4 py-3.5 text-left shadow-sm outline-none transition-colors hover:border-primary-300/70 focus-visible:ring-2 focus-visible:ring-primary-500/50"
              >
                <span className={"grid h-10 w-10 place-items-center rounded-xl " + (quarantine ? "bg-danger-bg text-danger" : "bg-success-bg text-success")}>
                  {quarantine ? <Siren size={18} /> : <Sprout size={18} />}
                </span>
                <span className="grid min-w-0 gap-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <b className="text-[14.5px] font-semibold text-text">{c.farmerName ?? c.grower ?? "Unknown farmer"}</b>
                    <Badge tone={CASE_STATUS[c.status].tone}>{CASE_STATUS[c.status].label}</Badge>
                    {c.kind !== "handoff" && <Badge tone={quarantine ? "danger" : "info"}>{c.kind === "quarantine" ? "Quarantine" : "Escalated"}</Badge>}
                  </span>
                  <span className="text-[13px] text-text-soft">
                    Crop doctor: {c.conditionIds.length ? c.conditionIds.map(conditionName).join(" or ") : "not sure"}
                    {c.outcome && <> · {OUTCOME_LABEL[c.outcome]}</>}
                  </span>
                  <span className="text-[12px] text-text-faint">
                    {[c.factory, c.buyingCentre].filter(Boolean).join(" · ") || "Factory not recorded"} · {dateTime(c.createdAt)}
                  </span>
                </span>
                <ChevronRight size={16} className="self-center text-text-faint" aria-hidden="true" />
              </button>
            </li>
          );
        })}
      </ul>
      {current && (
        <CaseDialog
          key={current.id}
          c={current}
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

function CaseDialog({ c, onClose, onDone }: { c: OfficerCase; onClose: () => void; onDone: () => void }) {
  const actor = useFarmActor();
  const toast = useToast();
  const canAgree = c.conditionIds.length > 0;
  const allowed = actor.may(ACT.approvalsDecide);
  const [verdict, setVerdict] = useState<"agree" | "overturn">(canAgree ? "agree" : "overturn");
  const [condition, setCondition] = useState("");
  const [note, setNote] = useState("");
  // Where the problem is: the condition, the reply, or the answer from channel-api (shown with the reply).
  const [err, setErr] = useState<{ on: "condition" | "note"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const groups = useMemo(() => [...new Set(CONDITIONS.map((x) => x.group))], []);
  const who = c.farmerName ?? c.grower ?? "the farmer";

  const send = async () => {
    if (!actor.id) return setErr({ on: "note", text: "Sign in again: replies are sent as the signed-in staff member." });
    const agree = canAgree && verdict === "agree";
    const conditionId = agree ? c.conditionIds[0] : condition;
    if (!conditionId) return setErr({ on: "condition", text: "Choose what it really is." });
    if (!note.trim()) return setErr({ on: "note", text: "Write the reply the farmer will read." });
    setBusy(true);
    setErr(null);
    try {
      // Only the member's own full name; without one channel-api signs it with the name in the staff directory.
      await farmApi.replyCase(c.id, { agree, conditionId, note: note.trim(), ...(actor.fullName ? { officerName: actor.fullName } : {}) });
      toast.push(`Reply sent. ${who} sees it in the farm inbox.`);
      onDone();
    } catch (e) {
      if (e instanceof FarmError && e.status === 409) return void (toast.push(message(e), "warning"), onDone());
      setErr({ on: "note", text: message(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      size="lg"
      onClose={busy ? () => undefined : onClose}
      title={c.farmerName ?? c.grower ?? "Officer case"}
      footer={
        c.reply ? undefined : (
          <div className="flex w-full flex-wrap justify-end gap-2">
            {!allowed && <NoRole id="case-no-role" what="answering officer cases" />}
            <Button className="min-h-11 w-full sm:min-h-0 sm:w-auto" disabled={busy || !allowed} aria-describedby={allowed ? undefined : "case-no-role"} onClick={() => void send()}>
              <MessageSquareReply size={15} /> {busy ? "Sending…" : "Send reply"}
            </Button>
          </div>
        )
      }
    >
      <div className="grid gap-5" data-testid="case-dialog">
        {(c.kind === "quarantine" || c.outcome === "quarantine") && (
          <div className="flex items-start gap-2.5 rounded-[var(--radius-lg)] bg-danger-bg px-4 py-3 text-danger" role="alert">
            <ShieldAlert size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
            <p className="text-[13px] leading-relaxed"><b>Quarantine suspect.</b> Visit before replying where you can. Tell the farmer not to move leaf or cuttings.</p>
          </div>
        )}
        <FarmPhotos owner="case" id={c.id} count={c.photos} labels={c.shots.map((s) => SHOT_LABEL[s])} who={who} />
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
          <Fact term="Farmer"><GrowerLink grower={c.grower} name={c.farmerName} /></Fact>
          <Fact term="Where">{[c.factory, c.buyingCentre].filter(Boolean).join(" · ") || "—"}</Fact>
          <Fact term="Sent">{dateTime(c.createdAt)}</Fact>
          <Fact term="How it came">{CASE_KIND[c.kind]}</Fact>
          <Fact term="Crop doctor">{c.conditionIds.length ? c.conditionIds.map(conditionName).join(" or ") : "Not sure"}</Fact>
          <Fact term="Confidence">{c.outcome ? OUTCOME_LABEL[c.outcome] : "—"}</Fact>
        </dl>
        {c.observedSigns.length > 0 && (
          <section>
            <h3 className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-text-faint">What the crop doctor saw</h3>
            <ul className="m-0 grid list-disc gap-1 pl-5 text-[13.5px] text-text">
              {c.observedSigns.map((s) => <li key={s}>{s}</li>)}
            </ul>
          </section>
        )}
        {c.farmerNote && (
          <section>
            <h3 className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-text-faint">Farmer's note</h3>
            <p className="text-[13.5px] text-text">“{c.farmerNote}”</p>
          </section>
        )}
        {c.reply ? (
          <div className={"rounded-[var(--radius-lg)] px-4 py-3 " + (c.reply.agree ? "bg-success-bg" : "bg-warning-bg")} data-testid="case-reply">
            <b className="text-[13.5px] text-text">
              {c.reply.agree ? "Agreed" : `Overturned to ${conditionName(c.reply.conditionId)}`} by {c.reply.officerName}
              {c.reply.answeredAt && <> · {dateTime(c.reply.answeredAt)}</>}
            </b>
            {c.reply.note && <p className="mt-1 text-[13px] text-text-soft">“{c.reply.note}”</p>}
          </div>
        ) : !allowed ? null : (
          <div className="grid gap-4">
            <div className="grid gap-1.5">
              <span className="text-[13px] font-medium text-text-soft">Your finding</span>
              <Choice
                label="Your finding"
                value={canAgree ? verdict : "overturn"}
                onChange={(v) => (setVerdict(v), setErr(null))}
                options={canAgree ? [{ value: "agree", label: `Agree: ${conditionName(c.conditionIds[0])}` }, { value: "overturn", label: "Overturn" }] : [{ value: "overturn", label: "Name the condition" }]}
              />
            </div>
            {(verdict === "overturn" || !canAgree) && (
              <Field label="What it really is" error={err?.on === "condition" ? err.text : undefined}>
                <Select value={condition} onChange={(e) => (setCondition(e.target.value), setErr(null))} aria-invalid={err?.on === "condition"}>
                  <option value="">Choose a condition</option>
                  {groups.map((g) => (
                    <optgroup key={g} label={g}>
                      {CONDITIONS.filter((x) => x.group === g).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                    </optgroup>
                  ))}
                </Select>
              </Field>
            )}
            <Field label="Reply to the farmer" hint="Plain words. Never name a spray or a dose: say what to do and when you will visit." error={err?.on === "note" ? err.text : undefined}>
              <Textarea value={note} maxLength={NOTE_MAX} onChange={(e) => (setNote(e.target.value), setErr(null))} placeholder="e.g. I will visit on Thursday. Until then, hard-pluck the bushes with spots." aria-invalid={err?.on === "note"} />
            </Field>
            <NotePanel tone="info">
              The farmer reads this reply signed <b className="text-text" data-testid="officer-name">{actor.name}</b>{actor.fullName ? ", your name on this back office" : ""}.
            </NotePanel>
          </div>
        )}
        <p className="font-mono text-[11.5px] text-text-faint" title={c.id}>Case {shortId(c.id)}</p>
      </div>
    </Modal>
  );
}
