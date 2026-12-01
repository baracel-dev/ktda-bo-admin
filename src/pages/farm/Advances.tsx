import { useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, HandCoins, Landmark, Scale, Wallet } from "lucide-react";
import { Badge, DataTable, GlassStat, PageHeader, Skeleton, StatRail, Tabs, type Column } from "../../ui";
import { calendarDate, dateOf, shortId } from "../../lib/tokenConsole/format";
import { farmApi } from "../../lib/api.farm";
import { ADVANCE_KIND, ADVANCE_STATUS, NOT_YET_SIGNED, OBLIGATION_LABEL, PARTNER_LENDER, type Advance, type Collection } from "../../lib/farmContract";
import { FarmEmpty, FarmProblem, GrowerLink, ListSkeleton, PartnerStrip } from "./shared";
import { kes, useFarm } from "./farmHooks";

/* Advances (CONTRACT §10): the leaf and bonus advance book, and the tea
   credits that came up short. Every tea credit is swept in one order
   (savings share, cover premium, then the advance) and the farmer always
   keeps at least a third of it; what can't be taken carries to the next
   credit with no extra charge. Read-only: farmers take advances in the app,
   and collection is automatic. */

type View = "book" | "arrears";
const owed = (a: Advance) => Math.max(0, a.repayCents - a.repaidCents);

export default function Advances() {
  const [view, setView] = useState<View>("book");
  const book = useFarm(() => farmApi.advances());
  const arrears = useFarm(() => farmApi.collections("arrears"));
  const k = useMemo(() => {
    const rows = book.data ?? [];
    const inArrears = rows.filter((a) => a.status === "arrears");
    const repaid = rows.filter((a) => a.status === "repaid");
    return {
      outstanding: rows.filter((a) => a.status !== "repaid").reduce((s, a) => s + owed(a), 0),
      active: rows.filter((a) => a.status === "active" || a.status === "pending").length,
      arrearsCount: inArrears.length,
      arrearsCents: inArrears.reduce((s, a) => s + owed(a), 0),
      repaidCount: repaid.length,
      repaidCents: repaid.reduce((s, a) => s + a.repaidCents, 0),
    };
  }, [book.data]);

  return (
    <div>
      <PageHeader
        eyebrow="Nawiri · Farm"
        title="Advances"
        subtitle="Leaf and bonus advances, repaid from tea pay. The farmer always keeps at least a third of every tea credit; what can't be collected carries to the next credit with no extra charge."
      />
      {book.loading && !book.data ? (
        <StatRail className="mb-5">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-[124px]" />)}</StatRail>
      ) : book.data ? (
        <StatRail className="mb-5">
          <GlassStat label="Outstanding" value={kes(k.outstanding)} hint="Still to be repaid from tea pay" icon={<Wallet size={16} />} tone="primary" />
          <GlassStat label="Active advances" value={k.active.toLocaleString()} hint="Including ones being paid out" icon={<HandCoins size={16} />} />
          <GlassStat label="In arrears" value={kes(k.arrearsCents)} hint={`${k.arrearsCount} ${k.arrearsCount === 1 ? "advance" : "advances"}`} icon={<AlertTriangle size={16} />} tone={k.arrearsCount ? "warning" : "neutral"} />
          <GlassStat label="Repaid" value={kes(k.repaidCents)} hint={`${k.repaidCount} ${k.repaidCount === 1 ? "advance" : "advances"}`} icon={<CheckCircle2 size={16} />} tone="success" />
        </StatRail>
      ) : null}
      <PartnerStrip
        icon={<Landmark size={16} />}
        items={[
          ["Lender", PARTNER_LENDER],
          ["Licence", NOT_YET_SIGNED],
          ["Fee", "3% flat, once"],
        ]}
      />
      <Tabs
        className="mb-4"
        active={view}
        onChange={(v) => (v === "book" || v === "arrears") && setView(v)}
        tabs={[
          { key: "book", label: "Advance book", count: book.data?.length },
          { key: "arrears", label: "Arrears and collections", count: arrears.data?.length },
        ]}
      />
      {view === "book" ? (
        book.loading && !book.data ? (
          <ListSkeleton rows={4} />
        ) : book.error ? (
          <FarmProblem error={book.error} what="the advance book" onRetry={() => void book.reload()} />
        ) : !book.data?.length ? (
          <FarmEmpty icon={<HandCoins size={20} />} title="No advances yet" body="Farmers take leaf and bonus advances from the farmer app." />
        ) : (
          <div data-testid="advance-book">
            <DataTable columns={BOOK} rows={book.data} newest={(a) => a.createdAt} columnPicker />
          </div>
        )
      ) : arrears.loading && !arrears.data ? (
        <ListSkeleton rows={4} />
      ) : arrears.error ? (
        <FarmProblem error={arrears.error} what="the arrears" onRetry={() => void arrears.reload()} />
      ) : !arrears.data?.length ? (
        <FarmEmpty icon={<CheckCircle2 size={20} />} title="No arrears" body="Every collection from tea pay was taken in full." />
      ) : (
        <div data-testid="arrears">
          <p className="mb-3 flex items-start gap-2 text-[13px] text-text-soft">
            <Scale size={15} className="mt-0.5 shrink-0 text-primary-600" aria-hidden="true" />
            Each row is one tea credit's collection for one obligation, cut short so the farmer keeps at least a third of the credit. "Net credit" is the whole credit, shared by every obligation collected from it.
          </p>
          <DataTable columns={COLL} rows={arrears.data} newest={(c) => c.at} columnPicker />
        </div>
      )}
    </div>
  );
}

const BOOK: Column<Advance>[] = [
  { key: "grower", header: "Grower", render: (a) => <GrowerLink grower={a.grower} /> },
  { key: "kind", header: "Kind", render: (a) => <span className="whitespace-nowrap">{ADVANCE_KIND[a.kind]}</span> },
  { key: "status", header: "Status", render: (a) => <Badge tone={ADVANCE_STATUS[a.status].tone} className="whitespace-nowrap">{ADVANCE_STATUS[a.status].label}</Badge> },
  { key: "amount", header: "Amount", className: "text-right", render: (a) => <span className="tabular whitespace-nowrap">{kes(a.amountCents)}</span> },
  { key: "fee", header: "Fee", className: "text-right", render: (a) => <span className="tabular whitespace-nowrap">{kes(a.feeCents)}</span>, hideOnMobile: true, defaultHidden: true },
  { key: "repay", header: "To repay", className: "text-right", render: (a) => <span className="tabular whitespace-nowrap">{kes(a.repayCents)}</span> },
  { key: "repaid", header: "Repaid", className: "text-right", render: (a) => <span className="tabular whitespace-nowrap">{kes(a.repaidCents)}</span> },
  { key: "payDay", header: "Pay day", render: (a) => <span className="whitespace-nowrap">{calendarDate(a.payDay)}</span> },
  { key: "taken", header: "Taken", render: (a) => <span className="whitespace-nowrap">{dateOf(a.createdAt)}</span>, hideOnMobile: true },
  { key: "id", header: "Advance", render: (a) => <span className="font-mono text-[12px] text-text-soft" title={a.id}>{shortId(a.id)}</span>, hideOnMobile: true, defaultHidden: true },
];

const COLL: Column<Collection>[] = [
  { key: "grower", header: "Grower", render: (c) => <GrowerLink grower={c.grower} /> },
  { key: "for", header: "For", render: (c) => <span className="whitespace-nowrap">{OBLIGATION_LABEL[c.obligation]}</span> },
  { key: "net", header: "Net credit", className: "text-right", render: (c) => <span className="tabular whitespace-nowrap">{kes(c.creditNetCents)}</span> },
  { key: "due", header: "Due", className: "text-right", render: (c) => <span className="tabular whitespace-nowrap">{kes(c.wantedCents)}</span> },
  { key: "taken", header: "Collected", className: "text-right", render: (c) => <span className="tabular whitespace-nowrap">{kes(c.amountCents)}</span> },
  { key: "short", header: "Carried over", className: "text-right", render: (c) => <span className={"tabular whitespace-nowrap " + (c.shortfallCents > 0 ? "font-semibold text-warning" : "text-text-faint")}>{kes(c.shortfallCents)}</span> },
  { key: "when", header: "Tea credit", render: (c) => (
      <span className="grid">
        <span className="whitespace-nowrap">{dateOf(c.at)}</span>
        <span className="font-mono text-[11.5px] text-text-faint">{c.creditRef}</span>
      </span>
    ), hideOnMobile: true },
];
