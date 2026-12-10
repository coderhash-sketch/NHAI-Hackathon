import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { createConcreteTexture, createHighwayAsphaltTexture } from '../../../lib/threeUtils';
import { TrafficSystem, type LanePathSpec, type TrafficDensity } from '../TrafficSystem';

interface WorldSceneProps {
  playing: boolean;
  density: TrafficDensity;
  speedMultiplier: number;
  restartSeq: number;
  isNight: boolean;
}

export function PremiumConvoyWorld({
  playing,
  density,
  speedMultiplier,
  restartSeq,
  isNight,
}: WorldSceneProps) {
  const asphaltTex = useMemo(() => {
    const tex = createHighwayAsphaltTexture(3);
    tex.repeat.set(1, 22);
    return tex;
  }, []);
  const concreteTex = useMemo(() => {
    const tex = createConcreteTexture();
    tex.repeat.set(2, 16);
    return tex;
  }, []);

  useEffect(() => {
    return () => {
      asphaltTex.dispose();
      concreteTex.dispose();
    };
  }, [asphaltTex, concreteTex]);

  // Instanced median palms & sleek warm LED highway luminaires
  const poleCount = 18;
  const poleRef = useRef<THREE.InstancedMesh | null>(null);
  const lampRef = useRef<THREE.InstancedMesh | null>(null);
  const palmRef = useRef<THREE.InstancedMesh | null>(null);
  const skylineRef = useRef<THREE.InstancedMesh | null>(null);

  useEffect(() => {
    const dummy = new THREE.Object3D();
    if (poleRef.current && lampRef.current) {
      for (let i = 0; i < poleCount; i++) {
        const z = -98 + (i * 196) / (poleCount - 1);
        dummy.position.set(0, 3.6, z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        poleRef.current.setMatrixAt(i, dummy.matrix);

        dummy.position.set(0, 7.1, z);
        dummy.updateMatrix();
        lampRef.current.setMatrixAt(i, dummy.matrix);
      }
      poleRef.current.instanceMatrix.needsUpdate = true;
      poleRef.current.computeBoundingSphere();
      lampRef.current.instanceMatrix.needsUpdate = true;
      lampRef.current.computeBoundingSphere();
    }

    if (palmRef.current) {
      for (let i = 0; i < poleCount; i++) {
        const z = -92 + (i * 184) / (poleCount - 1);
        dummy.position.set(0, 1.55, z);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        palmRef.current.setMatrixAt(i, dummy.matrix);
      }
      palmRef.current.instanceMatrix.needsUpdate = true;
      palmRef.current.computeBoundingSphere();
    }

    if (skylineRef.current) {
      const color = new THREE.Color();
      for (let i = 0; i < 24; i++) {
        const x = -110 + i * 9.6;
        const z = -128 - (i % 3) * 14;
        const h = 24 + ((i * 17) % 38);
        dummy.position.set(x, h * 0.5, z);
        dummy.scale.set(6.8 + (i % 3) * 1.4, h, 7.2);
        dummy.updateMatrix();
        skylineRef.current.setMatrixAt(i, dummy.matrix);
        color.setHSL(0.58, 0.3, 0.16 + (i % 4) * 0.03);
        skylineRef.current.setColorAt(i, color);
      }
      skylineRef.current.instanceMatrix.needsUpdate = true;
      if (skylineRef.current.instanceColor) skylineRef.current.instanceColor.needsUpdate = true;
      skylineRef.current.computeBoundingSphere();
    }
  }, []);

  const trafficLanes = useMemo<LanePathSpec[]>(() => {
    const nbMain: Array<[number, number, number]> = [
      [0, 0.36, 108],
      [0, 0.36, 0],
      [0, 0.36, -108],
    ];
    const sbMain: Array<[number, number, number]> = [
      [0, 0.36, -108],
      [0, 0.36, 0],
      [0, 0.36, 108],
    ];
    return [
      {
        id: 'convoy-vip-lane',
        points: nbMain,
        closed: true,
        lateralOffset: -3.1,
        speedRange: [14, 14],
        convoyFormation: true,
      },
      {
        id: 'convoy-nb-outer',
        points: nbMain,
        closed: true,
        lateralOffset: -6.2,
        speedRange: [11, 14],
        allowedKinds: ['luxury', 'sports', 'sedan', 'suv'],
      },
      {
        id: 'convoy-sb-fast',
        points: sbMain,
        closed: true,
        lateralOffset: -3.2,
        speedRange: [12.5, 16],
        allowedKinds: ['sports', 'luxury', 'sedan'],
      },
      {
        id: 'convoy-sb-slow',
        points: sbMain,
        closed: true,
        lateralOffset: -6.2,
        speedRange: [9.5, 12],
        allowedKinds: ['bus', 'suv', 'truck', 'sedan'],
      },
    ];
  }, []);

  return (
    <group>
      {/* Sleek landscaped corridor ground */}
      <mesh position={[0, -0.04, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[340, 340]} />
        <meshStandardMaterial color="#12212E" roughness={0.92} />
      </mesh>

      {/* Dual 3-lane polished asphalt expressway decks */}
      {[-4.8, 4.8].map((x) => (
        <mesh key={x} position={[x, 0.24, 0]} receiveShadow>
          <boxGeometry args={[7.2, 0.24, 224]} />
          <meshPhysicalMaterial
            map={asphaltTex}
            roughness={0.44}
            metalness={0.14}
            clearcoat={0.22}
          />
        </mesh>
      ))}

      {/* Landscaped concrete central median */}
      <mesh position={[0, 0.42, 0]} castShadow receiveShadow>
        <boxGeometry args={[2.1, 0.48, 224]} />
        <meshStandardMaterial map={concreteTex} color="#7C8B9B" roughness={0.78} />
      </mesh>
      <mesh position={[0, 0.68, 0]}>
        <boxGeometry args={[1.1, 0.08, 223]} />
        <meshStandardMaterial color="#1B5E3F" roughness={0.92} />
      </mesh>

      {/* Sleek galvanized crash barriers */}
      {[-8.8, 8.8].map((x) => (
        <mesh key={x} position={[x, 0.68, 0]} castShadow>
          <boxGeometry args={[0.18, 0.36, 224]} />
          <meshStandardMaterial color="#CBD5E1" metalness={0.78} roughness={0.24} />
        </mesh>
      ))}

      {/* Illustrative Civic Gateway Arch */}
      <group position={[0, 0, -24]}>
        {[-10.2, 10.2].map((ax) => (
          <mesh key={ax} position={[ax, 5.4, 0]} castShadow>
            <boxGeometry args={[1.1, 10.8, 1.4]} />
            <meshStandardMaterial map={concreteTex} color="#9FB0C2" roughness={0.55} />
          </mesh>
        ))}
        <mesh position={[0, 10.6, 0]} castShadow>
          <boxGeometry args={[21.8, 1.1, 1.6]} />
          <meshStandardMaterial color="#0F2942" metalness={0.62} roughness={0.28} />
        </mesh>
        <mesh position={[0, 10.0, 0.85]}>
          <boxGeometry args={[18.8, 0.2, 0.12]} />
          <meshStandardMaterial
            color="#16C7E8"
            emissive="#16C7E8"
            emissiveIntensity={isNight ? 2.6 : 1.0}
          />
        </mesh>
      </group>

      {/* Instanced median luminaires & median greenery */}
      <instancedMesh ref={poleRef} args={[undefined, undefined, poleCount]} castShadow>
        <cylinderGeometry args={[0.09, 0.14, 7.2, 8]} />
        <meshStandardMaterial color="#94A3B8" metalness={0.82} roughness={0.22} />
      </instancedMesh>
      <instancedMesh ref={lampRef} args={[undefined, undefined, poleCount]}>
        <boxGeometry args={[3.4, 0.14, 0.32]} />
        <meshStandardMaterial
          color="#FEF3C7"
          emissive="#FBBF24"
          emissiveIntensity={isNight ? 3.0 : 0.8}
        />
      </instancedMesh>
      <instancedMesh ref={palmRef} args={[undefined, undefined, poleCount]} castShadow>
        <coneGeometry args={[0.68, 1.9, 7]} />
        <meshStandardMaterial color="#1F7A4D" roughness={0.84} />
      </instancedMesh>

      {/* Distant modern skyline silhouettes */}
      <instancedMesh ref={skylineRef} args={[undefined, undefined, 24]}>
        <boxGeometry args={[1, 1, 1]} />
        <meshStandardMaterial
          color="#1E3A5F"
          metalness={0.55}
          roughness={0.35}
          emissive={isNight ? '#38BDF8' : '#000000'}
          emissiveIntensity={isNight ? 0.18 : 0}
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
