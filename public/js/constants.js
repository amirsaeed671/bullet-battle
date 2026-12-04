// Shared Constants, Palette & Presets for NEON OUTLAW: CYBER PISTOL DUEL

export const ARENA = {
  WIDTH: 1280,
  HEIGHT: 720,
  PADDING_X: 64,
  PADDING_TOP: 68,
  PADDING_BOTTOM: 62
};

export const MAX_PLAYERS = 5;

export const OUTLAW_SLOTS = [
  {
    slot: 0,
    defaultName: 'CYAN SUNDANCE',
    botName: 'BOT SUNDANCE',
    color: '#00f5ff',
    glow: 'rgba(0, 245, 255, 0.75)',
    secondary: '#0088ff',
    core: '#e0ffff'
  },
  {
    slot: 1,
    defaultName: 'CRIMSON KID',
    botName: 'BOTHEX-7',
    color: '#ff2a85',
    glow: 'rgba(255, 42, 133, 0.75)',
    secondary: '#ff0044',
    core: '#ffe0ef'
  },
  {
    slot: 2,
    defaultName: 'SOLAR DOC',
    botName: 'BOT HOLLIDAY',
    color: '#ffb800',
    glow: 'rgba(255, 184, 0, 0.75)',
    secondary: '#ff6a00',
    core: '#fff6d6'
  },
  {
    slot: 3,
    defaultName: 'VENOM BELLE',
    botName: 'BOT VIPER',
    color: '#39ff14',
    glow: 'rgba(57, 255, 20, 0.75)',
    secondary: '#00b84c',
    core: '#e6ffe0'
  },
  {
    slot: 4,
    defaultName: 'VIOLET RINGO',
    botName: 'BOT SPECTER',
    color: '#b84dff',
    glow: 'rgba(184, 77, 255, 0.75)',
    secondary: '#7000ff',
    core: '#f3e5ff'
  }
];

export const PHYSICS = {
  GRAVITY: 470,                // px/s^2 downward pull on dropping pistols
  MAX_FALL_SPEED: 620,         // terminal velocity
  MAX_SPEED: 780,              // max linear speed cap
  LINEAR_DRAG: 0.992,          // subtle per-frame air resistance (60fps ref)

  // Recoil & Rotation when firing
  RECOIL_IMPULSE: 395,         // linear kick opposite barrel direction
  RECOIL_LIFT_ASSIST: 65,      // crisp upward hang-assist on every shot
  RECOIL_SPIN_IMPULSE: 7.4,    // immediate rotational kick (rad/s)
  BASE_TUMBLE_SPEED: 1.95,     // natural aimable spin target speed (rad/s)
  MAX_OMEGA: 10.5,             // cap angular velocity so gun stays readable
  ANGULAR_DAMPING: 3.4,        // smooth decay from fast recoil flip -> aimable sweep

  // Weapon & Projectiles
  MAX_AMMO: 4,                 // 4-round magazine
  FIRE_COOLDOWN: 0.19,         // min seconds between trigger pulls
  AMMO_REGEN_TIME: 0.62,       // seconds to recharge 1 plasma chamber

  // Overheat penalty: emptying the whole magazine within RAPID_DUMP_WINDOW
  // locks the trigger (and pauses chamber regen) for OVERHEAT_PENALTY seconds.
  RAPID_DUMP_WINDOW: 1.2,
  OVERHEAT_PENALTY: 1.5,
  BULLET_SPEED: 1040,          // px/s kinetic plasma slug speed
  BULLET_RADIUS: 5.5,
  BULLET_LIFETIME: 2.2,

  // Gun geometry (local space around center-of-mass)
  MUZZLE_X: 44,
  MUZZLE_Y: -9,                // offset above grip (multiplied by flipY)
  EJECT_X: 4,
  EJECT_Y: -11
};

export const BOT_DIFFICULTIES = {
  rookie: {
    label: 'Rookie',
    aimTolerance: 0.24,        // radians (~13.7 deg)
    reactionDelay: 0.16,       // min interval between bot shots
    leadFactor: 0.45,          // partial target velocity prediction
    panicFloorY: 545
  },
  outlaw: {
    label: 'Outlaw',
    aimTolerance: 0.145,       // radians (~8.3 deg)
    reactionDelay: 0.11,
    leadFactor: 0.82,
    panicFloorY: 525
  },
  sheriff: {
    label: 'Cyber-Sheriff',
    aimTolerance: 0.09,        // razor sharp (~5.1 deg)
    reactionDelay: 0.075,
    leadFactor: 0.98,
    panicFloorY: 505
  }
};

export const DEFAULT_SETTINGS = {
  roundsToWin: 5,
  floorMode: 'repulsor',       // 'repulsor' | 'loop' | 'hazard'
  shieldHits: 1,               // 1 = Classic Instant Out | 2 = Armored (1 Shield + 1 Hull)
  botDifficulty: 'outlaw'
};
