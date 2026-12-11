import { useEffect, useState } from 'react';
import { Table, Calculator } from 'lucide-react';
import { api } from '../../lib/api';
import type { EvidenceLocation } from '../../lib/types';

interface SheetCell {
  address: string;
  col: number;
  value: string;
  formula?: string | null;
  numFmt?: string | null;
  mergedRange?: string | null;
}

interface WorkbookEvidenceGridProps {
  label: string;
  location: EvidenceLocation;
}

export function WorkbookEvidenceGrid({ label, location }: WorkbookEvidenceGridProps) {
  const [sheetNames, setSheetNames] = useState<string[]>([]);
  const [activeSheet, setActiveSheet] = useState<string>(location.sheet_name || '');
  const [rows, setRows] = useState<Array<{ row_number: number; cells: SheetCell[] }>>([]);
  const [merges, setMerges] = useState<string[]>([]);
  const [selectedCell, setSelectedCell] = useState<SheetCell | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setActiveSheet(location.sheet_name || '');
  }, [location.id, location.sheet_name]);

  useEffect(() => {
    let cancelled = false;
    async function loadSheet() {
      setLoading(true);
      setError(null);
      try {
        const res = await api.getSheetPreview(location.document_id, activeSheet || undefined);
        if (cancelled) return;
        setSheetNames(res.sheet_names);
        setActiveSheet(res.active_sheet);
        setRows(res.rows);
        setMerges(res.merges || []);

        const cited = res.rows
          .flatMap((r) => r.cells)
          .find(
            (c) =>
              res.active_sheet === location.sheet_name &&
              location.cell_address &&
              c.address === location.cell_address
          );
        setSelectedCell(cited || res.rows[0]?.cells[0] || null);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Unable to load workbook sheet.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void loadSheet();
    return () => {
      cancelled = true;
    };
  }, [location.document_id, location.sheet_name, location.cell_address, activeSheet]);

  return (
    <div className="flex flex-col bg-[#101F32] border border-[#20334A] rounded-md overflow-hidden h-full">
      <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-[#162C46] bg-[#07111F]">
        <div className="min-w-0">
          <div className="text-xs font-semibold text-[#EAF2F8] truncate flex items-center gap-1.5">
            <Table className="w-3.5 h-3.5 text-[#14B8A6] shrink-0" />
            <span className="text-[#16C7E8]">{label}</span> · {location.document_filename}
          </div>
          <div className="text-[11px] text-[#91A4B7] font-mono truncate">
            {location.sheet_name || 'Sheet'}!{location.cell_address || '—'} · {location.locator_text || ''}
          </div>
        </div>
        {sheetNames.length > 0 && (
          <div className="flex items-center gap-1 overflow-x-auto">
            {sheetNames.map((sn) => (
              <button
                key={sn}
                type="button"
                onClick={() => setActiveSheet(sn)}
                className={`px-2 py-1 text-[11px] font-medium rounded whitespace-nowrap shrink-0 transition-colors ${
                  sn === activeSheet
                    ? 'bg-[#16C7E8] text-[#07111F] font-semibold'
                    : 'bg-[#12243A] border border-[#24446B] text-[#91A4B7] hover:text-[#EAF2F8]'
                }`}
              >
                {sn}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Formula & Cell Metadata Bar */}
      <div className="px-3 py-1.5 bg-[#0B1525] border-b border-[#162C46] flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
        <div className="flex items-center gap-2 min-w-0">
          <Calculator className="w-3.5 h-3.5 text-[#16C7E8] shrink-0" />
          <span className="px-1.5 py-0.5 bg-[#12243A] border border-[#24446B] rounded text-[#16C7E8]">
            {selectedCell ? `${activeSheet}!${selectedCell.address}` : 'No cell selected'}
          </span>
          <span className="text-[#EAF2F8] truncate">
            {selectedCell?.formula
              ? selectedCell.formula
              : selectedCell?.value
                ? `= "${selectedCell.value}"`
                : '—'}
          </span>
        </div>
        <div className="flex items-center gap-2 text-[10px] text-[#91A4B7] shrink-0">
          {selectedCell?.numFmt && (
            <span className="px-1.5 py-0.5 bg-[#101F32] border border-[#20334A] rounded">
              fmt: {selectedCell.numFmt}
            </span>
          )}
          {selectedCell?.mergedRange && (
            <span className="px-1.5 py-0.5 bg-[#F59E0B]/15 border border-[#F59E0B]/40 text-[#FCD34D] rounded">
              merged: {selectedCell.mergedRange}
            </span>
          )}
          {merges.length > 0 && !selectedCell?.mergedRange && (
            <span>{merges.length} merged range(s)</span>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-auto bg-[#07111F] p-2 min-h-[320px] max-h-[520px]">
        {loading && <div className="h-48 bg-[#12243A] animate-pulse rounded" />}
        {error && (
          <div className="p-3 text-xs text-[#FCA5A5] bg-[#EF4444]/10 border border-[#EF4444]/40 rounded">
            {error}
          </div>
        )}
        {!loading && !error && (
          <table className="w-full border-collapse text-xs font-mono tabular-nums">
            <tbody>
              {rows.map((r) => (
                <tr
                  key={r.row_number}
                  className={
                    r.row_number === 1
                      ? 'bg-[#12243A] font-semibold text-[#EAF2F8]'
                      : 'hover:bg-[#0F2136]'
                  }
                >
                  <td className="px-2 py-1.5 border border-[#162C46] text-[#91A4B7] text-[10px] w-8 text-right select-none">
                    {r.row_number}
                  </td>
                  {r.cells.map((c) => {
                    const isCited =
                      activeSheet === location.sheet_name && c.address === location.cell_address;
                    const isSelected = selectedCell?.address === c.address;
                    return (
                      <td
                        key={c.address}
                        onClick={() => setSelectedCell(c)}
                        className={`px-2 py-1.5 border border-[#162C46] whitespace-nowrap cursor-pointer transition-colors ${
                          isCited
                            ? 'bg-[#16C7E8]/20 ring-2 ring-[#16C7E8] text-[#EAF2F8] font-semibold'
                            : isSelected
                              ? 'bg-[#14B8A6]/15 ring-1 ring-[#14B8A6] text-[#EAF2F8]'
                              : 'text-[#C2D1DF]'
                        }`}
                        title={
                          [
                            c.address,
                            c.formula ? `Formula: ${c.formula}` : null,
                            c.mergedRange ? `Merged: ${c.mergedRange}` : null,
                          ]
                            .filter(Boolean)
                            .join(' | ')
                        }
                      >
                        <span>{c.value}</span>
                        {c.formula && (
                          <span className="ml-1 text-[9px] text-[#14B8A6]" title={c.formula}>
                            fx
                          </span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
