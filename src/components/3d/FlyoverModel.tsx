import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { createConcreteTexture, createHighwayAsphaltTexture } from '../../lib/threeUtils';

interface FlyoverModelProps {
  position?: [number, number, number];
  rotationY?: number;
  spanLength?: number;
  deckHeight?: number;
  deckWidth?: number;
  wireframe?: boolean;
}

export function FlyoverModel({
  position = [0, 0, 0],
  rotationY = Math.PI / 2,
  spanLength = 56,
  deckHeight = 6.2,
  deckWidth = 10.5,
  wireframe = false,
}: FlyoverModelProps) {
  const asphaltTex = useMemo(() => {
    const tex = createHighwayAsphaltTexture(2);
    tex.repeat.set(1, 5);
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

  const pierPositions = useMemo(() => {
    const count = 4;
    const step = (spanLength - 10) / (count - 1);
    return Array.from({ length: count }, (_, i) => -spanLength / 2 + 5 + i * step);
  }, [spanLength]);

  return (
    <group position={position} rotation={[0, rotationY, 0]}>
      {/* Main elevated asphalt surface */}
      <mesh position={[0, deckHeight + 0.36, 0]} receiveShadow>
        <boxGeometry args={[deckWidth - 0.8, 0.08, spanLength]} />
        <meshStandardMaterial
          map={asphaltTex}
          roughness={0.76}
          metalness={0.08}
          wireframe={wireframe}
        />
      </mesh>

      {/* Cantilever concrete viaduct slab */}
      <mesh position={[0, deckHeight + 0.16, 0]} castShadow receiveShadow>
        <boxGeometry args={[deckWidth, 0.36, spanLength]} />
        <meshStandardMaterial
          map={concreteTex}
          color="#8D9BA8"
          roughness={0.72}
          metalness={0.08}
          wireframe={wireframe}
        />
      </mesh>

      {/* Box-girder soffit spine */}
      <mesh position={[0, deckHeight - 0.55, 0]} castShadow receiveShadow>
        <boxGeometry args={[deckWidth * 0.56, 1.1, spanLength - 0.4]} />
        <meshStandardMaterial
          map={concreteTex}
          color="#6B7A8C"
          roughness={0.78}
          metalness={0.06}
          wireframe={wireframe}
        />
      </mesh>

      {/* Crash barrier concrete parapets */}
      {[-1, 1].map((side) => (
        <mesh
          key={side}
          position={[side * (deckWidth / 2 - 0.22), deckHeight + 0.68, 0]}
          castShadow
        >
          <boxGeometry args={[0.38, 0.68, spanLength]} />
          <meshStandardMaterial
            color="#9BA8B7"
            roughness={0.68}
            metalness={0.08}
            wireframe={wireframe}
          />
        </mesh>
      ))}

      {/* Reinforced concrete hammerhead piers & foundations */}
      {pierPositions.map((zPos, i) => (
        <group key={i} position={[0, 0, zPos]}>
          {/* Pile cap plinth flush on ground */}
          <mesh position={[0, 0.22, 0]} receiveShadow>
            <boxGeometry args={[3.8, 0.44, 2.4]} />
            <meshStandardMaterial color="#4B5969" roughness={0.9} metalness={0.05} />
          </mesh>
          {/* Tapered pier shaft */}
          <mesh position={[0, deckHeight / 2 - 0.45, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[0.85, 1.05, deckHeight - 1.3, 16]} />
            <meshStandardMaterial
              map={concreteTex}
              color="#7C8B9B"
              roughness={0.76}
              metalness={0.05}
              wireframe={wireframe}
            />
          </mesh>
          {/* Flared pier cap */}
          <mesh position={[0, deckHeight - 1.35, 0]} castShadow>
            <boxGeometry args={[deckWidth * 0.72, 0.7, 1.9]} />
            <meshStandardMaterial
              color="#8695A6"
              roughness={0.74}
              metalness={0.08}
              wireframe={wireframe}
            />
          </mesh>
        </group>
      ))}

      {/* Approach ramps at both ends */}
      {[-1, 1].map((end) => (
        <mesh
          key={end}
          position={[0, deckHeight * 0.5, end * (spanLength / 2 + 8)]}
          rotation={[end * 0.34, 0, 0]}
          castShadow
          receiveShadow
        >
          <boxGeometry args={[deckWidth - 0.4, 0.48, 17]} />
          <meshStandardMaterial
            color="#556577"
            roughness={0.82}
            metalness={0.06}
            wireframe={wireframe}
          />
        </mesh>
      ))}
    </group>
  );
}
