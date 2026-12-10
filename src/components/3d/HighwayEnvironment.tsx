import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { createTerrainGridTexture } from '../../lib/threeUtils';
import { ExpresswayModel } from './ExpresswayModel';
import { FlyoverModel } from './FlyoverModel';
import { BridgeModel } from './BridgeModel';
import { HighwayInterchange } from './HighwayInterchange';

interface HighwayEnvironmentProps {
  showTraffic?: boolean;
}

export function HighwayEnvironment({ showTraffic = true }: HighwayEnvironmentProps) {
  const terrainTex = useMemo(() => createTerrainGridTexture(), []);
  const treeTrunkRef = useRef<THREE.InstancedMesh | null>(null);
  const treeCanopyRef = useRef<THREE.InstancedMesh | null>(null);

  const terrainGeo = useMemo(() => {
    const geo = new THREE.PlaneGeometry(340, 340, 56, 56);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      // Keep the central highway corridor and river crossing flat
      const distFromHighway = Math.abs(x);
      const riverBand = Math.abs(z - 42) < 16 ? 0 : 1;
      const corridorMask = THREE.MathUtils.smoothstep(distFromHighway, 14, 38) * riverBand;
      const hill =
        (Math.sin(x * 0.045) * Math.cos(z * 0.038) * 5.2 +
          Math.sin(x * 0.11 + z * 0.08) * 1.8) *
        corridorMask;
      pos.setY(i, Math.max(-0.3, hill - 0.08));
    }
    geo.computeVertexNormals();
    return geo;
  }, []);

  useEffect(() => {
    return () => {
      terrainTex.dispose();
      terrainGeo.dispose();
    };
  }, [terrainTex, terrainGeo]);

  // Instanced roadside trees along corridor verges (64 trees)
  const treeCount = 64;
  useEffect(() => {
    if (!treeTrunkRef.current || !treeCanopyRef.current) return;
    const dummy = new THREE.Object3D();
    const tint = new THREE.Color();
    for (let i = 0; i < treeCount; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const idx = Math.floor(i / 2);
      const z = -92 + idx * 5.9;
      // Avoid placing trees inside river channel or interchange zone
      const xOffset =
        Math.abs(z + 24) < 22 ? side * (23 + (i % 4) * 2.5) : side * (12.8 + (i % 3) * 1.8);
      const scale = 0.85 + ((i * 19) % 30) / 100;

      dummy.position.set(xOffset, 0.9 * scale, z);
      dummy.scale.set(scale, scale, scale);
      dummy.rotation.set(0, (i * 0.7) % Math.PI, 0);
      dummy.updateMatrix();
      treeTrunkRef.current.setMatrixAt(i, dummy.matrix);

      dummy.position.set(xOffset, 2.75 * scale, z);
      dummy.scale.set(scale, scale * 1.15, scale);
      dummy.updateMatrix();
      treeCanopyRef.current.setMatrixAt(i, dummy.matrix);

      tint.setHSL(0.43 + ((i % 5) - 2) * 0.015, 0.56, 0.24 + (i % 4) * 0.025);
      treeCanopyRef.current.setColorAt(i, tint);
    }
    treeTrunkRef.current.instanceMatrix.needsUpdate = true;
    treeTrunkRef.current.computeBoundingSphere();
    treeCanopyRef.current.instanceMatrix.needsUpdate = true;
    if (treeCanopyRef.current.instanceColor) {
      treeCanopyRef.current.instanceColor.needsUpdate = true;
    }
    treeCanopyRef.current.computeBoundingSphere();
  }, []);

  return (
    <group>
      {/* Rolling green-slate terrain */}
      <mesh geometry={terrainGeo} receiveShadow>
        <meshStandardMaterial map={terrainTex} roughness={0.94} metalness={0.04} />
      </mesh>

      {/* Main 6-lane national expressway extending to horizon */}
      <ExpresswayModel length={210} lanesPerDirection={3} showTraffic={showTraffic} />

      {/* Grade-separated elevated flyover crossing mid-corridor */}
      <FlyoverModel position={[0, 0, -24]} rotationY={Math.PI / 2} spanLength={54} deckHeight={6.0} />

      {/* Trumpet ramp interchange network */}
      <HighwayInterchange position={[0, 0, -24]} scale={0.95} />

      {/* River channel & concrete/cable-stayed bridge downstream */}
      <BridgeModel variant="cable_stayed" position={[0, 0, 46]} spanLength={48} deckHeight={2.6} />

      {/* Instanced roadside vegetation */}
      <instancedMesh ref={treeTrunkRef} args={[undefined, undefined, treeCount]} castShadow>
        <cylinderGeometry args={[0.16, 0.24, 1.8, 7]} />
        <meshStandardMaterial color="#4A3B31" roughness={0.92} />
      </instancedMesh>
      <instancedMesh ref={treeCanopyRef} args={[undefined, undefined, treeCount]} castShadow>
        <coneGeometry args={[1.35, 3.1, 8]} />
        <meshStandardMaterial color="#185C4E" roughness={0.86} metalness={0.02} />
      </instancedMesh>
    </group>
  );
}
