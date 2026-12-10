import * as THREE from 'three';

let cachedIsSoftwareGl: boolean | null = null;

/**
 * Detects software WebGL rasterizers (SwiftShader, llvmpipe, WARP) from the GPU renderer
 * string so we can keep pixel ratios, shadows, and frame pacing fast on CPU renderers
 * while keeping scene geometry and UI identical across all devices.
 */
export function detectSoftwareWebGL(): boolean {
  if (cachedIsSoftwareGl !== null) return cachedIsSoftwareGl;
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    cachedIsSoftwareGl = true;
    return true;
  }
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) {
      cachedIsSoftwareGl = true;
      return true;
    }
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    cachedIsSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    cachedIsSoftwareGl = true;
  }
  return cachedIsSoftwareGl;
}

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Generates an anisotropic asphalt road surface texture with sharp centre median lines,
 * dashed lane dividers, and outer white edge markings.
 */
export function createHighwayAsphaltTexture(lanesPerDirection: 2 | 3 = 3): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  // Base dark bituminous asphalt
  ctx.fillStyle = '#1b222c';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle aggregate grain
  for (let i = 0; i < 6500; i++) {
    const x = (i * 73) % 512;
    const y = (i * 137) % 512;
    const lum = 26 + (i % 18);
    ctx.fillStyle = `rgb(${lum}, ${lum + 5}, ${lum + 12})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Outer paved shoulder tint
  ctx.fillStyle = '#242e3b';
  ctx.fillRect(0, 0, 34, 512);
  ctx.fillRect(478, 0, 34, 512);

  // Continuous white edge lines
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(36, 0, 6, 512);
  ctx.fillRect(470, 0, 6, 512);

  // Dashed lane lines across carriageway width
  const laneCount = lanesPerDirection;
  const innerStart = 42;
  const innerEnd = 470;
  const span = innerEnd - innerStart;
  for (let lane = 1; lane < laneCount; lane++) {
    const x = innerStart + (span * lane) / laneCount - 2;
    ctx.fillStyle = '#cbd5e1';
    for (let y = 16; y < 512; y += 64) {
      ctx.fillRect(x, y, 4, 34);
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Generates subtle architectural concrete texture with formwork panel seams.
 */
export function createConcreteTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#6e7b8b';
  ctx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 2400; i++) {
    const x = (i * 41) % 256;
    const y = (i * 89) % 256;
    const v = 98 + (i % 24);
    ctx.fillStyle = `rgb(${v}, ${v + 6}, ${v + 12})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Formwork tie grid lines
  ctx.strokeStyle = 'rgba(20, 30, 44, 0.22)';
  ctx.lineWidth = 1;
  for (let g = 0; g <= 256; g += 64) {
    ctx.beginPath();
    ctx.moveTo(g, 0);
    ctx.lineTo(g, 256);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, g);
    ctx.lineTo(256, g);
    ctx.stroke();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Generates dark topographic grid texture for terrain and reference datum planes.
 */
export function createTerrainGridTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#091828';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle green-slate vegetation patches
  for (let i = 0; i < 220; i++) {
    const x = (i * 97) % 512;
    const y = (i * 53) % 512;
    const r = 18 + (i % 28);
    const grad = ctx.createRadialGradient(x, y, 1, x, y, r);
    grad.addColorStop(0, 'rgba(20, 92, 82, 0.26)');
    grad.addColorStop(1, 'rgba(9, 24, 40, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  // Faint survey grid
  ctx.strokeStyle = 'rgba(22, 199, 232, 0.08)';
  ctx.lineWidth = 1;
  for (let g = 0; g <= 512; g += 64) {
    ctx.beginPath();
    ctx.moveTo(g, 0);
    ctx.lineTo(g, 512);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, g);
    ctx.lineTo(512, g);
    ctx.stroke();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(14, 14);
  texture.needsUpdate = true;
  return texture;
}

export function disposeObject3D(root: THREE.Object3D | null | undefined): void {
  if (!root) return;
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) {
      mesh.geometry.dispose();
    }
    if (mesh.material) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        const std = m as THREE.MeshStandardMaterial;
        std.map?.dispose();
        std.normalMap?.dispose();
        std.roughnessMap?.dispose();
        m.dispose();
      }
    }
  });
}
