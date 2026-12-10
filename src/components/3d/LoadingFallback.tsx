import React, { Component, type ReactNode } from 'react';
import { Layers, AlertTriangle } from 'lucide-react';
import { CORRIDOR_POSTER_SRC } from '../../lib/mediaManifest';

interface LoadingFallbackProps {
  title?: string;
  subtitle?: string;
  compact?: boolean;
}

export function LoadingFallback({
  title = 'Initializing 3D Infrastructure Engine',
  subtitle = 'Preparing procedural highway geometry and PBR environment lighting...',
  compact = false,
}: LoadingFallbackProps) {
  return (
    <div
      className={`relative w-full overflow-hidden bg-[#07111F] border border-[#1E3654] rounded-md flex items-center justify-center ${
        compact ? 'min-h-[280px]' : 'min-h-[440px]'
      }`}
    >
      <img
        src={CORRIDOR_POSTER_SRC}
        alt="Indian national highway corridor visualization fallback backdrop"
        referrerPolicy="no-referrer"
        className="absolute inset-0 w-full h-full object-cover opacity-25"
      />
      <div className="relative z-10 px-6 py-5 max-w-md text-center bg-[#0B1929]/90 border border-[#1E3654] rounded-md">
        <Layers className="w-6 h-6 text-[#16C7E8] mx-auto mb-2.5" />
        <div className="text-sm font-semibold text-[#EAF2F8]">{title}</div>
        <p className="text-xs text-[#91A4B7] mt-1">{subtitle}</p>
      </div>
    </div>
  );
}

interface CanvasErrorBoundaryProps {
  children: ReactNode;
  fallbackTitle?: string;
  compact?: boolean;
}

interface CanvasErrorBoundaryState {
  hasError: boolean;
}

export class CanvasErrorBoundary extends Component<
  CanvasErrorBoundaryProps,
  CanvasErrorBoundaryState
> {
  state: CanvasErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): CanvasErrorBoundaryState {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          className={`relative w-full overflow-hidden bg-[#07111F] border border-[#1E3654] rounded-md flex items-center justify-center ${
            this.props.compact ? 'min-h-[280px]' : 'min-h-[420px]'
          }`}
        >
          <img
            src={CORRIDOR_POSTER_SRC}
            alt="2D highway corridor fallback view"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover opacity-30"
          />
          <div className="relative z-10 px-5 py-4 max-w-md text-center bg-[#0B1929]/95 border border-[#1E3654] rounded-md">
            <AlertTriangle className="w-5 h-5 text-[#F59E0B] mx-auto mb-2" />
            <div className="text-xs font-semibold text-[#EAF2F8]">
              {this.props.fallbackTitle || '3D WebGL Viewport Unavailable — 2D Fallback Active'}
            </div>
            <p className="text-[11px] text-[#91A4B7] mt-1">
              Hardware WebGL context could not be initialized on this display. All DPR inspection and
              chainage tools remain active.
            </p>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
