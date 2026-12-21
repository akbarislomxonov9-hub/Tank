import { HostRoomSimulator } from './hostSim';
import {
  MatchMode,
  PendingJoinRequest,
  RoomState,
  ServerSummary,
  TankTuning,
  TeamId,
  ZoneMapId,
} from './types';

export type TransportKind = 'ws' | 'vercel-relay' | 'local-p2p';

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

export interface JoinRequestEvent {
  code: string;
  serverName: string;
  mode: MatchMode;
  request: PendingJoinRequest;
}

export interface JoinPendingEvent {
  code: string;
  serverName: string;
  hostName: string;
  mode: MatchMode;
}

export interface JoinRejectedEvent {
  code: string;
  serverName: string;
  message: string;
}

export interface NetworkCallbacks {
  onSessionInit?: (clientId: string) => void;
  onRoomsList?: (servers: ServerSummary[]) => void;
  onRoomJoined?: (room: RoomState) => void;
  onRoomState?: (room: RoomState) => void;
  onRoomError?: (message: string) => void;
  onJoinPending?: (info: JoinPendingEvent) => void;
  onJoinRequest?: (ev: JoinRequestEvent) => void;
  onJoinRejected?: (ev: JoinRejectedEvent) => void;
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
  onMatchHit?: (hit: {
    targetId: string;
    x: number;
    z: number;
    damage: number;
    impact?: boolean;
  }) => void;
  onMatchKill?: (kill: ServerKillEvent) => void;
  onMatchOver?: (data: {
    winnerTeam: TeamId;
    winnerName: string;
    blueScore: number;
    redScore: number;
    room: RoomState;
  }) => void;
  onConnectionChange?: (connected: boolean, transport?: TransportKind) => void;
}

function genRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

function resolveWsEndpoint(): string | null {
  if (typeof window === 'undefined') return null;
  const custom = (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_WS_URL;
  if (custom && typeof custom === 'string' && custom.trim()) {
    try {
      const parsed = new URL(custom.trim());
      if (parsed.protocol === 'https:') parsed.protocol = 'wss:';
      else if (parsed.protocol === 'http:') parsed.protocol = 'ws:';
      if (parsed.protocol !== 'ws:' && parsed.protocol !== 'wss:') return null;
      if (!parsed.pathname || parsed.pathname === '/') parsed.pathname = '/ws';
      return parsed.toString();
    } catch {
      return null;
    }
  }
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws`;
}

export class MultiplayerClient {
  private ws: WebSocket | null = null;
  private callbacks: NetworkCallbacks;
  private clientId: string;
  private transport: TransportKind = 'ws';
  private wsEverOpened = false;
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  private pendingMessages: string[] = [];
  private disposed = false;

  // Vercel Serverless Relay + WebRTC P2P + Same-Browser BroadcastChannel State
  private relayCode: string | null = null;
  private relayHostId = '';
  private relaySeq = 0;
  private relayPollTimer: number | null = null;
  private directoryPollTimer: number | null = null;
  private localDirectory = new Map<string, ServerSummary>();
  private lastRelayStatePost = 0;
  private hostSim: HostRoomSimulator | null = null;
  private bc: BroadcastChannel | null = null;
  private rtcPeers = new Map<string, RTCPeerConnection>();
  private rtcChannels = new Map<string, RTCDataChannel>();
  private guestRtcPc: RTCPeerConnection | null = null;
  private guestRtcDc: RTCDataChannel | null = null;

  constructor(callbacks: NetworkCallbacks) {
    this.callbacks = callbacks;
    this.clientId = `p_${Math.random().toString(36).slice(2, 10)}`;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        this.bc = new BroadcastChannel('temir_qorgon_p2p_v1');
        this.bc.onmessage = (ev) => this.handleBroadcastMessage(ev.data);
      } catch {
        this.bc = null;
      }
    }
    this.connect();
  }

  public getClientId(): string {
    return this.clientId;
  }

  public getTransport(): TransportKind {
    return this.transport;
  }

  public isConnected(): boolean {
    if (this.transport !== 'ws') return true;
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }

  private connect(): void {
    if (this.disposed || typeof window === 'undefined') return;
    const url = resolveWsEndpoint();
    if (!url) {
      this.activateRelayFallback();
      return;
    }

    try {
      const ws = new WebSocket(url);
      this.ws = ws;

      const wsTimeout = window.setTimeout(() => {
        if (!this.wsEverOpened && ws.readyState !== WebSocket.OPEN && !this.disposed) {
          try {
            ws.close();
          } catch {
            // ignore
          }
          this.activateRelayFallback();
        }
      }, 2200);

      ws.onopen = () => {
        clearTimeout(wsTimeout);
        this.wsEverOpened = true;
        this.transport = 'ws';
        this.callbacks.onConnectionChange?.(true, 'ws');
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
        this.dispatchEvent(parsed.type, parsed.payload);
      };

      ws.onclose = () => {
        clearTimeout(wsTimeout);
        this.ws = null;
        if (this.pingTimer !== null) {
          clearInterval(this.pingTimer);
          this.pingTimer = null;
        }
        if (this.disposed) return;

        if (!this.wsEverOpened) {
          // Hosted on Vercel / static edge where /ws doesn't exist -> auto-switch immediately!
          this.activateRelayFallback();
          return;
        }

        this.callbacks.onConnectionChange?.(false, 'ws');
        this.reconnectTimer = window.setTimeout(() => this.connect(), 1600);
      };

      ws.onerror = () => {
        // Handled by onclose
      };
    } catch {
      this.activateRelayFallback();
    }
  }

  private async activateRelayFallback(): Promise<void> {
    if (this.disposed || this.transport !== 'ws') return;
    try {
      const resp = await fetch('/api/relay?action=ping', { cache: 'no-store' });
      if (resp.ok) {
        this.transport = 'vercel-relay';
      } else {
        this.transport = 'local-p2p';
      }
    } catch {
      this.transport = 'local-p2p';
    }
    this.callbacks.onSessionInit?.(this.clientId);
    this.callbacks.onConnectionChange?.(true, this.transport);
    this.requestRoomList();
    this.startDirectoryPoll();
    this.bc?.postMessage({ type: 'dir:query', senderId: this.clientId });
  }

  private startDirectoryPoll(): void {
    if (this.directoryPollTimer !== null) return;
    this.directoryPollTimer = window.setInterval(() => {
      if (this.disposed || this.transport === 'ws') return;
      this.requestRoomList();
    }, 2500);
  }

  private emitLocalDirectory(): void {
    const now = Date.now();
    for (const [k, s] of this.localDirectory.entries()) {
      if (now - s.createdAt > 45 * 60 * 1000 && !this.hostSim) {
        this.localDirectory.delete(k);
      }
    }
    const list = Array.from(this.localDirectory.values());
    list.sort((a, b) => Number(a.locked) - Number(b.locked) || b.createdAt - a.createdAt);
    this.callbacks.onRoomsList?.(list);
  }

  private syncRelayMeta(): void {
    if (!this.hostSim) return;
    const summary = this.hostSim.getSummary();
    this.localDirectory.set(summary.code, summary);
    this.emitLocalDirectory();
    this.bc?.postMessage({
      type: 'dir:upsert',
      senderId: this.clientId,
      summary,
    });
    if (this.transport === 'vercel-relay') {
      fetch('/api/relay', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'meta',
          code: summary.code,
          clientId: this.clientId,
          serverName: summary.serverName,
          hostHero: summary.hostHero,
          mode: summary.mode,
          mapId: summary.mapId,
          status: summary.status,
          locked: summary.locked,
          playerCount: summary.playerCount,
          pendingCount: summary.pendingCount,
        }),
      }).catch(() => {});
    }
  }

  private dispatchEvent(type: string, rawPayload: unknown): void {
    const p = (rawPayload || {}) as Record<string, unknown>;
    switch (type) {
      case 'session:init':
        this.clientId = String(p.clientId || this.clientId);
        this.callbacks.onSessionInit?.(this.clientId);
        break;
      case 'rooms:list':
        if (Array.isArray(p.servers)) {
          this.callbacks.onRoomsList?.(p.servers as ServerSummary[]);
        }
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
      case 'room:pending':
        this.callbacks.onJoinPending?.(p as unknown as JoinPendingEvent);
        break;
      case 'room:join_request':
        this.callbacks.onJoinRequest?.(p as unknown as JoinRequestEvent);
        break;
      case 'room:rejected':
        this.callbacks.onJoinRejected?.(p as unknown as JoinRejectedEvent);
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
          p as unknown as {
            targetId: string;
            x: number;
            z: number;
            damage: number;
            impact?: boolean;
          },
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
  }

  private sendWs(type: string, payload: unknown, queueIfOffline = false): void {
    const raw = JSON.stringify({ type, payload });
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(raw);
    } else if (queueIfOffline && this.pendingMessages.length < 10) {
      this.pendingMessages.push(raw);
    }
  }

  // ==================== VERCEL RELAY + WEBRTC P2P METHODS ====================

  private cleanupRelay(): void {
    if (this.relayPollTimer !== null) {
      clearTimeout(this.relayPollTimer);
      this.relayPollTimer = null;
    }
    if (this.hostSim) {
      const deadCode = this.hostSim.code;
      this.localDirectory.delete(deadCode);
      this.bc?.postMessage({ type: 'dir:remove', senderId: this.clientId, code: deadCode });
      if (this.relayCode && this.transport === 'vercel-relay') {
        fetch('/api/relay', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'close',
            code: this.relayCode,
            clientId: this.clientId,
          }),
        }).catch(() => {});
      }
      this.hostSim.dispose();
      this.hostSim = null;
      this.emitLocalDirectory();
    }
    for (const pc of this.rtcPeers.values()) pc.close();
    this.rtcPeers.clear();
    this.rtcChannels.clear();
    if (this.guestRtcPc) {
      this.guestRtcPc.close();
      this.guestRtcPc = null;
      this.guestRtcDc = null;
    }
    this.relayCode = null;
    this.relayHostId = '';
    this.relaySeq = 0;
  }

  private async postRelay(
    type: string,
    payload: unknown,
    targetId?: string,
  ): Promise<void> {
    if (!this.relayCode) return;
    const envelope = {
      code: this.relayCode,
      senderId: this.clientId,
      targetId,
      type,
      payload,
    };
    this.bc?.postMessage(envelope);

    if (this.transport === 'vercel-relay') {
      try {
        await fetch('/api/relay', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'send',
            code: this.relayCode,
            clientId: this.clientId,
            targetId,
            type,
            payload,
          }),
        });
      } catch {
        // Ignore transient fetch error
      }
    }
  }

  private handleBroadcastMessage(data: unknown): void {
    if (!data || typeof data !== 'object' || this.transport === 'ws') return;
    const msg = data as {
      code?: string;
      senderId?: string;
      targetId?: string;
      type?: string;
      payload?: unknown;
      summary?: ServerSummary;
    };
    if (msg.senderId === this.clientId) return;

    // Cross-tab live server browser discovery
    if (msg.type === 'dir:query' && this.hostSim) {
      this.bc?.postMessage({
        type: 'dir:upsert',
        senderId: this.clientId,
        summary: this.hostSim.getSummary(),
      });
      return;
    }
    if (msg.type === 'dir:upsert' && msg.summary && msg.summary.code) {
      this.localDirectory.set(msg.summary.code, msg.summary);
      this.emitLocalDirectory();
      return;
    }
    if (msg.type === 'dir:remove' && msg.code) {
      this.localDirectory.delete(msg.code);
      this.emitLocalDirectory();
      return;
    }

    if (!msg.code || msg.code !== this.relayCode) return;
    if (msg.targetId && msg.targetId !== this.clientId) return;
    if (msg.type) {
      this.handleIncomingRelayEnvelope(msg.senderId || '', msg.type, msg.payload);
    }
  }

  private scheduleRelayPoll(): void {
    if (this.disposed || !this.relayCode || this.transport !== 'vercel-relay') return;

    const allPeersOpen =
      this.hostSim !== null
        ? Array.from(this.hostSim.players.values())
            .filter((p) => !p.isBot && p.id !== this.clientId)
            .every((p) => this.rtcChannels.get(p.id)?.readyState === 'open')
        : this.guestRtcDc?.readyState === 'open';

    const inMatch =
      this.hostSim !== null ? this.hostSim.status === 'playing' : this.guestRtcDc !== null;
    const delay = allPeersOpen ? 900 : inMatch ? 140 : 450;

    this.relayPollTimer = window.setTimeout(() => this.pollRelay(), delay);
  }

  private async pollRelay(): Promise<void> {
    if (this.disposed || !this.relayCode || this.transport !== 'vercel-relay') return;
    try {
      const url = `/api/relay?action=poll&code=${encodeURIComponent(this.relayCode)}&clientId=${encodeURIComponent(this.clientId)}&afterSeq=${this.relaySeq}`;
      const resp = await fetch(url, { cache: 'no-store' });
      if (resp.ok) {
        const data = (await resp.json()) as {
          ok?: boolean;
          lastSeq?: number;
          messages?: { seq: number; senderId: string; type: string; payload: unknown }[];
        };
        if (typeof data.lastSeq === 'number' && data.lastSeq > this.relaySeq) {
          this.relaySeq = data.lastSeq;
        }
        if (Array.isArray(data.messages)) {
          for (const m of data.messages) {
            this.handleIncomingRelayEnvelope(m.senderId, m.type, m.payload);
          }
        }
      }
    } catch {
      // Retry next cycle
    }
    this.scheduleRelayPoll();
  }

  private handleHostEmit(targetId: string | null, type: string, payload: unknown): void {
    // Deliver locally to Host UI/Engine
    if (!targetId || targetId === this.clientId) {
      this.dispatchEvent(type, payload);
    }
    if (targetId === this.clientId) return;

    const rawMsg = JSON.stringify({ type, payload });
    let anyNeedsRelay = false;

    if (targetId) {
      const dc = this.rtcChannels.get(targetId);
      if (dc && dc.readyState === 'open') {
        try {
          dc.send(rawMsg);
        } catch {
          anyNeedsRelay = true;
        }
      } else {
        anyNeedsRelay = true;
      }
    } else if (this.hostSim) {
      for (const p of this.hostSim.players.values()) {
        if (p.isBot || p.id === this.clientId) continue;
        const dc = this.rtcChannels.get(p.id);
        if (dc && dc.readyState === 'open') {
          try {
            dc.send(rawMsg);
          } catch {
            anyNeedsRelay = true;
          }
        } else {
          anyNeedsRelay = true;
        }
      }
    }

    if (anyNeedsRelay) {
      // Throttle match:state HTTP relay to ~180ms if WebRTC isn't open yet
      if (type === 'match:state') {
        const now = Date.now();
        if (now - this.lastRelayStatePost < 180) return;
        this.lastRelayStatePost = now;
      }
      this.postRelay(type, payload, targetId || undefined);
    }
  }

  private handleIncomingRelayEnvelope(
    senderId: string,
    type: string,
    rawPayload: unknown,
  ): void {
    const p = (rawPayload || {}) as Record<string, unknown>;

    // Host handling incoming peer actions
    if (this.hostSim) {
      if (type === 'relay:join') {
        this.hostSim.handlePeerJoin(
          senderId,
          String(p.name || 'Jangchi'),
          p.tuning,
          p.team === 'red' ? 'red' : p.team === 'blue' ? 'blue' : undefined,
        );
        if (p.rtcOffer) {
          this.acceptPeerRtcOffer(senderId, String(p.rtcOffer));
        }
        return;
      }
      if (type === 'rtc:offer' && p.sdp) {
        this.acceptPeerRtcOffer(senderId, String(p.sdp));
        return;
      }
      if (type === 'room:update') {
        this.hostSim.handleRoomUpdate(senderId, p as Parameters<HostRoomSimulator['handleRoomUpdate']>[1]);
        return;
      }
      if (type === 'room:cancel_request') {
        this.hostSim.handleCancelRequest(senderId);
        return;
      }
      if (type === 'room:leave') {
        this.hostSim.handlePeerLeave(senderId);
        this.rtcPeers.get(senderId)?.close();
        this.rtcPeers.delete(senderId);
        this.rtcChannels.delete(senderId);
        return;
      }
      if (type === 'player:state') {
        this.hostSim.handlePlayerState(
          senderId,
          p as { x: number; z: number; hullYaw: number; turretYaw: number },
        );
        return;
      }
      if (type === 'player:fire') {
        this.hostSim.handlePlayerFire(
          senderId,
          p as { x: number; z: number; angle: number },
        );
        return;
      }
      return;
    }

    // Guest handling Host responses & RTC answer
    if (type === 'rtc:answer' && p.sdp && this.guestRtcPc) {
      try {
        const desc = JSON.parse(String(p.sdp)) as RTCSessionDescriptionInit;
        this.guestRtcPc.setRemoteDescription(new RTCSessionDescription(desc)).catch(() => {});
      } catch {
        // Ignore malformed SDP
      }
      return;
    }

    this.dispatchEvent(type, rawPayload);
  }

  private async createGuestRtcOffer(): Promise<string | null> {
    if (typeof RTCPeerConnection === 'undefined') return null;
    try {
      const pc = new RTCPeerConnection({
        iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
      });
      this.guestRtcPc = pc;
      const dc = pc.createDataChannel('tq_game', { ordered: false, maxRetransmits: 0 });
      this.guestRtcDc = dc;

      dc.onmessage = (ev) => {
        try {
          const parsed = JSON.parse(String(ev.data)) as { type?: string; payload?: unknown };
          if (parsed.type) this.dispatchEvent(parsed.type, parsed.payload);
        } catch {
          // ignore
        }
      };

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);

      await new Promise<void>((resolve) => {
        if (pc.iceGatheringState === 'complete') {
          resolve();
          return;
        }
        const timer = window.setTimeout(resolve, 650);
        pc.onicecandidate = (e) => {
          if (!e.candidate) {
            clearTimeout(timer);
            resolve();
          }
        };
      });

      return JSON.stringify(pc.localDescription);
    } catch {
      return null;
    }
  }

  private async acceptPeerRtcOffer(peerId: string, offerJson: string): Promise<void> {
    if (typeof RTCPeerConnection === 'undefined') return;
    try {
      this.rtcPeers.get(peerId)?.close();
      const pc = new RTCPeerConnection({
        iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
      });
      this.rtcPeers.set(peerId, pc);

      pc.ondatachannel = (ev) => {
        const dc = ev.channel;
        this.rtcChannels.set(peerId, dc);
        dc.onmessage = (msgEv) => {
          try {
            const parsed = JSON.parse(String(msgEv.data)) as { type?: string; payload?: unknown };
            if (parsed.type) this.handleIncomingRelayEnvelope(peerId, parsed.type, parsed.payload);
          } catch {
            // ignore
          }
        };
      };

      const desc = JSON.parse(offerJson) as RTCSessionDescriptionInit;
      await pc.setRemoteDescription(new RTCSessionDescription(desc));
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);

      await new Promise<void>((resolve) => {
        if (pc.iceGatheringState === 'complete') {
          resolve();
          return;
        }
        const timer = window.setTimeout(resolve, 650);
        pc.onicecandidate = (e) => {
          if (!e.candidate) {
            clearTimeout(timer);
            resolve();
          }
        };
      });

      await this.postRelay('rtc:answer', { sdp: JSON.stringify(pc.localDescription) }, peerId);
    } catch {
      // Relay polling remains active seamlessly
    }
  }

  // ==================== PUBLIC MULTIPLAYER API ====================

  public async requestRoomList(): Promise<void> {
    if (this.transport === 'ws') {
      this.sendWs('rooms:get', {}, false);
      return;
    }
    if (this.transport === 'vercel-relay') {
      try {
        const resp = await fetch('/api/relay?action=list', { cache: 'no-store' });
        if (resp.ok) {
          const data = (await resp.json()) as { servers?: ServerSummary[] };
          if (Array.isArray(data.servers)) {
            for (const s of data.servers) {
              this.localDirectory.set(s.code, s);
            }
            if (this.hostSim) {
              const mine = this.hostSim.getSummary();
              this.localDirectory.set(mine.code, mine);
            }
            // Also prune vanished non-host rooms returned by API
            const activeCodes = new Set(data.servers.map((s) => s.code));
            if (this.hostSim) activeCodes.add(this.hostSim.code);
            for (const k of this.localDirectory.keys()) {
              if (!activeCodes.has(k)) this.localDirectory.delete(k);
            }
            this.emitLocalDirectory();
            return;
          }
        }
      } catch {
        // Fallback to local directory
      }
    }
    this.bc?.postMessage({ type: 'dir:query', senderId: this.clientId });
    this.emitLocalDirectory();
  }

  public createRoom(
    name: string,
    serverName: string,
    mode: MatchMode,
    mapId: ZoneMapId,
    tuning: TankTuning,
    team: TeamId = 'blue',
  ): void {
    if (this.transport === 'ws') {
      this.sendWs('room:create', { name, serverName, mode, mapId, tuning, team }, true);
      return;
    }

    this.cleanupRelay();
    const code = genRoomCode();
    this.relayCode = code;
    this.relayHostId = this.clientId;
    this.relaySeq = 0;

    const cleanHost = name.trim().slice(0, 18) || 'Komandir';
    const cleanServerName = serverName.trim().slice(0, 28) || `${cleanHost} Arenasi`;

    if (this.transport === 'vercel-relay') {
      fetch('/api/relay', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create',
          code,
          clientId: this.clientId,
          serverName: cleanServerName,
          hostName: cleanHost,
          hostHero: tuning.model,
          mode,
          mapId,
        }),
      }).catch(() => {});
    }

    this.hostSim = new HostRoomSimulator(
      code,
      cleanServerName,
      this.clientId,
      cleanHost,
      mode,
      mapId,
      tuning,
      team,
      (targetId, type, payload) => this.handleHostEmit(targetId, type, payload),
      () => this.syncRelayMeta(),
    );

    this.syncRelayMeta();
    this.dispatchEvent('room:joined', this.hostSim.serialize());
    this.scheduleRelayPoll();
  }

  public async joinRoom(
    codeRaw: string,
    name: string,
    tuning: TankTuning,
    team?: TeamId,
  ): Promise<void> {
    const code = codeRaw.trim().toUpperCase().slice(0, 8);
    if (this.transport === 'ws') {
      this.sendWs('room:request', { code, name, tuning, team }, true);
      return;
    }

    this.cleanupRelay();
    let initialSeq = 0;
    if (this.transport === 'vercel-relay') {
      try {
        const resp = await fetch(
          `/api/relay?action=poll&code=${encodeURIComponent(code)}&clientId=${encodeURIComponent(this.clientId)}&afterSeq=0`,
          { cache: 'no-store' },
        );
        if (!resp.ok) {
          const err = (await resp.json().catch(() => ({}))) as { message?: string };
          this.dispatchEvent('room:error', {
            message: err.message || `Server "${code}" topilmadi.`,
          });
          return;
        }
        const data = (await resp.json()) as {
          hostId?: string;
          lastSeq?: number;
          locked?: boolean;
          status?: string;
        };
        if (data.locked || data.status === 'playing') {
          this.dispatchEvent('room:error', {
            message: 'Bu server bloklangan — jang boshlangan.',
          });
          return;
        }
        this.relayHostId = String(data.hostId || '');
        if (typeof data.lastSeq === 'number') initialSeq = data.lastSeq;
      } catch {
        this.dispatchEvent('room:error', { message: 'Server bilan aloqa o‘rnatilmadi.' });
        return;
      }
    }

    this.relayCode = code;
    this.relaySeq = initialSeq;
    const rtcOffer = await this.createGuestRtcOffer();
    await this.postRelay(
      'relay:join',
      { name, tuning, team, rtcOffer },
      this.relayHostId || undefined,
    );
    this.scheduleRelayPoll();
  }

  public cancelJoinRequest(): void {
    if (this.transport === 'ws') {
      this.sendWs('room:cancel_request', {}, false);
      return;
    }
    if (this.relayCode && !this.hostSim) {
      this.postRelay('room:cancel_request', {}, this.relayHostId || undefined);
      this.cleanupRelay();
    }
  }

  public respondJoinRequest(requestId: string, accept: boolean): void {
    if (this.transport === 'ws') {
      this.sendWs('room:respond', { requestId, accept }, true);
      return;
    }
    this.hostSim?.handleRespondRequest(this.clientId, requestId, accept);
  }

  public updateRoom(data: {
    team?: TeamId;
    ready?: boolean;
    mode?: MatchMode;
    mapId?: ZoneMapId;
    fillBots?: boolean;
    tuning?: TankTuning;
  }): void {
    if (this.transport === 'ws') {
      this.sendWs('room:update', data, true);
      return;
    }
    if (this.hostSim) {
      this.hostSim.handleRoomUpdate(this.clientId, data);
    } else {
      this.postRelay('room:update', data, this.relayHostId || undefined);
    }
  }

  public startRoomMatch(): void {
    if (this.transport === 'ws') {
      this.sendWs('room:lock', {}, true);
      return;
    }
    this.hostSim?.startMatch();
  }

  public leaveRoom(): void {
    if (this.transport === 'ws') {
      this.sendWs('room:leave', {}, false);
      return;
    }
    if (this.relayCode && !this.hostSim) {
      this.postRelay('room:leave', {}, this.relayHostId || undefined);
    }
    this.cleanupRelay();
  }

  public sendPlayerState(x: number, z: number, hullYaw: number, turretYaw: number): void {
    if (this.transport === 'ws') {
      this.sendWs('player:state', { x, z, hullYaw, turretYaw }, false);
      return;
    }
    if (this.hostSim) {
      this.hostSim.handlePlayerState(this.clientId, { x, z, hullYaw, turretYaw });
      return;
    }
    const payload = { x, z, hullYaw, turretYaw };
    if (this.guestRtcDc && this.guestRtcDc.readyState === 'open') {
      try {
        this.guestRtcDc.send(JSON.stringify({ type: 'player:state', payload }));
        return;
      } catch {
        // Fallback to relay
      }
    }
    const now = Date.now();
    if (now - this.lastRelayStatePost >= 140) {
      this.lastRelayStatePost = now;
      this.postRelay('player:state', payload, this.relayHostId || undefined);
    }
  }

  public sendPlayerFire(x: number, z: number, angle: number): void {
    if (this.transport === 'ws') {
      this.sendWs('player:fire', { x, z, angle }, false);
      return;
    }
    if (this.hostSim) {
      this.hostSim.handlePlayerFire(this.clientId, { x, z, angle });
      return;
    }
    const payload = { x, z, angle };
    if (this.guestRtcDc && this.guestRtcDc.readyState === 'open') {
      try {
        this.guestRtcDc.send(JSON.stringify({ type: 'player:fire', payload }));
        return;
      } catch {
        // Fallback to relay
      }
    }
    this.postRelay('player:fire', payload, this.relayHostId || undefined);
  }

  public dispose(): void {
    this.disposed = true;
    if (this.reconnectTimer !== null) clearTimeout(this.reconnectTimer);
    if (this.pingTimer !== null) clearInterval(this.pingTimer);
    if (this.directoryPollTimer !== null) clearInterval(this.directoryPollTimer);
    this.cleanupRelay();
    this.bc?.close();
    this.ws?.close();
    this.ws = null;
  }
}
