import { InfrastructureScene } from './InfrastructureScene';
import { HighwayEnvironment } from './HighwayEnvironment';
import { CameraControls, type CameraPreset } from './CameraControls';

interface LandingHeroCanvasProps {
  cameraPreset: CameraPreset;
  inspectMode: boolean;
}

export function LandingHeroCanvas({ cameraPreset, inspectMode }: LandingHeroCanvasProps) {
  return (
    <InfrastructureScene
      cameraPosition={[34, 15, 58]}
      fov={44}
      lightingMode="corridor"
      fogDensity={0.0068}
      className="w-full h-full"
    >
      <HighwayEnvironment showTraffic={true} />
      <CameraControls
        preset={cameraPreset}
        autoRotate={!inspectMode}
        autoRotateSpeed={0.28}
        minDistance={16}
        maxDistance={120}
      />
    </InfrastructureScene>
  );
}
