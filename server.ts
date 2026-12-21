import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import relayHandler from './api/relay.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const ARENA_RADIUS = 240;

// Authoritative 33 compound obstacle colliders matching models.ts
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

type MatchMode = 'duel' | 'squad2' | 'squad4';
type ZoneMapId = 'erangel' | 'miramar' | 'vikendi' | 'sanhok';
type TeamId = 'blue' | 'red';
type TankModelId = 't90' | 'abrams' | 'leopard' | 'k2' | 'terminator';

interface TankTuning {
  model: TankModelId;
  hull: 'standard' | 'heavy' | 'scout';
  gun: 'smooth120' | 'siege152' | 'twin40';
  camo: 'forest' | 'desert' | 'arctic' | 'obsidian' | 'gold' | 'crimson';
  eraArmor: boolean;
  smokeLaunchers: boolean;
  fuelDrums: boolean;
  roofMg: boolean;
  laserSight: boolean;
  stickerDataUrl: string | null;
}

const DEFAULT_TUNING: TankTuning = {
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

interface PlayerRuntime {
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
  ws?: WebSocket;
}

interface ServerProjectile {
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

interface PendingJoinRequest {
  id: string;
  name: string;
  team: TeamId;
  tuning: TankTuning;
  requestedAt: number;
  ws: WebSocket;
}

interface ServerRoom {
  code: string;
  serverName: string;
  mode: MatchMode;
  mapId: ZoneMapId;
  hostId: string;
  status: 'waiting' | 'playing' | 'finished';
  locked: boolean;
  fillBots: boolean;
  players: Map<string, PlayerRuntime>;
  pendingRequests: Map<string, PendingJoinRequest>;
  projectiles: ServerProjectile[];
  nextProjId: number;
  blueScore: number;
  redScore: number;
  targetScore: number;
  winnerTeam: TeamId | null;
  winnerName: string | null;
  zoneRadius: number;
  targetZoneRadius: number;
  zoneCenterX: number;
  zoneCenterZ: number;
  zoneTimer: number;
  zonePhase: number;
  lastTick: number;
  createdAt: number;
}

const rooms = new Map<string, ServerRoom>();
const clientPendingRoom = new Map<string, string>();
let activeWss: WebSocketServer | null = null;

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return rooms.has(code) ? generateRoomCode() : code;
}

function maxPlayersForMode(mode: MatchMode): number {
  if (mode === 'duel') return 2;
  if (mode === 'squad2') return 4;
  return 8;
}

function targetScoreForMode(mode: MatchMode): number {
  if (mode === 'duel') return 3;
  if (mode === 'squad2') return 10;
  return 16;
}

function computeTankVitals(tuning: TankTuning): { maxHp: number; maxShield: number } {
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

function spawnPointForTeam(team: TeamId, index: number, zoneRadius: number): { x: number; z: number; yaw: number } {
  const r = Math.min(zoneRadius * 0.65, 145);
  const spread = ((index % 4) - 1.5) * 22;
  if (team === 'blue') {
    return { x: spread, z: r, yaw: Math.PI };
  }
  return { x: spread, z: -r, yaw: 0 };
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

function sanitizeServerName(raw: unknown, fallback: string): string {
  const clean = String(raw || '').replace(/[\r\n\t<>]/g, ' ').trim().slice(0, 28);
  return clean || fallback;
}

function serializeRoom(room: ServerRoom) {
  return {
    code: room.code,
    serverName: room.serverName,
    mode: room.mode,
    mapId: room.mapId,
    hostId: room.hostId,
    status: room.status,
    locked: room.locked,
    fillBots: room.fillBots,
    blueScore: room.blueScore,
    redScore: room.redScore,
    targetScore: room.targetScore,
    winnerTeam: room.winnerTeam,
    winnerName: room.winnerName,
    members: Array.from(room.players.values()).map((p) => ({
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
    pendingRequests: Array.from(room.pendingRequests.values()).map((r) => ({
      id: r.id,
      name: r.name,
      team: r.team,
      tuning: r.tuning,
      requestedAt: r.requestedAt,
    })),
  };
}

function serializeServerList() {
  const list = Array.from(rooms.values()).map((room) => {
    const host = room.players.get(room.hostId);
    const humans = Array.from(room.players.values()).filter((p) => !p.isBot).length;
    return {
      code: room.code,
      serverName: room.serverName,
      hostName: host?.name || 'Komandir',
      hostHero: host?.tuning.model || 't90',
      mode: room.mode,
      mapId: room.mapId,
      status: room.status,
      locked: room.locked,
      playerCount: humans,
      maxPlayers: maxPlayersForMode(room.mode),
      pendingCount: room.pendingRequests.size,
      createdAt: room.createdAt,
    };
  });
  list.sort((a, b) => Number(a.locked) - Number(b.locked) || b.createdAt - a.createdAt);
  return list;
}

function broadcastRoomsList(): void {
  if (!activeWss) return;
  const msg = JSON.stringify({
    type: 'rooms:list',
    payload: { servers: serializeServerList() },
  });
  for (const client of activeWss.clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(msg);
    }
  }
}

function rejectAllPending(room: ServerRoom, reason: string): void {
  for (const [reqId, req] of room.pendingRequests.entries()) {
    sendToClient(req.ws, 'room:rejected', {
      code: room.code,
      serverName: room.serverName,
      message: reason,
    });
    if (clientPendingRoom.get(reqId) === room.code) {
      clientPendingRoom.delete(reqId);
    }
  }
  room.pendingRequests.clear();
}

function broadcastRoom(room: ServerRoom, type: string, payload: unknown): void {
  const msg = JSON.stringify({ type, payload });
  for (const p of room.players.values()) {
    if (p.ws && p.ws.readyState === WebSocket.OPEN) {
      p.ws.send(msg);
    }
  }
}

function sendToClient(ws: WebSocket, type: string, payload: unknown): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type, payload }));
  }
}

function startMatch(room: ServerRoom): void {
  for (const [pid, p] of room.players.entries()) {
    if (p.isBot) room.players.delete(pid);
  }

  const maxSlots = maxPlayersForMode(room.mode);
  const perTeam = maxSlots / 2;

  if (room.fillBots || room.players.size === 1) {
    const models: TankModelId[] = ['t90', 'abrams', 'leopard', 'k2', 'terminator'];
    const camos: TankTuning['camo'][] = ['forest', 'desert', 'arctic', 'obsidian', 'crimson'];
    const hulls: TankTuning['hull'][] = ['standard', 'heavy', 'scout'];
    const guns: TankTuning['gun'][] = ['smooth120', 'siege152', 'twin40'];

    const blueCount = Array.from(room.players.values()).filter((p) => p.team === 'blue').length;
    const redCount = Array.from(room.players.values()).filter((p) => p.team === 'red').length;

    let botIdx = 1;
    for (let i = blueCount; i < perTeam; i++) {
      const id = `bot_b_${Date.now()}_${botIdx++}`;
      room.players.set(id, {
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

    for (let i = redCount; i < perTeam; i++) {
      const id = `bot_r_${Date.now()}_${botIdx++}`;
      room.players.set(id, {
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

  room.status = 'playing';
  room.locked = true;
  rejectAllPending(room, 'Server bloklandi — jang boshlandi.');
  room.projectiles = [];
  room.blueScore = 0;
  room.redScore = 0;
  room.targetScore = targetScoreForMode(room.mode);
  room.winnerTeam = null;
  room.winnerName = null;
  room.zoneRadius = ARENA_RADIUS;
  room.targetZoneRadius = 165;
  room.zoneCenterX = (Math.random() - 0.5) * 32;
  room.zoneCenterZ = (Math.random() - 0.5) * 32;
  room.zoneTimer = 34;
  room.zonePhase = 1;
  room.lastTick = Date.now();

  let bIdx = 0;
  let rIdx = 0;
  for (const p of room.players.values()) {
    const vitals = computeTankVitals(p.tuning);
    p.maxHp = vitals.maxHp;
    p.hp = vitals.maxHp;
    p.maxShield = vitals.maxShield;
    p.shield = vitals.maxShield;
    p.kills = 0;
    p.deaths = 0;
    p.alive = true;
    p.respawnTimer = 0;
    p.lastFireAt = 0;
    const sp = spawnPointForTeam(p.team, p.team === 'blue' ? bIdx++ : rIdx++, room.zoneRadius);
    p.x = sp.x;
    p.z = sp.z;
    p.hullYaw = sp.yaw;
    p.turretYaw = sp.yaw;
  }

  const playersSnap = Array.from(room.players.values()).map((a) => ({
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

  broadcastRoom(room, 'room:state', serializeRoom(room));
  broadcastRoom(room, 'match:started', {
    room: serializeRoom(room),
    zoneRadius: room.zoneRadius,
    targetZoneRadius: room.targetZoneRadius,
    zoneCenterX: room.zoneCenterX,
    zoneCenterZ: room.zoneCenterZ,
    zoneTimer: room.zoneTimer,
    players: playersSnap,
  });
  broadcastRoomsList();
}

function tickRooms(): void {
  const now = Date.now();
  for (const room of rooms.values()) {
    if (room.status !== 'playing') continue;

    const dt = Math.min(0.1, (now - room.lastTick) / 1000);
    room.lastTick = now;

    // PUBG Blue Zone shrinking across 480m zone
    room.zoneTimer -= dt;
    if (room.zoneTimer <= 0) {
      if (room.zoneRadius > room.targetZoneRadius) {
        room.zoneRadius = Math.max(room.targetZoneRadius, room.zoneRadius - 12 * dt);
      } else if (room.zonePhase < 4) {
        room.zonePhase += 1;
        room.targetZoneRadius = Math.max(32, room.targetZoneRadius - 42);
        room.zoneTimer = 28;
      }
    }

    const actors = Array.from(room.players.values());

    for (const p of actors) {
      if (!p.alive) {
        p.respawnTimer -= dt;
        if (p.respawnTimer <= 0) {
          p.alive = true;
          const vitals = computeTankVitals(p.tuning);
          p.hp = vitals.maxHp;
          p.shield = vitals.maxShield;
          const angle = Math.random() * Math.PI * 2;
          const dist = Math.min(room.zoneRadius * 0.65, 110);
          p.x = room.zoneCenterX + Math.cos(angle) * dist;
          p.z = room.zoneCenterZ + Math.sin(angle) * dist;
        }
        continue;
      }

      if (p.shield < p.maxShield) {
        p.shield = Math.min(p.maxShield, p.shield + 4 * dt);
      }

      const distToZone = Math.hypot(p.x - room.zoneCenterX, p.z - room.zoneCenterZ);
      if (distToZone > room.zoneRadius) {
        p.hp -= (6 + room.zonePhase * 2) * dt;
        if (p.hp <= 0) {
          p.hp = 0;
          p.alive = false;
          p.respawnTimer = 3.5;
          p.deaths += 1;
          if (p.team === 'blue') room.redScore += 1;
          else room.blueScore += 1;
          broadcastRoom(room, 'match:kill', {
            killer: 'Moviy Zona',
            victim: p.name,
            weapon: 'Zona',
            victimTeam: p.team,
          });
        }
      }

      if (p.isBot && p.alive) {
        let nearest: PlayerRuntime | null = null;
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

        if (distToZone > room.zoneRadius * 0.85) {
          const zx = room.zoneCenterX - p.x;
          const zz = room.zoneCenterZ - p.z;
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
            const proj: ServerProjectile = {
              id: room.nextProjId++,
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
            room.projectiles.push(proj);
            broadcastRoom(room, 'match:shot', proj);
          }
        }
      }
    }

    for (let i = room.projectiles.length - 1; i >= 0; i--) {
      const pr = room.projectiles[i];
      pr.life -= dt;
      if (pr.life <= 0) {
        room.projectiles.splice(i, 1);
        continue;
      }
      pr.x += pr.vx * dt;
      pr.z += pr.vz * dt;

      if (Math.hypot(pr.x, pr.z) > ARENA_RADIUS + 3) {
        room.projectiles.splice(i, 1);
        continue;
      }

      // Solid compound bunker collision on server
      let blocked = false;
      for (let k = 0; k < SERVER_OBSTACLES.length; k++) {
        const [ox, oz, orad] = SERVER_OBSTACLES[k];
        if (Math.hypot(pr.x - ox, pr.z - oz) < orad + pr.radius) {
          blocked = true;
          break;
        }
      }
      if (blocked) {
        room.projectiles.splice(i, 1);
        broadcastRoom(room, 'match:hit', {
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
          room.projectiles.splice(i, 1);
          let rem = pr.damage;
          if (target.shield > 0) {
            const abs = Math.min(target.shield, rem);
            target.shield -= abs;
            rem -= abs;
          }
          if (rem > 0) {
            target.hp = Math.max(0, target.hp - rem);
          }

          broadcastRoom(room, 'match:hit', {
            targetId: target.id,
            x: pr.x,
            z: pr.z,
            damage: pr.damage,
          });

          if (target.hp <= 0) {
            target.alive = false;
            target.respawnTimer = 3.5;
            target.deaths += 1;
            const killer = room.players.get(pr.ownerId);
            if (killer) killer.kills += 1;
            if (pr.team === 'blue') room.blueScore += 1;
            else room.redScore += 1;

            broadcastRoom(room, 'match:kill', {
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

    if (room.blueScore >= room.targetScore || room.redScore >= room.targetScore) {
      room.status = 'finished';
      room.winnerTeam = room.blueScore >= room.targetScore ? 'blue' : 'red';
      const topMember = actors
        .filter((a) => a.team === room.winnerTeam)
        .sort((a, b) => b.kills - a.kills)[0];
      room.winnerName =
        room.mode === 'duel'
          ? `${topMember?.name || 'Tank'} (${room.winnerTeam === 'blue' ? 'YAXSHI' : 'TERROR'})`
          : room.winnerTeam === 'blue'
            ? 'YAXSHILAR (MAXSUS KUCHLAR)'
            : 'TERRORCHILAR (QIZIL LEGION)';

      broadcastRoom(room, 'match:over', {
        winnerTeam: room.winnerTeam,
        winnerName: room.winnerName,
        blueScore: room.blueScore,
        redScore: room.redScore,
        room: serializeRoom(room),
      });
      continue;
    }

    broadcastRoom(room, 'match:state', {
      blueScore: room.blueScore,
      redScore: room.redScore,
      zoneRadius: room.zoneRadius,
      targetZoneRadius: room.targetZoneRadius,
      zoneCenterX: room.zoneCenterX,
      zoneCenterZ: room.zoneCenterZ,
      zoneTimer: Math.max(0, Math.ceil(room.zoneTimer)),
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
}

setInterval(tickRooms, 50);

async function bootstrapServer() {
  const app = express();
  app.use(express.json({ limit: '256kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, activeRooms: rooms.size, runtime: 'node-ws' });
  });

  app.all('/api/relay', (req, res) => {
    relayHandler(
      {
        method: req.method,
        query: req.query as Record<string, string | string[] | undefined>,
        body: req.body,
      },
      res,
    );
  });

  app.get('/api/rooms', (_req, res) => {
    res.json({ ok: true, servers: serializeServerList() });
  });

  app.get('/api/rooms/:code', (req, res) => {
    const code = String(req.params.code || '').trim().toUpperCase().slice(0, 8);
    const room = rooms.get(code);
    if (!room) {
      res.status(404).json({ exists: false, message: `Server "${code}" topilmadi.` });
      return;
    }
    const humans = Array.from(room.players.values()).filter((p) => !p.isBot).length;
    res.json({
      exists: true,
      code: room.code,
      serverName: room.serverName,
      mode: room.mode,
      mapId: room.mapId,
      status: room.status,
      locked: room.locked,
      playerCount: humans,
      maxPlayers: maxPlayersForMode(room.mode),
    });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 256 * 1024 });
  activeWss = wss;
  const socketRoomMap = new Map<string, string>();

  wss.on('connection', (ws) => {
    const clientId = `p_${Math.random().toString(36).slice(2, 10)}`;

    const cleanupClientPending = () => {
      const prevPend = clientPendingRoom.get(clientId);
      if (prevPend && rooms.has(prevPend)) {
        const pr = rooms.get(prevPend)!;
        if (pr.pendingRequests.delete(clientId)) {
          broadcastRoom(pr, 'room:state', serializeRoom(pr));
          broadcastRoomsList();
        }
      }
      clientPendingRoom.delete(clientId);
    };

    const leaveCurrentRoom = () => {
      const code = socketRoomMap.get(clientId);
      if (!code) return;
      socketRoomMap.delete(clientId);
      const room = rooms.get(code);
      if (!room) return;
      room.players.delete(clientId);
      const remainingHumans = Array.from(room.players.values()).filter((p) => !p.isBot);
      if (remainingHumans.length === 0) {
        rejectAllPending(room, 'Server egasi chiqib ketdi.');
        rooms.delete(code);
      } else {
        if (room.hostId === clientId) {
          room.hostId = remainingHumans[0].id;
          remainingHumans[0].isHost = true;
        }
        broadcastRoom(room, 'room:state', serializeRoom(room));
      }
      broadcastRoomsList();
    };

    sendToClient(ws, 'session:init', { clientId });
    sendToClient(ws, 'rooms:list', { servers: serializeServerList() });

    ws.on('message', (raw) => {
      let msg: { type?: string; payload?: Record<string, unknown> };
      try {
        msg = JSON.parse(String(raw));
      } catch {
        return;
      }
      if (!msg || typeof msg.type !== 'string') return;
      if (msg.type === 'ws:ping') {
        sendToClient(ws, 'ws:pong', {});
        return;
      }

      const payload = msg.payload || {};

      if (msg.type === 'rooms:get') {
        sendToClient(ws, 'rooms:list', { servers: serializeServerList() });
        return;
      }

      if (msg.type === 'room:create') {
        cleanupClientPending();
        leaveCurrentRoom();

        const modeRaw = String(payload.mode || 'duel');
        const mode: MatchMode =
          modeRaw === 'squad2' || modeRaw === 'squad4' ? modeRaw : 'duel';
        const mapRaw = String(payload.mapId || 'erangel');
        const mapId: ZoneMapId =
          mapRaw === 'miramar' || mapRaw === 'vikendi' || mapRaw === 'sanhok'
            ? mapRaw
            : 'erangel';
        const team: TeamId = payload.team === 'red' ? 'red' : 'blue';
        const name = sanitizeServerName(payload.name, 'Komandir').slice(0, 18);
        const serverName = sanitizeServerName(payload.serverName, `${name} Arenasi`);
        const tuning = sanitizeTuning(payload.tuning);
        const code = generateRoomCode();
        const vitals = computeTankVitals(tuning);

        const room: ServerRoom = {
          code,
          serverName,
          mode,
          mapId,
          hostId: clientId,
          status: 'waiting',
          locked: false,
          fillBots: mode !== 'duel',
          players: new Map(),
          pendingRequests: new Map(),
          projectiles: [],
          nextProjId: 1,
          blueScore: 0,
          redScore: 0,
          targetScore: targetScoreForMode(mode),
          winnerTeam: null,
          winnerName: null,
          zoneRadius: ARENA_RADIUS,
          targetZoneRadius: 165,
          zoneCenterX: 0,
          zoneCenterZ: 0,
          zoneTimer: 34,
          zonePhase: 1,
          lastTick: Date.now(),
          createdAt: Date.now(),
        };

        room.players.set(clientId, {
          id: clientId,
          name,
          team,
          ready: true,
          isHost: true,
          isBot: false,
          tuning,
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
          ws,
        });

        rooms.set(code, room);
        socketRoomMap.set(clientId, code);
        sendToClient(ws, 'room:joined', serializeRoom(room));
        broadcastRoomsList();
        return;
      }

      if (msg.type === 'room:request' || msg.type === 'room:join') {
        const code = String(payload.code || '').trim().toUpperCase().slice(0, 8);
        if (!code || code.length < 4) {
          sendToClient(ws, 'room:error', { message: 'To‘g‘ri server kodini kiriting.' });
          return;
        }
        const room = rooms.get(code);
        if (!room) {
          sendToClient(ws, 'room:error', { message: `Server "${code}" topilmadi.` });
          return;
        }
        if (room.locked || room.status === 'playing') {
          sendToClient(ws, 'room:error', {
            message: 'Bu server bloklangan — jang boshlangan.',
          });
          return;
        }
        if (room.status === 'finished') {
          room.status = 'waiting';
          room.locked = false;
          for (const [pid, p] of room.players.entries()) {
            if (p.isBot) room.players.delete(pid);
          }
        }

        const humanPlayers = Array.from(room.players.values()).filter(
          (p) => !p.isBot && p.id !== clientId,
        );
        const maxTotal = maxPlayersForMode(room.mode);
        if (humanPlayers.length >= maxTotal) {
          sendToClient(ws, 'room:error', { message: "Server to'lib bo'lgan va bloklangan." });
          return;
        }

        if (room.players.has(clientId)) {
          sendToClient(ws, 'room:joined', serializeRoom(room));
          return;
        }

        cleanupClientPending();
        const name = sanitizeServerName(payload.name, 'Jangchi').slice(0, 18);
        const tuning = sanitizeTuning(payload.tuning);
        const preferredTeam: TeamId = payload.team === 'red' ? 'red' : 'blue';

        const reqObj: PendingJoinRequest = {
          id: clientId,
          name,
          team: preferredTeam,
          tuning,
          requestedAt: Date.now(),
          ws,
        };
        room.pendingRequests.set(clientId, reqObj);
        clientPendingRoom.set(clientId, code);

        const host = room.players.get(room.hostId);
        sendToClient(ws, 'room:pending', {
          code: room.code,
          serverName: room.serverName,
          hostName: host?.name || 'Host',
          mode: room.mode,
        });

        if (host?.ws) {
          sendToClient(host.ws, 'room:join_request', {
            code: room.code,
            serverName: room.serverName,
            mode: room.mode,
            request: {
              id: reqObj.id,
              name: reqObj.name,
              team: reqObj.team,
              tuning: reqObj.tuning,
              requestedAt: reqObj.requestedAt,
            },
          });
        }
        broadcastRoom(room, 'room:state', serializeRoom(room));
        broadcastRoomsList();
        return;
      }

      if (msg.type === 'room:cancel_request') {
        cleanupClientPending();
        return;
      }

      const currentRoomCode = socketRoomMap.get(clientId);
      if (!currentRoomCode || !rooms.has(currentRoomCode)) return;
      const room = rooms.get(currentRoomCode)!;
      const member = room.players.get(clientId);
      if (!member) return;

      if (msg.type === 'room:respond') {
        if (!member.isHost) return;
        const requestId = String(payload.requestId || '');
        const accept = Boolean(payload.accept);
        const reqObj = room.pendingRequests.get(requestId);
        if (!reqObj) return;

        room.pendingRequests.delete(requestId);
        if (clientPendingRoom.get(requestId) === room.code) {
          clientPendingRoom.delete(requestId);
        }

        if (!accept) {
          sendToClient(reqObj.ws, 'room:rejected', {
            code: room.code,
            serverName: room.serverName,
            message: `${member.name} so‘rovingizni rad etdi.`,
          });
          broadcastRoom(room, 'room:state', serializeRoom(room));
          broadcastRoomsList();
          return;
        }

        const humanPlayers = Array.from(room.players.values()).filter((p) => !p.isBot);
        const maxTotal = maxPlayersForMode(room.mode);
        if (room.locked || room.status === 'playing' || humanPlayers.length >= maxTotal) {
          sendToClient(reqObj.ws, 'room:rejected', {
            code: room.code,
            serverName: room.serverName,
            message: "Server allaqachon to'lgan va bloklangan.",
          });
          broadcastRoom(room, 'room:state', serializeRoom(room));
          broadcastRoomsList();
          return;
        }

        const maxPerTeam = maxTotal / 2;
        const blueCnt = humanPlayers.filter((p) => p.team === 'blue').length;
        const redCnt = humanPlayers.filter((p) => p.team === 'red').length;

        let assignedTeam: TeamId;
        if (room.mode === 'duel') {
          assignedTeam = blueCnt === 0 ? 'blue' : 'red';
        } else if (reqObj.team === 'blue' && blueCnt < maxPerTeam) {
          assignedTeam = 'blue';
        } else if (reqObj.team === 'red' && redCnt < maxPerTeam) {
          assignedTeam = 'red';
        } else if (blueCnt < maxPerTeam && blueCnt <= redCnt) {
          assignedTeam = 'blue';
        } else {
          assignedTeam = 'red';
        }

        const vitals = computeTankVitals(reqObj.tuning);
        room.players.set(reqObj.id, {
          id: reqObj.id,
          name: reqObj.name,
          team: assignedTeam,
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
          ws: reqObj.ws,
        });
        socketRoomMap.set(reqObj.id, room.code);

        sendToClient(reqObj.ws, 'room:joined', serializeRoom(room));
        broadcastRoom(room, 'room:state', serializeRoom(room));

        const updatedHumans = Array.from(room.players.values()).filter((p) => !p.isBot).length;
        if (room.mode === 'duel' || updatedHumans >= maxTotal) {
          // 1v1 or full group server -> lock server & drop straight into arena!
          startMatch(room);
        } else {
          broadcastRoomsList();
        }
        return;
      }

      if (msg.type === 'room:update') {
        if (payload.team === 'blue' || payload.team === 'red') {
          const targetTeam: TeamId = payload.team;
          if (targetTeam !== member.team) {
            const maxPerTeam = maxPlayersForMode(room.mode) / 2;
            const targetTeamHumans = Array.from(room.players.values()).filter(
              (p) => !p.isBot && p.team === targetTeam,
            ).length;
            if (targetTeamHumans < maxPerTeam) {
              member.team = targetTeam;
            } else {
              sendToClient(ws, 'room:error', {
                message:
                  targetTeam === 'blue'
                    ? 'Yaxshilar tomoni to‘lgan!'
                    : 'Terror tomoni to‘lgan!',
              });
            }
          }
        }
        if (typeof payload.ready === 'boolean') {
          member.ready = payload.ready;
        }
        if (payload.tuning) {
          member.tuning = sanitizeTuning(payload.tuning);
        }
        if (member.isHost) {
          if (payload.mode === 'duel' || payload.mode === 'squad2' || payload.mode === 'squad4') {
            room.mode = payload.mode;
            room.targetScore = targetScoreForMode(room.mode);
          }
          if (
            payload.mapId === 'erangel' ||
            payload.mapId === 'miramar' ||
            payload.mapId === 'vikendi' ||
            payload.mapId === 'sanhok'
          ) {
            room.mapId = payload.mapId;
          }
          if (typeof payload.fillBots === 'boolean') {
            room.fillBots = payload.fillBots;
          }
        }
        broadcastRoom(room, 'room:state', serializeRoom(room));
        broadcastRoomsList();
        return;
      }

      if ((msg.type === 'room:start' || msg.type === 'room:lock') && member.isHost) {
        startMatch(room);
        return;
      }

      if (msg.type === 'room:leave') {
        leaveCurrentRoom();
        return;
      }

      if (msg.type === 'player:state' && room.status === 'playing' && member.alive) {
        const x = Number(payload.x);
        const z = Number(payload.z);
        const hullYaw = Number(payload.hullYaw);
        const turretYaw = Number(payload.turretYaw);
        if (Number.isFinite(x) && Number.isFinite(z)) {
          let clampedX = x;
          let clampedZ = z;
          const dist = Math.hypot(clampedX, clampedZ);
          if (dist > ARENA_RADIUS) {
            clampedX = (clampedX / dist) * ARENA_RADIUS;
            clampedZ = (clampedZ / dist) * ARENA_RADIUS;
          }
          member.x = clampedX;
          member.z = clampedZ;
        }
        if (Number.isFinite(hullYaw)) member.hullYaw = hullYaw;
        if (Number.isFinite(turretYaw)) member.turretYaw = turretYaw;
        return;
      }

      if (msg.type === 'player:fire' && room.status === 'playing' && member.alive) {
        const nowMs = Date.now();
        const effectiveGun = member.tuning.model === 'terminator' ? 'twin40' : member.tuning.gun;
        const minCooldownMs = effectiveGun === 'twin40' ? 140 : effectiveGun === 'siege152' ? 520 : 280;
        if (nowMs - member.lastFireAt < minCooldownMs) return;
        member.lastFireAt = nowMs;

        const x = Number(payload.x);
        const z = Number(payload.z);
        const angle = Number(payload.angle);
        if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(angle)) return;

        // Validate firing origin is close to authoritative player position
        const originDist = Math.hypot(x - member.x, z - member.z);
        const fireX = originDist > 6 ? member.x + Math.sin(angle) * 3.1 : x;
        const fireZ = originDist > 6 ? member.z + Math.cos(angle) * 3.1 : z;

        let dmg =
          effectiveGun === 'siege152'
            ? 44
            : effectiveGun === 'twin40'
              ? 19
              : 30;
        if (member.tuning.model === 'leopard') dmg = Math.round(dmg * 1.2);
        else if (member.tuning.model === 'abrams') dmg = Math.round(dmg * 1.15);

        const speed = effectiveGun === 'siege152' ? 58 : 70;
        const weapon =
          effectiveGun === 'siege152'
            ? '152mm'
            : effectiveGun === 'twin40'
              ? '40mm'
              : '120mm';

        const proj: ServerProjectile = {
          id: room.nextProjId++,
          ownerId: member.id,
          team: member.team,
          x: fireX,
          z: fireZ,
          vx: Math.sin(angle) * speed,
          vz: Math.cos(angle) * speed,
          damage: dmg,
          radius: 0.65,
          life: 2.1,
          weapon,
        };
        room.projectiles.push(proj);
        broadcastRoom(room, 'match:shot', proj);
      }
    });

    ws.on('close', () => {
      cleanupClientPending();
      leaveCurrentRoom();
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

bootstrapServer();
