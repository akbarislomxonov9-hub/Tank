import { ARENA_RADIUS } from './models';
import {
  DEFAULT_TUNING,
  MatchMode,
  RoomState,
  TankModelId,
  TankTuning,
  TeamId,
  ZoneMapId,
} from './types';

const SERVER_OBSTACLES: [number, number, number][] = [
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

interface SimPlayer {
  id: string;
  name: string;
  team: TeamId;
  ready: boolean;
  isHost: boolean;
  isBot: boolean;
  tuning: TankTuning;
  x: number;
  z: number;
  hullYaw: number;
  turretYaw: number;
  hp: number;
  maxHp: number;
  shield: number;
  maxShield: number;
  alive: boolean;
  respawnTimer: number;
  kills: number;
  deaths: number;
  botFireTimer: number;
  botStrafeDir: number;
  botStrafeTimer: number;
  lastFireAt: number;
}

interface SimProjectile {
  id: number;
  ownerId: string;
  team: TeamId;
  x: number;
  z: number;
  vx: number;
  vz: number;
  damage: number;
  radius: number;
  life: number;
  weapon: string;
}

function sanitizeSticker(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  if (raw.length > 140000) return null;
  if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(raw)) {
    return raw;
  }
  return null;
}

function sanitizeTuning(raw: unknown): TankTuning {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_TUNING };
  const t = raw as Partial<TankTuning>;
  const models = ['t90', 'abrams', 'leopard', 'k2', 'terminator'];
  const hulls = ['standard', 'heavy', 'scout'];
  const guns = ['smooth120', 'siege152', 'twin40'];
  const camos = ['forest', 'desert', 'arctic', 'obsidian', 'gold', 'crimson'];
  return {
    model: models.includes(String(t.model)) ? (t.model as TankModelId) : 't90',
    hull: hulls.includes(String(t.hull)) ? (t.hull as TankTuning['hull']) : 'standard',
    gun: guns.includes(String(t.gun)) ? (t.gun as TankTuning['gun']) : 'smooth120',
    camo: camos.includes(String(t.camo)) ? (t.camo as TankTuning['camo']) : 'forest',
    eraArmor: Boolean(t.eraArmor),
    smokeLaunchers: Boolean(t.smokeLaunchers),
    fuelDrums: Boolean(t.fuelDrums),
    roofMg: Boolean(t.roofMg),
    laserSight: Boolean(t.laserSight),
    stickerDataUrl: sanitizeSticker(t.stickerDataUrl),
  };
}

function computeVitals(tuning: TankTuning): { maxHp: number; maxShield: number } {
  let baseHp = 150;
  if (tuning.hull === 'heavy') baseHp = 210;
  else if (tuning.hull === 'scout') baseHp = 120;

  if (tuning.model === 'abrams') baseHp += 65;
  else if (tuning.model === 'terminator') baseHp += 45;
  else if (tuning.model === 'leopard') baseHp += 25;
  else if (tuning.model === 't90') baseHp += 15;

  if (tuning.eraArmor) baseHp += 35;
  return { maxHp: baseHp, maxShield: 55 };
}

function maxPlayersForMode(mode: 'duel' | 'squad2' | 'squad4'): number {
  if (mode === 'duel') return 2;
  if (mode === 'squad2') return 4;
  return 8;
}

function targetScoreForMode(mode: 'duel' | 'squad2' | 'squad4'): number {
  if (mode === 'duel') return 3;
  if (mode === 'squad2') return 10;
  return 16;
}

function spawnForTeam(team: TeamId, idx: number, zoneR: number) {
  const r = Math.min(zoneR * 0.65, 145);
  const spread = ((idx % 4) - 1.5) * 22;
  return team === 'blue' ? { x: spread, z: r, yaw: Math.PI } : { x: spread, z: -r, yaw: 0 };
}

export class HostRoomSimulator {
  public code: string;
  public serverName: string;
  public mode: 'duel' | 'squad2' | 'squad4';
  public mapId: ZoneMapId;
  public hostId: string;
  public status: 'waiting' | 'playing' | 'finished' = 'waiting';
  public locked = false;
  public fillBots: boolean;
  public players = new Map<string, SimPlayer>();
  public pendingRequests = new Map<
    string,
    { id: string; name: string; team: TeamId; tuning: TankTuning; requestedAt: number }
  >();
  public createdAt = Date.now();
  private projectiles: SimProjectile[] = [];
  private nextProjId = 1;
  private blueScore = 0;
  private redScore = 0;
  private targetScore: number;
  private winnerTeam: TeamId | null = null;
  private winnerName: string | null = null;
  private zoneRadius = ARENA_RADIUS;
  private targetZoneRadius = 165;
  private zoneCenterX = 0;
  private zoneCenterZ = 0;
  private zoneTimer = 34;
  private zonePhase = 1;
  private lastTick = Date.now();
  private tickTimer: number | null = null;

  private onEmit: (targetId: string | null, type: string, payload: unknown) => void;
  private onMetaChange?: () => void;

  constructor(
    code: string,
    serverName: string,
    hostId: string,
    hostName: string,
    mode: MatchMode,
    mapId: ZoneMapId,
    tuning: TankTuning,
    team: TeamId,
    onEmit: (targetId: string | null, type: string, payload: unknown) => void,
    onMetaChange?: () => void,
  ) {
    this.code = code;
    const cleanHostName = hostName.replace(/[\r\n\t<>]/g, ' ').trim().slice(0, 18) || 'Komandir';
    this.serverName =
      serverName.replace(/[\r\n\t<>]/g, ' ').trim().slice(0, 28) || `${cleanHostName} Arenasi`;
    this.mode = mode === 'squad2' || mode === 'squad4' ? mode : 'duel';
    this.mapId = mapId;
    this.hostId = hostId;
    this.fillBots = this.mode !== 'duel';
    this.targetScore = targetScoreForMode(this.mode);
    this.onEmit = onEmit;
    this.onMetaChange = onMetaChange;

    const cleanTuning = sanitizeTuning(tuning);
    const vitals = computeVitals(cleanTuning);
    this.players.set(hostId, {
      id: hostId,
      name: cleanHostName,
      team,
      ready: true,
      isHost: true,
      isBot: false,
      tuning: cleanTuning,
      x: 0,
      z: 0,
      hullYaw: 0,
      turretYaw: 0,
      hp: vitals.maxHp,
      maxHp: vitals.maxHp,
      shield: vitals.maxShield,
      maxShield: vitals.maxShield,
      alive: true,
      respawnTimer: 0,
      kills: 0,
      deaths: 0,
      botFireTimer: 1,
      botStrafeDir: 1,
      botStrafeTimer: 2,
      lastFireAt: 0,
    });

    this.tickTimer = window.setInterval(() => this.tick(), 50);
  }

  public getSummary() {
    const host = this.players.get(this.hostId);
    const humans = Array.from(this.players.values()).filter((p) => !p.isBot).length;
    return {
      code: this.code,
      serverName: this.serverName,
      hostName: host?.name || 'Komandir',
      hostHero: host?.tuning.model || 't90',
      mode: this.mode,
      mapId: this.mapId,
      status: this.status,
      locked: this.locked,
      playerCount: humans,
      maxPlayers: maxPlayersForMode(this.mode),
      pendingCount: this.pendingRequests.size,
      createdAt: this.createdAt,
    };
  }

  public serialize(): RoomState {
    return {
      code: this.code,
      serverName: this.serverName,
      mode: this.mode,
      mapId: this.mapId,
      hostId: this.hostId,
      status: this.status,
      locked: this.locked,
      fillBots: this.fillBots,
      blueScore: this.blueScore,
      redScore: this.redScore,
      targetScore: this.targetScore,
      winnerTeam: this.winnerTeam,
      winnerName: this.winnerName,
      members: Array.from(this.players.values()).map((p) => ({
        id: p.id,
        name: p.name,
        team: p.team,
        ready: p.ready,
        isHost: p.isHost,
        isBot: p.isBot,
        tuning: p.tuning,
        kills: p.kills,
        deaths: p.deaths,
        alive: p.alive,
      })),
      pendingRequests: Array.from(this.pendingRequests.values()),
    };
  }

  public handlePeerJoin(
    peerId: string,
    name: string,
    tuningRaw: unknown,
    preferredTeam?: TeamId,
  ): void {
    if (this.locked || this.status === 'playing') {
      this.onEmit(peerId, 'room:error', {
        message: 'Bu server bloklangan — jang boshlangan.',
      });
      return;
    }
    if (this.status === 'finished') {
      this.status = 'waiting';
      this.locked = false;
      for (const [pid, p] of this.players.entries()) {
        if (p.isBot) this.players.delete(pid);
      }
    }

    const humanPlayers = Array.from(this.players.values()).filter(
      (p) => !p.isBot && p.id !== peerId,
    );
    const maxTotal = maxPlayersForMode(this.mode);
    if (humanPlayers.length >= maxTotal) {
      this.onEmit(peerId, 'room:error', { message: "Server to'lib bo'lgan va bloklangan." });
      return;
    }

    if (this.players.has(peerId)) {
      this.onEmit(peerId, 'room:joined', this.serialize());
      return;
    }

    const cleanName = String(name || 'Jangchi').replace(/[\r\n\t<>]/g, ' ').trim().slice(0, 18) || 'Jangchi';
    const cleanTuning = sanitizeTuning(tuningRaw);
    const reqObj = {
      id: peerId,
      name: cleanName,
      team: preferredTeam === 'red' ? ('red' as TeamId) : ('blue' as TeamId),
      tuning: cleanTuning,
      requestedAt: Date.now(),
    };
    this.pendingRequests.set(peerId, reqObj);

    const host = this.players.get(this.hostId);
    this.onEmit(peerId, 'room:pending', {
      code: this.code,
      serverName: this.serverName,
      hostName: host?.name || 'Host',
      mode: this.mode,
    });
    this.onEmit(this.hostId, 'room:join_request', {
      code: this.code,
      serverName: this.serverName,
      mode: this.mode,
      request: reqObj,
    });
    this.onEmit(null, 'room:state', this.serialize());
    this.onMetaChange?.();
  }

  public handleCancelRequest(peerId: string): void {
    if (!this.pendingRequests.delete(peerId)) return;
    this.onEmit(null, 'room:state', this.serialize());
    this.onMetaChange?.();
  }

  public handleRespondRequest(senderId: string, requestId: string, accept: boolean): void {
    if (senderId !== this.hostId) return;
    const reqObj = this.pendingRequests.get(requestId);
    if (!reqObj) return;
    this.pendingRequests.delete(requestId);

    const host = this.players.get(this.hostId);
    if (!accept) {
      this.onEmit(requestId, 'room:rejected', {
        code: this.code,
        serverName: this.serverName,
        message: `${host?.name || 'Server egasi'} so‘rovingizni rad etdi.`,
      });
      this.onEmit(null, 'room:state', this.serialize());
      this.onMetaChange?.();
      return;
    }

    const humanPlayers = Array.from(this.players.values()).filter((p) => !p.isBot);
    const maxTotal = maxPlayersForMode(this.mode);
    if (this.locked || this.status === 'playing' || humanPlayers.length >= maxTotal) {
      this.onEmit(requestId, 'room:rejected', {
        code: this.code,
        serverName: this.serverName,
        message: "Server allaqachon to'lgan va bloklangan.",
      });
      this.onEmit(null, 'room:state', this.serialize());
      this.onMetaChange?.();
      return;
    }

    const maxPerTeam = maxTotal / 2;
    const blueCnt = humanPlayers.filter((p) => p.team === 'blue').length;
    const redCnt = humanPlayers.filter((p) => p.team === 'red').length;

    let team: TeamId = 'blue';
    if (this.mode === 'duel') team = blueCnt === 0 ? 'blue' : 'red';
    else if (reqObj.team === 'blue' && blueCnt < maxPerTeam) team = 'blue';
    else if (reqObj.team === 'red' && redCnt < maxPerTeam) team = 'red';
    else if (blueCnt < maxPerTeam && blueCnt <= redCnt) team = 'blue';
    else team = 'red';

    const vitals = computeVitals(reqObj.tuning);
    this.players.set(reqObj.id, {
      id: reqObj.id,
      name: reqObj.name,
      team,
      ready: true,
      isHost: false,
      isBot: false,
      tuning: reqObj.tuning,
      x: 0,
      z: 0,
      hullYaw: 0,
      turretYaw: 0,
      hp: vitals.maxHp,
      maxHp: vitals.maxHp,
      shield: vitals.maxShield,
      maxShield: vitals.maxShield,
      alive: true,
      respawnTimer: 0,
      kills: 0,
      deaths: 0,
      botFireTimer: 1,
      botStrafeDir: 1,
      botStrafeTimer: 2,
      lastFireAt: 0,
    });

    const state = this.serialize();
    this.onEmit(reqObj.id, 'room:joined', state);
    this.onEmit(null, 'room:state', state);

    const updatedHumans = Array.from(this.players.values()).filter((p) => !p.isBot).length;
    if (this.mode === 'duel' || updatedHumans >= maxTotal) {
      this.startMatch();
    } else {
      this.onMetaChange?.();
    }
  }

  public handlePeerLeave(peerId: string): void {
    const removedPending = this.pendingRequests.delete(peerId);
    const removedPlayer = this.players.delete(peerId);
    if (!removedPending && !removedPlayer) return;
    this.onEmit(null, 'room:state', this.serialize());
    this.onMetaChange?.();
  }

  public handleRoomUpdate(
    senderId: string,
    payload: {
      team?: TeamId;
      ready?: boolean;
      mode?: MatchMode;
      mapId?: ZoneMapId;
      fillBots?: boolean;
      tuning?: TankTuning;
    },
  ): void {
    const m = this.players.get(senderId);
    if (!m) return;

    if (payload.team === 'blue' || payload.team === 'red') {
      const targetTeam = payload.team;
      if (targetTeam !== m.team) {
        const maxPerTeam = maxPlayersForMode(this.mode) / 2;
        const cnt = Array.from(this.players.values()).filter(
          (p) => !p.isBot && p.team === targetTeam,
        ).length;
        if (cnt < maxPerTeam) {
          m.team = targetTeam;
        } else {
          this.onEmit(senderId, 'room:error', {
            message:
              targetTeam === 'blue'
                ? 'Yaxshilar tomoni to‘lgan!'
                : 'Terror tomoni to‘lgan!',
          });
        }
      }
    }
    if (typeof payload.ready === 'boolean') m.ready = payload.ready;
    if (payload.tuning) m.tuning = sanitizeTuning(payload.tuning);

    if (m.isHost) {
      if (payload.mode === 'duel' || payload.mode === 'squad2' || payload.mode === 'squad4') {
        this.mode = payload.mode;
        this.targetScore = targetScoreForMode(this.mode);
      }
      if (
        payload.mapId === 'erangel' ||
        payload.mapId === 'miramar' ||
        payload.mapId === 'vikendi' ||
        payload.mapId === 'sanhok'
      ) {
        this.mapId = payload.mapId;
      }
      if (typeof payload.fillBots === 'boolean') {
        this.fillBots = payload.fillBots;
      }
    }

    this.onEmit(null, 'room:state', this.serialize());
    this.onMetaChange?.();
  }

  public startMatch(): void {
    for (const [pid, p] of this.players.entries()) {
      if (p.isBot) this.players.delete(pid);
    }

    const maxSlots = maxPlayersForMode(this.mode);
    const perTeam = maxSlots / 2;

    if (this.fillBots || this.players.size === 1) {
      const models: TankModelId[] = ['t90', 'abrams', 'leopard', 'k2', 'terminator'];
      const camos: TankTuning['camo'][] = ['forest', 'desert', 'arctic', 'obsidian', 'crimson'];
      const hulls: TankTuning['hull'][] = ['standard', 'heavy', 'scout'];
      const guns: TankTuning['gun'][] = ['smooth120', 'siege152', 'twin40'];

      const blueCnt = Array.from(this.players.values()).filter((p) => p.team === 'blue').length;
      const redCnt = Array.from(this.players.values()).filter((p) => p.team === 'red').length;

      let botIdx = 1;
      for (let i = blueCnt; i < perTeam; i++) {
        const id = `bot_b_${Date.now()}_${botIdx++}`;
        this.players.set(id, {
          id,
          name: `Yaxshi-Alpha ${i + 1}`,
          team: 'blue',
          ready: true,
          isHost: false,
          isBot: true,
          tuning: {
            model: models[i % models.length],
            hull: hulls[i % hulls.length],
            gun: guns[i % guns.length],
            camo: camos[i % camos.length],
            eraArmor: true,
            smokeLaunchers: true,
            fuelDrums: i % 2 === 0,
            roofMg: true,
            laserSight: true,
            stickerDataUrl: null,
          },
          x: 0,
          z: 0,
          hullYaw: 0,
          turretYaw: 0,
          hp: 180,
          maxHp: 180,
          shield: 55,
          maxShield: 55,
          alive: true,
          respawnTimer: 0,
          kills: 0,
          deaths: 0,
          botFireTimer: 1 + Math.random(),
          botStrafeDir: Math.random() > 0.5 ? 1 : -1,
          botStrafeTimer: 2,
          lastFireAt: 0,
        });
      }

      for (let i = redCnt; i < perTeam; i++) {
        const id = `bot_r_${Date.now()}_${botIdx++}`;
        this.players.set(id, {
          id,
          name: `Terror-Legion ${i + 1}`,
          team: 'red',
          ready: true,
          isHost: false,
          isBot: true,
          tuning: {
            model: models[(i + 2) % models.length],
            hull: hulls[(i + 1) % hulls.length],
            gun: guns[(i + 1) % guns.length],
            camo: 'crimson',
            eraArmor: true,
            smokeLaunchers: true,
            fuelDrums: true,
            roofMg: true,
            laserSight: true,
            stickerDataUrl: null,
          },
          x: 0,
          z: 0,
          hullYaw: 0,
          turretYaw: 0,
          hp: 180,
          maxHp: 180,
          shield: 55,
          maxShield: 55,
          alive: true,
          respawnTimer: 0,
          kills: 0,
          deaths: 0,
          botFireTimer: 1 + Math.random(),
          botStrafeDir: Math.random() > 0.5 ? 1 : -1,
          botStrafeTimer: 2,
          lastFireAt: 0,
        });
      }
    }

    this.status = 'playing';
    this.locked = true;
    for (const [reqId] of this.pendingRequests.entries()) {
      this.onEmit(reqId, 'room:rejected', {
        code: this.code,
        serverName: this.serverName,
        message: 'Server bloklandi — jang boshlandi.',
      });
    }
    this.pendingRequests.clear();
    this.onMetaChange?.();
    this.projectiles = [];
    this.blueScore = 0;
    this.redScore = 0;
    this.targetScore = targetScoreForMode(this.mode);
    this.winnerTeam = null;
    this.winnerName = null;
    this.zoneRadius = ARENA_RADIUS;
    this.targetZoneRadius = 165;
    this.zoneCenterX = (Math.random() - 0.5) * 32;
    this.zoneCenterZ = (Math.random() - 0.5) * 32;
    this.zoneTimer = 34;
    this.zonePhase = 1;
    this.lastTick = Date.now();

    let bIdx = 0;
    let rIdx = 0;
    for (const p of this.players.values()) {
      const vitals = computeVitals(p.tuning);
      p.maxHp = vitals.maxHp;
      p.hp = vitals.maxHp;
      p.maxShield = vitals.maxShield;
      p.shield = vitals.maxShield;
      p.kills = 0;
      p.deaths = 0;
      p.alive = true;
      p.respawnTimer = 0;
      p.lastFireAt = 0;
      const sp = spawnForTeam(p.team, p.team === 'blue' ? bIdx++ : rIdx++, this.zoneRadius);
      p.x = sp.x;
      p.z = sp.z;
      p.hullYaw = sp.yaw;
      p.turretYaw = sp.yaw;
    }

    const playersSnap = Array.from(this.players.values()).map((a) => ({
      id: a.id,
      name: a.name,
      team: a.team,
      isBot: a.isBot,
      tuning: a.tuning,
      x: a.x,
      z: a.z,
      hullYaw: a.hullYaw,
      turretYaw: a.turretYaw,
      hp: Math.ceil(a.hp),
      maxHp: a.maxHp,
      shield: Math.ceil(a.shield),
      maxShield: a.maxShield,
      alive: a.alive,
      kills: a.kills,
      deaths: a.deaths,
    }));

    const state = this.serialize();
    this.onEmit(null, 'room:state', state);
    this.onEmit(null, 'match:started', {
      room: state,
      zoneRadius: this.zoneRadius,
      targetZoneRadius: this.targetZoneRadius,
      zoneCenterX: this.zoneCenterX,
      zoneCenterZ: this.zoneCenterZ,
      zoneTimer: this.zoneTimer,
      players: playersSnap,
    });
  }

  public handlePlayerState(
    senderId: string,
    payload: { x: number; z: number; hullYaw: number; turretYaw: number },
  ): void {
    if (this.status !== 'playing') return;
    const m = this.players.get(senderId);
    if (!m || !m.alive) return;
    const x = Number(payload.x);
    const z = Number(payload.z);
    if (Number.isFinite(x) && Number.isFinite(z)) {
      const dist = Math.hypot(x, z);
      if (dist > ARENA_RADIUS) {
        m.x = (x / dist) * ARENA_RADIUS;
        m.z = (z / dist) * ARENA_RADIUS;
      } else {
        m.x = x;
        m.z = z;
      }
    }
    if (Number.isFinite(payload.hullYaw)) m.hullYaw = payload.hullYaw;
    if (Number.isFinite(payload.turretYaw)) m.turretYaw = payload.turretYaw;
  }

  public handlePlayerFire(
    senderId: string,
    payload: { x: number; z: number; angle: number },
  ): void {
    if (this.status !== 'playing') return;
    const m = this.players.get(senderId);
    if (!m || !m.alive) return;

    const nowMs = Date.now();
    const effectiveGun = m.tuning.model === 'terminator' ? 'twin40' : m.tuning.gun;
    const minCooldownMs = effectiveGun === 'twin40' ? 140 : effectiveGun === 'siege152' ? 520 : 280;
    if (nowMs - m.lastFireAt < minCooldownMs) return;
    m.lastFireAt = nowMs;

    const x = Number(payload.x);
    const z = Number(payload.z);
    const angle = Number(payload.angle);
    if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(angle)) return;

    const originDist = Math.hypot(x - m.x, z - m.z);
    const fireX = originDist > 6 ? m.x + Math.sin(angle) * 3.1 : x;
    const fireZ = originDist > 6 ? m.z + Math.cos(angle) * 3.1 : z;

    let dmg = effectiveGun === 'siege152' ? 44 : effectiveGun === 'twin40' ? 19 : 30;
    if (m.tuning.model === 'leopard') dmg = Math.round(dmg * 1.2);
    else if (m.tuning.model === 'abrams') dmg = Math.round(dmg * 1.15);

    const speed = effectiveGun === 'siege152' ? 58 : 70;
    const weapon = effectiveGun === 'siege152' ? '152mm' : effectiveGun === 'twin40' ? '40mm' : '120mm';

    const proj: SimProjectile = {
      id: this.nextProjId++,
      ownerId: m.id,
      team: m.team,
      x: fireX,
      z: fireZ,
      vx: Math.sin(angle) * speed,
      vz: Math.cos(angle) * speed,
      damage: dmg,
      radius: 0.65,
      life: 2.1,
      weapon,
    };
    this.projectiles.push(proj);
    this.onEmit(null, 'match:shot', proj);
  }

  private tick(): void {
    if (this.status !== 'playing') return;
    const now = Date.now();
    const dt = Math.min(0.1, (now - this.lastTick) / 1000);
    this.lastTick = now;

    this.zoneTimer -= dt;
    if (this.zoneTimer <= 0) {
      if (this.zoneRadius > this.targetZoneRadius) {
        this.zoneRadius = Math.max(this.targetZoneRadius, this.zoneRadius - 12 * dt);
      } else if (this.zonePhase < 4) {
        this.zonePhase += 1;
        this.targetZoneRadius = Math.max(32, this.targetZoneRadius - 42);
        this.zoneTimer = 28;
      }
    }

    const actors = Array.from(this.players.values());

    for (const p of actors) {
      if (!p.alive) {
        p.respawnTimer -= dt;
        if (p.respawnTimer <= 0) {
          p.alive = true;
          const v = computeVitals(p.tuning);
          p.hp = v.maxHp;
          p.shield = v.maxShield;
          const ang = Math.random() * Math.PI * 2;
          const dist = Math.min(this.zoneRadius * 0.65, 110);
          p.x = this.zoneCenterX + Math.cos(ang) * dist;
          p.z = this.zoneCenterZ + Math.sin(ang) * dist;
        }
        continue;
      }

      if (p.shield < p.maxShield) {
        p.shield = Math.min(p.maxShield, p.shield + 4 * dt);
      }

      const distToZone = Math.hypot(p.x - this.zoneCenterX, p.z - this.zoneCenterZ);
      if (distToZone > this.zoneRadius) {
        p.hp -= (6 + this.zonePhase * 2) * dt;
        if (p.hp <= 0) {
          p.hp = 0;
          p.alive = false;
          p.respawnTimer = 3.5;
          p.deaths += 1;
          if (p.team === 'blue') this.redScore += 1;
          else this.blueScore += 1;
          this.onEmit(null, 'match:kill', {
            killer: 'Moviy Zona',
            victim: p.name,
            weapon: 'Zona',
            victimTeam: p.team,
          });
        }
      }

      if (p.isBot && p.alive) {
        let nearest: SimPlayer | null = null;
        let bestDist = Infinity;
        for (const other of actors) {
          if (other.team !== p.team && other.alive) {
            const d = Math.hypot(other.x - p.x, other.z - p.z);
            if (d < bestDist) {
              bestDist = d;
              nearest = other;
            }
          }
        }

        p.botStrafeTimer -= dt;
        if (p.botStrafeTimer <= 0) {
          p.botStrafeTimer = 1.6 + Math.random() * 2;
          p.botStrafeDir = -p.botStrafeDir;
        }

        const speed =
          p.tuning.model === 'k2'
            ? 16.5
            : p.tuning.hull === 'scout'
              ? 15
              : p.tuning.hull === 'heavy'
                ? 10.5
                : 12.8;

        if (distToZone > this.zoneRadius * 0.85) {
          const zx = this.zoneCenterX - p.x;
          const zz = this.zoneCenterZ - p.z;
          const zd = Math.hypot(zx, zz) || 1;
          p.x += (zx / zd) * speed * dt;
          p.z += (zz / zd) * speed * dt;
          p.hullYaw = Math.atan2(zx, zz);
        } else if (nearest) {
          const dx = nearest.x - p.x;
          const dz = nearest.z - p.z;
          const dist = Math.hypot(dx, dz) || 1;
          const dirX = dx / dist;
          const dirZ = dz / dist;
          p.turretYaw = Math.atan2(dirX, dirZ);

          let moveX = dirX;
          let moveZ = dirZ;
          if (dist < 32) {
            moveX = -dirZ * p.botStrafeDir + dirX * 0.2;
            moveZ = dirX * p.botStrafeDir + dirZ * 0.2;
          }
          const mLen = Math.hypot(moveX, moveZ) || 1;
          p.x += (moveX / mLen) * speed * dt;
          p.z += (moveZ / mLen) * speed * dt;
          p.hullYaw = Math.atan2(moveX, moveZ);

          const rDist = Math.hypot(p.x, p.z);
          if (rDist > ARENA_RADIUS - 3) {
            p.x = (p.x / rDist) * (ARENA_RADIUS - 3);
            p.z = (p.z / rDist) * (ARENA_RADIUS - 3);
          }

          p.botFireTimer -= dt;
          if (p.botFireTimer <= 0 && dist < 72) {
            p.botFireTimer =
              p.tuning.gun === 'twin40' ? 0.55 : p.tuning.gun === 'siege152' ? 1.55 : 1.05;
            const dmg = p.tuning.gun === 'siege152' ? 40 : p.tuning.gun === 'twin40' ? 17 : 28;
            const bSpeed = p.tuning.gun === 'siege152' ? 58 : 68;
            const weapon =
              p.tuning.gun === 'siege152' ? '152mm' : p.tuning.gun === 'twin40' ? '40mm' : '120mm';
            const proj: SimProjectile = {
              id: this.nextProjId++,
              ownerId: p.id,
              team: p.team,
              x: p.x + Math.sin(p.turretYaw) * 3.1,
              z: p.z + Math.cos(p.turretYaw) * 3.1,
              vx: Math.sin(p.turretYaw) * bSpeed,
              vz: Math.cos(p.turretYaw) * bSpeed,
              damage: dmg,
              radius: 0.65,
              life: 2.1,
              weapon,
            };
            this.projectiles.push(proj);
            this.onEmit(null, 'match:shot', proj);
          }
        }
      }
    }

    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      pr.life -= dt;
      if (pr.life <= 0) {
        this.projectiles.splice(i, 1);
        continue;
      }
      pr.x += pr.vx * dt;
      pr.z += pr.vz * dt;

      if (Math.hypot(pr.x, pr.z) > ARENA_RADIUS + 3) {
        this.projectiles.splice(i, 1);
        continue;
      }

      let blocked = false;
      for (let k = 0; k < SERVER_OBSTACLES.length; k++) {
        const [ox, oz, orad] = SERVER_OBSTACLES[k];
        if (Math.hypot(pr.x - ox, pr.z - oz) < orad + pr.radius) {
          blocked = true;
          break;
        }
      }
      if (blocked) {
        this.projectiles.splice(i, 1);
        this.onEmit(null, 'match:hit', {
          targetId: 'obstacle',
          x: pr.x,
          z: pr.z,
          damage: 0,
          impact: true,
        });
        continue;
      }

      for (const target of actors) {
        if (!target.alive || target.team === pr.team || target.id === pr.ownerId) continue;
        if (Math.hypot(pr.x - target.x, pr.z - target.z) < 2.3 + pr.radius) {
          this.projectiles.splice(i, 1);
          let rem = pr.damage;
          if (target.shield > 0) {
            const abs = Math.min(target.shield, rem);
            target.shield -= abs;
            rem -= abs;
          }
          if (rem > 0) target.hp = Math.max(0, target.hp - rem);

          this.onEmit(null, 'match:hit', {
            targetId: target.id,
            x: pr.x,
            z: pr.z,
            damage: pr.damage,
          });

          if (target.hp <= 0) {
            target.alive = false;
            target.respawnTimer = 3.5;
            target.deaths += 1;
            const killer = this.players.get(pr.ownerId);
            if (killer) killer.kills += 1;
            if (pr.team === 'blue') this.blueScore += 1;
            else this.redScore += 1;

            this.onEmit(null, 'match:kill', {
              killer: killer?.name || 'Tank',
              victim: target.name,
              weapon: pr.weapon,
              killerTeam: pr.team,
              victimTeam: target.team,
            });
          }
          break;
        }
      }
    }

    if (this.blueScore >= this.targetScore || this.redScore >= this.targetScore) {
      this.status = 'finished';
      this.winnerTeam = this.blueScore >= this.targetScore ? 'blue' : 'red';
      const topMember = actors
        .filter((a) => a.team === this.winnerTeam)
        .sort((a, b) => b.kills - a.kills)[0];
      this.winnerName =
        this.mode === 'duel'
          ? `${topMember?.name || 'Tank'} (${this.winnerTeam === 'blue' ? 'YAXSHI' : 'TERROR'})`
          : this.winnerTeam === 'blue'
            ? 'YAXSHILAR (MAXSUS KUCHLAR)'
            : 'TERRORCHILAR (QIZIL LEGION)';

      this.onEmit(null, 'match:over', {
        winnerTeam: this.winnerTeam,
        winnerName: this.winnerName,
        blueScore: this.blueScore,
        redScore: this.redScore,
        room: this.serialize(),
      });
      return;
    }

    this.onEmit(null, 'match:state', {
      blueScore: this.blueScore,
      redScore: this.redScore,
      zoneRadius: this.zoneRadius,
      targetZoneRadius: this.targetZoneRadius,
      zoneCenterX: this.zoneCenterX,
      zoneCenterZ: this.zoneCenterZ,
      zoneTimer: Math.max(0, Math.ceil(this.zoneTimer)),
      players: actors.map((a) => ({
        id: a.id,
        name: a.name,
        team: a.team,
        isBot: a.isBot,
        tuning: a.tuning,
        x: a.x,
        z: a.z,
        hullYaw: a.hullYaw,
        turretYaw: a.turretYaw,
        hp: Math.ceil(a.hp),
        maxHp: a.maxHp,
        shield: Math.ceil(a.shield),
        maxShield: a.maxShield,
        alive: a.alive,
        kills: a.kills,
        deaths: a.deaths,
      })),
    });
  }

  public dispose(): void {
    if (this.tickTimer !== null) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
  }
}
