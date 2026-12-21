export type GamePhase = 'menu' | 'lobby' | 'playing' | 'paused' | 'upgrade' | 'gameover';

export type CameraMode = 'tactical' | 'chase' | 'commander';

export type MatchMode = 'solo' | 'duel' | 'squad2' | 'squad4';

export type ZoneMapId = 'erangel' | 'miramar' | 'vikendi' | 'sanhok';

export type TeamId = 'blue' | 'red';

export const FACTION_INFO: Record<
  TeamId,
  {
    id: TeamId;
    short: string;
    name: string;
    subtitle: string;
    colorHex: string;
    ringHex: number;
  }
> = {
  blue: {
    id: 'blue',
    short: 'YAXSHI',
    name: 'Yaxshilar (Maxsus Kuchlar)',
    subtitle: 'Himoya va tartib kuchlari · Moviy nishon',
    colorHex: '#38bdf8',
    ringHex: 0x38bdf8,
  },
  red: {
    id: 'red',
    short: 'TERROR',
    name: 'Terror (Qizil Legion)',
    subtitle: 'Hujumkor isyonchi bo‘linma · Qizil nishon',
    colorHex: '#f43f5e',
    ringHex: 0xf43f5e,
  },
};

export type TankModelId = 't90' | 'abrams' | 'leopard' | 'k2' | 'terminator';
export type HullType = 'standard' | 'heavy' | 'scout';
export type GunType = 'smooth120' | 'siege152' | 'twin40';
export type CamoId = 'forest' | 'desert' | 'arctic' | 'obsidian' | 'gold' | 'crimson';

export interface ProTankSpec {
  id: TankModelId;
  name: string;
  role: string;
  hpBonus: number;
  speedBonus: number;
  dmgMult: number;
  fireRateMult: number;
  defaultGun: GunType;
  defaultHull: HullType;
}

export const PRO_TANKS: ProTankSpec[] = [
  {
    id: 't90',
    name: 'T-90M Proryv',
    role: 'Muvozanatli MBT',
    hpBonus: 15,
    speedBonus: 0.5,
    dmgMult: 1.05,
    fireRateMult: 1.0,
    defaultGun: 'smooth120',
    defaultHull: 'standard',
  },
  {
    id: 'abrams',
    name: 'M1A2 Abrams PRO',
    role: "Og'ir Qal'a Tanki",
    hpBonus: 65,
    speedBonus: -1.4,
    dmgMult: 1.18,
    fireRateMult: 0.92,
    defaultGun: 'siege152',
    defaultHull: 'heavy',
  },
  {
    id: 'leopard',
    name: 'Leopard 2A7 PRO',
    role: 'Uzoq Masofa Snayperi',
    hpBonus: 25,
    speedBonus: 0.8,
    dmgMult: 1.25,
    fireRateMult: 0.95,
    defaultGun: 'smooth120',
    defaultHull: 'standard',
  },
  {
    id: 'k2',
    name: 'K2 Black Panther',
    role: 'Tezkor Hujumchi',
    hpBonus: 0,
    speedBonus: 3.4,
    dmgMult: 1.0,
    fireRateMult: 1.18,
    defaultGun: 'smooth120',
    defaultHull: 'scout',
  },
  {
    id: 'terminator',
    name: 'BMPT Terminator PRO',
    role: 'Qo‘shaloq Avto-Zambarak',
    hpBonus: 45,
    speedBonus: 0.2,
    dmgMult: 1.12,
    fireRateMult: 1.32,
    defaultGun: 'twin40',
    defaultHull: 'heavy',
  },
];

export interface TankTuning {
  model: TankModelId;
  hull: HullType;
  gun: GunType;
  camo: CamoId;
  eraArmor: boolean;
  smokeLaunchers: boolean;
  fuelDrums: boolean;
  roofMg: boolean;
  laserSight: boolean;
  stickerDataUrl: string | null;
}

export const DEFAULT_TUNING: TankTuning = {
  model: 't90',
  hull: 'standard',
  gun: 'smooth120',
  camo: 'forest',
  eraArmor: true,
  smokeLaunchers: true,
  fuelDrums: true,
  roofMg: true,
  laserSight: true,
  stickerDataUrl: null,
};

export interface ZoneMapConfig {
  id: ZoneMapId;
  name: string;
  subtitle: string;
  skyColor: number;
  fogColor: number;
  fogDensity: number;
  groundBase: string;
  groundAccent: string;
  rockColor: number;
  foliageColor: number;
  accentHex: string;
}

export const ZONE_MAPS: Record<ZoneMapId, ZoneMapConfig> = {
  erangel: {
    id: 'erangel',
    name: 'Erangel Harbiy Baza',
    subtitle: "Keng o'rmon, beton angarlar va radar poligoni",
    skyColor: 0x16222e,
    fogColor: 0x182430,
    fogDensity: 0.0021,
    groundBase: '#3a4632',
    groundAccent: '#2b3526',
    rockColor: 0x4b5563,
    foliageColor: 0x2d4c2b,
    accentHex: '#84cc16',
  },
  miramar: {
    id: 'miramar',
    name: "Miramar Cho'l Poligoni",
    subtitle: "Qum barxanlari, neft minoralari va katta kanyon",
    skyColor: 0x2a1e16,
    fogColor: 0x302218,
    fogDensity: 0.0022,
    groundBase: '#785a3a',
    groundAccent: '#5c4328',
    rockColor: 0x855e42,
    foliageColor: 0x6b5b3e,
    accentHex: '#f59e0b',
  },
  vikendi: {
    id: 'vikendi',
    name: 'Vikendi Qorli Zavod',
    subtitle: "Ulkan muzlagan tundra va qorli harbiy zavod",
    skyColor: 0x1c2738,
    fogColor: 0x223044,
    fogDensity: 0.0022,
    groundBase: '#cbd5e1',
    groundAccent: '#94a3b8',
    rockColor: 0x475569,
    foliageColor: 0x1e3a34,
    accentHex: '#38bdf8',
  },
  sanhok: {
    id: 'sanhok',
    name: "Sanhok Tropik O'rmon",
    subtitle: "Keng tropik vodiy, xarobalar va zich palma",
    skyColor: 0x10201c,
    fogColor: 0x122620,
    fogDensity: 0.0023,
    groundBase: '#283d27',
    groundAccent: '#1c2d1b',
    rockColor: 0x3f4a3c,
    foliageColor: 0x15803d,
    accentHex: '#10b981',
  },
};

export interface CamoConfig {
  id: CamoId;
  name: string;
  primary: string;
  secondary: string;
  pattern: string;
  swatch: string;
}

export const CAMO_LIST: CamoConfig[] = [
  { id: 'forest', name: "O'rmon Kamo", primary: '#3f4d36', secondary: '#2a3324', pattern: '#566647', swatch: '#4d5d42' },
  { id: 'desert', name: "Cho'l Qumi", primary: '#a18862', secondary: '#786242', pattern: '#c2a87e', swatch: '#b0966e' },
  { id: 'arctic', name: 'Qishki Oq', primary: '#cbd5e1', secondary: '#64748b', pattern: '#f1f5f9', swatch: '#e2e8f0' },
  { id: 'obsidian', name: 'Qora Taktik', primary: '#1e293b', secondary: '#0f172a', pattern: '#334155', swatch: '#1e293b' },
  { id: 'gold', name: 'Oltin Elita', primary: '#b45309', secondary: '#451a03', pattern: '#f59e0b', swatch: '#d97706' },
  { id: 'crimson', name: 'Qizil Legion', primary: '#7f1d1d', secondary: '#3b0712', pattern: '#dc2626', swatch: '#b91c1c' },
];

export type EnemyKind = 'scout' | 'heavy' | 'blitz' | 'boss';

export interface UpgradeLevels {
  armor: number;
  cannon: number;
  engine: number;
  shield: number;
}

export interface UpgradeOption {
  key: keyof UpgradeLevels;
  title: string;
  description: string;
  baseCost: number;
  maxLevel: number;
}

export const UPGRADE_OPTIONS: UpgradeOption[] = [
  {
    key: 'armor',
    title: 'Titan Zirh',
    description: "Maksimal jonni +40 oshiradi va tankni to'liq ta'mirlaydi.",
    baseCost: 40,
    maxLevel: 8,
  },
  {
    key: 'cannon',
    title: 'Zambarak Kuchi',
    description: "Zarba kuchini +25% oshiradi (3-darajada uchlik o'q ochiladi).",
    baseCost: 50,
    maxLevel: 8,
  },
  {
    key: 'engine',
    title: 'Turbo Dvigatel',
    description: 'Harakat tezligi va Dash qayta tiklanishini tezlashtiradi.',
    baseCost: 35,
    maxLevel: 6,
  },
  {
    key: 'shield',
    title: 'Energiya Qalqoni',
    description: 'Avtomatik tiklanuvchi himoya qalqonini kuchaytiradi.',
    baseCost: 45,
    maxLevel: 6,
  },
];

export interface KillFeedItem {
  id: number;
  killer: string;
  victim: string;
  weapon: string;
  killerTeam?: 'blue' | 'red';
  victimTeam?: 'blue' | 'red';
}

export interface RadarActor {
  id: string;
  x: number;
  z: number;
  kind: 'self' | 'ally' | 'enemy' | 'boss' | 'airdrop';
}

export interface RoomMember {
  id: string;
  name: string;
  team: 'blue' | 'red';
  ready: boolean;
  isHost: boolean;
  isBot: boolean;
  tuning: TankTuning;
  kills: number;
  deaths: number;
  alive: boolean;
}

export interface PendingJoinRequest {
  id: string;
  name: string;
  team: TeamId;
  tuning: TankTuning;
  requestedAt: number;
}

export interface ServerSummary {
  code: string;
  serverName: string;
  hostName: string;
  hostHero: TankModelId;
  mode: MatchMode;
  mapId: ZoneMapId;
  status: 'waiting' | 'playing' | 'finished';
  locked: boolean;
  playerCount: number;
  maxPlayers: number;
  pendingCount: number;
  createdAt: number;
}

export interface RoomState {
  code: string;
  serverName: string;
  mode: MatchMode;
  mapId: ZoneMapId;
  hostId: string;
  status: 'waiting' | 'playing' | 'finished';
  locked: boolean;
  fillBots: boolean;
  members: RoomMember[];
  pendingRequests: PendingJoinRequest[];
  blueScore: number;
  redScore: number;
  targetScore: number;
  winnerTeam: 'blue' | 'red' | null;
  winnerName: string | null;
}

export interface HudSnapshot {
  phase: GamePhase;
  mode: MatchMode;
  mapId: ZoneMapId;
  hp: number;
  maxHp: number;
  shield: number;
  maxShield: number;
  score: number;
  highScore: number;
  bestWave: number;
  credits: number;
  wave: number;
  enemiesRemaining: number;
  aliveCount: number;
  combo: number;
  dashCooldown: number;
  shockwaveCooldown: number;
  smokeCooldown: number;
  overdriveTimer: number;
  bossActive: boolean;
  bossName: string;
  bossHp: number;
  bossMaxHp: number;
  kills: number;
  deaths: number;
  headingDeg: number;
  cameraMode: CameraMode;
  autoAim: boolean;
  muted: boolean;
  upgrades: UpgradeLevels;
  announcement: string;
  zoneRadius: number;
  targetZoneRadius: number;
  zoneCenterX: number;
  zoneCenterZ: number;
  zoneTimer: number;
  outsideZone: boolean;
  radarActors: RadarActor[];
  killFeed: KillFeedItem[];
  blueScore: number;
  redScore: number;
  targetScore: number;
  matchWinner: string | null;
  myTeam: TeamId;
  reloadProgress: number;
  aimDistance: number;
}

export const STORAGE_KEY = 'temir_qorgon_pubg_v3';

export interface SavedProfile {
  playerName: string;
  highScore: number;
  bestWave: number;
  totalKills: number;
  tuning: TankTuning;
  mapId: ZoneMapId;
  faction: TeamId;
}

export function loadSavedProfile(): SavedProfile {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        playerName: 'Komandir-' + Math.floor(100 + Math.random() * 899),
        highScore: 0,
        bestWave: 1,
        totalKills: 0,
        tuning: { ...DEFAULT_TUNING },
        mapId: 'erangel',
        faction: 'blue',
      };
    }
    const p = JSON.parse(raw) as Partial<SavedProfile>;
    return {
      playerName:
        typeof p.playerName === 'string' && p.playerName.trim()
          ? p.playerName.slice(0, 18)
          : 'Komandir',
      highScore: typeof p.highScore === 'number' ? p.highScore : 0,
      bestWave: typeof p.bestWave === 'number' ? p.bestWave : 1,
      totalKills: typeof p.totalKills === 'number' ? p.totalKills : 0,
      tuning: { ...DEFAULT_TUNING, ...(p.tuning || {}) },
      mapId: p.mapId && p.mapId in ZONE_MAPS ? p.mapId : 'erangel',
      faction: p.faction === 'red' ? 'red' : 'blue',
    };
  } catch {
    return {
      playerName: 'Komandir',
      highScore: 0,
      bestWave: 1,
      totalKills: 0,
      tuning: { ...DEFAULT_TUNING },
      mapId: 'erangel',
      faction: 'blue',
    };
  }
}

export function saveProfile(profile: SavedProfile): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore storage quota errors
  }
}
