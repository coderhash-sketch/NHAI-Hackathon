import { useState } from 'react';
import {
  Compass,
  Maximize2,
  Minimize2,
  Move,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Sun,
  Moon,
  Sunrise,
  Sunset,
  ZoomIn,
  ZoomOut,
  Info,
} from 'lucide-react';
import { InfrastructureScene } from '../InfrastructureScene';
import { CameraControls, type CameraPreset, type ZoomCommand } from '../CameraControls';
import { LIGHTING_PRESET_CONFIGS, type LightingPreset } from '../SceneLighting';
import type { TrafficDensity } from '../TrafficSystem';
import { ForestExpresswayWorld } from './ForestExpresswayWorld';
import { MetroFlyoverWorld } from './MetroFlyoverWorld';
import { CoastalBridgeWorld } from './CoastalBridgeWorld';
import { MountainHighwayWorld } from './MountainHighwayWorld';
import { GrandInterchangeWorld } from './GrandInterchangeWorld';
import { PremiumConvoyWorld } from './PremiumConvoyWorld';
import {
  getWorldMeta,
  INFRASTRUCTURE_WORLDS,
  type InfrastructureWorldId,
} from './worldTypes';

interface InfrastructureWorldCanvasProps {
  worldId: InfrastructureWorldId;
  onChangeWorld?: (worldId: InfrastructureWorldId) => void;
  fullscreen?: boolean;
  onToggleFullscreen?: (next: boolean) => void;
  className?: string;
}

export function InfrastructureWorldCanvas({
  worldId,
  onChangeWorld,
  fullscreen = false,
  onToggleFullscreen,
  className = 'w-full h-[560px]',
}: InfrastructureWorldCanvasProps) {
  const world = getWorldMeta(worldId);

  const [lightingPreset, setLightingPreset] = useState<LightingPreset>(world.defaultLighting);
  const [interactionMode, setInteractionMode] = useState<'rotate' | 'pan'>('rotate');
  const [autoOrbit, setAutoOrbit] = useState(false);
  const [cameraSeq, setCameraSeq] = useState(1);
  const [activeView, setActiveView] = useState<'overview' | 'top' | 'ground' | 'aerial'>('overview');
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>({
    ...world.views.overview,
    seq: 1,
  });
  const [zoomCommand, setZoomCommand] = useState<ZoomCommand | null>(null);

  // Traffic simulation state
  const [playing, setPlaying] = useState(true);
  const [density, setDensity] = useState<TrafficDensity>('medium');
  const [speedMultiplier, setSpeedMultiplier] = useState<number>(1);
  const [restartSeq, setRestartSeq] = useState(0);

  // Sync defaults when switching worlds
  const [lastWorldId, setLastWorldId] = useState<InfrastructureWorldId>(worldId);
  if (worldId !== lastWorldId) {
    setLastWorldId(worldId);
    setLightingPreset(world.defaultLighting);
    setActiveView('overview');
    const nextSeq = cameraSeq + 1;
    setCameraSeq(nextSeq);
    setCameraPreset({ ...world.views.overview, seq: nextSeq });
  }

  const lightingCfg = LIGHTING_PRESET_CONFIGS[lightingPreset];
  const isNight = lightingCfg.isNight || lightingCfg.isTwilight;

  function triggerView(view: 'overview' | 'top' | 'ground' | 'aerial') {
    const nextSeq = cameraSeq + 1;
    setCameraSeq(nextSeq);
    setActiveView(view);
    setCameraPreset({ ...world.views[view], seq: nextSeq });
  }

  function triggerZoom(delta: number) {
    setZoomCommand((prev: ZoomCommand | null) => ({ delta, seq: (prev?.seq ?? 0) + 1 }));
  }

  return (
    <div className="flex flex-col bg-[#07111F] border border-[#20334A] rounded-md overflow-hidden">
      {/* Top World & Lighting Command Strip */}
      <div className="px-3.5 py-2.5 bg-[#0B1525] border-b border-[#20334A] flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-[11px] font-mono text-[#16C7E8] shrink-0">{world.index}</span>
          {onChangeWorld ? (
            <select
              value={worldId}
              onChange={(e) => onChangeWorld(e.target.value as InfrastructureWorldId)}
              className="text-xs font-semibold bg-[#101F32] border border-[#20334A] text-[#EAF2F8] rounded px-2.5 py-1 focus:outline-none focus:border-[#16C7E8]"
            >
              {INFRASTRUCTURE_WORLDS.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.index}. {w.title}
                </option>
              ))}
            </select>
          ) : (
            <span className="text-xs font-semibold text-[#EAF2F8] truncate">{world.title}</span>
          )}
          <span className="hidden md:inline text-[11px] text-[#91A4B7] truncate">
            · {world.subtitle}
          </span>
        </div>

        {/* Lighting Presets */}
        <div className="flex items-center gap-1 bg-[#07111F] border border-[#20334A] rounded p-0.5">
          {(
            [
              ['morning', 'Morning', Sunrise],
              ['daylight', 'Daylight', Sun],
              ['golden_hour', 'Golden Hour', Sunset],
              ['night', 'Night', Moon],
            ] as const
          ).map(([presetId, label, Icon]) => (
            <button
              key={presetId}
              type="button"
              onClick={() => setLightingPreset(presetId)}
              className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded transition-colors whitespace-nowrap shrink-0 ${
                lightingPreset === presetId
                  ? 'bg-[#101F32] text-[#16C7E8] font-medium'
                  : 'text-[#91A4B7] hover:text-[#EAF2F8]'
              }`}
            >
              <Icon className="w-3 h-3" />
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Interactive 3D Canvas Viewport */}
      <div className={`relative ${className}`}>
        <InfrastructureScene
          cameraPosition={world.views.overview.position}
          fov={46}
          lightingMode="corridor"
          lightingPreset={lightingPreset}
          className="w-full h-full"
          fallbackTitle={`3D World unavailable for ${world.title}`}
        >
          {worldId === 'forest_expressway' && (
            <ForestExpresswayWorld
              playing={playing}
              density={density}
              speedMultiplier={speedMultiplier}
              restartSeq={restartSeq}
              isNight={isNight}
            />
          )}
          {worldId === 'metro_flyover' && (
            <MetroFlyoverWorld
              playing={playing}
              density={density}
              speedMultiplier={speedMultiplier}
              restartSeq={restartSeq}
              isNight={isNight}
            />
          )}
          {worldId === 'coastal_bridge' && (
            <CoastalBridgeWorld
              playing={playing}
              density={density}
              speedMultiplier={speedMultiplier}
              restartSeq={restartSeq}
              isNight={isNight}
            />
          )}
          {worldId === 'mountain_highway' && (
            <MountainHighwayWorld
              playing={playing}
              density={density}
              speedMultiplier={speedMultiplier}
              restartSeq={restartSeq}
              isNight={isNight}
            />
          )}
          {worldId === 'grand_interchange' && (
            <GrandInterchangeWorld
              playing={playing}
              density={density}
              speedMultiplier={speedMultiplier}
              restartSeq={restartSeq}
              isNight={isNight}
            />
          )}
          {worldId === 'premium_convoy' && (
            <PremiumConvoyWorld
              playing={playing}
              density={density}
              speedMultiplier={speedMultiplier}
              restartSeq={restartSeq}
              isNight={isNight}
            />
          )}

          <CameraControls
            preset={cameraPreset}
            zoomCommand={zoomCommand}
            interactionMode={interactionMode}
            autoRotate={autoOrbit}
            autoRotateSpeed={0.42}
            minDistance={10}
            maxDistance={190}
          />
        </InfrastructureScene>

        {/* Subtle Non-Blocking Corner Badge (No blur over WebGL) */}
        <div className="absolute top-3 left-3 max-w-md px-3 py-1.5 bg-[#0B1525]/92 border border-[#20334A] rounded text-[11px] text-[#EAF2F8] pointer-events-none">
          <div className="font-mono text-[#16C7E8]">{world.category} · {world.specs}</div>
          <div className="text-[10px] text-[#91A4B7] mt-0.5">{world.landmarksNote}</div>
        </div>
      </div>

      {/* Explicit Camera & Traffic Control Bar */}
      <div className="px-3.5 py-2.5 bg-[#0B1525] border-t border-[#20334A] flex flex-wrap items-center justify-between gap-2.5">
        {/* Camera & Navigation Controls */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setInteractionMode('rotate')}
            className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] rounded border whitespace-nowrap ${
              interactionMode === 'rotate'
                ? 'bg-[#101F32] border-[#16C7E8] text-[#16C7E8]'
                : 'bg-[#07111F] border-[#20334A] text-[#91A4B7] hover:text-[#EAF2F8]'
            }`}
          >
            <Compass className="w-3 h-3" />
            Rotate
          </button>
          <button
            type="button"
            onClick={() => setInteractionMode('pan')}
            className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] rounded border whitespace-nowrap ${
              interactionMode === 'pan'
                ? 'bg-[#101F32] border-[#16C7E8] text-[#16C7E8]'
                : 'bg-[#07111F] border-[#20334A] text-[#91A4B7] hover:text-[#EAF2F8]'
            }`}
          >
            <Move className="w-3 h-3" />
            Pan
          </button>
          <button
            type="button"
            onClick={() => triggerZoom(-1)}
            title="Zoom In"
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] bg-[#07111F] border border-[#20334A] text-[#EAF2F8] rounded hover:border-[#16C7E8] whitespace-nowrap"
          >
            <ZoomIn className="w-3 h-3" />
            Zoom
          </button>
          <button
            type="button"
            onClick={() => triggerZoom(1)}
            title="Zoom Out"
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] bg-[#07111F] border border-[#20334A] text-[#EAF2F8] rounded hover:border-[#16C7E8] whitespace-nowrap"
          >
            <ZoomOut className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={() => triggerView('overview')}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] bg-[#07111F] border border-[#20334A] text-[#EAF2F8] rounded hover:border-[#16C7E8] whitespace-nowrap"
          >
            <RotateCcw className="w-3 h-3" />
            Reset
          </button>
          <button
            type="button"
            onClick={() => setAutoOrbit((v) => !v)}
            className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] rounded border whitespace-nowrap ${
              autoOrbit
                ? 'bg-[#14B8A6]/15 border-[#14B8A6] text-[#14B8A6]'
                : 'bg-[#07111F] border-[#20334A] text-[#91A4B7] hover:text-[#EAF2F8]'
            }`}
          >
            <RotateCw className="w-3 h-3" />
            Auto Orbit
          </button>

          <span className="h-4 w-px bg-[#20334A] mx-0.5 hidden sm:inline-block" />

          {(
            [
              ['top', 'Top View'],
              ['ground', 'Ground View'],
              ['aerial', 'Aerial View'],
            ] as const
          ).map(([vId, label]) => (
            <button
              key={vId}
              type="button"
              onClick={() => triggerView(vId)}
              className={`px-2.5 py-1 text-[11px] rounded border whitespace-nowrap ${
                activeView === vId
                  ? 'bg-[#101F32] border-[#16C7E8] text-[#16C7E8]'
                  : 'bg-[#07111F] border-[#20334A] text-[#EAF2F8] hover:border-[#16C7E8]'
              }`}
            >
              {label}
            </button>
          ))}

          {onToggleFullscreen && (
            <button
              type="button"
              onClick={() => onToggleFullscreen(!fullscreen)}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] bg-[#16C7E8] text-[#07111F] font-semibold rounded hover:bg-[#38D4F0] whitespace-nowrap"
            >
              {fullscreen ? <Minimize2 className="w-3 h-3" /> : <Maximize2 className="w-3 h-3" />}
              {fullscreen ? 'Exit Full Screen' : 'Full Screen'}
            </button>
          )}
        </div>

        {/* Traffic Simulation Controls */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setPlaying((p) => !p)}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] bg-[#101F32] border border-[#20334A] text-[#EAF2F8] rounded hover:border-[#16C7E8] whitespace-nowrap"
          >
            {playing ? <Pause className="w-3 h-3 text-[#F59E0B]" /> : <Play className="w-3 h-3 text-[#14B8A6]" />}
            {playing ? 'Pause Traffic' : 'Play Traffic'}
          </button>
          <button
            type="button"
            onClick={() => setRestartSeq((s) => s + 1)}
            className="px-2.5 py-1 text-[11px] bg-[#07111F] border border-[#20334A] text-[#91A4B7] hover:text-[#EAF2F8] rounded whitespace-nowrap"
          >
            Restart
          </button>

          <select
            value={density}
            onChange={(e) => setDensity(e.target.value as TrafficDensity)}
            aria-label="Traffic Density"
            className="text-[11px] bg-[#07111F] border border-[#20334A] text-[#EAF2F8] rounded px-2 py-1"
          >
            <option value="low">Traffic: Low</option>
            <option value="medium">Traffic: Medium</option>
            <option value="high">Traffic: High</option>
          </select>

          <select
            value={speedMultiplier}
            onChange={(e) => setSpeedMultiplier(Number(e.target.value))}
            aria-label="Simulation Speed"
            className="text-[11px] bg-[#07111F] border border-[#20334A] text-[#EAF2F8] rounded px-2 py-1 font-mono"
          >
            <option value={0.5}>0.5x Speed</option>
            <option value={1}>1.0x Speed</option>
            <option value={1.5}>1.5x Speed</option>
            <option value={2}>2.0x Speed</option>
          </select>
        </div>
      </div>

      {world.disclaimer && (
        <div className="px-3.5 py-2 bg-[#101F32] border-t border-[#20334A] text-[11px] text-[#91A4B7] flex items-center gap-2">
          <Info className="w-3.5 h-3.5 text-[#14B8A6] shrink-0" />
          <span>{world.disclaimer}</span>
        </div>
      )}
    </div>
  );
}
