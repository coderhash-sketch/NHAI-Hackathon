import { useEffect, useRef, type ComponentRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { detectSoftwareWebGL } from '../../lib/threeUtils';

export interface CameraPreset {
  position: [number, number, number];
  target: [number, number, number];
  seq?: number;
}

export interface ZoomCommand {
  delta: number; // negative zooms in, positive zooms out
  seq: number;
}

interface CameraControlsProps {
  preset?: CameraPreset | null;
  zoomCommand?: ZoomCommand | null;
  interactionMode?: 'rotate' | 'pan';
  autoRotate?: boolean;
  autoRotateSpeed?: number;
  minDistance?: number;
  maxDistance?: number;
  maxPolarAngle?: number;
  enablePan?: boolean;
  enableZoom?: boolean;
}

const _targetVec = new THREE.Vector3();
const _posVec = new THREE.Vector3();
const _offsetVec = new THREE.Vector3();

export function CameraControls({
  preset,
  zoomCommand = null,
  interactionMode = 'rotate',
  autoRotate = false,
  autoRotateSpeed = 0.45,
  minDistance = 8,
  maxDistance = 190,
  maxPolarAngle = Math.PI / 2.06,
  enablePan = true,
  enableZoom = true,
}: CameraControlsProps) {
  const controlsRef = useRef<ComponentRef<typeof OrbitControls> | null>(null);
  const transitionActive = useRef(false);
  const zoomTargetDistance = useRef<number | null>(null);
  const lastZoomSeq = useRef<number>(-1);
  const { camera } = useThree();
  const isSoftware = detectSoftwareWebGL();

  useEffect(() => {
    if (preset) {
      transitionActive.current = true;
      zoomTargetDistance.current = null;
    }
  }, [preset, preset?.seq]);

  useEffect(() => {
    if (!zoomCommand || zoomCommand.seq === lastZoomSeq.current) return;
    lastZoomSeq.current = zoomCommand.seq;
    const ctrl = controlsRef.current;
    if (!ctrl) return;
    transitionActive.current = false;
    const currentDist = camera.position.distanceTo(ctrl.target);
    const factor = zoomCommand.delta < 0 ? 0.78 : 1.28;
    zoomTargetDistance.current = THREE.MathUtils.clamp(
      currentDist * factor,
      minDistance,
      maxDistance
    );
  }, [zoomCommand, camera, minDistance, maxDistance]);

  useFrame((_, delta) => {
    const ctrl = controlsRef.current;
    if (!ctrl) return;

    const dt = Math.min(delta, 0.1);

    if (zoomTargetDistance.current !== null) {
      _offsetVec.copy(camera.position).sub(ctrl.target);
      const currentDist = Math.max(0.01, _offsetVec.length());
      const nextDist = THREE.MathUtils.damp(
        currentDist,
        zoomTargetDistance.current,
        6.5,
        dt
      );
      _offsetVec.normalize().multiplyScalar(nextDist);
      camera.position.copy(ctrl.target).add(_offsetVec);
      ctrl.update();
      if (Math.abs(nextDist - zoomTargetDistance.current) < 0.08) {
        zoomTargetDistance.current = null;
      }
      return;
    }

    if (!preset || !transitionActive.current) return;

    _posVec.set(preset.position[0], preset.position[1], preset.position[2]);
    _targetVec.set(preset.target[0], preset.target[1], preset.target[2]);

    camera.position.x = THREE.MathUtils.damp(camera.position.x, _posVec.x, 4.4, dt);
    camera.position.y = THREE.MathUtils.damp(camera.position.y, _posVec.y, 4.4, dt);
    camera.position.z = THREE.MathUtils.damp(camera.position.z, _posVec.z, 4.4, dt);

    ctrl.target.x = THREE.MathUtils.damp(ctrl.target.x, _targetVec.x, 4.4, dt);
    ctrl.target.y = THREE.MathUtils.damp(ctrl.target.y, _targetVec.y, 4.4, dt);
    ctrl.target.z = THREE.MathUtils.damp(ctrl.target.z, _targetVec.z, 4.4, dt);
    ctrl.update();

    if (
      camera.position.distanceTo(_posVec) < 0.08 &&
      ctrl.target.distanceTo(_targetVec) < 0.08
    ) {
      transitionActive.current = false;
    }
  });

  const mouseButtons =
    interactionMode === 'pan'
      ? {
          LEFT: THREE.MOUSE.PAN,
          MIDDLE: THREE.MOUSE.DOLLY,
          RIGHT: THREE.MOUSE.ROTATE,
        }
      : {
          LEFT: THREE.MOUSE.ROTATE,
          MIDDLE: THREE.MOUSE.DOLLY,
          RIGHT: THREE.MOUSE.PAN,
        };

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enableDamping={!isSoftware}
      dampingFactor={0.065}
      autoRotate={autoRotate && !isSoftware}
      autoRotateSpeed={autoRotateSpeed}
      minDistance={minDistance}
      maxDistance={maxDistance}
      minAzimuthAngle={-Infinity}
      maxAzimuthAngle={Infinity}
      minPolarAngle={0.06}
      maxPolarAngle={maxPolarAngle}
      enableRotate={true}
      enablePan={enablePan}
      enableZoom={enableZoom}
      mouseButtons={mouseButtons}
      onStart={() => {
        transitionActive.current = false;
        zoomTargetDistance.current = null;
      }}
    />
  );
}
