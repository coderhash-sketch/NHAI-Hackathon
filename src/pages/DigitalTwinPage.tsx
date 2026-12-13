import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Box,
  ChevronDown,
  ChevronUp,
  Compass,
  Eye,
  Globe,
  Info,
  Layers,
  Maximize2,
  Minimize2,
  Moon,
  Move,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Sun,
  Sunrise,
  Sunset,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  formatChainageDisplay,
  formatChainageSpan,
  formatCostRange,
  formatReviewStatus,
} from '../lib/format';
import type { FindingItem, ProjectEntityItem, ProjectSummary } from '../lib/types';
import { SeverityTag } from '../components/shared/SeverityTag';
import { LoadingFallback } from '../components/3d/LoadingFallback';
import type { CameraPreset, ZoomCommand } from '../components/3d/CameraControls';
import type { LightingPreset } from '../components/3d/SceneLighting';
import type { TrafficDensity } from '../components/3d/TrafficSystem';
import {
  chainageToZ,
  type CorridorSectionSpec,
  type DigitalTwinLayers,
} from '../components/3d/ChainageVisualization';
import {
  INFRASTRUCTURE_MODEL_CATALOG,
  type InfrastructureAssetMeta,
} from '../components/3d/ModelViewer';
import {
  INFRASTRUCTURE_WORLDS,
  type InfrastructureWorldId,
  type InfrastructureWorldMeta,
} from '../components/3d/worlds/worldTypes';

const LazyCorridorTwinCanvas = lazy(() =>
  import('../components/3d/CorridorTwinCanvas').then((m) => ({ default: m.CorridorTwinCanvas }))
);
const LazyModelViewer = lazy(() =>
  import('../components/3d/ModelViewer').then((m) => ({ default: m.ModelViewer }))
);
const LazyInfrastructureWorldCanvas = lazy(() =>
  import('../components/3d/worlds/InfrastructureWorldCanvas').then((m) => ({
    default: m.InfrastructureWorldCanvas,
  }))
);

interface DigitalTwinPageProps {
  project?: ProjectSummary | null;
  findings?: FindingItem[];
  entities?: ProjectEntityItem[];
  initialMode?: 'twin' | 'library';
  onInspectFinding?: (findingId: string) => void;
}

export function DigitalTwinPage({
  project,
  findings = [],
  entities = [],
  initialMode = 'twin',
  onInspectFinding,
}: DigitalTwinPageProps) {
  const [mode, setMode] = useState<'twin' | 'library'>(initialMode);

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  const inferredBounds = useMemo(() => {
    const starts: number[] = [];
    const ends: number[] = [];
    for (const ent of entities) {
      if (ent.chainage_start_m !== null) starts.push(ent.chainage_start_m);
      if (ent.chainage_end_m !== null) ends.push(ent.chainage_end_m);
    }
    for (const f of findings) {
      if (f.chainage_start_m !== null) starts.push(f.chainage_start_m);
      if (f.chainage_end_m !== null) ends.push(f.chainage_end_m);
    }
    const minS = starts.length > 0 ? Math.min(...starts) : 0;
    const maxE = ends.length > 0 ? Math.max(...ends) : minS + 10000;
    const s = project?.start_chainage_m ?? minS;
    const e = project?.end_chainage_m ?? (maxE > s ? maxE : s + 10000);
    return { startM: s, endM: e > s ? e : s + 10000 };
  }, [project?.start_chainage_m, project?.end_chainage_m, entities, findings]);

  const startM = inferredBounds.startM;
  const endM = inferredBounds.endM;

  const chainageStops = useMemo(() => {
    const count = 8;
    const span = Math.max(100, endM - startM);
    const stops: number[] = [];
    for (let i = 0; i < count; i++) {
      const val = i === count - 1 ? endM : Math.round((startM + (span * i) / (count - 1)) / 10) * 10;
      if (stops.length === 0 || stops[stops.length - 1] !== val) {
        stops.push(val);
      }
    }
    return stops;
  }, [startM, endM]);

  // Digital Twin state
  const [layers, setLayers] = useState<DigitalTwinLayers>({
    carriageway: true,
    structures: true,
    interchanges: true,
    entities: true,
    discrepancies: true,
  });
  const [selectedFinding, setSelectedFinding] = useState<FindingItem | null>(null);
  const [selectedSection, setSelectedSection] = useState<CorridorSectionSpec | null>(null);
  const [selectedEntity, setSelectedEntity] = useState<ProjectEntityItem | null>(null);
  const [activeChainageM, setActiveChainageM] = useState<number | null>(startM);

  useEffect(() => {
    setSelectedFinding(null);
    setSelectedSection(null);
    setSelectedEntity(null);
    setActiveChainageM(startM);
  }, [project?.id, startM]);
  const [twinCamSeq, setTwinCamSeq] = useState(1);
  const [cameraPreset, setCameraPreset] = useState<CameraPreset | null>({
    position: [44, 24, 52],
    target: [0, 2, 0],
    seq: 1,
  });
  const [twinZoomCmd, setTwinZoomCmd] = useState<ZoomCommand | null>(null);
  const [twinInteraction, setTwinInteraction] = useState<'rotate' | 'pan'>('rotate');
  const [twinAutoOrbit, setTwinAutoOrbit] = useState(false);
  const [twinLighting, setTwinLighting] = useState<LightingPreset>('night');
  const [twinTrafficPlaying, setTwinTrafficPlaying] = useState(true);
  const [twinTrafficDensity, setTwinTrafficDensity] = useState<TrafficDensity>('medium');
  const [twinTrafficSpeed, setTwinTrafficSpeed] = useState(1);
  const [twinTrafficRestartSeq, setTwinTrafficRestartSeq] = useState(0);
  const [fullscreenTwin, setFullscreenTwin] = useState(false);
  const [dockCollapsed, setDockCollapsed] = useState(false);

  // Explorer mode state: 6 Interactive 3D Worlds vs 12 Standard Assets
  const [explorerTab, setExplorerTab] = useState<'worlds' | 'assets'>('worlds');
  const [selectedWorldId, setSelectedWorldId] = useState<InfrastructureWorldId>('forest_expressway');
  const [activeWorldStage, setActiveWorldStage] = useState<boolean>(true);
  const [previewWorldModal, setPreviewWorldModal] = useState<InfrastructureWorldMeta | null>(null);
  const [fullscreenWorld, setFullscreenWorld] = useState(false);

  // Model Library state (12 infrastructure assets)
  const [selectedAsset, setSelectedAsset] = useState<InfrastructureAssetMeta>(
    INFRASTRUCTURE_MODEL_CATALOG[0]
  );
  const [wireframe, setWireframe] = useState(false);
  const [autoRotate, setAutoRotate] = useState(true);
  const [modelCameraPreset, setModelCameraPreset] = useState<CameraPreset | null>({
    position: [24, 14, 28],
    target: [0, 2, 0],
  });
  const [fullscreenModel, setFullscreenModel] = useState(false);

  const visibleFindings = useMemo(() => findings, [findings]);

  const sectionFindings = useMemo(() => {
    if (!selectedSection) return [];
    return visibleFindings.filter((f) => {
      if (f.chainage_start_m === null) return false;
      const fEnd = f.chainage_end_m ?? f.chainage_start_m;
      return f.chainage_start_m <= selectedSection.endM && fEnd >= selectedSection.startM;
    });
  }, [selectedSection, visibleFindings]);

  function setTwinViewPreset(position: [number, number, number], target: [number, number, number]) {
    const nextSeq = twinCamSeq + 1;
    setTwinCamSeq(nextSeq);
    setCameraPreset({ position, target, seq: nextSeq });
  }

  function focusChainage(chainageM: number) {
    const z = chainageToZ(chainageM, startM, endM);
    setActiveChainageM(chainageM);
    setTwinViewPreset([28, 15, z + 24], [0, 1.5, z]);
  }

  function handleSelectFinding(f: FindingItem, zPos: number) {
    setSelectedFinding(f);
    setSelectedSection(null);
    setSelectedEntity(null);
    setActiveChainageM(f.chainage_start_m);
    setTwinViewPreset([22, 13, zPos + 18], [-4, 2.5, zPos]);
  }

  function handleSelectSection(sec: CorridorSectionSpec) {
    setSelectedSection(sec);
    setSelectedFinding(null);
    setSelectedEntity(null);
    const midZ = (sec.zStart + sec.zEnd) / 2;
    setActiveChainageM(Math.round((sec.startM + sec.endM) / 2));
    setTwinViewPreset([32, 18, midZ + 28], [0, 1.5, midZ]);
  }

  function handleSelectEntity(ent: ProjectEntityItem, zPos: number) {
    setSelectedEntity(ent);
    setSelectedFinding(null);
    setSelectedSection(null);
    setActiveChainageM(ent.chainage_start_m);
    setTwinViewPreset([20, 12, zPos + 16], [0, 1.5, zPos]);
  }

  const hasInfoPanel = Boolean(selectedFinding || selectedSection || selectedEntity);

  const renderTwinToolbar = () => (
    <div className="bg-[#0B1525] border-t border-[#20334A] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => setTwinInteraction('rotate')}
          className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] rounded border whitespace-nowrap ${
            twinInteraction === 'rotate'
              ? 'bg-[#101F32] border-[#16C7E8] text-[#16C7E8]'
              : 'bg-[#07111F] border-[#20334A] text-[#91A4B7] hover:text-[#EAF2F8]'
          }`}
        >
          <Compass className="w-3 h-3" />
          Rotate
        </button>
        <button
          type="button"
          onClick={() => setTwinInteraction('pan')}
          className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] rounded border whitespace-nowrap ${
            twinInteraction === 'pan'
              ? 'bg-[#101F32] border-[#16C7E8] text-[#16C7E8]'
              : 'bg-[#07111F] border-[#20334A] text-[#91A4B7] hover:text-[#EAF2F8]'
          }`}
        >
          <Move className="w-3 h-3" />
          Pan
        </button>
        <button
          type="button"
          onClick={() => setTwinZoomCmd((p) => ({ delta: -1, seq: (p?.seq ?? 0) + 1 }))}
          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] bg-[#07111F] border border-[#20334A] text-[#EAF2F8] rounded hover:border-[#16C7E8] whitespace-nowrap"
        >
          <ZoomIn className="w-3 h-3" />
          Zoom
        </button>
        <button
          type="button"
          onClick={() => setTwinZoomCmd((p) => ({ delta: 1, seq: (p?.seq ?? 0) + 1 }))}
          aria-label="Zoom Out"
          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] bg-[#07111F] border border-[#20334A] text-[#EAF2F8] rounded hover:border-[#16C7E8] whitespace-nowrap"
        >
          <ZoomOut className="w-3 h-3" />
        </button>
        <button
          type="button"
          onClick={() => {
            setActiveChainageM(startM);
            setSelectedSection(null);
            setSelectedEntity(null);
            setTwinViewPreset([44, 24, 52], [0, 2, 0]);
          }}
          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] bg-[#07111F] border border-[#20334A] text-[#EAF2F8] rounded hover:border-[#16C7E8] whitespace-nowrap"
        >
          <RotateCcw className="w-3 h-3" />
          Reset
        </button>
        <button
          type="button"
          onClick={() => setTwinAutoOrbit((v) => !v)}
          className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] rounded border whitespace-nowrap ${
            twinAutoOrbit
              ? 'bg-[#14B8A6]/15 border-[#14B8A6] text-[#14B8A6]'
              : 'bg-[#07111F] border-[#20334A] text-[#91A4B7] hover:text-[#EAF2F8]'
          }`}
        >
          <RotateCw className="w-3 h-3" />
          Auto Orbit
        </button>

        <span className="h-4 w-px bg-[#20334A] mx-0.5 hidden sm:inline-block" />

        <button
          type="button"
          onClick={() => setTwinViewPreset([0, 125, 4], [0, 0, 0])}
          className="px-2.5 py-1 text-[11px] bg-[#07111F] border border-[#20334A] text-[#EAF2F8] rounded hover:border-[#16C7E8] whitespace-nowrap"
        >
          Top View
        </button>
        <button
          type="button"
          onClick={() => setTwinViewPreset([14, 3.6, 52], [0, 2, 0])}
          className="px-2.5 py-1 text-[11px] bg-[#07111F] border border-[#20334A] text-[#EAF2F8] rounded hover:border-[#16C7E8] whitespace-nowrap"
        >
          Ground View
        </button>
        <button
          type="button"
          onClick={() => setTwinViewPreset([-66, 46, -64], [0, 2, 0])}
          className="px-2.5 py-1 text-[11px] bg-[#07111F] border border-[#20334A] text-[#EAF2F8] rounded hover:border-[#16C7E8] whitespace-nowrap"
        >
          Aerial View
        </button>
        <button
          type="button"
          onClick={() => setFullscreenTwin((v) => !v)}
          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] bg-[#16C7E8] text-[#07111F] font-semibold rounded hover:bg-[#38D4F0] whitespace-nowrap"
        >
          {fullscreenTwin ? <Minimize2 className="w-3 h-3" /> : <Maximize2 className="w-3 h-3" />}
          {fullscreenTwin ? 'Exit Full Screen' : 'Full Screen'}
        </button>
      </div>

      {/* Lighting & Traffic Controls */}
      <div className="flex flex-wrap items-center gap-1.5">
        <div className="flex items-center gap-0.5 bg-[#07111F] border border-[#20334A] rounded p-0.5">
          {(
            [
              ['morning', 'Morning', Sunrise],
              ['daylight', 'Daylight', Sun],
              ['golden_hour', 'Dusk', Sunset],
              ['night', 'Night', Moon],
            ] as const
          ).map(([pid, label, Icon]) => (
            <button
              key={pid}
              type="button"
              onClick={() => setTwinLighting(pid)}
              className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded whitespace-nowrap ${
                twinLighting === pid
                  ? 'bg-[#101F32] text-[#16C7E8]'
                  : 'text-[#91A4B7] hover:text-[#EAF2F8]'
              }`}
            >
              <Icon className="w-3 h-3" />
              {label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => setTwinTrafficPlaying((p) => !p)}
          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] bg-[#101F32] border border-[#20334A] text-[#EAF2F8] rounded hover:border-[#16C7E8] whitespace-nowrap"
        >
          {twinTrafficPlaying ? (
            <Pause className="w-3 h-3 text-[#F59E0B]" />
          ) : (
            <Play className="w-3 h-3 text-[#14B8A6]" />
          )}
          {twinTrafficPlaying ? 'Pause Traffic' : 'Play Traffic'}
        </button>

        <select
          value={twinTrafficDensity}
          onChange={(e) => setTwinTrafficDensity(e.target.value as TrafficDensity)}
          className="text-[11px] bg-[#07111F] border border-[#20334A] text-[#EAF2F8] rounded px-2 py-1"
        >
          <option value="low">Traffic: Low</option>
          <option value="medium">Traffic: Med</option>
          <option value="high">Traffic: High</option>
        </select>

        <select
          value={twinTrafficSpeed}
          onChange={(e) => setTwinTrafficSpeed(Number(e.target.value))}
          className="text-[11px] bg-[#07111F] border border-[#20334A] text-[#EAF2F8] rounded px-2 py-1 font-mono"
        >
          <option value={0.5}>0.5x</option>
          <option value={1}>1.0x</option>
          <option value={1.5}>1.5x</option>
          <option value={2}>2.0x</option>
        </select>

        <button
          type="button"
          onClick={() => setTwinTrafficRestartSeq((s) => s + 1)}
          className="px-2 py-1 text-[11px] bg-[#07111F] border border-[#20334A] text-[#91A4B7] hover:text-[#EAF2F8] rounded"
        >
          Restart
        </button>
      </div>
    </div>
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 bg-[#101F32] border border-[#20334A] rounded-md p-4">
        <div>
          <h2 className="text-base font-bold text-[#EAF2F8]">
            {mode === 'twin'
              ? '3D Infrastructure Digital Twin'
              : '3D Infrastructure Explorer & Worlds'}
          </h2>
          <p className="text-xs text-[#91A4B7] mt-0.5">
            {project
              ? `${project.name} (${project.project_code}) · Ch. ${formatChainageDisplay(startM)} to ${formatChainageDisplay(endM)}`
              : 'Corridor Illustrative Chainage Reference'}
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#07111F] border border-[#20334A] rounded-md shrink-0">
          <button
            type="button"
            onClick={() => setMode('twin')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
              mode === 'twin'
                ? 'bg-[#101F32] text-[#16C7E8]'
                : 'text-[#91A4B7] hover:text-[#EAF2F8]'
            }`}
          >
            <Compass className="w-3.5 h-3.5" />
            Corridor Digital Twin
          </button>
          <button
            type="button"
            onClick={() => setMode('library')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
              mode === 'library'
                ? 'bg-[#101F32] text-[#16C7E8]'
                : 'text-[#91A4B7] hover:text-[#EAF2F8]'
            }`}
          >
            <Box className="w-3.5 h-3.5" />
            3D Infrastructure Explorer
          </button>
        </div>
      </div>

      {mode === 'twin' ? (
        <div className="space-y-4">
          <div className="px-3.5 py-2.5 bg-[#101F32] border border-[#20334A] rounded-md text-xs text-[#91A4B7] flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Info className="w-4 h-4 text-[#16C7E8] shrink-0" />
              <span>
                Illustrative Corridor Model — full 360° interactive orbit, pan, zoom, lighting presets, and traffic simulation over chainage-indexed geometry.
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono">
              <span className="text-[#FCA5A5]">Critical</span>
              <span className="text-[#FDBA74]">Major</span>
              <span className="text-[#FDE68A]">Minor</span>
              <span className="text-[#14B8A6]">Entity Node</span>
              <span className="text-[#16C7E8]">Selected Section</span>
            </div>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
            <div
              className={`${
                hasInfoPanel ? 'xl:col-span-8' : 'xl:col-span-12'
              } flex flex-col bg-[#07111F] border border-[#20334A] rounded-md overflow-hidden`}
            >
              <div className="relative h-[520px] bg-[#07111F]">
                {!fullscreenTwin ? (
                  <Suspense fallback={<LoadingFallback title="Loading Corridor Digital Twin..." />}>
                    <LazyCorridorTwinCanvas
                      startM={startM}
                      endM={endM}
                      findings={visibleFindings}
                      entities={entities}
                      layers={layers}
                      selectedFindingId={selectedFinding?.id ?? null}
                      selectedSectionId={selectedSection?.id ?? null}
                      selectedEntityId={selectedEntity?.id ?? null}
                      activeChainageM={activeChainageM}
                      cameraPosition={[44, 24, 52]}
                      cameraPreset={cameraPreset}
                      zoomCommand={twinZoomCmd}
                      interactionMode={twinInteraction}
                      autoRotate={twinAutoOrbit}
                      lightingPreset={twinLighting}
                      showTraffic={true}
                      trafficPlaying={twinTrafficPlaying}
                      trafficDensity={twinTrafficDensity}
                      trafficSpeed={twinTrafficSpeed}
                      trafficRestartSeq={twinTrafficRestartSeq}
                      minDistance={10}
                      maxDistance={170}
                      className="w-full h-full"
                      onSelectFinding={handleSelectFinding}
                      onSelectSection={handleSelectSection}
                      onSelectEntity={handleSelectEntity}
                      onSelectChainage={(m, zPos) => {
                        setActiveChainageM(m);
                        setTwinViewPreset([26, 14, zPos + 22], [0, 1.5, zPos]);
                      }}
                    />
                  </Suspense>
                ) : (
                  <LoadingFallback title="Inspecting Digital Twin in Fullscreen..." />
                )}

                <div className="absolute top-3 left-3 px-3 py-1.5 bg-[#07111F]/92 border border-[#20334A] rounded text-[11px] font-mono text-[#EAF2F8] pointer-events-none">
                  Axis Ch. {formatChainageDisplay(activeChainageM ?? startM)} · {visibleFindings.length} Findings · {entities.length} Entities
                </div>

                {/* Collapsible Layers & Chainage Jump Dock */}
                <div className="absolute bottom-3 left-1/2 -translate-x-1/2 w-[min(860px,95%)] flex flex-col items-center pointer-events-auto">
                  <button
                    type="button"
                    onClick={() => setDockCollapsed((v) => !v)}
                    className="inline-flex items-center gap-1 px-3 py-1 bg-[#101F32]/95 border border-b-0 border-[#20334A] rounded-t text-[11px] font-medium text-[#91A4B7] hover:text-[#EAF2F8]"
                  >
                    {dockCollapsed ? (
                      <>
                        <ChevronUp className="w-3.5 h-3.5" />
                        Show Layers &amp; Chainage Jump
                      </>
                    ) : (
                      <>
                        <ChevronDown className="w-3.5 h-3.5" />
                        Hide Layers Dock
                      </>
                    )}
                  </button>

                  {!dockCollapsed && (
                    <div className="w-full bg-[#101F32]/95 border border-[#20334A] rounded-md p-2.5 space-y-2 shadow-xl">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-[11px] font-medium text-[#91A4B7] mr-1 flex items-center gap-1">
                            <Layers className="w-3.5 h-3.5 text-[#16C7E8]" />
                            Layers:
                          </span>
                          {(
                            [
                              ['carriageway', 'Carriageway'],
                              ['structures', 'Bridges & Culverts'],
                              ['interchanges', 'Flyovers & Interchanges'],
                              ['entities', 'Entities'],
                              ['discrepancies', 'Discrepancies'],
                            ] as const
                          ).map(([key, label]) => (
                            <button
                              key={key}
                              type="button"
                              onClick={() =>
                                setLayers((prev) => ({ ...prev, [key]: !prev[key] }))
                              }
                              className={`px-2 py-0.5 text-[11px] rounded border transition-colors whitespace-nowrap ${
                                layers[key]
                                  ? 'bg-[#0B1525] border-[#16C7E8]/70 text-[#16C7E8]'
                                  : 'bg-[#07111F] border-[#20334A] text-[#91A4B7]'
                              }`}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 overflow-x-auto pt-1.5 border-t border-[#20334A]">
                        <span className="text-[11px] text-[#91A4B7] whitespace-nowrap mr-1">
                          Chainage:
                        </span>
                        {chainageStops.map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => focusChainage(m)}
                            className={`px-2 py-0.5 font-mono text-[11px] rounded whitespace-nowrap shrink-0 transition-colors ${
                              activeChainageM === m
                                ? 'bg-[#16C7E8] text-[#07111F] font-semibold'
                                : 'bg-[#07111F] border border-[#20334A] text-[#EAF2F8] hover:border-[#16C7E8]'
                            }`}
                          >
                            {formatChainageDisplay(m)}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {renderTwinToolbar()}
            </div>

            {/* Interactive Information Panel: Finding / Section / Entity */}
            {selectedFinding && (
              <aside className="xl:col-span-4 bg-[#101F32] border border-[#20334A] rounded-md p-5 flex flex-col justify-between space-y-4">
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <SeverityTag severity={selectedFinding.severity} />
                    <button
                      type="button"
                      onClick={() => setSelectedFinding(null)}
                      className="text-xs text-[#91A4B7] hover:text-[#EAF2F8]"
                    >
                      Close
                    </button>
                  </div>

                  <div>
                    <div className="text-[11px] font-mono text-[#16C7E8]">
                      Finding {selectedFinding.id} · Rule {selectedFinding.rule_id}
                    </div>
                    <h3 className="text-sm font-bold text-[#EAF2F8] mt-1">
                      {selectedFinding.title}
                    </h3>
                  </div>

                  <p className="text-xs text-[#C2D1DF] leading-relaxed">
                    {selectedFinding.description}
                  </p>

                  <div className="pt-3 border-t border-[#20334A] space-y-2 text-xs">
                    <div className="flex justify-between gap-2">
                      <span className="text-[#91A4B7]">Chainage</span>
                      <span className="font-mono text-[#EAF2F8] tabular-nums">
                        {formatChainageSpan(
                          selectedFinding.chainage_start_m,
                          selectedFinding.chainage_end_m
                        )}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-[#91A4B7]">Review Status</span>
                      <span className="font-medium text-[#14B8A6]">
                        {formatReviewStatus(selectedFinding.status)}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-[#91A4B7]">Indicative Exposure</span>
                      <span className="font-mono text-[#EAF2F8] tabular-nums">
                        {formatCostRange(selectedFinding.cost_at_risk)}
                      </span>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-[#20334A]">
                    <div className="text-[11px] font-semibold text-[#EAF2F8] mb-1.5">
                      Related Source Documents
                    </div>
                    <ul className="space-y-1 text-[11px] font-mono text-[#91A4B7]">
                      {selectedFinding.evidence_locations.map((ev) => (
                        <li key={ev.id} className="truncate">
                          · {ev.document_filename} ({ev.locator_text || `p.${ev.page_number ?? '?'}`})
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>

                {onInspectFinding && (
                  <button
                    type="button"
                    onClick={() => onInspectFinding(selectedFinding.id)}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-[#16C7E8] text-[#07111F] text-xs font-semibold rounded hover:bg-[#38D4F0] transition-colors whitespace-nowrap"
                  >
                    Inspect Evidence in 3D &amp; Workbench
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </aside>
            )}

            {selectedSection && !selectedFinding && (
              <aside className="xl:col-span-4 bg-[#101F32] border border-[#20334A] rounded-md p-5 flex flex-col justify-between space-y-4">
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-mono text-[#16C7E8]">Selected Corridor Section</span>
                    <button
                      type="button"
                      onClick={() => setSelectedSection(null)}
                      className="text-xs text-[#91A4B7] hover:text-[#EAF2F8]"
                    >
                      Close
                    </button>
                  </div>
                  <h3 className="text-sm font-bold text-[#EAF2F8]">{selectedSection.label}</h3>
                  <p className="text-xs text-[#91A4B7]">
                    {sectionFindings.length} chainage-indexed discrepancies fall within this section span.
                  </p>
                  <div className="space-y-2 pt-2 border-t border-[#20334A]">
                    {sectionFindings.length === 0 ? (
                      <div className="text-xs text-[#91A4B7]">No discrepancies mapped inside this segment.</div>
                    ) : (
                      sectionFindings.map((sf) => (
                        <button
                          key={sf.id}
                          type="button"
                          onClick={() => {
                            if (onInspectFinding) onInspectFinding(sf.id);
                          }}
                          className="w-full text-left p-2.5 bg-[#07111F] border border-[#20334A] hover:border-[#16C7E8] rounded text-xs space-y-1"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-mono text-[#16C7E8]">{sf.rule_id}</span>
                            <SeverityTag severity={sf.severity} />
                          </div>
                          <div className="font-medium text-[#EAF2F8] truncate">{sf.title}</div>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              </aside>
            )}

            {selectedEntity && !selectedFinding && !selectedSection && (
              <aside className="xl:col-span-4 bg-[#101F32] border border-[#20334A] rounded-md p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-mono text-[#14B8A6]">Infrastructure Entity</span>
                  <button
                    type="button"
                    onClick={() => setSelectedEntity(null)}
                    className="text-xs text-[#91A4B7] hover:text-[#EAF2F8]"
                  >
                    Close
                  </button>
                </div>
                <h3 className="text-sm font-bold text-[#EAF2F8]">
                  {selectedEntity.kind} {selectedEntity.identifier ? `· ${selectedEntity.identifier}` : ''}
                </h3>
                <div className="pt-2 border-t border-[#20334A] space-y-1.5 text-xs">
                  <div className="flex justify-between">
                    <span className="text-[#91A4B7]">Entity ID</span>
                    <span className="font-mono text-[#EAF2F8]">{selectedEntity.id.slice(0, 12)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#91A4B7]">Chainage</span>
                    <span className="font-mono text-[#16C7E8]">
                      {selectedEntity.display_start_chainage || 'Project-wide'}
                      {selectedEntity.display_end_chainage
                        ? ` – ${selectedEntity.display_end_chainage}`
                        : ''}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#91A4B7]">Resolution</span>
                    <span className="font-mono text-[#14B8A6]">{selectedEntity.resolution_status}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#91A4B7]">Source Document</span>
                    <span className="font-mono text-[#EAF2F8] truncate max-w-[160px]">
                      {selectedEntity.document_filename || '—'}
                    </span>
                  </div>
                </div>
              </aside>
            )}
          </div>

          {/* Real Finding Coordinates Ledger for Quick Selection */}
          {visibleFindings.length > 0 && (
            <div className="bg-[#101F32] border border-[#20334A] rounded-md p-4 space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[#EAF2F8]">
                  Live Corridor Discrepancy Index ({visibleFindings.length} backend findings)
                </span>
                <span className="text-[11px] text-[#91A4B7]">
                  Select any finding to focus the 3D Digital Twin camera
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {visibleFindings.map((f) => {
                  const midM =
                    f.chainage_start_m !== null
                      ? f.chainage_end_m !== null
                        ? (f.chainage_start_m + f.chainage_end_m) / 2
                        : f.chainage_start_m
                      : startM;
                  const zPos = chainageToZ(midM, startM, endM);
                  const active = selectedFinding?.id === f.id;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => handleSelectFinding(f, zPos)}
                      className={`text-left p-3 rounded border transition-colors ${
                        active
                          ? 'bg-[#0B1525] border-[#16C7E8]'
                          : 'bg-[#07111F] border-[#20334A] hover:border-[#16C7E8]/70'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-mono font-semibold text-[#16C7E8]">
                          {f.rule_id} · #{f.id.slice(0, 8)}
                        </span>
                        <SeverityTag severity={f.severity} />
                      </div>
                      <div className="text-xs font-medium text-[#EAF2F8] mt-1 truncate">
                        {f.title}
                      </div>
                      <div className="text-[11px] font-mono text-[#91A4B7] mt-1">
                        {formatChainageSpan(f.chainage_start_m, f.chainage_end_m)}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      ) : (
        /* Redesigned 3D Infrastructure Explorer */
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-[#101F32] border border-[#20334A] rounded-md px-4 py-2.5">
            <div className="flex items-center gap-1 bg-[#07111F] border border-[#20334A] rounded p-1">
              <button
                type="button"
                onClick={() => setExplorerTab('worlds')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap ${
                  explorerTab === 'worlds'
                    ? 'bg-[#101F32] text-[#16C7E8]'
                    : 'text-[#91A4B7] hover:text-[#EAF2F8]'
                }`}
              >
                <Globe className="w-3.5 h-3.5" />
                Six 3D Infrastructure Worlds
              </button>
              <button
                type="button"
                onClick={() => setExplorerTab('assets')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap ${
                  explorerTab === 'assets'
                    ? 'bg-[#101F32] text-[#16C7E8]'
                    : 'text-[#91A4B7] hover:text-[#EAF2F8]'
                }`}
              >
                <Box className="w-3.5 h-3.5" />
                12 Standard Highway Asset Classes
              </button>
            </div>
            <span className="text-[11px] text-[#91A4B7]">
              Interactive Three.js scenes with real-time curve traffic, lighting presets, and 360° camera controls
            </span>
          </div>

          {explorerTab === 'worlds' ? (
            <div className="space-y-5">
              {/* Active Interactive 3D World Stage */}
              {activeWorldStage && !fullscreenWorld && (
                <Suspense fallback={<LoadingFallback title="Loading 3D Infrastructure World..." />}>
                  <LazyInfrastructureWorldCanvas
                    worldId={selectedWorldId}
                    onChangeWorld={setSelectedWorldId}
                    fullscreen={false}
                    onToggleFullscreen={setFullscreenWorld}
                    className="w-full h-[520px]"
                  />
                </Suspense>
              )}

              {/* Six Environment Selector Cards */}
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {INFRASTRUCTURE_WORLDS.map((world) => {
                  const isActive = world.id === selectedWorldId;
                  return (
                    <article
                      key={world.id}
                      className={`bg-[#101F32] border rounded-md overflow-hidden flex flex-col transition-colors ${
                        isActive ? 'border-[#16C7E8]' : 'border-[#20334A] hover:border-[#16C7E8]/60'
                      }`}
                    >
                      <div className="relative aspect-video bg-[#07111F] overflow-hidden">
                        <img
                          src={world.imageSrc}
                          alt={world.title}
                          loading="lazy"
                          className="w-full h-full object-cover"
                        />
                        <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-[#07111F]/90 to-transparent pointer-events-none" />
                        <div className="absolute top-2.5 left-2.5 px-2 py-0.5 bg-[#07111F]/90 border border-[#20334A] rounded text-[10px] font-mono text-[#16C7E8]">
                          {world.index} · {world.category}
                        </div>
                      </div>

                      <div className="p-4 flex-1 flex flex-col justify-between space-y-3">
                        <div>
                          <h3 className="text-sm font-bold text-[#EAF2F8]">{world.title}</h3>
                          <p className="text-xs text-[#91A4B7] mt-1 leading-relaxed">
                            {world.description}
                          </p>
                          <div className="text-[11px] font-mono text-[#14B8A6] mt-2">
                            {world.specs}
                          </div>
                        </div>

                        <div className="pt-3 border-t border-[#162C46] flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setPreviewWorldModal(world)}
                            className="inline-flex items-center justify-center gap-1 px-3 py-1.5 bg-[#07111F] border border-[#20334A] hover:border-[#16C7E8] text-[#EAF2F8] text-xs font-medium rounded whitespace-nowrap"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            Preview
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedWorldId(world.id);
                              setActiveWorldStage(true);
                              setFullscreenWorld(true);
                            }}
                            className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 bg-[#16C7E8] hover:bg-[#38D4F0] text-[#07111F] text-xs font-semibold rounded whitespace-nowrap"
                          >
                            Open 3D Environment
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          ) : (
            /* Preserved 12 Standard Highway Asset Classes */
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
              <div className="lg:col-span-4 bg-[#101F32] border border-[#20334A] rounded-md p-3 max-h-[580px] overflow-y-auto space-y-1.5">
                <div className="px-2 py-1 text-xs font-semibold text-[#EAF2F8]">
                  12 Standard Highway Asset Classes
                </div>
                {INFRASTRUCTURE_MODEL_CATALOG.map((asset, index) => {
                  const active = asset.id === selectedAsset.id;
                  return (
                    <button
                      key={asset.id}
                      type="button"
                      onClick={() => {
                        setSelectedAsset(asset);
                        setModelCameraPreset({ position: [24, 14, 28], target: [0, 2, 0] });
                      }}
                      className={`w-full text-left p-2.5 rounded border transition-colors ${
                        active
                          ? 'bg-[#0B1525] border-[#16C7E8] text-[#EAF2F8]'
                          : 'bg-[#07111F]/70 border-[#20334A] text-[#91A4B7] hover:border-[#16C7E8]/60 hover:text-[#EAF2F8]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
                        <span className={active ? 'text-[#16C7E8]' : 'text-[#91A4B7]'}>
                          {String(index + 1).padStart(2, '0')}. {asset.category}
                        </span>
                      </div>
                      <div className="text-xs font-semibold mt-0.5 text-[#EAF2F8]">
                        {asset.title}
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="lg:col-span-8 flex flex-col bg-[#101F32] border border-[#20334A] rounded-md overflow-hidden">
                <div className="px-4 py-3 border-b border-[#20334A] flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-[11px] font-mono text-[#16C7E8]">{selectedAsset.category}</div>
                    <h3 className="text-sm font-bold text-[#EAF2F8]">{selectedAsset.title}</h3>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setModelCameraPreset({ position: [24, 14, 28], target: [0, 2, 0] })
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] bg-[#0B1525] border border-[#20334A] text-[#EAF2F8] rounded hover:border-[#16C7E8] whitespace-nowrap"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Reset Camera
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setModelCameraPreset({ position: [0, 8, 34], target: [0, 2, 0] })
                      }
                      className="px-2.5 py-1 text-[11px] bg-[#0B1525] border border-[#20334A] text-[#EAF2F8] rounded hover:border-[#16C7E8] whitespace-nowrap"
                    >
                      Cross-Section
                    </button>
                    <button
                      type="button"
                      onClick={() => setWireframe((w) => !w)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] rounded border whitespace-nowrap ${
                        wireframe
                          ? 'bg-[#16C7E8]/15 border-[#16C7E8] text-[#16C7E8]'
                          : 'bg-[#0B1525] border-[#20334A] text-[#EAF2F8]'
                      }`}
                    >
                      <Eye className="w-3 h-3" />
                      Wireframe
                    </button>
                    <button
                      type="button"
                      onClick={() => setAutoRotate((r) => !r)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] rounded border whitespace-nowrap ${
                        autoRotate
                          ? 'bg-[#14B8A6]/15 border-[#14B8A6] text-[#14B8A6]'
                          : 'bg-[#0B1525] border-[#20334A] text-[#EAF2F8]'
                      }`}
                    >
                      <RotateCw className="w-3 h-3" />
                      Orbit
                    </button>
                    <button
                      type="button"
                      onClick={() => setFullscreenModel(true)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] bg-[#16C7E8] text-[#07111F] font-semibold rounded hover:bg-[#38D4F0] whitespace-nowrap"
                    >
                      <Maximize2 className="w-3 h-3" />
                      Fullscreen
                    </button>
                  </div>
                </div>

                <div className="relative flex-1 min-h-[400px] bg-[#07111F]">
                  {!fullscreenModel ? (
                    <Suspense fallback={<LoadingFallback compact title={`Rendering ${selectedAsset.title}...`} />}>
                      <LazyModelViewer
                        asset={selectedAsset}
                        wireframe={wireframe}
                        autoRotate={autoRotate}
                        cameraPreset={modelCameraPreset}
                      />
                    </Suspense>
                  ) : (
                    <LoadingFallback compact title="Inspecting asset in Fullscreen viewport..." />
                  )}
                </div>

                <div className="px-4 py-3 border-t border-[#20334A] bg-[#101F32] flex flex-wrap items-center justify-between gap-3 text-xs">
                  <p className="text-[#91A4B7] max-w-2xl">{selectedAsset.description}</p>
                  <span className="font-mono text-[11px] text-[#14B8A6] whitespace-nowrap">
                    {selectedAsset.specs}
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Fullscreen Digital Twin Modal */}
      {fullscreenTwin && (
        <div className="fixed inset-0 z-50 bg-[#07111F] flex flex-col">
          <div className="px-5 py-3 border-b border-[#20334A] bg-[#0B1525] flex items-center justify-between gap-4">
            <div>
              <div className="text-[11px] font-mono text-[#16C7E8]">
                {project?.project_code || 'Corridor'} 3D Corridor Twin
              </div>
              <h3 className="text-sm font-bold text-[#EAF2F8]">
                {project ? `${project.name} (${project.project_code})` : 'Corridor Digital Twin'}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setFullscreenTwin(false)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs bg-[#16C7E8] text-[#07111F] font-semibold rounded"
            >
              <Minimize2 className="w-3.5 h-3.5" />
              Exit Full Screen
            </button>
          </div>
          <div className="flex-1 relative min-h-0">
            <Suspense fallback={<LoadingFallback title="Loading Fullscreen Digital Twin..." />}>
              <LazyCorridorTwinCanvas
                startM={startM}
                endM={endM}
                findings={visibleFindings}
                entities={entities}
                layers={layers}
                selectedFindingId={selectedFinding?.id ?? null}
                selectedSectionId={selectedSection?.id ?? null}
                selectedEntityId={selectedEntity?.id ?? null}
                activeChainageM={activeChainageM}
                cameraPosition={[44, 24, 52]}
                cameraPreset={cameraPreset}
                zoomCommand={twinZoomCmd}
                interactionMode={twinInteraction}
                autoRotate={twinAutoOrbit}
                lightingPreset={twinLighting}
                showTraffic={true}
                trafficPlaying={twinTrafficPlaying}
                trafficDensity={twinTrafficDensity}
                trafficSpeed={twinTrafficSpeed}
                trafficRestartSeq={twinTrafficRestartSeq}
                className="w-full h-full"
                onSelectFinding={handleSelectFinding}
                onSelectSection={handleSelectSection}
                onSelectEntity={handleSelectEntity}
                onSelectChainage={(m, zPos) => {
                  setActiveChainageM(m);
                  setTwinViewPreset([26, 14, zPos + 22], [0, 1.5, zPos]);
                }}
              />
            </Suspense>
          </div>
          {renderTwinToolbar()}
        </div>
      )}

      {/* World Quick Preview Modal */}
      {previewWorldModal && (
        <div className="fixed inset-0 z-50 bg-[#040912]/85 flex items-center justify-center p-4">
          <div className="max-w-2xl w-full bg-[#101F32] border border-[#20334A] rounded-md overflow-hidden shadow-2xl">
            <div className="px-4 py-3 border-b border-[#20334A] bg-[#0B1525] flex items-center justify-between">
              <div>
                <div className="text-[11px] font-mono text-[#16C7E8]">
                  {previewWorldModal.index} · {previewWorldModal.category}
                </div>
                <h3 className="text-sm font-bold text-[#EAF2F8]">{previewWorldModal.title}</h3>
              </div>
              <button
                type="button"
                onClick={() => setPreviewWorldModal(null)}
                className="p-1 text-[#91A4B7] hover:text-[#EAF2F8]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <img
              src={previewWorldModal.imageSrc}
              alt={previewWorldModal.title}
              className="w-full aspect-video object-cover bg-[#07111F]"
            />
            <div className="p-4 space-y-3">
              <p className="text-xs text-[#C2D1DF] leading-relaxed">
                {previewWorldModal.description}
              </p>
              <div className="text-[11px] font-mono text-[#14B8A6]">
                {previewWorldModal.specs} · {previewWorldModal.landmarksNote}
              </div>
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#20334A]">
                <button
                  type="button"
                  onClick={() => setPreviewWorldModal(null)}
                  className="px-3 py-1.5 text-xs bg-[#07111F] border border-[#20334A] text-[#EAF2F8] rounded"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const id = previewWorldModal.id;
                    setPreviewWorldModal(null);
                    setSelectedWorldId(id);
                    setActiveWorldStage(true);
                    setFullscreenWorld(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs bg-[#16C7E8] text-[#07111F] font-semibold rounded hover:bg-[#38D4F0]"
                >
                  Open 3D Environment
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Fullscreen Interactive 3D World Modal */}
      {fullscreenWorld && (
        <div className="fixed inset-0 z-50 bg-[#07111F] flex flex-col p-3">
          <div className="flex-1 flex flex-col min-h-0">
            <Suspense fallback={<LoadingFallback title="Loading Fullscreen 3D World..." />}>
              <LazyInfrastructureWorldCanvas
                worldId={selectedWorldId}
                onChangeWorld={setSelectedWorldId}
                fullscreen={true}
                onToggleFullscreen={setFullscreenWorld}
                className="w-full flex-1 min-h-[420px]"
              />
            </Suspense>
          </div>
        </div>
      )}

      {/* Fullscreen 3D Model Inspection Modal */}
      {fullscreenModel && (
        <div className="fixed inset-0 z-50 bg-[#07111F] flex flex-col">
          <div className="px-6 py-4 border-b border-[#20334A] bg-[#0B1525] flex items-center justify-between gap-4">
            <div>
              <div className="text-[11px] font-mono text-[#16C7E8]">{selectedAsset.category}</div>
              <h3 className="text-base font-bold text-[#EAF2F8]">{selectedAsset.title}</h3>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  setModelCameraPreset({ position: [24, 14, 28], target: [0, 2, 0] })
                }
                className="px-3 py-1.5 text-xs bg-[#101F32] border border-[#20334A] text-[#EAF2F8] rounded"
              >
                Reset Camera
              </button>
              <button
                type="button"
                onClick={() => setWireframe((w) => !w)}
                className="px-3 py-1.5 text-xs bg-[#101F32] border border-[#20334A] text-[#EAF2F8] rounded"
              >
                {wireframe ? 'Solid PBR' : 'Structural Wireframe'}
              </button>
              <button
                type="button"
                onClick={() => setFullscreenModel(false)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs bg-[#16C7E8] text-[#07111F] font-semibold rounded"
              >
                <Minimize2 className="w-3.5 h-3.5" />
                Exit Fullscreen
              </button>
            </div>
          </div>
          <div className="flex-1 relative">
            <Suspense fallback={<LoadingFallback title={`Rendering ${selectedAsset.title}...`} />}>
              <LazyModelViewer
                asset={selectedAsset}
                wireframe={wireframe}
                autoRotate={autoRotate}
                cameraPreset={modelCameraPreset}
              />
            </Suspense>
          </div>
        </div>
      )}
    </div>
  );
}
