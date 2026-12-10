import { useEffect, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { disposeObject3D } from '../../lib/threeUtils';
import { InfrastructureScene } from './InfrastructureScene';
import { CameraControls, type CameraPreset } from './CameraControls';
import { ExpresswayModel } from './ExpresswayModel';
import { FlyoverModel } from './FlyoverModel';
import { BridgeModel } from './BridgeModel';
import { HighwayInterchange } from './HighwayInterchange';

export type InfrastructureAssetId =
  | 'four_lane_highway'
  | 'six_lane_expressway'
  | 'elevated_flyover'
  | 'cable_stayed_bridge'
  | 'concrete_bridge'
  | 'highway_interchange'
  | 'underpass'
  | 'culvert'
  | 'retaining_wall'
  | 'toll_plaza'
  | 'national_highway'
  | 'roadside_infrastructure';

export interface InfrastructureAssetMeta {
  id: InfrastructureAssetId;
  title: string;
  category: string;
  description: string;
  specs: string;
  glbUrl?: string;
}

export const INFRASTRUCTURE_MODEL_CATALOG: InfrastructureAssetMeta[] = [
  {
    id: 'four_lane_highway',
    title: 'Four-Lane National Highway',
    category: 'Corridor Pavement',
    description:
      'Four-lane divided national highway carriageway flanked by paved shoulders, raised median, and parallel service roads.',
    specs: 'Main 2 x 7.0 m + twin 7.0 m service roads · TCS-8A typology',
  },
  {
    id: 'six_lane_expressway',
    title: 'Six-Lane Expressway',
    category: 'High-Speed Corridor',
    description:
      'High-capacity access-controlled expressway cross-section featuring dual 3-lane decks, median lighting, and W-beam barriers.',
    specs: '2 x 11.25 m carriageway · Galvanised safety barriers',
  },
  {
    id: 'elevated_flyover',
    title: 'Elevated Flyover',
    category: 'Grade Separation',
    description:
      'Multi-span prestressed box-girder viaduct carried on cylindrical concrete piers with flared approach ramps.',
    specs: '6.0 m vertical clearance · Hammerhead pier caps',
  },
  {
    id: 'cable_stayed_bridge',
    title: 'Cable-Stayed Bridge',
    category: 'Major Crossing',
    description:
      'Twin reinforced-concrete pylon cable-stayed river crossing engineered for wide navigable channels.',
    specs: 'Dual A-frame pylons · Radial steel stay array',
  },
  {
    id: 'concrete_bridge',
    title: 'Concrete Bridge',
    category: 'Minor & Major Bridges',
    description:
      'Multi-pier prestressed concrete (PSC) girder bridge deck with flared pier caps and reinforced crash parapets.',
    specs: 'Modular pier bents · IRC Class A / 70R deck',
  },
  {
    id: 'highway_interchange',
    title: 'Highway Interchange',
    category: 'Junction Geometry',
    description:
      'Grade-separated trumpet interchange connecting expressway and arterial corridors with looped acceleration ramps.',
    specs: 'Swept grade ramps · Overhead gantry signage',
  },
  {
    id: 'underpass',
    title: 'Underpass (VUP / PUP)',
    category: 'Cross-Access',
    description:
      'Reinforced concrete box tunnel beneath mainline highway embankment preserving local cross-connectivity.',
    specs: 'Minimum 5.5 m VUP headroom · Flared wing walls',
  },
  {
    id: 'culvert',
    title: 'Culvert (RCC Box & Slab)',
    category: 'Drainage Structure',
    description:
      'Transverse twin-barrel reinforced concrete box culvert carrying natural stream discharge beneath highway fill.',
    specs: 'Dual-barrel RCC · Apron & headwalls',
  },
  {
    id: 'retaining_wall',
    title: 'Retaining Wall (RE Panel)',
    category: 'Earthwork & Approaches',
    description:
      'Precast Reinforced Earth (RE) modular panel facing anchored into compacted backfill along flyover approaches.',
    specs: 'Coping beam · Stepped concrete levelling pad',
  },
  {
    id: 'toll_plaza',
    title: 'Toll Plaza',
    category: 'Highway Operations',
    description:
      'Multi-bay electronic toll plaza with structural steel canopy spanning staggered FASTag lanes and island booths.',
    specs: 'Steel truss canopy · Safety bollard islands',
  },
  {
    id: 'national_highway',
    title: 'National Highway (Standard 4-Lane Divided)',
    category: 'Rural Stretch',
    description:
      'Standard rural divided national highway alignment with kerbed central median and earthen shoulders.',
    specs: '2 x 7.0 m carriageway · 1.5 m paved shoulder',
  },
  {
    id: 'roadside_infrastructure',
    title: 'Roadside Safety & Corridor Utilities',
    category: 'Highway Furniture',
    description:
      'Integrated corridor furniture including dual-arm LED luminaires, overhead gantry signage, and W-beam guardrails.',
    specs: 'Galvanised W-beam · Cantilever sign portal',
  },
];

function GltfAssetModel({ url, wireframe }: { url: string; wireframe: boolean }) {
  const [sceneObj, setSceneObj] = useState<THREE.Object3D | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    let loadedRoot: THREE.Object3D | null = null;
    const dracoLoader = new DRACOLoader();
    dracoLoader.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.6/');

    const loader = new GLTFLoader();
    loader.setDRACOLoader(dracoLoader);
    loader.setMeshoptDecoder(MeshoptDecoder);

    loader.load(
      url,
      (gltf) => {
        if (!active) {
          disposeObject3D(gltf.scene);
          return;
        }
        loadedRoot = gltf.scene;
        gltf.scene.traverse((child) => {
          const m = child as THREE.Mesh;
          if (m.isMesh) {
            m.castShadow = true;
            m.receiveShadow = true;
            if (m.material) {
              const mat = m.material as THREE.MeshStandardMaterial;
              mat.wireframe = wireframe;
            }
          }
        });
        setSceneObj(gltf.scene);
      },
      undefined,
      () => {
        if (active) setFailed(true);
      }
    );
    return () => {
      active = false;
      dracoLoader.dispose();
      disposeObject3D(loadedRoot);
    };
  }, [url, wireframe]);

  if (failed || !sceneObj) return null;
  return <primitive object={sceneObj} />;
}

function UnderpassModel({ wireframe }: { wireframe: boolean }) {
  return (
    <group>
      <mesh position={[0, 2.2, 0]} receiveShadow castShadow>
        <boxGeometry args={[28, 4.4, 18]} />
        <meshStandardMaterial color="#273240" roughness={0.88} wireframe={wireframe} />
      </mesh>
      <mesh position={[0, 4.46, 0]} receiveShadow>
        <boxGeometry args={[28, 0.14, 14]} />
        <meshStandardMaterial color="#1A222D" roughness={0.78} wireframe={wireframe} />
      </mesh>
      <mesh position={[0, 1.9, 0]} castShadow>
        <boxGeometry args={[8.4, 3.8, 19.2]} />
        <meshStandardMaterial color="#8A99AA" roughness={0.74} wireframe={wireframe} />
      </mesh>
      <mesh position={[0, 1.55, 0]}>
        <boxGeometry args={[6.6, 2.8, 19.6]} />
        <meshStandardMaterial color="#09111A" roughness={0.95} />
      </mesh>
      <mesh position={[0, 0.08, 0]} receiveShadow>
        <boxGeometry args={[6.8, 0.14, 32]} />
        <meshStandardMaterial color="#1E2733" roughness={0.8} wireframe={wireframe} />
      </mesh>
      {[-4.8, 4.8].map((x) => (
        <mesh key={x} position={[x, 1.4, 10.8]} rotation={[0, x > 0 ? 0.3 : -0.3, 0]}>
          <boxGeometry args={[0.5, 2.8, 4.4]} />
          <meshStandardMaterial color="#94A3B8" roughness={0.75} wireframe={wireframe} />
        </mesh>
      ))}
    </group>
  );
}

function CulvertModel({ wireframe }: { wireframe: boolean }) {
  return (
    <group>
      <mesh position={[0, 1.1, 0]} receiveShadow>
        <boxGeometry args={[26, 2.2, 16]} />
        <meshStandardMaterial color="#2C3847" roughness={0.9} wireframe={wireframe} />
      </mesh>
      {[-2.2, 2.2].map((x) => (
        <group key={x} position={[x, 0.8, 0]}>
          <mesh castShadow>
            <boxGeometry args={[3.8, 1.8, 17.2]} />
            <meshStandardMaterial color="#8E9DAD" roughness={0.72} wireframe={wireframe} />
          </mesh>
          <mesh>
            <boxGeometry args={[3.0, 1.25, 17.5]} />
            <meshStandardMaterial color="#0A2033" roughness={0.6} />
          </mesh>
        </group>
      ))}
      <mesh position={[0, 0.08, 0]} receiveShadow>
        <boxGeometry args={[12, 0.16, 26]} />
        <meshStandardMaterial color="#0C3554" roughness={0.2} metalness={0.4} />
      </mesh>
    </group>
  );
}

function RetainingWallModel({ wireframe }: { wireframe: boolean }) {
  return (
    <group>
      <mesh position={[0, 0.18, 0]} receiveShadow>
        <boxGeometry args={[18, 0.36, 6]} />
        <meshStandardMaterial color="#475569" roughness={0.9} wireframe={wireframe} />
      </mesh>
      <mesh position={[0, 2.2, -1.8]} receiveShadow>
        <boxGeometry args={[17.2, 4.0, 4.4]} />
        <meshStandardMaterial color="#374151" roughness={0.92} wireframe={wireframe} />
      </mesh>
      {Array.from({ length: 8 }, (_, i) => -7 + i * 2).map((px) => (
        <mesh key={px} position={[px, 2.25, 0.65]} castShadow>
          <boxGeometry args={[1.9, 4.1, 0.36]} />
          <meshStandardMaterial color="#94A3B8" roughness={0.68} wireframe={wireframe} />
        </mesh>
      ))}
      <mesh position={[0, 4.55, 0.6]} castShadow>
        <boxGeometry args={[17.8, 0.55, 0.62]} />
        <meshStandardMaterial color="#CBD5E1" roughness={0.6} wireframe={wireframe} />
      </mesh>
    </group>
  );
}

function TollPlazaModel({ wireframe }: { wireframe: boolean }) {
  return (
    <group>
      <mesh position={[0, 0.12, 0]} receiveShadow>
        <boxGeometry args={[28, 0.24, 34]} />
        <meshStandardMaterial color="#1E2733" roughness={0.82} wireframe={wireframe} />
      </mesh>
      {[-9, -4.5, 0, 4.5, 9].map((x) => (
        <group key={x} position={[x, 0.24, 0]}>
          <mesh position={[0, 0.22, 0]} castShadow>
            <boxGeometry args={[1.4, 0.44, 14]} />
            <meshStandardMaterial color="#F59E0B" roughness={0.5} wireframe={wireframe} />
          </mesh>
          <mesh position={[0, 1.35, 0]} castShadow>
            <boxGeometry args={[1.25, 1.9, 2.8]} />
            <meshStandardMaterial color="#E2E8F0" roughness={0.35} metalness={0.3} wireframe={wireframe} />
          </mesh>
          <mesh position={[0, 3.3, 0]}>
            <cylinderGeometry args={[0.22, 0.25, 5.2, 8]} />
            <meshStandardMaterial color="#64748B" metalness={0.75} roughness={0.3} />
          </mesh>
        </group>
      ))}
      <mesh position={[0, 6.1, 0]} castShadow>
        <boxGeometry args={[24, 0.72, 11]} />
        <meshStandardMaterial color="#0F2942" metalness={0.65} roughness={0.28} wireframe={wireframe} />
      </mesh>
      <mesh position={[0, 5.7, 5.52]}>
        <boxGeometry args={[23.6, 0.22, 0.14]} />
        <meshStandardMaterial color="#16C7E8" emissive="#16C7E8" emissiveIntensity={1.4} />
      </mesh>
    </group>
  );
}

function RoadsideInfrastructureModel({ wireframe }: { wireframe: boolean }) {
  return (
    <group>
      <mesh position={[0, 0.1, 0]} receiveShadow>
        <boxGeometry args={[12, 0.2, 24]} />
        <meshStandardMaterial color="#1E2733" roughness={0.84} wireframe={wireframe} />
      </mesh>
      <mesh position={[-3.2, 0.72, 0]} castShadow>
        <boxGeometry args={[0.16, 0.3, 22]} />
        <meshStandardMaterial color="#CBD5E1" metalness={0.82} roughness={0.26} wireframe={wireframe} />
      </mesh>
      {[-9, -4.5, 0, 4.5, 9].map((z) => (
        <mesh key={z} position={[-3.32, 0.48, z]}>
          <boxGeometry args={[0.12, 0.8, 0.12]} />
          <meshStandardMaterial color="#64748B" metalness={0.75} />
        </mesh>
      ))}
      <mesh position={[3.6, 3.2, -3]} castShadow>
        <cylinderGeometry args={[0.18, 0.22, 6.2, 10]} />
        <meshStandardMaterial color="#94A3B8" metalness={0.85} roughness={0.24} />
      </mesh>
      <mesh position={[0.4, 5.8, -3]}>
        <boxGeometry args={[6.6, 0.22, 0.22]} />
        <meshStandardMaterial color="#CBD5E1" metalness={0.8} />
      </mesh>
      <mesh position={[-0.2, 5.7, -2.85]}>
        <boxGeometry args={[5.2, 1.4, 0.12]} />
        <meshStandardMaterial color="#065F46" roughness={0.45} />
      </mesh>
      <mesh position={[3.8, 4.2, 5]}>
        <cylinderGeometry args={[0.1, 0.15, 8.2, 10]} />
        <meshStandardMaterial color="#94A3B8" metalness={0.82} />
      </mesh>
      <mesh position={[2.4, 8.1, 5]}>
        <boxGeometry args={[2.8, 0.14, 0.35]} />
        <meshStandardMaterial color="#FFF3D1" emissive="#FBBF24" emissiveIntensity={1.5} />
      </mesh>
    </group>
  );
}

export function ProceduralAssetSwitch({
  assetId,
  wireframe,
}: {
  assetId: InfrastructureAssetId;
  wireframe: boolean;
}) {
  switch (assetId) {
    case 'national_highway':
      return (
        <ExpresswayModel
          length={42}
          lanesPerDirection={2}
          showTraffic={false}
          wireframe={wireframe}
        />
      );
    case 'six_lane_expressway':
      return (
        <ExpresswayModel
          length={46}
          lanesPerDirection={3}
          showTraffic={true}
          wireframe={wireframe}
        />
      );
    case 'four_lane_highway':
      return (
        <group>
          <ExpresswayModel length={42} lanesPerDirection={2} showTraffic={false} wireframe={wireframe} />
          {[-11.5, 11.5].map((x) => (
            <mesh key={x} position={[x, 0.24, 0]} receiveShadow>
              <boxGeometry args={[4.4, 0.12, 42]} />
              <meshStandardMaterial color="#273240" roughness={0.8} wireframe={wireframe} />
            </mesh>
          ))}
        </group>
      );
    case 'elevated_flyover':
      return <FlyoverModel rotationY={0} spanLength={38} deckHeight={5.4} wireframe={wireframe} />;
    case 'cable_stayed_bridge':
      return <BridgeModel variant="cable_stayed" spanLength={44} deckHeight={3.4} wireframe={wireframe} />;
    case 'concrete_bridge':
      return <BridgeModel variant="concrete" spanLength={40} deckHeight={3.2} wireframe={wireframe} />;
    case 'highway_interchange':
      return <HighwayInterchange scale={0.75} wireframe={wireframe} />;
    case 'underpass':
      return <UnderpassModel wireframe={wireframe} />;
    case 'culvert':
      return <CulvertModel wireframe={wireframe} />;
    case 'retaining_wall':
      return <RetainingWallModel wireframe={wireframe} />;
    case 'toll_plaza':
      return <TollPlazaModel wireframe={wireframe} />;
    case 'roadside_infrastructure':
      return <RoadsideInfrastructureModel wireframe={wireframe} />;
  }
}

interface ModelViewerProps {
  asset: InfrastructureAssetMeta;
  wireframe?: boolean;
  autoRotate?: boolean;
  cameraPreset?: CameraPreset | null;
  compactFallback?: boolean;
}

export function ModelViewer({
  asset,
  wireframe = false,
  autoRotate = true,
  cameraPreset = null,
  compactFallback = false,
}: ModelViewerProps) {
  return (
    <InfrastructureScene
      cameraPosition={cameraPreset?.position || [24, 14, 28]}
      lightingMode="studio"
      fogDensity={0.0055}
      compactFallback={compactFallback}
      fallbackTitle={`3D Preview unavailable for ${asset.title}`}
    >
      <mesh position={[0, -0.02, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[110, 110]} />
        <meshStandardMaterial color="#081424" roughness={0.92} metalness={0.08} />
      </mesh>
      <gridHelper args={[90, 30, '#16C7E8', '#152B45']} position={[0, 0.01, 0]} />

      {asset.glbUrl && <GltfAssetModel url={asset.glbUrl} wireframe={wireframe} />}
      <ProceduralAssetSwitch assetId={asset.id} wireframe={wireframe} />

      <CameraControls
        preset={cameraPreset}
        autoRotate={autoRotate}
        autoRotateSpeed={0.65}
        minDistance={10}
        maxDistance={65}
      />
    </InfrastructureScene>
  );
}
