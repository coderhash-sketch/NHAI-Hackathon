import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { prefersReducedMotion } from '../../lib/threeUtils';

export type TrafficDensity = 'low' | 'medium' | 'high';

export type VehicleKind =
  | 'hatchback'
  | 'sedan'
  | 'suv'
  | 'sports'
  | 'luxury'
  | 'truck'
  | 'bus'
  | 'tanker'
  | 'construction'
  | 'vip_sedan'
  | 'vip_escort';

export interface LanePathSpec {
  id: string;
  points: Array<[number, number, number]>;
  closed?: boolean;
  lateralOffset?: number;
  speedRange?: [number, number];
  allowedKinds?: VehicleKind[];
  convoyFormation?: boolean;
}

export interface VehiclePlacementState {
  id: string;
  laneIndex: number;
  kind: VehicleKind;
  color: string;
  t: number; // [0, 1)
  baseSpeedMps: number;
  currentSpeedMps: number;
  lateralOffset: number;
  lengthMeters: number;
}

export interface LaneRuntime {
  curve: THREE.CatmullRomCurve3;
  lengthMeters: number;
  closed: boolean;
  lateralOffset: number;
}

const VEHICLE_LENGTHS: Record<VehicleKind, number> = {
  hatchback: 2.2,
  sedan: 2.6,
  suv: 2.8,
  sports: 2.65,
  luxury: 3.1,
  truck: 4.5,
  bus: 5.0,
  tanker: 4.6,
  construction: 4.0,
  vip_sedan: 3.25,
  vip_escort: 2.95,
};

const PAINT_PALETTE: Record<VehicleKind, string[]> = {
  hatchback: ['#E2E8F0', '#38BDF8', '#F43F5E', '#10B981'],
  sedan: ['#CBD5E1', '#60A5FA', '#94A3B8', '#F8FAFC'],
  suv: ['#334155', '#CBD5E1', '#475569', '#0F766E'],
  sports: ['#EF4444', '#F59E0B', '#06B6D4', '#EAB308'],
  luxury: ['#1E293B', '#0F172A', '#E2E8F0', '#312E81'],
  truck: ['#F59E0B', '#0284C7', '#14B8A6', '#E11D48'],
  bus: ['#10B981', '#0EA5E9', '#F97316'],
  tanker: ['#E2E8F0', '#94A3B8', '#38BDF8'],
  construction: ['#F59E0B', '#EAB308'],
  vip_sedan: ['#0A0F1A'],
  vip_escort: ['#111827'],
};

const DENSITY_MULTIPLIER: Record<TrafficDensity, number> = {
  low: 2,
  medium: 4,
  high: 6,
};

/**
 * Pure simulation step for curve-following vehicles with collision-avoidance spacing.
 * Exported for deterministic unit testing in Pass 3 verification.
 */
export function advanceLaneTraffic(
  vehicles: VehiclePlacementState[],
  lanes: Array<{ lengthMeters: number; closed: boolean }>,
  dt: number,
  speedMultiplier: number,
  minClearanceMeters = 3.2
): void {
  if (dt <= 0 || speedMultiplier <= 0) return;

  // Group indices by lane for headway sorting
  const byLane = new Map<number, number[]>();
  for (let i = 0; i < vehicles.length; i++) {
    const laneIdx = vehicles[i].laneIndex;
    const arr = byLane.get(laneIdx);
    if (arr) arr.push(i);
    else byLane.set(laneIdx, [i]);
  }

  for (const [laneIdx, indices] of byLane.entries()) {
    const lane = lanes[laneIdx];
    if (!lane || lane.lengthMeters <= 0.5) continue;

    // Sort descending by t so leader comes first
    indices.sort((a, b) => vehicles[b].t - vehicles[a].t);

    for (let k = 0; k < indices.length; k++) {
      const idx = indices[k];
      const v = vehicles[idx];
      let targetSpeed = v.baseSpeedMps * speedMultiplier;

      if (indices.length > 1) {
        const leaderIdx = k === 0 ? (lane.closed ? indices[indices.length - 1] : -1) : indices[k - 1];
        if (leaderIdx >= 0) {
          const leader = vehicles[leaderIdx];
          let deltaT = leader.t - v.t;
          if (deltaT <= 0 && lane.closed) {
            deltaT += 1;
          }
          if (deltaT > 0) {
            const centerDistMeters = deltaT * lane.lengthMeters;
            const requiredGap = (leader.lengthMeters + v.lengthMeters) * 0.5 + minClearanceMeters;
            if (centerDistMeters < requiredGap * 1.45) {
              const slowFactor = THREE.MathUtils.clamp(
                (centerDistMeters - requiredGap) / (requiredGap * 0.45),
                0.08,
                1
              );
              targetSpeed = Math.min(targetSpeed, leader.currentSpeedMps * slowFactor);
            }
          }
        }
      }

      v.currentSpeedMps = targetSpeed;
      const stepT = (v.currentSpeedMps * dt) / lane.lengthMeters;
      v.t += stepT;
      if (v.t >= 1) {
        v.t = lane.closed ? v.t - Math.floor(v.t) : v.t - 1;
      }
    }
  }
}

export function buildVehicleFleet(
  lanes: LanePathSpec[],
  laneRuntimes: LaneRuntime[],
  density: TrafficDensity
): VehiclePlacementState[] {
  const fleet: VehiclePlacementState[] = [];
  const perLaneTarget = DENSITY_MULTIPLIER[density];

  lanes.forEach((laneSpec, laneIdx) => {
    const rt = laneRuntimes[laneIdx];
    if (!rt) return;

    if (laneSpec.convoyFormation) {
      // Disciplined VIP convoy: lead escort SUV, flagship executive sedan, rear escort SUV
      const kinds: VehicleKind[] = ['vip_escort', 'vip_sedan', 'vip_escort'];
      const baseSpd = laneSpec.speedRange ? (laneSpec.speedRange[0] + laneSpec.speedRange[1]) * 0.5 : 13.5;
      kinds.forEach((kind, idx) => {
        fleet.push({
          id: `${laneSpec.id}-convoy-${idx}`,
          laneIndex: laneIdx,
          kind,
          color: PAINT_PALETTE[kind][0],
          t: (0.14 + (2 - idx) * 0.055) % 1,
          baseSpeedMps: baseSpd,
          currentSpeedMps: baseSpd,
          lateralOffset: laneSpec.lateralOffset ?? 0,
          lengthMeters: VEHICLE_LENGTHS[kind],
        });
      });
      return;
    }

    const allowed = laneSpec.allowedKinds || ['sedan', 'hatchback', 'suv', 'truck', 'bus'];
    const count = Math.max(1, Math.min(perLaneTarget, Math.floor(rt.lengthMeters / 18)));
    const [minSpd, maxSpd] = laneSpec.speedRange || [9.5, 14.5];

    for (let i = 0; i < count; i++) {
      const kind = allowed[(i + laneIdx) % allowed.length];
      const palette = PAINT_PALETTE[kind];
      const color = palette[(i * 3 + laneIdx) % palette.length];
      const spd =
        kind === 'truck' || kind === 'tanker' || kind === 'bus' || kind === 'construction'
          ? minSpd
          : minSpd + (((i * 7 + laneIdx) % 5) / 4) * (maxSpd - minSpd);
      fleet.push({
        id: `${laneSpec.id}-${i}`,
        laneIndex: laneIdx,
        kind,
        color,
        t: (i / count + (laneIdx * 0.07)) % 1,
        baseSpeedMps: spd,
        currentSpeedMps: spd,
        lateralOffset: laneSpec.lateralOffset ?? 0,
        lengthMeters: VEHICLE_LENGTHS[kind],
      });
    }
  });

  return fleet;
}

function CompositeVehicleMesh({
  kind,
  color,
  isNight,
}: {
  kind: VehicleKind;
  color: string;
  isNight: boolean;
}) {
  const headEmissive = isNight ? 3.2 : 1.3;
  const tailEmissive = isNight ? 2.6 : 1.4;

  const isHeavy =
    kind === 'truck' || kind === 'bus' || kind === 'tanker' || kind === 'construction';
  const isVip = kind === 'vip_sedan' || kind === 'vip_escort';
  const isSports = kind === 'sports';

  const bodyW = isHeavy ? 1.52 : kind === 'suv' || kind === 'vip_escort' ? 1.24 : 1.12;
  const bodyL = VEHICLE_LENGTHS[kind];
  const bodyH =
    kind === 'bus'
      ? 1.18
      : kind === 'truck' || kind === 'tanker'
        ? 0.56
        : isSports
          ? 0.34
          : 0.42;

  const wheelRadius = isHeavy ? 0.28 : 0.21;
  const wheelZFront = bodyL * 0.33;
  const wheelZRear = -bodyL * 0.33;
  const wheelX = bodyW * 0.48;

  return (
    <group>
      {/* Four grounded wheels */}
      {[
        [-wheelX, wheelRadius, wheelZFront],
        [wheelX, wheelRadius, wheelZFront],
        [-wheelX, wheelRadius, wheelZRear],
        [wheelX, wheelRadius, wheelZRear],
      ].map((pos, idx) => (
        <mesh
          key={idx}
          position={pos as [number, number, number]}
          rotation={[0, 0, Math.PI / 2]}
          castShadow
        >
          <cylinderGeometry args={[wheelRadius, wheelRadius, 0.16, 12]} />
          <meshStandardMaterial color="#0F172A" roughness={0.85} metalness={0.15} />
        </mesh>
      ))}

      {/* Wheel rims */}
      {[
        [-wheelX - 0.04, wheelRadius, wheelZFront],
        [wheelX + 0.04, wheelRadius, wheelZFront],
        [-wheelX - 0.04, wheelRadius, wheelZRear],
        [wheelX + 0.04, wheelRadius, wheelZRear],
      ].map((pos, idx) => (
        <mesh
          key={`rim-${idx}`}
          position={pos as [number, number, number]}
          rotation={[0, 0, Math.PI / 2]}
        >
          <cylinderGeometry args={[wheelRadius * 0.54, wheelRadius * 0.54, 0.12, 8]} />
          <meshStandardMaterial color="#CBD5E1" metalness={0.85} roughness={0.22} />
        </mesh>
      ))}

      {/* Lower chassis */}
      <mesh position={[0, wheelRadius + bodyH * 0.45, 0]} castShadow>
        <boxGeometry args={[bodyW, bodyH, bodyL]} />
        <meshStandardMaterial
          color={color}
          metalness={isHeavy ? 0.35 : isVip || isSports ? 0.78 : 0.62}
          roughness={isHeavy ? 0.52 : isVip || isSports ? 0.18 : 0.26}
        />
      </mesh>

      {/* Variant upper superstructure */}
      {kind === 'bus' ? (
        <>
          <mesh position={[0, wheelRadius + bodyH * 0.7, 0.1]}>
            <boxGeometry args={[bodyW + 0.02, 0.54, bodyL * 0.92]} />
            <meshStandardMaterial color="#0F172A" metalness={0.5} roughness={0.15} />
          </mesh>
          <mesh position={[0, wheelRadius + bodyH + 0.12, -0.3]}>
            <boxGeometry args={[bodyW * 0.6, 0.14, bodyL * 0.55]} />
            <meshStandardMaterial color="#E2E8F0" roughness={0.45} />
          </mesh>
        </>
      ) : kind === 'truck' ? (
        <>
          {/* Cab */}
          <mesh position={[0, wheelRadius + bodyH + 0.32, bodyL * 0.29]} castShadow>
            <boxGeometry args={[bodyW * 0.94, 0.66, bodyL * 0.28]} />
            <meshStandardMaterial color={color} metalness={0.45} roughness={0.35} />
          </mesh>
          {/* Cab windshield */}
          <mesh position={[0, wheelRadius + bodyH + 0.4, bodyL * 0.43]}>
            <boxGeometry args={[bodyW * 0.82, 0.34, 0.06]} />
            <meshStandardMaterial color="#0F172A" metalness={0.65} roughness={0.12} />
          </mesh>
          {/* Freight trailer */}
          <mesh position={[0, wheelRadius + bodyH + 0.44, -bodyL * 0.16]} castShadow>
            <boxGeometry args={[bodyW * 0.98, 0.92, bodyL * 0.64]} />
            <meshStandardMaterial color="#CBD5E1" roughness={0.55} metalness={0.22} />
          </mesh>
        </>
      ) : kind === 'tanker' ? (
        <>
          <mesh position={[0, wheelRadius + bodyH + 0.3, bodyL * 0.3]} castShadow>
            <boxGeometry args={[bodyW * 0.92, 0.62, bodyL * 0.26]} />
            <meshStandardMaterial color="#1E293B" metalness={0.5} roughness={0.32} />
          </mesh>
          <mesh
            position={[0, wheelRadius + bodyH + 0.42, -bodyL * 0.15]}
            rotation={[Math.PI / 2, 0, 0]}
            castShadow
          >
            <cylinderGeometry args={[bodyW * 0.45, bodyW * 0.45, bodyL * 0.62, 16]} />
            <meshStandardMaterial color="#E2E8F0" metalness={0.82} roughness={0.22} />
          </mesh>
        </>
      ) : kind === 'construction' ? (
        <>
          <mesh position={[0, wheelRadius + bodyH + 0.3, bodyL * 0.28]} castShadow>
            <boxGeometry args={[bodyW * 0.88, 0.62, bodyL * 0.28]} />
            <meshStandardMaterial color="#F59E0B" metalness={0.38} roughness={0.44} />
          </mesh>
          <mesh position={[0, wheelRadius + bodyH + 0.34, -bodyL * 0.16]} castShadow>
            <boxGeometry args={[bodyW * 0.96, 0.65, bodyL * 0.56]} />
            <meshStandardMaterial color="#475569" metalness={0.45} roughness={0.58} />
          </mesh>
          {/* Amber warning beacon */}
          <mesh position={[0, wheelRadius + bodyH + 0.66, bodyL * 0.28]}>
            <cylinderGeometry args={[0.1, 0.1, 0.12, 8]} />
            <meshStandardMaterial color="#FBBF24" emissive="#F59E0B" emissiveIntensity={2.2} />
          </mesh>
        </>
      ) : (
        <>
          {/* Tinted glass cabin */}
          <mesh
            position={[
              0,
              wheelRadius + bodyH + (kind === 'suv' || kind === 'vip_escort' ? 0.22 : 0.16),
              -bodyL * 0.04,
            ]}
            castShadow
          >
            <boxGeometry
              args={[
                bodyW * 0.84,
                kind === 'suv' || kind === 'vip_escort' ? 0.42 : 0.32,
                bodyL * (kind === 'hatchback' || kind === 'suv' || kind === 'vip_escort' ? 0.56 : 0.48),
              ]}
            />
            <meshStandardMaterial color="#0B1320" metalness={0.72} roughness={0.14} />
          </mesh>
          {/* Sports rear aero wing */}
          {isSports && (
            <mesh position={[0, wheelRadius + bodyH + 0.14, -bodyL * 0.45]}>
              <boxGeometry args={[bodyW * 0.92, 0.06, 0.24]} />
              <meshStandardMaterial color="#0F172A" metalness={0.75} roughness={0.22} />
            </mesh>
          )}
          {/* Escort vehicle roof strobe bar */}
          {kind === 'vip_escort' && (
            <mesh position={[0, wheelRadius + bodyH + 0.46, -bodyL * 0.02]}>
              <boxGeometry args={[0.68, 0.08, 0.18]} />
              <meshStandardMaterial
                color="#38BDF8"
                emissive={isNight ? '#38BDF8' : '#F59E0B'}
                emissiveIntensity={2.0}
              />
            </mesh>
          )}
        </>
      )}

      {/* Twin LED Headlights */}
      {[-bodyW * 0.34, bodyW * 0.34].map((hx, idx) => (
        <mesh key={`hl-${idx}`} position={[hx, wheelRadius + bodyH * 0.45, bodyL * 0.505]}>
          <boxGeometry args={[0.22, 0.1, 0.05]} />
          <meshStandardMaterial
            color="#FFFFFF"
            emissive="#E0F2FE"
            emissiveIntensity={headEmissive}
          />
        </mesh>
      ))}

      {/* Subtle night headlight beam cone on pavement */}
      {isNight && (
        <mesh
          position={[0, 0.06, bodyL * 0.5 + 1.6]}
          rotation={[-Math.PI / 2, 0, 0]}
        >
          <planeGeometry args={[bodyW * 1.15, 3.2]} />
          <meshBasicMaterial
            color="#E0F2FE"
            transparent
            opacity={isVip ? 0.14 : 0.09}
            depthWrite={false}
          />
        </mesh>
      )}

      {/* Twin Crimson Taillights */}
      {[-bodyW * 0.34, bodyW * 0.34].map((tx, idx) => (
        <mesh key={`tl-${idx}`} position={[tx, wheelRadius + bodyH * 0.48, -bodyL * 0.505]}>
          <boxGeometry args={[0.24, 0.1, 0.05]} />
          <meshStandardMaterial
            color="#EF4444"
            emissive="#EF4444"
            emissiveIntensity={tailEmissive}
          />
        </mesh>
      ))}
    </group>
  );
}

interface TrafficSystemProps {
  lanes: LanePathSpec[];
  playing?: boolean;
  density?: TrafficDensity;
  speedMultiplier?: number;
  restartSeq?: number;
  isNight?: boolean;
}

const _pos = new THREE.Vector3();
const _tan = new THREE.Vector3();
const _side = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _lookTarget = new THREE.Vector3();

export function TrafficSystem({
  lanes,
  playing = true,
  density = 'medium',
  speedMultiplier = 1,
  restartSeq = 0,
  isNight = false,
}: TrafficSystemProps) {
  const reducedMotion = prefersReducedMotion();

  const laneRuntimes = useMemo<LaneRuntime[]>(() => {
    return lanes.map((spec) => {
      const vecs = spec.points.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
      const curve = new THREE.CatmullRomCurve3(vecs, Boolean(spec.closed), 'catmullrom', 0.35);
      return {
        curve,
        lengthMeters: Math.max(1, curve.getLength()),
        closed: Boolean(spec.closed),
        lateralOffset: spec.lateralOffset ?? 0,
      };
    });
  }, [lanes]);

  const initialFleet = useMemo(
    () => buildVehicleFleet(lanes, laneRuntimes, density),
    [lanes, laneRuntimes, density]
  );

  const fleetRef = useRef<VehiclePlacementState[]>([]);
  const meshRefs = useRef<Array<THREE.Group | null>>([]);

  useEffect(() => {
    fleetRef.current = initialFleet.map((v) => ({ ...v }));
    // Snap immediately to initial curve positions
    for (let i = 0; i < fleetRef.current.length; i++) {
      const v = fleetRef.current[i];
      const grp = meshRefs.current[i];
      const rt = laneRuntimes[v.laneIndex];
      if (!grp || !rt) continue;
      rt.curve.getPointAt(v.t, _pos);
      rt.curve.getTangentAt(v.t, _tan).normalize();
      _side.crossVectors(_up, _tan).normalize();
      _pos.addScaledVector(_side, v.lateralOffset);
      grp.position.copy(_pos);
      _lookTarget.copy(_pos).add(_tan);
      grp.lookAt(_lookTarget);
    }
  }, [initialFleet, laneRuntimes, restartSeq]);

  useFrame((_, delta) => {
    if (reducedMotion) return;
    const dt = Math.min(delta, 0.05);
    const fleet = fleetRef.current;

    if (playing && fleet.length > 0) {
      advanceLaneTraffic(fleet, laneRuntimes, dt, speedMultiplier);
    }

    for (let i = 0; i < fleet.length; i++) {
      const v = fleet[i];
      const grp = meshRefs.current[i];
      const rt = laneRuntimes[v.laneIndex];
      if (!grp || !rt) continue;

      const u = THREE.MathUtils.clamp(v.t, 0, 0.9999);
      rt.curve.getPointAt(u, _pos);
      rt.curve.getTangentAt(u, _tan).normalize();
      _side.crossVectors(_up, _tan).normalize();
      _pos.addScaledVector(_side, v.lateralOffset);

      grp.position.copy(_pos);
      _lookTarget.copy(_pos).add(_tan);
      grp.lookAt(_lookTarget);
    }
  });

  return (
    <group>
      {initialFleet.map((v, idx) => (
        <group
          key={`${v.id}-${restartSeq}`}
          ref={(el) => {
            meshRefs.current[idx] = el;
          }}
        >
          <CompositeVehicleMesh kind={v.kind} color={v.color} isNight={isNight} />
        </group>
      ))}
    </group>
  );
}
