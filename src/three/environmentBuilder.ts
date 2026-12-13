import * as THREE from 'three';
import { EnvironmentId } from '../types/helicopter';
import { ProceduralTextureSet } from './textures';

export interface EnvironmentRig {
  group: THREE.Group;
  setEnvironment: (env: EnvironmentId, scene: THREE.Scene) => void;
  groundHeightAt: (x: number, z: number) => { height: number; isWater: boolean };
  update: (
    dt: number,
    elapsed: number,
    heliX: number,
    heliY: number,
    heliZ: number,
    rotorRpm: number,
  ) => void;
  dispose: () => void;
}

function createSkyDomeTexture(topHex: string, midHex: string, horizonHex: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 4;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0.0, topHex);
  grad.addColorStop(0.45, midHex);
  grad.addColorStop(0.62, horizonHex);
  grad.addColorStop(1.0, horizonHex);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 4, 256);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createEnvironmentRig(
  initialEnv: EnvironmentId,
  textures: ProceduralTextureSet,
  scene: THREE.Scene,
): EnvironmentRig {
  const group = new THREE.Group();
  let currentEnv: EnvironmentId = initialEnv;

  const disposableGeos: THREE.BufferGeometry[] = [];
  const disposableMats: THREE.Material[] = [];
  const disposableTexs: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    disposableGeos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    disposableMats.push(m);
    return m;
  };

  // Sky Dome
  const skyMat = trackMat(
    new THREE.MeshBasicMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    }),
  );
  const skyDome = new THREE.Mesh(trackGeo(new THREE.SphereGeometry(520, 32, 20)), skyMat);
  group.add(skyDome);

  // Environment container rebuilt per biome
  const biomeGroup = new THREE.Group();
  group.add(biomeGroup);

  // Water shader uniforms (shared across alpine & harbor water)
  const waterUniforms = {
    uTime: { value: 0 },
    uHeliPos: { value: new THREE.Vector2(0, 0) },
    uWashStrength: { value: 0 },
  };
  let waterMat: THREE.MeshPhysicalMaterial | null = null;
  let waterMesh: THREE.Mesh | null = null;

  // Helipad contact disc
  const padMesh = new THREE.Mesh(
    trackGeo(new THREE.CylinderGeometry(8.5, 8.8, 0.14, 36)),
    trackMat(
      new THREE.MeshStandardMaterial({
        map: textures.helipadMap,
        roughness: 0.84,
        metalness: 0.08,
      }),
    ),
  );
  padMesh.position.set(0, -0.06, 0);
  padMesh.receiveShadow = true;
  group.add(padMesh);

  // Perimeter helipad amber marker lights
  const markerLightGeo = trackGeo(new THREE.CylinderGeometry(0.14, 0.18, 0.12, 10));
  const markerLightMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xf59e0b,
      emissiveIntensity: 1.6,
      roughness: 0.3,
    }),
  );
  const markerCount = 12;
  const padMarkers = new THREE.InstancedMesh(markerLightGeo, markerLightMat, markerCount);
  const _dummy = new THREE.Object3D();
  for (let i = 0; i < markerCount; i++) {
    const a = (i * Math.PI * 2) / markerCount;
    _dummy.position.set(Math.cos(a) * 8.1, 0.04, Math.sin(a) * 8.1);
    _dummy.rotation.set(0, 0, 0);
    _dummy.scale.setScalar(1);
    _dummy.updateMatrix();
    padMarkers.setMatrixAt(i, _dummy.matrix);
  }
  padMarkers.instanceMatrix.needsUpdate = true;
  padMarkers.computeBoundingSphere();
  group.add(padMarkers);

  // Downwash Spray / Dust Ring Particle System (zero GC per frame)
  const PARTICLE_COUNT = 220;
  const particlePositions = new Float32Array(PARTICLE_COUNT * 3);
  const particleMeta = new Float32Array(PARTICLE_COUNT * 3); // angle, radius01, speed
  for (let i = 0; i < PARTICLE_COUNT; i++) {
    particleMeta[i * 3] = Math.random() * Math.PI * 2;
    particleMeta[i * 3 + 1] = Math.random();
    particleMeta[i * 3 + 2] = 0.65 + Math.random() * 0.7;
  }
  const particleGeo = trackGeo(new THREE.BufferGeometry());
  const particlePosAttr = new THREE.BufferAttribute(particlePositions, 3);
  particleGeo.setAttribute('position', particlePosAttr);

  const particleMat = trackMat(
    new THREE.PointsMaterial({
      map: textures.sprayParticleMap,
      size: 2.3,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      color: 0xf1f5f9,
    }),
  );
  const downwashParticles = new THREE.Points(particleGeo, particleMat);
  downwashParticles.frustumCulled = false;
  group.add(downwashParticles);

  const clearBiome = () => {
    while (biomeGroup.children.length > 0) {
      const child = biomeGroup.children[0];
      biomeGroup.remove(child);
      child.traverse((obj) => {
        if ((obj as THREE.Mesh).geometry) {
          (obj as THREE.Mesh).geometry.dispose();
        }
        const m = (obj as THREE.Mesh).material;
        if (m) {
          if (Array.isArray(m)) m.forEach((mm) => mm.dispose());
          else m.dispose();
        }
      });
    }
    waterMat = null;
    waterMesh = null;
  };

  const createWaterMaterial = (deepColor: number) => {
    const mat = new THREE.MeshPhysicalMaterial({
      color: deepColor,
      roughness: 0.14,
      metalness: 0.12,
      normalMap: textures.waterNormalMap,
      normalScale: new THREE.Vector2(0.45, 0.45),
      clearcoat: 0.9,
      clearcoatRoughness: 0.12,
    });

    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = waterUniforms.uTime;
      shader.uniforms.uHeliPos = waterUniforms.uHeliPos;
      shader.uniforms.uWashStrength = waterUniforms.uWashStrength;

      shader.vertexShader =
        `
        varying vec3 vWorldPos;
        uniform float uTime;
        uniform vec2 uHeliPos;
        uniform float uWashStrength;
        ` +
        shader.vertexShader.replace(
          '#include <begin_vertex>',
          `
          #include <begin_vertex>
          vec4 wp = modelMatrix * vec4(transformed, 1.0);
          float d = length(wp.xz - uHeliPos);
          float ringWave = sin(d * 2.2 - uTime * 9.5) * exp(-d * 0.11) * uWashStrength * 0.22;
          float ambientWave = sin(wp.x * 0.25 + uTime * 1.4) * cos(wp.z * 0.22 + uTime * 1.1) * 0.08;
          transformed.y += ringWave + ambientWave;
          vWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
          `,
        );

      shader.fragmentShader =
        `
        varying vec3 vWorldPos;
        uniform float uTime;
        uniform vec2 uHeliPos;
        uniform float uWashStrength;
        ` +
        shader.fragmentShader.replace(
          '#include <color_fragment>',
          `
          #include <color_fragment>
          float dist = length(vWorldPos.xz - uHeliPos);
          // Concentric rotor downwash foam & turbulent spray ring (Image 3)
          float ringProfile = exp(-pow((dist - 5.2) / 2.8, 2.0));
          float ripples = 0.5 + 0.5 * sin(dist * 3.1 - uTime * 12.0);
          float innerMist = exp(-dist * 0.16) * 0.42;
          float foamMask = clamp((ringProfile * (0.45 + 0.55 * ripples) + innerMist) * uWashStrength, 0.0, 0.88);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.88, 0.94, 0.98), foamMask);
          `,
        );
    };

    return mat;
  };

  // Terrain elevation helper for each biome
  const terrainElevation = (x: number, z: number, env: EnvironmentId): number => {
    const r = Math.hypot(x, z);
    // Keep landing pad plateau flat around origin
    if (r < 11) return 0;

    if (env === 'alpine-lake') {
      // Water basin lies toward +Z (z > 13)
      if (z > 13 && Math.abs(x) < 160) {
        return -1.4;
      }
      // Majestic mountain ring behind and to the sides (Image 1)
      const mountainDist = Math.max(0, r - 42);
      const ridge1 =
        Math.sin(x * 0.032) * Math.cos(z * 0.028) * 18 +
        Math.sin(x * 0.075 + 1.2) * Math.sin(z * 0.065) * 7;
      const peakFactor = Math.min(1, mountainDist / 110);
      const backBias = z < -18 ? 1.25 : 0.65;
      return Math.max(-0.2, peakFactor * backBias * (26 + ridge1));
    }

    if (env === 'arid-desert') {
      // Image 2 desert dunes & distant mesas
      const blend = THREE.MathUtils.smoothstep(r, 11, 28);
      const dunes =
        Math.sin(x * 0.045 + z * 0.02) * 3.4 +
        Math.cos(z * 0.06 - x * 0.03) * 2.1 +
        Math.sin(x * 0.11) * 0.7;
      const mesa = r > 110 ? Math.min(24, (r - 110) * 0.35) : 0;
      return blend * (Math.max(-0.5, dunes) + mesa);
    }

    // harbor-channel (Image 3 bottom): concrete quay on z < 11, water channel on z > 11
    if (z > 11) {
      return -2.2;
    }
    return 0;
  };

  const buildAlpineLake = () => {
    const skyTex = createSkyDomeTexture('#2d5b8a', '#7aa4cc', '#d4e2ec');
    disposableTexs.push(skyTex);
    skyMat.map = skyTex;
    skyMat.needsUpdate = true;
    scene.fog = new THREE.FogExp2(0xc7d7e4, 0.0026);
    scene.background = new THREE.Color(0xc7d7e4);

    // Sculpted Alpine Terrain with vertex color elevation blending (grass -> granite -> snow)
    const geo = new THREE.PlaneGeometry(480, 480, 128, 128);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const cGrass = new THREE.Color(0x556b47);
    const cRock = new THREE.Color(0x696d73);
    const cSnow = new THREE.Color(0xeef4f8);
    const cTemp = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const y = terrainElevation(x, z, 'alpine-lake');
      pos.setY(i, y);

      if (y < 7) {
        cTemp.copy(cGrass);
      } else if (y < 24) {
        cTemp.copy(cGrass).lerp(cRock, (y - 7) / 17);
      } else {
        cTemp.copy(cRock).lerp(cSnow, Math.min(1, (y - 24) / 16));
      }
      colors[i * 3] = cTemp.r;
      colors[i * 3 + 1] = cTemp.g;
      colors[i * 3 + 2] = cTemp.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const terrainMat = new THREE.MeshStandardMaterial({
      map: textures.terrainGrassMap,
      vertexColors: true,
      roughness: 0.9,
      metalness: 0.02,
    });
    const terrain = new THREE.Mesh(geo, terrainMat);
    terrain.position.y = -0.1;
    terrain.receiveShadow = true;
    biomeGroup.add(terrain);

    // Alpine Lake Water Surface (y = -0.35)
    waterMat = createWaterMaterial(0x1f4b5e);
    waterMesh = new THREE.Mesh(new THREE.PlaneGeometry(480, 260, 72, 48), waterMat);
    waterMesh.rotation.x = -Math.PI / 2;
    waterMesh.position.set(0, -0.35, 138);
    waterMesh.receiveShadow = true;
    biomeGroup.add(waterMesh);

    // Pine Tree Groves via InstancedMesh (Image 1 & Image 3 shoreline)
    const treeCount = 120;
    const treeGeo = new THREE.ConeGeometry(1.4, 5.2, 7);
    treeGeo.translate(0, 2.6, 0);
    const treeMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.88,
    });
    const trees = new THREE.InstancedMesh(treeGeo, treeMat, treeCount);
    trees.castShadow = true;
    trees.receiveShadow = true;

    const dummy = new THREE.Object3D();
    const tint = new THREE.Color();
    let placed = 0;
    for (let i = 0; i < 360 && placed < treeCount; i++) {
      const x = (Math.random() - 0.5) * 180;
      const z = -95 + Math.random() * 105;
      const r = Math.hypot(x, z);
      if (r < 16 || z > 10.5) continue;
      const y = terrainElevation(x, z, 'alpine-lake');
      if (y > 14 || y < -0.1) continue;

      const s = 0.8 + Math.random() * 0.55;
      dummy.position.set(x, y - 0.1, z);
      dummy.rotation.y = Math.random() * Math.PI * 2;
      dummy.scale.set(s, s * (0.9 + Math.random() * 0.3), s);
      dummy.updateMatrix();
      trees.setMatrixAt(placed, dummy.matrix);

      tint.setHSL(0.28 + Math.random() * 0.05, 0.35, 0.22 + Math.random() * 0.1);
      trees.setColorAt(placed, tint);
      placed++;
    }
    trees.count = placed;
    trees.instanceMatrix.needsUpdate = true;
    if (trees.instanceColor) trees.instanceColor.needsUpdate = true;
    trees.computeBoundingSphere();
    biomeGroup.add(trees);
  };

  const buildAridDesert = () => {
    const skyTex = createSkyDomeTexture('#4d7ea8', '#a8bed0', '#e3d5be');
    disposableTexs.push(skyTex);
    skyMat.map = skyTex;
    skyMat.needsUpdate = true;
    scene.fog = new THREE.FogExp2(0xd9ccb6, 0.0034);
    scene.background = new THREE.Color(0xd9ccb6);

    const geo = new THREE.PlaneGeometry(500, 500, 120, 120);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      pos.setY(i, terrainElevation(x, z, 'arid-desert'));
    }
    geo.computeVertexNormals();

    const sandMat = new THREE.MeshStandardMaterial({
      map: textures.terrainSandMap,
      roughness: 0.92,
      metalness: 0.02,
    });
    const terrain = new THREE.Mesh(geo, sandMat);
    terrain.position.y = -0.1;
    terrain.receiveShadow = true;
    biomeGroup.add(terrain);

    // Scattered desert boulders via InstancedMesh
    const rockGeo = new THREE.DodecahedronGeometry(1.1, 0);
    const rockMat = new THREE.MeshStandardMaterial({
      color: 0x8d7960,
      roughness: 0.9,
    });
    const rocks = new THREE.InstancedMesh(rockGeo, rockMat, 70);
    rocks.castShadow = true;
    rocks.receiveShadow = true;
    const dummy = new THREE.Object3D();
    for (let i = 0; i < 70; i++) {
      const angle = Math.random() * Math.PI * 2;
      const dist = 18 + Math.random() * 110;
      const x = Math.cos(angle) * dist;
      const z = Math.sin(angle) * dist;
      const y = terrainElevation(x, z, 'arid-desert');
      dummy.position.set(x, y + 0.25, z);
      dummy.rotation.set(Math.random() * 3, Math.random() * 3, 0);
      dummy.scale.set(0.7 + Math.random() * 1.4, 0.5 + Math.random() * 0.8, 0.7 + Math.random() * 1.4);
      dummy.updateMatrix();
      rocks.setMatrixAt(i, dummy.matrix);
    }
    rocks.instanceMatrix.needsUpdate = true;
    rocks.computeBoundingSphere();
    biomeGroup.add(rocks);
  };

  const buildHarborChannel = () => {
    const skyTex = createSkyDomeTexture('#355e8a', '#7c9eb8', '#cbd7e2');
    disposableTexs.push(skyTex);
    skyMat.map = skyTex;
    skyMat.needsUpdate = true;
    scene.fog = new THREE.FogExp2(0xc1cfd9, 0.0028);
    scene.background = new THREE.Color(0xc1cfd9);

    // Concrete Pier Quay Deck (Image 3 bottom)
    const quayMat = new THREE.MeshStandardMaterial({
      map: textures.terrainConcreteMap,
      roughness: 0.85,
      metalness: 0.05,
    });
    const quay = new THREE.Mesh(new THREE.BoxGeometry(340, 2.4, 150), quayMat);
    quay.position.set(0, -1.25, -63.5);
    quay.receiveShadow = true;
    biomeGroup.add(quay);

    // Quay Seawall Copings & Mooring Bollards
    const copingMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.75 });
    const coping = new THREE.Mesh(new THREE.BoxGeometry(340, 0.28, 0.8), copingMat);
    coping.position.set(0, 0.08, 11.2);
    biomeGroup.add(coping);

    const bollardGeo = new THREE.CylinderGeometry(0.18, 0.22, 0.55, 12);
    const bollardMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.5, metalness: 0.4 });
    const bollards = new THREE.InstancedMesh(bollardGeo, bollardMat, 16);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < 16; i++) {
      dummy.position.set(-60 + i * 8, 0.34, 10.9);
      dummy.updateMatrix();
      bollards.setMatrixAt(i, dummy.matrix);
    }
    bollards.instanceMatrix.needsUpdate = true;
    bollards.computeBoundingSphere();
    biomeGroup.add(bollards);

    // Harbor Channel Water (right in front of the quay, z > 11.5)
    waterMat = createWaterMaterial(0x1b3b4b);
    waterMesh = new THREE.Mesh(new THREE.PlaneGeometry(520, 320, 84, 56), waterMat);
    waterMesh.rotation.x = -Math.PI / 2;
    waterMesh.position.set(0, -0.7, 170);
    waterMesh.receiveShadow = true;
    biomeGroup.add(waterMesh);

    // Opposite pier seawall & distant industrial crates (Image 3 bottom backdrop)
    const farQuay = new THREE.Mesh(new THREE.BoxGeometry(460, 4, 80), quayMat);
    farQuay.position.set(0, 0.4, 125);
    biomeGroup.add(farQuay);

    const crateGeo = new THREE.BoxGeometry(6, 2.8, 2.6);
    const crateMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7 });
    const crates = new THREE.InstancedMesh(crateGeo, crateMat, 18);
    const palette = [0x334155, 0x991b1b, 0x1e3a8a, 0x92400e];
    const tint = new THREE.Color();
    for (let i = 0; i < 18; i++) {
      dummy.position.set(-80 + i * 9.5, 3.8, 92 + (i % 3) * 4);
      dummy.rotation.y = 0;
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      crates.setMatrixAt(i, dummy.matrix);
      tint.setHex(palette[i % palette.length]);
      crates.setColorAt(i, tint);
    }
    crates.instanceMatrix.needsUpdate = true;
    if (crates.instanceColor) crates.instanceColor.needsUpdate = true;
    crates.computeBoundingSphere();
    biomeGroup.add(crates);
  };

  const setEnvironment = (env: EnvironmentId, targetScene: THREE.Scene) => {
    currentEnv = env;
    clearBiome();
    if (env === 'alpine-lake') buildAlpineLake();
    else if (env === 'arid-desert') buildAridDesert();
    else buildHarborChannel();

    if (env === 'arid-desert') {
      particleMat.color.setHex(0xd6be9c);
    } else {
      particleMat.color.setHex(0xf1f5f9);
    }
    // Keep parameter referenced
    void targetScene;
  };

  setEnvironment(initialEnv, scene);

  const groundHeightAt = (x: number, z: number): { height: number; isWater: boolean } => {
    const r = Math.hypot(x, z);
    if (r < 8.5) return { height: 0.01, isWater: false };

    if (currentEnv === 'alpine-lake' && z > 13) {
      return { height: -0.35, isWater: true };
    }
    if (currentEnv === 'harbor-channel' && z > 11.5) {
      return { height: -0.7, isWater: true };
    }
    return { height: terrainElevation(x, z, currentEnv), isWater: false };
  };

  const update = (
    _dt: number,
    elapsed: number,
    heliX: number,
    heliY: number,
    heliZ: number,
    rotorRpm: number,
  ) => {
    waterUniforms.uTime.value = elapsed;
    waterUniforms.uHeliPos.value.set(heliX, heliZ);

    const groundInfo = groundHeightAt(heliX, heliZ);
    const clearance = Math.max(0, heliY - groundInfo.height);

    // Downwash strength increases as RPM climbs and altitude drops below 15m
    const altFactor = 1 - THREE.MathUtils.smoothstep(clearance, 0.5, 16);
    const rpmFactor = THREE.MathUtils.smoothstep(rotorRpm, 0.25, 0.95);
    const wash = altFactor * rpmFactor;
    waterUniforms.uWashStrength.value = groundInfo.isWater ? wash : 0;

    // Update radial downwash mist / dust ring particles
    particleMat.opacity = wash * (groundInfo.isWater ? 0.58 : 0.36);
    downwashParticles.visible = particleMat.opacity > 0.02;

    if (downwashParticles.visible) {
      const surfaceY = groundInfo.height + 0.35;
      for (let i = 0; i < PARTICLE_COUNT; i++) {
        const baseA = particleMeta[i * 3];
        const offset = particleMeta[i * 3 + 1];
        const spd = particleMeta[i * 3 + 2];

        const cycle = (elapsed * spd * 0.85 + offset) % 1;
        const radius = 2.4 + cycle * 9.5;
        const angle = baseA + elapsed * 0.55 * (1 - cycle * 0.4);
        const liftY = Math.sin(cycle * Math.PI) * (groundInfo.isWater ? 1.65 : 1.1) * wash;

        particlePositions[i * 3] = heliX + Math.cos(angle) * radius;
        particlePositions[i * 3 + 1] = surfaceY + liftY;
        particlePositions[i * 3 + 2] = heliZ + Math.sin(angle) * radius;
      }
      particlePosAttr.needsUpdate = true;
    }
  };

  const dispose = () => {
    clearBiome();
    disposableGeos.forEach((g) => g.dispose());
    disposableMats.forEach((m) => m.dispose());
    disposableTexs.forEach((t) => t.dispose());
  };

  return {
    group,
    setEnvironment,
    groundHeightAt,
    update,
    dispose,
  };
}
