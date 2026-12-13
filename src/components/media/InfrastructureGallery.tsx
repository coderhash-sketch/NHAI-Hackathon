import { useEffect, useRef, useState } from 'react';
import { Film, Play, Pause, Image as ImageIcon, Info } from 'lucide-react';
import {
  CORRIDOR_POSTER_SRC,
  INFRASTRUCTURE_MEDIA_MANIFEST,
  type InfrastructureMediaAsset,
} from '../../lib/mediaManifest';
import { prefersReducedMotion } from '../../lib/threeUtils';

function TollPlazaFallbackSvg() {
  return (
    <svg
      viewBox="0 0 640 360"
      className="w-full h-full bg-[#081526]"
      role="img"
      aria-label="Schematic architectural diagram of a multi-lane electronic toll plaza canopy"
    >
      <defs>
        <linearGradient id="tollSky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#07111F" />
          <stop offset="100%" stopColor="#12243A" />
        </linearGradient>
      </defs>
      <rect width="640" height="360" fill="url(#tollSky)" />
      {/* Horizon & pavement */}
      <polygon points="40,360 220,210 420,210 600,360" fill="#1B2736" />
      <line x1="320" y1="210" x2="320" y2="360" stroke="#16C7E8" strokeWidth="2" strokeDasharray="8 6" />
      <line x1="250" y1="210" x2="145" y2="360" stroke="#91A4B7" strokeWidth="1.5" />
      <line x1="390" y1="210" x2="495" y2="360" stroke="#91A4B7" strokeWidth="1.5" />
      {/* Canopy truss */}
      <rect x="110" y="128" width="420" height="22" rx="3" fill="#0F2942" stroke="#16C7E8" strokeWidth="1.5" />
      <rect x="115" y="147" width="410" height="3" fill="#16C7E8" opacity="0.8" />
      {/* Booth islands */}
      {[160, 240, 320, 400, 480].map((x) => (
        <g key={x}>
          <rect x={x - 4} y="150" width="8" height="72" fill="#64748B" />
          <rect x={x - 14} y="192" width="28" height="36" rx="2" fill="#1E3654" stroke="#91A4B7" strokeWidth="1" />
          <rect x={x - 10} y="198" width="20" height="12" fill="#14B8A6" opacity="0.7" />
        </g>
      ))}
      <text x="320" y="143" textAnchor="middle" fill="#EAF2F8" fontSize="10" fontFamily="monospace">
        ELECTRONIC TOLL PLAZA · MULTI-BAY CANOPY SCHEMATIC
      </text>
    </svg>
  );
}

function MediaAssetCard({ asset }: { asset: InfrastructureMediaAsset }) {
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <article className="bg-[#101F32] border border-[#20334A] rounded-md overflow-hidden flex flex-col">
      <div className="relative aspect-video bg-[#07111F] overflow-hidden">
        {asset.src && !imgFailed ? (
          <img
            src={asset.src}
            alt={asset.alt}
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover"
          />
        ) : (
          <TollPlazaFallbackSvg />
        )}
        <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-[#07111F]/90 to-transparent pointer-events-none" />
      </div>

      <div className="p-4 flex-1 flex flex-col justify-between space-y-3">
        <div>
          <div className="flex items-center gap-2 text-[11px] text-[#16C7E8] font-mono">
            <span>{asset.category}</span>
            <span aria-hidden="true">·</span>
            <span className="text-[#91A4B7]">{asset.aspectRatio}</span>
          </div>
          <h4 className="text-sm font-semibold text-[#EAF2F8] mt-1">{asset.title}</h4>
          <p className="text-xs text-[#91A4B7] mt-1 leading-relaxed">{asset.description}</p>
        </div>

        <div className="pt-2.5 border-t border-[#162C46] text-[11px] text-[#91A4B7] flex items-center justify-between gap-2">
          <span className="truncate">{asset.sourceLabel}</span>
          <span className="font-mono shrink-0">{asset.licenseLabel.split(' ')[0]}</span>
        </div>
      </div>
    </article>
  );
}

export function CorridorMotionShowcase({ projectCode }: { projectCode?: string }) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [playing, setPlaying] = useState(!prefersReducedMotion());
  const [streamReady, setStreamReady] = useState(false);
  const [posterFailed, setPosterFailed] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    const video = videoRef.current;
    if (!canvas || !video) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let active = true;
    const posterImg = new Image();
    posterImg.referrerPolicy = 'no-referrer';
    posterImg.src = CORRIDOR_POSTER_SRC;

    const startTime = performance.now();

    const drawFrame = (now: number) => {
      if (!active) return;
      const t = playing ? (now - startTime) * 0.001 : 0;
      const w = canvas.width;
      const h = canvas.height;

      ctx.fillStyle = '#07111F';
      ctx.fillRect(0, 0, w, h);

      if (posterImg.complete && posterImg.naturalWidth > 0) {
        const zoom = 1.04 + Math.sin(t * 0.28) * 0.04;
        const panX = Math.sin(t * 0.18) * 18;
        const panY = Math.cos(t * 0.14) * 8;
        const dw = w * zoom;
        const dh = h * zoom;
        ctx.globalAlpha = 0.88;
        ctx.drawImage(posterImg, (w - dw) / 2 + panX, (h - dh) / 2 + panY, dw, dh);
        ctx.globalAlpha = 1;
      }

      // Subtle atmospheric scrim + telemetry reticle lines
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, 'rgba(7, 17, 31, 0.35)');
      grad.addColorStop(0.5, 'rgba(7, 17, 31, 0.08)');
      grad.addColorStop(1, 'rgba(7, 17, 31, 0.72)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      // Moving corridor scanline bar along chainage horizon
      const scanX = ((t * 95) % (w + 180)) - 90;
      const scanGrad = ctx.createLinearGradient(scanX - 60, 0, scanX + 60, 0);
      scanGrad.addColorStop(0, 'rgba(22, 199, 232, 0)');
      scanGrad.addColorStop(0.5, 'rgba(22, 199, 232, 0.22)');
      scanGrad.addColorStop(1, 'rgba(22, 199, 232, 0)');
      ctx.fillStyle = scanGrad;
      ctx.fillRect(scanX - 60, 0, 120, h);

      if (playing && !prefersReducedMotion()) {
        rafId = requestAnimationFrame(drawFrame);
      }
    };

    drawFrame(performance.now());

    // Bind canvas stream to real muted <video> element when supported (non-blocking)
    try {
      const captureFn = (canvas as HTMLCanvasElement & { captureStream?: (fps?: number) => MediaStream })
        .captureStream;
      if (captureFn && !prefersReducedMotion()) {
        const stream = captureFn.call(canvas, 24);
        video.srcObject = stream;
        void video.play().catch(() => {});
        setStreamReady(true);
      }
    } catch {
      setStreamReady(false);
    }

    return () => {
      active = false;
      cancelAnimationFrame(rafId);
      if (video.srcObject) {
        const tracks = (video.srcObject as MediaStream).getTracks?.() || [];
        tracks.forEach((tr) => tr.stop());
        video.srcObject = null;
      }
    };
  }, [playing]);

  return (
    <div className="bg-[#101F32] border border-[#20334A] rounded-md overflow-hidden">
      <div className="px-4 py-3 border-b border-[#162C46] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Film className="w-4 h-4 text-[#16C7E8]" />
          <div>
            <h3 className="text-xs font-semibold text-[#EAF2F8]">
              Highway Corridor Aerial Inspection Reel
            </h3>
            <p className="text-[11px] text-[#91A4B7]">
              Muted non-blocking corridor motion preview with poster and static fallback
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setPlaying((p) => !p)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#12243A] hover:bg-[#193250] border border-[#24446B] text-[#EAF2F8] text-xs font-medium rounded whitespace-nowrap shrink-0"
        >
          {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
          {playing ? 'Pause Motion' : 'Play Motion'}
        </button>
      </div>

      <div className="relative aspect-[16/7] min-h-[240px] bg-[#07111F] overflow-hidden">
        <canvas ref={canvasRef} width={960} height={420} className="hidden" />
        {streamReady ? (
          <video
            ref={videoRef}
            poster={CORRIDOR_POSTER_SRC}
            muted
            loop
            playsInline
            autoPlay={!prefersReducedMotion()}
            className="w-full h-full object-cover"
          />
        ) : !posterFailed ? (
          <img
            src={CORRIDOR_POSTER_SRC}
            alt="National highway trumpet interchange aerial corridor preview"
            referrerPolicy="no-referrer"
            onError={() => setPosterFailed(true)}
            className="w-full h-full object-cover"
          />
        ) : (
          <TollPlazaFallbackSvg />
        )}

        <div className="absolute inset-x-0 bottom-0 p-4 bg-gradient-to-t from-[#07111F]/95 via-[#07111F]/55 to-transparent flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="text-[11px] font-mono text-[#16C7E8]">
              {projectCode || 'Highway'} Corridor Visualization · Illustrative Media Feed
            </div>
            <div className="text-xs text-[#EAF2F8] mt-0.5">
              Grade-separated trumpet interchange, divided six-lane carriageway &amp; approach ramps
            </div>
          </div>
          <span className="text-[11px] font-mono text-[#91A4B7]">
            Poster + Local Canvas Stream · Zero External CDN Dependencies
          </span>
        </div>
      </div>
    </div>
  );
}

export function InfrastructureGallery({ projectCode }: { projectCode?: string }) {
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const categories = [
    'All',
    'Expressway',
    'Flyover & Interchange',
    'Bridge Structure',
    'Mountain Tunnel',
    'Field Engineering',
    'Toll Infrastructure',
  ];

  const items =
    selectedCategory === 'All'
      ? INFRASTRUCTURE_MEDIA_MANIFEST
      : INFRASTRUCTURE_MEDIA_MANIFEST.filter((a) => a.category === selectedCategory);

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-[#EAF2F8]">
            <ImageIcon className="w-4 h-4 text-[#14B8A6]" />
            <span>Indian Highway Infrastructure Visual Field &amp; Asset Manifest</span>
          </div>
          <p className="text-xs text-[#91A4B7] mt-1">
            Curated local infrastructure media assets depicting expressways, elevated flyovers, cable-stayed bridges, and box culvert construction.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#101F32] border border-[#20334A] rounded-md">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                selectedCategory === cat
                  ? 'bg-[#12243A] text-[#16C7E8]'
                  : 'text-[#91A4B7] hover:text-[#EAF2F8]'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      <CorridorMotionShowcase projectCode={projectCode} />

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {items.map((asset) => (
          <MediaAssetCard key={asset.id} asset={asset} />
        ))}
      </div>

      <div className="p-3 bg-[#101F32] border border-[#20334A] rounded-md text-[11px] text-[#91A4B7] flex items-start gap-2">
        <Info className="w-4 h-4 text-[#16C7E8] shrink-0 mt-0.5" />
        <span>
          Asset Attribution: Visuals above are bundled locally for reliable offline/sandbox demonstration and do not imply official NHAI or MoRTH endorsement.
        </span>
      </div>
    </section>
  );
}
