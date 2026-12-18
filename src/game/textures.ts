import * as THREE from 'three';
import { CAMO_LIST, CamoId, ZONE_MAPS, ZoneMapId } from './types';

export interface ProceduralTextures {
  hazardStripe: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  camos: Record<CamoId, THREE.CanvasTexture>;
  grounds: Record<ZoneMapId, THREE.CanvasTexture>;
}

function buildCamoTexture(camoId: CamoId, maxAnisotropy: number): THREE.CanvasTexture {
  const cfg = CAMO_LIST.find((c) => c.id === camoId) || CAMO_LIST[0];
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = cfg.primary;
  ctx.fillRect(0, 0, 512, 512);

  // Organic military camouflage patches (deterministic seeded pseudo-random)
  let seed = camoId.charCodeAt(0) * 137 + camoId.charCodeAt(1) * 53;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < 42; i++) {
    ctx.fillStyle = i % 2 === 0 ? cfg.secondary : cfg.pattern;
    ctx.beginPath();
    const cx = rand() * 512;
    const cy = rand() * 512;
    const rx = 24 + rand() * 56;
    const ry = 18 + rand() * 44;
    ctx.ellipse(cx, cy, rx, ry, rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }

  // Subtle brushed metal & armor panel seams
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.28)';
  ctx.lineWidth = 3;
  for (let p = 0; p <= 512; p += 128) {
    ctx.strokeRect(p + 2, 2, 124, 252);
    ctx.strokeRect(p + 2, 258, 124, 252);
  }

  // Rivets along seams
  ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
  for (let x = 10; x < 512; x += 32) {
    for (let y = 10; y < 512; y += 64) {
      ctx.fillRect(x, y, 3, 3);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function buildGroundTexture(mapId: ZoneMapId, maxAnisotropy: number): THREE.CanvasTexture {
  const cfg = ZONE_MAPS[mapId];
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = cfg.groundBase;
  ctx.fillRect(0, 0, 512, 512);

  let seed = mapId.charCodeAt(0) * 97 + 31;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  // Terrain patches & gravel grain
  for (let i = 0; i < 65; i++) {
    ctx.fillStyle = cfg.groundAccent;
    ctx.globalAlpha = 0.25 + rand() * 0.35;
    ctx.beginPath();
    ctx.ellipse(rand() * 512, rand() * 512, 18 + rand() * 50, 14 + rand() * 40, rand() * 3, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  for (let i = 0; i < 3600; i++) {
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.09)';
    ctx.fillRect(rand() * 512, rand() * 512, 2, 2);
  }

  // Subtle tactical grid lines
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.14)';
  ctx.lineWidth = 2;
  for (let p = 0; p <= 512; p += 128) {
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, 512);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(512, p);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(72, 72);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTextures {
  // Hazard stripe texture for explosive barrels
  const hazCanvas = document.createElement('canvas');
  hazCanvas.width = 256;
  hazCanvas.height = 256;
  const hctx = hazCanvas.getContext('2d')!;
  hctx.fillStyle = '#b91c1c';
  hctx.fillRect(0, 0, 256, 256);
  hctx.fillStyle = '#f59e0b';
  for (let i = -256; i < 512; i += 48) {
    hctx.beginPath();
    hctx.moveTo(i, 96);
    hctx.lineTo(i + 24, 96);
    hctx.lineTo(i + 72, 160);
    hctx.lineTo(i + 48, 160);
    hctx.closePath();
    hctx.fill();
  }
  hctx.fillStyle = '#1e293b';
  hctx.fillRect(0, 0, 256, 26);
  hctx.fillRect(0, 230, 256, 26);
  const hazardStripe = new THREE.CanvasTexture(hazCanvas);
  hazardStripe.colorSpace = THREE.SRGBColorSpace;
  hazardStripe.anisotropy = maxAnisotropy;

  // Radial contact shadow
  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = 128;
  shadowCanvas.height = 128;
  const sctx = shadowCanvas.getContext('2d')!;
  const grad = sctx.createRadialGradient(64, 64, 6, 64, 64, 62);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.72)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.35)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  sctx.fillStyle = grad;
  sctx.fillRect(0, 0, 128, 128);
  const contactShadow = new THREE.CanvasTexture(shadowCanvas);
  contactShadow.colorSpace = THREE.SRGBColorSpace;

  const camos = {
    forest: buildCamoTexture('forest', maxAnisotropy),
    desert: buildCamoTexture('desert', maxAnisotropy),
    arctic: buildCamoTexture('arctic', maxAnisotropy),
    obsidian: buildCamoTexture('obsidian', maxAnisotropy),
    gold: buildCamoTexture('gold', maxAnisotropy),
    crimson: buildCamoTexture('crimson', maxAnisotropy),
  };

  const grounds = {
    erangel: buildGroundTexture('erangel', maxAnisotropy),
    miramar: buildGroundTexture('miramar', maxAnisotropy),
    vikendi: buildGroundTexture('vikendi', maxAnisotropy),
    sanhok: buildGroundTexture('sanhok', maxAnisotropy),
  };

  return { hazardStripe, contactShadow, camos, grounds };
}
