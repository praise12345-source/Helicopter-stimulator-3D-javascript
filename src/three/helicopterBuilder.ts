import * as THREE from 'three';
import {
  FuselageStyle,
  HelicopterConfig,
  LandingGearStyle,
  RotorStyle,
  TailStyle,
} from '../types/helicopter';
import { ProceduralTextureSet } from './textures';

export interface HelicopterRig {
  root: THREE.Group;
  airframeGroup: THREE.Group;
  fuselageGroup: THREE.Group;
  cowlingGroup: THREE.Group;
  interiorGroup: THREE.Group;
  tailGroup: THREE.Group;
  gearGroup: THREE.Group;
  mainRotorAssembly: THREE.Group;
  mainRotorSpinGroup: THREE.Group;
  mainRotorBlades: THREE.Mesh[];
  mainBlurDisc: THREE.Mesh;
  tailRotorSpinGroup: THREE.Group;
  tailBlurDisc: THREE.Mesh | null;
  leftFrontDoor: THREE.Group;
  rightFrontDoor: THREE.Group;
  leftCabinDoor: THREE.Group;
  rightCabinDoor: THREE.Group;
  equipmentGroup: THREE.Group;
  strobeMesh: THREE.Mesh;
  searchlightBeam: THREE.Mesh | null;
  updateAnimation: (dt: number, elapsed: number, config: HelicopterConfig, currentRpm: number) => void;
  rebuild: (config: HelicopterConfig) => void;
  dispose: () => void;
}

interface HullStation {
  z: number;
  rx: number;
  ryTop: number;
  ryBot: number;
  yCenter: number;
  power: number; // superellipse exponent (2 = ellipse, >2 = squared)
  topPower?: number; // optional upper half exponent for flatter cabin roof / chined lower belly
}

function evalSuperellipsePoint(
  s: HullStation,
  theta: number,
  outwardOffset = 0,
): { x: number; y: number } {
  const cosT = Math.cos(theta);
  const sinT = Math.sin(theta);
  const activePower = sinT >= 0 && s.topPower !== undefined ? s.topPower : s.power;
  const exp = 2 / activePower;
  const rx = s.rx + outwardOffset;
  const ry = (sinT >= 0 ? s.ryTop : s.ryBot) + outwardOffset;
  const sx = Math.sign(cosT) * Math.pow(Math.abs(cosT), exp) * rx;
  const sy = Math.sign(sinT) * Math.pow(Math.abs(sinT), exp) * ry + s.yCenter;
  return { x: sx, y: sy };
}

function interpolateStations(stations: HullStation[], subdivisionsPerSpan = 2): HullStation[] {
  if (subdivisionsPerSpan <= 1 || stations.length < 2) return stations;
  const result: HullStation[] = [];
  for (let i = 0; i < stations.length - 1; i++) {
    const a = stations[i];
    const b = stations[i + 1];
    for (let k = 0; k < subdivisionsPerSpan; k++) {
      const t = k / subdivisionsPerSpan;
      // Smooth Catmull-like cubic blend for non-linear continuity on radii
      const st = t * t * (3 - 2 * t);
      result.push({
        z: THREE.MathUtils.lerp(a.z, b.z, t),
        rx: THREE.MathUtils.lerp(a.rx, b.rx, st),
        ryTop: THREE.MathUtils.lerp(a.ryTop, b.ryTop, st),
        ryBot: THREE.MathUtils.lerp(a.ryBot, b.ryBot, st),
        yCenter: THREE.MathUtils.lerp(a.yCenter, b.yCenter, st),
        power: THREE.MathUtils.lerp(a.power, b.power, t),
        topPower:
          a.topPower !== undefined || b.topPower !== undefined
            ? THREE.MathUtils.lerp(a.topPower ?? a.power, b.topPower ?? b.power, t)
            : undefined,
      });
    }
  }
  result.push(stations[stations.length - 1]);
  return result;
}

function createLoftedHullGeometry(
  rawStations: HullStation[],
  radialSegments = 36,
  subdivisions = 2,
): THREE.BufferGeometry {
  const stations = interpolateStations(rawStations, subdivisions);
  const ringCount = stations.length;
  const cols = radialSegments + 1;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < ringCount; i++) {
    const s = stations[i];
    const vCoord = i / (ringCount - 1);
    for (let j = 0; j < cols; j++) {
      const uCoord = j / radialSegments;
      const theta = uCoord * Math.PI * 2;
      const { x, y } = evalSuperellipsePoint(s, theta);
      positions.push(x, y, s.z);
      uvs.push(uCoord * 2, vCoord * 3);
    }
  }

  for (let i = 0; i < ringCount - 1; i++) {
    for (let j = 0; j < radialSegments; j++) {
      const a = i * cols + j;
      const b = (i + 1) * cols + j;
      const c = (i + 1) * cols + (j + 1);
      const d = i * cols + (j + 1);

      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  geom.computeTangents();
  return geom;
}

/**
 * Generates a hull-conforming livery stripe band that wraps directly onto the
 * fuselage surface without protruding rectangular edges.
 */
function createHullBandGeometry(
  rawStations: HullStation[],
  zStart: number,
  zEnd: number,
  thetaMin: number,
  thetaMax: number,
  outwardOffset = 0.008,
  lengthSteps = 22,
  arcSteps = 10,
): THREE.BufferGeometry {
  const stations = interpolateStations(rawStations, 2);
  const sampleAtZ = (z: number): HullStation => {
    for (let i = 0; i < stations.length - 1; i++) {
      const a = stations[i];
      const b = stations[i + 1];
      if ((z <= a.z && z >= b.z) || (z >= a.z && z <= b.z)) {
        const span = b.z - a.z || -1;
        const t = THREE.MathUtils.clamp((z - a.z) / span, 0, 1);
        return {
          z,
          rx: THREE.MathUtils.lerp(a.rx, b.rx, t),
          ryTop: THREE.MathUtils.lerp(a.ryTop, b.ryTop, t),
          ryBot: THREE.MathUtils.lerp(a.ryBot, b.ryBot, t),
          yCenter: THREE.MathUtils.lerp(a.yCenter, b.yCenter, t),
          power: THREE.MathUtils.lerp(a.power, b.power, t),
          topPower: THREE.MathUtils.lerp(a.topPower ?? a.power, b.topPower ?? b.power, t),
        };
      }
    }
    return stations[0];
  };

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  // Build both Port (+X, around theta = 0) and Starboard (-X, around theta = PI)
  let vertBase = 0;
  for (const side of [1, -1]) {
    for (let i = 0; i <= lengthSteps; i++) {
      const v = i / lengthSteps;
      const z = THREE.MathUtils.lerp(zStart, zEnd, v);
      const st = sampleAtZ(z);
      for (let j = 0; j <= arcSteps; j++) {
        const u = j / arcSteps;
        const localTheta = THREE.MathUtils.lerp(thetaMin, thetaMax, u);
        const theta = side === 1 ? localTheta : Math.PI - localTheta;
        const { x, y } = evalSuperellipsePoint(st, theta, outwardOffset);
        positions.push(x, y, z);
        uvs.push(v * 2, u);
      }
    }

    const cols = arcSteps + 1;
    for (let i = 0; i < lengthSteps; i++) {
      for (let j = 0; j < arcSteps; j++) {
        const a = vertBase + i * cols + j;
        const b = vertBase + (i + 1) * cols + j;
        const c = vertBase + (i + 1) * cols + (j + 1);
        const d = vertBase + i * cols + (j + 1);
        if (side === 1) {
          indices.push(a, d, b);
          indices.push(b, d, c);
        } else {
          indices.push(a, b, d);
          indices.push(b, c, d);
        }
      }
    }
    vertBase += (lengthSteps + 1) * (arcSteps + 1);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  geom.computeTangents();
  return geom;
}

/**
 * Generates an aerodynamic lofted canopy / upper greenhouse shell whose base
 * contour aligns cleanly with the forward hull shoulders.
 */
function createLoftedCanopyGeometry(
  stations: HullStation[],
  radialSegments = 24,
): THREE.BufferGeometry {
  const sub = interpolateStations(stations, 2);
  const ringCount = sub.length;
  const cols = radialSegments + 1;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < ringCount; i++) {
    const s = sub[i];
    const vCoord = i / (ringCount - 1);
    for (let j = 0; j < cols; j++) {
      const uCoord = j / radialSegments;
      // Sweep upper arch from starboard sill (-0.12 rad) over crown to port sill (PI + 0.12 rad)
      const theta = THREE.MathUtils.lerp(-0.14, Math.PI + 0.14, uCoord);
      const { x, y } = evalSuperellipsePoint(s, theta);
      positions.push(x, y, s.z);
      uvs.push(uCoord, vCoord);
    }
  }

  for (let i = 0; i < ringCount - 1; i++) {
    for (let j = 0; j < radialSegments; j++) {
      const a = i * cols + j;
      const b = (i + 1) * cols + j;
      const c = (i + 1) * cols + (j + 1);
      const d = i * cols + (j + 1);
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Creates a cambered, tapered, swept airfoil wing or stabilizer centered along X.
 */
function createAirfoilWingGeometry(
  halfSpan: number,
  rootChord: number,
  tipChord: number,
  sweepZ: number,
  thicknessRatio = 0.14,
  dihedralY = 0,
): THREE.BufferGeometry {
  const spanSegments = 10;
  const chordSegments = 24;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const profileSample = (u: number): { cz: number; cy: number } => {
    // Closed airfoil cross-section around perimeter u in [0..1]
    // Top surface u: 0 -> 0.5 (LE to TE), Bottom surface u: 0.5 -> 1 (TE to LE)
    const isTop = u <= 0.5;
    const t = isTop ? u * 2 : (1 - u) * 2; // 0 = leading edge (+Z), 1 = trailing edge (-Z)
    // NACA-style symmetric/semi-cambered thickness distribution
    const halfT =
      5 *
      (0.2969 * Math.sqrt(Math.max(0, t)) -
        0.126 * t -
        0.3516 * t * t +
        0.2843 * t * t * t -
        0.1036 * t * t * t * t);
    const camber = 0.025 * Math.sin(Math.PI * t);
    const cy = isTop ? halfT + camber : -halfT * 0.78 + camber;
    const cz = 0.5 - t; // +0.5 leading edge, -0.5 trailing edge
    return { cz, cy };
  };

  const cols = chordSegments + 1;
  // Build full symmetric wing from -halfSpan to +halfSpan
  const totalSpanRings = spanSegments * 2;
  for (let i = 0; i <= totalSpanRings; i++) {
    const s = (i / totalSpanRings) * 2 - 1; // -1 .. +1
    const absS = Math.abs(s);
    const chord = THREE.MathUtils.lerp(rootChord, tipChord, absS);
    // Smooth tip rounding on the outermost 4%
    const tipPinch = absS > 0.96 ? Math.sqrt(Math.max(0.05, 1 - Math.pow((absS - 0.96) / 0.04, 2))) : 1;
    const x = s * halfSpan;
    const zOffset = -absS * sweepZ;
    const yOffset = absS * dihedralY;

    for (let j = 0; j <= chordSegments; j++) {
      const u = j / chordSegments;
      const { cz, cy } = profileSample(u);
      positions.push(x, yOffset + cy * chord * thicknessRatio * tipPinch, zOffset + cz * chord);
      uvs.push((s + 1) * 0.5, u);
    }
  }

  for (let i = 0; i < totalSpanRings; i++) {
    for (let j = 0; j < chordSegments; j++) {
      const a = i * cols + j;
      const b = (i + 1) * cols + j;
      const c = (i + 1) * cols + (j + 1);
      const d = i * cols + (j + 1);
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  geom.computeTangents();
  return geom;
}

function getFuselageStations(style: FuselageStyle): HullStation[] {
  if (style === 'tactical-gunship') {
    // Sleek, narrow tandem-cockpit gunship with chined chin & streamlined tail transition
    return [
      { z: 4.48, rx: 0.015, ryTop: 0.015, ryBot: 0.015, yCenter: 0.88, power: 2.0 },
      { z: 4.18, rx: 0.22, ryTop: 0.14, ryBot: 0.14, yCenter: 0.89, power: 2.2 },
      { z: 3.65, rx: 0.39, ryTop: 0.21, ryBot: 0.24, yCenter: 0.93, power: 2.5 },
      { z: 2.95, rx: 0.49, ryTop: 0.22, ryBot: 0.31, yCenter: 0.96, power: 2.7, topPower: 2.2 },
      { z: 2.05, rx: 0.54, ryTop: 0.25, ryBot: 0.36, yCenter: 1.0, power: 2.8, topPower: 2.3 },
      { z: 1.15, rx: 0.58, ryTop: 0.34, ryBot: 0.39, yCenter: 1.08, power: 2.9, topPower: 2.4 },
      { z: 0.2, rx: 0.6, ryTop: 0.62, ryBot: 0.41, yCenter: 1.16, power: 2.8, topPower: 2.3 },
      { z: -0.95, rx: 0.55, ryTop: 0.58, ryBot: 0.37, yCenter: 1.18, power: 2.5 },
      { z: -1.75, rx: 0.41, ryTop: 0.44, ryBot: 0.3, yCenter: 1.26, power: 2.2 },
      { z: -2.35, rx: 0.31, ryTop: 0.33, ryBot: 0.27, yCenter: 1.42, power: 2.0 },
    ];
  }

  if (style === 'heavy-utility') {
    // Muscular Black Hawk / S-70 profile: broad flat belly, angled nose cheeks, low slung cabin
    return [
      { z: 4.28, rx: 0.015, ryTop: 0.015, ryBot: 0.015, yCenter: 0.92, power: 2.0 },
      { z: 3.98, rx: 0.38, ryTop: 0.18, ryBot: 0.21, yCenter: 0.93, power: 2.4 },
      { z: 3.42, rx: 0.72, ryTop: 0.21, ryBot: 0.32, yCenter: 0.94, power: 2.7, topPower: 2.2 },
      { z: 2.55, rx: 0.94, ryTop: 0.22, ryBot: 0.4, yCenter: 0.95, power: 3.2, topPower: 2.4 },
      { z: 1.55, rx: 1.02, ryTop: 0.28, ryBot: 0.44, yCenter: 0.99, power: 3.5, topPower: 2.6 },
      { z: 0.45, rx: 1.04, ryTop: 0.64, ryBot: 0.45, yCenter: 1.12, power: 3.5, topPower: 2.7 },
      { z: -0.75, rx: 1.0, ryTop: 0.68, ryBot: 0.43, yCenter: 1.16, power: 3.3, topPower: 2.6 },
      { z: -1.55, rx: 0.84, ryTop: 0.56, ryBot: 0.37, yCenter: 1.22, power: 2.8 },
      { z: -2.15, rx: 0.54, ryTop: 0.44, ryBot: 0.3, yCenter: 1.34, power: 2.3 },
      { z: -2.55, rx: 0.34, ryTop: 0.33, ryBot: 0.27, yCenter: 1.45, power: 2.0 },
    ];
  }

  // rescue-aerodynamic (Airbus H135 / Bell 429 teardrop profile)
  return [
    { z: 4.12, rx: 0.015, ryTop: 0.015, ryBot: 0.015, yCenter: 0.9, power: 2.0 },
    { z: 3.82, rx: 0.38, ryTop: 0.19, ryBot: 0.22, yCenter: 0.91, power: 2.2 },
    { z: 3.22, rx: 0.72, ryTop: 0.21, ryBot: 0.32, yCenter: 0.94, power: 2.5, topPower: 2.1 },
    { z: 2.32, rx: 0.9, ryTop: 0.23, ryBot: 0.4, yCenter: 0.98, power: 2.8, topPower: 2.2 },
    { z: 1.25, rx: 0.95, ryTop: 0.34, ryBot: 0.44, yCenter: 1.04, power: 2.9, topPower: 2.3 },
    { z: 0.15, rx: 0.95, ryTop: 0.68, ryBot: 0.44, yCenter: 1.18, power: 2.8, topPower: 2.4 },
    { z: -0.95, rx: 0.86, ryTop: 0.64, ryBot: 0.39, yCenter: 1.22, power: 2.5 },
    { z: -1.75, rx: 0.58, ryTop: 0.46, ryBot: 0.29, yCenter: 1.32, power: 2.2 },
    { z: -2.32, rx: 0.34, ryTop: 0.33, ryBot: 0.26, yCenter: 1.45, power: 2.0 },
  ];
}

function createRotorBladeGeometry(length: number, chord: number): THREE.BufferGeometry {
  // Lofted composite rotor blade with root cuff neck, cambered airfoil, pitch washout,
  // and swept parabolic tip planform
  const spanSteps = 18;
  const chordSteps = 22;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const cols = chordSteps + 1;
  for (let i = 0; i <= spanSteps; i++) {
    const s = i / spanSteps; // 0 = root grip, 1 = swept tip
    const x = s * length;

    // Root neck narrows smoothly; outer tip sweeps aft & tapers
    const rootRamp = THREE.MathUtils.smoothstep(s, 0.0, 0.1);
    const tipTaper = 1 - THREE.MathUtils.smoothstep(s, 0.86, 1.0) * 0.48;
    const localChord = chord * THREE.MathUtils.lerp(0.42, 1.0, rootRamp) * tipTaper;
    const sweepBack = THREE.MathUtils.smoothstep(s, 0.82, 1.0) * chord * 0.58;
    const tipDroop = -THREE.MathUtils.smoothstep(s, 0.9, 1.0) * 0.035;
    const twist = (1 - s) * 0.12; // washout twist

    for (let j = 0; j <= chordSteps; j++) {
      const u = j / chordSteps;
      const isTop = u <= 0.5;
      const t = isTop ? u * 2 : (1 - u) * 2;
      const halfT =
        5 *
        0.11 *
        (0.2969 * Math.sqrt(Math.max(0, t)) -
          0.126 * t -
          0.3516 * t * t +
          0.2843 * t * t * t -
          0.1036 * t * t * t * t);
      const camber = 0.016 * Math.sin(Math.PI * t);
      const thicknessFactor = s > 0.95 ? 0.55 : 1.0;

      const rawY = (isTop ? halfT + camber : -halfT * 0.72 + camber) * localChord * thicknessFactor;
      const rawZ = (0.45 - t) * localChord - sweepBack;

      const ny = rawY * Math.cos(twist) - rawZ * Math.sin(twist) + tipDroop;
      const nz = rawY * Math.sin(twist) + rawZ * Math.cos(twist);

      positions.push(x, ny, nz);
      uvs.push(s, u);
    }
  }

  for (let i = 0; i < spanSteps; i++) {
    for (let j = 0; j < chordSteps; j++) {
      const a = i * cols + j;
      const b = (i + 1) * cols + j;
      const c = (i + 1) * cols + (j + 1);
      const d = i * cols + (j + 1);
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createRegistrationPlateTexture(code: string, bgColor: string, textColor: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, 256, 64);
  ctx.fillStyle = textColor;
  ctx.font = '700 38px "Barlow Condensed", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(code.toUpperCase() || 'HF-014', 128, 34);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createHelicopterRig(
  initialConfig: HelicopterConfig,
  textures: ProceduralTextureSet,
  isSoftwareGl: boolean,
): HelicopterRig {
  const root = new THREE.Group();
  const airframeGroup = new THREE.Group();
  const fuselageGroup = new THREE.Group();
  const cowlingGroup = new THREE.Group();
  const interiorGroup = new THREE.Group();
  const tailGroup = new THREE.Group();
  const gearGroup = new THREE.Group();
  const mainRotorAssembly = new THREE.Group();
  const mainRotorSpinGroup = new THREE.Group();
  const tailRotorSpinGroup = new THREE.Group();
  const equipmentGroup = new THREE.Group();
  const leftFrontDoor = new THREE.Group();
  const rightFrontDoor = new THREE.Group();
  const leftCabinDoor = new THREE.Group();
  const rightCabinDoor = new THREE.Group();

  airframeGroup.add(
    fuselageGroup,
    cowlingGroup,
    interiorGroup,
    tailGroup,
    gearGroup,
    mainRotorAssembly,
    equipmentGroup,
    leftFrontDoor,
    rightFrontDoor,
    leftCabinDoor,
    rightCabinDoor,
  );
  root.add(airframeGroup);

  const disposableGeometries: THREE.BufferGeometry[] = [];
  const disposableMaterials: THREE.Material[] = [];
  const disposableTextures: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposableGeometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposableMaterials.push(m);
    return m;
  };

  let mainRotorBlades: THREE.Mesh[] = [];
  let mainBlurDisc!: THREE.Mesh;
  let tailBlurDisc: THREE.Mesh | null = null;
  let strobeMesh!: THREE.Mesh;
  let strobeMat!: THREE.MeshStandardMaterial;
  let searchlightBeam: THREE.Mesh | null = null;

  let doorOpenAlpha = initialConfig.doorsOpen ? 1 : 0;
  let rotorAngle = 0;
  let tailRotorAngle = 0;
  let spreadAlpha = initialConfig.rotorSpread;

  const clearDynamicChildren = () => {
    const groups = [
      fuselageGroup,
      cowlingGroup,
      interiorGroup,
      tailGroup,
      gearGroup,
      mainRotorAssembly,
      equipmentGroup,
      leftFrontDoor,
      rightFrontDoor,
      leftCabinDoor,
      rightCabinDoor,
    ];
    for (const g of groups) {
      while (g.children.length > 0) {
        g.remove(g.children[0]);
      }
    }
    while (mainRotorSpinGroup.children.length > 0) {
      mainRotorSpinGroup.remove(mainRotorSpinGroup.children[0]);
    }
    while (tailRotorSpinGroup.children.length > 0) {
      tailRotorSpinGroup.remove(tailRotorSpinGroup.children[0]);
    }
    disposableGeometries.forEach((g) => g.dispose());
    disposableMaterials.forEach((m) => m.dispose());
    disposableTextures.forEach((t) => t.dispose());
    disposableGeometries.length = 0;
    disposableMaterials.length = 0;
    disposableTextures.length = 0;
    mainRotorBlades = [];
    tailBlurDisc = null;
    searchlightBeam = null;
  };

  const buildMaterials = (cfg: HelicopterConfig) => {
    const isMatte = cfg.finish === 'matte';
    const isMetallic = cfg.finish === 'metallic';

    const primaryMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(cfg.primaryColor),
        map: textures.fuselageDetailMap,
        normalMap: textures.fuselageNormalMap,
        normalScale: new THREE.Vector2(0.55, 0.55),
        roughnessMap: textures.fuselageRoughnessMap,
        metalnessMap: isMetallic ? textures.fuselageMetalnessMap : null,
        roughness: isMatte ? 0.66 : isMetallic ? 0.24 : 0.2,
        metalness: isMetallic ? 0.88 : isMatte ? 0.18 : 0.36,
        clearcoat: isMatte ? 0.04 : 1.0,
        clearcoatRoughness: isMatte ? 0.75 : 0.08,
        iridescence: isMetallic ? 0.18 : 0.0,
        iridescenceIOR: 1.32,
        envMapIntensity: isMetallic ? 1.45 : isMatte ? 0.55 : 1.15,
      }),
    );

    if (isMetallic) {
      primaryMat.customProgramCacheKey = () => 'heli-metallic-flake-v1';
      primaryMat.onBeforeCompile = (shader) => {
        shader.vertexShader =
          `
          varying vec3 vObjPos;
          ` +
          shader.vertexShader.replace(
            '#include <begin_vertex>',
            `
            #include <begin_vertex>
            vObjPos = position;
            `,
          );

        shader.fragmentShader =
          `
          varying vec3 vObjPos;
          float flakeHash(vec3 p) {
            p = fract(p * 0.3183099 + 0.1);
            p *= 17.0;
            return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
          }
          ` +
          shader.fragmentShader.replace(
            '#include <color_fragment>',
            `
            #include <color_fragment>
            // Fine aerospace metallic-flake micro-shimmer
            float flake = flakeHash(floor(vObjPos * 95.0));
            float sparkle = smoothstep(0.78, 1.0, flake) * 0.16;
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.32 + vec3(0.05), sparkle);
            `,
          );
      };
    }

    const accentMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(cfg.accentColor),
        normalMap: textures.fuselageNormalMap,
        normalScale: new THREE.Vector2(0.35, 0.35),
        roughness: isMatte ? 0.58 : 0.24,
        metalness: isMetallic ? 0.72 : 0.42,
        clearcoat: isMatte ? 0.08 : 0.85,
        clearcoatRoughness: 0.12,
        envMapIntensity: 1.25,
      }),
    );

    const trimMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: new THREE.Color(cfg.trimColor),
        roughness: 0.28,
        metalness: 0.62,
      }),
    );

    const darkAlloyMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x1b2028,
        roughness: 0.44,
        metalness: 0.76,
      }),
    );

    // Dedicated Matte Finish Material for Landing Gear Skids, Struts & Hubs
    const landingGearMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0x1f2329,
        normalMap: textures.matteGearNormalMap,
        normalScale: new THREE.Vector2(0.4, 0.4),
        roughnessMap: textures.matteGearRoughnessMap,
        roughness: 0.92,
        metalness: 0.08,
        clearcoat: 0.0,
        specularIntensity: 0.12,
        envMapIntensity: 0.25,
      }),
    );

    const brushedTitaniumMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0x9aa4b2,
        roughness: 0.2,
        metalness: 0.94,
        anisotropy: 0.75,
        envMapIntensity: 1.35,
      }),
    );

    const exhaustHeatMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x4b4640,
        roughness: 0.35,
        metalness: 0.88,
      }),
    );

    const rubberMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x15171b,
        bumpMap: textures.tireTreadBumpMap,
        bumpScale: 0.025,
        roughness: 0.95,
        metalness: 0.0,
        envMapIntensity: 0.15,
      }),
    );

    // Optical Transparent Cockpit Glass with Fresnel Aviation Glaze Shader
    const canopyGlassMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: 0xd9ecff,
        roughness: 0.04,
        metalness: 0.06,
        transparent: true,
        opacity: isSoftwareGl ? 0.32 : 0.34,
        ior: 1.52,
        reflectivity: 0.96,
        clearcoat: 1.0,
        clearcoatRoughness: 0.03,
        envMapIntensity: 1.75,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    canopyGlassMat.customProgramCacheKey = () => 'heli-canopy-glass-v1';
    canopyGlassMat.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <dithering_fragment>',
        `
        vec3 glassViewDir = normalize(vViewPosition);
        float glassFresnel = pow(1.0 - abs(dot(normal, glassViewDir)), 2.6);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.68, 0.88, 1.0), glassFresnel * 0.45);
        gl_FragColor.a = clamp(gl_FragColor.a + glassFresnel * 0.36, 0.22, 0.82);
        #include <dithering_fragment>
        `,
      );
    };

    const interiorSeatMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x262b33,
        roughness: 0.84,
        metalness: 0.05,
      }),
    );

    const mfdMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: textures.cockpitMfdMap,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: textures.cockpitMfdMap,
        emissiveIntensity: 0.95,
        roughness: 0.22,
      }),
    );

    const bladeMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: textures.rotorBladeMap,
        roughness: 0.38,
        metalness: 0.32,
      }),
    );

    return {
      primaryMat,
      accentMat,
      trimMat,
      darkAlloyMat,
      landingGearMat,
      brushedTitaniumMat,
      exhaustHeatMat,
      rubberMat,
      canopyGlassMat,
      interiorSeatMat,
      mfdMat,
      bladeMat,
    };
  };

  const buildFuselageAndCanopy = (
    cfg: HelicopterConfig,
    mats: ReturnType<typeof buildMaterials>,
  ) => {
    const stations = getFuselageStations(cfg.fuselage);
    const hullGeo = trackGeo(createLoftedHullGeometry(stations, 36, 2));
    const hullMesh = new THREE.Mesh(hullGeo, mats.primaryMat);
    hullMesh.castShadow = true;
    hullMesh.receiveShadow = true;
    fuselageGroup.add(hullMesh);

    const isGunship = cfg.fuselage === 'tactical-gunship';
    const isUtility = cfg.fuselage === 'heavy-utility';
    const cabinHalfW = isGunship ? 0.56 : isUtility ? 1.02 : 0.93;

    // Sculpted side avionics / cheek sponsons for authentic lower fuselage silhouette
    for (const side of [-1, 1]) {
      const sponsonStations: HullStation[] = isGunship
        ? [
            { z: 3.1, rx: 0.02, ryTop: 0.02, ryBot: 0.02, yCenter: 0.86, power: 2.0 },
            { z: 2.35, rx: 0.16, ryTop: 0.12, ryBot: 0.11, yCenter: 0.88, power: 2.6 },
            { z: 0.75, rx: 0.18, ryTop: 0.14, ryBot: 0.12, yCenter: 0.91, power: 2.8 },
            { z: -0.75, rx: 0.14, ryTop: 0.11, ryBot: 0.1, yCenter: 0.94, power: 2.5 },
            { z: -1.45, rx: 0.02, ryTop: 0.02, ryBot: 0.02, yCenter: 0.98, power: 2.0 },
          ]
        : [
            { z: 2.75, rx: 0.02, ryTop: 0.02, ryBot: 0.02, yCenter: 0.82, power: 2.0 },
            { z: 1.95, rx: 0.12, ryTop: 0.11, ryBot: 0.09, yCenter: 0.84, power: 2.4 },
            { z: -0.15, rx: 0.13, ryTop: 0.11, ryBot: 0.1, yCenter: 0.86, power: 2.4 },
            { z: -1.25, rx: 0.02, ryTop: 0.02, ryBot: 0.02, yCenter: 0.92, power: 2.0 },
          ];
      const sponsonGeo = trackGeo(createLoftedHullGeometry(sponsonStations, 16, 2));
      const sponson = new THREE.Mesh(sponsonGeo, mats.primaryMat);
      sponson.position.set(side * (cabinHalfW * 0.92), 0, 0);
      sponson.castShadow = true;
      sponson.receiveShadow = true;
      fuselageGroup.add(sponson);
    }

    // Hull-conforming accent livery cheatline & trim pin-stripe (follows exact hull curvature)
    const stripeMat = trackMat(mats.accentMat.clone());
    stripeMat.polygonOffset = true;
    stripeMat.polygonOffsetFactor = -2;
    stripeMat.polygonOffsetUnits = -2;

    const stripeGeo = trackGeo(
      createHullBandGeometry(
        stations,
        isGunship ? -1.8 : -1.95,
        isGunship ? 3.85 : 3.55,
        -0.34,
        -0.08,
        0.008,
      ),
    );
    const stripeMesh = new THREE.Mesh(stripeGeo, stripeMat);
    fuselageGroup.add(stripeMesh);

    const trimMatOffset = trackMat(mats.trimMat.clone());
    trimMatOffset.polygonOffset = true;
    trimMatOffset.polygonOffsetFactor = -3;
    trimMatOffset.polygonOffsetUnits = -3;

    const trimLineGeo = trackGeo(
      createHullBandGeometry(
        stations,
        isGunship ? -1.75 : -1.85,
        isGunship ? 3.7 : 3.45,
        -0.06,
        0.02,
        0.01,
      ),
    );
    const trimLine = new THREE.Mesh(trimLineGeo, trimMatOffset);
    fuselageGroup.add(trimLine);

    // Sculpted aerodynamic greenhouse canopy seamlessly matching hull shoulders
    const canopyStations: HullStation[] = isGunship
      ? [
          { z: 3.72, rx: 0.34, ryTop: 0.14, ryBot: 0.05, yCenter: 1.1, power: 2.2 },
          { z: 3.02, rx: 0.46, ryTop: 0.42, ryBot: 0.06, yCenter: 1.15, power: 2.3 },
          { z: 2.25, rx: 0.51, ryTop: 0.58, ryBot: 0.06, yCenter: 1.2, power: 2.4 },
          { z: 1.48, rx: 0.53, ryTop: 0.62, ryBot: 0.06, yCenter: 1.26, power: 2.4 },
          { z: 0.85, rx: 0.48, ryTop: 0.54, ryBot: 0.06, yCenter: 1.32, power: 2.3 },
        ]
      : isUtility
        ? [
            { z: 3.68, rx: 0.52, ryTop: 0.14, ryBot: 0.05, yCenter: 1.1, power: 2.5 },
            { z: 3.12, rx: 0.8, ryTop: 0.46, ryBot: 0.06, yCenter: 1.14, power: 2.8 },
            { z: 2.45, rx: 0.94, ryTop: 0.64, ryBot: 0.06, yCenter: 1.17, power: 3.0 },
            { z: 1.62, rx: 0.98, ryTop: 0.68, ryBot: 0.06, yCenter: 1.24, power: 3.0 },
            { z: 1.12, rx: 0.96, ryTop: 0.62, ryBot: 0.06, yCenter: 1.3, power: 2.9 },
          ]
        : [
            { z: 3.62, rx: 0.48, ryTop: 0.15, ryBot: 0.05, yCenter: 1.09, power: 2.3 },
            { z: 3.02, rx: 0.74, ryTop: 0.48, ryBot: 0.06, yCenter: 1.12, power: 2.4 },
            { z: 2.28, rx: 0.88, ryTop: 0.66, ryBot: 0.06, yCenter: 1.17, power: 2.6 },
            { z: 1.45, rx: 0.91, ryTop: 0.69, ryBot: 0.06, yCenter: 1.24, power: 2.6 },
            { z: 0.95, rx: 0.89, ryTop: 0.62, ryBot: 0.06, yCenter: 1.29, power: 2.5 },
          ];

    const canopyGeo = trackGeo(createLoftedCanopyGeometry(canopyStations, 26));
    const canopyMesh = new THREE.Mesh(canopyGeo, mats.canopyGlassMat);
    canopyMesh.renderOrder = 5;
    fuselageGroup.add(canopyMesh);

    // Curved windshield center mullion & side structural A-pillars hugging the canopy profile
    const centerCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 1.22, canopyStations[0].z - 0.03),
      new THREE.Vector3(0, isGunship ? 1.54 : 1.59, canopyStations[1].z),
      new THREE.Vector3(0, isGunship ? 1.77 : 1.84, canopyStations[2].z),
      new THREE.Vector3(0, isGunship ? 1.88 : 1.94, canopyStations[3].z),
    ]);
    const centerPillar = new THREE.Mesh(
      trackGeo(new THREE.TubeGeometry(centerCurve, 18, 0.024, 8, false)),
      mats.darkAlloyMat,
    );
    centerPillar.castShadow = true;
    fuselageGroup.add(centerPillar);

    // Tandem cockpit divider arch for gunship, or overhead eyebrow collar for utility/rescue
    if (isGunship) {
      const midArchCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.48, 1.26, 2.15),
        new THREE.Vector3(-0.34, 1.66, 2.08),
        new THREE.Vector3(0, 1.79, 2.04),
        new THREE.Vector3(0.34, 1.66, 2.08),
        new THREE.Vector3(0.48, 1.26, 2.15),
      ]);
      fuselageGroup.add(
        new THREE.Mesh(
          trackGeo(new THREE.TubeGeometry(midArchCurve, 16, 0.026, 8, false)),
          mats.darkAlloyMat,
        ),
      );
    }

    for (const side of [-1, 1]) {
      const sillX = cabinHalfW * (isGunship ? 0.82 : 0.88);
      const aPillarCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * (sillX * 0.56), 1.18, canopyStations[0].z - 0.25),
        new THREE.Vector3(side * (sillX * 0.88), 1.5, canopyStations[1].z - 0.1),
        new THREE.Vector3(side * (sillX * 0.72), 1.79, canopyStations[2].z - 0.05),
        new THREE.Vector3(side * (sillX * 0.52), 1.91, canopyStations[3].z - 0.1),
      ]);
      const aPillar = new THREE.Mesh(
        trackGeo(new THREE.TubeGeometry(aPillarCurve, 16, 0.026, 8, false)),
        mats.darkAlloyMat,
      );
      aPillar.castShadow = true;
      fuselageGroup.add(aPillar);

      // Windshield wiper blade along lower brow
      const wiper = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.016, 0.34, 0.016)),
        mats.darkAlloyMat,
      );
      wiper.position.set(side * (cabinHalfW * 0.26), 1.38, canopyStations[0].z - 0.32);
      wiper.rotation.x = -0.82;
      wiper.rotation.z = side * 0.18;
      fuselageGroup.add(wiper);

      // Lower chin window (Image 1 & Image 3 visibility glazing)
      const chinWinGeo = trackGeo(new THREE.PlaneGeometry(0.42, 0.28));
      const chinWin = new THREE.Mesh(chinWinGeo, mats.canopyGlassMat);
      chinWin.position.set(side * (cabinHalfW * 0.44), 0.99, isGunship ? 3.55 : 3.4);
      chinWin.rotation.y = side * 0.44;
      chinWin.rotation.x = 0.54;
      chinWin.renderOrder = 5;
      fuselageGroup.add(chinWin);

      // Side fuselage rear cabin window frame + tinted flush glass (aft of sliding door)
      if (!isGunship) {
        const rearWinFrame = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.04, 0.4, 0.64)),
          mats.darkAlloyMat,
        );
        rearWinFrame.position.set(side * (cabinHalfW * 0.91), 1.34, -0.58);
        const rearWinGlass = new THREE.Mesh(
          trackGeo(new THREE.PlaneGeometry(0.56, 0.32)),
          mats.canopyGlassMat,
        );
        rearWinGlass.position.set(side * (cabinHalfW * 0.935), 1.34, -0.58);
        rearWinGlass.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
        rearWinGlass.renderOrder = 5;
        fuselageGroup.add(rearWinFrame, rearWinGlass);
      }
    }

    // Cockpit roof eyebrow fairing blending smoothly from windshield top into engine cowling
    const roofStations: HullStation[] = isGunship
      ? [
          { z: 1.75, rx: 0.28, ryTop: 0.08, ryBot: 0.05, yCenter: 1.84, power: 2.3 },
          { z: 1.1, rx: 0.48, ryTop: 0.14, ryBot: 0.08, yCenter: 1.86, power: 2.4 },
          { z: 0.35, rx: 0.56, ryTop: 0.18, ryBot: 0.1, yCenter: 1.82, power: 2.4 },
        ]
      : [
          { z: 1.65, rx: 0.52, ryTop: 0.08, ryBot: 0.05, yCenter: 1.88, power: 2.6 },
          { z: 1.05, rx: 0.78, ryTop: 0.14, ryBot: 0.08, yCenter: 1.9, power: 2.8 },
          { z: 0.35, rx: 0.84, ryTop: 0.18, ryBot: 0.1, yCenter: 1.86, power: 2.7 },
        ];
    const roofFairing = new THREE.Mesh(
      trackGeo(createLoftedHullGeometry(roofStations, 24, 2)),
      mats.primaryMat,
    );
    roofFairing.castShadow = true;
    fuselageGroup.add(roofFairing);

    const bulkhead = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(cabinHalfW * 1.42, 0.72, 0.08)),
      mats.interiorSeatMat,
    );
    bulkhead.position.set(0, 1.22, 0.78);
    interiorGroup.add(bulkhead);

    // Sculpted Lofted Dorsal Twin-Engine Cowling & Transmission Spine (cowlingGroup)
    const cowlSpineStations: HullStation[] = isGunship
      ? [
          { z: 1.15, rx: 0.22, ryTop: 0.12, ryBot: 0.12, yCenter: 1.9, power: 2.2 },
          { z: 0.65, rx: 0.42, ryTop: 0.32, ryBot: 0.18, yCenter: 2.02, power: 2.4 },
          { z: 0.05, rx: 0.46, ryTop: 0.42, ryBot: 0.2, yCenter: 2.04, power: 2.4 },
          { z: -0.95, rx: 0.4, ryTop: 0.32, ryBot: 0.18, yCenter: 2.02, power: 2.3 },
          { z: -1.75, rx: 0.28, ryTop: 0.2, ryBot: 0.14, yCenter: 1.92, power: 2.1 },
          { z: -2.4, rx: 0.12, ryTop: 0.11, ryBot: 0.1, yCenter: 1.72, power: 2.0 },
        ]
      : [
          { z: 1.22, rx: 0.34, ryTop: 0.14, ryBot: 0.12, yCenter: 1.94, power: 2.3 },
          { z: 0.68, rx: 0.58, ryTop: 0.34, ryBot: 0.2, yCenter: 2.04, power: 2.5 },
          { z: 0.05, rx: 0.62, ryTop: 0.42, ryBot: 0.22, yCenter: 2.06, power: 2.5 },
          { z: -0.95, rx: 0.54, ryTop: 0.34, ryBot: 0.2, yCenter: 2.02, power: 2.4 },
          { z: -1.75, rx: 0.36, ryTop: 0.22, ryBot: 0.15, yCenter: 1.9, power: 2.2 },
          { z: -2.42, rx: 0.14, ryTop: 0.12, ryBot: 0.1, yCenter: 1.7, power: 2.0 },
        ];
    const cowlingBody = new THREE.Mesh(
      trackGeo(createLoftedHullGeometry(cowlSpineStations, 28, 2)),
      mats.primaryMat,
    );
    cowlingBody.castShadow = true;
    cowlingBody.receiveShadow = true;
    cowlingGroup.add(cowlingBody);

    // Aerodynamic teardrop rotor-mast collar fairing
    const collarStations: HullStation[] = [
      { z: 0.68, rx: 0.18, ryTop: 0.14, ryBot: 0.08, yCenter: 2.34, power: 2.2 },
      { z: 0.15, rx: 0.42, ryTop: 0.24, ryBot: 0.12, yCenter: 2.36, power: 2.3 },
      { z: -0.42, rx: 0.34, ryTop: 0.18, ryBot: 0.1, yCenter: 2.32, power: 2.2 },
      { z: -0.92, rx: 0.1, ryTop: 0.07, ryBot: 0.05, yCenter: 2.26, power: 2.0 },
    ];
    const doghouse = new THREE.Mesh(
      trackGeo(createLoftedHullGeometry(collarStations, 22, 2)),
      mats.accentMat,
    );
    doghouse.castShadow = true;
    cowlingGroup.add(doghouse);

    // Sculpted side turbine nacelles, bellmouth intakes, compressor cones & canted exhaust shrouds
    const nacelleOffsetX = isGunship ? 0.36 : 0.48;
    const bellmouthProfile = [
      new THREE.Vector2(0.15, -0.08),
      new THREE.Vector2(0.175, -0.02),
      new THREE.Vector2(0.215, 0.02),
      new THREE.Vector2(0.23, 0.08),
      new THREE.Vector2(0.21, 0.14),
    ];
    const bellmouthGeo = trackGeo(new THREE.LatheGeometry(bellmouthProfile, 22));
    bellmouthGeo.rotateX(Math.PI / 2);

    for (const side of [-1, 1]) {
      const nacelleStations: HullStation[] = [
        { z: 0.72, rx: 0.21, ryTop: 0.21, ryBot: 0.2, yCenter: 2.05, power: 2.2 },
        { z: 0.1, rx: 0.26, ryTop: 0.25, ryBot: 0.23, yCenter: 2.06, power: 2.4 },
        { z: -0.82, rx: 0.25, ryTop: 0.23, ryBot: 0.21, yCenter: 2.05, power: 2.3 },
        { z: -1.42, rx: 0.19, ryTop: 0.18, ryBot: 0.17, yCenter: 2.04, power: 2.1 },
      ];
      const nacelle = new THREE.Mesh(
        trackGeo(createLoftedHullGeometry(nacelleStations, 22, 2)),
        mats.primaryMat,
      );
      nacelle.position.x = side * nacelleOffsetX;
      nacelle.castShadow = true;
      nacelle.receiveShadow = true;
      cowlingGroup.add(nacelle);

      // Rolled titanium intake bellmouth lip
      const intakeLip = new THREE.Mesh(bellmouthGeo, mats.brushedTitaniumMat);
      intakeLip.position.set(side * nacelleOffsetX, 2.05, 0.74);
      cowlingGroup.add(intakeLip);

      // Recessed dark compressor bay + central turbine spinner bullet
      const intakeVoid = new THREE.Mesh(
        trackGeo(new THREE.CircleGeometry(0.165, 18)),
        mats.rubberMat,
      );
      intakeVoid.position.set(side * nacelleOffsetX, 2.05, 0.72);
      cowlingGroup.add(intakeVoid);

      const spinner = new THREE.Mesh(
        trackGeo(new THREE.ConeGeometry(0.065, 0.16, 14)),
        mats.brushedTitaniumMat,
      );
      spinner.rotation.x = Math.PI / 2;
      spinner.position.set(side * nacelleOffsetX, 2.05, 0.76);
      cowlingGroup.add(spinner);

      // Aft outward-canted IR-suppressor exhaust shroud + inner heat pipe
      const exhaustOuter = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.15, 0.19, 0.56, 18, 1, true)),
        mats.exhaustHeatMat,
      );
      exhaustOuter.rotation.x = Math.PI / 2 + 0.1;
      exhaustOuter.rotation.z = side * -0.22;
      exhaustOuter.position.set(side * (nacelleOffsetX + 0.06), 2.05, -1.6);
      cowlingGroup.add(exhaustOuter);

      const exhaustCore = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.105, 0.135, 0.5, 16)),
        mats.rubberMat,
      );
      exhaustCore.rotation.x = Math.PI / 2 + 0.1;
      exhaustCore.rotation.z = side * -0.22;
      exhaustCore.position.set(side * (nacelleOffsetX + 0.06), 2.05, -1.58);
      cowlingGroup.add(exhaustCore);

      // Louvered turbine heat-exchanger grille
      const vent = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.03, 0.14, 0.42)),
        mats.darkAlloyMat,
      );
      vent.position.set(side * (nacelleOffsetX + 0.24), 2.06, -0.35);
      cowlingGroup.add(vent);
    }

    // Dorsal VHF/UHF blade antennas & forward nose pitot probes
    const vhfFinShape = new THREE.Shape();
    vhfFinShape.moveTo(0, 0);
    vhfFinShape.lineTo(0.18, 0);
    vhfFinShape.lineTo(0.28, 0.22);
    vhfFinShape.lineTo(0.15, 0.22);
    vhfFinShape.closePath();
    const vhfGeo = trackGeo(new THREE.ExtrudeGeometry(vhfFinShape, { depth: 0.016, bevelEnabled: false }));
    vhfGeo.translate(0, 0, -0.008);
    vhfGeo.rotateY(Math.PI / 2);
    const dorsalAntenna = new THREE.Mesh(vhfGeo, mats.darkAlloyMat);
    dorsalAntenna.position.set(0, 2.1, -1.85);
    cowlingGroup.add(dorsalAntenna);

    for (const side of [-1, 1]) {
      const pitot = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.009, 0.012, 0.34, 8)),
        mats.brushedTitaniumMat,
      );
      pitot.rotation.x = Math.PI / 2;
      pitot.position.set(side * (isGunship ? 0.28 : 0.44), 1.12, isGunship ? 3.92 : 3.74);
      fuselageGroup.add(pitot);
    }

    // Cockpit & Cabin Interior (seats, MFD console, cyclic sticks, deck)
    const floorGeo = trackGeo(new THREE.BoxGeometry(cabinHalfW * 1.55, 0.08, 3.2));
    const floor = new THREE.Mesh(floorGeo, mats.darkAlloyMat);
    floor.position.set(0, 0.78, 1.15);
    interiorGroup.add(floor);

    // Dashboard & glowing MFD console
    const dashGeo = trackGeo(new THREE.BoxGeometry(isGunship ? 0.68 : 1.08, 0.34, 0.45));
    const dash = new THREE.Mesh(dashGeo, mats.darkAlloyMat);
    dash.position.set(0, 1.18, isGunship ? 2.52 : 2.68);
    interiorGroup.add(dash);

    const mfdGeo = trackGeo(new THREE.PlaneGeometry(isGunship ? 0.56 : 0.92, 0.24));
    const mfd = new THREE.Mesh(mfdGeo, mats.mfdMat);
    mfd.position.set(0, 1.24, isGunship ? 2.28 : 2.44);
    mfd.rotation.y = Math.PI;
    mfd.rotation.x = -0.22;
    interiorGroup.add(mfd);

    // Pilot & Co-pilot seats (tandem for gunship, side-by-side for rescue/utility)
    const seatPositions: [number, number, number][] = isGunship
      ? [
          [0, 0.92, 1.98],
          [0, 1.06, 1.05],
        ]
      : [
          [-0.36, 0.92, 1.95],
          [0.36, 0.92, 1.95],
          [-0.38, 0.92, 0.45],
          [0.38, 0.92, 0.45],
        ];

    for (const [sx, sy, sz] of seatPositions) {
      const seatBase = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.38, 0.12, 0.42)),
        mats.interiorSeatMat,
      );
      seatBase.position.set(sx, sy, sz);
      const seatBack = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.36, 0.62, 0.1)),
        mats.interiorSeatMat,
      );
      seatBack.position.set(sx, sy + 0.32, sz - 0.18);
      seatBack.rotation.x = -0.14;
      const cyclicStick = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.015, 0.018, 0.36, 8)),
        mats.darkAlloyMat,
      );
      cyclicStick.position.set(sx, sy + 0.18, sz + 0.26);
      cyclicStick.rotation.x = -0.25;
      interiorGroup.add(seatBase, seatBack, cyclicStick);
    }

    // Contoured Cockpit & Cabin Doors with molded window apertures
    if (!isGunship) {
      // Sculpted hollow door frame helper (2D in XY: X = Z span, Y = vertical height)
      const createDoorFrameGeo = (len: number, height: number, winLen: number, winH: number) => {
        const outer = new THREE.Shape();
        const hw = len * 0.5;
        const hh = height * 0.5;
        const r = 0.08;
        outer.moveTo(-hw + r, -hh);
        outer.lineTo(hw - r, -hh);
        outer.quadraticCurveTo(hw, -hh, hw, -hh + r);
        outer.lineTo(hw, hh - r);
        outer.quadraticCurveTo(hw, hh, hw - r, hh);
        outer.lineTo(-hw + r, hh);
        outer.quadraticCurveTo(-hw, hh, -hw, hh - r);
        outer.lineTo(-hw, -hh + r);
        outer.quadraticCurveTo(-hw, -hh, -hw + r, -hh);

        const win = new THREE.Path();
        const whw = winLen * 0.5;
        const whh = winH * 0.5;
        const wr = 0.06;
        const wy = height * 0.16;
        win.moveTo(-whw + wr, wy - whh);
        win.lineTo(whw - wr, wy - whh);
        win.quadraticCurveTo(whw, wy - whh, whw, wy - whh + wr);
        win.lineTo(whw, wy + whh - wr);
        win.quadraticCurveTo(whw, wy + whh, whw - wr, wy + whh);
        win.lineTo(-whw + wr, wy + whh);
        win.quadraticCurveTo(-whw, wy + whh, -whw, wy + whh - wr);
        win.lineTo(-whw, wy - whh + wr);
        win.quadraticCurveTo(-whw, wy - whh, -whw + wr, wy - whh);
        outer.holes.push(win);

        const geo = new THREE.ExtrudeGeometry(outer, {
          depth: 0.048,
          bevelEnabled: true,
          bevelThickness: 0.014,
          bevelSize: 0.012,
          bevelSegments: 2,
        });
        geo.translate(0, 0, -0.024);
        geo.rotateY(Math.PI / 2);
        return geo;
      };

      const frontDoorFrameGeo = trackGeo(createDoorFrameGeo(0.92, 0.72, 0.74, 0.34));
      const cabinDoorFrameGeo = trackGeo(createDoorFrameGeo(1.08, 0.78, 0.78, 0.36));

      for (const side of [-1, 1]) {
        const frontPivot = side === -1 ? leftFrontDoor : rightFrontDoor;
        frontPivot.position.set(side * (cabinHalfW * 0.91), 1.18, 2.26);

        const doorPanel = new THREE.Mesh(frontDoorFrameGeo, mats.primaryMat);
        doorPanel.position.set(0, -0.06, -0.45);
        doorPanel.castShadow = true;

        const doorWindow = new THREE.Mesh(
          trackGeo(new THREE.PlaneGeometry(0.76, 0.36)),
          mats.canopyGlassMat,
        );
        doorWindow.position.set(side * 0.008, 0.06, -0.45);
        doorWindow.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
        doorWindow.renderOrder = 5;

        const handle = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.035, 0.036, 0.14)),
          mats.brushedTitaniumMat,
        );
        handle.position.set(side * 0.038, -0.14, -0.72);
        frontPivot.add(doorPanel, doorWindow, handle);

        // Rear sliding cabin doors (Image 1 rescue access)
        const cabinPivot = side === -1 ? leftCabinDoor : rightCabinDoor;
        cabinPivot.position.set(side * (cabinHalfW * 0.94), 1.2, 0.45);

        const cabinDoorMesh = new THREE.Mesh(cabinDoorFrameGeo, mats.primaryMat);
        cabinDoorMesh.castShadow = true;

        const cabinWin = new THREE.Mesh(
          trackGeo(new THREE.PlaneGeometry(0.8, 0.38)),
          mats.canopyGlassMat,
        );
        cabinWin.position.set(side * 0.008, 0.125, 0);
        cabinWin.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
        cabinWin.renderOrder = 5;

        const slideRail = new THREE.Mesh(
          trackGeo(new THREE.CylinderGeometry(0.012, 0.012, 1.35, 8)),
          mats.darkAlloyMat,
        );
        slideRail.rotation.x = Math.PI / 2;
        slideRail.position.set(side * (cabinHalfW * 0.95), 0.94, -0.08);
        fuselageGroup.add(slideRail);

        cabinPivot.add(cabinDoorMesh, cabinWin);
      }
    }

    // Navigation Position Lights (Red Port +X, Green Starboard -X) & Anti-Collision Strobe
    const portLight = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.042, 10, 10)),
      trackMat(
        new THREE.MeshStandardMaterial({
          color: 0xff2222,
          emissive: 0xff1111,
          emissiveIntensity: 2.2,
        }),
      ),
    );
    portLight.position.set(cabinHalfW * 1.0, 0.98, 1.35);
    fuselageGroup.add(portLight);

    const stbdLight = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.042, 10, 10)),
      trackMat(
        new THREE.MeshStandardMaterial({
          color: 0x22ff66,
          emissive: 0x11ee55,
          emissiveIntensity: 2.2,
        }),
      ),
    );
    stbdLight.position.set(-cabinHalfW * 1.0, 0.98, 1.35);
    fuselageGroup.add(stbdLight);

    strobeMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: 0xff4422,
        emissive: 0xff3300,
        emissiveIntensity: 2.4,
      }),
    );
    strobeMesh = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(0.052, 12, 12)), strobeMat);
    strobeMesh.position.set(0, 2.34, -1.35);
    cowlingGroup.add(strobeMesh);
  };

  const buildTail = (
    cfg: HelicopterConfig,
    mats: ReturnType<typeof buildMaterials>,
  ) => {
    const tailStyle: TailStyle = cfg.tail;

    // Smoothly lofted elliptical tail boom seamlessly continuing aft fuselage
    const boomStations: HullStation[] = [
      { z: -2.05, rx: 0.34, ryTop: 0.34, ryBot: 0.3, yCenter: 1.44, power: 2.1 },
      { z: -3.2, rx: 0.27, ryTop: 0.28, ryBot: 0.25, yCenter: 1.49, power: 2.0 },
      { z: -4.65, rx: 0.2, ryTop: 0.21, ryBot: 0.19, yCenter: 1.54, power: 2.0 },
      { z: -6.35, rx: 0.14, ryTop: 0.17, ryBot: 0.15, yCenter: 1.59, power: 2.0 },
    ];
    const boomMesh = new THREE.Mesh(
      trackGeo(createLoftedHullGeometry(boomStations, 24, 2)),
      mats.primaryMat,
    );
    boomMesh.castShadow = true;
    boomMesh.receiveShadow = true;
    tailGroup.add(boomMesh);

    // Dorsal tail-rotor drive-shaft spine fairing running along top of boom
    const spineStations: HullStation[] = [
      { z: -2.1, rx: 0.12, ryTop: 0.1, ryBot: 0.04, yCenter: 1.74, power: 2.2 },
      { z: -4.2, rx: 0.085, ryTop: 0.085, ryBot: 0.03, yCenter: 1.74, power: 2.2 },
      { z: -6.05, rx: 0.06, ryTop: 0.075, ryBot: 0.025, yCenter: 1.74, power: 2.2 },
    ];
    const spineMesh = new THREE.Mesh(
      trackGeo(createLoftedHullGeometry(spineStations, 16, 2)),
      mats.primaryMat,
    );
    spineMesh.castShadow = true;
    tailGroup.add(spineMesh);

    // Swept ventral fin & tail-strike stinger skid beneath aft boom
    const ventralShape = new THREE.Shape();
    ventralShape.moveTo(0, 0);
    ventralShape.lineTo(0.85, 0);
    ventralShape.lineTo(1.05, -0.34);
    ventralShape.lineTo(0.68, -0.36);
    ventralShape.closePath();
    const ventralGeo = trackGeo(
      new THREE.ExtrudeGeometry(ventralShape, {
        depth: 0.06,
        bevelEnabled: true,
        bevelThickness: 0.01,
        bevelSize: 0.01,
        bevelSegments: 2,
      }),
    );
    ventralGeo.translate(0, 0, -0.03);
    ventralGeo.rotateY(Math.PI / 2);
    const ventralFin = new THREE.Mesh(ventralGeo, mats.primaryMat);
    ventralFin.position.set(0, 1.46, -5.35);
    ventralFin.castShadow = true;
    tailGroup.add(ventralFin);

    // Hull-hugging registration code decal plate on both sides of the tail boom
    const regTex = createRegistrationPlateTexture(
      cfg.registrationCode,
      cfg.primaryColor,
      cfg.finish === 'matte' && cfg.primaryColor === '#1c2128' ? '#f5b800' : '#0f172a',
    );
    disposableTextures.push(regTex);
    const regMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: regTex,
        roughness: 0.45,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
    );
    for (const side of [-1, 1]) {
      const plate = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.88, 0.22)), regMat);
      plate.position.set(side * 0.235, 1.52, -3.7);
      plate.rotation.y = side > 0 ? Math.PI / 2 - 0.045 : -Math.PI / 2 + 0.045;
      tailGroup.add(plate);
    }

    if (tailStyle === 'fenestron-ducted') {
      // Signature Image 1 Fenestron Shrouded Ducted Tail Fin!
      const finShape = new THREE.Shape();
      // In 2D shape: X = -Z (aftward), Y = height
      finShape.moveTo(-0.4, -0.26);
      finShape.lineTo(0.88, -0.58);
      finShape.quadraticCurveTo(1.6, -0.22, 1.5, 0.48);
      finShape.lineTo(1.04, 1.78);
      finShape.quadraticCurveTo(0.82, 1.96, 0.56, 1.86);
      finShape.lineTo(0.12, 0.72);
      finShape.lineTo(-0.4, 0.22);
      finShape.closePath();

      // Circular Fenestron shroud duct cutout
      const hole = new THREE.Path();
      hole.absarc(0.72, 0.14, 0.54, 0, Math.PI * 2, true);
      finShape.holes.push(hole);

      const finGeo = trackGeo(
        new THREE.ExtrudeGeometry(finShape, {
          depth: 0.2,
          bevelEnabled: true,
          bevelThickness: 0.035,
          bevelSize: 0.025,
          bevelSegments: 3,
        }),
      );
      finGeo.translate(0, 0, -0.1);
      finGeo.rotateY(Math.PI / 2);

      const finMesh = new THREE.Mesh(finGeo, mats.primaryMat);
      finMesh.position.set(0, 1.52, -6.1);
      finMesh.castShadow = true;
      finMesh.receiveShadow = true;
      tailGroup.add(finMesh);

      // Inner dark metallic duct ring + contoured inlet lip
      const ductLinerGeo = trackGeo(new THREE.CylinderGeometry(0.54, 0.54, 0.26, 32, 1, true));
      ductLinerGeo.rotateZ(Math.PI / 2);
      const ductLiner = new THREE.Mesh(ductLinerGeo, mats.darkAlloyMat);
      ductLiner.position.set(0, 1.66, -6.82);
      tailGroup.add(ductLiner);

      // Stator struts holding the central fenestron hub
      for (let s = 0; s < 3; s++) {
        const angle = (s * Math.PI * 2) / 3 + 0.35;
        const strut = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.16, 0.036, 0.52)),
          mats.darkAlloyMat,
        );
        strut.position.set(
          -0.06,
          1.66 + Math.sin(angle) * 0.27,
          -6.82 + Math.cos(angle) * 0.27,
        );
        strut.rotation.x = -angle;
        tailGroup.add(strut);
      }

      // Fenestron 10-blade ducted fan with sculpted aerodynamic blades
      tailRotorSpinGroup.position.set(0.02, 1.66, -6.82);
      const hub = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.13, 0.13, 0.2, 18)),
        mats.brushedTitaniumMat,
      );
      hub.rotation.z = Math.PI / 2;
      tailRotorSpinGroup.add(hub);

      const fanBladeShape = new THREE.Shape();
      fanBladeShape.moveTo(-0.036, 0);
      fanBladeShape.quadraticCurveTo(-0.042, 0.19, -0.024, 0.37);
      fanBladeShape.lineTo(0.026, 0.37);
      fanBladeShape.quadraticCurveTo(0.038, 0.18, 0.034, 0);
      fanBladeShape.closePath();
      const fanBladeGeo = trackGeo(
        new THREE.ExtrudeGeometry(fanBladeShape, {
          depth: 0.016,
          bevelEnabled: true,
          bevelThickness: 0.004,
          bevelSize: 0.004,
          bevelSegments: 1,
        }),
      );
      fanBladeGeo.translate(0, 0, -0.008);
      fanBladeGeo.rotateY(Math.PI / 2);

      for (let b = 0; b < 10; b++) {
        const a = (b * Math.PI * 2) / 10;
        const bladePivot = new THREE.Group();
        bladePivot.rotation.x = a;
        const blade = new THREE.Mesh(fanBladeGeo, mats.accentMat);
        blade.position.y = 0.12;
        blade.rotation.y = 0.28;
        bladePivot.add(blade);
        tailRotorSpinGroup.add(bladePivot);
      }
      tailGroup.add(tailRotorSpinGroup);

      // Airfoil horizontal stabilizer + swept beveled vertical endplates
      const hStabGeo = trackGeo(createAirfoilWingGeometry(0.92, 0.46, 0.36, 0.08, 0.15, 0.02));
      const hStab = new THREE.Mesh(hStabGeo, mats.primaryMat);
      hStab.position.set(0, 1.56, -5.52);
      hStab.castShadow = true;
      tailGroup.add(hStab);

      const endplateShape = new THREE.Shape();
      endplateShape.moveTo(-0.22, -0.14);
      endplateShape.lineTo(0.24, -0.14);
      endplateShape.lineTo(0.32, 0.26);
      endplateShape.lineTo(-0.1, 0.26);
      endplateShape.closePath();
      const endplateGeo = trackGeo(
        new THREE.ExtrudeGeometry(endplateShape, {
          depth: 0.036,
          bevelEnabled: true,
          bevelThickness: 0.008,
          bevelSize: 0.008,
          bevelSegments: 2,
        }),
      );
      endplateGeo.translate(0, 0, -0.018);
      endplateGeo.rotateY(Math.PI / 2);
      for (const side of [-1, 1]) {
        const endplate = new THREE.Mesh(endplateGeo, mats.accentMat);
        endplate.position.set(side * 0.91, 1.62, -5.6);
        endplate.castShadow = true;
        tailGroup.add(endplate);
      }
    } else if (tailStyle === 'high-swept-rotor') {
      // Image 2 Gunship / Bell Swept Vertical Fin + High 2-Blade Tail Rotor
      const finShape = new THREE.Shape();
      finShape.moveTo(-0.1, 0);
      finShape.lineTo(0.84, 0);
      finShape.lineTo(1.28, 1.48);
      finShape.quadraticCurveTo(1.06, 1.6, 0.74, 1.54);
      finShape.lineTo(0.14, 0.42);
      finShape.closePath();

      const finGeo = trackGeo(
        new THREE.ExtrudeGeometry(finShape, {
          depth: 0.14,
          bevelEnabled: true,
          bevelThickness: 0.025,
          bevelSize: 0.02,
          bevelSegments: 2,
        }),
      );
      finGeo.translate(0, 0, -0.07);
      finGeo.rotateY(Math.PI / 2);

      const finMesh = new THREE.Mesh(finGeo, mats.primaryMat);
      finMesh.position.set(0, 1.52, -6.05);
      finMesh.castShadow = true;
      tailGroup.add(finMesh);

      // Swept airfoil horizontal elevator winglets
      const hStab = new THREE.Mesh(
        trackGeo(createAirfoilWingGeometry(0.88, 0.46, 0.3, 0.12, 0.14, -0.02)),
        mats.accentMat,
      );
      hStab.position.set(0, 1.6, -5.32);
      hStab.castShadow = true;
      tailGroup.add(hStab);

      // Tail rotor gearbox pod
      const tgbPod = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.12, 0.14, 0.26, 14)),
        mats.darkAlloyMat,
      );
      tgbPod.rotation.z = Math.PI / 2;
      tgbPod.position.set(0.06, 2.86, -6.96);
      tailGroup.add(tgbPod);

      // High-mount exposed tail rotor
      tailRotorSpinGroup.position.set(0.2, 2.86, -6.96);
      const hub = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.09, 0.09, 0.18, 14)),
        mats.brushedTitaniumMat,
      );
      hub.rotation.z = Math.PI / 2;
      tailRotorSpinGroup.add(hub);

      const tBladeGeo = trackGeo(createRotorBladeGeometry(0.72, 0.12));
      tBladeGeo.rotateZ(Math.PI / 2);
      for (let i = 0; i < 2; i++) {
        const arm = new THREE.Group();
        arm.rotation.x = i * Math.PI;
        const b = new THREE.Mesh(tBladeGeo, mats.bladeMat);
        b.position.y = 0.08;
        b.rotation.y = 0.14;
        arm.add(b);
        tailRotorSpinGroup.add(arm);
      }

      tailBlurDisc = new THREE.Mesh(
        trackGeo(new THREE.CircleGeometry(0.8, 32)),
        trackMat(
          new THREE.MeshBasicMaterial({
            map: textures.tailBlurDiscMap,
            transparent: true,
            opacity: 0,
            side: THREE.DoubleSide,
            depthWrite: false,
          }),
        ),
      );
      tailBlurDisc.rotation.y = Math.PI / 2;
      tailBlurDisc.position.set(0.06, 0, 0);
      tailRotorSpinGroup.add(tailBlurDisc);
      tailGroup.add(tailRotorSpinGroup);
    } else {
      // canted-stabilator (Image 3 Black Hawk style)
      const finShape = new THREE.Shape();
      finShape.moveTo(-0.1, 0);
      finShape.lineTo(0.8, -0.05);
      finShape.lineTo(1.38, 1.38);
      finShape.quadraticCurveTo(1.15, 1.48, 0.86, 1.44);
      finShape.lineTo(0.18, 0.44);
      finShape.closePath();

      const finGeo = trackGeo(
        new THREE.ExtrudeGeometry(finShape, {
          depth: 0.16,
          bevelEnabled: true,
          bevelThickness: 0.025,
          bevelSize: 0.02,
          bevelSegments: 2,
        }),
      );
      finGeo.translate(0, 0, -0.08);
      finGeo.rotateY(Math.PI / 2);

      const finMesh = new THREE.Mesh(finGeo, mats.primaryMat);
      finMesh.position.set(0, 1.5, -5.95);
      finMesh.castShadow = true;
      tailGroup.add(finMesh);

      // Large low-mounted swept Black Hawk airfoil stabilator
      const stabilator = new THREE.Mesh(
        trackGeo(createAirfoilWingGeometry(1.26, 0.62, 0.44, 0.16, 0.14, 0.04)),
        mats.primaryMat,
      );
      stabilator.position.set(0, 1.38, -6.5);
      stabilator.rotation.x = 0.06;
      stabilator.castShadow = true;
      tailGroup.add(stabilator);

      // Accent wingtip caps on stabilator
      const tipCapGeo = trackGeo(createAirfoilWingGeometry(0.14, 0.44, 0.42, 0.02, 0.15, 0));
      for (const side of [-1, 1]) {
        const tip = new THREE.Mesh(tipCapGeo, mats.accentMat);
        tip.position.set(side * 1.24, 1.42, -6.66);
        tip.rotation.x = 0.06;
        tailGroup.add(tip);
      }

      // Canted tail gearbox housing
      const tgbPod = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.12, 0.14, 0.28, 14)),
        mats.darkAlloyMat,
      );
      tgbPod.rotation.z = Math.PI / 2 - 0.22;
      tgbPod.position.set(0.08, 2.75, -6.92);
      tailGroup.add(tgbPod);

      // 4-blade canted tail rotor with airfoil blades
      tailRotorSpinGroup.position.set(0.24, 2.75, -6.92);
      tailRotorSpinGroup.rotation.z = -0.22;
      const hub = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.1, 0.1, 0.2, 14)),
        mats.brushedTitaniumMat,
      );
      hub.rotation.z = Math.PI / 2;
      tailRotorSpinGroup.add(hub);

      const tBladeGeo = trackGeo(createRotorBladeGeometry(0.7, 0.11));
      tBladeGeo.rotateZ(Math.PI / 2);
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2;
        const arm = new THREE.Group();
        arm.rotation.x = a;
        const b = new THREE.Mesh(tBladeGeo, mats.bladeMat);
        b.position.y = 0.08;
        b.rotation.y = 0.15;
        arm.add(b);
        tailRotorSpinGroup.add(arm);
      }

      tailBlurDisc = new THREE.Mesh(
        trackGeo(new THREE.CircleGeometry(0.78, 32)),
        trackMat(
          new THREE.MeshBasicMaterial({
            map: textures.tailBlurDiscMap,
            transparent: true,
            opacity: 0,
            side: THREE.DoubleSide,
            depthWrite: false,
          }),
        ),
      );
      tailBlurDisc.rotation.y = Math.PI / 2;
      tailBlurDisc.position.set(0.06, 0, 0);
      tailRotorSpinGroup.add(tailBlurDisc);
      tailGroup.add(tailRotorSpinGroup);
    }

    // White tail navigation light
    const tailLight = new THREE.Mesh(
      trackGeo(new THREE.SphereGeometry(0.04, 10, 10)),
      trackMat(
        new THREE.MeshStandardMaterial({
          color: 0xffffff,
          emissive: 0xe2e8f0,
          emissiveIntensity: 2.0,
        }),
      ),
    );
    tailLight.position.set(0, 2.88, -7.28);
    tailGroup.add(tailLight);
  };

  const buildLandingGear = (
    cfg: HelicopterConfig,
    mats: ReturnType<typeof buildMaterials>,
  ) => {
    const gearStyle: LandingGearStyle = cfg.gear;

    if (gearStyle === 'wheeled-retractable') {
      // Image 3 Black Hawk heavy matte oleo struts + fuselage fairing cuffs + rubber wheels
      const wheelMat = mats.rubberMat;
      const matteMat = mats.landingGearMat;

      for (const side of [-1, 1]) {
        // Aerodynamic fuselage strut fairing boot
        const boot = new THREE.Mesh(
          trackGeo(new THREE.CylinderGeometry(0.09, 0.13, 0.34, 14)),
          mats.primaryMat,
        );
        boot.position.set(side * 0.88, 0.98, 1.38);
        boot.rotation.z = side * -0.45;
        gearGroup.add(boot);

        // Angled main oleo strut from fuselage side down to axle at y = 0.28
        const strut = new THREE.Mesh(
          trackGeo(new THREE.CylinderGeometry(0.048, 0.058, 0.92, 14)),
          matteMat,
        );
        strut.position.set(side * 1.05, 0.62, 1.38);
        strut.rotation.z = side * -0.34;
        strut.castShadow = true;
        gearGroup.add(strut);

        // Polished titanium oleo shock piston sleeve
        const piston = new THREE.Mesh(
          trackGeo(new THREE.CylinderGeometry(0.036, 0.036, 0.34, 12)),
          mats.brushedTitaniumMat,
        );
        piston.position.set(side * 1.13, 0.42, 1.38);
        piston.rotation.z = side * -0.34;
        gearGroup.add(piston);

        // Torque-link scissor hinge on aft side of oleo strut
        const torqueUpper = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.03, 0.16, 0.05)),
          matteMat,
        );
        torqueUpper.position.set(side * 1.1, 0.48, 1.29);
        torqueUpper.rotation.x = 0.42;
        const torqueLower = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.03, 0.16, 0.05)),
          matteMat,
        );
        torqueLower.position.set(side * 1.13, 0.38, 1.29);
        torqueLower.rotation.x = -0.42;
        gearGroup.add(torqueUpper, torqueLower);

        // Matte shock drag brace
        const brace = new THREE.Mesh(
          trackGeo(new THREE.CylinderGeometry(0.03, 0.03, 0.72, 10)),
          matteMat,
        );
        brace.position.set(side * 0.98, 0.56, 1.08);
        brace.rotation.x = 0.45;
        brace.rotation.z = side * -0.25;
        gearGroup.add(brace);

        // Matte rubber tire (outer radius 0.28 -> bottom sits exactly at y = 0)
        const tire = new THREE.Mesh(
          trackGeo(new THREE.CylinderGeometry(0.28, 0.28, 0.2, 26)),
          wheelMat,
        );
        tire.rotation.z = Math.PI / 2;
        tire.position.set(side * 1.24, 0.28, 1.38);
        tire.castShadow = true;
        gearGroup.add(tire);

        // Matte anodized wheel hub + lug ring
        const wheelHub = new THREE.Mesh(
          trackGeo(new THREE.CylinderGeometry(0.145, 0.145, 0.215, 18)),
          matteMat,
        );
        wheelHub.rotation.z = Math.PI / 2;
        wheelHub.position.set(side * 1.24, 0.28, 1.38);
        gearGroup.add(wheelHub);

        const axleCap = new THREE.Mesh(
          trackGeo(new THREE.CylinderGeometry(0.055, 0.055, 0.24, 14)),
          mats.darkAlloyMat,
        );
        axleCap.rotation.z = Math.PI / 2;
        axleCap.position.set(side * 1.24, 0.28, 1.38);
        gearGroup.add(axleCap);
      }

      // Rear matte tailwheel strut, oleo fork & tire
      const tailStrut = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.038, 0.044, 1.38, 12)),
        matteMat,
      );
      tailStrut.position.set(0, 0.85, -5.65);
      tailStrut.rotation.x = -0.22;
      tailStrut.castShadow = true;
      gearGroup.add(tailStrut);

      const tailFork = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.18, 0.24, 0.06)),
        matteMat,
      );
      tailFork.position.set(0, 0.27, -5.82);
      tailFork.rotation.x = -0.22;
      gearGroup.add(tailFork);

      const tailTire = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.17, 0.17, 0.13, 22)),
        wheelMat,
      );
      tailTire.rotation.z = Math.PI / 2;
      tailTire.position.set(0, 0.17, -5.85);
      tailTire.castShadow = true;
      gearGroup.add(tailTire);
    } else {
      // Matte Powder-Coated Skids (either with rescue pontoons from Image 1 or tactical skids from Image 2)
      const isFloats = gearStyle === 'skids-floats';
      const skidX = cfg.fuselage === 'tactical-gunship' ? 0.72 : 0.98;
      const skidRadius = 0.044;
      const matteMat = mats.landingGearMat;

      for (const side of [-1, 1]) {
        const curve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(side * skidX, skidRadius, -1.42),
          new THREE.Vector3(side * skidX, skidRadius, 0.0),
          new THREE.Vector3(side * skidX, skidRadius, 1.98),
          new THREE.Vector3(side * skidX, 0.17, 2.58),
          new THREE.Vector3(side * skidX, 0.38, 2.98),
        ]);
        const skidTube = new THREE.Mesh(
          trackGeo(new THREE.TubeGeometry(curve, 26, skidRadius, 12, false)),
          matteMat,
        );
        skidTube.castShadow = true;
        gearGroup.add(skidTube);

        // Molded skid toe endcap & rear abrasion heel shoe
        const toeCap = new THREE.Mesh(
          trackGeo(new THREE.SphereGeometry(skidRadius * 1.04, 10, 10)),
          matteMat,
        );
        toeCap.position.set(side * skidX, 0.38, 2.98);
        gearGroup.add(toeCap);

        // Two matte angled cross-tube legs + fuselage belly fairing cuffs + skid saddle clamps
        for (const lz of [-0.55, 1.55]) {
          const leg = new THREE.Mesh(
            trackGeo(new THREE.CylinderGeometry(0.038, 0.044, 0.92, 12)),
            matteMat,
          );
          leg.position.set(side * (skidX * 0.76), 0.44, lz);
          leg.rotation.z = side * -0.46;
          leg.castShadow = true;
          gearGroup.add(leg);

          // Aerodynamic fairing cuff where cross-tube enters fuselage belly
          const cuff = new THREE.Mesh(
            trackGeo(new THREE.CylinderGeometry(0.075, 0.095, 0.18, 12)),
            mats.primaryMat,
          );
          cuff.position.set(side * (skidX * 0.56), 0.74, lz);
          cuff.rotation.z = side * -0.46;
          gearGroup.add(cuff);

          // Skid saddle clamp collar
          const clamp = new THREE.Mesh(
            trackGeo(new THREE.CylinderGeometry(0.056, 0.056, 0.12, 12)),
            mats.darkAlloyMat,
          );
          clamp.rotation.x = Math.PI / 2;
          clamp.position.set(side * skidX, skidRadius, lz);
          gearGroup.add(clamp);
        }

        // Matte serrated boarding footstep bar
        const step = new THREE.Mesh(
          trackGeo(new THREE.BoxGeometry(0.14, 0.032, 0.95)),
          matteMat,
        );
        step.position.set(side * (skidX + 0.04), 0.36, 1.35);
        gearGroup.add(step);

        // Emergency inflatable water floats (matte polymer skin, Image 1)
        if (isFloats) {
          const floatMat = trackMat(
            new THREE.MeshStandardMaterial({
              color: 0xc8cdd4,
              roughness: 0.86,
              metalness: 0.02,
            }),
          );
          for (const fz of [-0.25, 1.65]) {
            const floatCyl = new THREE.Mesh(
              trackGeo(new THREE.CapsuleGeometry(0.13, 0.85, 8, 16)),
              floatMat,
            );
            floatCyl.rotation.x = Math.PI / 2;
            floatCyl.position.set(side * (skidX + 0.08), 0.16, fz);
            floatCyl.castShadow = true;
            gearGroup.add(floatCyl);

            for (const sz of [-0.28, 0.28]) {
              const strap = new THREE.Mesh(
                trackGeo(new THREE.TorusGeometry(0.134, 0.014, 8, 18)),
                mats.rubberMat,
              );
              strap.position.set(side * (skidX + 0.08), 0.16, fz + sz);
              gearGroup.add(strap);
            }
          }
        }
      }
    }
  };

  const buildMainRotor = (
    cfg: HelicopterConfig,
    mats: ReturnType<typeof buildMaterials>,
  ) => {
    const rotorStyle: RotorStyle = cfg.rotor;
    const bladeCount =
      rotorStyle === 'two-blade-wide' ? 2 : rotorStyle === 'five-blade-composite' ? 5 : 4;
    const bladeLength = rotorStyle === 'two-blade-wide' ? 5.6 : 5.1;
    const chord = rotorStyle === 'two-blade-wide' ? 0.38 : 0.28;

    mainRotorAssembly.position.set(0, 2.52, 0.08);

    // Main rotor mast shaft + spline collar
    const mast = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.105, 0.13, 0.58, 18)),
      mats.brushedTitaniumMat,
    );
    mast.position.y = 0.14;
    mast.castShadow = true;
    mainRotorAssembly.add(mast);

    // Upper & Lower Swashplates with stationary/rotating scissor torque links
    const swashLower = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.25, 0.26, 0.048, 22)),
      mats.darkAlloyMat,
    );
    swashLower.position.y = 0.04;
    const swashUpper = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.22, 0.22, 0.048, 22)),
      mats.brushedTitaniumMat,
    );
    swashUpper.position.y = 0.12;
    mainRotorAssembly.add(swashLower, swashUpper);

    // Three servo actuator rods below lower swashplate
    for (let s = 0; s < 3; s++) {
      const sa = (s * Math.PI * 2) / 3 + 0.4;
      const servo = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.02, 0.026, 0.18, 8)),
        mats.darkAlloyMat,
      );
      servo.position.set(Math.cos(sa) * 0.21, -0.06, Math.sin(sa) * 0.21);
      mainRotorAssembly.add(servo);
    }

    // Spinning hub + blades
    mainRotorSpinGroup.position.set(0, 0.42, 0);
    mainRotorAssembly.add(mainRotorSpinGroup);

    // Sculpted aerodynamic rotor beanie/hub cap (Lathe profile)
    const capProfile = [
      new THREE.Vector2(0.001, 0.16),
      new THREE.Vector2(0.14, 0.145),
      new THREE.Vector2(0.26, 0.095),
      new THREE.Vector2(0.3, 0.03),
      new THREE.Vector2(0.24, -0.02),
    ];
    const hubCap = new THREE.Mesh(
      trackGeo(new THREE.LatheGeometry(capProfile, 24)),
      mats.accentMat,
    );
    hubCap.position.y = 0.03;
    hubCap.castShadow = true;
    mainRotorSpinGroup.add(hubCap);

    // Driving scissor link from mast hub to upper swashplate
    const scissorArm = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.04, 0.28, 0.05)),
      mats.brushedTitaniumMat,
    );
    scissorArm.position.set(0.17, -0.15, 0);
    scissorArm.rotation.z = 0.24;
    mainRotorSpinGroup.add(scissorArm);

    // Pitch control rods & contoured elastomeric blade cuffs
    const rodGeo = trackGeo(new THREE.CylinderGeometry(0.014, 0.014, 0.3, 8));
    const bladeGeo = trackGeo(createRotorBladeGeometry(bladeLength, chord));

    for (let i = 0; i < bladeCount; i++) {
      const angle = (i * Math.PI * 2) / bladeCount;
      const armPivot = new THREE.Group();
      armPivot.rotation.y = angle;

      // Sculpted composite yoke arm + cylindrical pitch bearing sleeve
      const yokeArm = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.055, 0.075, 0.42, 12)),
        mats.darkAlloyMat,
      );
      yokeArm.rotation.z = Math.PI / 2;
      yokeArm.position.set(0.28, 0, 0);
      armPivot.add(yokeArm);

      // Lead-lag elastomeric damper cylinder between grips
      const damper = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.026, 0.026, 0.18, 10)),
        mats.brushedTitaniumMat,
      );
      damper.rotation.x = Math.PI / 2;
      damper.position.set(0.34, 0.01, 0.09);
      armPivot.add(damper);

      // Pitch link rod down to swashplate with ball-joint clevis
      const link = new THREE.Mesh(rodGeo, mats.brushedTitaniumMat);
      link.position.set(0.22, -0.15, 0.075);
      armPivot.add(link);

      // Tapered swept composite airfoil blade
      const blade = new THREE.Mesh(bladeGeo, mats.bladeMat);
      blade.position.set(0.45, 0, 0);
      blade.castShadow = true;
      armPivot.add(blade);
      mainRotorBlades.push(blade);

      mainRotorSpinGroup.add(armPivot);
    }

    // Translucent motion-blur disc when RPM is high
    mainBlurDisc = new THREE.Mesh(
      trackGeo(new THREE.CircleGeometry(bladeLength + 0.48, 48)),
      trackMat(
        new THREE.MeshBasicMaterial({
          map: textures.rotorBlurDiscMap,
          transparent: true,
          opacity: 0,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      ),
    );
    mainBlurDisc.rotation.x = -Math.PI / 2;
    mainBlurDisc.position.y = 0.08;
    mainRotorSpinGroup.add(mainBlurDisc);
  };

  const buildMissionEquipment = (
    cfg: HelicopterConfig,
    mats: ReturnType<typeof buildMaterials>,
  ) => {
    const isGunship = cfg.fuselage === 'tactical-gunship';

    // 1. Sculpted 3-Axis Nose FLIR / EO Sensor Gimbal Turret (Image 1 & Image 2)
    if (cfg.flirTurret) {
      const mountZ = isGunship ? 3.88 : 3.6;
      const mount = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.13, 0.17, 0.16, 16)),
        mats.darkAlloyMat,
      );
      mount.position.set(0, 0.72, mountZ);

      const yoke = new THREE.Mesh(
        trackGeo(new THREE.BoxGeometry(0.38, 0.18, 0.14)),
        mats.darkAlloyMat,
      );
      yoke.position.set(0, 0.62, mountZ);

      const ball = new THREE.Mesh(
        trackGeo(new THREE.SphereGeometry(0.18, 22, 18)),
        mats.darkAlloyMat,
      );
      ball.position.set(0, 0.54, mountZ + 0.02);
      ball.castShadow = true;

      const lensMat = trackMat(
        new THREE.MeshPhysicalMaterial({
          color: 0x0f172a,
          roughness: 0.05,
          metalness: 0.2,
          clearcoat: 1.0,
          emissive: 0x0ea5e9,
          emissiveIntensity: 0.25,
        }),
      );
      const mainLens = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.072, 0.072, 0.05, 18)),
        lensMat,
      );
      mainLens.rotation.x = Math.PI / 2;
      mainLens.position.set(-0.045, 0.53, mountZ + 0.18);

      const laserLens = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.036, 0.036, 0.05, 14)),
        lensMat,
      );
      laserLens.rotation.x = Math.PI / 2;
      laserLens.position.set(0.068, 0.56, mountZ + 0.17);
      equipmentGroup.add(mount, yoke, ball, mainLens, laserLens);
    }

    // 2. Swept Airfoil Stub-Wings, Aerodynamic Pylons & 19-Tube Rocket Pods (Image 2 Gunship)
    if (cfg.rocketPods) {
      const halfSpan = isGunship ? 1.42 : 1.66;
      const wing = new THREE.Mesh(
        trackGeo(createAirfoilWingGeometry(halfSpan, 0.72, 0.44, 0.2, 0.16, -0.05)),
        mats.primaryMat,
      );
      wing.position.set(0, 1.15, 0.46);
      wing.castShadow = true;
      wing.receiveShadow = true;
      equipmentGroup.add(wing);

      const pylonShape = new THREE.Shape();
      pylonShape.moveTo(-0.24, 0);
      pylonShape.lineTo(0.24, 0);
      pylonShape.lineTo(0.18, -0.24);
      pylonShape.lineTo(-0.18, -0.24);
      pylonShape.closePath();
      const pylonGeo = trackGeo(
        new THREE.ExtrudeGeometry(pylonShape, {
          depth: 0.07,
          bevelEnabled: true,
          bevelThickness: 0.01,
          bevelSize: 0.01,
          bevelSegments: 2,
        }),
      );
      pylonGeo.translate(0, 0, -0.035);
      pylonGeo.rotateY(Math.PI / 2);

      // 19-tube M261 style honeycomb face offsets
      const boreOffsets: [number, number][] = [[0, 0]];
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3;
        boreOffsets.push([Math.cos(a) * 0.055, Math.sin(a) * 0.055]);
      }
      for (let i = 0; i < 12; i++) {
        const a = (i * Math.PI) / 6;
        boreOffsets.push([Math.cos(a) * 0.11, Math.sin(a) * 0.11]);
      }
      const boreGeo = trackGeo(new THREE.CylinderGeometry(0.021, 0.021, 0.08, 10));
      boreGeo.rotateX(Math.PI / 2);

      for (const side of [-1, 1]) {
        const xOffset = side * (halfSpan * 0.8);
        const pylon = new THREE.Mesh(pylonGeo, mats.darkAlloyMat);
        pylon.position.set(xOffset, 1.12, 0.36);

        // Wingtip streamlined fairing pod
        const tipFairing = new THREE.Mesh(
          trackGeo(new THREE.CapsuleGeometry(0.045, 0.36, 6, 12)),
          mats.accentMat,
        );
        tipFairing.rotation.x = Math.PI / 2;
        tipFairing.position.set(side * (halfSpan - 0.02), 1.1, 0.26);

        const podBody = new THREE.Mesh(
          trackGeo(new THREE.CylinderGeometry(0.165, 0.165, 1.42, 20)),
          mats.darkAlloyMat,
        );
        podBody.rotation.x = Math.PI / 2;
        podBody.position.set(xOffset, 0.84, 0.44);
        podBody.castShadow = true;

        // Rolled aluminum forward rocket-pod collar & recessed launch face
        const podCollar = new THREE.Mesh(
          trackGeo(new THREE.TorusGeometry(0.155, 0.018, 10, 22)),
          mats.accentMat,
        );
        podCollar.position.set(xOffset, 0.84, 1.16);

        const podFace = new THREE.Mesh(
          trackGeo(new THREE.CircleGeometry(0.155, 20)),
          mats.rubberMat,
        );
        podFace.position.set(xOffset, 0.84, 1.145);

        for (const [bx, by] of boreOffsets) {
          const tubeTip = new THREE.Mesh(boreGeo, mats.brushedTitaniumMat);
          tubeTip.position.set(xOffset + bx, 0.84 + by, 1.13);
          equipmentGroup.add(tubeTip);
        }

        const podTailCone = new THREE.Mesh(
          trackGeo(new THREE.ConeGeometry(0.16, 0.24, 18)),
          mats.darkAlloyMat,
        );
        podTailCone.rotation.x = -Math.PI / 2;
        podTailCone.position.set(xOffset, 0.84, -0.38);

        equipmentGroup.add(pylon, tipFairing, podBody, podCollar, podFace, podTailCone);
      }
    }

    // 3. Side Rescue Hoist Winch (Image 1 EMS)
    if (cfg.rescueHoist) {
      const armX = isGunship ? -0.62 : -1.04;
      const boom = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.036, 0.042, 0.62, 12)),
        mats.brushedTitaniumMat,
      );
      boom.rotation.z = Math.PI / 2;
      boom.position.set(armX, 1.88, 0.68);
      const drum = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.12, 0.12, 0.28, 16)),
        mats.accentMat,
      );
      drum.rotation.x = Math.PI / 2;
      drum.position.set(armX - 0.18, 1.88, 0.68);
      const hook = new THREE.Mesh(
        trackGeo(new THREE.ConeGeometry(0.042, 0.14, 12)),
        mats.trimMat,
      );
      hook.position.set(armX - 0.25, 1.66, 0.68);
      equipmentGroup.add(boom, drum, hook);
    }

    // 4. Nose Tactical Searchlight
    if (cfg.searchlight) {
      const housing = new THREE.Mesh(
        trackGeo(new THREE.CylinderGeometry(0.11, 0.085, 0.26, 16)),
        mats.darkAlloyMat,
      );
      housing.rotation.x = Math.PI / 2 + 0.35;
      housing.position.set(-0.38, 0.68, 3.15);

      const emitter = new THREE.Mesh(
        trackGeo(new THREE.CircleGeometry(0.095, 16)),
        trackMat(
          new THREE.MeshBasicMaterial({
            color: 0xfef08a,
          }),
        ),
      );
      emitter.position.set(-0.38, 0.64, 3.27);
      emitter.rotation.x = 0.35;

      // Subtle volumetric light cone
      searchlightBeam = new THREE.Mesh(
        trackGeo(new THREE.ConeGeometry(0.85, 5.2, 20, 1, true)),
        trackMat(
          new THREE.MeshBasicMaterial({
            color: 0xfef9c3,
            transparent: true,
            opacity: 0.09,
            depthWrite: false,
            side: THREE.DoubleSide,
          }),
        ),
      );
      searchlightBeam.position.set(-0.38, -0.45, 5.4);
      searchlightBeam.rotation.x = -Math.PI / 2 + 0.42;

      equipmentGroup.add(housing, emitter, searchlightBeam);
    }

    // 5. Swept Wire-Strike Protection System (WSPS) Cutters
    if (cfg.wireCutters) {
      const cutterShape = new THREE.Shape();
      cutterShape.moveTo(0, 0);
      cutterShape.lineTo(0.28, 0);
      cutterShape.lineTo(0.04, 0.28);
      cutterShape.lineTo(-0.04, 0.24);
      cutterShape.closePath();
      const cutterGeo = trackGeo(
        new THREE.ExtrudeGeometry(cutterShape, {
          depth: 0.02,
          bevelEnabled: false,
        }),
      );
      cutterGeo.translate(0, 0, -0.01);
      cutterGeo.rotateY(Math.PI / 2);

      const topCutter = new THREE.Mesh(cutterGeo, mats.darkAlloyMat);
      topCutter.position.set(0, 1.92, 1.65);

      const botCutter = new THREE.Mesh(cutterGeo, mats.darkAlloyMat);
      botCutter.rotation.x = Math.PI;
      botCutter.position.set(0, 0.64, 2.75);
      equipmentGroup.add(topCutter, botCutter);
    }
  };

  const rebuild = (config: HelicopterConfig) => {
    clearDynamicChildren();
    const mats = buildMaterials(config);
    buildFuselageAndCanopy(config, mats);
    buildTail(config, mats);
    buildLandingGear(config, mats);
    buildMainRotor(config, mats);
    buildMissionEquipment(config, mats);
  };

  rebuild(initialConfig);

  const updateAnimation = (
    dt: number,
    elapsed: number,
    config: HelicopterConfig,
    currentRpm: number,
  ) => {
    const clampedDt = Math.min(dt, 0.05);

    // 1. Spin main & tail rotors proportionally to current RPM
    const mainSpeed = currentRpm * 28.0; // rad/s
    rotorAngle = (rotorAngle + mainSpeed * clampedDt) % (Math.PI * 2);
    mainRotorSpinGroup.rotation.y = rotorAngle;

    const tailSpeed = currentRpm * 46.0;
    tailRotorAngle = (tailRotorAngle + tailSpeed * clampedDt) % (Math.PI * 2);
    if (config.tail === 'fenestron-ducted') {
      tailRotorSpinGroup.rotation.x = tailRotorAngle;
    } else {
      tailRotorSpinGroup.rotation.x = tailRotorAngle;
    }

    // 2. Smooth rotor motion-blur disc fade & blade opacity/coning
    const blurAlpha = THREE.MathUtils.smoothstep(currentRpm, 0.42, 0.92);
    const discMat = mainBlurDisc.material as THREE.MeshBasicMaterial;
    discMat.opacity = blurAlpha * 0.85;
    mainBlurDisc.visible = blurAlpha > 0.01;

    if (tailBlurDisc) {
      const tMat = tailBlurDisc.material as THREE.MeshBasicMaterial;
      tMat.opacity = blurAlpha * 0.72;
      tailBlurDisc.visible = blurAlpha > 0.01;
    }

    // Blade droop when parked (-0.032 rad) -> upward coning under lift (+0.045 rad)
    const targetConing = THREE.MathUtils.lerp(-0.034, 0.045, currentRpm);
    for (const blade of mainRotorBlades) {
      blade.rotation.z = targetConing;
    }

    // 3. Smoothly open/close cockpit & cabin doors
    const targetDoor = config.doorsOpen ? 1 : 0;
    doorOpenAlpha = THREE.MathUtils.damp(doorOpenAlpha, targetDoor, 7.5, clampedDt);
    leftFrontDoor.rotation.y = doorOpenAlpha * 0.95;
    rightFrontDoor.rotation.y = -doorOpenAlpha * 0.95;
    leftCabinDoor.position.z = 0.45 - doorOpenAlpha * 0.95;
    rightCabinDoor.position.z = 0.45 - doorOpenAlpha * 0.95;

    // 4. Exploded inspection spread (lifts rotor & engine cowling smoothly)
    spreadAlpha = THREE.MathUtils.damp(spreadAlpha, config.rotorSpread, 8, clampedDt);
    mainRotorAssembly.position.y = 2.52 + spreadAlpha * 1.45;
    cowlingGroup.position.y = spreadAlpha * 0.58;
    gearGroup.position.y = -spreadAlpha * 0.38;

    // 5. Anti-collision strobe pulse
    const strobeCycle = elapsed % 1.4;
    const flash = strobeCycle < 0.09 || (strobeCycle > 0.18 && strobeCycle < 0.25);
    strobeMat.emissiveIntensity = flash ? 5.5 : 0.45;

    // 6. Subtle airframe micro-vibration when engine is running
    const vibAmp = currentRpm * 0.0045;
    airframeGroup.position.y = Math.sin(elapsed * 42) * vibAmp;
  };

  const dispose = () => {
    clearDynamicChildren();
  };

  return {
    root,
    airframeGroup,
    fuselageGroup,
    cowlingGroup,
    interiorGroup,
    tailGroup,
    gearGroup,
    mainRotorAssembly,
    mainRotorSpinGroup,
    mainRotorBlades,
    mainBlurDisc,
    tailRotorSpinGroup,
    tailBlurDisc,
    leftFrontDoor,
    rightFrontDoor,
    leftCabinDoor,
    rightCabinDoor,
    equipmentGroup,
    strobeMesh,
    searchlightBeam,
    updateAnimation,
    rebuild,
    dispose,
  };
}
