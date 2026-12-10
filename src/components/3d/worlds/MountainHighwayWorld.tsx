import { useEffect, useMemo } from 'react';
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

export function MountainHighwayWorld({
  playing,
  density,
  speedMultiplier,
  restartSeq,
  isNight,
}: WorldSceneProps) {
  const asphaltTex = useMemo(() => createHighwayAsphaltTexture(2), []);
  const concreteTex = useMemo(() => createConcreteTexture(), []);

  // Winding high-altitude mountain highway curving through cliff tunnel and across deep gorge viaduct
  const roadPoints = useMemo<Array<[number, number, number]>>(
    () => [
      [-48, 5.2, -104],
      [-28, 7.6, -72], // Tunnel bore section
      [-8, 9.4, -36],
      [14, 11.2, 0], // High gorge viaduct crest
      [28, 9.2, 38],
      [14, 7.2, 74],
      [-10, 5.8, 108],
    ],
    []
  );

  const roadCurve = useMemo(
    () =>
      new THREE.CatmullRomCurve3(
        roadPoints.map((p) => new THREE.Vector3(...p)),
        false,
        'catmullrom',
        0.4
      ),
    [roadPoints]
  );

  const { deckGeo, terrainGeo, viaductPiers, tunnelPortalTransform } = useMemo(() => {
    const tGeo = new THREE.PlaneGeometry(340, 320, 72, 72);
    tGeo.rotateX(-Math.PI / 2);
    const pos = tGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      // Carve deep mountain gorge around z = 0..24 and dramatic ridge around z = -72
      const gorgeDrop = Math.exp(-Math.pow(z / 28, 2)) * 16;
      const tunnelMountain = Math.exp(-Math.pow((z + 72) / 26, 2)) * Math.exp(-Math.pow((x + 28) / 38, 2)) * 28;
      const outerPeaks =
        (Math.abs(Math.sin(x * 0.032) * Math.cos(z * 0.028)) * 22 +
          Math.sin(x * 0.08 + z * 0.05) * 4.5) *
        THREE.MathUtils.smoothstep(Math.hypot(x, z), 24, 96);
      const y = Math.max(-8, outerPeaks + tunnelMountain - gorgeDrop - 2);
      pos.setY(i, y);
    }
    tGeo.computeVertexNormals();

    const tPt = roadCurve.getPointAt(0.18);
    const tTan = roadCurve.getTangentAt(0.18).normalize();
    const tYaw = Math.atan2(tTan.x, tTan.z);

    return {
      deckGeo: buildRoadRibbonGeometry(roadCurve, 10.4, 0.72, 110),
      terrainGeo: tGeo,
      viaductPiers: sampleCurvePierTransforms(roadCurve, 16, 4.0),
      tunnelPortalTransform: { pos: [tPt.x, tPt.y, tPt.z] as [number, number, number], yaw: tYaw },
    };
  }, [roadCurve]);

  useEffect(() => {
    return () => {
      asphaltTex.dispose();
      concreteTex.dispose();
      deckGeo.dispose();
      terrainGeo.dispose();
    };
  }, [asphaltTex, concreteTex, deckGeo, terrainGeo]);

  const trafficLanes = useMemo<LanePathSpec[]>(() => {
    const rev = [...roadPoints].reverse();
    return [
      {
        id: 'mtn-nb',
        points: roadPoints,
        lateralOffset: 2.4,
        speedRange: [9.5, 13.5],
        allowedKinds: ['suv', 'sedan', 'truck', 'construction'],
      },
      {
        id: 'mtn-sb',
        points: rev,
        lateralOffset: 2.4,
        speedRange: [9.0, 13.0],
        allowedKinds: ['bus', 'sedan', 'tanker', 'suv'],
      },
    ];
  }, [roadPoints]);

  return (
    <group>
      {/* Mountain ridges and valley floor */}
      <mesh geometry={terrainGeo} receiveShadow>
        <meshStandardMaterial color="#2D3A35" roughness={0.94} metalness={0.04} />
      </mesh>

      {/* Winding highway ribbon */}
      <mesh geometry={deckGeo} castShadow receiveShadow>
        <meshStandardMaterial map={asphaltTex} roughness={0.78} metalness={0.08} />
      </mesh>

      {/* Deep gorge viaduct concrete piers */}
      {viaductPiers.map((pier, idx) => (
        <group key={idx} position={[pier.x, 0, pier.z]} rotation={[0, pier.rotY, 0]}>
          {[-2.8, 2.8].map((px) => (
            <mesh key={px} position={[px, pier.y * 0.5 - 4.5, 0]} castShadow>
              <boxGeometry args={[1.1, pier.y + 8, 1.35]} />
              <meshStandardMaterial map={concreteTex} color="#7F8E9E" roughness={0.8} />
            </mesh>
          ))}
          <mesh position={[0, pier.y - 0.85, 0]} castShadow>
            <boxGeometry args={[9.4, 0.72, 1.8]} />
            <meshStandardMaterial color="#94A3B8" roughness={0.75} />
          </mesh>
        </group>
      ))}

      {/* Concrete Mountain Tunnel Structure & Interior Luminaires */}
      <group
        position={tunnelPortalTransform.pos}
        rotation={[0, tunnelPortalTransform.yaw, 0]}
      >
        {/* Tunnel arch shell */}
        <mesh position={[0, 3.6, 0]} castShadow receiveShadow>
          <boxGeometry args={[13.2, 7.6, 26]} />
          <meshStandardMaterial map={concreteTex} color="#64748B" roughness={0.85} />
        </mesh>
        {/* Cut-out inner bore shadow liner */}
        <mesh position={[0, 2.7, 0]}>
          <boxGeometry args={[10.8, 5.2, 26.4]} />
          <meshStandardMaterial color="#0A121D" roughness={0.95} />
        </mesh>
        {/* Portal concrete collar */}
        {[-12.8, 12.8].map((pz, i) => (
          <mesh key={i} position={[0, 4.1, pz]} castShadow>
            <boxGeometry args={[14.8, 8.2, 1.2]} />
            <meshStandardMaterial map={concreteTex} color="#94A3B8" roughness={0.76} />
          </mesh>
        ))}
        {/* Interior sodium ceiling strip lights */}
        {[-9, -3, 3, 9].map((lz) => (
          <mesh key={lz} position={[0, 5.15, lz]}>
            <boxGeometry args={[5.8, 0.14, 1.4]} />
            <meshStandardMaterial
              color="#FEF3C7"
              emissive="#F59E0B"
              emissiveIntensity={isNight ? 2.8 : 1.6}
            />
          </mesh>
        ))}
      </group>

      {/* Concrete retaining wall along mountain shoulder */}
      <mesh position={[35, 9.2, 24]} rotation={[0, 0.42, 0]} castShadow>
        <boxGeometry args={[1.4, 7.5, 36]} />
        <meshStandardMaterial map={concreteTex} color="#768494" roughness={0.84} />
      </mesh>

      {/* Illustrative Distant Hilltop Temple Silhouette Landmark */}
      <group position={[-66, 21, 52]}>
        <mesh position={[0, 1.2, 0]} castShadow>
          <boxGeometry args={[14, 2.4, 14]} />
          <meshStandardMaterial color="#9A8570" roughness={0.88} />
        </mesh>
        <mesh position={[0, 4.2, 0]} castShadow>
          <boxGeometry args={[8.5, 3.6, 8.5]} />
          <meshStandardMaterial color="#B59E84" roughness={0.82} />
        </mesh>
        <mesh position={[0, 8.2, 0]} castShadow>
          <coneGeometry args={[4.4, 5.2, 4]} />
          <meshStandardMaterial color="#C8AE8E" roughness={0.76} />
        </mesh>
      </group>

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
