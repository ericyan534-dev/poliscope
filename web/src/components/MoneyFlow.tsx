// Two flows, kept apart because they are different kinds of money: lobbying spending by clients whose filings name
// the bill, and the sources of the sponsors' campaign money. Drawn with d3-sankey; ranked bars on narrow screens.
import { sankey, sankeyLinkHorizontal, type SankeyLink, type SankeyNode } from 'd3-sankey';
import { useEffect, useRef, useState } from 'react';
import type { InfluenceReport } from '../../../shared/types.ts';
import { money } from '../lib/format.ts';

interface FlowDatum {
  from: string;
  to: string;
  value: number;
}

interface NodeExtra {
  name: string;
  side: 'left' | 'right';
}
interface LinkExtra {
  colour: string;
}

function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T | null>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.round(e!.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

function Sankey({
  data,
  colourOf,
  title,
  amountOf,
}: {
  data: FlowDatum[];
  colourOf: (d: FlowDatum) => string;
  title: string;
  /** Overrides a node's amount label; sums that overlap must not be added up into a total. */
  amountOf?: (name: string, value: number) => string;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const names = Array.from(new Set(data.flatMap((d) => [d.from, d.to])));
  const leftNames = new Set(data.map((d) => d.from));
  const rightCount = names.length - leftNames.size;
  const height = Math.max(240, Math.min(560, Math.max(leftNames.size, rightCount) * 52));
  let content = null;
  if (width > 0) {
    // Room for a 15 px label and its amount on each side; long names are shortened rather than clipped.
    const labelRoom = Math.min(360, width * 0.36);
    const layout = sankey<NodeExtra, LinkExtra>()
      .nodeId((n) => n.name)
      .nodeWidth(12)
      // Keep the order given: sources in a fixed order, the sponsor first, then members by receipts.
      .nodeSort(() => 0)
      .nodePadding(24)
      .extent([
        [labelRoom, 8],
        [width - labelRoom, height - 8],
      ]);
    const graph = layout({
      nodes: names.map((name) => ({ name, side: leftNames.has(name) ? 'left' : 'right' as const })) as NodeExtra[],
      links: data.map((d) => ({ source: d.from, target: d.to, value: d.value, colour: colourOf(d) })),
    });
    content = (
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={title}>
        <g fill="none">
          {graph.links.map((l: SankeyLink<NodeExtra, LinkExtra>, i) => (
            <path key={i} d={sankeyLinkHorizontal()(l) ?? ''} stroke={l.colour} strokeOpacity={0.45} strokeWidth={Math.max(1.5, l.width ?? 1)}>
              <title>
                {(l.source as SankeyNode<NodeExtra, LinkExtra>).name} to {(l.target as SankeyNode<NodeExtra, LinkExtra>).name}: {money(l.value)}
              </title>
            </path>
          ))}
        </g>
        {graph.nodes.map((n: SankeyNode<NodeExtra, LinkExtra>) => {
          const x0 = n.x0 ?? 0;
          const x1 = n.x1 ?? 0;
          const y0 = n.y0 ?? 0;
          const y1 = n.y1 ?? 0;
          const left = n.side === 'left';
          return (
            <g key={n.name}>
              <rect x={x0} y={y0} width={x1 - x0} height={Math.max(2, y1 - y0)} rx={3} fill="#1b1f24" />
              <text
                x={left ? x0 - 8 : x1 + 8}
                y={(y0 + y1) / 2 + 4 - (wrapName(n.name).length - 1) * 9}
                textAnchor={left ? 'end' : 'start'}
              >
                {wrapName(n.name).map((line, i, all) => (
                  <tspan key={i} x={left ? x0 - 8 : x1 + 8} dy={i === 0 ? 0 : 18} className="flow-label strong">
                    {line}
                    {i === all.length - 1 && (
                      <tspan className="flow-amount"> {amountOf ? amountOf(n.name, n.value ?? 0) : money(n.value ?? 0)}</tspan>
                    )}
                  </tspan>
                ))}
              </text>
            </g>
          );
        })}
      </svg>
    );
  }
  return (
    // The diagram's height is known before its width is measured, so the space is held from the first frame.
    <div className="flow-wrap" ref={ref} style={{ minHeight: height }}>
      {content}
    </div>
  );
}

function Bars({ items, colour }: { items: { label: string; value: number }[]; colour: string }) {
  const max = Math.max(...items.map((i) => i.value), 1);
  return (
    <ul className="bars">
      {items.map((i) => (
        <li key={i.label}>
          <span className="row">
            <span>{i.label}</span>
            <strong>{money(i.value)}</strong>
          </span>
          <span className="bar" aria-hidden="true">
            <span style={{ width: `${(i.value / max) * 100}%`, background: colour }} />
          </span>
        </li>
      ))}
    </ul>
  );
}

// Campaign money keeps to the grey family; amber is reserved for lobbying and the line colours for chambers.
const SOURCE_COLOUR: Record<string, string> = {
  Individuals: '#4f585e',
  'PACs and committees': '#2c3238',
  'Party committees': '#8a939b',
  'The candidate': '#a7afb6',
  'Transfers and other receipts': '#c6ccd3',
};

export function MoneyFlow({ report, citation }: { report: InfluenceReport; citation: string }) {
  const [wrapRef, width] = useWidth<HTMLDivElement>();
  const narrow = width > 0 && width < 640;

  const clients = report.lobbying.clients.filter((c) => c.total > 0);
  const top = clients.slice(0, 8);
  const rest = clients.slice(8);
  const lobby: FlowDatum[] = top.map((c) => ({ from: c.client, to: citation, value: c.total }));
  if (rest.length > 0) lobby.push({ from: `${rest.length} more clients`, to: citation, value: rest.reduce((n, c) => n + c.total, 0) });

  const funded = report.finance.rows.filter((r) => (r.receipts ?? 0) > 0);
  const members = [
    ...funded.filter((r) => r.role === 'Sponsor'),
    ...funded.filter((r) => r.role !== 'Sponsor').sort((a, b) => (b.receipts ?? 0) - (a.receipts ?? 0)),
  ].slice(0, 6);
  const SOURCES = ['Individuals', 'PACs and committees', 'Party committees', 'The candidate', 'Transfers and other receipts'];
  const unsorted: FlowDatum[] = [];
  for (const m of members) {
    const label = `${m.member.name}${m.role === 'Sponsor' ? ' (sponsor)' : ''}`;
    const parts: [string, number | null][] = [
      ['Individuals', m.individual],
      ['PACs and committees', m.pac],
      ['Party committees', m.party],
      ['The candidate', m.self],
    ];
    for (const [source, v] of parts) if (v && v > 0) unsorted.push({ from: source, to: label, value: v });
    // Transfers from other committees and loans make up the rest of total receipts.
    const other = (m.receipts ?? 0) - parts.reduce((n, [, v]) => n + (v ?? 0), 0);
    if (other > 1) unsorted.push({ from: 'Transfers and other receipts', to: label, value: other });
  }
  // Nodes are created in first-seen order: list one link per source first, in the fixed source order.
  const campaign: FlowDatum[] = [
    ...SOURCES.flatMap((src) => unsorted.filter((d) => d.from === src).slice(0, 1)),
    ...unsorted.filter((d) => !SOURCES.flatMap((src) => unsorted.filter((x) => x.from === src).slice(0, 1)).includes(d)),
  ];

  return (
    <div ref={wrapRef}>
      <section className="panel" aria-labelledby="lobby-flow">
        <h2 id="lobby-flow">Who lobbied on {citation}</h2>
        <p className="ledger-note">
          Each band is a client whose lobbying reports name the bill, sized by the sum as filed. These sums cover every
          issue on those filings, and a firm’s income and its client’s own expenses can overlap.
        </p>
        {report.lobbying.available && report.lobbying.note && <p className="ledger-note">{report.lobbying.note}</p>}
        {!report.lobbying.available ? (
          <p className="law-text">{report.lobbying.note}</p>
        ) : lobby.length === 0 ? (
          <p className="law-text">No lobbying report from these years names {citation} with an amount attached.</p>
        ) : narrow ? (
          <Bars items={lobby.map((d) => ({ label: d.from, value: d.value }))} colour="var(--lobby)" />
        ) : (
          <Sankey
            data={lobby}
            colourOf={() => '#ed8b00'}
            title={`Lobbying clients whose filings name ${citation}, by sum as filed`}
            amountOf={(name, value) => (name === citation ? `${report.lobbying.filingCount} reports name it` : money(value))}
          />
        )}
      </section>
      <section className="panel" aria-labelledby="campaign-flow">
        <h2 id="campaign-flow">Where the sponsors’ campaign money came from</h2>
        <p className="ledger-note">
          The sponsor and the cosponsors who raised the most in the {report.finance.cycle} cycle, by source of receipts.
          This is money given to their campaigns, separate from lobbying.
        </p>
        {campaign.length === 0 ? (
          <p className="law-text">The FEC has no receipts on file for these members in this cycle.</p>
        ) : narrow ? (
          <Bars items={members.map((m) => ({ label: `${m.member.name}${m.role === 'Sponsor' ? ' (sponsor)' : ''}`, value: m.receipts ?? 0 }))} colour="var(--money)" />
        ) : (
          <Sankey data={campaign} colourOf={(d) => SOURCE_COLOUR[d.from] ?? '#4f585e'} title="Campaign receipts of the sponsor and top cosponsors, by source" />
        )}
      </section>
    </div>
  );
}

/** A name in lines of about 28 characters at word breaks, at most two; a longer name ends its second line early. */
function wrapName(name: string): string[] {
  const words = name.split(/\s+/);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    if (cur && `${cur} ${w}`.length > 28) {
      lines.push(cur);
      cur = w;
    } else cur = cur ? `${cur} ${w}` : w;
  }
  if (cur) lines.push(cur);
  if (lines.length <= 2) return lines;
  return [lines[0]!, `${lines.slice(1).join(' ').slice(0, 26).replace(/\s+\S*$/, '')}…`];
}
