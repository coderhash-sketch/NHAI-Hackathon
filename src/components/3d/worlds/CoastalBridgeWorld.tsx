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

export function CoastalBridgeWorld({
  playing,
  density,
  speedMultiplier,
  restartSeq,
  isNight,
}: WorldSceneProps) {
  const asphaltTex = useMemo(() => createHighwayAsphaltTexture(2), []);
  const concreteTex = useMemo(() => createConcreteTexture(), []);

  // Sweeping elevated coastal bridge curving gently across bay
  const bridgePoints = useMemo<Array<[number, number, number]>>(
    () => [
      [-14, 1.4, -108],
      [-8, 5.2, -72],
      [-2, 7.8, -36],
      [0, 8.2, 0],
      [2, 7.8, 36],
      [8, 5.2, 72],
      [14, 1.4, 108],
    ],
    []
  );

  const bridgeCurve = useMemo(
    () =>
      new THREE.CatmullRomCurve3(
        bridgePoints.map((p) => new THREE.Vector3(...p)),
        false,
        'catmullrom',
        0.35
      ),
    [bridgePoints]
  );

  const { deckGeo, approachPiers, stayCables } = useMemo(() => {
    const stays: Array<{ pos: [number, number, number]; len: number; quat: THREE.Quaternion }> = [];
    const pylonZs = [-24, 24];
    const stayOffsets = [6, 11, 16, 21];
    pylonZs.forEach((pz) => {
      [-5.6, 5.6].forEach((sideX) => {
        stayOffsets.forEach((dz) => {
          [-1, 1].forEach((dir) => {
            const top = new THREE.Vector3(sideX * 0.92, 31 - dz * 0.32, pz);
            const bot = new THREE.Vector3(sideX, 8.3, pz + dir * dz);
            const mid = top.clone().add(bot).multiplyScalar(0.5);
            const d = bot.clone().sub(top);
            const len = d.length();
            const quat = new THREE.Quaternion().setFromUnitVectors(
              new THREE.Vector3(0, 1, 0),
              d.normalize()
            );
            stays.push({ pos: [mid.x, mid.y, mid.z], len, quat });
          });
        });
      });
    });

    return {
      deckGeo: buildRoadRibbonGeometry(bridgeCurve, 11.4, 0.85, 110),
      approachPiers: sampleCurvePierTransforms(bridgeCurve, 15, 2.0),
      stayCables: stays,
    };
  }, [bridgeCurve]);

  useEffect(() => {
    return () => {
      asphaltTex.dispose();
      concreteTex.dispose();
      deckGeo.dispose();
    };
  }, [asphaltTex, concreteTex, deckGeo]);

  // Instanced coastal palms on northern & southern shore headlands
  const palmCount = 36;
  const palmTrunkRef = useRef<THREE.InstancedMesh | null>(null);
  const palmCrownRef = useRef<THREE.InstancedMesh | null>(null);

  useEffect(() => {
    if (!palmTrunkRef.current || !palmCrownRef.current) return;
    const dummy = new THREE.Object3D();
    for (let i = 0; i < palmCount; i++) {
      const north = i < palmCount / 2;
      const zBase = north ? -86 : 86;
      const xBase = ((i * 11) % 68) - 34;
      const x = Math.abs(xBase) < 15 ? xBase + (xBase >= 0 ? 18 : -18) : xBase;
      const z = zBase + ((i * 7) % 24) * (north ? -1 : 1);
      const scale = 0.85 + (i % 4) * 0.14;

      dummy.position.set(x, 2.4 * scale, z);
      dummy.rotation.set(0.08 * ((i % 3) - 1), i * 0.6, 0.06);
      dummy.scale.set(scale, scale, scale);
      dummy.updateMatrix();
      palmTrunkRef.current.setMatrixAt(i, dummy.matrix);

      dummy.position.set(x, 4.9 * scale, z);
      dummy.scale.set(scale * 1.3, scale * 0.6, scale * 1.3);
      dummy.updateMatrix();
      palmCrownRef.current.setMatrixAt(i, dummy.matrix);
    }
    palmTrunkRef.current.instanceMatrix.needsUpdate = true;
    palmTrunkRef.current.computeBoundingSphere();
    palmCrownRef.current.instanceMatrix.needsUpdate = true;
    palmCrownRef.current.computeBoundingSphere();
  }, []);

  const trafficLanes = useMemo<LanePathSpec[]>(() => {
    const rev = [...bridgePoints].reverse();
    return [
      {
        id: 'coastal-nb-1',
        points: bridgePoints,
        lateralOffset: 2.6,
        speedRange: [11.5, 15.5],
        allowedKinds: ['sedan', 'suv', 'sports', 'luxury'],
      },
      {
        id: 'coastal-nb-2',
        points: bridgePoints,
        lateralOffset: 4.3,
        speedRange: [9.5, 12],
        allowedKinds: ['bus', 'truck', 'hatchback'],
      },
      {
        id: 'coastal-sb-1',
        points: rev,
        lateralOffset: 2.6,
        speedRange: [11.5, 15],
        allowedKinds: ['sedan', 'hatchback', 'suv'],
      },
      {
        id: 'coastal-sb-2',
        points: rev,
        lateralOffset: 4.3,
        speedRange: [9, 11.5],
        allowedKinds: ['truck', 'tanker', 'bus'],
      },
    ];
  }, [bridgePoints]);

  return (
    <group>
      {/* Reflective deep ocean bay */}
      <mesh position={[0, 0, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[360, 360]} />
        <meshPhysicalMaterial
          color="#093B5C"
          roughness={0.12}
          metalness={0.42}
          clearcoat={0.85}
          clearcoatRoughness={0.15}
        />
      </mesh>

      {/* North & South rocky coastal headlands */}
      {[-98, 98].map((sz, i) => (
        <group key={i} position={[0, 0, sz]}>
          <mesh position={[0, 0.5, 0]} receiveShadow>
            <boxGeometry args={[280, 1.4, 58]} />
            <meshStandardMaterial color="#3B4239" roughness={0.94} />
          </mesh>
          <mesh position={[0, 1.15, i === 0 ? -12 : 12]} receiveShadow>
            <boxGeometry args={[260, 0.8, 32]} />
            <meshStandardMaterial color="#254A33" roughness={0.92} />
          </mesh>
        </group>
      ))}

      {/* Main elevated bridge ribbon */}
      <mesh geometry={deckGeo} castShadow receiveShadow>
        <meshStandardMaterial map={asphaltTex} roughness={0.72} metalness={0.08} />
      </mesh>

      {/* Twin Cable-Stayed Pylons */}
      {[-24, 24].map((pz) => (
        <group key={pz} position={[0, 0, pz]}>
          {/* Marine caisson pile cap */}
          <mesh position={[0, 0.9, 0]} receiveShadow>
            <boxGeometry args={[16.2, 2.0, 5.2]} />
            <meshStandardMaterial map={concreteTex} color="#586675" roughness={0.85} />
          </mesh>
          {[-5.6, 5.6].map((sx) => (
            <mesh key={sx} position={[sx, 16.5, 0]} castShadow>
              <boxGeometry args={[1.35, 31.5, 1.75]} />
              <meshStandardMaterial
                map={concreteTex}
                color="#B6C3D1"
                roughness={0.55}
                emissive={isNight ? '#38BDF8' : '#000000'}
                emissiveIntensity={isNight ? 0.14 : 0}
              />
            </mesh>
          ))}
          {/* Upper crown strut & architectural beacon */}
          <mesh position={[0, 30.8, 0]} castShadow>
            <boxGeometry args={[12.8, 1.5, 1.5]} />
            <meshStandardMaterial color="#CBD5E1" roughness={0.5} />
          </mesh>
          <mesh position={[0, 32.1, 0]}>
            <boxGeometry args={[11.2, 0.25, 0.45]} />
            <meshStandardMaterial
              color="#E0F2FE"
              emissive="#16C7E8"
              emissiveIntensity={isNight ? 2.8 : 0.6}
            />
          </mesh>
        </group>
      ))}

      {/* Steel stay cables */}
      {stayCables.map((c, idx) => (
        <mesh key={idx} position={c.pos} quaternion={c.quat}>
          <cylinderGeometry args={[0.05, 0.05, c.len, 6]} />
          <meshStandardMaterial color="#E2E8F0" metalness={0.88} roughness={0.18} />
        </mesh>
      ))}

      {/* Approach piers */}
      {approachPiers.map((pier, idx) => (
        <group key={idx} position={[pier.x, 0, pier.z]} rotation={[0, pier.rotY, 0]}>
          {[-3.6, 3.6].map((px) => (
            <mesh key={px} position={[px, pier.y * 0.5 - 0.3, 0]} castShadow>
              <cylinderGeometry args={[0.58, 0.78, pier.y, 10]} />
              <meshStandardMaterial map={concreteTex} color="#7A8999" roughness={0.78} />
            </mesh>
          ))}
        </group>
      ))}

      {/* Instanced coastal palms */}
      <instancedMesh ref={palmTrunkRef} args={[undefined, undefined, palmCount]} castShadow>
        <cylinderGeometry args={[0.14, 0.22, 4.8, 6]} />
        <meshStandardMaterial color="#5C4433" roughness={0.92} />
      </instancedMesh>
      <instancedMesh ref={palmCrownRef} args={[undefined, undefined, palmCount]} castShadow>
        <coneGeometry args={[2.1, 1.6, 7]} />
        <meshStandardMaterial color="#1E6B43" roughness={0.84} />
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
