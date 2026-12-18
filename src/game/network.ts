import { MatchMode, RoomState, TankTuning, TeamId, ZoneMapId } from './types';

export interface RemotePlayerSnapshot {
  id: string;
  name: string;
  team: TeamId;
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
  kills: number;
  deaths: number;
}

export interface ServerShotEvent {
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

export interface ServerKillEvent {
  killer: string;
  victim: string;
  weapon: string;
  killerTeam?: TeamId;
  victimTeam?: TeamId;
}

export interface MatchStatePayload {
  blueScore: number;
  redScore: number;
  zoneRadius: number;
  targetZoneRadius: number;
  zoneCenterX: number;
  zoneCenterZ: number;
  zoneTimer: number;
  players: RemotePlayerSnapshot[];
}

export interface NetworkCallbacks {
  onSessionInit?: (clientId: string) => void;
  onRoomJoined?: (room: RoomState) => void;
  onRoomState?: (room: RoomState) => void;
  onRoomError?: (message: string) => void;
  onMatchStarted?: (data: {
    room: RoomState;
    zoneRadius: number;
    targetZoneRadius: number;
    zoneCenterX: number;
    zoneCenterZ: number;
    zoneTimer: number;
    players?: RemotePlayerSnapshot[];
  }) => void;
  onMatchState?: (state: MatchStatePayload) => void;
  onMatchShot?: (shot: ServerShotEvent) => void;
  onMatchHit?: (hit: { targetId: string; x: number; z: number; damage: number; impact?: boolean }) => void;
  onMatchKill?: (kill: ServerKillEvent) => void;
  onMatchOver?: (data: {
    winnerTeam: TeamId;
    winnerName: string;
    blueScore: number;
    redScore: number;
    room: RoomState;
  }) => void;
  onConnectionChange?: (connected: boolean) => void;
}

export class MultiplayerClient {
  private ws: WebSocket | null = null;
  private callbacks: NetworkCallbacks;
  private clientId = '';
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  private pendingMessages: string[] = [];
  private disposed = false;

  constructor(callbacks: NetworkCallbacks) {
    this.callbacks = callbacks;
    this.connect();
  }

  public getClientId(): string {
    return this.clientId;
  }

  public isConnected(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }

  private connect(): void {
    if (this.disposed || typeof window === 'undefined') return;
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${protocol}//${window.location.host}/ws`;

    try {
      const ws = new WebSocket(url);
      this.ws = ws;

      ws.onopen = () => {
        this.callbacks.onConnectionChange?.(true);
        while (this.pendingMessages.length > 0 && ws.readyState === WebSocket.OPEN) {
          const next = this.pendingMessages.shift();
          if (next) ws.send(next);
        }
        if (this.pingTimer !== null) clearInterval(this.pingTimer);
        this.pingTimer = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ws:ping', payload: {} }));
          }
        }, 20000);
      };

      ws.onmessage = (ev) => {
        let parsed: { type?: string; payload?: unknown };
        try {
          parsed = JSON.parse(String(ev.data));
        } catch {
          return;
        }
        if (!parsed.type || parsed.type === 'ws:pong') return;
        const p = parsed.payload as Record<string, unknown>;

        switch (parsed.type) {
          case 'session:init':
            this.clientId = String(p.clientId || '');
            this.callbacks.onSessionInit?.(this.clientId);
            break;
          case 'room:joined':
            this.callbacks.onRoomJoined?.(p as unknown as RoomState);
            break;
          case 'room:state':
            this.callbacks.onRoomState?.(p as unknown as RoomState);
            break;
          case 'room:error':
            this.callbacks.onRoomError?.(String(p.message || 'Xatolik yuz berdi'));
            break;
          case 'match:started':
            this.callbacks.onMatchStarted?.(
              p as unknown as {
                room: RoomState;
                zoneRadius: number;
                targetZoneRadius: number;
                zoneCenterX: number;
                zoneCenterZ: number;
                zoneTimer: number;
                players?: RemotePlayerSnapshot[];
              },
            );
            break;
          case 'match:state':
            this.callbacks.onMatchState?.(p as unknown as MatchStatePayload);
            break;
          case 'match:shot':
            this.callbacks.onMatchShot?.(p as unknown as ServerShotEvent);
            break;
          case 'match:hit':
            this.callbacks.onMatchHit?.(
              p as unknown as { targetId: string; x: number; z: number; damage: number; impact?: boolean },
            );
            break;
          case 'match:kill':
            this.callbacks.onMatchKill?.(p as unknown as ServerKillEvent);
            break;
          case 'match:over':
            this.callbacks.onMatchOver?.(
              p as unknown as {
                winnerTeam: TeamId;
                winnerName: string;
                blueScore: number;
                redScore: number;
                room: RoomState;
              },
            );
            break;
        }
      };

      ws.onclose = () => {
        this.callbacks.onConnectionChange?.(false);
        this.ws = null;
        if (this.pingTimer !== null) {
          clearInterval(this.pingTimer);
          this.pingTimer = null;
        }
        if (!this.disposed) {
          this.reconnectTimer = window.setTimeout(() => this.connect(), 1600);
        }
      };

      ws.onerror = () => {
        // Closed handler handles reconnect
      };
    } catch {
      // Ignore connection setup error
    }
  }

  private send(type: string, payload: unknown, queueIfOffline = false): void {
    const raw = JSON.stringify({ type, payload });
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(raw);
    } else if (queueIfOffline && this.pendingMessages.length < 10) {
      this.pendingMessages.push(raw);
    }
  }

  public createRoom(
    name: string,
    mode: MatchMode,
    mapId: ZoneMapId,
    tuning: TankTuning,
    team: TeamId = 'blue',
  ): void {
    this.send('room:create', { name, mode, mapId, tuning, team }, true);
  }

  public joinRoom(
    code: string,
    name: string,
    tuning: TankTuning,
    team?: TeamId,
  ): void {
    this.send('room:join', { code, name, tuning, team }, true);
  }

  public updateRoom(data: {
    team?: TeamId;
    ready?: boolean;
    mode?: MatchMode;
    mapId?: ZoneMapId;
    fillBots?: boolean;
    tuning?: TankTuning;
  }): void {
    this.send('room:update', data, true);
  }

  public startRoomMatch(): void {
    this.send('room:start', {}, true);
  }

  public leaveRoom(): void {
    this.send('room:leave', {}, false);
  }

  public sendPlayerState(x: number, z: number, hullYaw: number, turretYaw: number): void {
    this.send('player:state', { x, z, hullYaw, turretYaw }, false);
  }

  public sendPlayerFire(x: number, z: number, angle: number): void {
    this.send('player:fire', { x, z, angle }, false);
  }

  public dispose(): void {
    this.disposed = true;
    if (this.reconnectTimer !== null) clearTimeout(this.reconnectTimer);
    if (this.pingTimer !== null) clearInterval(this.pingTimer);
    this.ws?.close();
    this.ws = null;
  }
}
