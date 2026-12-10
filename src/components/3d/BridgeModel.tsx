import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { createConcreteTexture, createHighwayAsphaltTexture } from '../../lib/threeUtils';

interface BridgeModelProps {
  variant?: 'cable_stayed' | 'concrete';
  position?: [number, number, number];
  rotationY?: number;
  spanLength?: number;
  deckHeight?: number;
  wireframe?: boolean;
}

function CableSegment({
  start,
  end,
}: {
  start: [number, number, number];
  end: [number, number, number];
}) {
  const { midpoint, length, quaternion } = useMemo(() => {
    const a = new THREE.Vector3(...start);
    const b = new THREE.Vector3(...end);
    const mid = a.clone().add(b).multiplyScalar(0.5);
    const dir = b.clone().sub(a);
    const len = dir.length();
    const quat = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      dir.normalize()
    );
    return { midpoint: mid, length: len, quaternion: quat };
  }, [start, end]);

  return (
    <mesh position={midpoint} quaternion={quaternion}>
      <cylinderGeometry args={[0.045, 0.045, length, 6]} />
      <meshStandardMaterial color="#CBD5E1" metalness={0.85} roughness={0.22} />
    </mesh>
  );
}

export function BridgeModel({
  variant = 'cable_stayed',
  position = [0, 0, 0],
  rotationY = 0,
  spanLength = 54,
  deckHeight = 3.8,
  wireframe = false,
}: BridgeModelProps) {
  const asphaltTex = useMemo(() => {
    const tex = createHighwayAsphaltTexture(2);
    tex.repeat.set(1, 6);
    return tex;
  }, []);

  const concreteTex = useMemo(() => {
    const tex = createConcreteTexture();
    tex.repeat.set(2, 4);
    return tex;
  }, []);

  useEffect(() => {
    return () => {
      asphaltTex.dispose();
      concreteTex.dispose();
    };
  }, [asphaltTex, concreteTex]);

  const deckWidth = 10.6;
  const pylonZ = [-spanLength * 0.24, spanLength * 0.24];
  const cableOffsets = [4.5, 8.2, 11.8, 15.4];

  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      {/* River channel surface below bridge */}
      <mesh position={[0, 0.04, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[deckWidth * 3.8, spanLength * 0.72]} />
        <meshStandardMaterial
          color="#0A2E46"
          roughness={0.14}
          metalness={0.62}
          wireframe={wireframe}
        />
      </mesh>

      {/* Bridge roadway deck */}
      <mesh position={[0, deckHeight + 0.34, 0]} receiveShadow>
        <boxGeometry args={[deckWidth - 0.9, 0.08, spanLength]} />
        <meshStandardMaterial
          map={asphaltTex}
          roughness={0.76}
          metalness={0.08}
          wireframe={wireframe}
        />
      </mesh>

      {/* Prestressed structural girder deck */}
      <mesh position={[0, deckHeight, 0]} castShadow receiveShadow>
        <boxGeometry args={[deckWidth, 0.62, spanLength]} />
        <meshStandardMaterial
          map={concreteTex}
          color="#8695A6"
          roughness={0.72}
          metalness={0.1}
          wireframe={wireframe}
        />
      </mesh>

      {/* Parapet railings */}
      {[-1, 1].map((side) => (
        <mesh
          key={side}
          position={[side * (deckWidth / 2 - 0.22), deckHeight + 0.66, 0]}
          castShadow
        >
          <boxGeometry args={[0.32, 0.64, spanLength]} />
          <meshStandardMaterial color="#AEB9C6" roughness={0.55} metalness={0.35} />
        </mesh>
      ))}

      {variant === 'cable_stayed' ? (
        pylonZ.map((pz, pIdx) => (
          <group key={pIdx} position={[0, 0, pz]}>
            {/* Caisson foundation */}
            <mesh position={[0, 0.6, 0]} receiveShadow>
              <boxGeometry args={[deckWidth + 2.4, 1.2, 3.2]} />
              <meshStandardMaterial color="#475569" roughness={0.9} />
            </mesh>
            {/* Twin concrete A-frame pylons */}
            {[-1, 1].map((side) => (
              <mesh
                key={side}
                position={[side * (deckWidth / 2 - 0.35), 9.6, 0]}
                castShadow
              >
                <boxGeometry args={[0.92, 18.2, 1.25]} />
                <meshStandardMaterial
                  map={concreteTex}
                  color="#A3B1C2"
                  roughness={0.62}
                  metalness={0.12}
                  wireframe={wireframe}
                />
              </mesh>
            ))}
            {/* Pylon upper & lower struts */}
            <mesh position={[0, 16.5, 0]} castShadow>
              <boxGeometry args={[deckWidth, 1.0, 1.1]} />
              <meshStandardMaterial color="#94A3B8" roughness={0.65} metalness={0.12} />
            </mesh>
            <mesh position={[0, deckHeight - 0.6, 0]} castShadow>
              <boxGeometry args={[deckWidth + 1.2, 0.9, 1.8]} />
              <meshStandardMaterial color="#7C8A99" roughness={0.75} />
            </mesh>

            {/* Radial steel stay cables anchored to both sides of pylon */}
            {[-1, 1].map((side) =>
              cableOffsets.flatMap((dz) =>
                [-1, 1].map((dir) => (
                  <CableSegment
                    key={`${side}-${dz}-${dir}`}
                    start={[side * (deckWidth / 2 - 0.35), 16.2 - dz * 0.22, 0]}
                    end={[side * (deckWidth / 2 - 0.3), deckHeight + 0.4, dir * dz]}
                  />
                ))
              )
            )}
          </group>
        ))
      ) : (
        /* Multi-span concrete girder piers */
        [-spanLength * 0.35, -spanLength * 0.12, spanLength * 0.12, spanLength * 0.35].map(
          (pz, i) => (
            <group key={i} position={[0, 0, pz]}>
              <mesh position={[0, 0.35, 0]} receiveShadow>
                <boxGeometry args={[deckWidth * 0.8, 0.7, 2.2]} />
                <meshStandardMaterial color="#475569" roughness={0.88} />
              </mesh>
              {[-2.8, 2.8].map((px) => (
                <mesh key={px} position={[px, deckHeight * 0.48, 0]} castShadow>
                  <cylinderGeometry args={[0.62, 0.76, deckHeight, 14]} />
                  <meshStandardMaterial
                    map={concreteTex}
                    color="#8594A5"
                    roughness={0.76}
                    wireframe={wireframe}
                  />
                </mesh>
              ))}
              <mesh position={[0, deckHeight - 0.68, 0]} castShadow>
                <boxGeometry args={[deckWidth * 0.92, 0.72, 1.65]} />
                <meshStandardMaterial color="#94A3B8" roughness={0.72} />
              </mesh>
            </group>
          )
        )
      )}
    </group>
  );
}
