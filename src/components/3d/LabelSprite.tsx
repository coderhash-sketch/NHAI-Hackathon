import { useEffect, useMemo } from 'react';
import * as THREE from 'three';

interface LabelSpriteProps {
  text: string;
  subtext?: string;
  position: [number, number, number];
  bgColor?: string;
  borderColor?: string;
  textColor?: string;
  subtextColor?: string;
  heightScale?: number;
  renderOrder?: number;
  onClick?: () => void;
}

export function LabelSprite({
  text,
  subtext,
  position,
  bgColor = 'rgba(7, 17, 31, 0.94)',
  borderColor = '#20334A',
  textColor = '#EAF2F8',
  subtextColor = '#91A4B7',
  heightScale = 1.35,
  renderOrder = 20,
  onClick,
}: LabelSpriteProps) {
  const { texture, aspect } = useMemo(() => {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    const padX = 24;
    const padY = 14;
    const mainFont = '600 26px ui-monospace, SFMono-Regular, Menlo, monospace';
    const subFont = '500 20px Inter, system-ui, sans-serif';

    let textWidth = 140;
    if (ctx) {
      ctx.font = mainFont;
      const w1 = ctx.measureText(text).width;
      let w2 = 0;
      if (subtext) {
        ctx.font = subFont;
        w2 = ctx.measureText(subtext).width;
      }
      textWidth = Math.min(540, Math.max(w1, w2));
    }

    const w = Math.max(128, Math.ceil(textWidth + padX * 2));
    const h = subtext ? 86 : 56;
    canvas.width = w;
    canvas.height = h;

    if (ctx) {
      const r = 10;
      ctx.clearRect(0, 0, w, h);

      // Rounded rect background
      ctx.beginPath();
      ctx.moveTo(r, 2);
      ctx.lineTo(w - r, 2);
      ctx.quadraticCurveTo(w - 2, 2, w - 2, r);
      ctx.lineTo(w - 2, h - r);
      ctx.quadraticCurveTo(w - 2, h - 2, w - r, h - 2);
      ctx.lineTo(r, h - 2);
      ctx.quadraticCurveTo(2, h - 2, 2, h - r);
      ctx.lineTo(2, r);
      ctx.quadraticCurveTo(2, 2, r, 2);
      ctx.closePath();

      ctx.fillStyle = bgColor;
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = borderColor;
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = mainFont;
      ctx.fillStyle = textColor;
      ctx.fillText(text, w / 2, subtext ? h * 0.34 : h / 2 + 1, w - padX);

      if (subtext) {
        ctx.font = subFont;
        ctx.fillStyle = subtextColor;
        const truncated = subtext.length > 36 ? `${subtext.slice(0, 35)}…` : subtext;
        ctx.fillText(truncated, w / 2, h * 0.72, w - padX);
      }

      void padY;
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.needsUpdate = true;

    return { texture: tex, aspect: w / h };
  }, [text, subtext, bgColor, borderColor, textColor, subtextColor]);

  useEffect(() => {
    return () => {
      texture.dispose();
    };
  }, [texture]);

  return (
    <sprite
      position={position}
      scale={[heightScale * aspect, heightScale, 1]}
      renderOrder={renderOrder}
      onClick={
        onClick
          ? (e) => {
              e.stopPropagation();
              onClick();
            }
          : undefined
      }
      onPointerOver={
        onClick
          ? (e) => {
              e.stopPropagation();
              document.body.style.cursor = 'pointer';
            }
          : undefined
      }
      onPointerOut={
        onClick
          ? () => {
              document.body.style.cursor = 'default';
            }
          : undefined
      }
    >
      <spriteMaterial map={texture} transparent depthTest={false} depthWrite={false} />
    </sprite>
  );
}
