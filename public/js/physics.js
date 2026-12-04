import { ARENA, OUTLAW_SLOTS, PHYSICS, BOT_DIFFICULTIES, DEFAULT_SETTINGS } from './constants.js';

export function normalizeAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function shortestAngleDiff(from, to) {
  return normalizeAngle(to - from);
}

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

// Continuous swept segment (x1,y1)->(x2,y2) vs circle (cx,cy,r)
function segmentCircleHit(x1, y1, x2, y2, cx, cy, r) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  let t = 0;
  if (lenSq > 0.0001) {
    t = ((cx - x1) * dx + (cy - y1) * dy) / lenSq;
    t = clamp(t, 0, 1);
  }
  const closestX = x1 + t * dx;
  const closestY = y1 + t * dy;
  const distX = cx - closestX;
  const distY = cy - closestY;
  return (distX * distX + distY * distY) <= (r * r);
}

export class DuelPhysicsWorld {
  constructor(onEvent) {
    this.onEvent = onEvent || (() => {});
    this.settings = { ...DEFAULT_SETTINGS };
    this.roundNumber = 0;
    this.phase = 'idle'; // 'idle' | 'countdown' | 'active' | 'round_over' | 'match_over'
    this.phaseTimer = 0;
    this.countdownStep = 3;
    this.timeScale = 1.0;
    this.slowMoTimer = 0;

    this.guns = [];
    this.bullets = [];
    this.nextBulletId = 1;
    this.roundWinnerSlot = null;
    this.matchWinnerSlot = null;
  }

  configure(settings) {
    this.settings = { ...this.settings, ...settings };
  }

  // Initialize match roster from lobby participants: [{ slot, name, isBot, botDifficulty, peerId }]
  startMatch(roster, settings = {}) {
    this.configure(settings);
    this.roundNumber = 0;
    this.matchWinnerSlot = null;
    this.roundWinnerSlot = null;

    this.guns = roster.map((p) => {
      const theme = OUTLAW_SLOTS[p.slot % OUTLAW_SLOTS.length];
      return {
        slot: p.slot,
        peerId: p.peerId || null,
        name: p.name || (p.isBot ? theme.botName : theme.defaultName),
        color: theme.color,
        secondary: theme.secondary,
        isBot: Boolean(p.isBot),
        botDifficulty: p.botDifficulty || this.settings.botDifficulty || 'outlaw',

        score: 0,
        kills: 0,

        // Physics state
        x: ARENA.WIDTH / 2,
        y: 130,
        vx: 0,
        vy: 0,
        angle: 0,
        omega: 0,
        flipY: 1,

        alive: true,
        hp: this.settings.shieldHits || 1,
        maxHp: this.settings.shieldHits || 1,
        ammo: PHYSICS.MAX_AMMO,
        ammoRegenTimer: 0,
        fireCooldown: 0,
        overheat: 0,
        shotTimes: [],
        recoilAnim: 0,
        botThinkTimer: 0,
        idleTimer: 0
      };
    });

    this.startNextRound();
  }

  startNextRound() {
    this.roundNumber += 1;
    this.bullets = [];
    this.roundWinnerSlot = null;
    this.timeScale = 1.0;
    this.slowMoTimer = 0;
    this.phase = 'countdown';
    this.phaseTimer = 2.4; // 3.. 2.. 1.. DRAW!
    this.countdownStep = 4;

    const count = this.guns.length;
    const minX = 220;
    const maxX = ARENA.WIDTH - 220;

    this.guns.forEach((gun, idx) => {
      const t = count === 1 ? 0.5 : idx / (count - 1);
      const spawnX = count === 1 ? ARENA.WIDTH * 0.5 : minX + t * (maxX - minX);
      const spawnY = 124 + (idx % 2) * 18;

      const onRightHalf = spawnX > ARENA.WIDTH * 0.5 + 10;
      const isCenter = Math.abs(spawnX - ARENA.WIDTH * 0.5) <= 15;

      gun.x = spawnX;
      gun.y = spawnY;
      gun.vx = 0;
      gun.vy = 0;

      if (isCenter) {
        gun.flipY = idx % 2 === 0 ? 1 : -1;
        gun.angle = Math.PI * 0.5 + (gun.flipY * 0.25); // angled downward
      } else if (onRightHalf) {
        gun.flipY = -1;
        gun.angle = Math.PI - 0.22; // facing inward left, slightly angled
      } else {
        gun.flipY = 1;
        gun.angle = 0.22; // facing inward right, slightly angled
      }

      gun.omega = 0;
      gun.alive = true;
      gun.hp = this.settings.shieldHits || 1;
      gun.maxHp = this.settings.shieldHits || 1;
      gun.ammo = PHYSICS.MAX_AMMO;
      gun.ammoRegenTimer = 0;
      gun.fireCooldown = 0;
      gun.overheat = 0;
      gun.shotTimes = [];
      gun.recoilAnim = 0;
      gun.botThinkTimer = 0.18 + Math.random() * 0.22;
      gun.idleTimer = 0;
    });

    this.onEvent({
      type: 'round_intro',
      roundNumber: this.roundNumber
    });
  }

  getMuzzleTransform(gun) {
    const cos = Math.cos(gun.angle);
    const sin = Math.sin(gun.angle);
    const localY = PHYSICS.MUZZLE_Y * gun.flipY;
    const ejectY = PHYSICS.EJECT_Y * gun.flipY;
    return {
      muzzleX: gun.x + cos * PHYSICS.MUZZLE_X - sin * localY,
      muzzleY: gun.y + sin * PHYSICS.MUZZLE_X + cos * localY,
      ejectX: gun.x + cos * PHYSICS.EJECT_X - sin * ejectY,
      ejectY: gun.y + sin * PHYSICS.EJECT_X + cos * ejectY,
      dirX: cos,
      dirY: sin
    };
  }

  getGunHitCircles(gun) {
    const cos = Math.cos(gun.angle);
    const sin = Math.sin(gun.angle);
    const fy = gun.flipY;

    const toWorld = (lx, ly, r) => ({
      x: gun.x + cos * lx - sin * ly,
      y: gun.y + sin * lx + cos * ly,
      r
    });

    return [
      toWorld(2, -2 * fy, 17.5),    // Cylinder & receiver core
      toWorld(22, -8 * fy, 10.5),   // Mid barrel
      toWorld(37, -8 * fy, 9.0),    // Front sight / muzzle
      toWorld(-13, 11 * fy, 12.5)   // Outlaw grip
    ];
  }

  tryFire(slot) {
    if (this.phase !== 'active') return false;
    const gun = this.guns.find((g) => g.slot === slot);
    if (!gun || !gun.alive) return false;
    if (gun.fireCooldown > 0) return false;

    if (gun.overheat > 0 || gun.ammo < 1) {
      gun.fireCooldown = 0.12;
      this.onEvent({ type: 'dry_click', slot: gun.slot, x: gun.x, y: gun.y });
      return false;
    }

    gun.ammo -= 1;
    gun.fireCooldown = PHYSICS.FIRE_COOLDOWN;
    gun.ammoRegenTimer = 0; // chambers only recharge once you stop firing

    // Track the last MAX_AMMO shot times; dumping the full magazine too fast overheats the gun
    gun.shotTimes.push(this.simTime);
    if (gun.shotTimes.length > PHYSICS.MAX_AMMO) gun.shotTimes.shift();
    if (
      gun.ammo === 0 &&
      gun.shotTimes.length === PHYSICS.MAX_AMMO &&
      this.simTime - gun.shotTimes[0] <= PHYSICS.RAPID_DUMP_WINDOW
    ) {
      gun.overheat = PHYSICS.OVERHEAT_PENALTY;
      gun.ammoRegenTimer = 0;
      gun.shotTimes = [];
      this.onEvent({ type: 'overheat', slot: gun.slot, x: gun.x, y: gun.y, color: gun.color });
    }
    gun.recoilAnim = 1.0;
    gun.idleTimer = 0;

    const { muzzleX, muzzleY, ejectX, ejectY, dirX, dirY } = this.getMuzzleTransform(gun);

    // Spawn high-velocity kinetic-plasma slug
    const bullet = {
      id: this.nextBulletId++,
      ownerSlot: gun.slot,
      color: gun.color,
      x: muzzleX,
      y: muzzleY,
      prevX: gun.x + dirX * 16,
      prevY: gun.y + dirY * 16,
      vx: dirX * PHYSICS.BULLET_SPEED,
      vy: dirY * PHYSICS.BULLET_SPEED,
      life: PHYSICS.BULLET_LIFETIME
    };
    this.bullets.push(bullet);

    // Physics-based linear recoil (pushes gun opposite barrel + crisp hang-lift)
    gun.vx -= dirX * PHYSICS.RECOIL_IMPULSE;
    gun.vy -= dirY * PHYSICS.RECOIL_IMPULSE + PHYSICS.RECOIL_LIFT_ASSIST;

    const speed = Math.hypot(gun.vx, gun.vy);
    if (speed > PHYSICS.MAX_SPEED) {
      const scale = PHYSICS.MAX_SPEED / speed;
      gun.vx *= scale;
      gun.vy *= scale;
    }

    // Physics-based rotational recoil (bore offset above grip kicks pistol into a backflip)
    const spinDir = -gun.flipY;
    gun.omega = clamp(
      gun.omega * 0.35 + spinDir * PHYSICS.RECOIL_SPIN_IMPULSE,
      -PHYSICS.MAX_OMEGA,
      PHYSICS.MAX_OMEGA
    );

    this.onEvent({
      type: 'shot',
      slot: gun.slot,
      muzzleX,
      muzzleY,
      ejectX,
      ejectY,
      angle: gun.angle,
      flipY: gun.flipY,
      bulletId: bullet.id,
      color: gun.color
    });

    return true;
  }

  update(rawDt) {
    if (this.phase === 'idle' || this.phase === 'match_over') return;

    const dtClamped = Math.min(rawDt, 0.05);

    // Handle slow-motion dramatic hit-stop decay
    if (this.slowMoTimer > 0) {
      this.slowMoTimer -= dtClamped;
      if (this.slowMoTimer <= 0) {
        this.timeScale = 1.0;
      }
    }

    // Countdown Phase: pistols hover in magnetic sky-clamps before dropping
    if (this.phase === 'countdown') {
      this.phaseTimer -= dtClamped;
      const stepNow = Math.ceil(this.phaseTimer / 0.65);
      if (stepNow < this.countdownStep && stepNow >= 1) {
        this.countdownStep = stepNow;
        this.onEvent({ type: 'countdown', count: stepNow });
      }
      // Subtle hover sway in clamps
      const sway = Math.sin(performance.now() * 0.006) * 0.04;
      for (const gun of this.guns) {
        gun.recoilAnim = Math.max(0, gun.recoilAnim - dtClamped * 4);
        gun.omega = sway;
      }

      if (this.phaseTimer <= 0) {
        this.phase = 'active';
        // Release clamps! Pistols drop with initial graceful rotation
        for (const gun of this.guns) {
          gun.vy = 45;
          gun.vx = (Math.random() - 0.5) * 35;
          gun.omega = -gun.flipY * (PHYSICS.BASE_TUMBLE_SPEED + (Math.random() * 0.4 - 0.2));
        }
        this.onEvent({ type: 'draw_release' });
      }
      return;
    }

    // Round Over Phase: brief celebration pause before next round
    if (this.phase === 'round_over') {
      this.phaseTimer -= dtClamped;
      const simDt = dtClamped * this.timeScale;
      this.stepPhysics(simDt, false);
      if (this.phaseTimer <= 0) {
        if (this.matchWinnerSlot !== null) {
          this.phase = 'match_over';
          this.onEvent({
            type: 'match_end',
            winnerSlot: this.matchWinnerSlot
          });
        } else {
          this.startNextRound();
        }
      }
      return;
    }

    // Active Duel Phase: run 2 substeps for ultra-crisp swept physics
    const simDt = dtClamped * this.timeScale;
    const subSteps = 2;
    const subDt = simDt / subSteps;
    for (let s = 0; s < subSteps; s++) {
      this.stepPhysics(subDt, true);
      if (this.phase !== 'active') break;
    }
  }

  stepPhysics(dt, checkWinCondition) {
    this.simTime = (this.simTime || 0) + dt;
    const leftBound = ARENA.PADDING_X;
    const rightBound = ARENA.WIDTH - ARENA.PADDING_X;
    const topBound = ARENA.PADDING_TOP;
    const bottomBound = ARENA.HEIGHT - ARENA.PADDING_BOTTOM;

    // 1. Update Dropping Pistols & AI Bots
    for (const gun of this.guns) {
      if (!gun.alive) continue;

      gun.fireCooldown = Math.max(0, gun.fireCooldown - dt);
      gun.recoilAnim = Math.max(0, gun.recoilAnim - dt * 5.2);
      gun.idleTimer += dt;

      // Overheat lockout: no firing and no chamber regen until it cools down
      if (gun.overheat > 0) {
        gun.overheat = Math.max(0, gun.overheat - dt);
        gun.ammoRegenTimer = 0;
      } else if (gun.ammo < PHYSICS.MAX_AMMO) {
        // Regenerate cyber revolver chambers
        gun.ammoRegenTimer += dt;
        if (gun.ammoRegenTimer >= PHYSICS.AMMO_REGEN_TIME) {
          gun.ammoRegenTimer -= PHYSICS.AMMO_REGEN_TIME;
          gun.ammo += 1;
        }
      } else {
        gun.ammoRegenTimer = 0;
      }

      // Gravity pulls dropping pistol downward
      gun.vy += PHYSICS.GRAVITY * dt;
      if (gun.vy > PHYSICS.MAX_FALL_SPEED) {
        gun.vy = PHYSICS.MAX_FALL_SPEED;
      }

      // Subtle air drag
      const drag = Math.pow(PHYSICS.LINEAR_DRAG, dt * 60);
      gun.vx *= drag;

      // Integrate position
      gun.x += gun.vx * dt;
      gun.y += gun.vy * dt;

      // Smooth rotational damping from high-speed recoil flip -> readable aim glide
      const spinSign = Math.sign(gun.omega) || -gun.flipY;
      const targetOmega = spinSign * PHYSICS.BASE_TUMBLE_SPEED;
      gun.omega += (targetOmega - gun.omega) * Math.min(1, PHYSICS.ANGULAR_DAMPING * dt);
      gun.angle = normalizeAngle(gun.angle + gun.omega * dt);

      // Left / Right Energy Wall rebounds
      if (gun.x < leftBound) {
        gun.x = leftBound;
        gun.vx = Math.abs(gun.vx) * 0.78 + 90;
        gun.omega = clamp(-gun.omega * 0.85, -PHYSICS.MAX_OMEGA, PHYSICS.MAX_OMEGA);
        this.onEvent({ type: 'bounce', x: gun.x - 16, y: gun.y, nx: 1, ny: 0, color: gun.color });
      } else if (gun.x > rightBound) {
        gun.x = rightBound;
        gun.vx = -Math.abs(gun.vx) * 0.78 - 90;
        gun.omega = clamp(-gun.omega * 0.85, -PHYSICS.MAX_OMEGA, PHYSICS.MAX_OMEGA);
        this.onEvent({ type: 'bounce', x: gun.x + 16, y: gun.y, nx: -1, ny: 0, color: gun.color });
      }

      // Ceiling rebound
      if (gun.y < topBound) {
        gun.y = topBound;
        gun.vy = Math.abs(gun.vy) * 0.65 + 40;
        this.onEvent({ type: 'bounce', x: gun.x, y: gun.y - 16, nx: 0, ny: 1, color: gun.color });
      }

      // Floor Mode handling
      if (gun.y > bottomBound) {
        if (this.settings.floorMode === 'loop') {
          // Sky-Drop Portal: wraps seamlessly to top sky-drop!
          gun.y = topBound + 6;
          gun.vy = Math.min(gun.vy, 230);
          this.onEvent({ type: 'portal_wrap', slot: gun.slot, x: gun.x, color: gun.color });
        } else if (this.settings.floorMode === 'hazard' && checkWinCondition) {
          // Crimson Laser Floor eliminates pistol!
          this.eliminateGun(gun, null, gun.x, bottomBound, 0, -260, 'LAZER FLOOR');
          continue;
        } else {
          // Default 'repulsor': Neon Repulsor Cushion launches dropping pistol back into aerial combat!
          gun.y = bottomBound;
          gun.vy = -Math.max(430, Math.abs(gun.vy) * 0.84);
          gun.omega += (Math.random() > 0.5 ? 1 : -1) * 1.8;
          this.onEvent({ type: 'bounce', x: gun.x, y: bottomBound + 12, nx: 0, ny: -1, color: '#00f5ff' });
        }
      }

      // AI Bot Decision Engine
      if (gun.isBot && checkWinCondition && this.phase === 'active') {
        this.updateBotAI(gun, dt);
      }
    }

    // 2. Pistol-vs-Pistol Physical Clank (if two dropping guns collide in mid-air)
    for (let i = 0; i < this.guns.length; i++) {
      const a = this.guns[i];
      if (!a.alive) continue;
      for (let j = i + 1; j < this.guns.length; j++) {
        const b = this.guns[j];
        if (!b.alive) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.hypot(dx, dy);
        const minDist = 44;
        if (dist > 0.001 && dist < minDist) {
          const nx = dx / dist;
          const ny = dy / dist;
          const overlap = (minDist - dist) * 0.5;
          a.x -= nx * overlap;
          a.y -= ny * overlap;
          b.x += nx * overlap;
          b.y += ny * overlap;

          const relVx = b.vx - a.vx;
          const relVy = b.vy - a.vy;
          const sepVel = relVx * nx + relVy * ny;
          if (sepVel < 0) {
            const impulse = -sepVel * 0.85 + 95;
            a.vx -= nx * impulse;
            a.vy -= ny * impulse;
            b.vx += nx * impulse;
            b.vy += ny * impulse;
            a.omega = clamp(a.omega - 2.4, -PHYSICS.MAX_OMEGA, PHYSICS.MAX_OMEGA);
            b.omega = clamp(b.omega + 2.4, -PHYSICS.MAX_OMEGA, PHYSICS.MAX_OMEGA);
            this.onEvent({
              type: 'clash',
              x: (a.x + b.x) * 0.5,
              y: (a.y + b.y) * 0.5
            });
          }
        }
      }
    }

    // 3. Move Bullets & Swept Collision Checks
    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const b = this.bullets[i];
      b.prevX = b.x;
      b.prevY = b.y;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.life -= dt;

      // Off-arena check
      if (
        b.life <= 0 ||
        b.x < -40 ||
        b.x > ARENA.WIDTH + 40 ||
        b.y < -40 ||
        b.y > ARENA.HEIGHT + 40
      ) {
        this.bullets.splice(i, 1);
        continue;
      }

      // Bullet-vs-Bullet Mid-Air Clash!
      let clashed = false;
      for (let j = i - 1; j >= 0; j--) {
        const other = this.bullets[j];
        if (other.ownerSlot === b.ownerSlot) continue;
        if (
          segmentCircleHit(
            b.prevX,
            b.prevY,
            b.x,
            b.y,
            other.x,
            other.y,
            PHYSICS.BULLET_RADIUS * 2.3
          )
        ) {
          this.onEvent({
            type: 'clash',
            x: (b.x + other.x) * 0.5,
            y: (b.y + other.y) * 0.5
          });
          this.bullets.splice(i, 1);
          this.bullets.splice(j, 1);
          i--;
          clashed = true;
          break;
        }
      }
      if (clashed) continue;

      // Bullet-vs-Enemy-Pistol Collision
      if (!checkWinCondition) continue;

      let hitTarget = null;
      for (const gun of this.guns) {
        if (!gun.alive || gun.slot === b.ownerSlot) continue;
        // Quick broadphase circle (radius 48)
        const bdx = gun.x - b.x;
        const bdy = gun.y - b.y;
        if (bdx * bdx + bdy * bdy > 62 * 62) continue;

        const circles = this.getGunHitCircles(gun);
        for (const c of circles) {
          if (segmentCircleHit(b.prevX, b.prevY, b.x, b.y, c.x, c.y, c.r + PHYSICS.BULLET_RADIUS)) {
            hitTarget = gun;
            break;
          }
        }
        if (hitTarget) break;
      }

      if (hitTarget) {
        const shooter = this.guns.find((g) => g.slot === b.ownerSlot) || null;
        const hitX = b.x;
        const hitY = b.y;
        const bvx = b.vx;
        const bvy = b.vy;
        this.bullets.splice(i, 1);

        hitTarget.hp -= 1;
        if (hitTarget.hp <= 0) {
          this.eliminateGun(hitTarget, shooter, hitX, hitY, bvx, bvy);
        } else {
          // Shield absorbed hit — knockback + sparks!
          hitTarget.vx += bvx * 0.32;
          hitTarget.vy += bvy * 0.32 - 80;
          hitTarget.omega = clamp(hitTarget.omega + 5.2, -PHYSICS.MAX_OMEGA, PHYSICS.MAX_OMEGA);
          this.onEvent({
            type: 'shield_hit',
            victimSlot: hitTarget.slot,
            shooterSlot: shooter ? shooter.slot : null,
            x: hitX,
            y: hitY,
            color: hitTarget.color
          });
        }
      }
    }

    // 4. Check Round End ("Last Pistol Standing")
    if (checkWinCondition && this.phase === 'active') {
      const aliveGuns = this.guns.filter((g) => g.alive);
      if (aliveGuns.length <= 1) {
        this.finishRound(aliveGuns.length === 1 ? aliveGuns[0] : null);
      }
    }
  }

  eliminateGun(victim, killer, hitX, hitY, impactVx, impactVy, reason = null) {
    if (!victim.alive) return;
    victim.alive = false;

    if (killer && killer.slot !== victim.slot) {
      killer.kills += 1;
    }

    // Brief dramatic slow-mo when a pistol shatters!
    const remaining = this.guns.filter((g) => g.alive).length;
    if (remaining <= 1) {
      this.timeScale = 0.24;
      this.slowMoTimer = 0.55;
    } else {
      this.timeScale = 0.45;
      this.slowMoTimer = 0.2;
    }

    this.onEvent({
      type: 'eliminated',
      victimSlot: victim.slot,
      victimName: victim.name,
      victimColor: victim.color,
      killerSlot: killer ? killer.slot : null,
      killerName: killer ? killer.name : reason || 'HAZARD',
      killerColor: killer ? killer.color : '#ff3355',
      x: victim.x,
      y: victim.y,
      hitX,
      hitY,
      angle: victim.angle,
      flipY: victim.flipY,
      impactVx,
      impactVy
    });
  }

  finishRound(winnerGun) {
    this.phase = 'round_over';
    this.phaseTimer = 2.55;

    if (winnerGun) {
      winnerGun.score += 1;
      this.roundWinnerSlot = winnerGun.slot;
      if (winnerGun.score >= (this.settings.roundsToWin || 5)) {
        this.matchWinnerSlot = winnerGun.slot;
      }
    } else {
      this.roundWinnerSlot = -1; // Draw / Double KO
    }

    this.onEvent({
      type: 'round_end',
      roundNumber: this.roundNumber,
      winnerSlot: this.roundWinnerSlot,
      winnerName: winnerGun ? winnerGun.name : 'DOUBLE KO — DRAW',
      winnerColor: winnerGun ? winnerGun.color : '#ffffff',
      matchWinnerSlot: this.matchWinnerSlot,
      scores: this.guns.map((g) => ({ slot: g.slot, score: g.score, kills: g.kills }))
    });
  }

  updateBotAI(bot, dt) {
    bot.botThinkTimer -= dt;
    if (bot.botThinkTimer > 0 || bot.fireCooldown > 0 || bot.overheat > 0 || bot.ammo < 1) return;

    const profile = BOT_DIFFICULTIES[bot.botDifficulty] || BOT_DIFFICULTIES.outlaw;

    // 1. Self-preservation: if dropping dangerously low & barrel points downward, recoil-jump!
    const sinA = Math.sin(bot.angle);
    if (bot.y > profile.panicFloorY && bot.vy > 90 && sinA > 0.48) {
      bot.botThinkTimer = profile.reactionDelay * 1.25;
      this.tryFire(bot.slot);
      return;
    }

    // 2. Predictive Target Acquisition along spinning barrel sightline
    const { muzzleX, muzzleY } = this.getMuzzleTransform(bot);
    for (const enemy of this.guns) {
      if (!enemy.alive || enemy.slot === bot.slot) continue;

      const rawDx = enemy.x - muzzleX;
      const rawDy = enemy.y - muzzleY;
      const dist = Math.hypot(rawDx, rawDy);
      if (dist < 28) continue;

      const tFlight = (dist / PHYSICS.BULLET_SPEED) * profile.leadFactor;
      const predX = enemy.x + enemy.vx * tFlight;
      const predY = enemy.y + enemy.vy * tFlight + 0.35 * PHYSICS.GRAVITY * tFlight * tFlight;

      const targetAngle = Math.atan2(predY - muzzleY, predX - muzzleX);
      const angErr = Math.abs(shortestAngleDiff(bot.angle, targetAngle));
      const targetSizeAngle = Math.atan2(20, dist);

      if (angErr <= targetSizeAngle * 0.75 + profile.aimTolerance * 0.55) {
        // Reserve last 1 round if falling fast near hazard floor unless point-blank
        if (this.settings.floorMode === 'hazard' && bot.ammo === 1 && bot.y > 460 && dist > 300) {
          continue;
        }
        bot.botThinkTimer = profile.reactionDelay + Math.random() * 0.06;
        this.tryFire(bot.slot);
        return;
      }
    }

    // 3. Tactical Aerial Repositioning if full cylinder and floating idle
    if (bot.ammo >= PHYSICS.MAX_AMMO && bot.idleTimer > 1.55 && sinA > 0.35 && bot.y > 340) {
      bot.botThinkTimer = 0.26;
      this.tryFire(bot.slot);
    }
  }

  // Compact snapshot for 30Hz WebRTC DataChannel broadcast
  serializeState() {
    return {
      p: this.phase,
      r: this.roundNumber,
      ts: Number(this.timeScale.toFixed(2)),
      g: this.guns.map((g) => [
        g.slot,
        Math.round(g.x * 10) / 10,
        Math.round(g.y * 10) / 10,
        Math.round(g.vx),
        Math.round(g.vy),
        Math.round(g.angle * 1000) / 1000,
        Math.round(g.omega * 100) / 100,
        g.flipY,
        g.alive ? 1 : 0,
        g.hp,
        g.ammo,
        Math.round(g.recoilAnim * 100) / 100,
        g.score,
        g.kills,
        Math.round(g.overheat * 100) / 100
      ]),
      b: this.bullets.map((b) => [
        b.id,
        b.ownerSlot,
        Math.round(b.x),
        Math.round(b.y),
        Math.round(b.vx),
        Math.round(b.vy)
      ])
    };
  }
}
