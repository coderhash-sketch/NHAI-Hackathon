export interface InfrastructureMediaAsset {
  id: string;
  title: string;
  category:
    | 'Expressway'
    | 'Flyover & Interchange'
    | 'Bridge Structure'
    | 'Mountain Tunnel'
    | 'Toll Infrastructure'
    | 'Field Engineering';
  src: string | null;
  alt: string;
  aspectRatio: '16:9' | '4:3';
  sourceLabel: string;
  licenseLabel: string;
  description: string;
}

export const INFRASTRUCTURE_MEDIA_MANIFEST: InfrastructureMediaAsset[] = [
  {
    id: 'media-forest-expressway',
    title: 'Forest Corridor Six-Lane Expressway',
    category: 'Expressway',
    src: '/src/assets/images/world_forest_expressway_1796923272594.jpg',
    alt: 'Six-lane divided national expressway passing through dense emerald forest hills at sunrise',
    aspectRatio: '16:9',
    sourceLabel: 'MargDrishti Local Infrastructure Showcase',
    licenseLabel: 'Generated Demonstration Media (Non-Official)',
    description: 'Divided six-lane highway alignment through forested hill terrain with valley bridges, W-beam barriers, and LED lighting.',
  },
  {
    id: 'media-metro-flyover',
    title: 'Metropolitan Multi-Tier Flyover Network',
    category: 'Flyover & Interchange',
    src: '/src/assets/images/world_metro_flyover_1796923273448.jpg',
    alt: 'Elevated multi-level urban highway flyover network and glass city skyline at blue hour',
    aspectRatio: '16:9',
    sourceLabel: 'MargDrishti Local Infrastructure Showcase',
    licenseLabel: 'Generated Demonstration Media (Non-Official)',
    description: 'Grade-separated elevated viaduct tiers and curved urban slip ramps illuminated for high-capacity metro decongestion.',
  },
  {
    id: 'media-coastal-bridge',
    title: 'Cable-Stayed Coastal Crossing Structure',
    category: 'Bridge Structure',
    src: '/src/assets/images/world_coastal_bridge_1796923273212.jpg',
    alt: 'Monumental twin-pylon cable-stayed coastal highway bridge spanning deep bay waters at sunset',
    aspectRatio: '16:9',
    sourceLabel: 'MargDrishti Local Infrastructure Showcase',
    licenseLabel: 'Generated Demonstration Media (Non-Official)',
    description: 'Long-span twin-pylon cable-stayed coastal bridge with radial steel stays and elevated approach spans.',
  },
  {
    id: 'media-mountain-highway',
    title: 'Mountain Viaducts & Twin-Bore Tunnel Portal',
    category: 'Mountain Tunnel',
    src: '/src/assets/images/world_mountain_highway_1796923272542.jpg',
    alt: 'Winding mountain highway viaduct piers and twin-bore highway tunnel portals in misty cliffs',
    aspectRatio: '16:9',
    sourceLabel: 'MargDrishti Local Infrastructure Showcase',
    licenseLabel: 'Generated Demonstration Media (Non-Official)',
    description: 'High-altitude viaduct spans, steep-rock twin-bore highway tunnels, retaining walls, and valley fog drainage structures.',
  },
  {
    id: 'media-grand-interchange',
    title: 'Multi-Level Cloverleaf & Trumpet Interchange',
    category: 'Flyover & Interchange',
    src: '/src/assets/images/world_grand_interchange_1796923275039.jpg',
    alt: 'Aerial view of a multi-level trumpet and cloverleaf highway interchange with landscaped green islands',
    aspectRatio: '16:9',
    sourceLabel: 'MargDrishti Local Infrastructure Showcase',
    licenseLabel: 'Generated Demonstration Media (Non-Official)',
    description: 'Three-tier grade-separated highway interchange integrating swept loop ramps and central landscaped median islands.',
  },
  {
    id: 'media-premium-convoy',
    title: 'Illuminated Flagship Expressway Corridor',
    category: 'Expressway',
    src: '/src/assets/images/world_premium_convoy_1796923274278.jpg',
    alt: 'Illuminated six-lane expressway at dusk with landscaped palm median and city skyline',
    aspectRatio: '16:9',
    sourceLabel: 'MargDrishti Local Infrastructure Showcase',
    licenseLabel: 'Generated Demonstration Media (Non-Official)',
    description: 'High-spec six-lane expressway cross-section featuring landscaped palm median, warm LED luminaires, and smooth pavement.',
  },
  {
    id: 'media-cable-bridge-river',
    title: 'Cable-Stayed River Valley Bridge',
    category: 'Bridge Structure',
    src: '/src/assets/images/infra_cable_bridge_1796920646791.jpg',
    alt: 'Twin-pylon cable-stayed highway bridge spanning a wide river valley under clear daylight',
    aspectRatio: '16:9',
    sourceLabel: 'MargDrishti Local Infrastructure Visual Asset',
    licenseLabel: 'Generated Demonstration Media (Non-Official)',
    description: 'Major navigable river crossing engineered with reinforced concrete A-frame pylons and balanced deck spans.',
  },
  {
    id: 'media-road-construction',
    title: 'Box Culvert & Sub-Base Pavement Execution',
    category: 'Field Engineering',
    src: '/src/assets/images/infra_road_construction_1796920647578.jpg',
    alt: 'Reinforced concrete box culvert construction alongside compacted granular sub-base pavement layers and survey pegs',
    aspectRatio: '4:3',
    sourceLabel: 'MargDrishti Local Infrastructure Visual Asset',
    licenseLabel: 'Generated Demonstration Media (Non-Official)',
    description: 'Cross-drainage box culvert reinforcement and compacted granular sub-base inspection aligned to chainage survey stakes.',
  },
  {
    id: 'media-toll-plaza',
    title: 'Electronic Toll Plaza Canopy Architecture',
    category: 'Toll Infrastructure',
    src: null,
    alt: 'Schematic architectural view of a multi-lane electronic toll plaza canopy and approach carriageway',
    aspectRatio: '16:9',
    sourceLabel: 'MargDrishti Vector Architectural Schematic',
    licenseLabel: 'Built-in Procedural SVG Illustration',
    description: 'Multi-bay electronic tolling plaza layout illustrating staggered reversible lanes, canopy clearance, and safety islands.',
  },
];

export const CORRIDOR_POSTER_SRC = '/src/assets/images/world_grand_interchange_1796923275039.jpg';
