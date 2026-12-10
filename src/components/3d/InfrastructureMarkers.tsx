import { useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { formatChainageSpan } from '../../lib/format';
import { prefersReducedMotion } from '../../lib/threeUtils';
import type { FindingItem } from '../../lib/types';
import { LabelSprite } from './LabelSprite';

export interface CorridorMarkerData {
  finding: FindingItem;
  zPos: number;
  xOffset: number;
  chainageLabel: string;
}

interface InfrastructureMarkersProps {
  markers: CorridorMarkerData[];
  selectedFindingId: string | null;
  onSelectMarker: (finding: FindingItem, zPos: number) => void;
}

function getMarkerColor(finding: FindingItem): string {
  if (finding.status === 'accepted' || finding.status === 'rejected') {
    return '#14B8A6';
  }
  switch (finding.severity) {
    case 'critical':
      return '#EF4444';
    case 'major':
      return '#F97316';
    case 'minor':
      return '#F59E0B';
    default:
      return '#16C7E8';
  }
}

function MarkerBeacon({
  item,
  isSelected,
  onSelect,
}: {
  item: CorridorMarkerData;
  isSelected: boolean;
  onSelect: () => void;
}) {
  const [hovered, setHovered] = useState(false);
  const headRef = useRef<THREE.Mesh | null>(null);
  const ringRef = useRef<THREE.Mesh | null>(null);
  const color = getMarkerColor(item.finding);
  const reducedMotion = prefersReducedMotion();

  useFrame(({ clock }) => {
    if (reducedMotion) return;
    const t = clock.getElapsedTime();
    if (headRef.current) {
      headRef.current.rotation.y = t * 0.9;
      headRef.current.position.y = 5.4 + Math.sin(t * 2.1 + item.zPos) * 0.16;
    }
    if (ringRef.current) {
      const s = isSelected ? 1.25 + Math.sin(t * 3) * 0.08 : 1.0;
      ringRef.current.scale.set(s, s, 1);
    }
  });

  return (
    <group position={[item.xOffset, 0.35, item.zPos]}>
      {/* Ground anchor ring */}
      <mesh
        ref={ringRef}
        position={[0, 0.08, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
      >
        <ringGeometry args={[1.05, 1.45, 28]} />
        <meshBasicMaterial
          color={color}
          transparent
          opacity={isSelected || hovered ? 0.95 : 0.6}
          side={THREE.DoubleSide}
        />
      </mesh>

      {/* Vertical datum mast */}
      <mesh position={[0, 2.5, 0]}>
        <cylinderGeometry args={[0.08, 0.11, 5.0, 10]} />
        <meshStandardMaterial
          color={color}
          emissive={color}
          emissiveIntensity={isSelected ? 1.1 : 0.45}
          roughness={0.3}
          metalness={0.5}
        />
      </mesh>

      {/* Interactive octahedron inspection beacon */}
      <mesh
        ref={headRef}
        position={[0, 5.4, 0]}
        onClick={(e) => {
          e.stopPropagation();
          onSelect();
        }}
        onPointerOver={(e) => {
          e.stopPropagation();
          setHovered(true);
          document.body.style.cursor = 'pointer';
        }}
        onPointerOut={() => {
          setHovered(false);
          document.body.style.cursor = 'default';
        }}
      >
        <octahedronGeometry args={[isSelected || hovered ? 0.85 : 0.68, 0]} />
        <meshStandardMaterial
          color={color}
          emissive={color}
          emissiveIntensity={isSelected || hovered ? 1.5 : 0.75}
          metalness={0.35}
          roughness={0.2}
        />
      </mesh>

      {(hovered || isSelected) && (
        <LabelSprite
          position={[0, 7.3, 0]}
          text={`${item.finding.rule_id} · ${formatChainageSpan(
            item.finding.chainage_start_m,
            item.finding.chainage_end_m
          )}`}
          subtext={item.finding.title}
          borderColor={color}
          textColor="#16C7E8"
          heightScale={1.75}
        />
      )}
    </group>
  );
}

export function InfrastructureMarkers({
  markers,
  selectedFindingId,
  onSelectMarker,
}: InfrastructureMarkersProps) {
  return (
    <group>
      {markers.map((item) => (
        <MarkerBeacon
          key={item.finding.id}
          item={item}
          isSelected={selectedFindingId === item.finding.id}
          onSelect={() => onSelectMarker(item.finding, item.zPos)}
        />
      ))}
    </group>
  );
}
