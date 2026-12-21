import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { soundEngine } from './audio';
import {
  ARENA_RADIUS,
  ArenaWorld,
  createMapEnvironment,
  createRealisticTank,
  ObstacleCollider,
  RealisticTankRig,
} from './models';
import {
  MatchStatePayload,
  MultiplayerClient,
  RemotePlayerSnapshot,
  ServerKillEvent,
  ServerShotEvent,
} from './network';
import { createProceduralTextures, ProceduralTextures } from './textures';
import {
  CameraMode,
  CAMO_LIST,
  DEFAULT_TUNING,
  EnemyKind,
  FACTION_INFO,
  GamePhase,
  HudSnapshot,
  KillFeedItem,
  loadSavedProfile,
  MatchMode,
  PRO_TANKS,
  RadarActor,
  RoomState,
  saveProfile,
  TankTuning,
  TeamId,
  UPGRADE_OPTIONS,
  UpgradeLevels,
  ZONE_MAPS,
  ZoneMapId,
} from './types';
import { executeServerCode, ServerCodeApi } from './serverCodes';

interface Projectile {
  active: boolean;
  fromPlayer: boolean;
  team: 'blue' | 'red';
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  damage: number;
  radius: number;
  life: number;
  mesh: THREE.Mesh;
}

interface SoloEnemy {
  id: number;
  kind: EnemyKind;
  name: string;
  x: number;
  z: number;
  vx: number;
  vz: number;
  hullYaw: number;
  turretYaw: number;
  hp: number;
  maxHp: number;
  speed: number;
  radius: number;
  fireTimer: number;
  fireCooldown: number;
  hitFlash: number;
  strafePhase: number;
  rig: RealisticTankRig;
}

interface RemoteTankEntity {
  id: string;
  name: string;
  team: 'blue' | 'red';
  tuningKey: string;
  targetX: number;
  targetZ: number;
  x: number;
  z: number;
  targetHullYaw: number;
  targetTurretYaw: number;
  hullYaw: number;
  turretYaw: number;
  alive: boolean;
  hp: number;
  maxHp: number;
  rig: RealisticTankRig;
}

interface PickupEntity {
  kind: 'credit' | 'heal' | 'shield' | 'overdrive';
  x: number;
  z: number;
  value: number;
  life: number;
  mesh: THREE.Group;
}

interface Particle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  scale: number;
  gravity: number;
  color: THREE.Color;
}

interface ShockwaveRing {
  active: boolean;
  life: number;
  maxLife: number;
  maxRadius: number;
  mesh: THREE.Mesh;
}

// Pre-allocated math objects (Zero GC inside render loop)
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _mat4 = new THREE.Matrix4();
const _quat = new THREE.Quaternion();
const _scaleVec = new THREE.Vector3();
const _euler = new THREE.Euler();
const _aimPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -1.0);
const _raycaster = new THREE.Raycaster();
const _ndc = new THREE.Vector2();

function shortestAngleDiff(current: number, target: number): number {
  let diff = ((target - current + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

function tuningSignature(t: TankTuning): string {
  const stLen = t.stickerDataUrl ? t.stickerDataUrl.length : 0;
  const stTail = t.stickerDataUrl ? t.stickerDataUrl.slice(-12) : 'none';
  return `${t.model || 't90'}_${t.hull}_${t.gun}_${t.camo}_${t.eraArmor}_${t.smokeLaunchers}_${t.fuelDrums}_${t.roofMg}_${t.laserSight}_${stLen}_${stTail}`;
}

export class ArenaGameEngine {
  private container: HTMLElement;
  private onHudUpdate: (snapshot: HudSnapshot) => void;
  private onContextLost?: () => void;

  private renderer!: THREE.WebGLRenderer;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private textures!: ProceduralTextures;
  private isSoftwareGl = false;
  private frameId = 0;
  private disposed = false;
  private clock = new THREE.Clock();

  private mapWorld: ArenaWorld | null = null;
  private obstacles: ObstacleCollider[] = [];
  private beacons: THREE.Object3D[] = [];
  private blueZoneMesh!: THREE.Mesh;

  private playerRig!: RealisticTankRig;
  private reticleMesh!: THREE.Group;
  private muzzleLight!: THREE.PointLight;
  private explosionLight!: THREE.PointLight;
  private stickerTextureCache = new Map<string, THREE.Texture>();

  private projectiles: Projectile[] = [];
  private soloEnemies: SoloEnemy[] = [];
  private remoteTanks = new Map<string, RemoteTankEntity>();
  private pickups: PickupEntity[] = [];
  private shockwaves: ShockwaveRing[] = [];
  private particles: Particle[] = [];
  private particleMesh!: THREE.InstancedMesh;

  // Profile & Tuning
  private mapId: ZoneMapId = 'erangel';
  private faction: TeamId = 'blue';
  private tuning: TankTuning;
  private playerName: string;
  private highScore = 0;
  private bestWave = 1;
  private totalCareerKills = 0;

  // Game State
  private phase: GamePhase = 'menu';
  private mode: MatchMode = 'solo';
  private cameraMode: CameraMode = 'tactical';
  private autoAim = false;
  private rotatedPortrait = false;

  private myId = '';
  private myTeam: TeamId = 'blue';
  private myAlive = true;
  private netClient: MultiplayerClient | null = null;
  private netSendTimer = 0;

  private playerX = 0;
  private playerZ = 0;
  private playerVx = 0;
  private playerVz = 0;
  private hullYaw = 0;
  private turretYaw = 0;
  private recoilAmt = 0;
  private barrelToggle = 0;
  private dustTimer = 0;

  private hp = 150;
  private maxHp = 150;
  private shield = 50;
  private maxShield = 50;
  private shieldRegenDelay = 0;

  private score = 0;
  private credits = 0;
  private wave = 1;
  private combo = 1;
  private comboTimer = 0;
  private kills = 0;
  private deaths = 0;

  private blueScore = 0;
  private redScore = 0;
  private targetScore = 3;
  private matchWinner: string | null = null;

  private upgrades: UpgradeLevels = { armor: 1, cannon: 1, engine: 1, shield: 1 };

  private fireTimer = 0;
  private currentFireRate = 0.45;
  private dashTimer = 0;
  private dashCooldown = 0;
  private dashMaxCooldown = 2.6;
  private dashDirX = 0;
  private dashDirZ = 1;
  private invulnTimer = 0;

  private shockwaveCooldown = 0;
  private shockwaveMaxCooldown = 7.5;
  private smokeCooldown = 0;
  private smokeMaxCooldown = 9.0;
  private overdriveTimer = 0;

  // PUBG Shrinking Zone
  private zoneRadius = ARENA_RADIUS;
  private targetZoneRadius = 78;
  private zoneCenterX = 0;
  private zoneCenterZ = 0;
  private zoneTimer = 28;
  private zonePhase = 1;
  private outsideZone = false;

  // Server Console Code Modifiers
  private consoleOpen = false;
  private godMode = false;
  private speedMult = 1;
  private damageMult = 1;
  private fireRateMult = 1;
  private infiniteAbilities = false;
  private tripleShotOverride = false;
  private zoneFrozen = false;
  private tankScale = 1;

  // Solo spawning
  private spawnQueue: EnemyKind[] = [];
  private spawnTimer = 0;
  private nextEnemyId = 1;

  // Feed & Radar
  private killFeed: KillFeedItem[] = [];
  private nextFeedId = 1;

  // Camera
  private cameraShake = 0;
  private camPos = new THREE.Vector3(0, 26, 22);
  private camLook = new THREE.Vector3(0, 0, 0);
  private menuOrbitAngle = 0.6;
  private garageFocus = false;

  private announcement = '';
  private announcementTimer = 0;
  private lastHudEmit = 0;

  // Input
  private keys = new Set<string>();
  private mouseDown = false;
  private aimWorldX = 0;
  private aimWorldZ = 12;
  private hasMouseMoved = false;
  private virtualMoveX = 0;
  private virtualMoveZ = 0;
  private virtualFire = false;

  // Projectile materials
  private playerBulletGeo = new THREE.SphereGeometry(0.28, 8, 8);
  private blueBulletMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
  private redBulletMat = new THREE.MeshBasicMaterial({ color: 0xf43f5e });
  private amberBulletMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24 });

  constructor(
    container: HTMLElement,
    onHudUpdate: (snapshot: HudSnapshot) => void,
    onContextLost?: () => void,
  ) {
    this.container = container;
    this.onHudUpdate = onHudUpdate;
    this.onContextLost = onContextLost;

    const profile = loadSavedProfile();
    this.playerName = profile.playerName;
    this.highScore = profile.highScore;
    this.bestWave = profile.bestWave;
    this.totalCareerKills = profile.totalKills;
    this.tuning = { ...profile.tuning };
    this.mapId = profile.mapId;
    this.faction = profile.faction || 'blue';
    this.myTeam = this.faction;

    this.initThree();
    this.bindEvents();
    this.emitHud(true);
    this.startLoop();
  }

  private detectSoftwareWebGL(): boolean {
    try {
      const probe = document.createElement('canvas');
      const gl = probe.getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    } catch {
      return true;
    }
  }

  private initThree(): void {
    this.isSoftwareGl = this.detectSoftwareWebGL();
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.setSize(width, height);
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2),
    );
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(48, width / height, 0.5, 680);
    this.camera.position.copy(this.camPos);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    // 3-Point Warm/Cool Lighting Rig
    const hemi = new THREE.HemisphereLight(0x93c5fd, 0x1e293b, 0.9);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff1d6, 2.25);
    keyLight.position.set(85, 130, 68);
    keyLight.castShadow = !this.isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 15;
    keyLight.shadow.camera.far = 360;
    const d = 165;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    this.scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.72);
    rimLight.position.set(-40, 28, -44);
    this.scene.add(rimLight);

    this.muzzleLight = new THREE.PointLight(0xfbbf24, 0, 16, 2);
    this.scene.add(this.muzzleLight);

    this.explosionLight = new THREE.PointLight(0xf97316, 0, 26, 2);
    this.scene.add(this.explosionLight);

    this.textures = createProceduralTextures(
      this.renderer.capabilities.getMaxAnisotropy(),
    );

    // Load Map
    this.loadMap(this.mapId);

    // Build Player Tank
    this.rebuildPlayerTank();

    // Aim Reticle
    this.reticleMesh = new THREE.Group();
    const outerR = new THREE.Mesh(
      new THREE.RingGeometry(0.95, 1.18, 24),
      new THREE.MeshBasicMaterial({
        color: 0xf59e0b,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
      }),
    );
    outerR.rotation.x = -Math.PI / 2;
    const innerDot = new THREE.Mesh(
      new THREE.CircleGeometry(0.22, 12),
      new THREE.MeshBasicMaterial({ color: 0xfef08a, side: THREE.DoubleSide }),
    );
    innerDot.rotation.x = -Math.PI / 2;
    this.reticleMesh.add(outerR, innerDot);
    this.reticleMesh.position.set(0, 0.08, 12);
    this.scene.add(this.reticleMesh);

    // Pre-allocated Projectile Pool (110)
    for (let i = 0; i < 110; i++) {
      const mesh = new THREE.Mesh(this.playerBulletGeo, this.amberBulletMat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.projectiles.push({
        active: false,
        fromPlayer: true,
        team: 'blue',
        x: 0,
        y: 1.0,
        z: 0,
        vx: 0,
        vz: 0,
        damage: 25,
        radius: 0.45,
        life: 0,
        mesh,
      });
    }

    // Shockwave Ring Pool
    for (let i = 0; i < 5; i++) {
      const ringMesh = new THREE.Mesh(
        new THREE.RingGeometry(0.75, 1.0, 36),
        new THREE.MeshBasicMaterial({
          color: 0xf59e0b,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0,
          depthWrite: false,
        }),
      );
      ringMesh.rotation.x = -Math.PI / 2;
      ringMesh.position.y = 0.16;
      ringMesh.visible = false;
      this.scene.add(ringMesh);
      this.shockwaves.push({
        active: false,
        life: 0,
        maxLife: 0.48,
        maxRadius: 15,
        mesh: ringMesh,
      });
    }

    // Instanced Particle Pool (320 particles for smoke + explosions + sparks)
    const pCount = 320;
    const pGeo = new THREE.DodecahedronGeometry(0.34, 0);
    const pMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.particleMesh = new THREE.InstancedMesh(pGeo, pMat, pCount);
    this.particleMesh.frustumCulled = false;
    this.scene.add(this.particleMesh);
    for (let i = 0; i < pCount; i++) {
      this.particles.push({
        active: false,
        x: 0,
        y: -50,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 0,
        maxLife: 0.5,
        scale: 0,
        gravity: 16,
        color: new THREE.Color(0xffffff),
      });
      _mat4.makeScale(0, 0, 0);
      this.particleMesh.setMatrixAt(i, _mat4);
      this.particleMesh.setColorAt(i, new THREE.Color(0xffffff));
    }
    this.particleMesh.instanceMatrix.needsUpdate = true;

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }
  }

  private loadMap(mapId: ZoneMapId): void {
    this.mapId = mapId;
    const cfg = ZONE_MAPS[mapId];
    this.scene.background = new THREE.Color(cfg.skyColor);
    this.scene.fog = new THREE.FogExp2(cfg.fogColor, cfg.fogDensity);

    if (this.mapWorld) {
      this.scene.remove(this.mapWorld.group);
      this.mapWorld.group.traverse((obj) => {
        const m = obj as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
        if (m.material) {
          if (Array.isArray(m.material)) m.material.forEach((mt) => mt.dispose());
          else m.material.dispose();
        }
      });
    }

    this.mapWorld = createMapEnvironment(mapId, this.textures);
    this.obstacles = this.mapWorld.obstacles;
    this.beacons = this.mapWorld.beacons;
    this.blueZoneMesh = this.mapWorld.blueZoneMesh;
    this.scene.add(this.mapWorld.group);
  }

  private getStickerTexture(dataUrl: string | null | undefined): THREE.Texture | null {
    if (!dataUrl || typeof dataUrl !== 'string') return null;
    if (this.stickerTextureCache.has(dataUrl)) {
      return this.stickerTextureCache.get(dataUrl)!;
    }
    const tex = new THREE.Texture();
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    const img = new Image();
    img.onload = () => {
      tex.image = img;
      tex.needsUpdate = true;
    };
    img.src = dataUrl;
    if (this.stickerTextureCache.size > 16) {
      const firstKey = this.stickerTextureCache.keys().next().value;
      if (firstKey) {
        this.stickerTextureCache.get(firstKey)?.dispose();
        this.stickerTextureCache.delete(firstKey);
      }
    }
    this.stickerTextureCache.set(dataUrl, tex);
    return tex;
  }

  private rebuildPlayerTank(): void {
    if (this.playerRig) {
      this.scene.remove(this.playerRig.root);
      this.playerRig.root.traverse((obj) => {
        const m = obj as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
        if (m.material) {
          if (Array.isArray(m.material)) m.material.forEach((mt) => mt.dispose());
          else m.material.dispose();
        }
      });
    }
    const stickerTex = this.getStickerTexture(this.tuning.stickerDataUrl);
    this.playerRig = createRealisticTank(
      this.tuning,
      this.textures,
      this.myTeam === 'red' ? 0xf43f5e : 0x38bdf8,
      stickerTex,
    );
    this.playerRig.root.position.set(this.playerX, 0, this.playerZ);
    this.playerRig.root.scale.setScalar(this.tankScale);
    this.scene.add(this.playerRig.root);
  }

  public setConsoleOpen(open: boolean): void {
    this.consoleOpen = open;
    if (open) {
      this.mouseDown = false;
      this.keys.clear();
    }
  }

  public executeConsoleCode(rawCode: string): { ok: boolean; code: string; message: string } {
    const api: ServerCodeApi = {
      toggleGodMode: () => {
        this.godMode = !this.godMode;
        if (this.godMode) this.hp = this.maxHp;
        this.emitHud(true);
        return this.godMode;
      },
      restoreFullHp: () => {
        this.hp = this.maxHp;
        this.emitHud(true);
        return Math.round(this.hp);
      },
      restoreFullShield: () => {
        this.shield = this.maxShield;
        this.emitHud(true);
        return Math.round(this.shield);
      },
      setDamageMult: (m) => {
        this.damageMult = m;
        return this.damageMult;
      },
      getDamageMult: () => this.damageMult,
      setFireRateMult: (m) => {
        this.fireRateMult = m;
        return this.fireRateMult;
      },
      getFireRateMult: () => this.fireRateMult,
      toggleTripleShot: () => {
        this.tripleShotOverride = !this.tripleShotOverride;
        return this.tripleShotOverride;
      },
      toggleInfiniteAbilities: () => {
        this.infiniteAbilities = !this.infiniteAbilities;
        if (this.infiniteAbilities) {
          this.dashCooldown = 0;
          this.smokeCooldown = 0;
          this.shockwaveCooldown = 0;
        }
        this.emitHud(true);
        return this.infiniteAbilities;
      },
      activateOverdrive: (seconds) => {
        this.overdriveTimer = Math.max(this.overdriveTimer, seconds);
        soundEngine.playPickup();
        this.emitHud(true);
      },
      resetCooldowns: () => {
        this.dashCooldown = 0;
        this.smokeCooldown = 0;
        this.shockwaveCooldown = 0;
        soundEngine.playPickup();
        this.emitHud(true);
      },
      setSpeedMult: (m) => {
        this.speedMult = m;
        return this.speedMult;
      },
      getSpeedMult: () => this.speedMult,
      setTankScale: (s) => {
        this.tankScale = s;
        if (this.playerRig) this.playerRig.root.scale.setScalar(s);
        return this.tankScale;
      },
      resetTankMods: () => {
        this.speedMult = 1;
        this.tankScale = 1;
        if (this.playerRig) this.playerRig.root.scale.setScalar(1);
      },
      switchTankModel: (model) => {
        const spec = PRO_TANKS.find((p) => p.id === model) || PRO_TANKS[0];
        this.tuning = { ...this.tuning, model: spec.id, hull: spec.defaultHull, gun: spec.defaultGun };
        this.rebuildPlayerTank();
        this.maxHp = this.computeBaseMaxHp();
        this.hp = Math.min(this.maxHp, this.hp + 30);
        this.persistProfile();
        this.emitHud(true);
        return spec.name;
      },
      cycleSpecialTank: () => {
        const next = this.tuning.model === 'k2' ? 'terminator' : 'k2';
        return api.switchTankModel(next);
      },
      switchGun: (gun) => {
        this.tuning = { ...this.tuning, gun };
        this.rebuildPlayerTank();
        this.persistProfile();
        return gun === 'siege152' ? '152mm Siege' : gun === 'twin40' ? '40mm Qo‘shaloq' : '120mm Silliq';
      },
      switchCamo: (camo) => {
        this.tuning = { ...this.tuning, camo };
        this.rebuildPlayerTank();
        this.persistProfile();
        return CAMO_LIST.find((c) => c.id === camo)?.name || camo;
      },
      cycleStealthCamo: () => {
        const next = this.tuning.camo === 'arctic' ? 'obsidian' : 'arctic';
        return api.switchCamo(next);
      },
      enableAllTuningModules: () => {
        this.tuning = {
          ...this.tuning,
          eraArmor: true,
          smokeLaunchers: true,
          fuelDrums: true,
          roofMg: true,
          laserSight: true,
        };
        this.rebuildPlayerTank();
        this.maxHp = this.computeBaseMaxHp();
        this.hp = this.maxHp;
        this.persistProfile();
        this.emitHud(true);
      },
      maxAllUpgrades: () => {
        this.upgrades = { armor: 8, cannon: 8, engine: 6, shield: 6 };
        this.maxHp = this.computeBaseMaxHp() + 7 * 40;
        this.hp = this.maxHp;
        this.maxShield = 50 + 5 * 22;
        this.shield = this.maxShield;
        this.emitHud(true);
      },
      spawnCheatEnemy: (kind) => {
        if (this.mode !== 'solo' || this.phase !== 'playing') return false;
        this.spawnSoloEnemy(kind);
        this.emitHud(true);
        return true;
      },
      killAllEnemies: () => {
        const count = this.soloEnemies.length;
        for (let i = this.soloEnemies.length - 1; i >= 0; i--) {
          const e = this.soloEnemies[i];
          this.damageSoloEnemy(e, e.hp + 9999, 'Server Kod');
        }
        this.spawnQueue = [];
        this.emitHud(true);
        return count;
      },
      skipToNextWave: () => {
        if (this.mode !== 'solo') return 0;
        for (const e of this.soloEnemies) this.scene.remove(e.rig.root);
        this.soloEnemies = [];
        this.wave += 1;
        if (this.wave > this.bestWave) {
          this.bestWave = this.wave;
          this.persistProfile();
        }
        this.restoreBarrels();
        this.phase = 'playing';
        this.beginSoloWave(this.wave);
        this.emitHud(true);
        return this.wave;
      },
      detonateAllBarrels: () => {
        let count = 0;
        for (const obs of this.obstacles) {
          if (obs.isBarrel && !obs.exploded) {
            this.detonateBarrel(obs);
            count++;
          }
        }
        return count;
      },
      restoreAllBarrels: () => {
        let count = 0;
        for (const obs of this.obstacles) {
          if (obs.isBarrel) {
            if (obs.exploded) count++;
            obs.exploded = false;
            obs.hp = obs.maxHp;
            obs.mesh.visible = true;
          }
        }
        return count;
      },
      addCredits: (amount) => {
        this.credits += amount;
        soundEngine.playPickup();
        this.emitHud(true);
        return this.credits;
      },
      spawnLootShower: () => {
        if (this.phase === 'menu' || this.phase === 'lobby') return 0;
        const kinds: ('credit' | 'heal' | 'shield' | 'overdrive')[] = [
          'credit',
          'heal',
          'shield',
          'overdrive',
          'credit',
          'heal',
        ];
        kinds.forEach((k, idx) => {
          const ang = (idx / kinds.length) * Math.PI * 2;
          this.spawnPickup(
            k,
            this.playerX + Math.cos(ang) * 7,
            this.playerZ + Math.sin(ang) * 7,
            k === 'credit' ? 60 : k === 'overdrive' ? 12 : 45,
          );
        });
        soundEngine.playPickup();
        return kinds.length;
      },
      switchMap: (mapId) => {
        this.setMap(mapId);
        return ZONE_MAPS[mapId].name;
      },
      toggleZoneFreeze: () => {
        this.zoneFrozen = !this.zoneFrozen;
        return this.zoneFrozen;
      },
      expandZoneFull: () => {
        this.zoneRadius = ARENA_RADIUS;
        this.targetZoneRadius = ARENA_RADIUS;
        this.zoneTimer = 60;
        this.outsideZone = false;
        this.emitHud(true);
      },
      teleportTo: (x, z, label) => {
        this.playerX = x;
        this.playerZ = z;
        this.playerVx = 0;
        this.playerVz = 0;
        this.playerRig.root.position.set(x, 0, z);
        this.spawnBurst(x, 1.2, z, 0x38bdf8, 18, 9);
        this.showAnnouncement(`TELEPORT: ${label.toUpperCase()}`);
        this.emitHud(true);
      },
      teleportRandomSafe: () => {
        const ang = Math.random() * Math.PI * 2;
        const r = Math.min(this.zoneRadius * 0.55, 110);
        const nx = this.zoneCenterX + Math.cos(ang) * r;
        const nz = this.zoneCenterZ + Math.sin(ang) * r;
        api.teleportTo(nx, nz, 'Xavfsiz nuqta');
        return { x: nx, z: nz };
      },
      setCamera: (mode) => {
        this.cameraMode = mode;
        this.emitHud(true);
      },
      toggleAutoAim: () => {
        this.autoAim = !this.autoAim;
        this.emitHud(true);
        return this.autoAim;
      },
      switchFaction: (team) => {
        this.setFaction(team);
        return FACTION_INFO[team].name;
      },
      resetAllServerCodes: () => {
        this.godMode = false;
        this.speedMult = 1;
        this.damageMult = 1;
        this.fireRateMult = 1;
        this.infiniteAbilities = false;
        this.tripleShotOverride = false;
        this.zoneFrozen = false;
        this.tankScale = 1;
        if (this.playerRig) this.playerRig.root.scale.setScalar(1);
        this.emitHud(true);
      },
    };
    const res = executeServerCode(rawCode, api);
    if (res.ok) {
      this.showAnnouncement(`[${res.code}] ${res.message}`);
    }
    return res;
  }

  public setRotatedPortrait(rotated: boolean): void {
    this.rotatedPortrait = rotated;
    this.handleResize();
  }

  public setGarageFocus(active: boolean): void {
    this.garageFocus = active;
  }

  public setMap(mapId: ZoneMapId): void {
    if (this.mapId === mapId) return;
    this.loadMap(mapId);
    this.persistProfile();
    this.emitHud(true);
  }

  public setFaction(team: TeamId): void {
    if (this.faction === team && this.myTeam === team) return;
    this.faction = team;
    this.myTeam = team;
    this.rebuildPlayerTank();
    this.persistProfile();
    this.emitHud(true);
  }

  public setTuning(next: TankTuning): void {
    this.tuning = { ...next };
    this.rebuildPlayerTank();
    this.persistProfile();
    this.emitHud(true);
  }

  public setPlayerName(name: string): void {
    this.playerName = name.trim().slice(0, 18) || 'Komandir';
    this.persistProfile();
  }

  public attachNetworkClient(client: MultiplayerClient, myId: string): void {
    this.netClient = client;
    this.myId = myId;
  }

  public setClientId(id: string): void {
    this.myId = id;
  }

  public handleResize = (): void => {
    if (this.disposed) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2),
    );
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (e.repeat) return;
    const tag = (e.target as HTMLElement)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    this.keys.add(e.code);

    if (e.code === 'Escape') {
      return;
    }

    if (this.phase !== 'playing') return;

    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'Space') {
      e.preventDefault();
      this.triggerDash();
    } else if (e.code === 'KeyE') {
      this.triggerShockwave();
    } else if (e.code === 'KeyQ') {
      this.triggerSmoke();
    } else if (e.code === 'KeyV' || e.code === 'KeyC') {
      this.cycleCameraMode();
    } else if (e.code === 'KeyF') {
      this.toggleAutoAim();
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private updateAimFromPointer(e: PointerEvent): void {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (this.rotatedPortrait) {
      // Container rotated 90deg clockwise
      const u = (e.clientY - rect.top) / rect.height;
      const v = 1 - (e.clientX - rect.left) / rect.width;
      _ndc.x = u * 2 - 1;
      _ndc.y = -(v * 2 - 1);
    } else {
      _ndc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      _ndc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    }
    _raycaster.setFromCamera(_ndc, this.camera);
    const hit = _raycaster.ray.intersectPlane(_aimPlane, _v1);
    if (hit && _v1.distanceTo(this.camera.position) < 280) {
      this.aimWorldX = _v1.x;
      this.aimWorldZ = _v1.z;
      this.hasMouseMoved = true;
    } else {
      // In 1st-person or 3rd-person low-angle views, project ray horizontally ahead
      _v2.copy(_raycaster.ray.direction);
      _v2.y = 0;
      if (_v2.lengthSq() > 0.0001) {
        _v2.normalize();
        this.aimWorldX = this.playerX + _v2.x * 85;
        this.aimWorldZ = this.playerZ + _v2.z * 85;
        this.hasMouseMoved = true;
      }
    }
  }

  private handlePointerMove = (e: PointerEvent): void => {
    if (e.pointerType === 'touch') return;
    this.updateAimFromPointer(e);
  };

  private handlePointerDown = (e: PointerEvent): void => {
    if (e.pointerType === 'touch') return;
    if (this.phase !== 'playing') return;
    if (e.button === 0) {
      this.mouseDown = true;
      this.updateAimFromPointer(e);
    } else if (e.button === 2) {
      this.triggerShockwave();
    }
  };

  private handlePointerUp = (e: PointerEvent): void => {
    if (e.button === 0) this.mouseDown = false;
  };

  private handleContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.onContextLost?.();
  };

  private bindEvents(): void {
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    const canvas = this.renderer.domElement;
    canvas.addEventListener('pointermove', this.handlePointerMove);
    canvas.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointerup', this.handlePointerUp);
    canvas.addEventListener('contextmenu', this.handleContextMenu);
    canvas.addEventListener('webglcontextlost', this.handleContextLost);
  }

  private unbindEvents(): void {
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    const canvas = this.renderer.domElement;
    canvas.removeEventListener('pointermove', this.handlePointerMove);
    canvas.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointerup', this.handlePointerUp);
    canvas.removeEventListener('contextmenu', this.handleContextMenu);
    canvas.removeEventListener('webglcontextlost', this.handleContextLost);
  }

  // --- Start Solo Mode ---
  public startSoloGame(): void {
    this.clearDynamicEntities();
    this.mode = 'solo';
    this.myTeam = this.faction;
    this.myAlive = true;
    this.rebuildPlayerTank();

    this.upgrades = { armor: 1, cannon: 1, engine: 1, shield: 1 };
    const baseHp = this.computeBaseMaxHp();
    this.maxHp = baseHp;
    this.hp = baseHp;
    this.maxShield = 50;
    this.shield = 50;
    this.score = 0;
    this.credits = 0;
    this.kills = 0;
    this.deaths = 0;
    this.wave = 1;
    this.combo = 1;
    this.comboTimer = 0;
    this.killFeed = [];

    this.playerX = 0;
    this.playerZ = 18;
    this.playerVx = 0;
    this.playerVz = 0;
    this.hullYaw = Math.PI;
    this.turretYaw = Math.PI;
    this.dashCooldown = 0;
    this.shockwaveCooldown = 0;
    this.smokeCooldown = 0;
    this.overdriveTimer = 0;
    this.invulnTimer = 1.2;

    this.zoneRadius = ARENA_RADIUS;
    this.targetZoneRadius = 165;
    this.zoneCenterX = 0;
    this.zoneCenterZ = 0;
    this.zoneTimer = 36;
    this.zonePhase = 1;
    this.outsideZone = false;

    this.restoreBarrels();
    this.phase = 'playing';
    this.beginSoloWave(1);
    this.emitHud(true);
  }

  // --- Start Multiplayer Match from Server ---
  public startMultiplayerMatch(data: {
    room: RoomState;
    zoneRadius: number;
    targetZoneRadius: number;
    zoneCenterX: number;
    zoneCenterZ: number;
    zoneTimer: number;
    players?: RemotePlayerSnapshot[];
  }): void {
    this.clearDynamicEntities();
    this.mode = data.room.mode;
    if (this.mapId !== data.room.mapId) {
      this.loadMap(data.room.mapId);
    }

    const me = data.room.members.find((m) => m.id === this.myId);
    this.myTeam = me?.team || this.faction;
    this.myAlive = true;
    if (me?.tuning) this.tuning = { ...me.tuning };
    this.rebuildPlayerTank();

    const baseHp = this.computeBaseMaxHp();
    this.maxHp = baseHp;
    this.hp = baseHp;
    this.maxShield = 50;
    this.shield = 50;
    this.kills = 0;
    this.deaths = 0;
    this.blueScore = 0;
    this.redScore = 0;
    this.targetScore = data.room.targetScore;
    this.matchWinner = null;
    this.killFeed = [];

    const spawnMe = data.players?.find((p) => p.id === this.myId);
    this.playerX = spawnMe ? spawnMe.x : 0;
    this.playerZ = spawnMe ? spawnMe.z : this.myTeam === 'blue' ? 95 : -95;
    this.hullYaw = spawnMe ? spawnMe.hullYaw : this.myTeam === 'blue' ? Math.PI : 0;
    this.turretYaw = spawnMe ? spawnMe.turretYaw : this.hullYaw;
    this.playerRig.root.position.set(this.playerX, 0, this.playerZ);
    this.playerVx = 0;
    this.playerVz = 0;
    this.dashCooldown = 0;
    this.shockwaveCooldown = 0;
    this.smokeCooldown = 0;

    if (data.players) {
      for (const p of data.players) {
        if (p.id !== this.myId) {
          this.upsertRemoteTank(p);
        }
      }
    }

    this.zoneRadius = data.zoneRadius;
    this.targetZoneRadius = data.targetZoneRadius;
    this.zoneCenterX = data.zoneCenterX;
    this.zoneCenterZ = data.zoneCenterZ;
    this.zoneTimer = data.zoneTimer;
    this.outsideZone = false;

    this.camPos.set(this.playerX, 26, this.playerZ + 22);
    this.camLook.set(this.playerX, 1.2, this.playerZ);

    this.restoreBarrels();
    this.phase = 'playing';
    const fLabel = FACTION_INFO[this.myTeam].short;
    this.showAnnouncement(
      this.mode === 'duel'
        ? `1 VS 1 (${fLabel}) JANG BOSHLANDI!`
        : `${this.mode === 'squad2' ? '2 VS 2' : '4 VS 4'} · ${fLabel} BOSHLANDI!`,
    );
    this.emitHud(true);
  }

  public applyServerMatchState(state: MatchStatePayload): void {
    if (this.mode === 'solo' || this.phase !== 'playing') return;

    this.blueScore = state.blueScore;
    this.redScore = state.redScore;
    this.zoneRadius = state.zoneRadius;
    this.targetZoneRadius = state.targetZoneRadius;
    this.zoneCenterX = state.zoneCenterX;
    this.zoneCenterZ = state.zoneCenterZ;
    this.zoneTimer = state.zoneTimer;

    const seenIds = new Set<string>();
    for (const p of state.players) {
      if (p.id === this.myId) {
        const wasDead = !this.myAlive;
        this.hp = p.hp;
        this.maxHp = p.maxHp;
        this.shield = p.shield;
        this.maxShield = p.maxShield;
        this.myAlive = p.alive;
        this.kills = p.kills;
        this.deaths = p.deaths;
        this.playerRig.root.visible = p.alive;
        if (wasDead && p.alive) {
          this.playerX = p.x;
          this.playerZ = p.z;
          this.hullYaw = p.hullYaw;
          this.turretYaw = p.turretYaw;
          this.showAnnouncement('QAYTA TUSHISH!');
        }
        continue;
      }

      seenIds.add(p.id);
      this.upsertRemoteTank(p);
    }

    for (const [id, ent] of this.remoteTanks.entries()) {
      if (!seenIds.has(id)) {
        this.scene.remove(ent.rig.root);
        this.remoteTanks.delete(id);
      }
    }
  }

  private upsertRemoteTank(p: RemotePlayerSnapshot): void {
    const sig = tuningSignature(p.tuning);
    let ent = this.remoteTanks.get(p.id);
    if (!ent || ent.tuningKey !== sig) {
      if (ent) this.scene.remove(ent.rig.root);
      const stickerTex = this.getStickerTexture(p.tuning.stickerDataUrl);
      const rig = createRealisticTank(
        p.tuning,
        this.textures,
        p.team === 'blue' ? 0x38bdf8 : 0xf43f5e,
        stickerTex,
      );
      rig.root.position.set(p.x, 0, p.z);
      this.scene.add(rig.root);
      ent = {
        id: p.id,
        name: p.name,
        team: p.team,
        tuningKey: sig,
        targetX: p.x,
        targetZ: p.z,
        x: p.x,
        z: p.z,
        targetHullYaw: p.hullYaw,
        targetTurretYaw: p.turretYaw,
        hullYaw: p.hullYaw,
        turretYaw: p.turretYaw,
        alive: p.alive,
        hp: p.hp,
        maxHp: p.maxHp,
        rig,
      };
      this.remoteTanks.set(p.id, ent);
    } else {
      ent.targetX = p.x;
      ent.targetZ = p.z;
      ent.targetHullYaw = p.hullYaw;
      ent.targetTurretYaw = p.turretYaw;
      ent.alive = p.alive;
      ent.hp = p.hp;
      ent.maxHp = p.maxHp;
    }
    ent.rig.root.visible = p.alive;
  }

  public applyServerShot(shot: ServerShotEvent): void {
    if (this.phase !== 'playing') return;
    if (shot.ownerId !== this.myId) {
      soundEngine.playEnemyShot();
    }
    this.spawnProjectile(
      shot.ownerId === this.myId,
      shot.team,
      shot.x,
      1.2,
      shot.z,
      shot.vx,
      shot.vz,
      shot.damage,
      shot.radius,
      shot.life,
      false, // visual-only in multiplayer since server resolves hits
    );
  }

  public applyServerHit(hit: { targetId: string; x: number; z: number; damage: number; impact?: boolean }): void {
    this.spawnBurst(
      hit.x,
      1.1,
      hit.z,
      hit.impact ? 0x94a3b8 : 0xf97316,
      hit.impact ? 6 : 10,
      hit.impact ? 5 : 8,
    );
    if (!hit.impact) {
      soundEngine.playHit();
    }
    if (hit.targetId === this.myId) {
      this.cameraShake = Math.max(this.cameraShake, 0.35);
    }
  }

  public applyServerKill(ev: ServerKillEvent): void {
    this.pushKillFeed(ev.killer, ev.victim, ev.weapon, ev.killerTeam, ev.victimTeam);
    soundEngine.playExplosion(true);
  }

  public applyServerMatchOver(data: {
    winnerTeam: 'blue' | 'red';
    winnerName: string;
    blueScore: number;
    redScore: number;
  }): void {
    this.blueScore = data.blueScore;
    this.redScore = data.redScore;
    this.matchWinner = data.winnerName;
    this.phase = 'gameover';
    this.mouseDown = false;
    this.emitHud(true);
  }

  private computeBaseMaxHp(): number {
    const spec = PRO_TANKS.find((t) => t.id === (this.tuning.model || 't90')) || PRO_TANKS[0];
    let base = this.tuning.hull === 'heavy' ? 210 : this.tuning.hull === 'scout' ? 120 : 150;
    base += spec.hpBonus;
    if (this.tuning.eraArmor) base += 35;
    return base + (this.upgrades.armor - 1) * 40;
  }

  public pauseGame(): void {
    if (this.phase === 'playing' && this.mode === 'solo') {
      this.phase = 'paused';
      this.mouseDown = false;
      this.keys.clear();
      this.emitHud(true);
    }
  }

  public resumeGame(): void {
    if (this.phase === 'paused') {
      this.phase = 'playing';
      this.clock.getDelta();
      this.emitHud(true);
    }
  }

  public returnToMenu(): void {
    this.clearDynamicEntities();
    this.mode = 'solo';
    this.playerX = 0;
    this.playerZ = 0;
    this.playerRig.root.visible = true;
    this.playerRig.root.position.set(0, 0, 0);
    this.phase = 'menu';
    this.emitHud(true);
  }

  public setPhase(phase: GamePhase): void {
    this.phase = phase;
    this.emitHud(true);
  }

  public cycleCameraMode(): void {
    const order: CameraMode[] = ['tactical', 'chase', 'commander'];
    const idx = order.indexOf(this.cameraMode);
    this.cameraMode = order[(idx + 1) % order.length];
    const targetFov =
      this.cameraMode === 'commander' ? 36 : this.cameraMode === 'chase' ? 54 : 48;
    this.camera.fov = targetFov;
    this.camera.updateProjectionMatrix();

    const label =
      this.cameraMode === 'tactical'
        ? "KO'RISH: TAKTIK (YUQORIDAN)"
        : this.cameraMode === 'chase'
          ? "KO'RISH: 3-SHAXS (ORQADAN)"
          : "KO'RISH: 1-SHAXS (SNAYPER OPTIKA)";
    this.showAnnouncement(label);
    this.emitHud(true);
  }

  public toggleAutoAim(): void {
    this.autoAim = !this.autoAim;
    this.emitHud(true);
  }

  public toggleMute(): void {
    soundEngine.setMuted(!soundEngine.isMuted());
    this.emitHud(true);
  }

  public setVirtualMove(x: number, z: number): void {
    this.virtualMoveX = x;
    this.virtualMoveZ = z;
  }

  public setVirtualFire(firing: boolean): void {
    this.virtualFire = firing;
  }

  public getUpgradeCost(key: keyof UpgradeLevels): number {
    const opt = UPGRADE_OPTIONS.find((u) => u.key === key)!;
    const lvl = this.upgrades[key];
    return Math.round(opt.baseCost * Math.pow(1.42, lvl - 1));
  }

  public buyUpgrade(key: keyof UpgradeLevels): boolean {
    const opt = UPGRADE_OPTIONS.find((u) => u.key === key);
    if (!opt) return false;
    const lvl = this.upgrades[key];
    if (lvl >= opt.maxLevel) return false;
    const cost = this.getUpgradeCost(key);
    if (this.credits < cost) return false;

    this.credits -= cost;
    this.upgrades[key] = lvl + 1;
    soundEngine.playPickup();

    if (key === 'armor') {
      this.maxHp = this.computeBaseMaxHp();
      this.hp = this.maxHp;
    } else if (key === 'shield') {
      this.maxShield = 50 + (this.upgrades.shield - 1) * 28;
      this.shield = this.maxShield;
    } else if (key === 'engine') {
      this.dashMaxCooldown = Math.max(1.2, 2.6 - (this.upgrades.engine - 1) * 0.22);
    }

    this.emitHud(true);
    return true;
  }

  public continueNextWave(): void {
    if (this.phase !== 'upgrade') return;
    this.wave += 1;
    if (this.wave > this.bestWave) {
      this.bestWave = this.wave;
      this.persistProfile();
    }
    this.restoreBarrels();
    this.phase = 'playing';
    this.beginSoloWave(this.wave);
    this.emitHud(true);
  }

  public triggerDash(): void {
    if (this.phase !== 'playing' || !this.myAlive || (!this.infiniteAbilities && this.dashCooldown > 0)) return;
    const drumBonus = this.tuning.fuelDrums ? 0.82 : 1.0;
    this.dashCooldown = this.infiniteAbilities ? 0 : this.dashMaxCooldown * drumBonus;
    this.dashTimer = this.tuning.fuelDrums ? 0.28 : 0.22;
    this.invulnTimer = Math.max(this.invulnTimer, 0.34);

    const mx =
      (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) -
      (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0) +
      this.virtualMoveX;
    const mz =
      (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0) -
      (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) +
      this.virtualMoveZ;

    const len = Math.hypot(mx, mz);
    if (len > 0.1) {
      this.dashDirX = mx / len;
      this.dashDirZ = mz / len;
    } else {
      this.dashDirX = Math.sin(this.hullYaw);
      this.dashDirZ = Math.cos(this.hullYaw);
    }

    soundEngine.playDash();
    this.spawnBurst(this.playerX, 0.8, this.playerZ, 0xf59e0b, 14, 8);
    this.emitHud(true);
  }

  public triggerSmoke(): void {
    if (this.phase !== 'playing' || !this.myAlive || (!this.infiniteAbilities && this.smokeCooldown > 0)) return;
    this.smokeCooldown = this.infiniteAbilities ? 0 : this.smokeMaxCooldown;
    soundEngine.playSmoke();
    this.invulnTimer = Math.max(this.invulnTimer, 0.85);

    // Billowing tactical smoke cloud around the tank
    for (let i = 0; i < 36; i++) {
      const angle = (i / 36) * Math.PI * 2 + Math.random() * 0.4;
      const dist = 1.5 + Math.random() * 5.2;
      this.spawnSmokePuff(
        this.playerX + Math.cos(angle) * dist,
        0.9 + Math.random() * 1.4,
        this.playerZ + Math.sin(angle) * dist,
      );
    }
    this.emitHud(true);
  }

  public triggerShockwave(): void {
    if (this.phase !== 'playing' || !this.myAlive || (!this.infiniteAbilities && this.shockwaveCooldown > 0)) return;
    this.shockwaveCooldown = this.infiniteAbilities ? 0 : this.shockwaveMaxCooldown;
    soundEngine.playShockwave();
    this.cameraShake = Math.max(this.cameraShake, 0.48);
    this.spawnShockwaveVisual(this.playerX, this.playerZ, 15, 0xf59e0b);

    const empRadius = 15;
    for (const p of this.projectiles) {
      if (p.active && !p.fromPlayer) {
        if (Math.hypot(p.x - this.playerX, p.z - this.playerZ) <= empRadius) {
          p.active = false;
          p.mesh.visible = false;
          this.spawnBurst(p.x, p.y, p.z, 0xf59e0b, 4, 4);
        }
      }
    }

    if (this.mode === 'solo') {
      const empDmg = 55 + (this.upgrades.cannon - 1) * 16;
      for (let i = this.soloEnemies.length - 1; i >= 0; i--) {
        const e = this.soloEnemies[i];
        const dx = e.x - this.playerX;
        const dz = e.z - this.playerZ;
        const dist = Math.hypot(dx, dz);
        if (dist <= empRadius + e.radius) {
          const nx = dist > 0.01 ? dx / dist : 1;
          const nz = dist > 0.01 ? dz / dist : 0;
          e.vx += nx * (e.kind === 'boss' ? 8 : 22);
          e.vz += nz * (e.kind === 'boss' ? 8 : 22);
          this.damageSoloEnemy(e, empDmg, 'EMP Zarba');
        }
      }
    }
    this.emitHud(true);
  }

  private pushKillFeed(
    killer: string,
    victim: string,
    weapon: string,
    killerTeam?: 'blue' | 'red',
    victimTeam?: 'blue' | 'red',
  ): void {
    this.killFeed.unshift({
      id: this.nextFeedId++,
      killer,
      victim,
      weapon,
      killerTeam,
      victimTeam,
    });
    if (this.killFeed.length > 5) this.killFeed.pop();
  }

  private restoreBarrels(): void {
    for (const obs of this.obstacles) {
      if (obs.isBarrel) {
        obs.exploded = false;
        obs.hp = obs.maxHp;
        obs.mesh.visible = true;
      }
    }
  }

  private beginSoloWave(waveNum: number): void {
    this.spawnQueue = [];
    const baseCount = 5 + waveNum * 3;
    for (let i = 0; i < baseCount; i++) {
      const r = Math.random();
      if (waveNum >= 2 && r < 0.25) this.spawnQueue.push('blitz');
      else if (waveNum >= 2 && r < 0.55) this.spawnQueue.push('heavy');
      else this.spawnQueue.push('scout');
    }
    if (waveNum % 3 === 0) {
      this.spawnQueue.push('boss');
      this.showAnnouncement(`${waveNum}-TO'LQIN: GOLIATH BOSS!`);
    } else {
      this.showAnnouncement(`${waveNum}-TO'LQIN BOSHLANDI!`);
    }
    this.spawnTimer = 0.6;
  }

  private showAnnouncement(text: string): void {
    this.announcement = text;
    this.announcementTimer = 2.8;
  }

  private clearDynamicEntities(): void {
    for (const p of this.projectiles) {
      p.active = false;
      p.mesh.visible = false;
    }
    for (const e of this.soloEnemies) {
      this.scene.remove(e.rig.root);
    }
    this.soloEnemies = [];
    for (const ent of this.remoteTanks.values()) {
      this.scene.remove(ent.rig.root);
    }
    this.remoteTanks.clear();
    for (const pk of this.pickups) {
      this.scene.remove(pk.mesh);
    }
    this.pickups = [];
    this.spawnQueue = [];
  }

  private persistProfile(): void {
    saveProfile({
      playerName: this.playerName,
      highScore: this.highScore,
      bestWave: this.bestWave,
      totalKills: this.totalCareerKills,
      tuning: this.tuning,
      mapId: this.mapId,
      faction: this.faction,
    });
  }

  private startLoop(): void {
    const tick = () => {
      if (this.disposed) return;
      const rawDt = this.clock.getDelta();
      const dt = Math.min(rawDt, 0.05);

      this.update(dt);
      this.renderer.render(this.scene, this.camera);

      if (this.isSoftwareGl) {
        this.afterDraw(tick);
      } else {
        this.frameId = requestAnimationFrame(tick);
      }
    };
    tick();
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private update(dt: number): void {
    const elapsed = this.clock.elapsedTime;

    for (let i = 0; i < this.beacons.length; i++) {
      this.beacons[i].rotation.y = elapsed * 0.9 + i;
    }

    this.muzzleLight.intensity = THREE.MathUtils.damp(this.muzzleLight.intensity, 0, 18, dt);
    this.explosionLight.intensity = THREE.MathUtils.damp(this.explosionLight.intensity, 0, 12, dt);
    this.cameraShake = THREE.MathUtils.damp(this.cameraShake, 0, 10, dt);

    this.updateParticles(dt);
    this.updateShockwaves(dt);

    // Menu / Lobby 3D Garage Showcase
    if (this.phase === 'menu' || this.phase === 'lobby') {
      if (this.camera.fov !== 48) {
        this.camera.fov = 48;
        this.camera.updateProjectionMatrix();
      }
      this.menuOrbitAngle += dt * (this.garageFocus ? 0.42 : 0.24);
      this.playerRig.root.visible = true;
      this.playerRig.shieldMesh.visible = false;
      this.playerRig.teamRing.visible = true;
      this.playerRig.root.position.set(0, 0, 0);
      this.playerRig.hull.rotation.set(0, 0, 0);
      this.playerRig.turret.rotation.y = Math.sin(elapsed * 0.65) * 0.4;
      this.reticleMesh.visible = false;
      this.blueZoneMesh.visible = false;

      const camR = this.garageFocus ? 9.8 : 13.5;
      const camH = this.garageFocus ? 4.8 : 6.4;
      this.camera.position.set(
        Math.cos(this.menuOrbitAngle) * camR,
        camH,
        Math.sin(this.menuOrbitAngle) * camR,
      );
      this.camera.lookAt(0, 1.35, 0);
      return;
    }

    this.blueZoneMesh.visible = true;
    this.blueZoneMesh.position.set(this.zoneCenterX, 14, this.zoneCenterZ);
    this.blueZoneMesh.scale.set(this.zoneRadius, 1, this.zoneRadius);
    this.reticleMesh.visible = this.phase === 'playing' && this.myAlive && this.cameraMode !== 'commander';

    if (this.phase !== 'playing') return;
    if (this.consoleOpen && this.mode === 'solo') return;

    if (this.announcementTimer > 0) {
      this.announcementTimer -= dt;
      if (this.announcementTimer <= 0) this.announcement = '';
    }

    if (this.combo > 1) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) {
        this.combo = 1;
        this.comboTimer = 0;
      }
    }

    this.dashCooldown = Math.max(0, this.dashCooldown - dt);
    this.shockwaveCooldown = Math.max(0, this.shockwaveCooldown - dt);
    this.smokeCooldown = Math.max(0, this.smokeCooldown - dt);
    this.invulnTimer = Math.max(0, this.invulnTimer - dt);
    this.overdriveTimer = Math.max(0, this.overdriveTimer - dt);
    this.fireTimer = Math.max(0, this.fireTimer - dt);

    if (this.myAlive) {
      this.updatePlayer(dt, elapsed);
    }

    if (this.mode === 'solo') {
      this.updateSoloZone(dt);
      this.updateSoloSpawning(dt);
      this.updateSoloEnemies(dt, elapsed);
      this.updatePickups(dt, elapsed);

      if (this.spawnQueue.length === 0 && this.soloEnemies.length === 0 && this.phase === 'playing') {
        soundEngine.playWaveClear();
        this.credits += 30 + this.wave * 12;
        this.phase = 'upgrade';
        this.mouseDown = false;
        this.emitHud(true);
        return;
      }
    } else {
      // Multiplayer remote interpolation & 20Hz state emission
      this.updateRemoteTanks(dt, elapsed);
      this.netSendTimer += dt;
      if (this.netSendTimer >= 0.05 && this.netClient) {
        this.netSendTimer = 0;
        this.netClient.sendPlayerState(
          this.playerX,
          this.playerZ,
          this.hullYaw,
          this.turretYaw,
        );
      }
      this.outsideZone =
        Math.hypot(this.playerX - this.zoneCenterX, this.playerZ - this.zoneCenterZ) >
        this.zoneRadius;
    }

    this.updateProjectiles(dt);
    this.updateCamera(dt);

    if (elapsed - this.lastHudEmit > 0.08) {
      this.emitHud(false);
      this.lastHudEmit = elapsed;
    }
  }

  private updateSoloZone(dt: number): void {
    if (!this.zoneFrozen) {
      this.zoneTimer -= dt;
      if (this.zoneTimer <= 0) {
        if (this.zoneRadius > this.targetZoneRadius) {
          this.zoneRadius = Math.max(this.targetZoneRadius, this.zoneRadius - 11 * dt);
        } else if (this.zonePhase < 4) {
          this.zonePhase += 1;
          this.targetZoneRadius = Math.max(30, this.targetZoneRadius - 42);
          this.zoneTimer = 30;
          this.showAnnouncement(`XAVFSIZ ZONA KICHRAYMOQDA (${this.zonePhase}-FAZA)!`);
        }
      }
    }

    const distToZone = Math.hypot(this.playerX - this.zoneCenterX, this.playerZ - this.zoneCenterZ);
    this.outsideZone = distToZone > this.zoneRadius;
    if (this.outsideZone) {
      this.damagePlayer((5 + this.zonePhase * 2) * dt);
    }

    if (this.shieldRegenDelay > 0) {
      this.shieldRegenDelay -= dt;
    } else if (this.shield < this.maxShield) {
      const regen = 6 + (this.upgrades.shield - 1) * 3.5;
      this.shield = Math.min(this.maxShield, this.shield + regen * dt);
    }
  }

  private updatePlayer(dt: number, elapsed: number): void {
    const spec = PRO_TANKS.find((t) => t.id === (this.tuning.model || 't90')) || PRO_TANKS[0];
    const hullBonus = this.tuning.hull === 'scout' ? 3.2 : this.tuning.hull === 'heavy' ? -2.2 : 0;
    const moveSpeed =
      (14.5 + hullBonus + spec.speedBonus + (this.upgrades.engine - 1) * 1.45) * this.speedMult;

    let mx =
      (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) -
      (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0) +
      this.virtualMoveX;
    let mz =
      (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0) -
      (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) +
      this.virtualMoveZ;

    const mLen = Math.hypot(mx, mz);
    if (mLen > 1) {
      mx /= mLen;
      mz /= mLen;
    }

    if (this.dashTimer > 0) {
      this.dashTimer -= dt;
      const dashSpeed = 36 + (this.upgrades.engine - 1) * 2.5;
      this.playerVx = this.dashDirX * dashSpeed;
      this.playerVz = this.dashDirZ * dashSpeed;
    } else {
      this.playerVx = THREE.MathUtils.damp(this.playerVx, mx * moveSpeed, 10, dt);
      this.playerVz = THREE.MathUtils.damp(this.playerVz, mz * moveSpeed, 10, dt);
    }

    this.playerX += this.playerVx * dt;
    this.playerZ += this.playerVz * dt;

    // Arena clamp
    const pDist = Math.hypot(this.playerX, this.playerZ);
    const maxR = ARENA_RADIUS - 2.4;
    if (pDist > maxR) {
      this.playerX = (this.playerX / pDist) * maxR;
      this.playerZ = (this.playerZ / pDist) * maxR;
    }

    // Collide with bunkers & barrels
    const playerRadius = 2.05;
    for (const obs of this.obstacles) {
      if (obs.exploded) continue;
      const dx = this.playerX - obs.x;
      const dz = this.playerZ - obs.z;
      const dist = Math.hypot(dx, dz);
      const minD = playerRadius + obs.radius;
      if (dist < minD && dist > 0.001) {
        this.playerX += (dx / dist) * (minD - dist);
        this.playerZ += (dz / dist) * (minD - dist);
      }
    }

    const speedMag = Math.hypot(this.playerVx, this.playerVz);
    if (speedMag > 0.9) {
      const targetYaw = Math.atan2(this.playerVx, this.playerVz);
      this.hullYaw += shortestAngleDiff(this.hullYaw, targetYaw) * (1 - Math.exp(-9 * dt));
    }

    this.playerRig.root.position.set(this.playerX, 0, this.playerZ);
    this.playerRig.hull.rotation.y = this.hullYaw;
    this.playerRig.hull.rotation.x = THREE.MathUtils.damp(
      this.playerRig.hull.rotation.x,
      Math.min(0.06, speedMag * 0.003),
      10,
      dt,
    );
    this.playerRig.antenna.rotation.x = -Math.min(0.25, speedMag * 0.015) + Math.sin(elapsed * 8) * 0.03;

    for (const w of this.playerRig.roadWheels) {
      w.rotation.x += speedMag * dt * 1.4;
    }

    // Realistic Track Dust Wake while driving fast
    this.dustTimer -= dt;
    if (speedMag > 4.5 && this.dustTimer <= 0) {
      this.dustTimer = 0.09;
      const bx = this.playerX - Math.sin(this.hullYaw) * 2.2;
      const bz = this.playerZ - Math.cos(this.hullYaw) * 2.2;
      const dustColor =
        this.mapId === 'vikendi' ? 0xdbeafe : this.mapId === 'miramar' ? 0xd6b078 : 0x78716c;
      this.spawnBurst(bx, 0.25, bz, dustColor, 2, 2.6);
    }

    // Shield Sphere (hidden in 1st-person commander view so optics stay crystal clear)
    this.playerRig.shieldMesh.visible =
      this.cameraMode !== 'commander' && (this.shield > 2 || this.invulnTimer > 0);
    if (this.playerRig.shieldMesh.visible) {
      this.playerRig.shieldMesh.rotation.y = elapsed * 0.8;
      const mat = this.playerRig.shieldMesh.material as THREE.MeshStandardMaterial;
      mat.opacity = this.invulnTimer > 0 ? 0.34 : 0.12 + (this.shield / this.maxShield) * 0.08;
    }

    // Aiming (Auto-aim nearest threat or Mouse Reticle)
    let targetAimX = this.aimWorldX;
    let targetAimZ = this.aimWorldZ;
    let autoTargetFound = false;

    if (this.autoAim || !this.hasMouseMoved) {
      let bestDist = Infinity;
      if (this.mode === 'solo') {
        for (const e of this.soloEnemies) {
          const d = Math.hypot(e.x - this.playerX, e.z - this.playerZ);
          if (d < bestDist) {
            bestDist = d;
            targetAimX = e.x;
            targetAimZ = e.z;
            autoTargetFound = true;
          }
        }
      } else {
        for (const ent of this.remoteTanks.values()) {
          if (!ent.alive || ent.team === this.myTeam) continue;
          const d = Math.hypot(ent.x - this.playerX, ent.z - this.playerZ);
          if (d < bestDist) {
            bestDist = d;
            targetAimX = ent.x;
            targetAimZ = ent.z;
            autoTargetFound = true;
          }
        }
      }
      if (!autoTargetFound && !this.hasMouseMoved) {
        targetAimX = this.playerX + Math.sin(this.hullYaw) * 24;
        targetAimZ = this.playerZ + Math.cos(this.hullYaw) * 24;
      }
    }

    this.reticleMesh.position.set(targetAimX, 0.08, targetAimZ);
    this.reticleMesh.rotation.y = elapsed * 1.8;

    const desiredWorldTurretYaw = Math.atan2(
      targetAimX - this.playerX,
      targetAimZ - this.playerZ,
    );
    this.turretYaw +=
      shortestAngleDiff(this.turretYaw, desiredWorldTurretYaw) * (1 - Math.exp(-15 * dt));
    this.playerRig.turret.rotation.y = this.turretYaw - this.hullYaw;

    // Barrel recoil animation
    this.recoilAmt = THREE.MathUtils.damp(this.recoilAmt, 0, 14, dt);
    this.playerRig.barrels.forEach((b, idx) => {
      const factor = this.playerRig.barrels.length === 1 || idx === this.barrelToggle ? 1 : 0.2;
      b.position.z = 1.35 - this.recoilAmt * factor;
    });

    const wantsFire =
      this.mouseDown || this.virtualFire || (this.autoAim && autoTargetFound);
    if (wantsFire && this.fireTimer <= 0) {
      this.firePlayerWeapon();
    }
  }

  private firePlayerWeapon(): void {
    const spec = PRO_TANKS.find((t) => t.id === (this.tuning.model || 't90')) || PRO_TANKS[0];
    const overdrive = this.overdriveTimer > 0;
    const effectiveGun = this.tuning.model === 'terminator' ? 'twin40' : this.tuning.gun;
    let baseRate = 0.45;
    let baseDmg = 34;
    let bSpeed = 68;

    if (effectiveGun === 'siege152') {
      baseRate = 0.85;
      baseDmg = 62;
      bSpeed = 58;
    } else if (effectiveGun === 'twin40') {
      baseRate = 0.22;
      baseDmg = 20;
      bSpeed = 74;
    }

    baseRate = Math.max(
      0.06,
      (baseRate - (this.upgrades.cannon - 1) * 0.025) / (spec.fireRateMult * this.fireRateMult),
    );
    this.currentFireRate = overdrive ? baseRate * 0.55 : baseRate;
    this.fireTimer = this.currentFireRate;
    const dmg = Math.round(
      (baseDmg + (this.upgrades.cannon - 1) * 10) *
        spec.dmgMult *
        this.damageMult *
        (overdrive ? 1.25 : 1),
    );

    this.barrelToggle = (this.barrelToggle + 1) % this.playerRig.muzzles.length;
    const muzzle = this.playerRig.muzzles[this.barrelToggle];
    this.recoilAmt = effectiveGun === 'siege152' ? 0.62 : 0.38;
    this.cameraShake = Math.max(
      this.cameraShake,
      effectiveGun === 'siege152' ? 0.32 : effectiveGun === 'twin40' ? 0.12 : 0.2,
    );

    this.playerRig.root.updateMatrixWorld(true);
    muzzle.getWorldPosition(_v1);
    this.muzzleLight.position.copy(_v1);
    this.muzzleLight.intensity = 6.5;
    this.spawnBurst(_v1.x, 1.35, _v1.z, 0xfbbf24, 6, 7);
    this.spawnBurst(_v1.x, 1.4, _v1.z, 0x94a3b8, 3, 3.2);

    if (this.mode !== 'solo' && this.netClient) {
      this.netClient.sendPlayerFire(_v1.x, _v1.z, this.turretYaw);
      soundEngine.playCannon(overdrive);
      return;
    }

    const spread = this.upgrades.cannon >= 3 || this.tripleShotOverride ? [-0.075, 0, 0.075] : [0];
    for (const off of spread) {
      const a = this.turretYaw + off;
      this.spawnProjectile(
        true,
        this.myTeam,
        _v1.x,
        1.25,
        _v1.z,
        Math.sin(a) * bSpeed,
        Math.cos(a) * bSpeed,
        dmg,
        0.48,
        1.7,
        true,
      );
    }
    soundEngine.playCannon(overdrive);
  }

  private spawnProjectile(
    fromPlayer: boolean,
    team: 'blue' | 'red',
    x: number,
    y: number,
    z: number,
    vx: number,
    vz: number,
    damage: number,
    radius: number,
    life: number,
    authoritative: boolean,
  ): void {
    for (const p of this.projectiles) {
      if (!p.active) {
        p.active = true;
        p.fromPlayer = fromPlayer;
        p.team = team;
        p.x = x;
        p.y = y;
        p.z = z;
        p.vx = vx;
        p.vz = vz;
        p.damage = authoritative ? damage : 0;
        p.radius = radius;
        p.life = life;
        p.mesh.material = fromPlayer
          ? this.amberBulletMat
          : team === 'blue'
            ? this.blueBulletMat
            : this.redBulletMat;
        p.mesh.scale.setScalar(fromPlayer ? 1.1 : 1.0);
        p.mesh.position.set(x, y, z);
        p.mesh.visible = true;
        return;
      }
    }
  }

  private updateRemoteTanks(dt: number, elapsed: number): void {
    for (const ent of this.remoteTanks.values()) {
      if (!ent.alive) continue;
      ent.x = THREE.MathUtils.damp(ent.x, ent.targetX, 12, dt);
      ent.z = THREE.MathUtils.damp(ent.z, ent.targetZ, 12, dt);
      ent.hullYaw += shortestAngleDiff(ent.hullYaw, ent.targetHullYaw) * (1 - Math.exp(-12 * dt));
      ent.turretYaw +=
        shortestAngleDiff(ent.turretYaw, ent.targetTurretYaw) * (1 - Math.exp(-14 * dt));

      ent.rig.root.position.set(ent.x, 0, ent.z);
      ent.rig.hull.rotation.y = ent.hullYaw;
      ent.rig.turret.rotation.y = ent.turretYaw - ent.hullYaw;
      ent.rig.antenna.rotation.x = Math.sin(elapsed * 7 + ent.x) * 0.04;
    }
  }

  private updateSoloSpawning(dt: number): void {
    if (this.spawnQueue.length === 0) return;
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0 && this.soloEnemies.length < 14) {
      const kind = this.spawnQueue.shift()!;
      this.spawnSoloEnemy(kind);
      this.spawnTimer = Math.max(0.55, 1.4 - this.wave * 0.07);
    }
  }

  private spawnSoloEnemy(kind: EnemyKind): void {
    const angle = Math.random() * Math.PI * 2;
    const dist = Math.min(this.zoneRadius - 8, 72 + Math.random() * 95);
    const x = this.zoneCenterX + Math.cos(angle) * dist;
    const z = this.zoneCenterZ + Math.sin(angle) * dist;

    const scaleMult = 1 + (this.wave - 1) * 0.18;
    const enemyTuning: TankTuning =
      kind === 'boss'
        ? {
            model: 'abrams',
            hull: 'heavy',
            gun: 'siege152',
            camo: 'crimson',
            eraArmor: true,
            smokeLaunchers: true,
            fuelDrums: true,
            roofMg: true,
            laserSight: true,
            stickerDataUrl: null,
          }
        : kind === 'heavy'
          ? {
              model: 't90',
              hull: 'heavy',
              gun: 'smooth120',
              camo: 'obsidian',
              eraArmor: true,
              smokeLaunchers: false,
              fuelDrums: true,
              roofMg: true,
              laserSight: false,
              stickerDataUrl: null,
            }
          : kind === 'blitz'
            ? {
                model: 'terminator',
                hull: 'scout',
                gun: 'twin40',
                camo: 'gold',
                eraArmor: false,
                smokeLaunchers: false,
                fuelDrums: true,
                roofMg: false,
                laserSight: false,
                stickerDataUrl: null,
              }
            : {
                model: 'k2',
                hull: 'scout',
                gun: 'smooth120',
                camo: 'desert',
                eraArmor: false,
                smokeLaunchers: true,
                fuelDrums: false,
                roofMg: false,
                laserSight: true,
                stickerDataUrl: null,
              };

    const enemyColor = this.myTeam === 'blue' ? 0xf43f5e : 0x38bdf8;
    const rig = createRealisticTank(enemyTuning, this.textures, enemyColor);
    if (kind === 'boss') rig.root.scale.setScalar(1.42);
    rig.root.position.set(x, 0, z);
    this.scene.add(rig.root);

    const enemyPrefix = this.myTeam === 'blue' ? 'Terror' : 'Alpha';
    let hp = 68;
    let speed = 8.4;
    let radius = 2.05;
    let fireCooldown = 1.65;
    let name = `${enemyPrefix} Skaut`;

    if (kind === 'heavy') {
      hp = 155;
      speed = 5.6;
      radius = 2.35;
      fireCooldown = 1.8;
      name = `${enemyPrefix} Og'ir`;
    } else if (kind === 'blitz') {
      hp = 54;
      speed = 12.6;
      radius = 1.85;
      fireCooldown = 0.9;
      name = `${enemyPrefix} Pantera`;
    } else if (kind === 'boss') {
      hp = 920 * scaleMult;
      speed = 4.8;
      radius = 3.2;
      fireCooldown = 1.25;
      name = 'GOLIATH TITAN';
    }

    if (kind !== 'boss') hp = Math.round(hp * scaleMult);

    this.soloEnemies.push({
      id: this.nextEnemyId++,
      kind,
      name,
      x,
      z,
      vx: 0,
      vz: 0,
      hullYaw: 0,
      turretYaw: 0,
      hp,
      maxHp: hp,
      speed,
      radius,
      fireTimer: 0.7 + Math.random() * 0.8,
      fireCooldown,
      hitFlash: 0,
      strafePhase: Math.random() * Math.PI * 2,
      rig,
    });
  }

  private updateSoloEnemies(dt: number, elapsed: number): void {
    for (let i = this.soloEnemies.length - 1; i >= 0; i--) {
      const e = this.soloEnemies[i];
      const dx = this.playerX - e.x;
      const dz = this.playerZ - e.z;
      const dist = Math.hypot(dx, dz) || 0.001;
      const dirX = dx / dist;
      const dirZ = dz / dist;

      let desVx = dirX * e.speed;
      let desVz = dirZ * e.speed;

      if (e.kind === 'scout' && dist < 24) {
        const s = Math.sin(elapsed * 1.8 + e.strafePhase);
        desVx = (-dirZ * s + dirX * 0.25) * e.speed;
        desVz = (dirX * s + dirZ * 0.25) * e.speed;
      } else if (e.kind === 'heavy' && dist < 28) {
        desVx *= 0.35;
        desVz *= 0.35;
      } else if (e.kind === 'boss' && dist < 26) {
        desVx = -dirZ * e.speed * 0.75;
        desVz = dirX * e.speed * 0.75;
      }

      e.vx = THREE.MathUtils.damp(e.vx, desVx, 5, dt);
      e.vz = THREE.MathUtils.damp(e.vz, desVz, 5, dt);
      e.x += e.vx * dt;
      e.z += e.vz * dt;

      // Obstacle collisions
      for (const obs of this.obstacles) {
        if (obs.exploded) continue;
        const ox = e.x - obs.x;
        const oz = e.z - obs.z;
        const od = Math.hypot(ox, oz);
        const minO = e.radius + obs.radius;
        if (od < minO && od > 0.001) {
          e.x += (ox / od) * (minO - od);
          e.z += (oz / od) * (minO - od);
        }
      }

      // Arena clamp
      const ed = Math.hypot(e.x, e.z);
      if (ed > ARENA_RADIUS - e.radius) {
        e.x = (e.x / ed) * (ARENA_RADIUS - e.radius);
        e.z = (e.z / ed) * (ARENA_RADIUS - e.radius);
      }

      e.rig.root.position.set(e.x, 0, e.z);
      const speedMag = Math.hypot(e.vx, e.vz);
      if (speedMag > 0.4) {
        const ty = Math.atan2(e.vx, e.vz);
        e.hullYaw += shortestAngleDiff(e.hullYaw, ty) * (1 - Math.exp(-7 * dt));
      }
      e.turretYaw = Math.atan2(dirX, dirZ);
      e.rig.hull.rotation.y = e.hullYaw;
      e.rig.turret.rotation.y = e.turretYaw - e.hullYaw;

      if (e.hitFlash > 0) {
        e.hitFlash -= dt;
        e.rig.root.scale.setScalar((e.kind === 'boss' ? 1.42 : 1) * (1 + e.hitFlash * 0.45));
      } else {
        e.rig.root.scale.setScalar(e.kind === 'boss' ? 1.42 : 1);
      }

      // Contact collision
      if (dist < e.radius + 2.05) {
        this.damagePlayer(12 * dt * 4);
        const push = (e.radius + 2.05 - dist) * 0.5;
        e.x -= dirX * push;
        e.z -= dirZ * push;
      }

      // Enemy Firing
      e.fireTimer -= dt;
      if (e.fireTimer <= 0 && dist < 64) {
        e.fireTimer = e.fireCooldown;
        const aimAngle = Math.atan2(dirX, dirZ);
        if (e.kind === 'boss') {
          for (let k = -2; k <= 2; k++) {
            const a = aimAngle + k * 0.2;
            this.spawnProjectile(
              false,
              'red',
              e.x + Math.sin(a) * 3.8,
              1.4,
              e.z + Math.cos(a) * 3.8,
              Math.sin(a) * 28,
              Math.cos(a) * 28,
              22,
              0.55,
              2.5,
              true,
            );
          }
        } else {
          const bSpd = e.kind === 'heavy' ? 28 : 34;
          const bDmg = e.kind === 'heavy' ? 20 : 12;
          this.spawnProjectile(
            false,
            'red',
            e.x + dirX * (e.radius + 1.1),
            1.2,
            e.z + dirZ * (e.radius + 1.1),
            dirX * bSpd,
            dirZ * bSpd,
            bDmg,
            0.42,
            2.4,
            true,
          );
        }
        soundEngine.playEnemyShot();
      }
    }
  }

  private updateProjectiles(dt: number): void {
    for (const p of this.projectiles) {
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }

      p.x += p.vx * dt;
      p.z += p.vz * dt;
      p.mesh.position.set(p.x, p.y, p.z);

      if (Math.hypot(p.x, p.z) > ARENA_RADIUS + 2) {
        p.active = false;
        p.mesh.visible = false;
        this.spawnBurst(p.x, p.y, p.z, 0xfbbf24, 4, 4);
        continue;
      }

      // Obstacle hit
      let hitObs = false;
      for (const obs of this.obstacles) {
        if (obs.exploded) continue;
        if (Math.hypot(p.x - obs.x, p.z - obs.z) < obs.radius + p.radius) {
          p.active = false;
          p.mesh.visible = false;
          hitObs = true;
          this.spawnBurst(p.x, p.y, p.z, 0xfbbf24, 5, 5);
          if (obs.isBarrel && this.mode === 'solo' && p.fromPlayer) {
            obs.hp -= p.damage;
            if (obs.hp <= 0) this.detonateBarrel(obs);
          }
          break;
        }
      }
      if (hitObs) continue;

      if (this.mode !== 'solo') continue;

      if (p.fromPlayer) {
        for (let i = this.soloEnemies.length - 1; i >= 0; i--) {
          const e = this.soloEnemies[i];
          if (Math.hypot(p.x - e.x, p.z - e.z) < e.radius + p.radius) {
            p.active = false;
            p.mesh.visible = false;
            this.spawnBurst(p.x, p.y, p.z, 0xfbbf24, 7, 6);
            const wName =
              this.tuning.gun === 'siege152'
                ? '152mm'
                : this.tuning.gun === 'twin40'
                  ? '40mm'
                  : '120mm';
            this.damageSoloEnemy(e, p.damage, wName);
            break;
          }
        }
      } else {
        if (Math.hypot(p.x - this.playerX, p.z - this.playerZ) < 2.05 + p.radius) {
          p.active = false;
          p.mesh.visible = false;
          this.damagePlayer(p.damage);
          this.spawnBurst(p.x, p.y, p.z, 0xf43f5e, 7, 5);
        }
      }
    }
  }

  private detonateBarrel(obs: ObstacleCollider): void {
    obs.exploded = true;
    obs.mesh.visible = false;
    this.spawnExplosion(obs.x, obs.z, 0xf97316, true);
    this.spawnShockwaveVisual(obs.x, obs.z, 12, 0xf97316);
    this.cameraShake = Math.max(this.cameraShake, 0.7);

    for (let i = this.soloEnemies.length - 1; i >= 0; i--) {
      const e = this.soloEnemies[i];
      if (Math.hypot(e.x - obs.x, e.z - obs.z) <= 12 + e.radius) {
        this.damageSoloEnemy(e, 125, 'Bochka Portlashi');
      }
    }
  }

  private damageSoloEnemy(e: SoloEnemy, amount: number, weapon: string): void {
    e.hp -= amount;
    e.hitFlash = 0.14;
    soundEngine.playHit();

    if (e.hp <= 0) {
      const idx = this.soloEnemies.indexOf(e);
      if (idx !== -1) this.soloEnemies.splice(idx, 1);
      this.scene.remove(e.rig.root);

      const isBoss = e.kind === 'boss';
      this.spawnExplosion(e.x, e.z, isBoss ? 0xe11d48 : 0xf97316, isBoss);
      if (isBoss) {
        this.cameraShake = Math.max(this.cameraShake, 0.9);
        this.spawnShockwaveVisual(e.x, e.z, 16, 0xf43f5e);
      }

      this.kills += 1;
      this.totalCareerKills += 1;
      this.combo = Math.min(8, this.combo + 1);
      this.comboTimer = 4.2;

      const pts = isBoss ? 900 : e.kind === 'heavy' ? 160 : 100;
      this.score += pts * this.combo;
      if (this.score > this.highScore) this.highScore = this.score;
      this.persistProfile();

      this.pushKillFeed(this.playerName, e.name, weapon, 'blue', 'red');

      const dropCnt = isBoss ? 4 : e.kind === 'heavy' ? 2 : 1;
      for (let c = 0; c < dropCnt; c++) {
        this.spawnPickup(
          'credit',
          e.x + (Math.random() - 0.5) * 2.2,
          e.z + (Math.random() - 0.5) * 2.2,
          15 + this.wave * 3,
        );
      }
      const r = Math.random();
      if (r < 0.2) this.spawnPickup('heal', e.x, e.z, 35);
      else if (r < 0.32) this.spawnPickup('shield', e.x, e.z, 30);
      else if (r < 0.4) this.spawnPickup('overdrive', e.x, e.z, 8);
    }
  }

  private damagePlayer(amount: number): void {
    if (this.godMode || this.invulnTimer > 0 || this.phase !== 'playing') return;
    this.shieldRegenDelay = 3.2;
    this.cameraShake = Math.max(this.cameraShake, 0.28);

    let rem = amount;
    if (this.shield > 0) {
      const abs = Math.min(this.shield, rem);
      this.shield -= abs;
      rem -= abs;
    }
    if (rem > 0) this.hp = Math.max(0, this.hp - rem);

    if (this.hp <= 0) {
      this.hp = 0;
      this.myAlive = false;
      this.phase = 'gameover';
      this.mouseDown = false;
      this.spawnExplosion(this.playerX, this.playerZ, 0x38bdf8, true);
      this.persistProfile();
      this.emitHud(true);
    }
  }

  private spawnPickup(
    kind: 'credit' | 'heal' | 'shield' | 'overdrive',
    x: number,
    z: number,
    value: number,
  ): void {
    const g = new THREE.Group();
    g.position.set(x, 0.65, z);
    const color =
      kind === 'credit'
        ? 0xfbbf24
        : kind === 'heal'
          ? 0x22c55e
          : kind === 'shield'
            ? 0x38bdf8
            : 0xf97316;
    const mat = new THREE.MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: 1.5,
      roughness: 0.2,
    });
    const mesh = new THREE.Mesh(
      kind === 'credit' ? new THREE.OctahedronGeometry(0.45, 0) : new THREE.BoxGeometry(0.65, 0.65, 0.65),
      mat,
    );
    g.add(mesh);
    this.scene.add(g);
    this.pickups.push({ kind, x, z, value, life: 22, mesh: g });
  }

  private updatePickups(dt: number, elapsed: number): void {
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const pk = this.pickups[i];
      pk.life -= dt;
      if (pk.life <= 0) {
        this.scene.remove(pk.mesh);
        this.pickups.splice(i, 1);
        continue;
      }
      pk.mesh.rotation.y = elapsed * 2.5;
      pk.mesh.position.y = 0.65 + Math.sin(elapsed * 4 + i) * 0.16;

      const dx = this.playerX - pk.x;
      const dz = this.playerZ - pk.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 8.5 && dist > 0.05) {
        pk.x += (dx / dist) * 16 * dt;
        pk.z += (dz / dist) * 16 * dt;
        pk.mesh.position.x = pk.x;
        pk.mesh.position.z = pk.z;
      }
      if (dist < 2.2) {
        soundEngine.playPickup();
        if (pk.kind === 'credit') this.credits += pk.value;
        else if (pk.kind === 'heal') this.hp = Math.min(this.maxHp, this.hp + pk.value);
        else if (pk.kind === 'shield') this.shield = Math.min(this.maxShield, this.shield + pk.value);
        else if (pk.kind === 'overdrive') this.overdriveTimer = Math.max(this.overdriveTimer, pk.value);
        this.scene.remove(pk.mesh);
        this.pickups.splice(i, 1);
      }
    }
  }

  private spawnExplosion(x: number, z: number, colorHex: number, large = false): void {
    soundEngine.playExplosion(large);
    this.explosionLight.position.set(x, 2.5, z);
    this.explosionLight.color.setHex(colorHex);
    this.explosionLight.intensity = large ? 11 : 6;
    this.spawnBurst(x, 1.1, z, colorHex, large ? 32 : 16, large ? 15 : 9);
  }

  private spawnBurst(
    x: number,
    y: number,
    z: number,
    colorHex: number,
    count: number,
    speed: number,
  ): void {
    let spawned = 0;
    for (const pt of this.particles) {
      if (!pt.active) {
        pt.active = true;
        pt.x = x;
        pt.y = y;
        pt.z = z;
        const theta = Math.random() * Math.PI * 2;
        const v = (0.35 + Math.random() * 0.85) * speed;
        pt.vx = Math.cos(theta) * v;
        pt.vy = 2.5 + Math.random() * speed * 0.6;
        pt.vz = Math.sin(theta) * v;
        pt.maxLife = 0.28 + Math.random() * 0.35;
        pt.life = pt.maxLife;
        pt.scale = 0.75 + Math.random() * 0.9;
        pt.gravity = 18;
        pt.color.setHex(colorHex);
        spawned++;
        if (spawned >= count) break;
      }
    }
  }

  private spawnSmokePuff(x: number, y: number, z: number): void {
    for (const pt of this.particles) {
      if (!pt.active) {
        pt.active = true;
        pt.x = x;
        pt.y = y;
        pt.z = z;
        pt.vx = (Math.random() - 0.5) * 1.4;
        pt.vy = 0.7 + Math.random() * 0.9;
        pt.vz = (Math.random() - 0.5) * 1.4;
        pt.maxLife = 3.2 + Math.random() * 1.5;
        pt.life = pt.maxLife;
        pt.scale = 3.8 + Math.random() * 2.2;
        pt.gravity = -0.3;
        pt.color.setHex(0xcbd5e1);
        return;
      }
    }
  }

  private updateParticles(dt: number): void {
    for (let i = 0; i < this.particles.length; i++) {
      const pt = this.particles[i];
      if (!pt.active) continue;
      pt.life -= dt;
      if (pt.life <= 0) {
        pt.active = false;
        _mat4.makeScale(0, 0, 0);
        this.particleMesh.setMatrixAt(i, _mat4);
        continue;
      }
      pt.vy -= pt.gravity * dt;
      pt.x += pt.vx * dt;
      pt.y = Math.max(0.1, pt.y + pt.vy * dt);
      pt.z += pt.vz * dt;

      const s = pt.scale * Math.min(1, (pt.life / pt.maxLife) * 1.3);
      _v2.set(pt.x, pt.y, pt.z);
      _euler.set(pt.life * 4, pt.life * 3, 0);
      _quat.setFromEuler(_euler);
      _scaleVec.set(s, s, s);
      _mat4.compose(_v2, _quat, _scaleVec);
      this.particleMesh.setMatrixAt(i, _mat4);
      this.particleMesh.setColorAt(i, pt.color);
    }
    this.particleMesh.instanceMatrix.needsUpdate = true;
    if (this.particleMesh.instanceColor) this.particleMesh.instanceColor.needsUpdate = true;
  }

  private spawnShockwaveVisual(x: number, z: number, maxRadius: number, colorHex: number): void {
    for (const sw of this.shockwaves) {
      if (!sw.active) {
        sw.active = true;
        sw.life = sw.maxLife;
        sw.maxRadius = maxRadius;
        sw.mesh.position.set(x, 0.16, z);
        sw.mesh.scale.setScalar(0.5);
        (sw.mesh.material as THREE.MeshBasicMaterial).color.setHex(colorHex);
        (sw.mesh.material as THREE.MeshBasicMaterial).opacity = 0.85;
        sw.mesh.visible = true;
        return;
      }
    }
  }

  private updateShockwaves(dt: number): void {
    for (const sw of this.shockwaves) {
      if (!sw.active) continue;
      sw.life -= dt;
      if (sw.life <= 0) {
        sw.active = false;
        sw.mesh.visible = false;
        continue;
      }
      const p = 1 - sw.life / sw.maxLife;
      sw.mesh.scale.setScalar(0.5 + p * sw.maxRadius);
      (sw.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - p) * 0.75;
    }
  }

  private updateCamera(dt: number): void {
    const sx = (Math.random() - 0.5) * this.cameraShake * 1.4;
    const sy = (Math.random() - 0.5) * this.cameraShake * 1.1;

    if (this.cameraMode === 'chase') {
      // Authentic 3rd-Person behind-turret chase camera
      const backX = -Math.sin(this.turretYaw) * 13.0;
      const backZ = -Math.cos(this.turretYaw) * 13.0;
      const aheadX = Math.sin(this.turretYaw) * 16.0;
      const aheadZ = Math.cos(this.turretYaw) * 16.0;

      _v3.set(this.playerX + backX + sx, 5.4 + sy, this.playerZ + backZ);
      this.camPos.x = THREE.MathUtils.damp(this.camPos.x, _v3.x, 9, dt);
      this.camPos.y = THREE.MathUtils.damp(this.camPos.y, _v3.y, 9, dt);
      this.camPos.z = THREE.MathUtils.damp(this.camPos.z, _v3.z, 9, dt);
      this.camera.position.copy(this.camPos);

      this.camLook.x = THREE.MathUtils.damp(this.camLook.x, this.playerX + aheadX, 12, dt);
      this.camLook.y = 1.75;
      this.camLook.z = THREE.MathUtils.damp(this.camLook.z, this.playerZ + aheadZ, 12, dt);
      this.camera.lookAt(this.camLook);
      return;
    }

    if (this.cameraMode === 'commander') {
      // Authentic 1st-Person Commander / Gunner Cupola Periscope Optic
      const eyeX = this.playerX + Math.sin(this.turretYaw) * 0.95;
      const eyeZ = this.playerZ + Math.cos(this.turretYaw) * 0.95;
      const lookX = this.playerX + Math.sin(this.turretYaw) * 48;
      const lookZ = this.playerZ + Math.cos(this.turretYaw) * 48;

      this.camPos.set(eyeX + sx * 0.4, 2.48 + sy * 0.4, eyeZ);
      this.camera.position.copy(this.camPos);
      this.camLook.set(lookX, 1.85, lookZ);
      this.camera.lookAt(this.camLook);
      return;
    }

    // Tactical Overview Camera
    _v3.set(this.playerX + sx, 30 + sy, this.playerZ + 24);
    this.camPos.x = THREE.MathUtils.damp(this.camPos.x, _v3.x, 7.5, dt);
    this.camPos.y = THREE.MathUtils.damp(this.camPos.y, _v3.y, 7.5, dt);
    this.camPos.z = THREE.MathUtils.damp(this.camPos.z, _v3.z, 7.5, dt);
    this.camera.position.copy(this.camPos);

    this.camLook.x = THREE.MathUtils.damp(this.camLook.x, this.playerX, 10, dt);
    this.camLook.y = 1.2;
    this.camLook.z = THREE.MathUtils.damp(this.camLook.z, this.playerZ, 10, dt);
    this.camera.lookAt(this.camLook);
  }

  private emitHud(force: boolean): void {
    if (!force && this.disposed) return;

    const radarActors: RadarActor[] = [
      { id: 'self', x: this.playerX, z: this.playerZ, kind: 'self' },
    ];
    if (this.mode === 'solo') {
      for (const e of this.soloEnemies) {
        radarActors.push({
          id: String(e.id),
          x: e.x,
          z: e.z,
          kind: e.kind === 'boss' ? 'boss' : 'enemy',
        });
      }
    } else {
      for (const ent of this.remoteTanks.values()) {
        if (!ent.alive) continue;
        radarActors.push({
          id: ent.id,
          x: ent.x,
          z: ent.z,
          kind: ent.team === this.myTeam ? 'ally' : 'enemy',
        });
      }
    }

    const boss = this.soloEnemies.find((e) => e.kind === 'boss');
    const headingRad = ((-this.turretYaw * 180) / Math.PI + 360) % 360;
    const aimDistance = Math.round(
      Math.hypot(this.aimWorldX - this.playerX, this.aimWorldZ - this.playerZ),
    );
    const reloadProgress =
      this.currentFireRate > 0
        ? Math.max(0, Math.min(1, 1 - this.fireTimer / this.currentFireRate))
        : 1;

    this.onHudUpdate({
      phase: this.phase,
      mode: this.mode,
      mapId: this.mapId,
      hp: Math.ceil(this.hp),
      maxHp: this.maxHp,
      shield: Math.ceil(this.shield),
      maxShield: this.maxShield,
      score: this.score,
      highScore: this.highScore,
      bestWave: this.bestWave,
      credits: this.credits,
      wave: this.wave,
      enemiesRemaining:
        this.mode === 'solo'
          ? this.soloEnemies.length + this.spawnQueue.length
          : Array.from(this.remoteTanks.values()).filter((r) => r.team !== this.myTeam && r.alive).length,
      aliveCount:
        this.mode === 'solo'
          ? 1 + this.soloEnemies.length + this.spawnQueue.length
          : 1 + Array.from(this.remoteTanks.values()).filter((r) => r.alive).length,
      combo: this.combo,
      dashCooldown: 1 - this.dashCooldown / this.dashMaxCooldown,
      shockwaveCooldown: 1 - this.shockwaveCooldown / this.shockwaveMaxCooldown,
      smokeCooldown: 1 - this.smokeCooldown / this.smokeMaxCooldown,
      overdriveTimer: this.overdriveTimer,
      bossActive: Boolean(boss),
      bossName: 'GOLIATH TITAN',
      bossHp: boss ? Math.max(0, Math.ceil(boss.hp)) : 0,
      bossMaxHp: boss ? boss.maxHp : 1,
      kills: this.kills,
      deaths: this.deaths,
      headingDeg: Math.round(headingRad),
      cameraMode: this.cameraMode,
      autoAim: this.autoAim,
      muted: soundEngine.isMuted(),
      upgrades: { ...this.upgrades },
      announcement: this.announcement,
      zoneRadius: this.zoneRadius,
      targetZoneRadius: this.targetZoneRadius,
      zoneCenterX: this.zoneCenterX,
      zoneCenterZ: this.zoneCenterZ,
      zoneTimer: Math.max(0, Math.ceil(this.zoneTimer)),
      outsideZone: this.outsideZone,
      radarActors,
      killFeed: [...this.killFeed],
      blueScore: this.blueScore,
      redScore: this.redScore,
      targetScore: this.targetScore,
      matchWinner: this.matchWinner,
      myTeam: this.myTeam,
      reloadProgress,
      aimDistance,
    });
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.unbindEvents();

    this.scene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      if (mesh.material) {
        if (Array.isArray(mesh.material)) mesh.material.forEach((m) => m.dispose());
        else mesh.material.dispose();
      }
    });

    this.textures.hazardStripe.dispose();
    this.textures.contactShadow.dispose();
    Object.values(this.textures.camos).forEach((t) => t.dispose());
    Object.values(this.textures.grounds).forEach((t) => t.dispose());
    this.stickerTextureCache.forEach((t) => t.dispose());
    this.stickerTextureCache.clear();

    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
