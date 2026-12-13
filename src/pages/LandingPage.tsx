import { lazy, Suspense, useRef, useState } from 'react';
import { ArrowRight, Compass, ShieldCheck, Layers, GitCompare, UserCheck, Upload } from 'lucide-react';
import { LoadingFallback } from '../components/3d/LoadingFallback';
import type { CameraPreset } from '../components/3d/CameraControls';
import { DigitalTwinPage } from './DigitalTwinPage';
import { InfrastructureGallery } from '../components/media/InfrastructureGallery';

const LazyLandingHeroCanvas = lazy(() =>
  import('../components/3d/LandingHeroCanvas').then((m) => ({ default: m.LandingHeroCanvas }))
);

interface LandingPageProps {
  onOpenWorkspace: () => void;
  onOpenUpload?: () => void;
}

const CAPABILITY_ITEMS = [
  { label: 'DPR Assurance Engine', icon: ShieldCheck },
  { label: 'Chainage Intelligence', icon: Compass },
  { label: 'Evidence-Backed Validation', icon: GitCompare },
  { label: 'Human Review Enabled', icon: UserCheck },
];

export function LandingPage({ onOpenWorkspace, onOpenUpload }: LandingPageProps) {
  const explorerRef = useRef<HTMLDivElement | null>(null);
  const [inspectMode, setInspectMode] = useState(false);
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>({
    position: [34, 15, 58],
    target: [0, 3, -6],
  });

  function scrollToExplorer() {
    explorerRef.current?.scrollIntoView({ behavior: 'smooth' });
  }

  return (
    <div className="min-h-screen bg-[#07111F] text-[#EAF2F8]">
      {/* Top Bar Contract: Brand wordmark — clean text links — 1 primary CTA */}
      <header className="sticky top-0 z-30 bg-[#07111F]/95 border-b border-[#162C46] px-6 py-4">
        <div className="max-w-[1440px] mx-auto flex items-center justify-between gap-8">
          <span className="text-lg font-bold tracking-tight text-[#EAF2F8] whitespace-nowrap shrink-0">
            MargDrishti
          </span>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[#91A4B7]">
            <button
              type="button"
              onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
              className="hover:text-[#EAF2F8] transition-colors whitespace-nowrap shrink-0"
            >
              Corridor Twin
            </button>
            <button
              type="button"
              onClick={scrollToExplorer}
              className="hover:text-[#EAF2F8] transition-colors whitespace-nowrap shrink-0"
            >
              3D Asset Library
            </button>
            <button
              type="button"
              onClick={scrollToExplorer}
              className="hover:text-[#EAF2F8] transition-colors whitespace-nowrap shrink-0"
            >
              Field Media
            </button>
            <button
              type="button"
              onClick={onOpenWorkspace}
              className="hover:text-[#EAF2F8] transition-colors whitespace-nowrap shrink-0"
            >
              DPR Workbench
            </button>
          </nav>

          <button
            type="button"
            onClick={onOpenWorkspace}
            className="px-4 py-2 bg-[#16C7E8] text-[#07111F] text-xs font-semibold rounded hover:bg-[#38D4F0] transition-colors whitespace-nowrap shrink-0"
          >
            Open Project Workspace
          </button>
        </div>
      </header>

      {/* Full-Width Cinematic 3D National Highway Hero */}
      <section className="relative h-[calc(100vh-69px)] min-h-[580px] max-h-[860px] w-full overflow-hidden border-b border-[#162C46]">
        <div className="absolute inset-0 z-0">
          <Suspense
            fallback={
              <LoadingFallback
                title="Preparing Indian National Highway Environment"
                subtitle="Initializing 3D expressway, flyover, cable bridge, and atmospheric skybox..."
              />
            }
          >
            <LazyLandingHeroCanvas cameraPreset={cameraPreset} inspectMode={inspectMode} />
          </Suspense>
        </div>

        {/* Contrast scrim along left edge only so central 3D highway remains unobstructed */}
        <div
          className="absolute inset-y-0 left-0 w-full md:w-[58%] bg-gradient-to-r from-[#07111F]/92 via-[#07111F]/65 to-transparent pointer-events-none z-10"
          aria-hidden="true"
        />

        {/* Semantic Overlay Hero Content */}
        <div className="relative z-20 max-w-[1440px] mx-auto h-full px-6 py-10 flex flex-col justify-between pointer-events-none">
          <div className="max-w-xl my-auto space-y-6 pointer-events-auto">
            <div className="text-xs font-mono text-[#16C7E8] tracking-wide">
              PRAGATI Platform Vision · National Highway Assurance
            </div>

            <h1 className="text-4xl lg:text-5xl font-bold tracking-tight text-[#EAF2F8] leading-[1.1]">
              Intelligence Behind Every Highway Decision.
            </h1>

            <p className="text-base text-[#C2D1DF] leading-relaxed max-w-lg">
              Transforming Detailed Project Reports into traceable, evidence-driven infrastructure intelligence.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                onClick={onOpenUpload || onOpenWorkspace}
                className="inline-flex items-center gap-2 px-5 py-3 bg-[#16C7E8] text-[#07111F] text-sm font-semibold rounded hover:bg-[#38D4F0] transition-colors whitespace-nowrap shrink-0"
              >
                <Upload className="w-4 h-4" />
                Upload DPR Files / Folder
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onOpenWorkspace}
                className="inline-flex items-center gap-2 px-5 py-3 bg-[#101F32]/95 border border-[#24446B] text-[#EAF2F8] text-sm font-medium rounded hover:border-[#16C7E8] transition-colors whitespace-nowrap shrink-0"
              >
                Open Project Workspace
              </button>
              <button
                type="button"
                onClick={scrollToExplorer}
                className="inline-flex items-center gap-2 px-4 py-3 bg-[#0B1525]/90 border border-[#20334A] text-[#C2D1DF] text-sm font-medium rounded hover:border-[#14B8A6] transition-colors whitespace-nowrap shrink-0"
              >
                <Layers className="w-4 h-4 text-[#14B8A6]" />
                3D Explorer
              </button>
            </div>
          </div>

          {/* Bottom strip: 4-Item Capability Status Panel + Interactive Camera Presets */}
          <div className="flex flex-wrap items-end justify-between gap-4 pointer-events-auto">
            <div className="bg-[#101F32]/95 border border-[#20334A] rounded-md px-4 py-3 grid grid-cols-2 sm:grid-cols-4 gap-4">
              {CAPABILITY_ITEMS.map((item) => {
                const Icon = item.icon;
                return (
                  <div key={item.label} className="flex items-center gap-2 text-xs text-[#EAF2F8] whitespace-nowrap">
                    <Icon className="w-4 h-4 text-[#14B8A6] shrink-0" />
                    <span className="font-medium">{item.label}</span>
                  </div>
                );
              })}
            </div>

            <div className="bg-[#101F32]/95 border border-[#20334A] rounded-md p-1.5 flex flex-wrap items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  setInspectMode(false);
                  setCameraPreset({ position: [34, 15, 58], target: [0, 3, -6] });
                }}
                className="px-2.5 py-1 text-[11px] font-medium text-[#EAF2F8] hover:bg-[#12243A] rounded whitespace-nowrap"
              >
                Corridor Vista
              </button>
              <button
                type="button"
                onClick={() => {
                  setInspectMode(true);
                  setCameraPreset({ position: [24, 14, -4], target: [0, 4, -24] });
                }}
                className="px-2.5 py-1 text-[11px] font-medium text-[#EAF2F8] hover:bg-[#12243A] rounded whitespace-nowrap"
              >
                Interchange &amp; Flyover
              </button>
              <button
                type="button"
                onClick={() => {
                  setInspectMode(true);
                  setCameraPreset({ position: [24, 12, 68], target: [0, 6, 46] });
                }}
                className="px-2.5 py-1 text-[11px] font-medium text-[#EAF2F8] hover:bg-[#12243A] rounded whitespace-nowrap"
              >
                Cable-Stayed Span
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Below-the-Fold Interactive Infrastructure Intelligence Explorer */}
      <div ref={explorerRef} className="max-w-[1440px] mx-auto px-6 py-12 space-y-12">
        <DigitalTwinPage initialMode="library" />
        <InfrastructureGallery />
      </div>
    </div>
  );
}
