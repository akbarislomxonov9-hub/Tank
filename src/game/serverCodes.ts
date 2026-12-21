import { CameraMode, CamoId, EnemyKind, GunType, TankModelId, TeamId, ZoneMapId } from './types';

export type ServerCodeCategory =
  | 'Jang'
  | 'Tank'
  | 'Tyuning'
  | 'Dushman'
  | 'Xarita'
  | 'Tizim';

export interface ServerCodeApi {
  toggleGodMode: () => boolean;
  restoreFullHp: () => number;
  restoreFullShield: () => number;
  setDamageMult: (mult: number) => number;
  getDamageMult: () => number;
  setFireRateMult: (mult: number) => number;
  getFireRateMult: () => number;
  toggleTripleShot: () => boolean;
  toggleInfiniteAbilities: () => boolean;
  activateOverdrive: (seconds: number) => void;
  resetCooldowns: () => void;

  setSpeedMult: (mult: number) => number;
  getSpeedMult: () => number;
  setTankScale: (scale: number) => number;
  resetTankMods: () => void;
  switchTankModel: (model: TankModelId) => string;
  cycleSpecialTank: () => string;

  switchGun: (gun: GunType) => string;
  switchCamo: (camo: CamoId) => string;
  cycleStealthCamo: () => string;
  enableAllTuningModules: () => void;
  maxAllUpgrades: () => void;

  spawnCheatEnemy: (kind: EnemyKind) => boolean;
  killAllEnemies: () => number;
  skipToNextWave: () => number;
  detonateAllBarrels: () => number;
  restoreAllBarrels: () => number;
  addCredits: (amount: number) => number;
  spawnLootShower: () => number;

  switchMap: (mapId: ZoneMapId) => string;
  toggleZoneFreeze: () => boolean;
  expandZoneFull: () => void;
  teleportTo: (x: number, z: number, label: string) => void;
  teleportRandomSafe: () => { x: number; z: number };

  setCamera: (mode: CameraMode) => void;
  toggleAutoAim: () => boolean;
  switchFaction: (team: TeamId) => string;
  resetAllServerCodes: () => void;
}

export interface ServerCodeDefinition {
  id: number;
  code: string;
  category: ServerCodeCategory;
  title: string;
  description: string;
  execute: (api: ServerCodeApi) => string;
}

export const SERVER_CODES: ServerCodeDefinition[] = [
  // ==================== 1. JANG VA KUCH (10) ====================
  {
    id: 1,
    code: 'GODMODE',
    category: 'Jang',
    title: 'O‘lmaslik rejimi',
    description: 'Tank zarar olmaydigan rejimni yoqadi yoki o‘chiradi.',
    execute: (api) =>
      api.toggleGodMode()
        ? 'O‘lmaslik rejimi (GODMODE) YOQILDI!'
        : 'O‘lmaslik rejimi O‘CHIRILDI.',
  },
  {
    id: 2,
    code: 'FULLHP',
    category: 'Jang',
    title: 'To‘liq jon',
    description: 'Tank jonini 100% tiklaydi.',
    execute: (api) => {
      const hp = api.restoreFullHp();
      return `Jon to‘liq tiklandi (${hp} HP).`;
    },
  },
  {
    id: 3,
    code: 'MAXSHIELD',
    category: 'Jang',
    title: 'To‘liq qalqon',
    description: 'Energiya qalqonini maksimal darajaga to‘ldiradi.',
    execute: (api) => {
      const sh = api.restoreFullShield();
      return `Qalqon maksimal to‘ldirildi (${sh}).`;
    },
  },
  {
    id: 4,
    code: 'MEGADMG',
    category: 'Jang',
    title: '3x Zarba kuchi',
    description: 'Snaryad zararini 3 barobar oshiradi yoki asl holiga qaytaradi.',
    execute: (api) => {
      const next = api.getDamageMult() === 3 ? 1 : 3;
      api.setDamageMult(next);
      return next === 3 ? 'Zarba kuchi 3x ga oshirildi!' : 'Zarba kuchi oddiy (1x) holatga qaytdi.';
    },
  },
  {
    id: 5,
    code: 'ONESHOT',
    category: 'Jang',
    title: '1 zarbada yo‘q qilish',
    description: 'Zarba kuchini 10x qiladi (yoki bekor qiladi).',
    execute: (api) => {
      const next = api.getDamageMult() === 10 ? 1 : 10;
      api.setDamageMult(next);
      return next === 10 ? 'ONESHOT (10x zarar) YOQILDI!' : 'ONESHOT o‘chirildi.';
    },
  },
  {
    id: 6,
    code: 'RAPIDFIRE',
    category: 'Jang',
    title: '2.5x Tezkor otish',
    description: 'Zambarak o‘q otish tezligini 2.5 barobar oshiradi.',
    execute: (api) => {
      const next = api.getFireRateMult() === 2.5 ? 1 : 2.5;
      api.setFireRateMult(next);
      return next === 2.5 ? 'Tezkor otish (2.5x) YOQILDI!' : 'O‘t ochish tezligi normal (1x).';
    },
  },
  {
    id: 7,
    code: 'TRIPLE',
    category: 'Jang',
    title: 'Uchlik o‘q',
    description: 'Har bir zarbada 3 ta snaryad uchiradi.',
    execute: (api) =>
      api.toggleTripleShot()
        ? 'Uchlik zambarak (TRIPLE SHOT) YOQILDI!'
        : 'Uchlik o‘q O‘CHIRILDI.',
  },
  {
    id: 8,
    code: 'INFINITE',
    category: 'Jang',
    title: 'Cheksiz qobiliyatlar',
    description: 'Dash, Tutun va EMP kutish vaqtini bekor qiladi.',
    execute: (api) =>
      api.toggleInfiniteAbilities()
        ? 'Cheksiz qobiliyatlar (Dash/Tutun/EMP) YOQILDI!'
        : 'Qobiliyat kutish vaqtlari tiklandi.',
  },
  {
    id: 9,
    code: 'OVERDRIVE',
    category: 'Jang',
    title: '30s Overdrive',
    description: '30 soniya davomida kuchaytirilgan tezlik va zarba beradi.',
    execute: (api) => {
      api.activateOverdrive(30);
      return '30 soniyalik OVERDRIVE faollashtirildi!';
    },
  },
  {
    id: 10,
    code: 'RESETCD',
    category: 'Jang',
    title: 'Qobiliyatlarni nolga tushirish',
    description: 'Dash, Tutun va EMP ni darhol tayyor qiladi.',
    execute: (api) => {
      api.resetCooldowns();
      return 'Barcha qobiliyatlar darhol tayyor holatga keltirildi!';
    },
  },

  // ==================== 2. TANK VA TEZLIK (10) ====================
  {
    id: 11,
    code: 'TURBO',
    category: 'Tank',
    title: 'Turbo tezlik (1.8x)',
    description: 'Tank harakat tezligini 1.8x oshiradi.',
    execute: (api) => {
      const next = api.getSpeedMult() === 1.8 ? 1 : 1.8;
      api.setSpeedMult(next);
      return next === 1.8 ? 'TURBO tezlik (1.8x) YOQILDI!' : 'Tezlik normal (1x).';
    },
  },
  {
    id: 12,
    code: 'HYPER',
    category: 'Tank',
    title: 'Giper tezlik (2.8x)',
    description: 'Tankni juda tez (2.8x) harakatlantiradi.',
    execute: (api) => {
      const next = api.getSpeedMult() === 2.8 ? 1 : 2.8;
      api.setSpeedMult(next);
      return next === 2.8 ? 'HYPER tezlik (2.8x) YOQILDI!' : 'Tezlik normal (1x).';
    },
  },
  {
    id: 13,
    code: 'SLOWMO',
    category: 'Tank',
    title: 'Sekin taktika (0.55x)',
    description: 'Nishonni aniq olish uchun tezlikni pasaytiradi.',
    execute: (api) => {
      const next = api.getSpeedMult() === 0.55 ? 1 : 0.55;
      api.setSpeedMult(next);
      return next === 0.55 ? 'Sekin rejim (0.55x) YOQILDI.' : 'Tezlik normal (1x).';
    },
  },
  {
    id: 14,
    code: 'GIANTTANK',
    category: 'Tank',
    title: 'Ulkan Tank (1.55x)',
    description: 'Tank modelini 1.55x kattalashtiradi.',
    execute: (api) => {
      api.setTankScale(1.55);
      return 'Tank o‘lchami ULKAN (1.55x) qilindi!';
    },
  },
  {
    id: 15,
    code: 'MINITANK',
    category: 'Tank',
    title: 'Kichik Tank (0.65x)',
    description: 'Tank modelini ixcham 0.65x o‘lchamga keltiradi.',
    execute: (api) => {
      api.setTankScale(0.65);
      return 'Tank o‘lchami IXCHAM (0.65x) qilindi!';
    },
  },
  {
    id: 16,
    code: 'NORMALTANK',
    category: 'Tank',
    title: 'Asl o‘lcham va tezlik',
    description: 'Tank o‘lchami va tezligini standart (1x) qiladi.',
    execute: (api) => {
      api.resetTankMods();
      return 'Tank o‘lchami va tezligi asl holiga qaytarildi.';
    },
  },
  {
    id: 17,
    code: 'T90PRO',
    category: 'Tank',
    title: 'T-90M Proryv',
    description: 'Tankni T-90M Proryv modeliga almashtiradi.',
    execute: (api) => `Tank almashtirildi: ${api.switchTankModel('t90')}.`,
  },
  {
    id: 18,
    code: 'ABRAMSPRO',
    category: 'Tank',
    title: 'M1A2 Abrams PRO',
    description: 'Tankni og‘ir M1A2 Abrams PRO modeliga almashtiradi.',
    execute: (api) => `Tank almashtirildi: ${api.switchTankModel('abrams')}.`,
  },
  {
    id: 19,
    code: 'LEOPARDPRO',
    category: 'Tank',
    title: 'Leopard 2A7 PRO',
    description: 'Tankni snayper Leopard 2A7 PRO modeliga almashtiradi.',
    execute: (api) => `Tank almashtirildi: ${api.switchTankModel('leopard')}.`,
  },
  {
    id: 20,
    code: 'K2TERM',
    category: 'Tank',
    title: 'K2 / Terminator',
    description: 'K2 Black Panther va BMPT Terminator orasida almashtiradi.',
    execute: (api) => `Maxsus tank tanlandi: ${api.cycleSpecialTank()}.`,
  },

  // ==================== 3. QUROL, BO'YOQ VA TYUNING (8) ====================
  {
    id: 21,
    code: 'GUN120',
    category: 'Tyuning',
    title: '120mm Zambarak',
    description: 'Standart muvozanatli 120mm zambarakni o‘rnatadi.',
    execute: (api) => `Qurol o‘rnatildi: ${api.switchGun('smooth120')}.`,
  },
  {
    id: 22,
    code: 'GUN152',
    category: 'Tyuning',
    title: '152mm Siege Zambarak',
    description: 'Kuchli og‘ir 152mm zambarakni o‘rnatadi.',
    execute: (api) => `Qurol o‘rnatildi: ${api.switchGun('siege152')}.`,
  },
  {
    id: 23,
    code: 'GUNTWIN',
    category: 'Tyuning',
    title: '40mm Qo‘shaloq Avto',
    description: 'Tezkor qo‘shaloq 40mm avto-zambarakni o‘rnatadi.',
    execute: (api) => `Qurol o‘rnatildi: ${api.switchGun('twin40')}.`,
  },
  {
    id: 24,
    code: 'CAMOGOLD',
    category: 'Tyuning',
    title: 'Oltin Elita kamo',
    description: 'Tankni Oltin Elita rangiga bo‘yaydi.',
    execute: (api) => `Bo‘yoq qo‘llandi: ${api.switchCamo('gold')}.`,
  },
  {
    id: 25,
    code: 'CAMOCOBRA',
    category: 'Tyuning',
    title: 'Qizil Legion kamo',
    description: 'Tankni Qizil Legion rangiga bo‘yaydi.',
    execute: (api) => `Bo‘yoq qo‘llandi: ${api.switchCamo('crimson')}.`,
  },
  {
    id: 26,
    code: 'CAMOGHOST',
    category: 'Tyuning',
    title: 'Oq / Qora kamo',
    description: 'Qishki Oq va Qora Taktik bo‘yoqlar orasida almashtiradi.',
    execute: (api) => `Bo‘yoq qo‘llandi: ${api.cycleStealthCamo()}.`,
  },
  {
    id: 27,
    code: 'FULLTUNE',
    category: 'Tyuning',
    title: 'To‘liq tyuning',
    description: 'ERA, Tutun, Yonilg‘i baki, MG va Lazer nishonni yoqadi.',
    execute: (api) => {
      api.enableAllTuningModules();
      return 'Barcha taktik tyuning jihozlari yoqildi!';
    },
  },
  {
    id: 28,
    code: 'MAXUPGRADE',
    category: 'Tyuning',
    title: 'Maksimal kuchaytirish',
    description: 'Zirh, Zambarak, Dvigatel va Qalqonni maksimal darajaga chiqaradi.',
    execute: (api) => {
      api.maxAllUpgrades();
      return 'Barcha upgrade darajalari MAX ga ko‘tarildi!';
    },
  },

  // ==================== 4. DUSHMAN, TO'LQIN VA BOCHKA (9) ====================
  {
    id: 29,
    code: 'SPAWNSCOUT',
    category: 'Dushman',
    title: 'Scout tank chaqirish',
    description: 'Solo arenaga 1 ta tezkor razvedka tanki tushiradi.',
    execute: (api) =>
      api.spawnCheatEnemy('scout')
        ? 'Razvedka (Scout) tanki arenaga tushirildi!'
        : 'Avval Solo jangga kiring.',
  },
  {
    id: 30,
    code: 'SPAWNHEAVY',
    category: 'Dushman',
    title: 'Heavy tank chaqirish',
    description: 'Solo arenaga 1 ta og‘ir zirhli tank tushiradi.',
    execute: (api) =>
      api.spawnCheatEnemy('heavy')
        ? 'Og‘ir (Heavy) tank arenaga tushirildi!'
        : 'Avval Solo jangga kiring.',
  },
  {
    id: 31,
    code: 'SPAWNBOSS',
    category: 'Dushman',
    title: 'Goliath Boss chaqirish',
    description: 'Solo arenaga Goliath Titan Boss tankini tushiradi.',
    execute: (api) =>
      api.spawnCheatEnemy('boss')
        ? 'DIQQAT: GOLIATH TITAN BOSS tushirildi!'
        : 'Avval Solo jangga kiring.',
  },
  {
    id: 32,
    code: 'KILLALL',
    category: 'Dushman',
    title: 'Barcha dushmanlarni yo‘q qilish',
    description: 'Hozirgi barcha solo dushmanlarni portlatib yuboradi.',
    execute: (api) => {
      const n = api.killAllEnemies();
      return n > 0 ? `${n} ta dushman yo‘q qilindi!` : 'Hozircha yo‘q qilinadigan dushman yo‘q.';
    },
  },
  {
    id: 33,
    code: 'NEXTWAVE',
    category: 'Dushman',
    title: 'Keyingi to‘lqin',
    description: 'Joriy to‘lqinni tugatib keyingisiga o‘tkazadi.',
    execute: (api) => {
      const w = api.skipToNextWave();
      return w > 0 ? `${w}-to‘lqinga o‘tildi!` : 'Avval Solo jangga kiring.';
    },
  },
  {
    id: 34,
    code: 'BOOMALL',
    category: 'Dushman',
    title: 'Barcha bochkalarni portlatish',
    description: 'Arenadagi barcha portlovchi bochkalarni birdan portlatadi.',
    execute: (api) => {
      const count = api.detonateAllBarrels();
      return `${count} ta portlovchi bochka portlatildi!`;
    },
  },
  {
    id: 35,
    code: 'FIXBARRELS',
    category: 'Dushman',
    title: 'Bochkalarni tiklash',
    description: 'Portlagan barcha bochkalarni joyiga qaytaradi.',
    execute: (api) => {
      const count = api.restoreAllBarrels();
      return `${count} ta bochka qayta tiklandi.`;
    },
  },
  {
    id: 36,
    code: 'CREDITS500',
    category: 'Dushman',
    title: '+500 Energiya',
    description: 'Solo rejimda tank kuchaytirish uchun 500 energiya qo‘shadi.',
    execute: (api) => {
      const total = api.addCredits(500);
      return `+500 Energiya qo‘shildi! Jami: ${total}`;
    },
  },
  {
    id: 37,
    code: 'LOOTDROP',
    category: 'Dushman',
    title: 'Havo ta‘minoti (Loot)',
    description: 'Atrofinizga HP, Qalqon, Energiya va Overdrive tushiradi.',
    execute: (api) => {
      const dropped = api.spawnLootShower();
      return dropped > 0
        ? `Atrofingizga ${dropped} ta ta‘minot qutisi tushirildi!`
        : 'Avval jangga kiring.';
    },
  },

  // ==================== 5. XARITA, ZONA VA TELEPORT (8) ====================
  {
    id: 38,
    code: 'ERANGEL',
    category: 'Xarita',
    title: 'Erangel xaritasi',
    description: 'Erangel Harbiy Baza xaritasiga darhol o‘tadi.',
    execute: (api) => `Xarita almashtirildi: ${api.switchMap('erangel')}.`,
  },
  {
    id: 39,
    code: 'MIRAMAR',
    category: 'Xarita',
    title: 'Miramar xaritasi',
    description: 'Miramar Cho‘l Poligoni xaritasiga darhol o‘tadi.',
    execute: (api) => `Xarita almashtirildi: ${api.switchMap('miramar')}.`,
  },
  {
    id: 40,
    code: 'VIKENDI',
    category: 'Xarita',
    title: 'Vikendi xaritasi',
    description: 'Vikendi Qorli Zavod xaritasiga darhol o‘tadi.',
    execute: (api) => `Xarita almashtirildi: ${api.switchMap('vikendi')}.`,
  },
  {
    id: 41,
    code: 'SANHOK',
    category: 'Xarita',
    title: 'Sanhok xaritasi',
    description: 'Sanhok Tropik O‘rmon xaritasiga darhol o‘tadi.',
    execute: (api) => `Xarita almashtirildi: ${api.switchMap('sanhok')}.`,
  },
  {
    id: 42,
    code: 'ZONEFREEZE',
    category: 'Xarita',
    title: 'Zonani muzlatish',
    description: 'Xavfsiz zona qisqarishini to‘xtatadi yoki davom ettiradi.',
    execute: (api) =>
      api.toggleZoneFreeze()
        ? 'Zona qisqarishi MUZLATILDI!'
        : 'Zona qisqarishi qayta boshlandi.',
  },
  {
    id: 43,
    code: 'ZONEFULL',
    category: 'Xarita',
    title: 'Zonani 480m kengaytirish',
    description: 'Xavfsiz zonani maksimal (480m) o‘lchamga qaytaradi.',
    execute: (api) => {
      api.expandZoneFull();
      return 'Xavfsiz zona 480m maksimal o‘lchamga kengaytirildi!';
    },
  },
  {
    id: 44,
    code: 'TPCENTER',
    category: 'Xarita',
    title: 'Markazga teleport',
    description: 'Tankni xarita markaziga (0, 12) ko‘chiradi.',
    execute: (api) => {
      api.teleportTo(0, 12, 'Markaz');
      return 'Tank markazga teleport qilindi!';
    },
  },
  {
    id: 45,
    code: 'TPESCAPE',
    category: 'Xarita',
    title: 'Xavfsiz teleport',
    description: 'Tankni tasodifiy xavfsiz nuqtaga ko‘chiradi.',
    execute: (api) => {
      const pos = api.teleportRandomSafe();
      return `Xavfsiz nuqtaga teleport qilindi (${Math.round(pos.x)}, ${Math.round(pos.z)}).`;
    },
  },

  // ==================== 6. KAMERA, TOMON VA TIZIM (5) ====================
  {
    id: 46,
    code: 'VIEW1',
    category: 'Tizim',
    title: '1-Shaxs Snayper',
    description: '1-shaxs komandir/snayper optika ko‘rinishiga o‘tadi.',
    execute: (api) => {
      api.setCamera('commander');
      return 'Kamera: 1-Shaxs Snayper Optika yoqildi.';
    },
  },
  {
    id: 47,
    code: 'VIEW3',
    category: 'Tizim',
    title: '3-Shaxs Dinamik',
    description: '3-shaxs dinamik orqa ko‘rinishga o‘tadi.',
    execute: (api) => {
      api.setCamera('chase');
      return 'Kamera: 3-Shaxs Dinamik yoqildi.';
    },
  },
  {
    id: 48,
    code: 'VIEWTACTIC',
    category: 'Tizim',
    title: 'Taktik Yuqori',
    description: 'Taktik yuqori ko‘rinishga qaytaradi.',
    execute: (api) => {
      api.setCamera('tactical');
      return 'Kamera: Taktik Yuqori yoqildi.';
    },
  },
  {
    id: 49,
    code: 'AUTOAIM',
    category: 'Tizim',
    title: 'Avto-Nishon',
    description: 'Avtomatik dushman nishonga olishni yoqadi/o‘chiradi.',
    execute: (api) =>
      api.toggleAutoAim()
        ? 'Avto-Nishon (AUTOAIM) YOQILDI!'
        : 'Avto-Nishon O‘CHIRILDI.',
  },
  {
    id: 50,
    code: 'RESETALL',
    category: 'Tizim',
    title: 'Barcha kodlarni tozalash',
    description: 'Barcha faol server kod effektlarini asl holiga qaytaradi.',
    execute: (api) => {
      api.resetAllServerCodes();
      return 'Barcha server kod effektlari tozalandi (1x normal holat).';
    },
  },
];

export const SERVER_CODE_CATEGORIES: ('Barchasi' | ServerCodeCategory)[] = [
  'Barchasi',
  'Jang',
  'Tank',
  'Tyuning',
  'Dushman',
  'Xarita',
  'Tizim',
];

export function executeServerCode(
  rawInput: string,
  api: ServerCodeApi,
): { ok: boolean; code: string; message: string } {
  const normalized = rawInput.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!normalized) {
    return {
      ok: false,
      code: '',
      message: 'Kod kiritilmadi. Masalan: GODMODE, FULLHP, TURBO...',
    };
  }
  const found = SERVER_CODES.find((entry) => entry.code === normalized);
  if (!found) {
    return {
      ok: false,
      code: normalized,
      message: `"${normalized}" kodi topilmadi. Pastdagi 50 ta kod ro‘yxatidan tanlang.`,
    };
  }
  const message = found.execute(api);
  return { ok: true, code: found.code, message };
}
