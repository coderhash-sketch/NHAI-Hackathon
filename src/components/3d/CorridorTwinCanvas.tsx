import { useMemo } from 'react';
import { InfrastructureScene } from './InfrastructureScene';
import {
  ChainageVisualization,
  type CorridorSectionSpec,
  type DigitalTwinLayers,
} from './ChainageVisualization';
import { CameraControls, type CameraPreset, type ZoomCommand } from './CameraControls';
import { LIGHTING_PRESET_CONFIGS, type LightingPreset } from './SceneLighting';
import { TrafficSystem, type LanePathSpec, type TrafficDensity } from './TrafficSystem';
import type { FindingItem, ProjectEntityItem } from '../../lib/types';

interface CorridorTwinCanvasProps {
  startM: number;
  endM: number;
  findings: FindingItem[];
  entities?: ProjectEntityItem[];
  layers: DigitalTwinLayers;
  selectedFindingId: string | null;
  selectedSectionId?: string | null;
  selectedEntityId?: string | null;
  activeChainageM: number | null;
  cameraPosition?: [number, number, number];
  cameraPreset?: CameraPreset | null;
  zoomCommand?: ZoomCommand | null;
  interactionMode?: 'rotate' | 'pan';
  lightingPreset?: LightingPreset;
  showTraffic?: boolean;
  trafficPlaying?: boolean;
  trafficDensity?: TrafficDensity;
  trafficSpeed?: number;
  trafficRestartSeq?: number;
  minDistance?: number;
  maxDistance?: number;
  autoRotate?: boolean;
  compactFallback?: boolean;
  className?: string;
  onSelectFinding: (finding: FindingItem, zPos: number) => void;
  onSelectChainage: (chainageM: number, zPos: number) => void;
  onSelectSection?: (section: CorridorSectionSpec) => void;
  onSelectEntity?: (entity: ProjectEntityItem, zPos: number) => void;
}

export function CorridorTwinCanvas({
  startM,
  endM,
  findings,
  entities = [],
  layers,
  selectedFindingId,
  selectedSectionId = null,
  selectedEntityId = null,
  activeChainageM,
  cameraPosition = [44, 24, 52],
  cameraPreset = null,
  zoomCommand = null,
  interactionMode = 'rotate',
  lightingPreset = 'night',
  showTraffic = true,
  trafficPlaying = true,
  trafficDensity = 'medium',
  trafficSpeed = 1,
  trafficRestartSeq = 0,
  minDistance = 10,
  maxDistance = 170,
  autoRotate = false,
  compactFallback = false,
  className = 'w-full h-full',
  onSelectFinding,
  onSelectChainage,
  onSelectSection,
  onSelectEntity,
}: CorridorTwinCanvasProps) {
  const isNight =
    LIGHTING_PRESET_CONFIGS[lightingPreset].isNight ||
    LIGHTING_PRESET_CONFIGS[lightingPreset].isTwilight;

  const corridorLanes = useMemo<LanePathSpec[]>(() => {
    const nb: Array<[number, number, number]> = [
      [0, 0.35, -78],
      [0, 0.35, 0],
      [0, 0.35, 78],
    ];
    const sb: Array<[number, number, number]> = [
      [0, 0.35, 78],
      [0, 0.35, 0],
      [0, 0.35, -78],
    ];
    return [
      {
        id: 'corridor-nb-fast',
        points: nb,
        lateralOffset: 2.8,
        speedRange: [11, 14.5],
        allowedKinds: ['sedan', 'suv', 'sports', 'luxury'],
      },
      {
        id: 'corridor-nb-slow',
        points: nb,
        lateralOffset: 5.2,
        speedRange: [8.5, 11],
        allowedKinds: ['truck', 'bus', 'tanker', 'hatchback'],
      },
      {
        id: 'corridor-sb-fast',
        points: sb,
        lateralOffset: 2.8,
        speedRange: [11, 14.5],
        allowedKinds: ['sedan', 'hatchback', 'suv'],
      },
      {
        id: 'corridor-sb-slow',
        points: sb,
        lateralOffset: 5.2,
        speedRange: [8.5, 11],
        allowedKinds: ['truck', 'construction', 'bus'],
      },
    ];
  }, []);

  return (
    <InfrastructureScene
      cameraPosition={cameraPosition}
      lightingMode="corridor"
      lightingPreset={lightingPreset}
      fogDensity={0.0055}
      compactFallback={compactFallback}
      className={className}
    >
      <ChainageVisualization
        startM={startM}
        endM={endM}
        findings={findings}
        entities={entities}
        layers={layers}
        selectedFindingId={selectedFindingId}
        selectedSectionId={selectedSectionId}
        selectedEntityId={selectedEntityId}
        activeChainageM={activeChainageM}
        onSelectFinding={onSelectFinding}
        onSelectChainage={onSelectChainage}
        onSelectSection={onSelectSection}
        onSelectEntity={onSelectEntity}
      />

      {showTraffic && layers.carriageway && (
        <TrafficSystem
          lanes={corridorLanes}
          playing={trafficPlaying}
          density={trafficDensity}
          speedMultiplier={trafficSpeed}
          restartSeq={trafficRestartSeq}
          isNight={isNight}
        />
      )}

      <CameraControls
        preset={cameraPreset}
        zoomCommand={zoomCommand}
        interactionMode={interactionMode}
        autoRotate={autoRotate}
        minDistance={minDistance}
        maxDistance={maxDistance}
      />
    </InfrastructureScene>
  );
}
