import { AlertOctagon, AlertTriangle, Info, ShieldAlert } from 'lucide-react';

interface SeverityTagProps {
  severity: 'critical' | 'major' | 'minor' | 'advisory' | string;
}

export function SeverityTag({ severity }: SeverityTagProps) {
  const s = severity.toLowerCase();
  if (s === 'critical') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#FCA5A5] whitespace-nowrap shrink-0">
        <AlertOctagon className="w-3.5 h-3.5 text-[#EF4444] shrink-0" />
        Critical
      </span>
    );
  }
  if (s === 'major') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#FCD34D] whitespace-nowrap shrink-0">
        <ShieldAlert className="w-3.5 h-3.5 text-[#F59E0B] shrink-0" />
        Major
      </span>
    );
  }
  if (s === 'minor') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#FDE68A] whitespace-nowrap shrink-0">
        <AlertTriangle className="w-3.5 h-3.5 text-[#FBBF24] shrink-0" />
        Minor
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#67E8F9] whitespace-nowrap shrink-0">
      <Info className="w-3.5 h-3.5 text-[#16C7E8] shrink-0" />
      Advisory
    </span>
  );
}
