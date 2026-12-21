import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  CloudFog,
  Copy,
  Crosshair,
  Flame,
  Gamepad2,
  ImagePlus,
  Lock,
  MapPin,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  Shield,
  Terminal,
  Trash2,
  Unlock,
  UserCheck,
  Users,
  UserX,
  Volume2,
  VolumeX,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import { PubgMinimap } from './components/PubgMinimap';
import { ArenaGameEngine } from './game/engine';
import {
  SERVER_CODE_CATEGORIES,
  SERVER_CODES,
  ServerCodeCategory,
} from './game/serverCodes';
import {
  JoinPendingEvent,
  JoinRequestEvent,
  MultiplayerClient,
  TransportKind,
} from './game/network';
import {
  CAMO_LIST,
  DEFAULT_TUNING,
  FACTION_INFO,
  GunType,
  HudSnapshot,
  HullType,
  loadSavedProfile,
  MatchMode,
  PRO_TANKS,
  ProTankSpec,
  RoomState,
  ServerSummary,
  TankTuning,
  TeamId,
  UPGRADE_OPTIONS,
  UpgradeLevels,
  ZONE_MAPS,
  ZoneMapId,
} from './game/types';

const INITIAL_PROFILE = loadSavedProfile();

const INITIAL_HUD: HudSnapshot = {
  phase: 'menu',
  mode: 'solo',
  mapId: INITIAL_PROFILE.mapId,
  hp: 150,
  maxHp: 150,
  shield: 50,
  maxShield: 50,
  score: 0,
  highScore: INITIAL_PROFILE.highScore,
  bestWave: INITIAL_PROFILE.bestWave,
  credits: 0,
  wave: 1,
  enemiesRemaining: 0,
  aliveCount: 1,
  combo: 1,
  dashCooldown: 1,
  shockwaveCooldown: 1,
  smokeCooldown: 1,
  overdriveTimer: 0,
  bossActive: false,
  bossName: 'GOLIATH TITAN',
  bossHp: 0,
  bossMaxHp: 1,
  kills: 0,
  deaths: 0,
  headingDeg: 0,
  cameraMode: 'tactical',
  autoAim: false,
  muted: false,
  upgrades: { armor: 1, cannon: 1, engine: 1, shield: 1 },
  announcement: '',
  zoneRadius: 240,
  targetZoneRadius: 165,
  zoneCenterX: 0,
  zoneCenterZ: 0,
  zoneTimer: 36,
  outsideZone: false,
  radarActors: [],
  killFeed: [],
  blueScore: 0,
  redScore: 0,
  targetScore: 3,
  matchWinner: null,
  myTeam: INITIAL_PROFILE.faction || 'blue',
  reloadProgress: 1,
  aimDistance: 24,
};

type LobbyTab = 'play' | 'tuning' | 'room';

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<ArenaGameEngine | null>(null);
  const netRef = useRef<MultiplayerClient | null>(null);
  const joyRef = useRef<HTMLDivElement | null>(null);

  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [contextLost, setContextLost] = useState(false);

  // Lobby & Profile States
  const [lobbyTab, setLobbyTab] = useState<LobbyTab>('play');
  const [playerName, setPlayerName] = useState(INITIAL_PROFILE.playerName);
  const [tuning, setTuning] = useState<TankTuning>(INITIAL_PROFILE.tuning || DEFAULT_TUNING);
  const [selectedMap, setSelectedMap] = useState<ZoneMapId>(INITIAL_PROFILE.mapId);
  const [selectedMode, setSelectedMode] = useState<MatchMode>('solo');
  const [selectedFaction, setSelectedFaction] = useState<TeamId>(INITIAL_PROFILE.faction || 'blue');

  // Room Code & Live Server Browser States
  const [netConnected, setNetConnected] = useState(false);
  const [netTransport, setNetTransport] = useState<TransportKind>('ws');
  const [myClientId, setMyClientId] = useState('');
  const [roomState, setRoomState] = useState<RoomState | null>(null);
  const [serverList, setServerList] = useState<ServerSummary[]>([]);
  const [serverFilter, setServerFilter] = useState<'all' | 'duel' | 'group'>('all');
  const [serverNameInput, setServerNameInput] = useState('');
  const [createMode, setCreateMode] = useState<MatchMode>('duel');
  const [selectedJoinServer, setSelectedJoinServer] = useState<ServerSummary | null>(null);
  const [pendingJoin, setPendingJoin] = useState<JoinPendingEvent | null>(null);
  const [incomingAlert, setIncomingAlert] = useState<JoinRequestEvent | null>(null);
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [roomError, setRoomError] = useState('');
  const [roomNotice, setRoomNotice] = useState('');
  const [copiedCode, setCopiedCode] = useState<'none' | 'code' | 'link'>('none');

  // Mobile Auto-Rotate & Compact Controls
  const [isMobileDevice, setIsMobileDevice] = useState(false);
  const [isPortrait, setIsPortrait] = useState(false);
  const [touchMode, setTouchMode] = useState(false);
  const [joyOffset, setJoyOffset] = useState({ x: 0, y: 0 });

  // ESC Server Code Console (50 unique codes)
  const consoleInputRef = useRef<HTMLInputElement | null>(null);
  const consoleLogSeqRef = useRef(1);
  const [consoleOpen, setConsoleOpen] = useState(false);
  const [consoleInput, setConsoleInput] = useState('');
  const [consoleSearch, setConsoleSearch] = useState('');
  const [consoleCategory, setConsoleCategory] = useState<
    'Barchasi' | ServerCodeCategory
  >('Barchasi');
  const [consoleLogs, setConsoleLogs] = useState<
    { id: number; ok: boolean; code: string; message: string }[]
  >([]);
  const [consoleHistory, setConsoleHistory] = useState<string[]>([]);
  const [consoleHistoryIdx, setConsoleHistoryIdx] = useState<number>(-1);

  useEffect(() => {
    const checkViewport = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      const coarse = window.matchMedia('(pointer: coarse)').matches;
      const mobile = coarse || Math.min(w, h) < 760;
      const portrait = h > w;
      setIsMobileDevice(mobile);
      setIsPortrait(portrait);
      if (coarse) setTouchMode(true);
    };
    checkViewport();
    window.addEventListener('resize', checkViewport);
    return () => window.removeEventListener('resize', checkViewport);
  }, []);

  const autoRotated = isMobileDevice && isPortrait;

  useEffect(() => {
    engineRef.current?.setRotatedPortrait(autoRotated);
  }, [autoRotated]);

  useEffect(() => {
    engineRef.current?.setGarageFocus(
      (hud.phase === 'menu' || hud.phase === 'lobby') && lobbyTab === 'tuning',
    );
  }, [hud.phase, lobbyTab]);

  const setConsoleVisible = (open: boolean) => {
    setConsoleOpen(open);
    engineRef.current?.setConsoleOpen(open);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape' || e.key === 'Escape') {
        e.preventDefault();
        setConsoleOpen((prev) => {
          const next = !prev;
          engineRef.current?.setConsoleOpen(next);
          return next;
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (consoleOpen) {
      const id = window.setTimeout(() => consoleInputRef.current?.focus(), 30);
      return () => window.clearTimeout(id);
    }
  }, [consoleOpen]);

  const runServerCode = (raw: string) => {
    const engine = engineRef.current;
    if (!engine) return;
    const res = engine.executeConsoleCode(raw);
    const trimmed = raw.trim().toUpperCase();
    const entry = {
      id: consoleLogSeqRef.current++,
      ok: res.ok,
      code: res.code || trimmed || 'BO‘SH',
      message: res.message,
    };
    setConsoleLogs((prev) => [entry, ...prev].slice(0, 20));
    if (trimmed) {
      setConsoleHistory((prev) => {
        const next = [trimmed, ...prev.filter((c) => c !== trimmed)].slice(0, 30);
        return next;
      });
    }
    setConsoleHistoryIdx(-1);
    setConsoleInput('');

    if (res.ok) {
      const latest = loadSavedProfile();
      if (latest.tuning) setTuning(latest.tuning);
      if (latest.mapId) setSelectedMap(latest.mapId);
      if (latest.faction) setSelectedFaction(latest.faction);
    }
  };

  const handleConsoleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      runServerCode(consoleInput);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (consoleHistory.length === 0) return;
      const nextIdx = Math.min(consoleHistory.length - 1, consoleHistoryIdx + 1);
      setConsoleHistoryIdx(nextIdx);
      setConsoleInput(consoleHistory[nextIdx]);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (consoleHistoryIdx <= 0) {
        setConsoleHistoryIdx(-1);
        setConsoleInput('');
      } else {
        const nextIdx = consoleHistoryIdx - 1;
        setConsoleHistoryIdx(nextIdx);
        setConsoleInput(consoleHistory[nextIdx]);
      }
    }
  };

  const filteredServerCodes = SERVER_CODES.filter((item) => {
    if (consoleCategory !== 'Barchasi' && item.category !== consoleCategory) {
      return false;
    }
    const q = consoleSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      item.code.toLowerCase().includes(q) ||
      item.title.toLowerCase().includes(q) ||
      item.description.toLowerCase().includes(q) ||
      item.category.toLowerCase().includes(q) ||
      String(item.id) === q
    );
  });

  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;

    const engine = new ArenaGameEngine(
      mount,
      (snapshot) => setHud(snapshot),
      () => setContextLost(true),
    );
    engineRef.current = engine;

    const net = new MultiplayerClient({
      onConnectionChange: (c, transport) => {
        setNetConnected(c);
        if (transport) setNetTransport(transport);
      },
      onSessionInit: (id) => {
        setMyClientId(id);
        engine.setClientId(id);
      },
      onRoomsList: (list) => {
        setServerList(list);
      },
      onRoomJoined: (room) => {
        setRoomError('');
        setRoomNotice('');
        setPendingJoin(null);
        setSelectedJoinServer(null);
        setRoomState(room);
        setSelectedMap(room.mapId);
        engine.setMap(room.mapId);
        setLobbyTab('room');
      },
      onRoomState: (room) => {
        setRoomState(room);
        setSelectedMap(room.mapId);
        engine.setMap(room.mapId);
        if (room.locked || room.status === 'playing') {
          setIncomingAlert(null);
        } else if (room.pendingRequests && room.pendingRequests.length === 0) {
          setIncomingAlert(null);
        }
      },
      onRoomError: (msg) => {
        setPendingJoin(null);
        setRoomError(msg);
      },
      onJoinPending: (info) => {
        setRoomError('');
        setRoomNotice('');
        setSelectedJoinServer(null);
        setPendingJoin(info);
        setLobbyTab('room');
      },
      onJoinRequest: (ev) => {
        setIncomingAlert(ev);
        // Subtle notification chime for the server creator
        try {
          const ctx = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(660, ctx.currentTime);
          osc.frequency.setValueAtTime(880, ctx.currentTime + 0.11);
          gain.gain.setValueAtTime(0.08, ctx.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.3);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start();
          osc.stop(ctx.currentTime + 0.31);
        } catch {
          // Ignore audio block
        }
      },
      onJoinRejected: (ev) => {
        setPendingJoin(null);
        setRoomError(ev.message || 'Server egasi so‘rovingizni rad etdi.');
        setLobbyTab('room');
      },
      onMatchStarted: (data) => {
        setPendingJoin(null);
        setIncomingAlert(null);
        setSelectedJoinServer(null);
        setRoomState(data.room);
        engine.startMultiplayerMatch(data);
      },
      onMatchState: (state) => engine.applyServerMatchState(state),
      onMatchShot: (shot) => engine.applyServerShot(shot),
      onMatchHit: (hit) => engine.applyServerHit(hit),
      onMatchKill: (kill) => engine.applyServerKill(kill),
      onMatchOver: (data) => {
        setRoomState(data.room);
        engine.applyServerMatchOver(data);
      },
    });
    netRef.current = net;
    engine.attachNetworkClient(net, '');

    // Check URL ?room=CODE for direct room invite join
    try {
      const params = new URLSearchParams(window.location.search);
      const urlRoom = params.get('room')?.trim().toUpperCase().slice(0, 8);
      if (urlRoom && urlRoom.length >= 4) {
        setJoinCodeInput(urlRoom);
        setLobbyTab('room');
      }
    } catch {
      // Ignore query parse error
    }

    return () => {
      net.dispose();
      engine.dispose();
      netRef.current = null;
      engineRef.current = null;
    };
  }, []);

  const tryLockLandscape = () => {
    try {
      const orient = screen.orientation as unknown as { lock?: (mode: string) => Promise<void> };
      orient?.lock?.('landscape')?.catch(() => {});
    } catch {
      // Orientation lock unsupported
    }
  };

  const handleTuningChange = (patch: Partial<TankTuning>) => {
    const next = { ...tuning, ...patch };
    setTuning(next);
    engineRef.current?.setTuning(next);
    if (roomState) {
      netRef.current?.updateRoom({ tuning: next });
    }
  };

  const handleSelectProTank = (spec: ProTankSpec) => {
    handleTuningChange({
      model: spec.id,
      hull: spec.defaultHull,
      gun: spec.defaultGun,
    });
  };

  const handleStickerUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        const minDim = Math.min(img.width, img.height);
        const sx = (img.width - minDim) / 2;
        const sy = (img.height - minDim) / 2;
        ctx.drawImage(img, sx, sy, minDim, minDim, 0, 0, size, size);
        // Subtle metallic decal frame border
        ctx.strokeStyle = 'rgba(245, 158, 11, 0.85)';
        ctx.lineWidth = 8;
        ctx.strokeRect(4, 4, size - 8, size - 8);
        const compressed = canvas.toDataURL('image/jpeg', 0.82);
        handleTuningChange({ stickerDataUrl: compressed });
      };
      if (typeof reader.result === 'string') {
        img.src = reader.result;
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleMapSelect = (mapId: ZoneMapId) => {
    setSelectedMap(mapId);
    engineRef.current?.setMap(mapId);
    if (roomState && roomState.hostId === myClientId) {
      netRef.current?.updateRoom({ mapId });
    }
  };

  const handleFactionSelect = (team: TeamId) => {
    setSelectedFaction(team);
    engineRef.current?.setFaction(team);
    if (roomState) {
      netRef.current?.updateRoom({ team });
    }
  };

  const handleNameChange = (val: string) => {
    setPlayerName(val);
    engineRef.current?.setPlayerName(val);
  };

  const handleCreateRoom = (mode: MatchMode, customName?: string) => {
    if (mode === 'solo') return;
    setRoomError('');
    setRoomNotice('');
    setPendingJoin(null);
    const label =
      (customName ?? serverNameInput).trim() ||
      `${playerName.trim() || 'Komandir'} ${mode === 'duel' ? '1v1' : mode === 'squad2' ? '2v2' : '4v4'}`;
    netRef.current?.createRoom(
      playerName,
      label,
      mode,
      selectedMap,
      tuning,
      selectedFaction,
    );
  };

  const handleJoinRoom = (overrideCode?: string) => {
    const code = (overrideCode ?? joinCodeInput).trim().toUpperCase();
    if (code.length < 4) {
      setRoomError('Kamida 4 ta belgili server kodini kiriting.');
      return;
    }
    if (!playerName.trim()) {
      setRoomError('Iltimos, avval ismingizni kiriting.');
      return;
    }
    setRoomError('');
    setRoomNotice('');
    netRef.current?.joinRoom(code, playerName.trim(), tuning, selectedFaction);
  };

  const handleRespondRequest = (requestId: string, accept: boolean) => {
    netRef.current?.respondJoinRequest(requestId, accept);
    setIncomingAlert((prev) => (prev?.request.id === requestId ? null : prev));
    if (accept) {
      setRoomNotice('So‘rov qabul qilindi!');
    }
  };

  const handleCopyCode = (kind: 'code' | 'link') => {
    if (!roomState) return;
    const text =
      kind === 'link'
        ? `${window.location.origin}${window.location.pathname}?room=${roomState.code}`
        : roomState.code;
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedCode(kind);
    setTimeout(() => setCopiedCode('none'), 1800);
  };

  const handleStartAction = () => {
    tryLockLandscape();
    if (selectedMode === 'solo') {
      engineRef.current?.startSoloGame();
    } else {
      setCreateMode(selectedMode);
      handleCreateRoom(selectedMode);
    }
  };

  // Virtual Joystick (correctly transforms touch vector even in auto-rotated portrait mode)
  const handleJoyPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = joyRef.current;
    if (!el || !engineRef.current) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const maxR = Math.min(rect.width, rect.height) / 2 - 12;

    let rawDx = e.clientX - cx;
    let rawDy = e.clientY - cy;

    // When parent container is rotated 90deg clockwise:
    // screen +Y (down) corresponds to local +X (right), screen -X (left) corresponds to local +Y (down)
    let localDx = autoRotated ? rawDy : rawDx;
    let localDy = autoRotated ? -rawDx : rawDy;

    const dist = Math.hypot(localDx, localDy);
    if (dist > maxR) {
      localDx = (localDx / dist) * maxR;
      localDy = (localDy / dist) * maxR;
    }
    setJoyOffset({ x: localDx, y: localDy });
    engineRef.current.setVirtualMove(localDx / maxR, localDy / maxR);
  };

  const resetJoy = () => {
    setJoyOffset({ x: 0, y: 0 });
    engineRef.current?.setVirtualMove(0, 0);
  };

  const getCost = (key: keyof UpgradeLevels) => {
    const opt = UPGRADE_OPTIONS.find((u) => u.key === key)!;
    const lvl = hud.upgrades[key];
    return Math.round(opt.baseCost * Math.pow(1.42, lvl - 1));
  };

  const compassLabel = (deg: number) => {
    const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
    return dirs[Math.round(deg / 45) % 8];
  };

  const hpPct = Math.max(0, Math.min(100, (hud.hp / hud.maxHp) * 100));
  const shieldPct =
    hud.maxShield > 0
      ? Math.max(0, Math.min(100, (hud.shield / hud.maxShield) * 100))
      : 0;

  const cameraLabel =
    hud.cameraMode === 'tactical'
      ? 'Taktik'
      : hud.cameraMode === 'chase'
        ? '3-Shaxs'
        : '1-Shaxs';

  const compactUi = isMobileDevice;

  // Auto-Rotate Landscape Wrapper for Portrait Mobile
  const shellStyle: React.CSSProperties = autoRotated
    ? {
        position: 'fixed',
        top: 0,
        left: 0,
        width: '100vh',
        height: '100vw',
        transform: 'rotate(90deg) translateY(-100%)',
        transformOrigin: 'top left',
      }
    : {
        position: 'relative',
        width: '100%',
        height: '100%',
      };

  const isInMenuOrLobby = hud.phase === 'menu' || hud.phase === 'lobby';
  const isHost = roomState?.hostId === myClientId;

  return (
    <div className="w-full h-full bg-[#090d14] overflow-hidden select-none">
      <div style={shellStyle} className="overflow-hidden bg-[#090d14]">
        {/* 3D WebGL Canvas */}
        <div ref={canvasMountRef} className="absolute inset-0 w-full h-full" />

        {/* WebGL Fallback */}
        {contextLost && (
          <div className="absolute inset-0 z-50 flex items-center justify-center bg-slate-950/95 p-4">
            <div className="max-w-xs w-full rounded-lg border border-slate-800 bg-slate-900 p-4 text-center">
              <p className="font-display text-sm font-bold text-white">
                3D Grafika To'xtadi
              </p>
              <button
                onClick={() => window.location.reload()}
                className="mt-3 rounded bg-amber-500 px-3 py-1.5 text-xs font-bold text-slate-950 cursor-pointer"
              >
                Qayta yuklash
              </button>
            </div>
          </div>
        )}

        {/* ==================== PUBG TACTICAL LOBBY ==================== */}
        {isInMenuOrLobby && (
          <div className="pointer-events-none absolute inset-0 z-20 flex flex-col justify-between p-2.5 sm:p-4">
            {/* Compact PUBG Top Navigation Bar */}
            <header className="pointer-events-auto flex items-center justify-between gap-2 rounded-lg border border-amber-500/25 bg-[#0f141c]/92 px-3 py-1.5 shadow-lg">
              <div className="flex items-center gap-3 min-w-0">
                <span className="font-display text-sm sm:text-base font-bold tracking-wider text-amber-400 whitespace-nowrap">
                  TEMIR QO'RG'ON
                </span>
                <nav className="flex items-center gap-1">
                  {(
                    [
                      { id: 'play', label: 'Lobbi' },
                      { id: 'tuning', label: 'Tyuning' },
                      { id: 'room', label: 'Serverlar' },
                    ] as const
                  ).map((tab) => {
                    const pendingCount =
                      tab.id === 'room' && roomState?.hostId === myClientId
                        ? roomState.pendingRequests?.length || 0
                        : 0;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => {
                          setLobbyTab(tab.id);
                          if (tab.id === 'room') {
                            netRef.current?.requestRoomList();
                          }
                        }}
                        className={`px-2.5 py-1 rounded text-[11px] sm:text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5 ${
                          lobbyTab === tab.id
                            ? 'bg-amber-500 text-slate-950 font-bold'
                            : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                        }`}
                      >
                        <span>{tab.label}</span>
                        {tab.id === 'room' && serverList.length > 0 && pendingCount === 0 && (
                          <span
                            className={`font-mono-num text-[9px] px-1 rounded ${
                              lobbyTab === 'room'
                                ? 'bg-slate-950/20 text-slate-950'
                                : 'bg-emerald-500/20 text-emerald-300'
                            }`}
                          >
                            {serverList.length}
                          </span>
                        )}
                        {pendingCount > 0 && (
                          <span className="font-mono-num text-[9px] px-1.5 rounded bg-rose-500 text-white animate-pulse">
                            {pendingCount}!
                          </span>
                        )}
                      </button>
                    );
                  })}
                </nav>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <input
                  type="text"
                  value={playerName}
                  onChange={(e) => handleNameChange(e.target.value)}
                  maxLength={16}
                  placeholder="Ismingiz"
                  className="w-24 sm:w-32 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-white focus:border-amber-500 focus:outline-none"
                />
                <span className="hidden md:inline font-mono-num text-[11px] text-slate-400">
                  Rekord: {hud.highScore.toLocaleString()}
                </span>
                <button
                  type="button"
                  onClick={() => setConsoleVisible(!consoleOpen)}
                  className="inline-flex items-center gap-1 rounded border border-amber-500/50 bg-amber-500/15 hover:bg-amber-500/25 px-2 py-1 text-[10px] sm:text-[11px] font-bold text-amber-300 cursor-pointer whitespace-nowrap"
                  title="Server kod konsoli (ESC)"
                >
                  <Terminal className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">ESC · Kodlar</span>
                  <span className="sm:hidden">ESC</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTouchMode((v) => !v)}
                  className={`rounded border p-1.5 text-xs cursor-pointer ${
                    touchMode
                      ? 'border-amber-500/60 bg-amber-950/60 text-amber-300'
                      : 'border-slate-700 bg-slate-900 text-slate-300'
                  }`}
                  title="Sensor boshqaruv"
                >
                  <Gamepad2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => engineRef.current?.toggleMute()}
                  className="rounded border border-slate-700 bg-slate-900 p-1.5 text-slate-300 cursor-pointer"
                  aria-label="Ovoz"
                >
                  {hud.muted ? (
                    <VolumeX className="w-3.5 h-3.5 text-rose-400" />
                  ) : (
                    <Volume2 className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            </header>

            {/* Middle Lobby Content (Left compact panel, open center/right for 3D Tank!) */}
            <div className="flex-1 flex items-center justify-between gap-3 my-2 min-h-0">
              {/* TAB 1: PLAY / FACTION, MAP & MODE */}
              {lobbyTab === 'play' && (
                <div className="pointer-events-auto w-72 sm:w-80 max-h-full overflow-y-auto rounded-lg border border-slate-800 bg-[#0f141c]/90 p-3 shadow-xl flex flex-col gap-2.5">
                  {/* Faction Selector: Yaxshi vs Terror */}
                  <div>
                    <p className="text-[11px] font-semibold text-amber-400 mb-1">
                      Tomonni Tanlash (Yaxshi / Terror)
                    </p>
                    <div className="grid grid-cols-2 gap-1.5">
                      {(['blue', 'red'] as const).map((tid) => {
                        const f = FACTION_INFO[tid];
                        const active = selectedFaction === tid;
                        return (
                          <button
                            key={tid}
                            type="button"
                            onClick={() => handleFactionSelect(tid)}
                            className={`rounded border px-2 py-1.5 text-left transition-colors cursor-pointer ${
                              active
                                ? tid === 'blue'
                                  ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                                  : 'border-rose-400 bg-rose-500/20 text-rose-200'
                                : 'border-slate-800 bg-slate-900/90 text-slate-300 hover:border-slate-700'
                            }`}
                          >
                            <div className="text-[11px] font-bold">{f.short}</div>
                            <div className="text-[9px] text-slate-400 truncate">
                              {tid === 'blue' ? 'Maxsus Kuchlar' : 'Qizil Legion'}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <p className="text-[11px] font-semibold text-amber-400 mb-1">
                      Jang Rejimi
                    </p>
                    <div className="grid grid-cols-2 gap-1.5">
                      {(
                        [
                          { id: 'solo', label: 'Yakka (To‘lqin)' },
                          { id: 'duel', label: '1 vs 1 (Xona kodi)' },
                          { id: 'squad2', label: '2 vs 2 (Guruh)' },
                          { id: 'squad4', label: '4 vs 4 (Guruh)' },
                        ] as const
                      ).map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setSelectedMode(m.id)}
                          className={`rounded border px-2 py-1.5 text-[11px] font-semibold text-left transition-colors cursor-pointer ${
                            selectedMode === m.id
                              ? 'border-amber-500 bg-amber-500/15 text-amber-300'
                              : 'border-slate-800 bg-slate-900/90 text-slate-300 hover:border-slate-700'
                          }`}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <p className="text-[11px] font-semibold text-amber-400 mb-1">
                      Zona / Xarita (480m Katta Maydon)
                    </p>
                    <div className="grid grid-cols-1 gap-1">
                      {Object.values(ZONE_MAPS).map((zm) => (
                        <button
                          key={zm.id}
                          type="button"
                          onClick={() => handleMapSelect(zm.id)}
                          className={`flex items-center justify-between rounded border px-2.5 py-1.5 text-left transition-colors cursor-pointer ${
                            selectedMap === zm.id
                              ? 'border-amber-500 bg-amber-500/15 text-white'
                              : 'border-slate-800 bg-slate-900/80 text-slate-300 hover:border-slate-700'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="text-[11px] font-bold truncate">
                              {zm.name}
                            </div>
                            <div className="text-[10px] text-slate-400 truncate">
                              {zm.subtitle}
                            </div>
                          </div>
                          <span
                            className="w-2.5 h-2.5 rounded-sm shrink-0 ml-2"
                            style={{ backgroundColor: zm.accentHex }}
                          />
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-col gap-1.5 mt-0.5">
                    <button
                      type="button"
                      onClick={handleStartAction}
                      className="w-full inline-flex items-center justify-center gap-2 rounded bg-amber-500 hover:bg-amber-400 active:scale-[0.99] py-2 text-xs font-bold text-slate-950 transition-all cursor-pointer shadow-md"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      {selectedMode === 'solo'
                        ? 'JANGGA KIRISH'
                        : 'SERVER YARATISH'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setLobbyTab('room');
                        netRef.current?.requestRoomList();
                      }}
                      className="w-full rounded border border-slate-700 bg-slate-900 hover:bg-slate-800 py-1.5 text-[11px] font-semibold text-amber-300 cursor-pointer"
                    >
                      Barcha serverlar ({serverList.length})
                    </button>
                  </div>
                </div>
              )}

              {/* TAB 2: TANK TUNING GARAGE & PRO TANKS & PHOTO STICKER */}
              {lobbyTab === 'tuning' && (
                <div className="pointer-events-auto w-76 sm:w-88 max-h-full overflow-y-auto rounded-lg border border-slate-800 bg-[#0f141c]/92 p-3 shadow-xl flex flex-col gap-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-amber-400 flex items-center gap-1.5">
                      <Wrench className="w-3.5 h-3.5" />
                      Pro Tanklar va Tyuning
                    </span>
                    <button
                      type="button"
                      onClick={() => setLobbyTab('play')}
                      className="text-[11px] text-slate-400 hover:text-white cursor-pointer"
                    >
                      Tayyor
                    </button>
                  </div>

                  {/* Pro Tank Model Switcher */}
                  <div>
                    <span className="text-[10px] text-slate-400 block mb-1">
                      Pro Tankni Tanlash
                    </span>
                    <div className="grid grid-cols-1 gap-1">
                      {PRO_TANKS.map((pt) => {
                        const active = (tuning.model || 't90') === pt.id;
                        return (
                          <button
                            key={pt.id}
                            type="button"
                            onClick={() => handleSelectProTank(pt)}
                            className={`flex items-center justify-between rounded border px-2 py-1 text-left transition-colors cursor-pointer ${
                              active
                                ? 'border-amber-500 bg-amber-500/20 text-white'
                                : 'border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-700'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="text-[11px] font-bold truncate">
                                {pt.name}
                              </div>
                              <div className="text-[9px] text-slate-400 truncate">
                                {pt.role}
                              </div>
                            </div>
                            <span className="font-mono-num text-[9px] text-amber-400 shrink-0 ml-2">
                              {pt.hpBonus >= 0 ? `+${pt.hpBonus}HP` : ''}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Custom Photo / Sticker Upload */}
                  <div className="rounded border border-slate-800 bg-slate-900/80 p-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-semibold text-amber-300">
                        Tankga Stiker / O'z Rasmingiz
                      </span>
                      {tuning.stickerDataUrl && (
                        <button
                          type="button"
                          onClick={() =>
                            handleTuningChange({ stickerDataUrl: null })
                          }
                          className="inline-flex items-center gap-1 text-[10px] text-rose-400 hover:text-rose-300 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                          O'chirish
                        </button>
                      )}
                    </div>
                    <div className="mt-1.5 flex items-center gap-2">
                      {tuning.stickerDataUrl && (
                        <img
                          src={tuning.stickerDataUrl}
                          alt="Tank stikeri"
                          className="w-9 h-9 rounded border border-amber-500/60 object-cover shrink-0"
                        />
                      )}
                      <label className="flex-1 inline-flex items-center justify-center gap-1.5 rounded border border-amber-500/50 bg-amber-500/15 hover:bg-amber-500/25 py-1.5 px-2 text-[11px] font-semibold text-amber-300 cursor-pointer">
                        <ImagePlus className="w-3.5 h-3.5" />
                        <span>
                          {tuning.stickerDataUrl
                            ? 'Rasmni almashtirish'
                            : 'Fayldan rasm yuklash'}
                        </span>
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          onChange={handleStickerUpload}
                          className="hidden"
                        />
                      </label>
                    </div>
                  </div>

                  {/* Hull & Gun */}
                  <div className="grid grid-cols-2 gap-1.5">
                    <div>
                      <span className="text-[10px] text-slate-400 block mb-1">
                        Korpus
                      </span>
                      <div className="grid grid-cols-3 gap-1">
                        {(
                          [
                            { id: 'standard', label: 'Std' },
                            { id: 'heavy', label: "Og'ir" },
                            { id: 'scout', label: 'Tez' },
                          ] as { id: HullType; label: string }[]
                        ).map((h) => (
                          <button
                            key={h.id}
                            type="button"
                            onClick={() => handleTuningChange({ hull: h.id })}
                            className={`rounded border py-1 text-[10px] font-semibold cursor-pointer ${
                              tuning.hull === h.id
                                ? 'border-amber-500 bg-amber-500/20 text-amber-300'
                                : 'border-slate-800 bg-slate-900 text-slate-300'
                            }`}
                          >
                            {h.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <span className="text-[10px] text-slate-400 block mb-1">
                        Zambarak
                      </span>
                      <div className="grid grid-cols-3 gap-1">
                        {(
                          [
                            { id: 'smooth120', label: '120' },
                            { id: 'siege152', label: '152' },
                            { id: 'twin40', label: '40x2' },
                          ] as { id: GunType; label: string }[]
                        ).map((g) => (
                          <button
                            key={g.id}
                            type="button"
                            onClick={() => handleTuningChange({ gun: g.id })}
                            className={`rounded border py-1 text-[10px] font-semibold cursor-pointer ${
                              tuning.gun === g.id
                                ? 'border-amber-500 bg-amber-500/20 text-amber-300'
                                : 'border-slate-800 bg-slate-900 text-slate-300'
                            }`}
                          >
                            {g.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Camo Swatches */}
                  <div>
                    <span className="text-[10px] text-slate-400 block mb-1">
                      Kamo Bo'yoq
                    </span>
                    <div className="grid grid-cols-6 gap-1.5">
                      {CAMO_LIST.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => handleTuningChange({ camo: c.id })}
                          title={c.name}
                          className={`h-6 rounded border cursor-pointer flex items-center justify-center ${
                            tuning.camo === c.id
                              ? 'border-amber-400 ring-1 ring-amber-400'
                              : 'border-slate-700'
                          }`}
                          style={{ backgroundColor: c.swatch }}
                        >
                          {tuning.camo === c.id && (
                            <Check className="w-3 h-3 text-white drop-shadow" />
                          )}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Tactical Modules */}
                  <div>
                    <span className="text-[10px] text-slate-400 block mb-1">
                      Taktik Jihozlar
                    </span>
                    <div className="grid grid-cols-2 gap-1">
                      {(
                        [
                          { key: 'eraArmor', label: 'ERA Zirh (+HP)' },
                          { key: 'smokeLaunchers', label: 'Tutun Granata' },
                          { key: 'fuelDrums', label: 'Yonilg‘i Baki' },
                          { key: 'roofMg', label: 'Tom Pulemyoti' },
                          { key: 'laserSight', label: 'Lazer Nishon' },
                        ] as const
                      ).map((mod) => {
                        const active = tuning[mod.key];
                        return (
                          <button
                            key={mod.key}
                            type="button"
                            onClick={() =>
                              handleTuningChange({ [mod.key]: !active })
                            }
                            className={`rounded border px-2 py-1 text-[10px] font-semibold text-left cursor-pointer ${
                              active
                                ? 'border-emerald-500/60 bg-emerald-950/50 text-emerald-300'
                                : 'border-slate-800 bg-slate-900 text-slate-400'
                            }`}
                          >
                            {active ? '✓ ' : '+ '}
                            {mod.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 3: ALOHIDA SERVERLAR, 1v1 / GURUH & KIRISH SO'ROVI */}
              {lobbyTab === 'room' && (
                <div className="pointer-events-auto w-[340px] sm:w-[440px] max-h-full overflow-y-auto rounded-lg border border-slate-800 bg-[#0f141c]/94 p-3 shadow-xl flex flex-col gap-2.5">
                  {/* Header & Connection Status */}
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-amber-400 flex items-center gap-1.5 truncate">
                      <Users className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">
                        Serverlar ·{' '}
                        {!netConnected
                          ? 'Ulanmoqda...'
                          : netTransport === 'vercel-relay'
                            ? 'Vercel Onlayn'
                            : netTransport === 'local-p2p'
                              ? 'Mahalliy P2P'
                              : 'WebSocket Onlayn'}
                      </span>
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => netRef.current?.requestRoomList()}
                        className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 hover:bg-slate-800 px-2 py-0.5 text-[10px] text-slate-200 cursor-pointer"
                        title="Serverlar ro‘yxatini yangilash"
                      >
                        <RefreshCw className="w-3 h-3" />
                        Yangilash
                      </button>
                      {roomState && (
                        <button
                          type="button"
                          onClick={() => {
                            netRef.current?.leaveRoom();
                            setRoomState(null);
                            setIncomingAlert(null);
                          }}
                          className="text-[11px] text-rose-400 hover:text-rose-300 cursor-pointer"
                        >
                          Chiqish
                        </button>
                      )}
                    </div>
                  </div>

                  {roomError && (
                    <div className="rounded border border-rose-500/40 bg-rose-950/60 px-2.5 py-1.5 text-[11px] text-rose-200">
                      {roomError}
                    </div>
                  )}
                  {roomNotice && (
                    <div className="rounded border border-emerald-500/40 bg-emerald-950/60 px-2.5 py-1.5 text-[11px] text-emerald-200">
                      {roomNotice}
                    </div>
                  )}

                  {/* WAITING FOR HOST APPROVAL */}
                  {pendingJoin ? (
                    <div className="rounded-lg border border-amber-500/50 bg-amber-950/30 p-3.5 text-center flex flex-col gap-2">
                      <div className="text-xs font-bold text-amber-300">
                        So‘rov yuborildi — kutilmoqda...
                      </div>
                      <p className="text-[11px] text-slate-200">
                        <span className="font-bold text-white">{pendingJoin.hostName}</span>{' '}
                        (server: <span className="text-amber-300 font-semibold">{pendingJoin.serverName}</span>)
                        sizga <span className="text-emerald-400 font-bold">Ha</span> yoki{' '}
                        <span className="text-rose-400 font-bold">Yo‘q</span> bosishini kuting.
                      </p>
                      <div className="text-[10px] font-mono-num text-slate-400">
                        Server kodi: {pendingJoin.code} · {pendingJoin.mode === 'duel' ? '1 vs 1 Arena' : pendingJoin.mode === 'squad2' ? '2 vs 2 Guruh' : '4 vs 4 Guruh'}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          netRef.current?.cancelJoinRequest();
                          setPendingJoin(null);
                        }}
                        className="mt-1 rounded border border-slate-600 bg-slate-900 hover:bg-slate-800 py-1.5 text-[11px] font-semibold text-slate-200 cursor-pointer"
                      >
                        So‘rovni bekor qilish
                      </button>
                    </div>
                  ) : !roomState ? (
                    <>
                      {/* JOIN REQUEST MODAL / FORM FOR SELECTED SERVER */}
                      {selectedJoinServer && (
                        <div className="rounded-lg border border-amber-500/60 bg-slate-900 p-2.5 flex flex-col gap-2">
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="text-[10px] text-amber-400 font-semibold">
                                Serverga kirish so‘rovi
                              </div>
                              <div className="text-xs font-bold text-white">
                                {selectedJoinServer.serverName}{' '}
                                <span className="font-mono-num text-[10px] text-slate-400">
                                  #{selectedJoinServer.code}
                                </span>
                              </div>
                              <div className="text-[10px] text-slate-400">
                                Host: {selectedJoinServer.hostName} ·{' '}
                                {selectedJoinServer.mode === 'duel'
                                  ? '1 vs 1'
                                  : selectedJoinServer.mode === 'squad2'
                                    ? '2 vs 2'
                                    : '4 vs 4'}{' '}
                                · {ZONE_MAPS[selectedJoinServer.mapId].name}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => setSelectedJoinServer(null)}
                              className="p-1 text-slate-400 hover:text-white cursor-pointer"
                              aria-label="Yopish"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          <div>
                            <label className="text-[10px] text-slate-400 block mb-0.5">
                              Ismingiz
                            </label>
                            <input
                              type="text"
                              value={playerName}
                              onChange={(e) => handleNameChange(e.target.value)}
                              maxLength={16}
                              placeholder="Ismingizni kiriting"
                              className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white focus:border-amber-500 focus:outline-none"
                            />
                          </div>

                          <div>
                            <span className="text-[10px] text-slate-400 block mb-1">
                              Jang Qahramoni (Tank) tanlang
                            </span>
                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-1">
                              {PRO_TANKS.map((pt) => {
                                const active = (tuning.model || 't90') === pt.id;
                                return (
                                  <button
                                    key={pt.id}
                                    type="button"
                                    onClick={() => handleSelectProTank(pt)}
                                    className={`rounded border px-1.5 py-1 text-left cursor-pointer ${
                                      active
                                        ? 'border-amber-400 bg-amber-500/20 text-white'
                                        : 'border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-700'
                                    }`}
                                  >
                                    <div className="text-[10px] font-bold truncate">{pt.name}</div>
                                    <div className="text-[8px] text-slate-400 truncate">{pt.role}</div>
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          <div className="grid grid-cols-2 gap-1.5">
                            {(['blue', 'red'] as const).map((tid) => (
                              <button
                                key={tid}
                                type="button"
                                onClick={() => handleFactionSelect(tid)}
                                className={`rounded border py-1 text-[10px] font-bold cursor-pointer ${
                                  selectedFaction === tid
                                    ? tid === 'blue'
                                      ? 'border-sky-400 bg-sky-500/20 text-sky-300'
                                      : 'border-rose-400 bg-rose-500/20 text-rose-300'
                                    : 'border-slate-700 bg-slate-950 text-slate-400'
                                }`}
                              >
                                {tid === 'blue' ? 'YAXSHI' : 'TERROR'}
                              </button>
                            ))}
                          </div>

                          <button
                            type="button"
                            onClick={() => handleJoinRoom(selectedJoinServer.code)}
                            className="w-full rounded bg-amber-500 hover:bg-amber-400 py-1.5 text-xs font-bold text-slate-950 cursor-pointer"
                          >
                            KIRISHNI SO‘RASH
                          </button>
                        </div>
                      )}

                      {/* ALL SERVERS BROWSER */}
                      <div className="rounded border border-slate-800 bg-slate-900/80 p-2 flex flex-col gap-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-[11px] font-bold text-slate-200">
                            O‘yindagi barcha serverlar ({serverList.length})
                          </p>
                          <div className="flex items-center gap-1">
                            {(
                              [
                                { id: 'all', label: 'Barchasi' },
                                { id: 'duel', label: '1v1' },
                                { id: 'group', label: 'Guruh' },
                              ] as const
                            ).map((f) => (
                              <button
                                key={f.id}
                                type="button"
                                onClick={() => setServerFilter(f.id)}
                                className={`rounded px-1.5 py-0.5 text-[10px] font-semibold cursor-pointer ${
                                  serverFilter === f.id
                                    ? 'bg-amber-500 text-slate-950'
                                    : 'bg-slate-800 text-slate-300'
                                }`}
                              >
                                {f.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="flex flex-col gap-1 max-h-40 overflow-y-auto pr-0.5">
                          {serverList.filter((s) =>
                            serverFilter === 'all'
                              ? true
                              : serverFilter === 'duel'
                                ? s.mode === 'duel'
                                : s.mode !== 'duel',
                          ).length === 0 ? (
                            <div className="rounded border border-dashed border-slate-700 py-3 px-2 text-center text-[10px] text-slate-400">
                              Hozircha faol server yo‘q. Pastdan o‘z 1v1 yoki guruh serveringizni yarating!
                            </div>
                          ) : (
                            serverList
                              .filter((s) =>
                                serverFilter === 'all'
                                  ? true
                                  : serverFilter === 'duel'
                                    ? s.mode === 'duel'
                                    : s.mode !== 'duel',
                              )
                              .map((srv) => {
                                const isLocked = srv.locked || srv.status === 'playing' || srv.playerCount >= srv.maxPlayers;
                                const heroName =
                                  PRO_TANKS.find((t) => t.id === srv.hostHero)?.name || srv.hostHero;
                                return (
                                  <div
                                    key={srv.code}
                                    className={`flex items-center justify-between gap-2 rounded border px-2 py-1.5 ${
                                      isLocked
                                        ? 'border-rose-500/30 bg-rose-950/20 opacity-80'
                                        : 'border-slate-700/80 bg-slate-950/80 hover:border-amber-500/50'
                                    }`}
                                  >
                                    <div className="min-w-0 flex-1">
                                      <div className="flex items-center gap-1.5">
                                        <span className="text-[11px] font-bold text-white truncate">
                                          {srv.serverName}
                                        </span>
                                        <span className="font-mono-num text-[9px] text-slate-400 shrink-0">
                                          #{srv.code}
                                        </span>
                                      </div>
                                      <div className="text-[9px] text-slate-400 truncate">
                                        {srv.hostName} · {heroName} ·{' '}
                                        {srv.mode === 'duel' ? '1v1' : srv.mode === 'squad2' ? '2v2' : '4v4'} ·{' '}
                                        {srv.playerCount}/{srv.maxPlayers} · {ZONE_MAPS[srv.mapId].name}
                                      </div>
                                    </div>
                                    {isLocked ? (
                                      <span className="inline-flex items-center gap-1 rounded border border-rose-500/40 bg-rose-950/70 px-1.5 py-1 text-[9px] font-bold text-rose-300 shrink-0">
                                        <Lock className="w-2.5 h-2.5" />
                                        Bloklangan
                                      </span>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => setSelectedJoinServer(srv)}
                                        className="rounded bg-emerald-500 hover:bg-emerald-400 px-2 py-1 text-[10px] font-bold text-slate-950 cursor-pointer shrink-0"
                                      >
                                        Tanlash
                                      </button>
                                    )}
                                  </div>
                                );
                              })
                          )}
                        </div>
                      </div>

                      {/* CREATE SEPARATE SERVER (1v1 / 2v2 / 4v4 + HERO PICKER) */}
                      <div className="rounded border border-amber-500/30 bg-slate-900/85 p-2.5 flex flex-col gap-2">
                        <p className="text-[11px] font-bold text-amber-400">
                          Alohida server yaratish (1v1 yoki Guruh)
                        </p>

                        <input
                          type="text"
                          value={serverNameInput}
                          onChange={(e) => setServerNameInput(e.target.value)}
                          maxLength={26}
                          placeholder={`Server nomi (masalan: ${playerName || 'Toshkent'} Arena)`}
                          className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1 text-[11px] text-white focus:border-amber-500 focus:outline-none"
                        />

                        <div className="grid grid-cols-3 gap-1">
                          {(
                            [
                              { id: 'duel', label: '1 vs 1' },
                              { id: 'squad2', label: '2 vs 2' },
                              { id: 'squad4', label: '4 vs 4' },
                            ] as const
                          ).map((m) => (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => setCreateMode(m.id)}
                              className={`rounded border py-1 text-[10px] font-bold cursor-pointer ${
                                createMode === m.id
                                  ? 'border-amber-400 bg-amber-500 text-slate-950'
                                  : 'border-slate-700 bg-slate-950 text-slate-300'
                              }`}
                            >
                              {m.label}
                            </button>
                          ))}
                        </div>

                        <div>
                          <span className="text-[10px] text-slate-400 block mb-1">
                            Qahramon (Tank) tanlang:
                          </span>
                          <div className="grid grid-cols-2 sm:grid-cols-3 gap-1">
                            {PRO_TANKS.map((pt) => {
                              const active = (tuning.model || 't90') === pt.id;
                              return (
                                <button
                                  key={pt.id}
                                  type="button"
                                  onClick={() => handleSelectProTank(pt)}
                                  className={`rounded border px-1.5 py-1 text-left cursor-pointer ${
                                    active
                                      ? 'border-amber-400 bg-amber-500/20 text-white'
                                      : 'border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-700'
                                  }`}
                                >
                                  <div className="text-[10px] font-bold truncate">{pt.name}</div>
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-1.5">
                          {(['blue', 'red'] as const).map((tid) => (
                            <button
                              key={tid}
                              type="button"
                              onClick={() => handleFactionSelect(tid)}
                              className={`rounded border py-1 text-[10px] font-bold cursor-pointer ${
                                selectedFaction === tid
                                  ? tid === 'blue'
                                    ? 'border-sky-400 bg-sky-500/20 text-sky-300'
                                    : 'border-rose-400 bg-rose-500/20 text-rose-300'
                                  : 'border-slate-700 bg-slate-950 text-slate-400'
                              }`}
                            >
                              {tid === 'blue' ? 'YAXSHI (Maxsus)' : 'TERROR (Legion)'}
                            </button>
                          ))}
                        </div>

                        <button
                          type="button"
                          onClick={() => handleCreateRoom(createMode)}
                          className="w-full rounded bg-amber-500 hover:bg-amber-400 py-1.5 text-xs font-bold text-slate-950 cursor-pointer"
                        >
                          {createMode === 'duel'
                            ? '1v1 SERVER YARATISH'
                            : createMode === 'squad2'
                              ? '2v2 GURUH SERVERI YARATISH'
                              : '4v4 GURUH SERVERI YARATISH'}
                        </button>
                      </div>

                      {/* DIRECT ROOM CODE JOIN */}
                      <div className="flex gap-1.5">
                        <input
                          type="text"
                          value={joinCodeInput}
                          onChange={(e) =>
                            setJoinCodeInput(e.target.value.toUpperCase())
                          }
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleJoinRoom();
                          }}
                          maxLength={8}
                          placeholder="Kod bilan so‘rov (AB49XZ)"
                          className="flex-1 rounded border border-slate-700 bg-slate-950 px-2.5 py-1 font-mono-num text-[11px] uppercase text-white focus:border-amber-500 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => handleJoinRoom()}
                          className="rounded border border-amber-500/50 bg-amber-500/15 hover:bg-amber-500/25 px-3 py-1 text-[11px] font-bold text-amber-300 cursor-pointer"
                        >
                          So‘rash
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      {/* ACTIVE SERVER HEADER */}
                      <div className="flex items-center justify-between gap-2 rounded border border-amber-500/40 bg-amber-950/30 px-2.5 py-1.5">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-bold text-white truncate">
                              {roomState.serverName}
                            </span>
                            <span
                              className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[9px] font-bold shrink-0 ${
                                roomState.locked
                                  ? 'bg-rose-500/25 text-rose-300'
                                  : 'bg-emerald-500/25 text-emerald-300'
                              }`}
                            >
                              {roomState.locked ? (
                                <>
                                  <Lock className="w-2.5 h-2.5" /> Bloklangan
                                </>
                              ) : (
                                <>
                                  <Unlock className="w-2.5 h-2.5" /> Ochiq
                                </>
                              )}
                            </span>
                          </div>
                          <span className="font-mono-num text-[11px] font-bold tracking-widest text-amber-400">
                            KOD: {roomState.code}
                          </span>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleCopyCode('code')}
                            className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-slate-900 px-2 py-1 text-[10px] font-semibold text-amber-300 cursor-pointer"
                          >
                            {copiedCode === 'code' ? (
                              <Check className="w-3 h-3" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                            {copiedCode === 'code' ? 'OK' : 'Kod'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCopyCode('link')}
                            className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[10px] font-semibold text-slate-200 cursor-pointer"
                          >
                            {copiedCode === 'link' ? '✓' : 'Havola'}
                          </button>
                        </div>
                      </div>

                      {/* PENDING JOIN REQUESTS LIST FOR HOST */}
                      {isHost && roomState.pendingRequests && roomState.pendingRequests.length > 0 && (
                        <div className="rounded border border-amber-500/60 bg-amber-950/35 p-2 flex flex-col gap-1.5">
                          <span className="text-[10px] font-bold text-amber-300">
                            Kirish so‘rovlari ({roomState.pendingRequests.length})
                          </span>
                          {roomState.pendingRequests.map((req) => {
                            const hName =
                              PRO_TANKS.find((t) => t.id === req.tuning.model)?.name ||
                              req.tuning.model;
                            return (
                              <div
                                key={req.id}
                                className="flex items-center justify-between gap-2 rounded bg-slate-950/80 border border-slate-800 px-2 py-1.5"
                              >
                                <div className="min-w-0">
                                  <div className="text-[11px] font-bold text-white truncate">
                                    {req.name} kirmoqchi
                                  </div>
                                  <div className="text-[9px] text-slate-400 truncate">
                                    {hName} · {req.team === 'red' ? 'TERROR' : 'YAXSHI'}
                                  </div>
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => handleRespondRequest(req.id, true)}
                                    className="inline-flex items-center gap-1 rounded bg-emerald-500 hover:bg-emerald-400 px-2 py-1 text-[10px] font-bold text-slate-950 cursor-pointer"
                                  >
                                    <UserCheck className="w-3 h-3" />
                                    Ha
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleRespondRequest(req.id, false)}
                                    className="inline-flex items-center gap-1 rounded bg-rose-500 hover:bg-rose-400 px-2 py-1 text-[10px] font-bold text-white cursor-pointer"
                                  >
                                    <UserX className="w-3 h-3" />
                                    Yo‘q
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {/* Host Settings */}
                      {isHost && (
                        <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                          <select
                            value={roomState.mode}
                            onChange={(e) =>
                              netRef.current?.updateRoom({
                                mode: e.target.value as MatchMode,
                              })
                            }
                            className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-200"
                          >
                            <option value="duel">1 vs 1</option>
                            <option value="squad2">2 vs 2</option>
                            <option value="squad4">4 vs 4</option>
                          </select>
                          <select
                            value={roomState.mapId}
                            onChange={(e) =>
                              handleMapSelect(e.target.value as ZoneMapId)
                            }
                            className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-slate-200"
                          >
                            {Object.values(ZONE_MAPS).map((zm) => (
                              <option key={zm.id} value={zm.id}>
                                {zm.name}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={() =>
                              netRef.current?.updateRoom({
                                fillBots: !roomState.fillBots,
                              })
                            }
                            className={`rounded border px-2 py-1 font-semibold cursor-pointer ${
                              roomState.fillBots
                                ? 'border-emerald-500/60 bg-emerald-950/50 text-emerald-300'
                                : 'border-slate-700 bg-slate-900 text-slate-400'
                            }`}
                          >
                            Botlar: {roomState.fillBots ? 'Bor' : "Yo'q"}
                          </button>
                        </div>
                      )}

                      {/* Teams Roster: YAXSHILAR vs TERROR */}
                      <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                        {(['blue', 'red'] as const).map((teamId) => {
                          const list = roomState.members.filter(
                            (m) => m.team === teamId && !m.isBot,
                          );
                          return (
                            <div
                              key={teamId}
                              className={`rounded border p-2 ${
                                teamId === 'blue'
                                  ? 'border-sky-500/35 bg-sky-950/25'
                                  : 'border-rose-500/35 bg-rose-950/25'
                              }`}
                            >
                              <div className="flex items-center justify-between mb-1">
                                <span
                                  className={`font-bold text-[10px] ${
                                    teamId === 'blue'
                                      ? 'text-sky-400'
                                      : 'text-rose-400'
                                  }`}
                                >
                                  {teamId === 'blue' ? 'YAXSHILAR' : 'TERROR'}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedFaction(teamId);
                                    engineRef.current?.setFaction(teamId);
                                    netRef.current?.updateRoom({ team: teamId });
                                  }}
                                  className="text-[10px] text-slate-300 underline cursor-pointer"
                                >
                                  O‘tish
                                </button>
                              </div>
                              {list.length === 0 ? (
                                <p className="text-[10px] text-slate-500">
                                  {roomState.fillBots ? 'Bot bilan to‘ladi' : 'Kutilmoqda...'}
                                </p>
                              ) : (
                                list.map((m) => (
                                  <div
                                    key={m.id}
                                    className="truncate text-slate-200 font-medium text-[10px]"
                                  >
                                    {m.name}{' '}
                                    <span className="text-slate-400">
                                      ({PRO_TANKS.find((t) => t.id === m.tuning.model)?.name.split(' ')[0] || 'T90'})
                                    </span>
                                    {m.isHost ? ' ★' : ''}
                                  </div>
                                ))
                              )}
                            </div>
                          );
                        })}
                      </div>

                      {isHost ? (
                        <div className="flex flex-col gap-1">
                          <p className="text-[10px] text-slate-400 text-center">
                            {roomState.mode === 'duel'
                              ? 'Raqib so‘rovini «Ha» bosishingiz bilan 1 ga 1 arena boshlanadi va server bloklanadi.'
                              : 'Guruh to‘lganda yoki pastdagi tugma bosilganda server bloklanadi va jang boshlanadi.'}
                          </p>
                          <button
                            type="button"
                            onClick={() => {
                              tryLockLandscape();
                              netRef.current?.startRoomMatch();
                            }}
                            className="w-full inline-flex items-center justify-center gap-1.5 rounded bg-amber-500 hover:bg-amber-400 py-2 text-xs font-bold text-slate-950 cursor-pointer"
                          >
                            <Lock className="w-3.5 h-3.5" />
                            SERVERNI BLOKLASH VA BOSHLASH
                          </button>
                        </div>
                      ) : (
                        <p className="text-center text-[11px] text-slate-400 py-1">
                          Server egasi jangni boshlashini kuting...
                        </p>
                      )}
                    </>
                  )}
                </div>
              )}

              {/* Right Corner Quick Info */}
              <div className="hidden sm:flex flex-col items-end gap-1.5 self-end">
                <div className="rounded-lg border border-slate-800 bg-[#0f141c]/88 px-3 py-2 text-right">
                  <div className="text-[10px] text-slate-400">
                    {FACTION_INFO[selectedFaction].short} · {ZONE_MAPS[selectedMap].name}
                  </div>
                  <div className="text-xs font-bold text-white mt-0.5">
                    {(
                      PRO_TANKS.find((t) => t.id === (tuning.model || 't90')) ||
                      PRO_TANKS[0]
                    ).name}{' '}
                    · {tuning.gun.toUpperCase()}
                  </div>
                </div>
              </div>
            </div>

            {/* Compact Footer Controls Hint */}
            <div className="pointer-events-auto flex items-center justify-between text-[10px] text-slate-400 px-1">
              <span>
                WASD: Yurish · Sichqoncha: Otish · V: Ko‘rish · Q: Tutun · Shift: Tezlanish · E: EMP · ESC: 50 ta kod
              </span>
              <span>{autoRotated ? 'Avto-gorizontal rejim faol' : ''}</span>
            </div>
          </div>
        )}

        {/* ==================== HOST JOIN REQUEST POPUP (HA / YO'Q) ==================== */}
        {(() => {
          const activeReq =
            isHost && roomState && !roomState.locked && roomState.pendingRequests?.length
              ? {
                  code: roomState.code,
                  serverName: roomState.serverName,
                  mode: roomState.mode,
                  request: roomState.pendingRequests[0],
                }
              : incomingAlert;
          if (!activeReq || hud.phase === 'playing') return null;
          const hero =
            PRO_TANKS.find((t) => t.id === activeReq.request.tuning.model)?.name ||
            activeReq.request.tuning.model;
          const isDuel = activeReq.mode === 'duel';
          return (
            <div className="absolute inset-0 z-40 flex items-center justify-center bg-slate-950/70 p-3">
              <div className="max-w-sm w-full rounded-xl border-2 border-amber-400 bg-[#0f141c] p-4 shadow-2xl">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-amber-400">
                    Kirish so‘rovi · {isDuel ? '1 vs 1 Arena' : activeReq.mode === 'squad2' ? '2 vs 2 Guruh' : '4 vs 4 Guruh'}
                  </span>
                  <span className="font-mono-num text-[10px] text-slate-400">
                    #{activeReq.code}
                  </span>
                </div>

                <h3 className="font-display text-lg font-bold text-white mt-1.5">
                  <span className="text-amber-300">{activeReq.request.name}</span> kirmoqchi!
                </h3>

                <div className="mt-2 rounded border border-slate-800 bg-slate-900/90 p-2.5 text-[11px] flex flex-col gap-1">
                  <div className="flex justify-between">
                    <span className="text-slate-400">Server:</span>
                    <span className="font-semibold text-white">{activeReq.serverName}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Qahramon (Tank):</span>
                    <span className="font-semibold text-amber-300">{hero}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Tomon:</span>
                    <span
                      className={`font-bold ${
                        activeReq.request.team === 'red' ? 'text-rose-400' : 'text-sky-400'
                      }`}
                    >
                      {activeReq.request.team === 'red' ? 'TERROR' : 'YAXSHI'}
                    </span>
                  </div>
                </div>

                <p className="mt-2 text-[10px] text-slate-400">
                  {isDuel
                    ? '«HA» bossangiz ikkovingiz darhol 1 ga 1 arenaga tushasiz va server bloklanadi.'
                    : '«HA» bossangiz guruhga qo‘shiladi. Guruh to‘lganda server avtomatik bloklanadi.'}
                </p>

                <div className="mt-3 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      tryLockLandscape();
                      handleRespondRequest(activeReq.request.id, true);
                    }}
                    className="inline-flex items-center justify-center gap-1.5 rounded bg-emerald-500 hover:bg-emerald-400 py-2 text-xs font-bold text-slate-950 cursor-pointer"
                  >
                    <UserCheck className="w-4 h-4" />
                    HA (Arenaga)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRespondRequest(activeReq.request.id, false)}
                    className="inline-flex items-center justify-center gap-1.5 rounded bg-rose-500 hover:bg-rose-400 py-2 text-xs font-bold text-white cursor-pointer"
                  >
                    <UserX className="w-4 h-4" />
                    YO‘Q (Rad etish)
                  </button>
                </div>
              </div>
            </div>
          );
        })()}

        {/* ==================== 1ST-PERSON COMMANDER / SNIPER OPTIC OVERLAY ==================== */}
        {!isInMenuOrLobby && hud.cameraMode === 'commander' && hud.phase === 'playing' && (
          <div className="pointer-events-none absolute inset-0 z-[5] flex items-center justify-center">
            <svg
              viewBox="0 0 320 200"
              className="w-72 h-44 sm:w-[440px] sm:h-[260px] opacity-90"
            >
              {/* Outer vignette brackets */}
              <path
                d="M 24 44 L 24 24 L 44 24 M 276 24 L 296 24 L 296 44 M 24 156 L 24 176 L 44 176 M 276 176 L 296 176 L 296 156"
                fill="none"
                stroke="#f59e0b"
                strokeWidth="1.4"
              />
              {/* Ballistic crosshair hairlines */}
              <line x1="90" y1="100" x2="148" y2="100" stroke="#f59e0b" strokeWidth="1" />
              <line x1="172" y1="100" x2="230" y2="100" stroke="#f59e0b" strokeWidth="1" />
              <line x1="160" y1="44" x2="160" y2="88" stroke="#f59e0b" strokeWidth="1" />
              <line x1="160" y1="112" x2="160" y2="166" stroke="#f59e0b" strokeWidth="1" />
              {/* Drop compensation stadia ticks */}
              <line x1="152" y1="120" x2="168" y2="120" stroke="#fbbf24" strokeWidth="0.9" />
              <line x1="155" y1="134" x2="165" y2="134" stroke="#fbbf24" strokeWidth="0.9" />
              <line x1="157" y1="148" x2="163" y2="148" stroke="#fbbf24" strokeWidth="0.9" />
              {/* Center chevron & ring */}
              <circle cx="160" cy="100" r="14" fill="none" stroke="#38bdf8" strokeWidth="0.9" strokeOpacity="0.7" />
              <polygon points="160,96 155,103 165,103" fill="none" stroke="#ef4444" strokeWidth="1.2" />
            </svg>
            <div className="absolute bottom-28 sm:bottom-32 flex items-center gap-3 rounded border border-amber-500/35 bg-[#0b1018]/85 px-2.5 py-0.5 text-[10px] font-mono-num text-amber-300">
              <span>MASOFA: {hud.aimDistance}m</span>
              <span>·</span>
              <span>
                O‘QLASH:{' '}
                {hud.reloadProgress >= 0.99 ? 'TAYYOR' : `${Math.round(hud.reloadProgress * 100)}%`}
              </span>
              <span>·</span>
              <span className="text-slate-300">[V] Ko‘rish</span>
            </div>
          </div>
        )}

        {/* ==================== PUBG IN-MATCH HUD ==================== */}
        {!isInMenuOrLobby && (
          <div className="pointer-events-none absolute inset-0 z-10 flex flex-col justify-between p-2 sm:p-3.5">
            {/* TOP BAR: Score/Alive (Left) · Compass (Center) · Minimap & Kill Feed (Right) */}
            <div className="flex items-start justify-between gap-2">
              {/* Top-Left Compact Status */}
              <div className="pointer-events-auto flex flex-col gap-1">
                <div className="rounded border border-slate-800 bg-[#0b1018]/90 px-2.5 py-1.5 shadow">
                  {hud.mode === 'solo' ? (
                    <div className="flex items-center gap-2.5 text-[11px]">
                      <span
                        className={`font-bold ${
                          hud.myTeam === 'red' ? 'text-rose-400' : 'text-sky-400'
                        }`}
                      >
                        {FACTION_INFO[hud.myTeam].short}
                      </span>
                      <span className="text-slate-500">·</span>
                      <span className="font-bold text-amber-400">
                        To'lqin {hud.wave}
                      </span>
                      <span className="text-slate-500">·</span>
                      <span className="font-mono-num text-white font-bold">
                        {hud.score.toLocaleString()}
                      </span>
                      <span className="text-slate-500">·</span>
                      <span className="font-mono-num text-rose-400 font-semibold">
                        Tirik: {hud.aliveCount}
                      </span>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 text-[11px] font-mono-num font-bold">
                      <span className="text-sky-400">YAXSHI {hud.blueScore}</span>
                      <span className="text-slate-500">:</span>
                      <span className="text-rose-400">{hud.redScore} TERROR</span>
                      <span className="text-[10px] text-slate-400 font-normal">
                        /{hud.targetScore}
                      </span>
                    </div>
                  )}
                </div>

                {/* Zone Timer Badge */}
                <div
                  className={`rounded border px-2 py-0.5 text-[10px] font-mono-num flex items-center gap-1.5 ${
                    hud.outsideZone
                      ? 'border-rose-500 bg-rose-950/90 text-rose-200 font-bold'
                      : 'border-slate-800 bg-[#0b1018]/85 text-sky-300'
                  }`}
                >
                  <MapPin className="w-3 h-3" />
                  {hud.outsideZone
                    ? 'ZONA TASHQARISI!'
                    : `Zona: ${hud.zoneTimer}s`}
                  {hud.mode === 'solo' && (
                    <span className="text-amber-400 ml-1">
                      · {hud.credits} ⚡
                    </span>
                  )}
                </div>
              </div>

              {/* Top-Center PUBG Compass & Boss/Announcement */}
              <div className="flex flex-col items-center gap-1 max-w-xs w-full">
                <div className="rounded border border-slate-800 bg-[#0b1018]/88 px-3 py-1 flex items-center gap-3 text-[11px] font-mono-num text-slate-200 shadow">
                  <span className="text-slate-500">
                    {((hud.headingDeg - 45 + 360) % 360)}°
                  </span>
                  <span className="font-bold text-amber-400">
                    {compassLabel(hud.headingDeg)} · {hud.headingDeg}°
                  </span>
                  <span className="text-slate-500">
                    {(hud.headingDeg + 45) % 360}°
                  </span>
                </div>

                {hud.bossActive && (
                  <div className="w-48 sm:w-64 rounded border border-rose-500/50 bg-[#0b1018]/92 px-2.5 py-1">
                    <div className="flex justify-between text-[10px] font-bold text-rose-300 mb-0.5">
                      <span>{hud.bossName}</span>
                      <span className="font-mono-num">{hud.bossHp}</span>
                    </div>
                    <div className="h-1.5 w-full bg-slate-800 rounded-sm overflow-hidden">
                      <div
                        className="h-full bg-rose-500"
                        style={{
                          width: `${Math.max(0, (hud.bossHp / hud.bossMaxHp) * 100)}%`,
                        }}
                      />
                    </div>
                  </div>
                )}

                {hud.announcement && (
                  <div className="rounded border border-amber-500/40 bg-[#0b1018]/92 px-3 py-1 text-[11px] font-display font-bold text-amber-300 text-center">
                    {hud.announcement}
                  </div>
                )}
              </div>

              {/* Top-Right Minimap & Compact Kill Feed */}
              <div className="pointer-events-auto flex flex-col items-end gap-1.5">
                <div className="flex items-start gap-1.5">
                  <div className="flex flex-col gap-1">
                    <button
                      type="button"
                      onClick={() => engineRef.current?.cycleCameraMode()}
                      title="Ko'rishni o'zgartirish (V)"
                      className="rounded border border-slate-700 bg-[#0b1018]/90 px-2 py-1 text-[10px] font-semibold text-slate-200 flex items-center gap-1 cursor-pointer"
                    >
                      <Camera className="w-3 h-3 text-amber-400" />
                      {compactUi ? cameraLabel : `V · ${cameraLabel}`}
                    </button>
                    <button
                      type="button"
                      onClick={() => engineRef.current?.toggleAutoAim()}
                      className={`rounded border px-2 py-1 text-[10px] font-semibold flex items-center gap-1 cursor-pointer ${
                        hud.autoAim
                          ? 'border-emerald-500 bg-emerald-950/70 text-emerald-300'
                          : 'border-slate-700 bg-[#0b1018]/90 text-slate-300'
                      }`}
                    >
                      <Crosshair className="w-3 h-3" />
                      {!compactUi && 'Avto'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConsoleVisible(!consoleOpen)}
                      title="Server kod konsoli (ESC)"
                      className="rounded border border-amber-500/50 bg-amber-950/75 hover:bg-amber-900/80 px-2 py-1 text-[10px] font-bold text-amber-300 flex items-center gap-1 cursor-pointer"
                    >
                      <Terminal className="w-3 h-3" />
                      {compactUi ? 'ESC' : 'ESC · Kod'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (hud.mode === 'solo') {
                          engineRef.current?.pauseGame();
                        } else {
                          netRef.current?.leaveRoom();
                          setRoomState(null);
                          engineRef.current?.returnToMenu();
                        }
                      }}
                      className="rounded border border-slate-700 bg-[#0b1018]/90 px-2 py-1 text-[10px] font-semibold text-slate-200 flex items-center gap-1 cursor-pointer"
                    >
                      <Pause className="w-3 h-3" />
                      {!compactUi && (hud.mode === 'solo' ? 'Pauza' : 'Chiqish')}
                    </button>
                  </div>

                  <PubgMinimap
                    mapId={hud.mapId}
                    zoneRadius={hud.zoneRadius}
                    targetZoneRadius={hud.targetZoneRadius}
                    zoneCenterX={hud.zoneCenterX}
                    zoneCenterZ={hud.zoneCenterZ}
                    actors={hud.radarActors}
                    compact={compactUi}
                  />
                </div>

                {/* Compact Kill Feed */}
                {hud.killFeed.length > 0 && (
                  <div className="flex flex-col items-end gap-0.5 max-w-[200px]">
                    {hud.killFeed.slice(0, 3).map((kf) => (
                      <div
                        key={kf.id}
                        className="rounded bg-[#0b1018]/85 border border-slate-800 px-2 py-0.5 text-[10px] text-slate-200 truncate max-w-full"
                      >
                        <span
                          className={
                            kf.killerTeam === 'red'
                              ? 'text-rose-400 font-semibold'
                              : 'text-sky-400 font-semibold'
                          }
                        >
                          {kf.killer}
                        </span>{' '}
                        <span className="text-amber-400">[{kf.weapon}]</span>{' '}
                        <span className="text-slate-300">{kf.victim}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* BOTTOM AREA: Touch Controls + Compact Vital/Ability Bar */}
            <div className="flex items-end justify-between gap-2">
              {/* Left Touch Joystick */}
              {touchMode && hud.phase === 'playing' ? (
                <div
                  ref={joyRef}
                  onPointerDown={(e) => {
                    e.currentTarget.setPointerCapture(e.pointerId);
                    handleJoyPointer(e);
                  }}
                  onPointerMove={(e) => {
                    if (e.buttons > 0) handleJoyPointer(e);
                  }}
                  onPointerUp={resetJoy}
                  onPointerCancel={resetJoy}
                  className="pointer-events-auto relative w-22 h-22 sm:w-24 sm:h-24 rounded-full border border-amber-500/40 bg-[#0b1018]/75 flex items-center justify-center touch-none shrink-0"
                >
                  <div
                    className="w-8 h-8 rounded-full bg-amber-400/90 shadow"
                    style={{
                      transform: `translate(${joyOffset.x}px, ${joyOffset.y}px)`,
                    }}
                  />
                </div>
              ) : (
                <div className="w-8" />
              )}

              {/* Bottom-Center Compact PUBG Health, Shield & Ability Buttons */}
              <div className="pointer-events-auto flex flex-col items-center gap-1.5 mx-auto">
                {/* Small Compact Ability Buttons */}
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => engineRef.current?.triggerDash()}
                    disabled={hud.dashCooldown < 0.99}
                    className="relative overflow-hidden rounded border border-slate-700 bg-[#0b1018]/92 px-2 py-1 text-[10px] font-semibold text-white disabled:opacity-55 cursor-pointer flex items-center gap-1"
                  >
                    <span
                      className="absolute inset-0 bg-amber-500/25 origin-left"
                      style={{ transform: `scaleX(${hud.dashCooldown})` }}
                    />
                    <Zap className="relative w-3 h-3 text-amber-400" />
                    <span className="relative">Dash</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => engineRef.current?.triggerSmoke()}
                    disabled={hud.smokeCooldown < 0.99}
                    className="relative overflow-hidden rounded border border-slate-700 bg-[#0b1018]/92 px-2 py-1 text-[10px] font-semibold text-white disabled:opacity-55 cursor-pointer flex items-center gap-1"
                  >
                    <span
                      className="absolute inset-0 bg-slate-400/25 origin-left"
                      style={{ transform: `scaleX(${hud.smokeCooldown})` }}
                    />
                    <CloudFog className="relative w-3 h-3 text-slate-300" />
                    <span className="relative">Tutun (Q)</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => engineRef.current?.triggerShockwave()}
                    disabled={hud.shockwaveCooldown < 0.99}
                    className="relative overflow-hidden rounded border border-slate-700 bg-[#0b1018]/92 px-2 py-1 text-[10px] font-semibold text-white disabled:opacity-55 cursor-pointer flex items-center gap-1"
                  >
                    <span
                      className="absolute inset-0 bg-rose-500/25 origin-left"
                      style={{ transform: `scaleX(${hud.shockwaveCooldown})` }}
                    />
                    <Flame className="relative w-3 h-3 text-rose-400" />
                    <span className="relative">EMP (E)</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => engineRef.current?.toggleMute()}
                    className="rounded border border-slate-700 bg-[#0b1018]/92 p-1 text-slate-200 cursor-pointer"
                    aria-label="Ovoz"
                  >
                    {hud.muted ? (
                      <VolumeX className="w-3 h-3 text-rose-400" />
                    ) : (
                      <Volume2 className="w-3 h-3" />
                    )}
                  </button>
                </div>

                {/* Compact PUBG Vital Bars */}
                <div className="w-48 sm:w-64 rounded border border-slate-800 bg-[#0b1018]/92 px-2.5 py-1.5 shadow">
                  <div className="flex items-center justify-between text-[10px] mb-1">
                    <span className="text-slate-300 font-semibold flex items-center gap-1">
                      <Shield className="w-2.5 h-2.5 text-sky-400" />
                      Qalqon <span className="font-mono-num text-sky-400">{hud.shield}</span>
                    </span>
                    <span className="font-mono-num text-slate-200 font-bold">
                      HP {hud.hp}/{hud.maxHp}
                    </span>
                  </div>
                  <div className="h-1 w-full bg-slate-800 rounded-sm overflow-hidden mb-1">
                    <div
                      className="h-full bg-sky-400 transition-all duration-100"
                      style={{ width: `${shieldPct}%` }}
                    />
                  </div>
                  <div className="h-2 w-full bg-slate-800 rounded-sm overflow-hidden">
                    <div
                      className={`h-full transition-all duration-100 ${
                        hpPct < 30 ? 'bg-rose-500' : 'bg-emerald-500'
                      }`}
                      style={{ width: `${hpPct}%` }}
                    />
                  </div>
                </div>
              </div>

              {/* Right Small Compact Fire Button for Touch */}
              {touchMode && hud.phase === 'playing' ? (
                <button
                  type="button"
                  onPointerDown={() => engineRef.current?.setVirtualFire(true)}
                  onPointerUp={() => engineRef.current?.setVirtualFire(false)}
                  onPointerCancel={() => engineRef.current?.setVirtualFire(false)}
                  onPointerLeave={() => engineRef.current?.setVirtualFire(false)}
                  className="pointer-events-auto w-16 h-16 sm:w-20 sm:h-20 rounded-full border-2 border-amber-400 bg-amber-500/90 active:scale-95 text-slate-950 font-display font-bold text-xs shadow-lg touch-none shrink-0"
                >
                  OTISH
                </button>
              ) : (
                <div className="w-8" />
              )}
            </div>
          </div>
        )}

        {/* ==================== SOLO UPGRADE SHOP ==================== */}
        {hud.phase === 'upgrade' && (
          <div className="absolute inset-0 z-30 flex items-center justify-center p-3 bg-slate-950/75">
            <div className="max-w-lg w-full rounded-xl border border-amber-500/30 bg-[#0f141c]/95 p-4 shadow-2xl">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-[11px] font-semibold text-emerald-400">
                    {hud.wave}-to'lqin yakunlandi
                  </p>
                  <h2 className="font-display text-lg font-bold text-white">
                    Tankni Kuchaytirish
                  </h2>
                </div>
                <div className="text-right">
                  <span className="text-[10px] text-slate-400 block">
                    Energiya
                  </span>
                  <span className="font-mono-num text-base font-bold text-amber-400">
                    {hud.credits}
                  </span>
                </div>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-2">
                {UPGRADE_OPTIONS.map((opt) => {
                  const lvl = hud.upgrades[opt.key];
                  const isMax = lvl >= opt.maxLevel;
                  const cost = getCost(opt.key);
                  const canAfford = !isMax && hud.credits >= cost;

                  return (
                    <div
                      key={opt.key}
                      className="rounded border border-slate-800 bg-slate-900/90 p-2.5 flex flex-col justify-between"
                    >
                      <div>
                        <div className="flex justify-between text-xs font-bold text-white">
                          <span>{opt.title}</span>
                          <span className="font-mono-num text-amber-400">
                            {lvl}/{opt.maxLevel}
                          </span>
                        </div>
                        <p className="text-[10px] text-slate-400 mt-1 leading-snug">
                          {opt.description}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={!canAfford}
                        onClick={() => engineRef.current?.buyUpgrade(opt.key)}
                        className="mt-2 w-full rounded bg-amber-500 py-1 text-[11px] font-bold text-slate-950 hover:bg-amber-400 disabled:bg-slate-800 disabled:text-slate-500 cursor-pointer"
                      >
                        {isMax ? 'Maksimal' : `${cost} ⚡ Kuchaytirish`}
                      </button>
                    </div>
                  );
                })}
              </div>

              <div className="mt-3 flex justify-end">
                <button
                  type="button"
                  onClick={() => engineRef.current?.continueNextWave()}
                  className="inline-flex items-center gap-1.5 rounded bg-emerald-500 hover:bg-emerald-400 px-4 py-1.5 text-xs font-bold text-slate-950 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  {hud.wave + 1}-to'lqinga o'tish
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ==================== PAUSE MODAL ==================== */}
        {hud.phase === 'paused' && (
          <div className="absolute inset-0 z-30 flex items-center justify-center p-4 bg-slate-950/75">
            <div className="max-w-xs w-full rounded-xl border border-slate-800 bg-[#0f141c]/95 p-5 text-center shadow-2xl">
              <h2 className="font-display text-lg font-bold text-white">
                Pauza
              </h2>
              <div className="mt-4 flex flex-col gap-2">
                <button
                  type="button"
                  onClick={() => engineRef.current?.resumeGame()}
                  className="w-full rounded bg-amber-500 py-2 text-xs font-bold text-slate-950 cursor-pointer"
                >
                  Davom etish
                </button>
                <button
                  type="button"
                  onClick={() => engineRef.current?.startSoloGame()}
                  className="w-full rounded border border-slate-700 bg-slate-900 py-2 text-xs font-semibold text-white cursor-pointer"
                >
                  Qaytadan boshlash
                </button>
                <button
                  type="button"
                  onClick={() => engineRef.current?.returnToMenu()}
                  className="w-full rounded border border-slate-800 py-2 text-xs text-slate-400 hover:text-white cursor-pointer"
                >
                  Lobbiga qaytish
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ==================== GAME OVER / VICTORY MODAL ==================== */}
        {hud.phase === 'gameover' && (
          <div className="absolute inset-0 z-30 flex items-center justify-center p-4 bg-slate-950/80">
            <div className="max-w-sm w-full rounded-xl border border-amber-500/35 bg-[#0f141c]/95 p-5 text-center shadow-2xl">
              {hud.mode === 'solo' ? (
                <>
                  <h2 className="font-display text-2xl font-bold text-rose-400">
                    Jang Yakunlandi
                  </h2>
                  <p className="mt-1 text-xs text-slate-300">
                    {hud.wave}-to'lqin · {hud.kills} ta tank yo'q qilindi
                  </p>
                  <div className="mt-3 grid grid-cols-2 gap-2 rounded border border-slate-800 bg-slate-900 p-2.5">
                    <div>
                      <span className="text-[10px] text-slate-400 block">
                        Ball
                      </span>
                      <span className="font-mono-num text-base font-bold text-white">
                        {hud.score.toLocaleString()}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-400 block">
                        Rekord
                      </span>
                      <span className="font-mono-num text-base font-bold text-amber-400">
                        {hud.highScore.toLocaleString()}
                      </span>
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <p className="text-[11px] font-bold text-amber-400">
                    G'OLIB GURUH / TANK #1
                  </p>
                  <h2 className="font-display text-2xl font-bold text-white mt-0.5">
                    {hud.matchWinner || "G'alaba!"}
                  </h2>
                  <div className="mt-3 flex items-center justify-center gap-4 rounded border border-slate-800 bg-slate-900 p-2.5 font-mono-num text-base font-bold">
                    <span className="text-sky-400">YAXSHI: {hud.blueScore}</span>
                    <span className="text-slate-500">-</span>
                    <span className="text-rose-400">TERROR: {hud.redScore}</span>
                  </div>
                </>
              )}

              <div className="mt-4 flex gap-2">
                {hud.mode === 'solo' ? (
                  <button
                    type="button"
                    onClick={() => engineRef.current?.startSoloGame()}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 rounded bg-amber-500 py-2 text-xs font-bold text-slate-950 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Qayta o'ynash
                  </button>
                ) : (
                  isHost && (
                    <button
                      type="button"
                      onClick={() => netRef.current?.startRoomMatch()}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 rounded bg-amber-500 py-2 text-xs font-bold text-slate-950 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Yana jang
                    </button>
                  )
                )}
                <button
                  type="button"
                  onClick={() => {
                    engineRef.current?.returnToMenu();
                    if (roomState) setLobbyTab('room');
                  }}
                  className="flex-1 rounded border border-slate-700 bg-slate-900 py-2 text-xs font-semibold text-white cursor-pointer"
                >
                  Lobbi
                </button>
              </div>
            </div>
          </div>
        )}
        {/* ==================== ESC SERVER CODE CONSOLE (50 UNIQUE CODES) ==================== */}
        {consoleOpen && (
          <div
            className="absolute inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-2 sm:p-4"
            onClick={(e) => {
              if (e.target === e.currentTarget) setConsoleVisible(false);
            }}
          >
            <div className="w-full max-w-3xl max-h-full flex flex-col rounded-xl border border-amber-500/50 bg-[#0f141c] shadow-2xl overflow-hidden">
              {/* Console Header */}
              <div className="flex items-center justify-between gap-2 border-b border-slate-800 bg-slate-950/90 px-3 sm:px-4 py-2.5">
                <div className="flex items-center gap-2 min-w-0">
                  <Terminal className="w-4 h-4 text-amber-400 shrink-0" />
                  <h2 className="font-display text-xs sm:text-sm font-bold text-white truncate">
                    Server Kod Konsoli ({SERVER_CODES.length} ta kod)
                  </h2>
                  <span className="hidden sm:inline font-mono-num text-[10px] rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-slate-300">
                    ESC
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setConsoleVisible(false)}
                  className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 hover:bg-slate-800 px-2 py-1 text-[11px] font-semibold text-slate-200 cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                  Yopish
                </button>
              </div>

              {/* Code Input Bar */}
              <div className="p-2.5 sm:p-3 border-b border-slate-800 bg-[#0b1018]">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    runServerCode(consoleInput);
                  }}
                  className="flex items-center gap-2"
                >
                  <div className="relative flex-1">
                    <span className="absolute left-2.5 top-1/2 -translate-y-1/2 font-mono-num text-xs font-bold text-amber-400">
                      &gt;_
                    </span>
                    <input
                      ref={consoleInputRef}
                      type="text"
                      value={consoleInput}
                      onChange={(e) => setConsoleInput(e.target.value.toUpperCase())}
                      onKeyDown={handleConsoleKeyDown}
                      placeholder="Server kodini kiriting (masalan: GODMODE, FULLHP, TURBO, T90PRO)..."
                      autoComplete="off"
                      spellCheck={false}
                      className="w-full rounded border border-amber-500/40 bg-slate-950 pl-9 pr-3 py-2 font-mono-num text-xs sm:text-sm font-bold text-amber-200 placeholder:font-normal placeholder:text-slate-500 focus:border-amber-400 focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    className="rounded bg-amber-500 hover:bg-amber-400 active:scale-[0.98] px-3 sm:px-4 py-2 text-xs font-bold text-slate-950 cursor-pointer shrink-0"
                  >
                    Qo‘llash
                  </button>
                </form>

                {/* Console Output Log */}
                {consoleLogs.length > 0 && (
                  <div className="mt-2 max-h-20 overflow-y-auto rounded border border-slate-800 bg-slate-950/90 px-2.5 py-1.5 flex flex-col gap-1">
                    {consoleLogs.slice(0, 6).map((log) => (
                      <div
                        key={log.id}
                        className={`flex items-start gap-2 text-[11px] font-mono-num ${
                          log.ok ? 'text-emerald-300' : 'text-rose-300'
                        }`}
                      >
                        <span className="font-bold shrink-0">[{log.code}]</span>
                        <span className="font-sans text-slate-200">{log.message}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Search & Category Tabs */}
              <div className="flex flex-col sm:flex-row sm:items-center gap-2 border-b border-slate-800 bg-slate-900/70 px-2.5 sm:px-3 py-2">
                <div className="relative sm:w-52 shrink-0">
                  <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400" />
                  <input
                    type="text"
                    value={consoleSearch}
                    onChange={(e) => setConsoleSearch(e.target.value)}
                    placeholder="Kod yoki nom qidirish..."
                    className="w-full rounded border border-slate-700 bg-slate-950 pl-7 pr-2 py-1 text-[11px] text-white placeholder:text-slate-500 focus:border-amber-500 focus:outline-none"
                  />
                </div>
                <div className="flex items-center gap-1 overflow-x-auto pb-0.5 sm:pb-0">
                  {SERVER_CODE_CATEGORIES.map((cat) => {
                    const count =
                      cat === 'Barchasi'
                        ? SERVER_CODES.length
                        : SERVER_CODES.filter((c) => c.category === cat).length;
                    const active = consoleCategory === cat;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setConsoleCategory(cat)}
                        className={`rounded border px-2 py-1 text-[10px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                          active
                            ? 'border-amber-500 bg-amber-500 text-slate-950 font-bold'
                            : 'border-slate-700 bg-slate-950 text-slate-300 hover:border-slate-600'
                        }`}
                      >
                        {cat} ({count})
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Clickable Grid of All 50 Server Codes */}
              <div className="flex-1 overflow-y-auto p-2.5 sm:p-3 bg-[#0c1118]">
                {filteredServerCodes.length === 0 ? (
                  <div className="py-8 text-center text-xs text-slate-400">
                    Qidiruv bo‘yicha kod topilmadi.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {filteredServerCodes.map((entry) => (
                      <button
                        key={entry.id}
                        type="button"
                        onClick={() => runServerCode(entry.code)}
                        className="group flex items-start justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900/90 hover:border-amber-500/70 hover:bg-slate-800/90 px-2.5 py-2 text-left transition-colors cursor-pointer"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono-num text-[9px] text-slate-500">
                              #{entry.id}
                            </span>
                            <span className="font-mono-num text-xs font-bold text-amber-400 group-hover:text-amber-300">
                              {entry.code}
                            </span>
                            <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[9px] font-semibold text-slate-300">
                              {entry.category}
                            </span>
                          </div>
                          <div className="text-[11px] font-semibold text-white mt-0.5 truncate">
                            {entry.title}
                          </div>
                          <div className="text-[10px] text-slate-400 leading-snug">
                            {entry.description}
                          </div>
                        </div>
                        <span className="mt-1 shrink-0 rounded border border-amber-500/30 bg-amber-500/10 group-hover:bg-amber-500 group-hover:text-slate-950 px-1.5 py-0.5 text-[9px] font-bold text-amber-300 transition-colors">
                          Ishlat
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Footer Hint */}
              <div className="flex items-center justify-between gap-2 border-t border-slate-800 bg-slate-950/90 px-3 py-1.5 text-[10px] text-slate-400">
                <span>
                  Bosish orqali darhol ishga tushadi · ↑↓: Oldingi kodlar · Enter: Qo‘llash
                </span>
                <span className="font-mono-num text-amber-400/90">
                  {filteredServerCodes.length} / {SERVER_CODES.length}
                </span>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
