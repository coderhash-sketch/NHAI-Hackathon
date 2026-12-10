import * as THREE from 'three';

/**
 * Generates a flat, curb-trimmed highway deck BufferGeometry extruded cleanly along a
 * CatmullRomCurve3. Top face carries proper UVs for lane asphalt textures.
 */
export function buildRoadRibbonGeometry(
  curve: THREE.CatmullRomCurve3,
  width: number,
  thickness = 0.45,
  segments = 96,
  closed = false
): THREE.BufferGeometry {
  const halfW = width * 0.5;
  const up = new THREE.Vector3(0, 1, 0);
  const tangent = new THREE.Vector3();
  const side = new THREE.Vector3();
  const pt = new THREE.Vector3();

  const rings: Array<{
    tl: THREE.Vector3;
    tr: THREE.Vector3;
    bl: THREE.Vector3;
    br: THREE.Vector3;
    vCoord: number;
  }> = [];

  const totalLen = Math.max(1, curve.getLength());
  const vRepeat = Math.max(1, totalLen / 12);

  for (let i = 0; i <= segments; i++) {
    const u = i / segments;
    const sampleU = closed ? u % 1 : THREE.MathUtils.clamp(u, 0, 1);
    curve.getPointAt(sampleU, pt);
    curve.getTangentAt(sampleU, tangent).normalize();

    side.crossVectors(up, tangent);
    if (side.lengthSq() < 1e-5) {
      side.set(1, 0, 0);
    } else {
      side.normalize();
    }

    const tl = pt.clone().addScaledVector(side, -halfW);
    const tr = pt.clone().addScaledVector(side, halfW);
    const bl = tl.clone().add(new THREE.Vector3(0, -thickness, 0));
    const br = tr.clone().add(new THREE.Vector3(0, -thickness, 0));
    rings.push({ tl, tr, bl, br, vCoord: u * vRepeat });
  }

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const pushQuad = (
    a: THREE.Vector3,
    b: THREE.Vector3,
    c: THREE.Vector3,
    d: THREE.Vector3,
    u0: number,
    v0: number,
    u1: number,
    v1: number
  ) => {
    const base = positions.length / 3;
    positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z, d.x, d.y, d.z);
    uvs.push(u0, v0, u1, v0, u1, v1, u0, v1);
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };

  for (let i = 0; i < rings.length - 1; i++) {
    const r0 = rings[i];
    const r1 = rings[i + 1];
    // Top asphalt deck
    pushQuad(r0.tl, r0.tr, r1.tr, r1.tl, 0, r0.vCoord, 1, r1.vCoord);
    // Left edge
    pushQuad(r0.bl, r0.tl, r1.tl, r1.bl, 0, r0.vCoord, 0.08, r1.vCoord);
    // Right edge
    pushQuad(r0.tr, r0.br, r1.br, r1.tr, 0.92, r0.vCoord, 1, r1.vCoord);
    // Soffit underside
    pushQuad(r0.br, r0.bl, r1.bl, r1.br, 0, r0.vCoord, 1, r1.vCoord);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Computes evenly spaced support pier positions underneath an elevated curve where y > threshold.
 */
export function sampleCurvePierTransforms(
  curve: THREE.CatmullRomCurve3,
  count: number,
  minElevation = 1.6
): Array<{ x: number; y: number; z: number; rotY: number }> {
  const out: Array<{ x: number; y: number; z: number; rotY: number }> = [];
  const pt = new THREE.Vector3();
  const tan = new THREE.Vector3();

  for (let i = 1; i < count - 1; i++) {
    const u = i / (count - 1);
    curve.getPointAt(u, pt);
    if (pt.y < minElevation) continue;
    curve.getTangentAt(u, tan).normalize();
    out.push({
      x: pt.x,
      y: pt.y,
      z: pt.z,
      rotY: Math.atan2(tan.x, tan.z),
    });
  }
  return out;
}
