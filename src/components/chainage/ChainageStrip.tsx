import { formatChainageDisplay } from '../../lib/format';
import type { FindingItem } from '../../lib/types';

interface ChainageStripProps {
  startM: number | null;
  endM: number | null;
  findings: FindingItem[];
  onSelectFinding?: (findingId: string) => void;
}

export function ChainageStrip({ startM, endM, findings, onSelectFinding }: ChainageStripProps) {
  const linearFindings = findings.filter(
    (f) => f.chainage_start_m !== null && f.chainage_end_m !== null
  );
  const nonLinearFindings = findings.filter(
    (f) => f.chainage_start_m === null || f.chainage_end_m === null
  );

  const findingMins = linearFindings.map((f) => f.chainage_start_m!);
  const findingMaxs = linearFindings.map((f) => f.chainage_end_m!);
  const fallbackStart = findingMins.length > 0 ? Math.min(...findingMins) : 0;
  const fallbackEnd = findingMaxs.length > 0 ? Math.max(...findingMaxs) : 10000;

  const spanStart = startM ?? fallbackStart;
  const spanEnd = endM ?? (fallbackEnd > spanStart ? fallbackEnd : spanStart + 10000);
  const span = Math.max(1, spanEnd - spanStart);

  return (
    <div className="bg-[#101F32] border border-[#20334A] rounded-md p-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-xs font-semibold text-[#EAF2F8]">
            Spatial Corridor Chainage Visualisation ({formatChainageDisplay(spanStart)} to{' '}
            {formatChainageDisplay(spanEnd)})
          </h3>
          <p className="text-[11px] text-[#91A4B7] mt-0.5">
            Station-indexed observation spans across the project corridor; select any beacon to inspect evidence
          </p>
        </div>
        <span className="text-xs text-[#91A4B7] font-mono tabular-nums">
          {linearFindings.length} chainage-indexed · {nonLinearFindings.length} project-wide / BOQ
        </span>
      </div>

      {/* Spatial Corridor Profile Grid */}
      <div className="relative h-24 bg-[#07111F] border border-[#20334A] rounded overflow-hidden px-3 py-2">
        {/* Subtle topographic elevation baseline SVG */}
        <svg
          viewBox="0 0 1000 120"
          preserveAspectRatio="none"
          className="absolute inset-0 w-full h-full opacity-45 pointer-events-none"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="corridorFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#16C7E8" stopOpacity="0.24" />
              <stop offset="100%" stopColor="#07111F" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path
            d="M0,92 Q140,78 240,60 T480,74 T760,52 T1000,82 L1000,120 L0,120 Z"
            fill="url(#corridorFill)"
          />
          <path
            d="M0,92 Q140,78 240,60 T480,74 T760,52 T1000,82"
            fill="none"
            stroke="#14B8A6"
            strokeWidth="1.8"
          />
          <line x1="0" y1="88" x2="1000" y2="88" stroke="#20334A" strokeWidth="1.5" strokeDasharray="6 6" />
        </svg>

        {/* Station grid vertical ticks */}
        {[0.25, 0.5, 0.75].map((pct) => (
          <div
            key={pct}
            className="absolute top-0 bottom-0 w-px bg-[#20334A]/60 pointer-events-none"
            style={{ left: `${pct * 100}%` }}
          />
        ))}

        {/* Interactive Finding Nodes */}
        {linearFindings.map((f, idx) => {
          const leftPct = Math.max(
            1,
            Math.min(95, ((f.chainage_start_m! - spanStart) / span) * 100)
          );
          const widthPct = Math.max(
            2.2,
            Math.min(98 - leftPct, ((f.chainage_end_m! - f.chainage_start_m!) / span) * 100)
          );
          const colorHex =
            f.severity === 'critical'
              ? '#EF4444'
              : f.severity === 'major'
                ? '#F59E0B'
                : f.severity === 'minor'
                  ? '#FBBF24'
                  : '#16C7E8';
          const laneRow = idx % 2 === 0 ? 'top-2.5' : 'bottom-3';

          return (
            <button
              key={f.id}
              type="button"
              onClick={() => onSelectFinding?.(f.id)}
              title={`${f.rule_id}: ${f.title} (${formatChainageDisplay(f.chainage_start_m)}–${formatChainageDisplay(f.chainage_end_m)})`}
              className={`absolute ${laneRow} h-6 px-2 rounded border text-[10px] font-mono font-semibold text-[#EAF2F8] flex items-center gap-1.5 transition-transform hover:scale-105 cursor-pointer whitespace-nowrap`}
              style={{
                left: `${leftPct}%`,
                minWidth: `${Math.max(widthPct, 5)}%`,
                backgroundColor: `${colorHex}26`,
                borderColor: colorHex,
              }}
            >
              <span className="text-[#EAF2F8]">{f.rule_id}</span>
            </button>
          );
        })}
      </div>

      <div className="flex justify-between text-[11px] font-mono tabular-nums text-[#91A4B7]">
        <span>Ch. {formatChainageDisplay(spanStart)}</span>
        <span>Ch. {formatChainageDisplay(Math.round(spanStart + span * 0.25))}</span>
        <span>Ch. {formatChainageDisplay(Math.round(spanStart + span * 0.5))}</span>
        <span>Ch. {formatChainageDisplay(Math.round(spanStart + span * 0.75))}</span>
        <span>Ch. {formatChainageDisplay(spanEnd)}</span>
      </div>

      {nonLinearFindings.length > 0 && (
        <div className="pt-2 border-t border-[#20334A] flex flex-wrap items-center gap-2 text-[11px]">
          <span className="text-[#91A4B7]">Project-wide / BOQ findings:</span>
          {nonLinearFindings.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => onSelectFinding?.(f.id)}
              className="px-2 py-0.5 rounded bg-[#07111F] border border-[#20334A] hover:border-[#16C7E8] font-mono text-[#16C7E8] transition-colors"
            >
              {f.rule_id} ({f.severity})
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
