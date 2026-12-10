import { useEffect, useState, type ReactNode } from 'react';
import { Canvas } from '@react-three/fiber';
import * as THREE from 'three';
import { detectSoftwareWebGL } from '../../lib/threeUtils';
import { CORRIDOR_POSTER_SRC } from '../../lib/mediaManifest';
import { CanvasErrorBoundary } from './LoadingFallback';
import { SceneLighting, type LightingPreset } from './SceneLighting';

interface InfrastructureSceneProps {
  children: ReactNode;
  cameraPosition?: [number, number, number];
  fov?: number;
  lightingMode?: 'corridor' | 'studio';
  lightingPreset?: LightingPreset;
  fogDensity?: number;
  backgroundHex?: string;
  className?: string;
  fallbackTitle?: string;
  compactFallback?: boolean;
  allowLowPowerToggle?: boolean;
}

export function InfrastructureScene({
  children,
  cameraPosition = [28, 16, 46],
  fov = 45,
  lightingMode = 'corridor',
  lightingPreset,
  fogDensity = 0.0075,
  backgroundHex = '#07111F',
  className = 'w-full h-full',
  fallbackTitle,
  compactFallback = false,
  allowLowPowerToggle = true,
}: InfrastructureSceneProps) {
  const isSoftware = detectSoftwareWebGL();
  const [contextLost, setContextLost] = useState(false);
  const [isNarrowDevice, setIsNarrowDevice] = useState(false);
  const [force2DFallback, setForce2DFallback] = useState(false);
  const [hasWebGL, setHasWebGL] = useState(true);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(max-width: 767px)');
    const update = () => setIsNarrowDevice(mq.matches);
    update();
    mq.addEventListener?.('change', update);
    try {
      const probe = document.createElement('canvas');
      const gl = probe.getContext('webgl2') || probe.getContext('webgl');
      if (!gl) {
        setHasWebGL(false);
      } else {
        gl.getExtension('WEBGL_lose_context')?.loseContext();
      }
    } catch {
      setHasWebGL(false);
    }
    return () => {
      mq.removeEventListener?.('change', update);
      document.body.style.cursor = 'default';
    };
  }, []);

  if (!hasWebGL || contextLost || force2DFallback) {
    return (
      <div
        className={`relative overflow-hidden bg-[#07111F] border border-[#20334A] rounded-md flex flex-col items-center justify-center p-6 ${className}`}
      >
        <img
          src={CORRIDOR_POSTER_SRC}
          alt="National highway corridor fallback graphic"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-25 pointer-events-none"
        />
        <div className="relative z-10 max-w-md text-center bg-[#101F32]/95 border border-[#20334A] rounded-md p-5 space-y-2">
          <div className="text-xs font-semibold text-[#EAF2F8]">
            {contextLost
              ? 'WebGL Context Interrupted — 2D Safe Mode'
              : !hasWebGL
                ? fallbackTitle || 'WebGL Unavailable — 2D Corridor Fallback Active'
                : 'Low-Power 2D Corridor Mode Active'}
          </div>
          <p className="text-[11px] text-[#91A4B7]">
            All chainage markers, findings inspection, and DPR evidence viewers continue operating without WebGL acceleration.
          </p>
          {hasWebGL && force2DFallback && (
            <button
              type="button"
              onClick={() => setForce2DFallback(false)}
              className="mt-2 px-3 py-1.5 bg-[#16C7E8] text-[#07111F] text-[11px] font-semibold rounded hover:bg-[#38D4F0]"
            >
              Resume Interactive 3D Viewport
            </button>
          )}
        </div>
      </div>
    );
  }

  const adaptiveDpr: number | [number, number] = isSoftware
    ? 1
    : isNarrowDevice
      ? [1, 1.35]
      : [1, 2];

  return (
    <CanvasErrorBoundary fallbackTitle={fallbackTitle} compact={compactFallback}>
      <div className={`relative ${className}`}>
        <Canvas
          dpr={adaptiveDpr}
          shadows={!isSoftware && !isNarrowDevice}
          camera={{ position: cameraPosition, fov, near: 0.4, far: 520 }}
          gl={{
            antialias: !isSoftware && !isNarrowDevice,
            powerPreference: isNarrowDevice ? 'low-power' : 'high-performance',
            toneMapping: THREE.ACESFilmicToneMapping,
            toneMappingExposure: 1.08,
            outputColorSpace: THREE.SRGBColorSpace,
          }}
          onCreated={({ gl }) => {
            const canvas = gl.domElement;
            canvas.addEventListener('webglcontextlost', (e) => {
              e.preventDefault();
              setContextLost(true);
            });
            canvas.addEventListener('webglcontextrestored', () => {
              setContextLost(false);
            });
          }}
        >
          <SceneLighting
            mode={lightingMode}
            lightingPreset={lightingPreset}
            fogDensity={fogDensity}
            backgroundHex={backgroundHex}
          />
          {children}
        </Canvas>

        {allowLowPowerToggle && (
          <button
            type="button"
            onClick={() => setForce2DFallback(true)}
            title="Switch to 2D low-power fallback for mobile or low-GPU laptops"
            className="absolute top-3 right-3 z-20 px-2.5 py-1 bg-[#0B1525]/90 border border-[#20334A] text-[10px] font-mono text-[#91A4B7] hover:text-[#16C7E8] hover:border-[#16C7E8] rounded whitespace-nowrap"
          >
            2D Safe Mode
          </button>
        )}
      </div>
    </CanvasErrorBoundary>
  );
}
