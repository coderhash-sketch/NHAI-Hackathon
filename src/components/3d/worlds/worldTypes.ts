import type { CameraPreset } from '../CameraControls';
import type { LightingPreset } from '../SceneLighting';

export type InfrastructureWorldId =
  | 'forest_expressway'
  | 'metro_flyover'
  | 'coastal_bridge'
  | 'mountain_highway'
  | 'grand_interchange'
  | 'premium_convoy';

export interface WorldViewPresets {
  overview: CameraPreset;
  top: CameraPreset;
  ground: CameraPreset;
  aerial: CameraPreset;
}

export interface InfrastructureWorldMeta {
  id: InfrastructureWorldId;
  index: string;
  title: string;
  category: string;
  subtitle: string;
  description: string;
  landmarksNote: string;
  specs: string;
  imageSrc: string;
  defaultLighting: LightingPreset;
  views: WorldViewPresets;
  disclaimer?: string;
}

export const INFRASTRUCTURE_WORLDS: InfrastructureWorldMeta[] = [
  {
    id: 'forest_expressway',
    index: '01',
    title: 'Forest Expressway',
    category: 'Greenfield Corridor',
    subtitle: 'Divided 6-Lane Highway Through Rolling Forest Hills',
    description:
      'High-speed divided expressway winding across rolling forested valleys with concrete median barriers, bridge spans, dual-arm LED luminaires, and dense instanced timber stands.',
    landmarksNote: 'Illustrative environment: valley river bridge deck & timber hills.',
    specs: '6-lane divided · 120 km/h alignment · Dual carriageway',
    imageSrc: '/src/assets/images/world_forest_expressway_1796923272594.jpg',
    defaultLighting: 'morning',
    views: {
      overview: { position: [54, 26, 64], target: [0, 2, 0] },
      top: { position: [0, 128, 8], target: [0, 0, 0] },
      ground: { position: [14, 3.6, 54], target: [0, 2.2, 6] },
      aerial: { position: [-68, 48, -68], target: [0, 2, 0] },
    },
  },
  {
    id: 'metro_flyover',
    index: '02',
    title: 'Metropolitan Flyover Network',
    category: 'Urban Grade Separation',
    subtitle: 'Multi-Level Viaducts, Ramps & Illuminated City Skyline',
    description:
      'Stacked urban expressway flyovers with intersecting elevated viaduct decks, curved slip ramps, gantry signage, signalized ground crossroads, and glowing high-rise skyline.',
    landmarksNote: 'Illustrative urban corridor: twin viaduct tiers & city towers.',
    specs: 'Multi-tier viaduct · Urban signalized grid · Night window array',
    imageSrc: '/src/assets/images/world_metro_flyover_1796923273448.jpg',
    defaultLighting: 'night',
    views: {
      overview: { position: [62, 34, 68], target: [0, 6, 0] },
      top: { position: [0, 134, 6], target: [0, 4, 0] },
      ground: { position: [22, 4.4, 52], target: [0, 6.5, 0] },
      aerial: { position: [-72, 56, 72], target: [0, 6, 0] },
    },
  },
  {
    id: 'coastal_bridge',
    index: '03',
    title: 'Coastal Bridge Network',
    category: 'Marine Cable-Stayed Span',
    subtitle: 'Cable-Stayed Pylons & Elevated Ocean Viaduct',
    description:
      'Twin A-frame cable-stayed coastal bridge with radial tension stays spanning deep shimmering bay waters, flanked by rocky headlands, coastal palms, and elevated approach piers.',
    landmarksNote: 'Illustrative marine crossing: twin A-frame pylons & shoreline promontory.',
    specs: 'Twin concrete pylons · Tensioned stay array · Marine pier caissons',
    imageSrc: '/src/assets/images/world_coastal_bridge_1796923273212.jpg',
    defaultLighting: 'golden_hour',
    views: {
      overview: { position: [64, 28, 56], target: [0, 7, 0] },
      top: { position: [0, 132, 6], target: [0, 5, 0] },
      ground: { position: [10, 8.2, 62], target: [0, 8, -4] },
      aerial: { position: [-74, 46, -54], target: [0, 6, 0] },
    },
  },
  {
    id: 'mountain_highway',
    index: '04',
    title: 'Mountain Highway',
    category: 'High-Altitude Terrain',
    subtitle: 'Winding Viaducts, Twin-Bore Tunnels & Retaining Walls',
    description:
      'High-altitude expressway hugging steep rocky mountain ridges with elevated box-girder viaducts, illuminated twin-bore tunnel portals, retaining walls, and misty valleys.',
    landmarksNote: 'Illustrative landmark: distant hillside temple silhouette above valley.',
    specs: 'Twin-bore portals · 22 m viaduct piers · Retaining walls & guardrails',
    imageSrc: '/src/assets/images/world_mountain_highway_1796923272542.jpg',
    defaultLighting: 'daylight',
    views: {
      overview: { position: [68, 36, 66], target: [0, 7, 0] },
      top: { position: [0, 142, 8], target: [0, 6, 0] },
      ground: { position: [14, 9.5, 58], target: [0, 7, 0] },
      aerial: { position: [-76, 58, -62], target: [0, 6, 0] },
    },
  },
  {
    id: 'grand_interchange',
    index: '05',
    title: 'Grand Highway Interchange',
    category: 'Multi-Level Junction',
    subtitle: 'Cloverleaf & Trumpet Loops With Central Roundabout',
    description:
      'Full grade-separated trumpet and cloverleaf interchange network featuring multi-tier sweeping ramps, central landscaped green islands, concrete columns, and overhead sign gantries.',
    landmarksNote: 'Illustrative junction geometry: 4-quadrant swept loops & central roundabout.',
    specs: '3-tier grade separation · Swept loop ramps · Multi-route traffic',
    imageSrc: '/src/assets/images/world_grand_interchange_1796923275039.jpg',
    defaultLighting: 'daylight',
    views: {
      overview: { position: [68, 42, 68], target: [0, 4, 0] },
      top: { position: [0, 145, 6], target: [0, 3, 0] },
      ground: { position: [18, 5.2, 60], target: [0, 4.5, 0] },
      aerial: { position: [-78, 62, 64], target: [0, 4, 0] },
    },
  },
  {
    id: 'premium_convoy',
    index: '06',
    title: 'Premium Expressway & VIP Convoy',
    category: 'Flagship Mobility Showcase',
    subtitle: 'Illuminated 6-Lane Expressway With Fictional Escort Convoy',
    description:
      'Polished flagship six-lane expressway featuring landscaped palm median, warm LED streetlighting, distant modern skyline, and a coordinated fictional VIP escort formation alongside regular traffic.',
    landmarksNote: 'Illustrative civic corridor: gateway arch & distant skyline silhouette.',
    specs: '6-lane high-spec asphalt · Coordinated convoy · Fictional demonstration',
    imageSrc: '/src/assets/images/world_premium_convoy_1796923274278.jpg',
    defaultLighting: 'golden_hour',
    views: {
      overview: { position: [44, 18, 58], target: [0, 2, -6] },
      top: { position: [0, 126, 6], target: [0, 0, 0] },
      ground: { position: [11, 3.2, 48], target: [0, 1.8, -10] },
      aerial: { position: [-62, 42, -56], target: [0, 2, 0] },
    },
    disclaimer:
      'Fictional 3D convoy demonstration using unbranded geometric vehicles — not live telemetry or an official government motorcade.',
  },
];

export function getWorldMeta(id: InfrastructureWorldId): InfrastructureWorldMeta {
  return INFRASTRUCTURE_WORLDS.find((w) => w.id === id) || INFRASTRUCTURE_WORLDS[0];
}
