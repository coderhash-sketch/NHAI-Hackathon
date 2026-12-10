import { useEffect, useMemo, useState } from 'react';
import * as THREE from 'three';
import { formatChainageDisplay } from '../../lib/format';
import { createTerrainGridTexture } from '../../lib/threeUtils';
import type { FindingItem, ProjectEntityItem } from '../../lib/types';
import { ExpresswayModel } from './ExpresswayModel';
import { FlyoverModel } from './FlyoverModel';
import { BridgeModel } from './BridgeModel';
import { HighwayInterchange } from './HighwayInterchange';
import { InfrastructureMarkers, type CorridorMarkerData } from './InfrastructureMarkers';
import { LabelSprite } from './LabelSprite';

export const DEMO_CHAINAGES_M = [
  116670, 120000, 125000, 130000, 140000, 150000, 160000, 172900,
] as const;

export interface CorridorSectionSpec {
  id: string;
  label: string;
  startM: number;
  endM: number;
  zStart: number;
  zEnd: number;
}

export function chainageToZ(
  chainageM: number,
  startM = 116670,
  endM = 172900,
  corridorWorldSpan = 156
): number {
  const span = Math.max(1, endM - startM);
  const t = THREE.MathUtils.clamp((chainageM - startM) / span, 0, 1);
  return -corridorWorldSpan / 2 + t * corridorWorldSpan;
}

export interface DigitalTwinLayers {
  carriageway: boolean;
  structures: boolean;
  interchanges: boolean;
  entities: boolean;
  discrepancies: boolean;
}

interface ChainageVisualizationProps {
  startM: number;
  endM: number;
  findings: FindingItem[];
  entities?: ProjectEntityItem[];
  layers: DigitalTwinLayers;
  selectedFindingId: string | null;
  selectedSectionId?: string | null;
  selectedEntityId?: string | null;
  activeChainageM: number | null;
  onSelectFinding: (finding: FindingItem, zPos: number) => void;
  onSelectChainage: (chainageM: number, zPos: number) => void;
  onSelectSection?: (section: CorridorSectionSpec) => void;
  onSelectEntity?: (entity: ProjectEntityItem, zPos: number) => void;
}

export function ChainageVisualization({
  startM,
  endM,
  findings,
  entities = [],
  layers,
  selectedFindingId,
  selectedSectionId = null,
  selectedEntityId = null,
  activeChainageM,
  onSelectFinding,
  onSelectChainage,
  onSelectSection,
  onSelectEntity,
}: ChainageVisualizationProps) {
  const terrainTex = useMemo(() => createTerrainGridTexture(), []);
  const [hoveredSectionId, setHoveredSectionId] = useState<string | null>(null);
  const [hoveredEntityId, setHoveredEntityId] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      terrainTex.dispose();
    };
  }, [terrainTex]);

  const sections: CorridorSectionSpec[] = useMemo(() => {
    const total = Math.max(1000, endM - startM);
    const cuts = [0, 0.25, 0.5, 0.75, 1];
    return [0, 1, 2, 3].map((idx) => {
      const sM = Math.round(startM + total * cuts[idx]);
      const eM = Math.round(startM + total * cuts[idx + 1]);
      return {
        id: `sec-${idx + 1}`,
        label: `Section ${idx + 1} (${formatChainageDisplay(sM)} – ${formatChainageDisplay(eM)})`,
        startM: sM,
        endM: eM,
        zStart: chainageToZ(sM, startM, endM),
        zEnd: chainageToZ(eM, startM, endM),
      };
    });
  }, [startM, endM]);

  const markers: CorridorMarkerData[] = useMemo(() => {
    let nonLinearIdx = 0;
    return findings.map((f) => {
      if (f.chainage_start_m !== null) {
        const midM =
          f.chainage_end_m !== null
            ? (f.chainage_start_m + f.chainage_end_m) / 2
            : f.chainage_start_m;
        return {
          finding: f,
          zPos: chainageToZ(midM, startM, endM),
          xOffset: -9.5,
          chainageLabel: formatChainageDisplay(midM),
        };
      }
      const zPos = -72 + (nonLinearIdx % 6) * 8.5;
      nonLinearIdx += 1;
      return {
        finding: f,
        zPos,
        xOffset: 11.2,
        chainageLabel: 'BOQ / Project-wide',
      };
    });
  }, [findings, startM, endM]);

  const entityMarkers = useMemo(() => {
    let unchainagedIdx = 0;
    return entities.slice(0, 32).map((ent) => {
      if (ent.chainage_start_m !== null) {
        const midM =
          ent.chainage_end_m !== null
            ? (ent.chainage_start_m + ent.chainage_end_m) / 2
            : ent.chainage_start_m;
        return {
          entity: ent,
          zPos: chainageToZ(midM, startM, endM),
          xOffset: ent.kind.includes('boq') ? 8.8 : -7.4,
        };
      }
      const zPos = -68 + (unchainagedIdx % 10) * 6.5;
      unchainagedIdx += 1;
      return {
        entity: ent,
        zPos,
        xOffset: 9.2,
      };
    });
  }, [entities, startM, endM]);

  const milestoneTicks = useMemo(() => {
    return DEMO_CHAINAGES_M.filter((m) => m >= startM - 500 && m <= endM + 500).map((m) => ({
      metres: m,
      label: formatChainageDisplay(m),
      zPos: chainageToZ(m, startM, endM),
    }));
  }, [startM, endM]);

  const culvertPositionsZ = useMemo(
    () => [
      chainageToZ(121500, startM, endM),
      chainageToZ(134200, startM, endM),
      chainageToZ(148800, startM, endM),
      chainageToZ(164200, startM, endM),
    ],
    [startM, endM]
  );

  const flyoverZ = chainageToZ(130000, startM, endM);
  const bridgeZ = chainageToZ(150000, startM, endM);
  const interchangeZ = chainageToZ(160000, startM, endM);

  return (
    <group>
      {/* Datum reference plane */}
      <mesh position={[0, -0.05, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[280, 260]} />
        <meshStandardMaterial map={terrainTex} roughness={0.94} metalness={0.04} />
      </mesh>

      {/* Main 6-lane carriageway spine */}
      {layers.carriageway && (
        <ExpresswayModel length={164} lanesPerDirection={3} showTraffic={false} showLights={true} />
      )}

      {/* Selectable Highway Corridor Section Highlight Zones */}
      {sections.map((sec) => {
        const zCenter = (sec.zStart + sec.zEnd) / 2;
        const zLen = Math.max(4, Math.abs(sec.zEnd - sec.zStart) - 1.2);
        const isSelected = selectedSectionId === sec.id;
        const isHovered = hoveredSectionId === sec.id;
        return (
          <group key={sec.id} position={[0, 0.36, zCenter]}>
            <mesh
              onClick={(e) => {
                e.stopPropagation();
                onSelectSection?.(sec);
              }}
              onPointerOver={(e) => {
                e.stopPropagation();
                setHoveredSectionId(sec.id);
                document.body.style.cursor = 'pointer';
              }}
              onPointerOut={() => {
                setHoveredSectionId(null);
                document.body.style.cursor = 'default';
              }}
            >
              <boxGeometry args={[15.5, 0.14, zLen]} />
              <meshStandardMaterial
                color={isSelected ? '#16C7E8' : '#14B8A6'}
                emissive={isSelected ? '#16C7E8' : '#14B8A6'}
                emissiveIntensity={isSelected ? 0.85 : isHovered ? 0.55 : 0.08}
                transparent
                opacity={isSelected ? 0.32 : isHovered ? 0.2 : 0.04}
                depthWrite={false}
              />
            </mesh>
            {(isSelected || isHovered) && (
              <>
                {[-8.0, 8.0].map((railX) => (
                  <mesh key={railX} position={[railX, 0.12, 0]}>
                    <boxGeometry args={[0.18, 0.14, zLen]} />
                    <meshBasicMaterial color={isSelected ? '#16C7E8' : '#14B8A6'} />
                  </mesh>
                ))}
              </>
            )}
          </group>
        );
      })}

      {/* Culverts, Concrete Bridge, and Retaining Wall Structures */}
      {layers.structures && (
        <group>
          <BridgeModel
            variant="concrete"
            position={[0, 0, bridgeZ]}
            spanLength={28}
            deckHeight={2.8}
          />
          {culvertPositionsZ.map((cz, i) => (
            <group key={i} position={[0, 0.25, cz]}>
              <mesh position={[0, 0.1, 0]}>
                <boxGeometry args={[18.8, 0.9, 2.8]} />
                <meshStandardMaterial color="#64748B" roughness={0.78} metalness={0.12} />
              </mesh>
              {[-1, 1].map((side) => (
                <mesh key={side} position={[side * 9.8, 0.35, 0]}>
                  <boxGeometry args={[0.5, 1.4, 3.8]} />
                  <meshStandardMaterial color="#94A3B8" roughness={0.72} />
                </mesh>
              ))}
            </group>
          ))}
        </group>
      )}

      {/* Flyovers & Interchanges */}
      {layers.interchanges && (
        <group>
          <FlyoverModel
            position={[0, 0, flyoverZ]}
            rotationY={Math.PI / 2}
            spanLength={38}
            deckHeight={5.6}
          />
          <HighwayInterchange position={[0, 0, interchangeZ]} scale={0.68} />
        </group>
      )}

      {/* Backend-resolved Infrastructure Entity Nodes */}
      {layers.entities &&
        entityMarkers.map(({ entity, zPos, xOffset }) => {
          const isSelected = selectedEntityId === entity.id;
          const isHovered = hoveredEntityId === entity.id;
          const color =
            entity.resolution_status === 'resolved'
              ? '#14B8A6'
              : entity.resolution_status === 'ambiguous'
                ? '#F59E0B'
                : '#91A4B7';
          return (
            <group key={entity.id} position={[xOffset, 0.45, zPos]}>
              <mesh
                position={[0, 0.9, 0]}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectEntity?.(entity, zPos);
                }}
                onPointerOver={(e) => {
                  e.stopPropagation();
                  setHoveredEntityId(entity.id);
                  document.body.style.cursor = 'pointer';
                }}
                onPointerOut={() => {
                  setHoveredEntityId(null);
                  document.body.style.cursor = 'default';
                }}
              >
                <cylinderGeometry args={[0.24, 0.34, 1.8, 6]} />
                <meshStandardMaterial
                  color={isSelected ? '#16C7E8' : color}
                  emissive={isSelected ? '#16C7E8' : color}
                  emissiveIntensity={isSelected || isHovered ? 1.15 : 0.35}
                  roughness={0.35}
                  metalness={0.45}
                />
              </mesh>
              {(isHovered || isSelected) && (
                <LabelSprite
                  position={[0, 2.75, 0]}
                  text={`${entity.kind}${entity.identifier ? ` · ${entity.identifier}` : ''}`}
                  subtext={entity.display_start_chainage || undefined}
                  borderColor="#14B8A6"
                  textColor="#14B8A6"
                  heightScale={1.45}
                />
              )}
            </group>
          );
        })}

      {/* Chainage Axis Datum Line & Selectable Kilometre Stones */}
      <mesh position={[14.5, 0.06, 0]}>
        <boxGeometry args={[0.12, 0.04, 158]} />
        <meshBasicMaterial color="#16C7E8" />
      </mesh>

      {milestoneTicks.map((tick) => {
        const isActive = activeChainageM === tick.metres;
        return (
          <group key={tick.metres} position={[14.5, 0, tick.zPos]}>
            <mesh
              position={[0, 0.9, 0]}
              onClick={(e) => {
                e.stopPropagation();
                onSelectChainage(tick.metres, tick.zPos);
              }}
              onPointerOver={() => {
                document.body.style.cursor = 'pointer';
              }}
              onPointerOut={() => {
                document.body.style.cursor = 'default';
              }}
            >
              <boxGeometry args={[0.5, 1.8, 0.5]} />
              <meshStandardMaterial
                color={isActive ? '#16C7E8' : '#1E3A5F'}
                emissive={isActive ? '#16C7E8' : '#0E2A47'}
                emissiveIntensity={isActive ? 0.9 : 0.35}
                roughness={0.4}
              />
            </mesh>
            <LabelSprite
              position={[2.8, 1.5, 0]}
              text={tick.label}
              bgColor={isActive ? '#16C7E8' : 'rgba(7, 17, 31, 0.92)'}
              borderColor={isActive ? '#16C7E8' : '#20334A'}
              textColor={isActive ? '#07111F' : '#EAF2F8'}
              heightScale={1.3}
              onClick={() => onSelectChainage(tick.metres, tick.zPos)}
            />
          </group>
        );
      })}

      {/* Backend-linked Discrepancy Markers */}
      {layers.discrepancies && (
        <InfrastructureMarkers
          markers={markers}
          selectedFindingId={selectedFindingId}
          onSelectMarker={onSelectFinding}
        />
      )}
    </group>
  );
}
