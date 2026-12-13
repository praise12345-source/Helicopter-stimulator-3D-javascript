import * as THREE from 'three';

export interface ProceduralTextureSet {
  fuselageBump: THREE.CanvasTexture;
  fuselageNormalMap: THREE.CanvasTexture;
  fuselageRoughnessMap: THREE.CanvasTexture;
  fuselageMetalnessMap: THREE.CanvasTexture;
  fuselageDetailMap: THREE.CanvasTexture;
  matteGearNormalMap: THREE.CanvasTexture;
  matteGearRoughnessMap: THREE.CanvasTexture;
  tireTreadBumpMap: THREE.CanvasTexture;
  rotorBladeMap: THREE.CanvasTexture;
  rotorBlurDiscMap: THREE.CanvasTexture;
  tailBlurDiscMap: THREE.CanvasTexture;
  cockpitMfdMap: THREE.CanvasTexture;
  helipadMap: THREE.CanvasTexture;
  sprayParticleMap: THREE.CanvasTexture;
  terrainGrassMap: THREE.CanvasTexture;
  terrainSandMap: THREE.CanvasTexture;
  terrainConcreteMap: THREE.CanvasTexture;
  waterNormalMap: THREE.CanvasTexture;
  dispose: () => void;
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTextureSet {
  const created: THREE.CanvasTexture[] = [];

  const register = (tex: THREE.CanvasTexture, isColor: boolean, repeat = 1) => {
    tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.anisotropy = Math.min(8, Math.max(1, maxAnisotropy));
    if (repeat > 1) {
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(repeat, repeat);
    }
    tex.needsUpdate = true;
    created.push(tex);
    return tex;
  };

  // 1. Aircraft Fuselage Panel Seams & Rivets Height Canvas (shared to derive Bump + Tangent Normal + Roughness)
  const panelHeightCanvas = document.createElement('canvas');
  panelHeightCanvas.width = 512;
  panelHeightCanvas.height = 512;
  const pCtx = panelHeightCanvas.getContext('2d')!;
  pCtx.fillStyle = '#808080';
  pCtx.fillRect(0, 0, 512, 512);

  // Subtle brushed aerospace skin grain
  for (let i = 0; i < 1800; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const v = 122 + Math.floor(Math.random() * 14);
    pCtx.fillStyle = `rgb(${v},${v},${v})`;
    pCtx.fillRect(x, y, 8 + Math.random() * 16, 1);
  }

  const panelsX = [0, 96, 224, 340, 448, 512];
  const panelsY = [0, 80, 176, 288, 400, 512];

  pCtx.strokeStyle = '#363636';
  pCtx.lineWidth = 2;
  for (const px of panelsX) {
    pCtx.beginPath();
    pCtx.moveTo(px, 0);
    pCtx.lineTo(px, 512);
    pCtx.stroke();
  }
  for (const py of panelsY) {
    pCtx.beginPath();
    pCtx.moveTo(0, py);
    pCtx.lineTo(512, py);
    pCtx.stroke();
  }

  // Flush aircraft rivets along panel boundaries
  pCtx.fillStyle = '#b8b8b8';
  for (let y = 12; y < 512; y += 16) {
    for (const px of panelsX) {
      if (px > 0 && px < 512) {
        pCtx.beginPath();
        pCtx.arc(px - 6, y, 1.4, 0, Math.PI * 2);
        pCtx.arc(px + 6, y, 1.4, 0, Math.PI * 2);
        pCtx.fill();
      }
    }
  }
  for (let x = 12; x < 512; x += 16) {
    for (const py of panelsY) {
      if (py > 0 && py < 512) {
        pCtx.beginPath();
        pCtx.arc(x, py - 6, 1.4, 0, Math.PI * 2);
        pCtx.arc(x, py + 6, 1.4, 0, Math.PI * 2);
        pCtx.fill();
      }
    }
  }

  // Inspection louver hatch
  pCtx.strokeStyle = '#404040';
  pCtx.strokeRect(120, 104, 72, 48);
  for (let ly = 112; ly <= 144; ly += 6) {
    pCtx.fillStyle = '#2a2a2a';
    pCtx.fillRect(128, ly, 56, 2.5);
  }

  const fuselageBump = (() => {
    const tex = new THREE.CanvasTexture(panelHeightCanvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    return register(tex, false, 2);
  })();

  // Tangent-space Normal Map derived from panel heightfield (linear)
  const fuselageNormalMap = (() => {
    const src = pCtx.getImageData(0, 0, 512, 512).data;
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d')!;
    const out = ctx.createImageData(512, 512);
    const strength = 2.6;
    for (let y = 0; y < 512; y++) {
      for (let x = 0; x < 512; x++) {
        const xm = (x + 511) & 511;
        const xp = (x + 1) & 511;
        const ym = (y + 511) & 511;
        const yp = (y + 1) & 511;
        const hL = src[(y * 512 + xm) * 4] / 255;
        const hR = src[(y * 512 + xp) * 4] / 255;
        const hU = src[(ym * 512 + x) * 4] / 255;
        const hD = src[(yp * 512 + x) * 4] / 255;
        const dx = (hL - hR) * strength;
        const dy = (hU - hD) * strength;
        const dz = 1.0;
        const invLen = 1 / Math.hypot(dx, dy, dz);
        const idx = (y * 512 + x) * 4;
        out.data[idx] = Math.round((dx * invLen * 0.5 + 0.5) * 255);
        out.data[idx + 1] = Math.round((dy * invLen * 0.5 + 0.5) * 255);
        out.data[idx + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
        out.data[idx + 3] = 255;
      }
    }
    ctx.putImageData(out, 0, 0);
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    return register(tex, false, 2);
  })();

  // Fuselage Roughness Map: sleek painted panels (~0.85 multiplier) vs rougher seams (~1.35)
  const fuselageRoughnessMap = (() => {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#cfcfcf';
    ctx.fillRect(0, 0, 512, 512);

    // Subtle per-panel sheen differences
    for (let i = 0; i < panelsX.length - 1; i++) {
      for (let j = 0; j < panelsY.length - 1; j++) {
        const shade = 195 + ((i * 7 + j * 13) % 28);
        ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
        ctx.fillRect(
          panelsX[i] + 2,
          panelsY[j] + 2,
          panelsX[i + 1] - panelsX[i] - 4,
          panelsY[j + 1] - panelsY[j] - 4,
        );
      }
    }

    // Seams & louvers slightly rougher
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    for (const px of panelsX) {
      ctx.beginPath();
      ctx.moveTo(px, 0);
      ctx.lineTo(px, 512);
      ctx.stroke();
    }
    for (const py of panelsY) {
      ctx.beginPath();
      ctx.moveTo(0, py);
      ctx.lineTo(512, py);
      ctx.stroke();
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    return register(tex, false, 2);
  })();

  // Fuselage Metalness Map: high metalness across alloy skin, slightly lower inside grime seams
  const fuselageMetalnessMap = (() => {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#f2f2f2';
    ctx.fillRect(0, 0, 512, 512);
    ctx.strokeStyle = '#9a9a9a';
    ctx.lineWidth = 2.5;
    for (const px of panelsX) {
      ctx.beginPath();
      ctx.moveTo(px, 0);
      ctx.lineTo(px, 512);
      ctx.stroke();
    }
    for (const py of panelsY) {
      ctx.beginPath();
      ctx.moveTo(0, py);
      ctx.lineTo(512, py);
      ctx.stroke();
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    return register(tex, false, 2);
  })();

  // Matte Powder-Coat Landing Gear Normal & Roughness Maps (linear)
  const matteGearNormalMap = (() => {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;
    const img = ctx.createImageData(256, 256);
    for (let i = 0; i < 256 * 256; i++) {
      const idx = i * 4;
      img.data[idx] = 112 + Math.floor(Math.random() * 32);
      img.data[idx + 1] = 112 + Math.floor(Math.random() * 32);
      img.data[idx + 2] = 248;
      img.data[idx + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    return register(tex, false, 4);
  })();

  const matteGearRoughnessMap = (() => {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ebebeb';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 2200; i++) {
      const v = 225 + Math.floor(Math.random() * 30);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    return register(tex, false, 4);
  })();

  const tireTreadBumpMap = (() => {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#505050';
    ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = '#c8c8c8';
    for (let x = 0; x < 256; x += 24) {
      ctx.fillRect(x, 0, 14, 256);
    }
    ctx.fillStyle = '#383838';
    for (let y = 0; y < 256; y += 32) {
      ctx.fillRect(0, y, 256, 4);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    return register(tex, false, 3);
  })();

  // 2. Subtle Fuselage Panel Shading Overlay (albedo tint neutral)
  const fuselageDetailMap = (() => {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 512, 512);

    ctx.strokeStyle = 'rgba(0,0,0,0.08)';
    ctx.lineWidth = 1.5;
    for (const px of [96, 224, 340, 448]) {
      ctx.beginPath();
      ctx.moveTo(px, 0);
      ctx.lineTo(px, 512);
      ctx.stroke();
    }
    for (const py of [80, 176, 288, 400]) {
      ctx.beginPath();
      ctx.moveTo(0, py);
      ctx.lineTo(512, py);
      ctx.stroke();
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    return register(tex, true, 2);
  })();

  // 3. Rotor Blade Composite & Yellow Tip Map (sRGB)
  const rotorBladeMap = (() => {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#1f242c';
    ctx.fillRect(0, 0, 512, 128);

    // Carbon weave subtle stripes
    ctx.fillStyle = '#282f3a';
    for (let x = 0; x < 450; x += 8) {
      ctx.fillRect(x, 0, 3, 128);
    }

    // Leading edge titanium erosion strip
    ctx.fillStyle = '#64748b';
    ctx.fillRect(0, 0, 470, 18);

    // High-vis yellow safety tip + red stripe (like Image 1 & Image 3)
    ctx.fillStyle = '#facc15';
    ctx.fillRect(456, 0, 56, 128);
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(448, 0, 8, 128);

    const tex = new THREE.CanvasTexture(canvas);
    return register(tex, true);
  })();

  // 4. Spinning Main Rotor Motion-Blur Disc (sRGB)
  const rotorBlurDiscMap = (() => {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, 512, 512);

    const cx = 256;
    const cy = 256;

    // Subtle radial swept disc
    const grad = ctx.createRadialGradient(cx, cy, 24, cx, cy, 250);
    grad.addColorStop(0.0, 'rgba(30, 35, 42, 0.0)');
    grad.addColorStop(0.16, 'rgba(30, 35, 42, 0.16)');
    grad.addColorStop(0.84, 'rgba(35, 42, 52, 0.24)');
    grad.addColorStop(0.91, 'rgba(250, 204, 21, 0.48)');
    grad.addColorStop(0.97, 'rgba(250, 204, 21, 0.55)');
    grad.addColorStop(1.0, 'rgba(250, 204, 21, 0.0)');

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, 250, 0, Math.PI * 2);
    ctx.fill();

    // Motion-blur blade wedges
    for (let i = 0; i < 4; i++) {
      const baseAngle = (i * Math.PI) / 2;
      for (let s = 0; s < 14; s++) {
        const a0 = baseAngle + s * 0.032;
        const a1 = a0 + 0.034;
        const alpha = (1 - s / 14) * 0.22;
        ctx.fillStyle = `rgba(20, 24, 30, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, 232, a0, a1);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = `rgba(250, 204, 21, ${(alpha * 1.6).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(cx, cy, 246, a0, a1);
        ctx.arc(cx, cy, 224, a1, a0, true);
        ctx.closePath();
        ctx.fill();
      }
    }

    const tex = new THREE.CanvasTexture(canvas);
    return register(tex, true);
  })();

  // 5. Tail Rotor Blur Disc
  const tailBlurDiscMap = (() => {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;
    const cx = 128;
    const cy = 128;

    const grad = ctx.createRadialGradient(cx, cy, 12, cx, cy, 124);
    grad.addColorStop(0.0, 'rgba(25, 30, 36, 0.0)');
    grad.addColorStop(0.25, 'rgba(25, 30, 36, 0.2)');
    grad.addColorStop(0.84, 'rgba(30, 36, 44, 0.3)');
    grad.addColorStop(0.93, 'rgba(239, 68, 68, 0.45)');
    grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, 124, 0, Math.PI * 2);
    ctx.fill();

    const tex = new THREE.CanvasTexture(canvas);
    return register(tex, true);
  })();

  // 6. Cockpit Avionics MFD Displays
  const cockpitMfdMap = (() => {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#090d14';
    ctx.fillRect(0, 0, 512, 256);

    const drawMfd = (x: number, y: number, w: number, h: number, mode: 'pfd' | 'nav') => {
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 3;
      ctx.strokeRect(x, y, w, h);

      if (mode === 'pfd') {
        // Artificial horizon
        ctx.fillStyle = '#0369a1';
        ctx.fillRect(x + 14, y + 14, w - 28, (h - 28) * 0.52);
        ctx.fillStyle = '#78350f';
        ctx.fillRect(x + 14, y + 14 + (h - 28) * 0.52, w - 28, (h - 28) * 0.48);
        ctx.strokeStyle = '#22c55e';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x + 28, y + h / 2);
        ctx.lineTo(x + w - 28, y + h / 2);
        ctx.stroke();
      } else {
        // Radar / Navigation ring
        ctx.strokeStyle = '#10b981';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(x + w / 2, y + h / 2, 46, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(x + w / 2, y + h / 2, 24, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = '#f59e0b';
        ctx.fillRect(x + w / 2 - 3, y + h / 2 - 3, 6, 6);
      }
    };

    drawMfd(20, 24, 140, 148, 'pfd');
    drawMfd(184, 24, 144, 148, 'nav');
    drawMfd(352, 24, 140, 148, 'pfd');

    // Lower switch panel LEDs
    for (let sx = 32; sx < 480; sx += 24) {
      ctx.fillStyle = sx % 48 === 0 ? '#22c55e' : '#f59e0b';
      ctx.fillRect(sx, 198, 10, 6);
    }

    const tex = new THREE.CanvasTexture(canvas);
    return register(tex, true);
  })();

  // 7. Helipad Concrete & Yellow H Marking
  const helipadMap = (() => {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#3f444d';
    ctx.fillRect(0, 0, 512, 512);

    // Concrete grain
    for (let i = 0; i < 4500; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 512;
      const v = 50 + Math.floor(Math.random() * 34);
      ctx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
      ctx.fillRect(x, y, 2, 2);
    }

    // Outer octagon/circle ring
    ctx.strokeStyle = '#eab308';
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.arc(256, 256, 206, 0, Math.PI * 2);
    ctx.stroke();

    // Dashed inner warning ring
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 5;
    ctx.setLineDash([18, 14]);
    ctx.beginPath();
    ctx.arc(256, 256, 174, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Crisp 'H'
    ctx.fillStyle = '#eab308';
    ctx.fillRect(178, 148, 32, 216);
    ctx.fillRect(302, 148, 32, 216);
    ctx.fillRect(178, 240, 156, 32);

    const tex = new THREE.CanvasTexture(canvas);
    return register(tex, true);
  })();

  // 8. Soft Radial Downwash Mist / Spray Sprite
  const sprayParticleMap = (() => {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
    grad.addColorStop(0.0, 'rgba(255, 255, 255, 0.95)');
    grad.addColorStop(0.35, 'rgba(241, 245, 249, 0.55)');
    grad.addColorStop(0.7, 'rgba(226, 232, 240, 0.16)');
    grad.addColorStop(1.0, 'rgba(226, 232, 240, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);

    const tex = new THREE.CanvasTexture(canvas);
    return register(tex, true);
  })();

  // 9. Alpine Terrain Grass / Rock Texture
  const terrainGrassMap = (() => {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#48593c';
    ctx.fillRect(0, 0, 512, 512);

    for (let i = 0; i < 6000; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 512;
      const shade = Math.random();
      ctx.fillStyle =
        shade > 0.65 ? '#5b6e49' : shade > 0.3 ? '#3b4931' : '#656054';
      ctx.fillRect(x, y, 3 + Math.random() * 4, 3 + Math.random() * 4);
    }

    const tex = new THREE.CanvasTexture(canvas);
    return register(tex, true, 18);
  })();

  // 10. Desert Sand Texture
  const terrainSandMap = (() => {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#b99d77';
    ctx.fillRect(0, 0, 512, 512);

    // Wind ripples
    for (let y = 0; y < 512; y += 6) {
      ctx.fillStyle = y % 12 === 0 ? 'rgba(255,235,205,0.12)' : 'rgba(92,70,42,0.1)';
      ctx.fillRect(0, y, 512, 2);
    }
    for (let i = 0; i < 4000; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 512;
      ctx.fillStyle = Math.random() > 0.5 ? 'rgba(130,104,70,0.22)' : 'rgba(235,212,175,0.22)';
      ctx.fillRect(x, y, 2, 2);
    }

    const tex = new THREE.CanvasTexture(canvas);
    return register(tex, true, 22);
  })();

  // 11. Harbor Concrete Quay Texture
  const terrainConcreteMap = (() => {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#6c727d';
    ctx.fillRect(0, 0, 512, 512);

    ctx.strokeStyle = 'rgba(30, 36, 44, 0.35)';
    ctx.lineWidth = 3;
    for (let i = 0; i <= 512; i += 128) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, 512);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(512, i);
      ctx.stroke();
    }

    for (let i = 0; i < 3500; i++) {
      const x = Math.random() * 512;
      const y = Math.random() * 512;
      const v = 90 + Math.floor(Math.random() * 35);
      ctx.fillStyle = `rgb(${v},${v + 2},${v + 6})`;
      ctx.fillRect(x, y, 2, 2);
    }

    const tex = new THREE.CanvasTexture(canvas);
    return register(tex, true, 12);
  })();

  // 12. Water Ripple Normal Map (linear)
  const waterNormalMap = (() => {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;
    const img = ctx.createImageData(256, 256);
    for (let y = 0; y < 256; y++) {
      for (let x = 0; x < 256; x++) {
        const u = (x / 256) * Math.PI * 2;
        const v = (y / 256) * Math.PI * 2;
        const dx =
          Math.cos(u * 4 + v * 2) * 0.35 +
          Math.cos(u * 9 - v * 5) * 0.25 +
          Math.sin(u * 13 + v * 11) * 0.15;
        const dy =
          Math.sin(v * 5 + u * 3) * 0.35 +
          Math.sin(v * 8 - u * 6) * 0.25 +
          Math.cos(v * 14 - u * 9) * 0.15;
        const idx = (y * 256 + x) * 4;
        img.data[idx] = Math.floor((dx * 0.5 + 0.5) * 255);
        img.data[idx + 1] = Math.floor((dy * 0.5 + 0.5) * 255);
        img.data[idx + 2] = 240;
        img.data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    return register(tex, false, 16);
  })();

  return {
    fuselageBump,
    fuselageNormalMap,
    fuselageRoughnessMap,
    fuselageMetalnessMap,
    fuselageDetailMap,
    matteGearNormalMap,
    matteGearRoughnessMap,
    tireTreadBumpMap,
    rotorBladeMap,
    rotorBlurDiscMap,
    tailBlurDiscMap,
    cockpitMfdMap,
    helipadMap,
    sprayParticleMap,
    terrainGrassMap,
    terrainSandMap,
    terrainConcreteMap,
    waterNormalMap,
    dispose: () => {
      created.forEach((t) => t.dispose());
    },
  };
}
