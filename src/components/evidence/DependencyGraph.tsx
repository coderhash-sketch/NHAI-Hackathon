import { useMemo, useState } from 'react';
import { GitBranch } from 'lucide-react';
import type { CascadeGraphEdge, CascadeGraphNode } from '../../lib/types';

interface DependencyGraphProps {
  nodes: CascadeGraphNode[];
  edges: CascadeGraphEdge[];
}

const TIER_STYLES: Record<
  CascadeGraphNode['tier'],
  { fill: string; stroke: string; badge: string; label: string }
> = {
  source: {
    fill: '#0E2942',
    stroke: '#16C7E8',
    badge: '#16C7E8',
    label: 'Source Record',
  },
  direct: {
    fill: '#0E2D38',
    stroke: '#14B8A6',
    badge: '#14B8A6',
    label: 'Direct Link (1-hop)',
  },
  indirect: {
    fill: '#1E1B3A',
    stroke: '#F59E0B',
    badge: '#F59E0B',
    label: 'Indirect Cascade (2-hop)',
  },
};

export function DependencyGraph({ nodes, edges }: DependencyGraphProps) {
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(nodes[0]?.id ?? null);

  const layout = useMemo(() => {
    const byTier: Record<'source' | 'direct' | 'indirect', CascadeGraphNode[]> = {
      source: nodes.filter((n) => n.tier === 'source'),
      direct: nodes.filter((n) => n.tier === 'direct'),
      indirect: nodes.filter((n) => n.tier === 'indirect'),
    };

    const colX = { source: 115, direct: 360, indirect: 605 };
    const maxRows = Math.max(
      byTier.source.length,
      byTier.direct.length,
      byTier.indirect.length,
      1
    );
    const rowGap = 72;
    const svgHeight = Math.max(190, maxRows * rowGap + 48);
    const svgWidth = 720;

    const coords = new Map<string, { x: number; y: number }>();
    (['source', 'direct', 'indirect'] as const).forEach((tier) => {
      const list = byTier[tier];
      const totalH = (list.length - 1) * rowGap;
      const startY = svgHeight / 2 - totalH / 2;
      list.forEach((node, idx) => {
        coords.set(node.id, {
          x: colX[tier],
          y: Math.round(startY + idx * rowGap),
        });
      });
    });

    return { coords, svgWidth, svgHeight };
  }, [nodes]);

  const selectedNode = useMemo(
    () => nodes.find((n) => n.id === selectedNodeId) || nodes[0] || null,
    [nodes, selectedNodeId]
  );

  if (nodes.length === 0) {
    return (
      <div className="p-4 bg-[#07111F] border border-[#20334A] rounded text-xs text-[#91A4B7]">
        No cross-document entity graph edges were resolved for this observation.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex items-center gap-3 text-[#91A4B7]">
          {(['source', 'direct', 'indirect'] as const).map((tier) => (
            <span key={tier} className="inline-flex items-center gap-1.5">
              <span
                className="w-2.5 h-2.5 rounded-full inline-block"
                style={{ backgroundColor: TIER_STYLES[tier].badge }}
              />
              <span>{TIER_STYLES[tier].label}</span>
            </span>
          ))}
        </div>
        <span className="font-mono text-[#91A4B7]">
          {nodes.length} nodes · {edges.length} edges
        </span>
      </div>

      <div className="bg-[#07111F] border border-[#162C46] rounded overflow-x-auto">
        <svg
          viewBox={`0 0 ${layout.svgWidth} ${layout.svgHeight}`}
          className="w-full min-w-[540px]"
          style={{ height: `${Math.min(340, layout.svgHeight)}px` }}
          role="img"
          aria-label="Entity dependency and impact cascade graph"
        >
          <defs>
            <marker
              id="dep-arrow"
              markerWidth="7"
              markerHeight="7"
              refX="6"
              refY="3.5"
              orient="auto"
            >
              <polygon points="0 0, 7 3.5, 0 7" fill="#64748B" />
            </marker>
          </defs>

          {/* Edges */}
          {edges.map((edge) => {
            const p1 = layout.coords.get(edge.source);
            const p2 = layout.coords.get(edge.target);
            if (!p1 || !p2) return null;
            const x1 = p1.x + 86;
            const x2 = p2.x - 86;
            const mx = (x1 + x2) / 2;
            const my = (p1.y + p2.y) / 2;
            const isHighlighted =
              selectedNode && (edge.source === selectedNode.id || edge.target === selectedNode.id);

            return (
              <g key={edge.id}>
                <path
                  d={`M ${x1} ${p1.y} C ${mx} ${p1.y}, ${mx} ${p2.y}, ${x2} ${p2.y}`}
                  fill="none"
                  stroke={isHighlighted ? '#16C7E8' : '#334155'}
                  strokeWidth={isHighlighted ? 2 : 1.3}
                  markerEnd="url(#dep-arrow)"
                />
                <rect
                  x={mx - 40}
                  y={my - 9}
                  width={80}
                  height={16}
                  rx={3}
                  fill="#07111F"
                  stroke={isHighlighted ? '#16C7E8' : '#20334A'}
                />
                <text
                  x={mx}
                  y={my + 2.5}
                  textAnchor="middle"
                  fontSize="9"
                  fontFamily="monospace"
                  fill={isHighlighted ? '#67E8F9' : '#91A4B7'}
                >
                  {edge.relation}
                </text>
              </g>
            );
          })}

          {/* Nodes */}
          {nodes.map((node) => {
            const pos = layout.coords.get(node.id);
            if (!pos) return null;
            const st = TIER_STYLES[node.tier];
            const isSelected = selectedNode?.id === node.id;
            const shortLabel =
              node.label.length > 22 ? `${node.label.slice(0, 20)}..` : node.label;
            const subLabel = `${node.kind.replace(/_/g, ' ')} ${node.chainage ? `· ${node.chainage}` : ''}`;

            return (
              <g
                key={node.id}
                transform={`translate(${pos.x - 86}, ${pos.y - 24})`}
                onClick={() => setSelectedNodeId(node.id)}
                style={{ cursor: 'pointer' }}
              >
                <rect
                  width={172}
                  height={48}
                  rx={6}
                  fill={st.fill}
                  stroke={isSelected ? '#EAF2F8' : st.stroke}
                  strokeWidth={isSelected ? 2 : 1.2}
                />
                <text
                  x={10}
                  y={19}
                  fontSize="11"
                  fontWeight="600"
                  fill="#EAF2F8"
                >
                  {shortLabel}
                </text>
                <text
                  x={10}
                  y={35}
                  fontSize="9.5"
                  fontFamily="monospace"
                  fill="#91A4B7"
                >
                  {subLabel.length > 26 ? `${subLabel.slice(0, 24)}..` : subLabel}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {selectedNode && (
        <div className="p-2.5 bg-[#07111F] border border-[#20334A] rounded flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2">
            <GitBranch className="w-3.5 h-3.5 text-[#16C7E8]" />
            <span className="font-semibold text-[#EAF2F8]">{selectedNode.label}</span>
            <span className="font-mono text-[11px] text-[#91A4B7]">
              ({selectedNode.kind}) · {TIER_STYLES[selectedNode.tier].label}
            </span>
          </div>
          <div className="font-mono text-[11px] text-[#14B8A6]">
            {selectedNode.document_filename || selectedNode.document_type || 'Linked record'}
            {selectedNode.chainage ? ` · Ch. ${selectedNode.chainage}` : ''}
          </div>
        </div>
      )}
    </div>
  );
}
