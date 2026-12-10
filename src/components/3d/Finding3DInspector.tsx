import { useState } from 'react';
import { RotateCcw, Compass } from 'lucide-react';
import { formatChainageSpan, formatReviewStatus } from '../../lib/format';
import type { FindingItem } from '../../lib/types';
import { SeverityTag } from '../shared/SeverityTag';
import { InfrastructureScene } from './InfrastructureScene';
import { CameraControls, type CameraPreset } from './CameraControls';
import { ProceduralAssetSwitch, type InfrastructureAssetId } from './ModelViewer';

interface Finding3DInspectorProps {
  finding: FindingItem;
  onOpenTwin?: () => void;
}

function resolveEntityAssetId(finding: FindingItem): InfrastructureAssetId {
  const cascadeKinds = (finding.cascade || []).map((c) => c.kind.toLowerCase()).join(' ');
  const text = `${finding.title} ${finding.description} ${cascadeKinds}`.toLowerCase();

  if (text.includes('culvert') || text.includes('drain')) return 'culvert';
  if (text.includes('cable') && text.includes('bridge')) return 'cable_stayed_bridge';
  if (text.includes('bridge')) return 'concrete_bridge';
  if (text.includes('flyover') || text.includes('vup') || text.includes('underpass')) {
    return text.includes('underpass') || text.includes('vup') ? 'underpass' : 'elevated_flyover';
  }
  if (text.includes('interchange')) return 'highway_interchange';
  if (text.includes('retaining')) return 'retaining_wall';
  if (text.includes('toll')) return 'toll_plaza';
  if (text.includes('tcs') || text.includes('carriageway') || text.includes('width') || text.includes('lane')) {
    return 'four_lane_highway';
  }
  return 'six_lane_expressway';
}

function getSeverityColor(severity: string): string {
  switch (severity) {
    case 'critical':
      return '#EF4444';
    case 'major':
      return '#F59E0B';
    case 'minor':
      return '#FBBF24';
    default:
      return '#16C7E8';
  }
}

export function Finding3DInspector({ finding, onOpenTwin }: Finding3DInspectorProps) {
  const assetId = resolveEntityAssetId(finding);
  const highlightColor = getSeverityColor(finding.severity);
  const [wireframe, setWireframe] = useState(false);
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>({
    position: [22, 13, 26],
    target: [0, 2, 0],
  });

  const primaryCascade = finding.cascade?.[0];
  const entityIdentifier = primaryCascade
    ? `${primaryCascade.kind}${primaryCascade.identifier ? ` · ${primaryCascade.identifier}` : ''}`
    : `${finding.rule_id} Corridor Target`;
  const docRefs = Array.from(
    new Set(finding.evidence_locations.map((e) => e.document_filename))
  );

  return (
    <div className="bg-[#101F32] border border-[#20334A] rounded-md overflow-hidden">
      <div className="px-4 py-3 border-b border-[#20334A] bg-[#0B1525] flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          <Compass className="w-4 h-4 text-[#16C7E8] shrink-0" />
          <span className="font-semibold text-[#EAF2F8]">3D Infrastructure Section Inspection</span>
          <span className="text-[#91A4B7] font-mono">· {entityIdentifier}</span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setWireframe((w) => !w)}
            className={`px-2.5 py-1 text-[11px] rounded border whitespace-nowrap ${
              wireframe
                ? 'bg-[#16C7E8]/15 border-[#16C7E8] text-[#16C7E8]'
                : 'bg-[#101F32] border-[#20334A] text-[#EAF2F8] hover:border-[#16C7E8]'
            }`}
          >
            {wireframe ? 'Solid PBR' : 'Structural Wireframe'}
          </button>
          <button
            type="button"
            onClick={() =>
              setCameraPreset({
                position: [22, 13, 26],
                target: [0, 2, 0],
              })
            }
            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] bg-[#101F32] border border-[#20334A] text-[#EAF2F8] rounded hover:border-[#16C7E8] whitespace-nowrap"
          >
            <RotateCcw className="w-3 h-3" />
            Reset Camera
          </button>
          {onOpenTwin && (
            <button
              type="button"
              onClick={onOpenTwin}
              className="px-2.5 py-1 text-[11px] bg-[#16C7E8] text-[#07111F] font-semibold rounded hover:bg-[#38D4F0] whitespace-nowrap"
            >
              Open Full Corridor Twin
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 items-stretch">
        <div className="lg:col-span-8 relative h-[280px] bg-[#07111F]">
          <InfrastructureScene
            cameraPosition={[22, 13, 26]}
            lightingMode="studio"
            fogDensity={0.005}
            compactFallback={true}
            className="w-full h-full"
          >
            <mesh position={[0, -0.02, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
              <planeGeometry args={[100, 100]} />
              <meshStandardMaterial color="#081424" roughness={0.92} />
            </mesh>
            <gridHelper args={[80, 24, '#16C7E8', '#152B45']} position={[0, 0.01, 0]} />

            <ProceduralAssetSwitch assetId={assetId} wireframe={wireframe} />

            {/* Highlighted Affected Infrastructure Section Envelope */}
            <group position={[0, 0.15, 0]}>
              <mesh position={[0, 2.2, 0]}>
                <boxGeometry args={[17.5, 4.6, 13.5]} />
                <meshStandardMaterial
                  color={highlightColor}
                  emissive={highlightColor}
                  emissiveIntensity={0.65}
                  transparent
                  opacity={0.14}
                  depthWrite={false}
                />
              </mesh>
              {[-8.8, 8.8].map((x) => (
                <mesh key={x} position={[x, 0.18, 0]}>
                  <boxGeometry args={[0.22, 0.18, 13.8]} />
                  <meshBasicMaterial color={highlightColor} />
                </mesh>
              ))}
            </group>

            <CameraControls
              preset={cameraPreset}
              autoRotate={true}
              autoRotateSpeed={0.5}
              minDistance={10}
              maxDistance={60}
            />
          </InfrastructureScene>

          <div className="absolute bottom-2.5 left-3 px-2.5 py-1 bg-[#07111F]/90 border border-[#20334A] rounded text-[10px] font-mono text-[#91A4B7] pointer-events-none">
            Illustrative Entity Section Highlight · Orbit &amp; Zoom Enabled
          </div>
        </div>

        {/* Structured Telemetry Readout */}
        <div className="lg:col-span-4 p-4 bg-[#101F32] border-t lg:border-t-0 lg:border-l border-[#20334A] space-y-2.5 text-xs flex flex-col justify-between">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <SeverityTag severity={finding.severity} />
              <span className="font-mono text-[#16C7E8]">{finding.rule_id}</span>
            </div>

            <div className="pt-2 border-t border-[#20334A] space-y-1.5">
              <div className="flex justify-between gap-2">
                <span className="text-[#91A4B7]">Finding ID</span>
                <span className="font-mono text-[#EAF2F8] truncate max-w-[160px]" title={finding.id}>
                  {finding.id.slice(0, 13)}…
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#91A4B7]">Chainage</span>
                <span className="font-mono text-[#16C7E8] tabular-nums">
                  {formatChainageSpan(finding.chainage_start_m, finding.chainage_end_m)}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#91A4B7]">Entity Identifier</span>
                <span className="font-mono text-[#EAF2F8] text-right truncate max-w-[175px]">
                  {entityIdentifier}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#91A4B7]">Review Status</span>
                <span className="font-medium text-[#14B8A6]">
                  {formatReviewStatus(finding.status)}
                </span>
              </div>
            </div>
          </div>

          <div className="pt-2 border-t border-[#20334A]">
            <div className="text-[11px] font-semibold text-[#EAF2F8] mb-1">
              Related Document References
            </div>
            <div className="space-y-1 text-[11px] font-mono text-[#91A4B7]">
              {docRefs.map((fn) => (
                <div key={fn} className="truncate">
                  · {fn}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
