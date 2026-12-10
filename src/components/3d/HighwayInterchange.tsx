import { useMemo } from 'react';
import * as THREE from 'three';

interface HighwayInterchangeProps {
  position?: [number, number, number];
  scale?: number;
  wireframe?: boolean;
}

export function HighwayInterchange({
  position = [0, 0, 0],
  scale = 1,
  wireframe = false,
}: HighwayInterchangeProps) {
  const { rampGeoA, rampGeoB, loopGeo } = useMemo(() => {
    const curveA = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-4.5, 0.35, -18),
      new THREE.Vector3(-7.2, 1.6, -9),
      new THREE.Vector3(-12.5, 4.4, -2),
      new THREE.Vector3(-18, 6.2, 0),
    ]);
    const curveB = new THREE.CatmullRomCurve3([
      new THREE.Vector3(4.5, 0.35, 18),
      new THREE.Vector3(7.2, 1.6, 9),
      new THREE.Vector3(12.5, 4.4, 2),
      new THREE.Vector3(18, 6.2, 0),
    ]);
    const loopCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(4.8, 0.35, -4),
      new THREE.Vector3(14, 0.9, -11),
      new THREE.Vector3(16, 2.8, -3),
      new THREE.Vector3(9, 5.4, 1.5),
      new THREE.Vector3(0, 6.2, 0),
    ]);

    return {
      rampGeoA: new THREE.TubeGeometry(curveA, 28, 1.65, 8, false),
      rampGeoB: new THREE.TubeGeometry(curveB, 28, 1.65, 8, false),
      loopGeo: new THREE.TubeGeometry(loopCurve, 36, 1.45, 8, false),
    };
  }, []);

  return (
    <group position={position} scale={[scale, scale, scale]}>
      {/* Main-line lower highway spine */}
      <mesh position={[0, 0.3, 0]} receiveShadow>
        <boxGeometry args={[10, 0.45, 44]} />
        <meshStandardMaterial color="#1E2733" roughness={0.82} metalness={0.08} wireframe={wireframe} />
      </mesh>
      {/* Cross-over elevated grade-separated deck */}
      <mesh position={[0, 6.2, 0]} castShadow receiveShadow>
        <boxGeometry args={[42, 0.72, 8.2]} />
        <meshStandardMaterial color="#516173" roughness={0.75} metalness={0.1} wireframe={wireframe} />
      </mesh>
      <mesh position={[0, 6.58, 0]} receiveShadow>
        <boxGeometry args={[42, 0.06, 7.2]} />
        <meshStandardMaterial color="#1D2632" roughness={0.78} wireframe={wireframe} />
      </mesh>

      {/* Pier supports */}
      {[-12, -5.8, 5.8, 12].map((px) => (
        <mesh key={px} position={[px, 3.0, 0]} castShadow>
          <cylinderGeometry args={[0.62, 0.78, 5.8, 12]} />
          <meshStandardMaterial color="#7C8B9B" roughness={0.75} wireframe={wireframe} />
        </mesh>
      ))}

      {/* Trumpet interchange swept ramps */}
      <mesh geometry={rampGeoA} castShadow receiveShadow>
        <meshStandardMaterial color="#273240" roughness={0.78} metalness={0.08} wireframe={wireframe} />
      </mesh>
      <mesh geometry={rampGeoB} castShadow receiveShadow>
        <meshStandardMaterial color="#273240" roughness={0.78} metalness={0.08} wireframe={wireframe} />
      </mesh>
      <mesh geometry={loopGeo} castShadow receiveShadow>
        <meshStandardMaterial color="#2F3B4A" roughness={0.76} metalness={0.08} wireframe={wireframe} />
      </mesh>

      {/* Overhead directional highway gantry sign */}
      <group position={[0, 0, -15]}>
        <mesh position={[-5.4, 3.3, 0]}>
          <cylinderGeometry args={[0.14, 0.16, 6.6, 8]} />
          <meshStandardMaterial color="#94A3B8" metalness={0.8} roughness={0.25} />
        </mesh>
        <mesh position={[5.4, 3.3, 0]}>
          <cylinderGeometry args={[0.14, 0.16, 6.6, 8]} />
          <meshStandardMaterial color="#94A3B8" metalness={0.8} roughness={0.25} />
        </mesh>
        <mesh position={[0, 6.3, 0]}>
          <boxGeometry args={[11.2, 0.25, 0.25]} />
          <meshStandardMaterial color="#CBD5E1" metalness={0.8} roughness={0.25} />
        </mesh>
        <mesh position={[0, 6.2, 0.18]}>
          <boxGeometry args={[7.4, 1.45, 0.12]} />
          <meshStandardMaterial color="#065F46" roughness={0.45} metalness={0.12} />
        </mesh>
      </group>
    </group>
  );
}
