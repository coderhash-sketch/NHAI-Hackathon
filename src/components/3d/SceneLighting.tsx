import { useEffect } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

export type LightingPreset = 'morning' | 'daylight' | 'golden_hour' | 'night';

export interface LightingPresetConfig {
  id: LightingPreset;
  label: string;
  skyHex: string;
  fogHex: string;
  fogDensity: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  sunColor: string;
  sunIntensity: number;
  sunPosition: [number, number, number];
  fillColor: string;
  fillIntensity: number;
  fillPosition: [number, number, number];
  isNight: boolean;
  isTwilight: boolean;
  exposure: number;
}

export const LIGHTING_PRESET_CONFIGS: Record<LightingPreset, LightingPresetConfig> = {
  morning: {
    id: 'morning',
    label: 'Morning',
    skyHex: '#6F98C4',
    fogHex: '#93B6D8',
    fogDensity: 0.0044,
    hemiSky: '#C7E2FA',
    hemiGround: '#24382C',
    hemiIntensity: 1.05,
    sunColor: '#FFE5BD',
    sunIntensity: 2.15,
    sunPosition: [68, 30, 44],
    fillColor: '#7CC4F8',
    fillIntensity: 0.55,
    fillPosition: [-46, 20, -35],
    isNight: false,
    isTwilight: false,
    exposure: 1.02,
  },
  daylight: {
    id: 'daylight',
    label: 'Daylight',
    skyHex: '#5994D1',
    fogHex: '#84B4E4',
    fogDensity: 0.0026,
    hemiSky: '#D6EBFF',
    hemiGround: '#293D31',
    hemiIntensity: 1.18,
    sunColor: '#FFF8EB',
    sunIntensity: 2.55,
    sunPosition: [44, 74, 34],
    fillColor: '#93C5FD',
    fillIntensity: 0.58,
    fillPosition: [-44, 24, -42],
    isNight: false,
    isTwilight: false,
    exposure: 1.0,
  },
  golden_hour: {
    id: 'golden_hour',
    label: 'Golden Hour',
    skyHex: '#7A4741',
    fogHex: '#9E5F47',
    fogDensity: 0.0042,
    hemiSky: '#FDBA74',
    hemiGround: '#1B2432',
    hemiIntensity: 0.94,
    sunColor: '#FFAB5E',
    sunIntensity: 2.45,
    sunPosition: [-76, 17, 48],
    fillColor: '#60A5FA',
    fillIntensity: 0.62,
    fillPosition: [52, 24, -46],
    isNight: false,
    isTwilight: true,
    exposure: 1.05,
  },
  night: {
    id: 'night',
    label: 'Night',
    skyHex: '#07111F',
    fogHex: '#081527',
    fogDensity: 0.0052,
    hemiSky: '#3B5C85',
    hemiGround: '#0A1320',
    hemiIntensity: 0.78,
    sunColor: '#9CC8FF',
    sunIntensity: 1.15,
    sunPosition: [42, 54, -32],
    fillColor: '#38BDF8',
    fillIntensity: 0.65,
    fillPosition: [-44, 22, 42],
    isNight: true,
    isTwilight: true,
    exposure: 1.12,
  },
};

interface SceneLightingProps {
  mode?: 'corridor' | 'studio';
  lightingPreset?: LightingPreset;
  fogDensity?: number;
  backgroundHex?: string;
}

export function SceneLighting({
  mode = 'corridor',
  lightingPreset,
  fogDensity = 0.0085,
  backgroundHex = '#07111F',
}: SceneLightingProps) {
  const { gl, scene } = useThree();
  const cfg = lightingPreset ? LIGHTING_PRESET_CONFIGS[lightingPreset] : null;
  const resolvedBg = cfg ? cfg.skyHex : backgroundHex;
  const resolvedFogHex = cfg ? cfg.fogHex : backgroundHex;
  const resolvedFogDensity = cfg ? cfg.fogDensity : fogDensity;

  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    scene.background = new THREE.Color(resolvedBg);
    scene.fog = new THREE.FogExp2(resolvedFogHex, resolvedFogDensity);
    if (cfg) {
      gl.toneMappingExposure = cfg.exposure;
    }

    return () => {
      scene.environment = null;
      envTarget.dispose();
      roomEnv.dispose();
      pmrem.dispose();
    };
  }, [gl, scene, resolvedBg, resolvedFogHex, resolvedFogDensity, cfg]);

  const shadowExtent = mode === 'studio' ? 24 : 84;
  const hemiArgs: [string, string, number] = cfg
    ? [cfg.hemiSky, cfg.hemiGround, cfg.hemiIntensity]
    : ['#94C5F8', '#0D1E2E', 0.85];
  const sunColor = cfg ? cfg.sunColor : '#FFE9CC';
  const sunIntensity = cfg ? cfg.sunIntensity : 2.1;
  const sunPosition: [number, number, number] = cfg
    ? cfg.sunPosition
    : mode === 'studio'
      ? [18, 26, 18]
      : [45, 58, 32];
  const fillColor = cfg ? cfg.fillColor : '#38BDF8';
  const fillIntensity = cfg ? cfg.fillIntensity : 0.65;
  const fillPosition: [number, number, number] = cfg
    ? cfg.fillPosition
    : mode === 'studio'
      ? [-18, 12, -16]
      : [-42, 22, -45];

  return (
    <>
      <hemisphereLight args={hemiArgs} position={[0, 75, 0]} />
      <directionalLight
        color={sunColor}
        intensity={sunIntensity}
        position={sunPosition}
        castShadow
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
        shadow-bias={-0.0004}
        shadow-normalBias={0.02}
        shadow-camera-near={1}
        shadow-camera-far={220}
        shadow-camera-left={-shadowExtent}
        shadow-camera-right={shadowExtent}
        shadow-camera-top={shadowExtent}
        shadow-camera-bottom={-shadowExtent}
      />
      <directionalLight color={fillColor} intensity={fillIntensity} position={fillPosition} />
    </>
  );
}
