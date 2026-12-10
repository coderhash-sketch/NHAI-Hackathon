import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import {
  createConcreteTexture,
  createHighwayAsphaltTexture,
  prefersReducedMotion,
} from '../../lib/threeUtils';

interface ExpresswayModelProps {
  length?: number;
  lanesPerDirection?: 2 | 3;
  position?: [number, number, number];
  showTraffic?: boolean;
  showLights?: boolean;
  wireframe?: boolean;
}

interface VehicleSpec {
  zOffset: number;
  xOffset: number;
  dir: 1 | -1;
  speed: number;
  color: string;
  isTruck: boolean;
}

const VEHICLES: VehicleSpec[] = [
  { zOffset: -42, xOffset: 2.8, dir: 1, speed: 12, color: '#E2E8F0', isTruck: false },
  { zOffset: -18, xOffset: 5.4, dir: 1, speed: 9.5, color: '#F59E0B', isTruck: true },
  { zOffset: 16, xOffset: 3.1, dir: 1, speed: 13.5, color: '#38BDF8', isTruck: false },
  { zOffset: 44, xOffset: 5.2, dir: 1, speed: 10.2, color: '#CBD5E1', isTruck: false },
  { zOffset: -36, xOffset: -2.8, dir: -1, speed: 12.8, color: '#94A3B8', isTruck: false },
  { zOffset: 4, xOffset: -5.3, dir: -1, speed: 9.2, color: '#14B8A6', isTruck: true },
  { zOffset: 32, xOffset: -3.2, dir: -1, speed: 13.0, color: '#F8FAFC', isTruck: false },
];

export function ExpresswayModel({
  length = 160,
  lanesPerDirection = 3,
  position = [0, 0, 0],
  showTraffic = true,
  showLights = true,
  wireframe = false,
}: ExpresswayModelProps) {
  const halfSpan = length / 2;
  const carriagewayWidth = lanesPerDirection === 3 ? 6.4 : 4.6;
  const medianWidth = 1.6;
  const deckCenterOffset = medianWidth / 2 + carriagewayWidth / 2;
  const totalEmbankmentWidth = carriagewayWidth * 2 + medianWidth + 2.8;

  const asphaltTex = useMemo(() => {
    const tex = createHighwayAsphaltTexture(lanesPerDirection);
    tex.repeat.set(1, Math.max(4, Math.round(length / 10)));
    return tex;
  }, [lanesPerDirection, length]);

  const concreteTex = useMemo(() => {
    const tex = createConcreteTexture();
    tex.repeat.set(2, Math.max(4, Math.round(length / 8)));
    return tex;
  }, [length]);

  useEffect(() => {
    return () => {
      asphaltTex.dispose();
      concreteTex.dispose();
    };
  }, [asphaltTex, concreteTex]);

  const poleCount = Math.max(4, Math.floor(length / 16));
  const poleMeshRef = useRef<THREE.InstancedMesh | null>(null);
  const armMeshRef = useRef<THREE.InstancedMesh | null>(null);
  const lampMeshRef = useRef<THREE.InstancedMesh | null>(null);
  const vehicleRefs = useRef<Array<THREE.Group | null>>([]);
  const reducedMotion = prefersReducedMotion();

  useEffect(() => {
    if (!showLights || !poleMeshRef.current || !armMeshRef.current || !lampMeshRef.current) return;
    const dummy = new THREE.Object3D();
    for (let i = 0; i < poleCount; i++) {
      const z = -halfSpan + 8 + (i * (length - 16)) / Math.max(1, poleCount - 1);
      // Pole on central median
      dummy.position.set(0, 3.3, z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      poleMeshRef.current.setMatrixAt(i, dummy.matrix);

      // Twin luminaire cross-arm
      dummy.position.set(0, 6.45, z);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      armMeshRef.current.setMatrixAt(i, dummy.matrix);

      // Emissive lamp pods
      dummy.position.set(0, 6.32, z);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      lampMeshRef.current.setMatrixAt(i, dummy.matrix);
    }
    poleMeshRef.current.instanceMatrix.needsUpdate = true;
    poleMeshRef.current.computeBoundingSphere();
    armMeshRef.current.instanceMatrix.needsUpdate = true;
    armMeshRef.current.computeBoundingSphere();
    lampMeshRef.current.instanceMatrix.needsUpdate = true;
    lampMeshRef.current.computeBoundingSphere();
  }, [showLights, poleCount, length, halfSpan]);

  useFrame((_, delta) => {
    if (!showTraffic || reducedMotion) return;
    const dt = Math.min(delta, 0.05);
    for (let i = 0; i < VEHICLES.length; i++) {
      const grp = vehicleRefs.current[i];
      const spec = VEHICLES[i];
      if (!grp) continue;
      grp.position.z += spec.dir * spec.speed * dt;
      if (spec.dir === 1 && grp.position.z > halfSpan - 2) {
        grp.position.z = -halfSpan + 2;
      } else if (spec.dir === -1 && grp.position.z < -halfSpan + 2) {
        grp.position.z = halfSpan - 2;
      }
    }
  });

  return (
    <group position={position}>
      {/* Sub-base embankment foundation sitting flush on ground y=0 */}
      <mesh position={[0, 0.14, 0]} receiveShadow>
        <boxGeometry args={[totalEmbankmentWidth, 0.28, length]} />
        <meshStandardMaterial
          color="#2A3441"
          roughness={0.92}
          metalness={0.05}
          wireframe={wireframe}
        />
      </mesh>

      {/* Left carriageway (negative X) */}
      <mesh position={[-deckCenterOffset, 0.31, 0]} receiveShadow>
        <boxGeometry args={[carriagewayWidth, 0.06, length]} />
        <meshStandardMaterial
          map={asphaltTex}
          roughness={0.78}
          metalness={0.08}
          wireframe={wireframe}
        />
      </mesh>

      {/* Right carriageway (positive X) */}
      <mesh position={[deckCenterOffset, 0.31, 0]} receiveShadow>
        <boxGeometry args={[carriagewayWidth, 0.06, length]} />
        <meshStandardMaterial
          map={asphaltTex}
          roughness={0.78}
          metalness={0.08}
          wireframe={wireframe}
        />
      </mesh>

      {/* Raised central concrete median & shrub strip */}
      <mesh position={[0, 0.44, 0]} castShadow receiveShadow>
        <boxGeometry args={[medianWidth, 0.32, length]} />
        <meshStandardMaterial
          map={concreteTex}
          color="#768494"
          roughness={0.84}
          metalness={0.05}
          wireframe={wireframe}
        />
      </mesh>
      <mesh position={[0, 0.62, 0]} receiveShadow>
        <boxGeometry args={[medianWidth * 0.52, 0.08, length - 0.5]} />
        <meshStandardMaterial
          color="#165B4B"
          roughness={0.95}
          metalness={0.0}
          wireframe={wireframe}
        />
      </mesh>

      {/* Outer W-beam crash barriers */}
      {[-1, 1].map((side) => {
        const edgeX = side * (deckCenterOffset + carriagewayWidth / 2 + 0.35);
        return (
          <group key={side}>
            <mesh position={[edgeX, 0.62, 0]} castShadow>
              <boxGeometry args={[0.14, 0.24, length]} />
              <meshStandardMaterial
                color="#9FB0C2"
                roughness={0.38}
                metalness={0.72}
                wireframe={wireframe}
              />
            </mesh>
            <mesh position={[edgeX + side * 0.08, 0.42, 0]}>
              <boxGeometry args={[0.1, 0.32, length]} />
              <meshStandardMaterial
                color="#475569"
                roughness={0.6}
                metalness={0.5}
                wireframe={wireframe}
              />
            </mesh>
          </group>
        );
      })}

      {/* Instanced central median streetlights */}
      {showLights && (
        <>
          <instancedMesh ref={poleMeshRef} args={[undefined, undefined, poleCount]} castShadow>
            <cylinderGeometry args={[0.08, 0.12, 6.2, 8]} />
            <meshStandardMaterial color="#94A3B8" metalness={0.8} roughness={0.28} />
          </instancedMesh>
          <instancedMesh ref={armMeshRef} args={[undefined, undefined, poleCount]}>
            <boxGeometry args={[2.8, 0.1, 0.14]} />
            <meshStandardMaterial color="#CBD5E1" metalness={0.82} roughness={0.25} />
          </instancedMesh>
          <instancedMesh ref={lampMeshRef} args={[undefined, undefined, poleCount]}>
            <boxGeometry args={[2.95, 0.08, 0.26]} />
            <meshStandardMaterial
              color="#FFF3D1"
              emissive="#FBBF24"
              emissiveIntensity={1.6}
              roughness={0.2}
            />
          </instancedMesh>
        </>
      )}

      {/* Multi-part moving vehicles along corridor */}
      {showTraffic &&
        VEHICLES.map((v, idx) => {
          const x =
            lanesPerDirection === 2 ? Math.sign(v.xOffset) * 2.9 : v.xOffset;
          const clampedZ = Math.max(-halfSpan + 4, Math.min(halfSpan - 4, v.zOffset));
          return (
            <group
              key={idx}
              ref={(el) => {
                vehicleRefs.current[idx] = el;
              }}
              position={[x, 0.35, clampedZ]}
              rotation={[0, v.dir === 1 ? 0 : Math.PI, 0]}
            >
              {/* Vehicle lower chassis */}
              <mesh position={[0, 0.28, 0]} castShadow>
                <boxGeometry args={[v.isTruck ? 1.5 : 1.15, 0.38, v.isTruck ? 3.8 : 2.3]} />
                <meshStandardMaterial
                  color={v.color}
                  metalness={v.isTruck ? 0.35 : 0.65}
                  roughness={v.isTruck ? 0.5 : 0.24}
                />
              </mesh>
              {/* Upper cabin */}
              <mesh
                position={[0, v.isTruck ? 0.72 : 0.58, v.isTruck ? 1.1 : -0.1]}
                castShadow
              >
                <boxGeometry args={[v.isTruck ? 1.38 : 0.96, v.isTruck ? 0.56 : 0.34, v.isTruck ? 1.2 : 1.25]} />
                <meshStandardMaterial
                  color={v.isTruck ? '#1E293B' : '#0F172A'}
                  metalness={0.4}
                  roughness={0.18}
                />
              </mesh>
              {/* Cargo bay if truck */}
              {v.isTruck && (
                <mesh position={[0, 0.78, -0.58]} castShadow>
                  <boxGeometry args={[1.46, 0.7, 2.4]} />
                  <meshStandardMaterial color="#334155" roughness={0.62} metalness={0.25} />
                </mesh>
              )}
              {/* Headlight bar */}
              <mesh position={[0, 0.28, v.isTruck ? 1.92 : 1.16]}>
                <boxGeometry args={[0.92, 0.1, 0.05]} />
                <meshStandardMaterial
                  color="#FFFFFF"
                  emissive="#E0F2FE"
                  emissiveIntensity={2.2}
                />
              </mesh>
              {/* Taillight bar */}
              <mesh position={[0, 0.28, v.isTruck ? -1.92 : -1.16]}>
                <boxGeometry args={[0.92, 0.1, 0.05]} />
                <meshStandardMaterial
                  color="#EF4444"
                  emissive="#EF4444"
                  emissiveIntensity={1.9}
                />
              </mesh>
            </group>
          );
        })}
    </group>
  );
}
