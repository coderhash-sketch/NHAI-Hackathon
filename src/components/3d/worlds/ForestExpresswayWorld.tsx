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

export function ForestExpresswayWorld({
  playing,
  density,
  speedMultiplier,
  restartSeq,
  isNight,
}: WorldSceneProps) {
  const asphaltTex = useMemo(() => createHighwayAsphaltTexture(3), []);
  const concreteTex = useMemo(() => createConcreteTexture(), []);

  // Winding S-curve highway spine across valley + elevated river bridge span
  const spinePoints = useMemo<Array<[number, number, number]>>(
    () => [
      [-18, 0.45, -105],
      [-14, 0.45, -72],
      [-5, 1.3, -38],
      [4, 3.2, -4], // river bridge crest
      [10, 1.4, 32],
      [14, 0.45, 68],
      [12, 0.45, 105],
    ],
    []
  );

  const spineCurve = useMemo(
    () =>
      new THREE.CatmullRomCurve3(
        spinePoints.map((p) => new THREE.Vector3(...p)),
        false,
        'catmullrom',
        0.4
      ),
    [spinePoints]
  );

  // Build dual carriageways offset left and right from center median
  const { leftDeckGeo, rightDeckGeo, medianGeo, terrainGeo, bridgePiers } = useMemo(() => {
    const sampleSideCurve = (sideOffset: number) => {
      const pts: THREE.Vector3[] = [];
      const up = new THREE.Vector3(0, 1, 0);
      const tan = new THREE.Vector3();
      const side = new THREE.Vector3();
      for (let i = 0; i <= 24; i++) {
        const u = i / 24;
        const p = spineCurve.getPointAt(u);
        spineCurve.getTangentAt(u, tan).normalize();
        side.crossVectors(up, tan).normalize();
        pts.push(p.clone().addScaledVector(side, sideOffset));
      }
      return new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.35);
    };

    const leftCurve = sampleSideCurve(-4.6);
    const rightCurve = sampleSideCurve(4.6);

    const tGeo = new THREE.PlaneGeometry(340, 320, 64, 64);
    tGeo.rotateX(-Math.PI / 2);
    const pos = tGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      // Approximate centerline x at z
      const centerX = Math.sin(z * 0.024) * 12;
      const dist = Math.abs(x - centerX);
      const riverCut = Math.exp(-Math.pow((z + 4) / 14, 2)) * 3.8;
      const ridge =
        THREE.MathUtils.smoothstep(dist, 14, 46) *
        (Math.sin(x * 0.05) * Math.cos(z * 0.045) * 8.5 +
          Math.cos(x * 0.09 + z * 0.06) * 3.2 +
          4.5);
      pos.setY(i, ridge - riverCut - 0.15);
    }
    tGeo.computeVertexNormals();

    return {
      leftDeckGeo: buildRoadRibbonGeometry(leftCurve, 6.8, 0.55, 96),
      rightDeckGeo: buildRoadRibbonGeometry(rightCurve, 6.8, 0.55, 96),
      medianGeo: buildRoadRibbonGeometry(spineCurve, 1.8, 0.72, 96),
      terrainGeo: tGeo,
      bridgePiers: sampleCurvePierTransforms(spineCurve, 18, 1.5),
    };
  }, [spineCurve]);

  useEffect(() => {
    return () => {
      asphaltTex.dispose();
      concreteTex.dispose();
      leftDeckGeo.dispose();
      rightDeckGeo.dispose();
      medianGeo.dispose();
      terrainGeo.dispose();
    };
  }, [asphaltTex, concreteTex, leftDeckGeo, rightDeckGeo, medianGeo, terrainGeo]);

  // Instanced dense pine & deciduous trees (240 trees)
  const treeCount = 240;
  const trunkRef = useRef<THREE.InstancedMesh | null>(null);
  const lowerConeRef = useRef<THREE.InstancedMesh | null>(null);
  const upperConeRef = useRef<THREE.InstancedMesh | null>(null);
  const poleRef = useRef<THREE.InstancedMesh | null>(null);
  const lampRef = useRef<THREE.InstancedMesh | null>(null);

  useEffect(() => {
    if (!trunkRef.current || !lowerConeRef.current || !upperConeRef.current) return;
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    for (let i = 0; i < treeCount; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const z = -108 + ((i * 7.3) % 216);
      const centerX = Math.sin(z * 0.024) * 12;
      const band = 16 + ((i * 19) % 72);
      const x = centerX + side * band;
      // Skip river basin
      const inRiver = Math.abs(z + 4) < 12;
      const scale = 0.8 + ((i * 13) % 45) / 40;
      const baseY = inRiver ? -2.2 : 0.4 + ((band - 16) / 72) * 5.2;

      dummy.position.set(x, baseY + 1.1 * scale, z);
      dummy.rotation.set(0, (i * 0.9) % Math.PI, 0);
      dummy.scale.set(scale, scale, scale);
      dummy.updateMatrix();
      trunkRef.current.setMatrixAt(i, dummy.matrix);

      dummy.position.set(x, baseY + 3.0 * scale, z);
      dummy.scale.set(scale * 1.1, scale, scale * 1.1);
      dummy.updateMatrix();
      lowerConeRef.current.setMatrixAt(i, dummy.matrix);

      dummy.position.set(x, baseY + 4.5 * scale, z);
      dummy.scale.set(scale * 0.85, scale * 0.9, scale * 0.85);
      dummy.updateMatrix();
      upperConeRef.current.setMatrixAt(i, dummy.matrix);

      color.setHSL(0.35 + ((i % 7) - 3) * 0.015, 0.54, 0.21 + (i % 5) * 0.03);
      lowerConeRef.current.setColorAt(i, color);
      upperConeRef.current.setColorAt(i, color.clone().offsetHSL(0, 0, 0.05));
    }
    trunkRef.current.instanceMatrix.needsUpdate = true;
    trunkRef.current.computeBoundingSphere();
    lowerConeRef.current.instanceMatrix.needsUpdate = true;
    if (lowerConeRef.current.instanceColor) lowerConeRef.current.instanceColor.needsUpdate = true;
    lowerConeRef.current.computeBoundingSphere();
    upperConeRef.current.instanceMatrix.needsUpdate = true;
    if (upperConeRef.current.instanceColor) upperConeRef.current.instanceColor.needsUpdate = true;
    upperConeRef.current.computeBoundingSphere();
  }, []);

  const poleCount = 16;
  useEffect(() => {
    if (!poleRef.current || !lampRef.current) return;
    const dummy = new THREE.Object3D();
    const tan = new THREE.Vector3();
    for (let i = 0; i < poleCount; i++) {
      const u = (i + 0.5) / poleCount;
      const p = spineCurve.getPointAt(u);
      spineCurve.getTangentAt(u, tan).normalize();
      const yaw = Math.atan2(tan.x, tan.z);

      dummy.position.set(p.x, p.y + 3.1, p.z);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      poleRef.current.setMatrixAt(i, dummy.matrix);

      dummy.position.set(p.x, p.y + 6.1, p.z);
      dummy.updateMatrix();
      lampRef.current.setMatrixAt(i, dummy.matrix);
    }
    poleRef.current.instanceMatrix.needsUpdate = true;
    poleRef.current.computeBoundingSphere();
    lampRef.current.instanceMatrix.needsUpdate = true;
    lampRef.current.computeBoundingSphere();
  }, [spineCurve]);

  const trafficLanes = useMemo<LanePathSpec[]>(() => {
    const revPoints = [...spinePoints].reverse();
    return [
      {
        id: 'forest-nb-fast',
        points: spinePoints,
        lateralOffset: 3.4,
        speedRange: [12, 16],
        allowedKinds: ['sedan', 'suv', 'sports', 'luxury'],
      },
      {
        id: 'forest-nb-slow',
        points: spinePoints,
        lateralOffset: 5.8,
        speedRange: [9, 11.5],
        allowedKinds: ['truck', 'bus', 'hatchback', 'tanker'],
      },
      {
        id: 'forest-sb-fast',
        points: revPoints,
        lateralOffset: 3.4,
        speedRange: [12.5, 16],
        allowedKinds: ['sedan', 'hatchback', 'suv', 'luxury'],
      },
      {
        id: 'forest-sb-slow',
        points: revPoints,
        lateralOffset: 5.8,
        speedRange: [8.8, 11],
        allowedKinds: ['truck', 'bus', 'construction'],
      },
    ];
  }, [spinePoints]);

  return (
    <group>
      {/* Rolling forest terrain */}
      <mesh geometry={terrainGeo} receiveShadow>
        <meshStandardMaterial color="#18392B" roughness={0.94} metalness={0.02} />
      </mesh>

      {/* River passing beneath the central bridge crest */}
      <mesh position={[0, -1.8, -4]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[280, 28]} />
        <meshPhysicalMaterial color="#0C4A6E" roughness={0.14} metalness={0.35} clearcoat={0.7} />
      </mesh>

      {/* Dual asphalt carriageways + concrete median */}
      <mesh geometry={leftDeckGeo} castShadow receiveShadow>
        <meshStandardMaterial map={asphaltTex} roughness={0.78} metalness={0.06} />
      </mesh>
      <mesh geometry={rightDeckGeo} castShadow receiveShadow>
        <meshStandardMaterial map={asphaltTex} roughness={0.78} metalness={0.06} />
      </mesh>
      <mesh geometry={medianGeo} castShadow receiveShadow>
        <meshStandardMaterial map={concreteTex} color="#7D8C9C" roughness={0.82} />
      </mesh>

      {/* Bridge piers supporting elevated river crossing */}
      {bridgePiers.map((pier, idx) => (
        <group key={idx} position={[pier.x, 0, pier.z]} rotation={[0, pier.rotY, 0]}>
          {[-4.6, 4.6].map((px) => (
            <mesh key={px} position={[px, pier.y * 0.5 - 1.1, 0]} castShadow>
              <cylinderGeometry args={[0.55, 0.72, pier.y + 1.8, 10]} />
              <meshStandardMaterial map={concreteTex} color="#8D9BA8" roughness={0.76} />
            </mesh>
          ))}
        </group>
      ))}

      {/* Instanced streetlights */}
      <instancedMesh ref={poleRef} args={[undefined, undefined, poleCount]} castShadow>
        <cylinderGeometry args={[0.08, 0.12, 6.2, 8]} />
        <meshStandardMaterial color="#94A3B8" metalness={0.8} roughness={0.28} />
      </instancedMesh>
      <instancedMesh ref={lampRef} args={[undefined, undefined, poleCount]}>
        <boxGeometry args={[3.2, 0.12, 0.28]} />
        <meshStandardMaterial
          color="#FFF7D6"
          emissive="#FBBF24"
          emissiveIntensity={isNight ? 2.8 : 0.7}
        />
      </instancedMesh>

      {/* Instanced dense forest */}
      <instancedMesh ref={trunkRef} args={[undefined, undefined, treeCount]} castShadow>
        <cylinderGeometry args={[0.18, 0.26, 2.2, 6]} />
        <meshStandardMaterial color="#4A3526" roughness={0.94} />
      </instancedMesh>
      <instancedMesh ref={lowerConeRef} args={[undefined, undefined, treeCount]} castShadow>
        <coneGeometry args={[1.55, 3.2, 7]} />
        <meshStandardMaterial color="#1B5E3C" roughness={0.88} />
      </instancedMesh>
      <instancedMesh ref={upperConeRef} args={[undefined, undefined, treeCount]} castShadow>
        <coneGeometry args={[1.15, 2.6, 7]} />
        <meshStandardMaterial color="#237048" roughness={0.86} />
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
