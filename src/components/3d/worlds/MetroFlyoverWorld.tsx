import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { createConcreteTexture, createHighwayAsphaltTexture } from '../../../lib/threeUtils';
import { TrafficSystem, type LanePathSpec, type TrafficDensity } from '../TrafficSystem';
import { buildRoadRibbonGeometry, sampleCurvePierTransforms } from './roadGeometry';

interface WorldSceneProps {
  playing: boolean;
  density: TrafficDensity;
  speedMultiplier: number;
  restartSeq: number;
  isNight: boolean;
}

export function MetroFlyoverWorld({
  playing,
  density,
  speedMultiplier,
  restartSeq,
  isNight,
}: WorldSceneProps) {
  const asphaltTex = useMemo(() => createHighwayAsphaltTexture(2), []);
  const concreteTex = useMemo(() => createConcreteTexture(), []);

  // Multi-level intersecting elevated viaducts + sweeping urban ramps
  const tier1Points = useMemo<Array<[number, number, number]>>(
    () => [
      [-95, 6.2, -12],
      [-45, 6.4, -8],
      [0, 6.6, 0],
      [45, 6.4, 8],
      [95, 6.2, 12],
    ],
    []
  );
  const tier2Points = useMemo<Array<[number, number, number]>>(
    () => [
      [-10, 12.2, -95],
      [-4, 12.4, -40],
      [0, 12.6, 0],
      [6, 12.4, 42],
      [12, 12.2, 95],
    ],
    []
  );
  const rampLoopPoints = useMemo<Array<[number, number, number]>>(
    () => [
      [-55, 6.4, -9],
      [-32, 6.6, -24],
      [-14, 9.2, -32],
      [-4, 12.4, -22],
    ],
    []
  );
  const groundAvenuePoints = useMemo<Array<[number, number, number]>>(
    () => [
      [-95, 0.3, 24],
      [0, 0.3, 24],
      [95, 0.3, 24],
    ],
    []
  );

  const {
    tier1Geo,
    tier2Geo,
    rampGeo,
    groundAveGeo,
    tier1Piers,
    tier2Piers,
    rampPiers,
  } = useMemo(() => {
    const c1 = new THREE.CatmullRomCurve3(tier1Points.map((p) => new THREE.Vector3(...p)));
    const c2 = new THREE.CatmullRomCurve3(tier2Points.map((p) => new THREE.Vector3(...p)));
    const cRamp = new THREE.CatmullRomCurve3(rampLoopPoints.map((p) => new THREE.Vector3(...p)));
    const cGround = new THREE.CatmullRomCurve3(
      groundAvenuePoints.map((p) => new THREE.Vector3(...p))
    );
    return {
      tier1Geo: buildRoadRibbonGeometry(c1, 10.6, 0.9, 80),
      tier2Geo: buildRoadRibbonGeometry(c2, 10.2, 0.9, 80),
      rampGeo: buildRoadRibbonGeometry(cRamp, 5.4, 0.65, 48),
      groundAveGeo: buildRoadRibbonGeometry(cGround, 11.2, 0.25, 40),
      tier1Piers: sampleCurvePierTransforms(c1, 11, 2),
      tier2Piers: sampleCurvePierTransforms(c2, 11, 2),
      rampPiers: sampleCurvePierTransforms(cRamp, 5, 2),
    };
  }, [tier1Points, tier2Points, rampLoopPoints, groundAvenuePoints]);

  useEffect(() => {
    return () => {
      asphaltTex.dispose();
      concreteTex.dispose();
      tier1Geo.dispose();
      tier2Geo.dispose();
      rampGeo.dispose();
      groundAveGeo.dispose();
    };
  }, [asphaltTex, concreteTex, tier1Geo, tier2Geo, rampGeo, groundAveGeo]);

  // Instanced city skyscrapers & glowing window bands
  const towerCount = 34;
  const towerRef = useRef<THREE.InstancedMesh | null>(null);
  const windowBandRef = useRef<THREE.InstancedMesh | null>(null);

  useEffect(() => {
    if (!towerRef.current || !windowBandRef.current) return;
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    const slots: Array<[number, number, number, number, number]> = [];
    for (let i = 0; i < towerCount; i++) {
      const angle = (i / towerCount) * Math.PI * 2;
      const radius = 52 + (i % 4) * 18;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      // Keep out of road axes
      if (Math.abs(x) < 16 || Math.abs(z) < 18 || Math.abs(z - 24) < 12) {
        slots.push([x + 22, z + 22, 10 + (i % 5) * 2.2, 20 + (i % 7) * 7, 10 + ((i + 2) % 4) * 2]);
      } else {
        slots.push([x, z, 9 + (i % 4) * 2.4, 18 + (i % 8) * 6.5, 9 + ((i + 1) % 4) * 2.2]);
      }
    }

    slots.forEach(([x, z, w, h, d], idx) => {
      dummy.position.set(x, h * 0.5, z);
      dummy.rotation.set(0, (idx * 0.35) % Math.PI, 0);
      dummy.scale.set(w, h, d);
      dummy.updateMatrix();
      towerRef.current!.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(x, h * 0.54, z);
      dummy.scale.set(w + 0.18, h * 0.78, d + 0.18);
      dummy.updateMatrix();
      windowBandRef.current!.setMatrixAt(idx, dummy.matrix);

      color.setHSL(0.58, 0.25, 0.14 + (idx % 4) * 0.03);
      towerRef.current!.setColorAt(idx, color);
    });
    towerRef.current.instanceMatrix.needsUpdate = true;
    if (towerRef.current.instanceColor) towerRef.current.instanceColor.needsUpdate = true;
    towerRef.current.computeBoundingSphere();

    windowBandRef.current.instanceMatrix.needsUpdate = true;
    windowBandRef.current.computeBoundingSphere();
  }, []);

  const trafficLanes = useMemo<LanePathSpec[]>(() => {
    const rev1 = [...tier1Points].reverse();
    const rev2 = [...tier2Points].reverse();
    const revGround = [...groundAvenuePoints].reverse();
    return [
      {
        id: 'metro-t1-eb',
        points: tier1Points,
        lateralOffset: 2.6,
        speedRange: [11, 15],
        allowedKinds: ['sedan', 'suv', 'hatchback', 'sports'],
      },
      {
        id: 'metro-t1-wb',
        points: rev1,
        lateralOffset: 2.6,
        speedRange: [10, 14],
        allowedKinds: ['sedan', 'bus', 'truck', 'hatchback'],
      },
      {
        id: 'metro-t2-nb',
        points: tier2Points,
        lateralOffset: 2.5,
        speedRange: [12, 16],
        allowedKinds: ['luxury', 'sedan', 'suv', 'sports'],
      },
      {
        id: 'metro-t2-sb',
        points: rev2,
        lateralOffset: 2.5,
        speedRange: [11, 14.5],
        allowedKinds: ['sedan', 'bus', 'truck'],
      },
      {
        id: 'metro-ramp',
        points: rampLoopPoints,
        lateralOffset: 0,
        speedRange: [9, 12],
        allowedKinds: ['sedan', 'suv', 'hatchback'],
      },
      {
        id: 'metro-ground',
        points: revGround,
        lateralOffset: 2.8,
        speedRange: [8, 11],
        allowedKinds: ['bus', 'truck', 'tanker', 'sedan'],
      },
    ];
  }, [tier1Points, tier2Points, rampLoopPoints, groundAvenuePoints]);

  return (
    <group>
      {/* Urban tarmac base grid */}
      <mesh position={[0, -0.04, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[320, 320]} />
        <meshStandardMaterial color="#0F1824" roughness={0.9} metalness={0.08} />
      </mesh>

      {/* Cross-street beneath viaducts */}
      <mesh position={[-26, 0.04, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[10, 220]} />
        <meshStandardMaterial map={asphaltTex} roughness={0.82} />
      </mesh>

      {/* Viaduct decks */}
      <mesh geometry={tier1Geo} castShadow receiveShadow>
        <meshStandardMaterial map={asphaltTex} roughness={0.72} metalness={0.12} />
      </mesh>
      <mesh geometry={tier2Geo} castShadow receiveShadow>
        <meshStandardMaterial map={asphaltTex} roughness={0.72} metalness={0.12} />
      </mesh>
      <mesh geometry={rampGeo} castShadow receiveShadow>
        <meshStandardMaterial map={asphaltTex} roughness={0.74} metalness={0.1} />
      </mesh>
      <mesh geometry={groundAveGeo} receiveShadow>
        <meshStandardMaterial map={asphaltTex} roughness={0.78} metalness={0.08} />
      </mesh>

      {/* Elevated concrete piers */}
      {[...tier1Piers, ...tier2Piers, ...rampPiers].map((pier, idx) => (
        <group key={idx} position={[pier.x, 0, pier.z]} rotation={[0, pier.rotY, 0]}>
          <mesh position={[0, pier.y * 0.5 - 0.3, 0]} castShadow>
            <cylinderGeometry args={[0.72, 0.92, pier.y - 0.4, 10]} />
            <meshStandardMaterial map={concreteTex} color="#7A8999" roughness={0.78} />
          </mesh>
          <mesh position={[0, pier.y - 0.85, 0]} castShadow>
            <boxGeometry args={[4.4, 0.65, 1.8]} />
            <meshStandardMaterial color="#8E9DAD" roughness={0.72} />
          </mesh>
        </group>
      ))}

      {/* Overhead highway gantry + traffic signal junction */}
      <group position={[-26, 0, 24]}>
        {[
          [-6.2, 6.2],
          [6.2, -6.2],
        ].map(([sx, sz], i) => (
          <group key={i} position={[sx, 0, sz]}>
            <mesh position={[0, 2.6, 0]}>
              <cylinderGeometry args={[0.12, 0.14, 5.2, 8]} />
              <meshStandardMaterial color="#64748B" metalness={0.8} />
            </mesh>
            <mesh position={[0, 4.9, 0]}>
              <boxGeometry args={[0.45, 1.15, 0.45]} />
              <meshStandardMaterial color="#0F172A" />
            </mesh>
            <mesh position={[0, 5.2, 0.25]}>
              <sphereGeometry args={[0.12, 8, 8]} />
              <meshStandardMaterial
                color={i === 0 ? '#10B981' : '#EF4444'}
                emissive={i === 0 ? '#10B981' : '#EF4444'}
                emissiveIntensity={2.2}
              />
            </mesh>
          </group>
        ))}
      </group>

      {/* Instanced skyline towers */}
      <instancedMesh ref={towerRef} args={[undefined, undefined, towerCount]} castShadow>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial color="#16263A" metalness={0.62} roughness={0.28} />
      </instancedMesh>
      <instancedMesh ref={windowBandRef} args={[undefined, undefined, towerCount]}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial
          color="#1E3A5F"
          emissive={isNight ? '#F59E0B' : '#38BDF8'}
          emissiveIntensity={isNight ? 0.55 : 0.06}
          wireframe={true}
        />
      </instancedMesh>

      <TrafficSystem
        lanes={trafficLanes}
        playing={playing}
        density={density}
        speedMultiplier={speedMultiplier}
        restartSeq={restartSeq}
        isNight={isNight}
      />
    </group>
  );
}
