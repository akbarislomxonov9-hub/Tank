import { MatchMode, RoomState, TankTuning, ZoneMapId } from './types';

export interface RemotePlayerSnapshot {
  id: string;
  name: string;
  team: 'blue' | 'red';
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
  team: 'blue' | 'red';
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
  killerTeam?: 'blue' | 'red';
  victimTeam?: 'blue' | 'red';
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
  }) => void;
  onMatchState?: (state: MatchStatePayload) => void;
  onMatchShot?: (shot: ServerShotEvent) => void;
  onMatchHit?: (hit: { targetId: string; x: number; z: number; damage: number }) => void;
  onMatchKill?: (kill: ServerKillEvent) => void;
  onMatchOver?: (data: {
    winnerTeam: 'blue' | 'red';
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
      };

      ws.onmessage = (ev) => {
        let parsed: { type?: string; payload?: unknown };
        try {
          parsed = JSON.parse(String(ev.data));
        } catch {
          return;
        }
        if (!parsed.type) return;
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
              p as unknown as { targetId: string; x: number; z: number; damage: number },
            );
            break;
          case 'match:kill':
            this.callbacks.onMatchKill?.(p as unknown as ServerKillEvent);
            break;
          case 'match:over':
            this.callbacks.onMatchOver?.(
              p as unknown as {
                winnerTeam: 'blue' | 'red';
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
        if (!this.disposed) {
          this.reconnectTimer = window.setTimeout(() => this.connect(), 2000);
        }
      };

      ws.onerror = () => {
        // Closed handler handles reconnect
      };
    } catch {
      // Ignore connection setup error
    }
  }

  private send(type: string, payload: unknown): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify({ type, payload }));
    }
  }

  public createRoom(name: string, mode: MatchMode, mapId: ZoneMapId, tuning: TankTuning): void {
    this.send('room:create', { name, mode, mapId, tuning });
  }

  public joinRoom(code: string, name: string, tuning: TankTuning): void {
    this.send('room:join', { code, name, tuning });
  }

  public updateRoom(data: {
    team?: 'blue' | 'red';
    ready?: boolean;
    mode?: MatchMode;
    mapId?: ZoneMapId;
    fillBots?: boolean;
    tuning?: TankTuning;
  }): void {
    this.send('room:update', data);
  }

  public startRoomMatch(): void {
    this.send('room:start', {});
  }

  public leaveRoom(): void {
    this.send('room:leave', {});
  }

  public sendPlayerState(x: number, z: number, hullYaw: number, turretYaw: number): void {
    this.send('player:state', { x, z, hullYaw, turretYaw });
  }

  public sendPlayerFire(x: number, z: number, angle: number): void {
    this.send('player:fire', { x, z, angle });
  }

  public dispose(): void {
    this.disposed = true;
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
    }
    this.ws?.close();
    this.ws = null;
  }
}
