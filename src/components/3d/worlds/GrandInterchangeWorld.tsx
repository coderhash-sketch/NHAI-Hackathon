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

export function GrandInterchangeWorld({
  playing,
  density,
  speedMultiplier,
  restartSeq,
  isNight,
}: WorldSceneProps) {
  const asphaltTex = useMemo(() => createHighwayAsphaltTexture(2), []);
  const concreteTex = useMemo(() => createConcreteTexture(), []);

  // Mainline NS (ground), Overpass EW (elevated), + 4 swept cloverleaf/trumpet loop ramps + mid roundabout
  const nsPoints = useMemo<Array<[number, number, number]>>(
    () => [
      [0, 0.35, -108],
      [0, 0.35, 0],
      [0, 0.35, 108],
    ],
    []
  );
  const ewPoints = useMemo<Array<[number, number, number]>>(
    () => [
      [-108, 7.6, 0],
      [-36, 7.8, 0],
      [0, 8.0, 0],
      [36, 7.8, 0],
      [108, 7.6, 0],
    ],
    []
  );

  // 4 cloverleaf loops linking NS mainline with EW elevated corridor
  const loopSpecs = useMemo<Array<Array<[number, number, number]>>>(
    () => [
      [
        [4.5, 0.35, -36],
        [24, 1.4, -34],
        [34, 3.8, -18],
        [22, 6.8, -4.5],
        [6, 7.9, -2.2],
      ],
      [
        [-4.5, 0.35, 36],
        [-24, 1.4, 34],
        [-34, 3.8, 18],
        [-22, 6.8, 4.5],
        [-6, 7.9, 2.2],
      ],
      [
        [-36, 7.7, -4.5],
        [-34, 4.4, -22],
        [-18, 1.8, -32],
        [-4.5, 0.35, -20],
      ],
      [
        [36, 7.7, 4.5],
        [34, 4.4, 22],
        [18, 1.8, 32],
        [4.5, 0.35, 20],
      ],
    ],
    []
  );

  // Outer sweeping arterial roundabout circle at ground level
  const roundaboutPoints = useMemo<Array<[number, number, number]>>(() => {
    const pts: Array<[number, number, number]> = [];
    const r = 46;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      pts.push([Math.cos(a) * r, 0.35, Math.sin(a) * r]);
    }
    return pts;
  }, []);

  const { nsGeo, ewGeo, loopGeos, roundaboutGeo, ewPiers, loopPiers } = useMemo(() => {
    const cNs = new THREE.CatmullRomCurve3(nsPoints.map((p) => new THREE.Vector3(...p)));
    const cEw = new THREE.CatmullRomCurve3(ewPoints.map((p) => new THREE.Vector3(...p)));
    const cLoops = loopSpecs.map(
      (pts) => new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)))
    );
    const cRound = new THREE.CatmullRomCurve3(
      roundaboutPoints.map((p) => new THREE.Vector3(...p)),
      true
    );

    return {
      nsGeo: buildRoadRibbonGeometry(cNs, 12.2, 0.38, 48),
      ewGeo: buildRoadRibbonGeometry(cEw, 11.4, 0.88, 64),
      loopGeos: cLoops.map((c) => buildRoadRibbonGeometry(c, 5.2, 0.56, 48)),
      roundaboutGeo: buildRoadRibbonGeometry(cRound, 6.4, 0.34, 96, true),
      ewPiers: sampleCurvePierTransforms(cEw, 11, 2),
      loopPiers: cLoops.flatMap((c) => sampleCurvePierTransforms(c, 5, 2)),
    };
  }, [nsPoints, ewPoints, loopSpecs, roundaboutPoints]);

  useEffect(() => {
    return () => {
      asphaltTex.dispose();
      concreteTex.dispose();
      nsGeo.dispose();
      ewGeo.dispose();
      loopGeos.forEach((g) => g.dispose());
      roundaboutGeo.dispose();
    };
  }, [asphaltTex, concreteTex, nsGeo, ewGeo, loopGeos, roundaboutGeo]);

  const trafficLanes = useMemo<LanePathSpec[]>(() => {
    return [
      {
        id: 'int-ns-sb',
        points: nsPoints,
        lateralOffset: 2.8,
        speedRange: [12, 16],
        allowedKinds: ['sedan', 'suv', 'sports', 'luxury'],
      },
      {
        id: 'int-ns-nb',
        points: [...nsPoints].reverse(),
        lateralOffset: 2.8,
        speedRange: [10.5, 14.5],
        allowedKinds: ['truck', 'bus', 'sedan', 'hatchback'],
      },
      {
        id: 'int-ew-eb',
        points: ewPoints,
        lateralOffset: 2.7,
        speedRange: [12, 16],
        allowedKinds: ['sedan', 'luxury', 'suv'],
      },
      {
        id: 'int-ew-wb',
        points: [...ewPoints].reverse(),
        lateralOffset: 2.7,
        speedRange: [10, 14],
        allowedKinds: ['bus', 'truck', 'tanker', 'sedan'],
      },
      {
        id: 'int-loop-0',
        points: loopSpecs[0],
        lateralOffset: 0,
        speedRange: [8.5, 11.5],
        allowedKinds: ['sedan', 'hatchback', 'suv'],
      },
      {
        id: 'int-loop-1',
        points: loopSpecs[1],
        lateralOffset: 0,
        speedRange: [8.5, 11.5],
        allowedKinds: ['sedan', 'suv', 'sports'],
      },
      {
        id: 'int-roundabout',
        points: roundaboutPoints,
        closed: true,
        lateralOffset: 0,
        speedRange: [9.5, 12.5],
        allowedKinds: ['sedan', 'bus', 'hatchback', 'suv'],
      },
    ];
  }, [nsPoints, ewPoints, loopSpecs, roundaboutPoints]);

  return (
    <group>
      {/* Landscaped green interchange grounds */}
      <mesh position={[0, -0.04, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[340, 340]} />
        <meshStandardMaterial color="#183A2E" roughness={0.94} />
      </mesh>

      {/* Landscaped green cloverleaf lawn mounds */}
      {[
        [18, -18],
        [-18, 18],
        [-18, -18],
        [18, 18],
      ].map(([lx, lz], i) => (
        <mesh key={i} position={[lx, 0.25, lz]} receiveShadow>
          <cylinderGeometry args={[10, 12, 0.5, 20]} />
          <meshStandardMaterial color="#1E523D" roughness={0.92} />
        </mesh>
      ))}

      {/* Mainline, elevated viaduct, loops, and roundabout */}
      <mesh geometry={nsGeo} receiveShadow>
        <meshStandardMaterial map={asphaltTex} roughness={0.76} />
      </mesh>
      <mesh geometry={ewGeo} castShadow receiveShadow>
        <meshStandardMaterial map={asphaltTex} roughness={0.74} />
      </mesh>
      {loopGeos.map((g, i) => (
        <mesh key={i} geometry={g} castShadow receiveShadow>
          <meshStandardMaterial map={asphaltTex} roughness={0.76} />
        </mesh>
      ))}
      <mesh geometry={roundaboutGeo} receiveShadow>
        <meshStandardMaterial map={asphaltTex} roughness={0.76} />
      </mesh>

      {/* Structural Piers */}
      {[...ewPiers, ...loopPiers].map((pier, idx) => (
        <group key={idx} position={[pier.x, 0, pier.z]} rotation={[0, pier.rotY, 0]}>
          <mesh position={[0, pier.y * 0.5 - 0.3, 0]} castShadow>
            <cylinderGeometry args={[0.68, 0.88, pier.y - 0.35, 10]} />
            <meshStandardMaterial map={concreteTex} color="#8291A1" roughness={0.76} />
          </mesh>
        </group>
      ))}

      {/* Overhead Directional Highway Sign Gantries */}
      {[-56, 56].map((gz) => (
        <group key={gz} position={[0, 0, gz]}>
          {[-6.8, 6.8].map((sx) => (
            <mesh key={sx} position={[sx, 3.6, 0]}>
              <cylinderGeometry args={[0.16, 0.18, 7.2, 8]} />
              <meshStandardMaterial color="#94A3B8" metalness={0.82} />
            </mesh>
          ))}
          <mesh position={[0, 7.0, 0]}>
            <boxGeometry args={[14.2, 0.28, 0.28]} />
            <meshStandardMaterial color="#CBD5E1" metalness={0.82} />
          </mesh>
          <mesh position={[0, 6.8, 0.2]}>
            <boxGeometry args={[9.2, 1.5, 0.14]} />
            <meshStandardMaterial
              color="#065F46"
              emissive={isNight ? '#10B981' : '#000000'}
              emissiveIntensity={isNight ? 0.25 : 0}
            />
          </mesh>
        </group>
      ))}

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
