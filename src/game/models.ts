import * as THREE from 'three';
import { ProceduralTextures } from './textures';
import { TankTuning, ZONE_MAPS, ZoneMapId } from './types';

export const ARENA_RADIUS = 240;

export function groundHeightAt(x: number, z: number): number {
  const dist = Math.hypot(x, z);
  if (dist <= ARENA_RADIUS + 3) {
    return 0;
  }
  const t = Math.min(1, (dist - (ARENA_RADIUS + 3)) / 65);
  const rim = t * t * (3 - 2 * t);
  const ridge =
    Math.sin(x * 0.025) * Math.cos(z * 0.025) * 11.5 +
    Math.sin(x * 0.065 + z * 0.05) * 4.5 +
    Math.cos(dist * 0.045) * 3.2;
  return rim * (16 + Math.max(0, ridge));
}

export interface RealisticTankRig {
  root: THREE.Group;
  hull: THREE.Group;
  turret: THREE.Group;
  barrels: THREE.Group[];
  muzzles: THREE.Object3D[];
  shieldMesh: THREE.Mesh;
  antenna: THREE.Mesh;
  roadWheels: THREE.Mesh[];
  laserBeam?: THREE.Mesh;
  teamRing: THREE.Mesh;
  stickerMeshes: THREE.Mesh[];
}

export function createRealisticTank(
  tuning: TankTuning,
  textures: ProceduralTextures,
  teamColorHex?: number,
  stickerTexture?: THREE.Texture | null,
): RealisticTankRig {
  const root = new THREE.Group();
  const model = tuning.model || 't90';

  let hullScaleX = tuning.hull === 'heavy' ? 1.15 : tuning.hull === 'scout' ? 0.88 : 1.0;
  let hullScaleZ = tuning.hull === 'heavy' ? 1.1 : tuning.hull === 'scout' ? 0.92 : 1.0;

  if (model === 'abrams') {
    hullScaleX = Math.max(hullScaleX, 1.12);
    hullScaleZ = Math.max(hullScaleZ, 1.08);
  } else if (model === 'k2') {
    hullScaleX = Math.min(hullScaleX, 0.94);
  }

  // Contact shadow
  const shadowGeo = new THREE.PlaneGeometry(5.4 * hullScaleX, 6.4 * hullScaleZ);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadow = new THREE.Mesh(
    shadowGeo,
    new THREE.MeshBasicMaterial({
      map: textures.contactShadow,
      transparent: true,
      depthWrite: false,
      opacity: 0.62,
    }),
  );
  shadow.position.y = 0.025;
  root.add(shadow);

  // Team Ring
  const ringGeo = new THREE.RingGeometry(2.45 * hullScaleX, 2.64 * hullScaleX, 32);
  ringGeo.rotateX(-Math.PI / 2);
  const teamRing = new THREE.Mesh(
    ringGeo,
    new THREE.MeshBasicMaterial({
      color: teamColorHex ?? 0x38bdf8,
      transparent: true,
      opacity: teamColorHex ? 0.72 : 0.45,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  teamRing.position.y = 0.04;
  root.add(teamRing);

  const hull = new THREE.Group();
  hull.scale.set(hullScaleX, 1, hullScaleZ);
  root.add(hull);

  const camoTex = textures.camos[tuning.camo] || textures.camos.forest;
  const armorMat = new THREE.MeshStandardMaterial({
    map: camoTex,
    roughness: 0.46,
    metalness: 0.45,
  });
  const steelDarkMat = new THREE.MeshStandardMaterial({
    color: 0x1e242b,
    roughness: 0.62,
    metalness: 0.72,
  });
  const rubberTrackMat = new THREE.MeshStandardMaterial({
    color: 0x111418,
    roughness: 0.9,
    metalness: 0.08,
  });
  const gunSteelMat = new THREE.MeshStandardMaterial({
    color: 0x475569,
    roughness: 0.24,
    metalness: 0.92,
  });
  const opticGlassMat = new THREE.MeshStandardMaterial({
    color: 0x22d3ee,
    emissive: 0x0ea5e9,
    emissiveIntensity: 1.6,
    roughness: 0.1,
    metalness: 0.2,
  });
  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xfef3c7,
    emissive: 0xfde68a,
    emissiveIntensity: 2.0,
    roughness: 0.15,
  });

  // 1. Primary Sloped Composite Hull
  const hullShape = new THREE.Shape();
  hullShape.moveTo(-1.12, -2.08);
  hullShape.lineTo(1.12, -2.08);
  hullShape.lineTo(1.28, -1.35);
  hullShape.lineTo(1.28, 1.48);
  hullShape.lineTo(0.95, 2.26);
  hullShape.lineTo(-0.95, 2.26);
  hullShape.lineTo(-1.28, 1.48);
  hullShape.lineTo(-1.28, -1.35);
  hullShape.closePath();

  const hullGeo = new THREE.ExtrudeGeometry(hullShape, {
    depth: 0.64,
    bevelEnabled: true,
    bevelThickness: 0.1,
    bevelSize: 0.08,
    bevelSegments: 2,
  });
  hullGeo.rotateX(Math.PI / 2);
  const hullMesh = new THREE.Mesh(hullGeo, armorMat);
  hullMesh.position.y = 0.98;
  hullMesh.castShadow = true;
  hullMesh.receiveShadow = true;
  hull.add(hullMesh);

  // Sloped Front Glacis Plate
  const glacis = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.22, 1.08), armorMat);
  glacis.position.set(0, 0.92, 1.74);
  glacis.rotation.x = 0.34;
  glacis.castShadow = true;
  hull.add(glacis);

  const driverVisor = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.12, 0.18), opticGlassMat);
  driverVisor.position.set(0, 1.08, 1.32);
  hull.add(driverVisor);

  [-0.86, 0.86].forEach((hx) => {
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.14, 10), headlightMat);
    lamp.rotation.x = Math.PI / 2;
    lamp.position.set(hx, 0.86, 2.18);
    hull.add(lamp);
  });

  // 2. Track Assemblies, 12 Road Wheels & Side Skirts
  const roadWheels: THREE.Mesh[] = [];
  const wheelGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.42, 14);
  wheelGeo.rotateZ(Math.PI / 2);
  const hubGeo = new THREE.CylinderGeometry(0.14, 0.14, 0.46, 10);
  hubGeo.rotateZ(Math.PI / 2);

  [-1.38, 1.38].forEach((sideX) => {
    const belt = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.66, 4.4), rubberTrackMat);
    belt.position.set(sideX, 0.38, 0.04);
    belt.castShadow = true;
    belt.receiveShadow = true;
    hull.add(belt);

    for (let w = 0; w < 6; w++) {
      const wz = -1.66 + w * 0.67;
      const wheel = new THREE.Mesh(wheelGeo, steelDarkMat);
      wheel.position.set(sideX + Math.sign(sideX) * 0.06, 0.32, wz);
      const hub = new THREE.Mesh(hubGeo, armorMat);
      wheel.add(hub);
      hull.add(wheel);
      roadWheels.push(wheel);
    }

    for (let s = 0; s < 5; s++) {
      const sz = -1.56 + s * 0.78;
      const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.46, 0.72), armorMat);
      skirt.position.set(sideX + Math.sign(sideX) * 0.29, 0.7, sz);
      skirt.castShadow = true;
      hull.add(skirt);
    }

    const guard = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.14, 0.5), steelDarkMat);
    guard.position.set(sideX, 0.78, 2.22);
    guard.rotation.x = 0.28;
    hull.add(guard);
  });

  // Engine Deck & Fuel Drums
  const engineDeck = new THREE.Mesh(new THREE.BoxGeometry(1.78, 0.12, 1.08), steelDarkMat);
  engineDeck.position.set(0, 1.06, -1.46);
  hull.add(engineDeck);

  if (tuning.fuelDrums) {
    const drumGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.86, 14);
    drumGeo.rotateZ(Math.PI / 2);
    [-0.58, 0.58].forEach((dx) => {
      const drum = new THREE.Mesh(drumGeo, armorMat);
      drum.position.set(dx, 0.92, -2.26);
      drum.castShadow = true;
      hull.add(drum);
      const strap = new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.025, 6, 14), steelDarkMat);
      strap.rotation.y = Math.PI / 2;
      strap.position.set(dx, 0.92, -2.26);
      hull.add(strap);
    });
  }

  // ERA Bricks
  if (tuning.eraArmor) {
    for (let bx = -0.82; bx <= 0.82; bx += 0.41) {
      const brick = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.15, 0.36), armorMat);
      brick.position.set(bx, 1.04, 1.9);
      brick.rotation.x = 0.34;
      brick.castShadow = true;
      hull.add(brick);
    }
  }

  // 3. Pro Tank Turret Variants
  const turret = new THREE.Group();
  turret.position.set(0, 1.08, -0.05);
  hull.add(turret);

  const turretShape = new THREE.Shape();
  if (model === 'abrams') {
    // Wide flat-sided Abrams wedge turret with deep rear ammo bustle
    turretShape.moveTo(-1.12, -1.65);
    turretShape.lineTo(1.12, -1.65);
    turretShape.lineTo(1.26, 0.45);
    turretShape.lineTo(0.88, 1.42);
    turretShape.lineTo(-0.88, 1.42);
    turretShape.lineTo(-1.26, 0.45);
    turretShape.closePath();
  } else if (model === 'leopard') {
    // Sharp Leopard 2A7 arrowhead turret
    turretShape.moveTo(-1.02, -1.42);
    turretShape.lineTo(1.02, -1.42);
    turretShape.lineTo(1.24, 0.1);
    turretShape.lineTo(0.55, 1.68);
    turretShape.lineTo(-0.55, 1.68);
    turretShape.lineTo(-1.24, 0.1);
    turretShape.closePath();
  } else if (model === 'terminator') {
    // Low wide unmanned/remote fire-support turret
    turretShape.moveTo(-1.16, -1.05);
    turretShape.lineTo(1.16, -1.05);
    turretShape.lineTo(1.16, 0.95);
    turretShape.lineTo(-1.16, 0.95);
    turretShape.closePath();
  } else if (model === 'k2') {
    // Sleek K2 Panther angled turret
    turretShape.moveTo(-0.92, -1.26);
    turretShape.lineTo(0.92, -1.26);
    turretShape.lineTo(1.12, 0.15);
    turretShape.lineTo(0.48, 1.38);
    turretShape.lineTo(-0.48, 1.38);
    turretShape.lineTo(-1.12, 0.15);
    turretShape.closePath();
  } else {
    // T-90M sculpted turret
    turretShape.moveTo(-0.98, -1.28);
    turretShape.lineTo(0.98, -1.28);
    turretShape.lineTo(1.22, -0.25);
    turretShape.lineTo(0.96, 1.08);
    turretShape.lineTo(0.45, 1.34);
    turretShape.lineTo(-0.45, 1.34);
    turretShape.lineTo(-0.96, 1.08);
    turretShape.lineTo(-1.22, -0.25);
    turretShape.closePath();
  }

  const turretDepth = model === 'terminator' ? 0.36 : model === 'abrams' ? 0.64 : 0.56;
  const turretGeo = new THREE.ExtrudeGeometry(turretShape, {
    depth: turretDepth,
    bevelEnabled: true,
    bevelThickness: 0.1,
    bevelSize: 0.09,
    bevelSegments: 2,
  });
  turretGeo.rotateX(Math.PI / 2);
  const turretMesh = new THREE.Mesh(turretGeo, armorMat);
  turretMesh.position.y = turretDepth + 0.04;
  turretMesh.castShadow = true;
  turretMesh.receiveShadow = true;
  turret.add(turretMesh);

  // Model-Specific Pro Equipment
  if (model === 'terminator') {
    // Quad Ataka Missile Pods on turret flanks
    const podMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.4, metalness: 0.75 });
    const tipMat = new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.3, metalness: 0.4 });
    [-1.44, 1.44].forEach((px) => {
      const pod = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.48, 1.38), podMat);
      pod.position.set(px, 0.56, 0.1);
      pod.castShadow = true;
      turret.add(pod);
      [-0.1, 0.1].forEach((ox) => {
        [-0.1, 0.1].forEach((oy) => {
          const nose = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.12, 8), tipMat);
          nose.rotation.x = Math.PI / 2;
          nose.position.set(px + ox, 0.56 + oy, 0.82);
          turret.add(nose);
        });
      });
    });
  } else {
    // Rear Bustle Rack
    const bustle = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.36, 0.58), steelDarkMat);
    bustle.position.set(0, 0.42, -1.52);
    bustle.castShadow = true;
    turret.add(bustle);
  }

  // ERA Cheek Armor
  if (tuning.eraArmor && model !== 'terminator') {
    [-0.96, 0.96].forEach((cx) => {
      const cheek = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.38, 0.72), armorMat);
      cheek.position.set(cx, 0.38, 0.88);
      cheek.rotation.y = Math.sign(cx) * -0.42;
      cheek.castShadow = true;
      turret.add(cheek);
    });
  }

  // Cupola + Hatch
  const cupola = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.42, 0.24, 14), armorMat);
  cupola.position.set(-0.42, turretDepth + 0.16, -0.28);
  cupola.castShadow = true;
  turret.add(cupola);

  const hatch = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.08, 12), steelDarkMat);
  hatch.position.set(-0.42, turretDepth + 0.3, -0.28);
  turret.add(hatch);

  // Gunner Thermal Sight
  const opticBox = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.28, 0.42), steelDarkMat);
  opticBox.position.set(0.54, turretDepth + 0.16, 0.52);
  const opticLens = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.16, 0.05), opticGlassMat);
  opticLens.position.set(0.54, turretDepth + 0.16, 0.73);
  turret.add(opticBox, opticLens);

  // Smoke Grenade Launchers
  if (tuning.smokeLaunchers) {
    [-1.2, 1.2].forEach((sx) => {
      for (let t = 0; t < 3; t++) {
        const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.34, 8), steelDarkMat);
        tube.position.set(sx, 0.45 + t * 0.07, 0.32 + t * 0.1);
        tube.rotation.x = Math.PI / 3;
        tube.rotation.z = -Math.sign(sx) * 0.45;
        turret.add(tube);
      }
    });
  }

  // Commander Roof Machine Gun
  if (tuning.roofMg) {
    const mgMount = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.28, 8), steelDarkMat);
    mgMount.position.set(-0.42, turretDepth + 0.4, -0.05);
    const mgBody = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.16, 0.65), steelDarkMat);
    mgBody.position.set(-0.42, turretDepth + 0.54, 0.12);
    const mgBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.035, 0.85, 8), gunSteelMat);
    mgBarrel.rotation.x = Math.PI / 2;
    mgBarrel.position.set(-0.42, turretDepth + 0.56, 0.72);
    turret.add(mgMount, mgBody, mgBarrel);
  }

  // Whip Radio Antenna
  const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.026, 1.9, 6), steelDarkMat);
  antenna.position.set(0.75, turretDepth + 0.94, -1.05);
  turret.add(antenna);

  // 4. Custom Photo/Sticker Decal Plates (Mounted cleanly on Turret Sides & Front Glacis)
  const stickerMeshes: THREE.Mesh[] = [];
  const stickerMat = new THREE.MeshStandardMaterial({
    map: stickerTexture || null,
    color: 0xffffff,
    roughness: 0.35,
    metalness: 0.1,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    visible: Boolean(stickerTexture),
  });

  // Left & Right Turret Flank Sticker Badges
  const sideStickerGeo = new THREE.PlaneGeometry(0.88, 0.52);
  const leftSticker = new THREE.Mesh(sideStickerGeo, stickerMat);
  leftSticker.position.set(-1.26, 0.38, -0.35);
  leftSticker.rotation.y = -Math.PI / 2;

  const rightSticker = new THREE.Mesh(sideStickerGeo, stickerMat);
  rightSticker.position.set(1.26, 0.38, -0.35);
  rightSticker.rotation.y = Math.PI / 2;

  // Top Turret Roof Emblem Sticker
  const roofSticker = new THREE.Mesh(new THREE.PlaneGeometry(0.85, 0.85), stickerMat);
  roofSticker.position.set(0.18, turretDepth + 0.16, -0.38);
  roofSticker.rotation.x = -Math.PI / 2;

  turret.add(leftSticker, rightSticker, roofSticker);
  stickerMeshes.push(leftSticker, rightSticker, roofSticker);

  // 5. Gun Mantlet & Barrel Systems
  const mantlet = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.44, 0.56), armorMat);
  mantlet.position.set(0, 0.36, 1.28);
  mantlet.castShadow = true;
  turret.add(mantlet);

  const barrels: THREE.Group[] = [];
  const muzzles: THREE.Object3D[] = [];
  const effectiveGun = model === 'terminator' ? 'twin40' : tuning.gun;

  if (effectiveGun === 'twin40') {
    [-0.24, 0.24].forEach((bx) => {
      const bGroup = new THREE.Group();
      bGroup.position.set(bx, 0.36, 1.35);

      const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.115, 2.4, 12), gunSteelMat);
      tube.rotation.x = Math.PI / 2;
      tube.position.z = 1.18;
      tube.castShadow = true;
      bGroup.add(tube);

      const flashHider = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.095, 0.28, 10), steelDarkMat);
      flashHider.rotation.x = Math.PI / 2;
      flashHider.position.z = 2.4;
      bGroup.add(flashHider);

      const muzzle = new THREE.Object3D();
      muzzle.position.set(0, 0, 2.58);
      bGroup.add(muzzle);

      turret.add(bGroup);
      barrels.push(bGroup);
      muzzles.push(muzzle);
    });
  } else if (effectiveGun === 'siege152') {
    const bGroup = new THREE.Group();
    bGroup.position.set(0, 0.36, 1.35);

    const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 1.25, 14), armorMat);
    sleeve.rotation.x = Math.PI / 2;
    sleeve.position.z = 0.62;
    sleeve.castShadow = true;
    bGroup.add(sleeve);

    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.175, 2.95, 14), gunSteelMat);
    tube.rotation.x = Math.PI / 2;
    tube.position.z = 1.5;
    tube.castShadow = true;
    bGroup.add(tube);

    const muzzleBrake = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.34, 0.48), steelDarkMat);
    muzzleBrake.position.z = 2.98;
    muzzleBrake.castShadow = true;
    bGroup.add(muzzleBrake);

    const muzzle = new THREE.Object3D();
    muzzle.position.set(0, 0, 3.28);
    bGroup.add(muzzle);

    turret.add(bGroup);
    barrels.push(bGroup);
    muzzles.push(muzzle);
  } else {
    const barrelLen = model === 'leopard' ? 3.2 : 2.85;
    const bGroup = new THREE.Group();
    bGroup.position.set(0, 0.36, 1.35);

    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.138, barrelLen, 14), gunSteelMat);
    tube.rotation.x = Math.PI / 2;
    tube.position.z = barrelLen / 2;
    tube.castShadow = true;
    bGroup.add(tube);

    const evacuator = new THREE.Mesh(new THREE.CylinderGeometry(0.175, 0.175, 0.65, 14), armorMat);
    evacuator.rotation.x = Math.PI / 2;
    evacuator.position.z = 1.25;
    evacuator.castShadow = true;
    bGroup.add(evacuator);

    const muzzleTip = new THREE.Mesh(new THREE.CylinderGeometry(0.135, 0.125, 0.24, 12), steelDarkMat);
    muzzleTip.rotation.x = Math.PI / 2;
    muzzleTip.position.z = barrelLen;
    bGroup.add(muzzleTip);

    const muzzle = new THREE.Object3D();
    muzzle.position.set(0, 0, barrelLen + 0.18);
    bGroup.add(muzzle);

    turret.add(bGroup);
    barrels.push(bGroup);
    muzzles.push(muzzle);
  }

  // Tactical Laser Sight
  let laserBeam: THREE.Mesh | undefined;
  if (tuning.laserSight) {
    const laserGeo = new THREE.CylinderGeometry(0.016, 0.016, 30, 6);
    laserGeo.rotateX(Math.PI / 2);
    laserGeo.translate(0, 0, 15);
    laserBeam = new THREE.Mesh(
      laserGeo,
      new THREE.MeshBasicMaterial({
        color: 0xef4444,
        transparent: true,
        opacity: 0.35,
        depthWrite: false,
      }),
    );
    laserBeam.position.set(0.54, turretDepth + 0.16, 0.75);
    turret.add(laserBeam);
  }

  // Energy Shield Dome
  const shieldMesh = new THREE.Mesh(
    new THREE.SphereGeometry(3.0 * hullScaleX, 24, 18),
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 0.65,
      transparent: true,
      opacity: 0.16,
      roughness: 0.15,
      depthWrite: false,
    }),
  );
  shieldMesh.position.y = 1.05;
  shieldMesh.visible = false;
  root.add(shieldMesh);

  return {
    root,
    hull,
    turret,
    barrels,
    muzzles,
    shieldMesh,
    antenna,
    roadWheels,
    laserBeam,
    teamRing,
    stickerMeshes,
  };
}

export interface ObstacleCollider {
  x: number;
  z: number;
  radius: number;
  isBarrel: boolean;
  hp: number;
  maxHp: number;
  mesh: THREE.Object3D;
  exploded: boolean;
}

export interface ArenaWorld {
  group: THREE.Group;
  obstacles: ObstacleCollider[];
  beacons: THREE.Object3D[];
  blueZoneMesh: THREE.Mesh;
}

export function createMapEnvironment(
  mapId: ZoneMapId,
  textures: ProceduralTextures,
): ArenaWorld {
  const cfg = ZONE_MAPS[mapId];
  const group = new THREE.Group();
  const obstacles: ObstacleCollider[] = [];
  const beacons: THREE.Object3D[] = [];

  // 1. Huge 780m x 780m Undulating Terrain
  const terrainGeo = new THREE.PlaneGeometry(780, 780, 130, 130);
  terrainGeo.rotateX(-Math.PI / 2);
  const posAttr = terrainGeo.attributes.position;
  const colors = new Float32Array(posAttr.count * 3);
  const cFlat = new THREE.Color(cfg.groundBase);
  const cSlope = new THREE.Color(cfg.rockColor);
  const cTmp = new THREE.Color();

  for (let i = 0; i < posAttr.count; i++) {
    const vx = posAttr.getX(i);
    const vz = posAttr.getZ(i);
    const vy = groundHeightAt(vx, vz);
    posAttr.setY(i, vy);
    const t = Math.min(1, vy / 13.5);
    cTmp.lerpColors(cFlat, cSlope, t);
    colors[i * 3] = cTmp.r;
    colors[i * 3 + 1] = cTmp.g;
    colors[i * 3 + 2] = cTmp.b;
  }
  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  terrainGeo.computeVertexNormals();

  const terrainMesh = new THREE.Mesh(
    terrainGeo,
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.94,
      metalness: 0.04,
    }),
  );
  terrainMesh.receiveShadow = true;
  group.add(terrainMesh);

  // 2. Vast 480m Diameter Combat Plateau
  const deckGeo = new THREE.CylinderGeometry(ARENA_RADIUS + 2, ARENA_RADIUS + 5, 0.1, 80);
  const deckMesh = new THREE.Mesh(
    deckGeo,
    new THREE.MeshStandardMaterial({
      map: textures.grounds[mapId],
      roughness: 0.86,
      metalness: 0.1,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  deckMesh.position.y = 0.02;
  deckMesh.receiveShadow = true;
  group.add(deckMesh);

  // 3. PUBG Blue Zone Forcefield Cylinder
  const zoneGeo = new THREE.CylinderGeometry(1, 1, 42, 72, 1, true);
  const zoneMat = new THREE.MeshBasicMaterial({
    color: 0x0ea5e9,
    transparent: true,
    opacity: 0.22,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const blueZoneMesh = new THREE.Mesh(zoneGeo, zoneMat);
  blueZoneMesh.position.y = 21;
  blueZoneMesh.scale.set(ARENA_RADIUS, 1, ARENA_RADIUS);
  group.add(blueZoneMesh);

  // 4. Instanced Natural Perimeter Boulders (220) & Trees (200)
  const dummy = new THREE.Object3D();
  const instColor = new THREE.Color();

  const boulderCount = 220;
  const boulderGeo = new THREE.DodecahedronGeometry(3.4, 1);
  const boulders = new THREE.InstancedMesh(
    boulderGeo,
    new THREE.MeshStandardMaterial({
      color: cfg.rockColor,
      roughness: 0.9,
      metalness: 0.06,
      flatShading: true,
    }),
    boulderCount,
  );
  boulders.castShadow = true;
  boulders.receiveShadow = true;
  for (let i = 0; i < boulderCount; i++) {
    const angle = (i / boulderCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.08;
    const dist = ARENA_RADIUS + 6 + Math.random() * 88;
    const bx = Math.cos(angle) * dist;
    const bz = Math.sin(angle) * dist;
    const by = groundHeightAt(bx, bz);
    const s = 0.9 + Math.random() * 2.8;
    dummy.position.set(bx, by + s * 0.9, bz);
    dummy.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    dummy.scale.set(s * 1.2, s * 0.9, s);
    dummy.updateMatrix();
    boulders.setMatrixAt(i, dummy.matrix);
    instColor.set(cfg.rockColor).offsetHSL(0, 0, (Math.random() - 0.5) * 0.12);
    boulders.setColorAt(i, instColor);
  }
  boulders.instanceMatrix.needsUpdate = true;
  if (boulders.instanceColor) boulders.instanceColor.needsUpdate = true;
  boulders.computeBoundingSphere();
  group.add(boulders);

  const treeCount = 200;
  const treeGeo = new THREE.ConeGeometry(2.4, 7.2, 7);
  const trees = new THREE.InstancedMesh(
    treeGeo,
    new THREE.MeshStandardMaterial({
      color: cfg.foliageColor,
      roughness: 0.88,
      flatShading: true,
    }),
    treeCount,
  );
  trees.castShadow = true;
  trees.receiveShadow = true;
  for (let i = 0; i < treeCount; i++) {
    const angle = (i / treeCount) * Math.PI * 2 + Math.random() * 0.12;
    const dist = ARENA_RADIUS + 3 + Math.random() * 68;
    const tx = Math.cos(angle) * dist;
    const tz = Math.sin(angle) * dist;
    const ty = groundHeightAt(tx, tz);
    const s = 0.8 + Math.random() * 1.1;
    dummy.position.set(tx, ty + 3.4 * s, tz);
    dummy.rotation.set(0, Math.random() * Math.PI, 0);
    dummy.scale.set(s, s, s);
    dummy.updateMatrix();
    trees.setMatrixAt(i, dummy.matrix);
    instColor.set(cfg.foliageColor).offsetHSL(0, 0, (Math.random() - 0.5) * 0.08);
    trees.setColorAt(i, instColor);
  }
  trees.instanceMatrix.needsUpdate = true;
  if (trees.instanceColor) trees.instanceColor.needsUpdate = true;
  trees.computeBoundingSphere();
  group.add(trees);

  // 5. 33 Tactical Compounds across the 480m Warzone
  const metalMat = new THREE.MeshStandardMaterial({
    color: mapId === 'miramar' ? 0x92400e : mapId === 'vikendi' ? 0x64748b : 0x334155,
    roughness: 0.52,
    metalness: 0.68,
  });
  const concreteMat = new THREE.MeshStandardMaterial({
    color: mapId === 'sanhok' ? 0x4b5548 : mapId === 'miramar' ? 0x9a7b56 : 0x475569,
    roughness: 0.85,
    metalness: 0.12,
  });

  const compoundCoords: [number, number, number][] = [
    [0, 0, 5.2],
    [-34, -30, 4.0],
    [34, -30, 4.0],
    [-34, 30, 4.0],
    [34, 30, 4.0],
    [0, -64, 4.4],
    [0, 64, 4.4],
    [-64, 0, 4.4],
    [64, 0, 4.4],
    [-82, -78, 4.2],
    [82, -78, 4.2],
    [-82, 78, 4.2],
    [82, 78, 4.2],
    [-118, 28, 4.5],
    [118, -28, 4.5],
    [28, -118, 4.5],
    [-28, 118, 4.5],
    [-132, -108, 4.8],
    [132, -108, 4.8],
    [-132, 108, 4.8],
    [132, 108, 4.8],
    [0, -148, 5.0],
    [0, 148, 5.0],
    [-148, 0, 5.0],
    [148, 0, 5.0],
    [-178, -62, 4.2],
    [178, 62, 4.2],
    [-62, 178, 4.2],
    [62, -178, 4.2],
    [-92, -162, 4.0],
    [92, 162, 4.0],
    [-162, 92, 4.0],
    [162, -92, 4.0],
  ];

  compoundCoords.forEach(([cx, cz, rad], idx) => {
    const cg = new THREE.Group();
    cg.position.set(cx, 0, cz);

    if (idx === 0) {
      const base = new THREE.Mesh(new THREE.CylinderGeometry(4.6, 5.3, 3.2, 8), concreteMat);
      base.position.y = 1.6;
      base.castShadow = true;
      base.receiveShadow = true;
      cg.add(base);

      const roof = new THREE.Mesh(new THREE.CylinderGeometry(3.1, 4.6, 1.3, 8), metalMat);
      roof.position.y = 3.85;
      roof.castShadow = true;
      cg.add(roof);

      const dish = new THREE.Mesh(
        new THREE.ConeGeometry(2.2, 1.3, 12, 1, true),
        new THREE.MeshStandardMaterial({
          color: 0x94a3b8,
          side: THREE.DoubleSide,
          metalness: 0.7,
          roughness: 0.3,
        }),
      );
      dish.position.y = 5.6;
      dish.rotation.x = Math.PI * 0.75;
      cg.add(dish);
      beacons.push(dish);
    } else if (mapId === 'vikendi' || mapId === 'miramar') {
      const silo = new THREE.Mesh(new THREE.CylinderGeometry(rad * 0.78, rad * 0.85, 5.0, 16), metalMat);
      silo.position.y = 2.5;
      silo.castShadow = true;
      silo.receiveShadow = true;
      cg.add(silo);

      const dome = new THREE.Mesh(
        new THREE.SphereGeometry(rad * 0.78, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2),
        concreteMat,
      );
      dome.position.y = 5.0;
      dome.castShadow = true;
      cg.add(dome);
    } else {
      const block = new THREE.Mesh(new THREE.BoxGeometry(rad * 1.65, 4.0, rad * 1.65), concreteMat);
      block.position.y = 2.0;
      block.castShadow = true;
      block.receiveShadow = true;
      cg.add(block);

      const cap = new THREE.Mesh(new THREE.BoxGeometry(rad * 1.75, 0.65, rad * 1.75), metalMat);
      cap.position.y = 4.3;
      cap.castShadow = true;
      cg.add(cap);
    }

    group.add(cg);
    obstacles.push({
      x: cx,
      z: cz,
      radius: rad,
      isBarrel: false,
      hp: 99999,
      maxHp: 99999,
      mesh: cg,
      exploded: false,
    });
  });

  // 6. 26 Explosive Hazard Barrels distributed across sectors
  const barrelMat = new THREE.MeshStandardMaterial({
    map: textures.hazardStripe,
    roughness: 0.4,
    metalness: 0.55,
  });
  const barrelCapMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.65, metalness: 0.7 });

  const barrelCoords: [number, number][] = [
    [-16, 12],
    [16, -12],
    [-16, -14],
    [16, 14],
    [-44, 18],
    [44, -18],
    [18, -44],
    [-18, 44],
    [-74, -44],
    [74, 44],
    [-58, 72],
    [58, -72],
    [-98, 16],
    [98, -16],
    [16, -98],
    [-16, 98],
    [-115, -75],
    [115, 75],
    [-140, 42],
    [140, -42],
    [42, -140],
    [-42, 140],
    [-165, -24],
    [165, 24],
    [-85, 138],
    [85, -138],
  ];

  barrelCoords.forEach(([bx, bz]) => {
    const bg = new THREE.Group();
    bg.position.set(bx, 0, bz);

    const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.82, 0.82, 1.9, 14), barrelMat);
    drum.position.y = 0.95;
    drum.castShadow = true;
    drum.receiveShadow = true;
    bg.add(drum);

    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.8, 0.06, 8, 16), barrelCapMat);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 1.88;
    bg.add(rim);

    group.add(bg);
    obstacles.push({
      x: bx,
      z: bz,
      radius: 1.0,
      isBarrel: true,
      hp: 32,
      maxHp: 32,
      mesh: bg,
      exploded: false,
    });
  });

  return { group, obstacles, beacons, blueZoneMesh };
}
