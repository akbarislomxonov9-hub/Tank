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
  MapPin,
  Pause,
  Play,
  RotateCcw,
  Shield,
  Trash2,
  Users,
  Volume2,
  VolumeX,
  Wrench,
  Zap,
} from 'lucide-react';
import { PubgMinimap } from './components/PubgMinimap';
import { ArenaGameEngine } from './game/engine';
import { MultiplayerClient, TransportKind } from './game/network';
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

  // Room Code Multiplayer States
  const [netConnected, setNetConnected] = useState(false);
  const [netTransport, setNetTransport] = useState<TransportKind>('ws');
  const [myClientId, setMyClientId] = useState('');
  const [roomState, setRoomState] = useState<RoomState | null>(null);
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [roomError, setRoomError] = useState('');
  const [copiedCode, setCopiedCode] = useState<'none' | 'code' | 'link'>('none');

  // Mobile Auto-Rotate & Compact Controls
  const [isMobileDevice, setIsMobileDevice] = useState(false);
  const [isPortrait, setIsPortrait] = useState(false);
  const [touchMode, setTouchMode] = useState(false);
  const [joyOffset, setJoyOffset] = useState({ x: 0, y: 0 });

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
      onRoomJoined: (room) => {
        setRoomError('');
        setRoomState(room);
        setSelectedMap(room.mapId);
        engine.setMap(room.mapId);
        setLobbyTab('room');
      },
      onRoomState: (room) => {
        setRoomState(room);
        setSelectedMap(room.mapId);
        engine.setMap(room.mapId);
      },
      onRoomError: (msg) => setRoomError(msg),
      onMatchStarted: (data) => {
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

  const handleCreateRoom = (mode: MatchMode) => {
    if (mode === 'solo') return;
    setRoomError('');
    netRef.current?.createRoom(playerName, mode, selectedMap, tuning, selectedFaction);
  };

  const handleJoinRoom = () => {
    const code = joinCodeInput.trim().toUpperCase();
    if (code.length < 4) {
      setRoomError('Kamida 4 ta belgili xona kodini kiriting.');
      return;
    }
    setRoomError('');
    netRef.current?.joinRoom(code, playerName, tuning, selectedFaction);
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
                      { id: 'room', label: 'Xona kodi' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setLobbyTab(tab.id)}
                      className={`px-2.5 py-1 rounded text-[11px] sm:text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                        lobbyTab === tab.id
                          ? 'bg-amber-500 text-slate-950 font-bold'
                          : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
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
                        : 'XONA KODI YARATISH'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setLobbyTab('room')}
                      className="w-full rounded border border-slate-700 bg-slate-900 hover:bg-slate-800 py-1.5 text-[11px] font-semibold text-amber-300 cursor-pointer"
                    >
                      Xona kodi orqali kirish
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

              {/* TAB 3: XONA KODI MULTIPLAYER (1v1 & SQUAD · YAXSHI vs TERROR) */}
              {lobbyTab === 'room' && (
                <div className="pointer-events-auto w-80 sm:w-96 max-h-full overflow-y-auto rounded-lg border border-slate-800 bg-[#0f141c]/92 p-3 shadow-xl flex flex-col gap-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-amber-400 flex items-center gap-1.5">
                      <Users className="w-3.5 h-3.5" />
                      Xona kodi (
                      {!netConnected
                        ? 'Ulanmoqda...'
                        : netTransport === 'vercel-relay'
                          ? 'Vercel Onlayn · P2P'
                          : netTransport === 'local-p2p'
                            ? 'Mahalliy P2P'
                            : 'WebSocket Onlayn'}
                      )
                    </span>
                    {roomState && (
                      <button
                        type="button"
                        onClick={() => {
                          netRef.current?.leaveRoom();
                          setRoomState(null);
                        }}
                        className="text-[11px] text-rose-400 hover:text-rose-300 cursor-pointer"
                      >
                        Chiqish
                      </button>
                    )}
                  </div>

                  {roomError && (
                    <div className="rounded border border-rose-500/40 bg-rose-950/60 px-2.5 py-1.5 text-[11px] text-rose-200">
                      {roomError}
                    </div>
                  )}

                  {!roomState ? (
                    <>
                      {/* Faction Choice for Room Create / Join */}
                      <div className="rounded border border-slate-800 bg-slate-900/80 p-2">
                        <p className="text-[10px] font-semibold text-slate-300 mb-1.5">
                          Qaysi tomonda o‘ynaysiz?
                        </p>
                        <div className="grid grid-cols-2 gap-1.5">
                          {(['blue', 'red'] as const).map((tid) => (
                            <button
                              key={tid}
                              type="button"
                              onClick={() => handleFactionSelect(tid)}
                              className={`rounded border py-1.5 px-2 text-[11px] font-bold cursor-pointer ${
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
                      </div>

                      <div className="rounded border border-slate-800 bg-slate-900/80 p-2.5">
                        <p className="text-[11px] font-semibold text-slate-200 mb-1.5">
                          Xona kodi yaratish
                        </p>
                        <div className="grid grid-cols-3 gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleCreateRoom('duel')}
                            className="rounded bg-amber-500 hover:bg-amber-400 py-1.5 text-[11px] font-bold text-slate-950 cursor-pointer"
                          >
                            1 vs 1
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCreateRoom('squad2')}
                            className="rounded bg-sky-500 hover:bg-sky-400 py-1.5 text-[11px] font-bold text-slate-950 cursor-pointer"
                          >
                            2 vs 2
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCreateRoom('squad4')}
                            className="rounded bg-emerald-500 hover:bg-emerald-400 py-1.5 text-[11px] font-bold text-slate-950 cursor-pointer"
                          >
                            4 vs 4
                          </button>
                        </div>
                      </div>

                      <div className="rounded border border-slate-800 bg-slate-900/80 p-2.5">
                        <p className="text-[11px] font-semibold text-slate-200 mb-1.5">
                          Xona kodi orqali kirish
                        </p>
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
                            placeholder="Xona kodi (AB49XZ)"
                            className="flex-1 rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono-num text-xs uppercase text-white focus:border-amber-500 focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={handleJoinRoom}
                            className="rounded bg-amber-500 hover:bg-amber-400 px-3 py-1.5 text-xs font-bold text-slate-950 cursor-pointer"
                          >
                            Kirish
                          </button>
                        </div>
                      </div>
                    </>
                  ) : (
                    <>
                      {/* Active Room Header & Shareable Xona kodi */}
                      <div className="flex items-center justify-between gap-2 rounded border border-amber-500/40 bg-amber-950/30 px-2.5 py-1.5">
                        <div>
                          <span className="text-[10px] text-amber-200 block">
                            Xona kodi (Do‘stga yuboring)
                          </span>
                          <span className="font-mono-num text-base font-bold tracking-widest text-amber-400">
                            {roomState.code}
                          </span>
                        </div>
                        <div className="flex items-center gap-1">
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
                            {copiedCode === 'code' ? 'Nusxalandi' : 'Kod'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCopyCode('link')}
                            className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[10px] font-semibold text-slate-200 cursor-pointer"
                          >
                            {copiedCode === 'link' ? 'Havola ✓' : 'Havola'}
                          </button>
                        </div>
                      </div>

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
                                  {roomState.fillBots ? 'Bot bilan to‘ladi' : "Bo'sh"}
                                </p>
                              ) : (
                                list.map((m) => (
                                  <div
                                    key={m.id}
                                    className="truncate text-slate-200 font-medium text-[10px]"
                                  >
                                    {m.name} {m.isHost ? '(Host)' : ''}
                                  </div>
                                ))
                              )}
                            </div>
                          );
                        })}
                      </div>

                      {isHost ? (
                        <button
                          type="button"
                          onClick={() => {
                            tryLockLandscape();
                            netRef.current?.startRoomMatch();
                          }}
                          className="w-full rounded bg-amber-500 hover:bg-amber-400 py-2 text-xs font-bold text-slate-950 cursor-pointer"
                        >
                          JANGNI BOSHLASH
                        </button>
                      ) : (
                        <p className="text-center text-[11px] text-slate-400 py-1">
                          Xona egasi jangni boshlashini kuting...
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
                WASD: Yurish · Sichqoncha: Otish · V: Ko‘rish · Q: Tutun · Shift: Tezlanish · E: EMP
              </span>
              <span>{autoRotated ? 'Avto-gorizontal rejim faol' : ''}</span>
            </div>
          </div>
        )}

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
      </div>
    </div>
  );
}
