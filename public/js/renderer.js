import { ARENA, OUTLAW_SLOTS, PHYSICS } from './constants.js';

export class CyberWestRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');

    this.particles = [];
    this.casings = [];
    this.shatterPieces = [];
    this.shockwaves = [];
    this.shakeAmount = 0;
    this.bannerText = '';
    this.bannerColor = '#00f5ff';
    this.bannerTimer = 0;
    this.bannerScale = 1;

    // Pre-generate ambient cyber-desert stars & drifting embers
    this.stars = Array.from({ length: 65 }, () => ({
      x: Math.random() * ARENA.WIDTH,
      y: Math.random() * (ARENA.HEIGHT * 0.58),
      r: Math.random() * 1.6 + 0.4,
      twinkle: Math.random() * Math.PI * 2,
      speed: 1.5 + Math.random() * 2.5
    }));

    this.embers = Array.from({ length: 28 }, () => ({
      x: Math.random() * ARENA.WIDTH,
      y: Math.random() * ARENA.HEIGHT,
      vx: -14 - Math.random() * 22,
      vy: -6 - Math.random() * 14,
      size: 1.2 + Math.random() * 2.0,
      color: Math.random() > 0.5 ? '#ff2a85' : '#00f5ff'
    }));

    this.resize();
  }

  // Size the backing store to the on-screen size (not a fixed 1280x720 @2x),
  // so phones don't push 3.7M pixels per frame. All drawing stays in ARENA units.
  resize(cssWidth) {
    const displayW = cssWidth || this.canvas.clientWidth || ARENA.WIDTH;
    const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    const dpr = Math.min(window.devicePixelRatio || 1, coarse ? 2 : 2.5);
    const maxW = coarse ? 1600 : 2560;
    const w = Math.max(320, Math.min(maxW, Math.round(displayW * dpr)));
    const h = Math.round((w * ARENA.HEIGHT) / ARENA.WIDTH);
    this.scale = w / ARENA.WIDTH;
    // Glow (shadowBlur) is in device pixels and is the costliest op on mobile GPUs
    this.glow = this.scale * (coarse ? 0.5 : 0.6);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
  }

  clearEffects() {
    this.particles = [];
    this.casings = [];
    this.shatterPieces = [];
    this.shockwaves = [];
    this.shakeAmount = 0;
  }

  showBanner(text, color = '#00f5ff', duration = 0.75) {
    this.bannerText = text;
    this.bannerColor = color;
    this.bannerTimer = duration;
    this.bannerScale = 1.55;
  }

  addShake(amount) {
    this.shakeAmount = Math.min(22, Math.max(this.shakeAmount, amount));
  }

  spawnMuzzleFX(x, y, ejectX, ejectY, angle, flipY, color) {
    this.addShake(4.2);

    // Directional muzzle sparks
    for (let i = 0; i < 11; i++) {
      const spread = (Math.random() - 0.5) * 0.55;
      const spd = 180 + Math.random() * 340;
      this.particles.push({
        x,
        y,
        vx: Math.cos(angle + spread) * spd,
        vy: Math.sin(angle + spread) * spd,
        size: 2.2 + Math.random() * 3.0,
        life: 0.14 + Math.random() * 0.14,
        maxLife: 0.28,
        color: i < 4 ? '#ffffff' : color,
        gravity: 0
      });
    }

    // Muzzle pulse shockwave
    this.shockwaves.push({
      x,
      y,
      r: 5,
      maxR: 34,
      life: 0.14,
      maxLife: 0.14,
      color,
      width: 2.5
    });

    // Spinning brass-neon shell casing ejected upward/backward
    const perpAngle = angle - flipY * (Math.PI * 0.65) + (Math.random() - 0.5) * 0.35;
    const cSpd = 120 + Math.random() * 90;
    this.casings.push({
      x: ejectX,
      y: ejectY,
      vx: Math.cos(perpAngle) * cSpd,
      vy: Math.sin(perpAngle) * cSpd - 75,
      angle: angle,
      omega: (Math.random() > 0.5 ? 1 : -1) * (12 + Math.random() * 10),
      life: 1.35,
      color
    });
  }

  spawnBounceFX(x, y, nx, ny, color = '#00f5ff') {
    const baseAngle = Math.atan2(ny, nx);
    for (let i = 0; i < 9; i++) {
      const a = baseAngle + (Math.random() - 0.5) * 1.3;
      const spd = 90 + Math.random() * 190;
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        size: 2 + Math.random() * 2.2,
        life: 0.22 + Math.random() * 0.16,
        maxLife: 0.38,
        color,
        gravity: 160
      });
    }
  }

  spawnClashFX(x, y) {
    this.addShake(6.5);
    this.shockwaves.push({
      x,
      y,
      r: 6,
      maxR: 68,
      life: 0.28,
      maxLife: 0.28,
      color: '#fff275',
      width: 3.5
    });
    for (let i = 0; i < 20; i++) {
      const a = (Math.PI * 2 * i) / 20 + Math.random() * 0.2;
      const spd = 140 + Math.random() * 280;
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        size: 2.4 + Math.random() * 2.4,
        life: 0.25 + Math.random() * 0.2,
        maxLife: 0.45,
        color: i % 2 === 0 ? '#ffffff' : '#ffb800',
        gravity: 180
      });
    }
  }

  spawnEliminationFX(ev) {
    this.addShake(16);
    const { x, y, color, angle = 0, impactVx = 0, impactVy = 0 } = {
      x: ev.x,
      y: ev.y,
      color: ev.victimColor || '#ff2a85',
      angle: ev.angle || 0,
      impactVx: ev.impactVx || 0,
      impactVy: ev.impactVy || 0
    };

    // Dual expanding neon blast rings
    this.shockwaves.push({
      x,
      y,
      r: 10,
      maxR: 155,
      life: 0.52,
      maxLife: 0.52,
      color,
      width: 5
    });
    this.shockwaves.push({
      x,
      y,
      r: 4,
      maxR: 92,
      life: 0.36,
      maxLife: 0.36,
      color: '#ffffff',
      width: 3
    });

    // Shattered Cyber-Revolver Debris (Barrel, Cylinder, Grip, Frame shards)
    const parts = [
      { w: 28, h: 9, ox: 18, oy: -6 },
      { w: 16, h: 14, ox: 0, oy: -2 },
      { w: 12, h: 20, ox: -14, oy: 10 },
      { w: 14, h: 6, ox: 8, oy: 4 }
    ];
    parts.forEach((p, idx) => {
      const spreadA = (Math.PI * 2 * idx) / parts.length + (Math.random() - 0.5) * 0.8;
      this.shatterPieces.push({
        x: x + p.ox * 0.5,
        y: y + p.oy * 0.5,
        vx: impactVx * 0.22 + Math.cos(spreadA) * (150 + Math.random() * 140),
        vy: impactVy * 0.22 + Math.sin(spreadA) * (150 + Math.random() * 140) - 110,
        w: p.w,
        h: p.h,
        angle: angle + idx * 0.5,
        omega: (Math.random() > 0.5 ? 1 : -1) * (7 + Math.random() * 9),
        color,
        life: 1.65,
        maxLife: 1.65
      });
    });

    // High-energy spark burst
    for (let i = 0; i < 42; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 80 + Math.random() * 440;
      this.particles.push({
        x,
        y,
        vx: impactVx * 0.14 + Math.cos(a) * spd,
        vy: impactVy * 0.14 + Math.sin(a) * spd,
        size: 2.2 + Math.random() * 4.2,
        life: 0.35 + Math.random() * 0.45,
        maxLife: 0.8,
        color: i % 4 === 0 ? '#ffffff' : color,
        gravity: 320
      });
    }
  }

  updateFX(dt) {
    const clampedDt = Math.min(dt, 0.05);

    // Decay camera shake
    if (this.shakeAmount > 0) {
      this.shakeAmount = Math.max(0, this.shakeAmount - clampedDt * 38);
    }

    // Banner animation
    if (this.bannerTimer > 0) {
      this.bannerTimer -= clampedDt;
      this.bannerScale += (1.0 - this.bannerScale) * Math.min(1, clampedDt * 14);
    }

    // Ambient desert-cyber embers
    for (const e of this.embers) {
      e.x += e.vx * clampedDt;
      e.y += e.vy * clampedDt;
      if (e.x < 0) e.x = ARENA.WIDTH;
      if (e.y < 0) e.y = ARENA.HEIGHT;
    }

    // Particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.vy += (p.gravity || 0) * clampedDt;
      p.x += p.vx * clampedDt;
      p.y += p.vy * clampedDt;
      p.life -= clampedDt;
      if (p.life <= 0) this.particles.splice(i, 1);
    }

    // Shell casings
    for (let i = this.casings.length - 1; i >= 0; i--) {
      const c = this.casings[i];
      c.vy += 520 * clampedDt;
      c.x += c.vx * clampedDt;
      c.y += c.vy * clampedDt;
      c.angle += c.omega * clampedDt;
      c.life -= clampedDt;
      if (c.life <= 0 || c.y > ARENA.HEIGHT + 30) this.casings.splice(i, 1);
    }

    // Shattered gun debris
    for (let i = this.shatterPieces.length - 1; i >= 0; i--) {
      const s = this.shatterPieces[i];
      s.vy += 460 * clampedDt;
      s.x += s.vx * clampedDt;
      s.y += s.vy * clampedDt;
      s.angle += s.omega * clampedDt;
      s.life -= clampedDt;
      if (s.life <= 0) this.shatterPieces.splice(i, 1);
    }

    // Shockwaves
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const sw = this.shockwaves[i];
      sw.life -= clampedDt;
      const prog = 1 - Math.max(0, sw.life / sw.maxLife);
      sw.currR = sw.r + (sw.maxR - sw.r) * (1 - Math.pow(1 - prog, 3));
      if (sw.life <= 0) this.shockwaves.splice(i, 1);
    }
  }

  render(state, localSlot = -1, floorMode = 'repulsor') {
    const ctx = this.ctx;
    const now = performance.now() * 0.001;

    ctx.save();

    // Screen Shake offset
    if (this.shakeAmount > 0.2) {
      const sx = (Math.random() - 0.5) * 2 * this.shakeAmount;
      const sy = (Math.random() - 0.5) * 2 * this.shakeAmount;
      ctx.translate(sx, sy);
    }

    // 1. Cyber-Western Sky, Synth Sun, Mesas & Grid
    this.drawCyberWestBackdrop(ctx, now);

    // 2. Arena Neon Borders & Floor Mode Field
    this.drawArenaBoundaries(ctx, now, floorMode);

    if (state) {
      // 3. Electromagnetic Sky-Clamps during Countdown
      if (state.phase === 'countdown') {
        this.drawSkyClamps(ctx, state.guns, now);
      }

      // 4. Bullets & Plasma Trails
      this.drawBullets(ctx, state.bullets);

      // 5. Ejected Brass/Neon Casings & Shattered Gun Debris
      this.drawCasingsAndDebris(ctx);

      // 6. Active Dropping Cyber-Pistols
      for (const gun of state.guns) {
        if (!gun.alive) continue;
        this.drawCyberPistol(ctx, gun, gun.slot === localSlot, state.phase, now);
      }

      // 7. Sparks & Shockwaves
      this.drawParticlesAndShockwaves(ctx);

      // 8. Center Holographic Countdown / DRAW Banner
      this.drawCenterBanner(ctx);
    } else {
      // Attract-mode ambient particles on title screen
      this.drawParticlesAndShockwaves(ctx);
    }

    ctx.restore();
  }

  drawCyberWestBackdrop(ctx, now) {
    // Deep Cyber-Frontier Twilight Sky
    const skyGrad = ctx.createLinearGradient(0, 0, 0, ARENA.HEIGHT);
    skyGrad.addColorStop(0, '#05040d');
    skyGrad.addColorStop(0.48, '#120826');
    skyGrad.addColorStop(0.74, '#2b0b3a');
    skyGrad.addColorStop(1, '#090614');
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, ARENA.WIDTH, ARENA.HEIGHT);

    // Twinkling Cyber Stars
    for (const s of this.stars) {
      const alpha = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(now * s.speed + s.twinkle));
      ctx.fillStyle = `rgba(210, 235, 255, ${alpha.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Synthwave Outlaw Sunset Disc on Horizon
    const sunX = ARENA.WIDTH * 0.5;
    const sunY = 452;
    const sunR = 128;
    ctx.save();
    const sunGrad = ctx.createLinearGradient(0, sunY - sunR, 0, sunY + sunR);
    sunGrad.addColorStop(0, '#ffcc00');
    sunGrad.addColorStop(0.52, '#ff2a85');
    sunGrad.addColorStop(1, '#7a00ff');
    ctx.fillStyle = sunGrad;
    ctx.globalAlpha = 0.34;
    ctx.beginPath();
    ctx.arc(sunX, sunY, sunR, Math.PI, 0, false);
    ctx.lineTo(sunX + sunR, sunY + 35);
    ctx.lineTo(sunX - sunR, sunY + 35);
    ctx.closePath();
    ctx.fill();

    // Horizontal synth scan cutouts across lower sun
    ctx.fillStyle = '#220932';
    ctx.globalAlpha = 0.7;
    for (let sy = sunY - 26; sy < sunY + 30; sy += 13) {
      const h = 3 + (sy - (sunY - 26)) * 0.08;
      ctx.fillRect(sunX - sunR - 4, sy, sunR * 2 + 8, h);
    }
    ctx.restore();

    // Monument Valley Cyber-Western Mesa Silhouettes
    const horizonY = 485;
    ctx.save();
    ctx.fillStyle = '#0c061b';
    ctx.strokeStyle = 'rgba(255, 42, 133, 0.35)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(0, horizonY);
    // Left Mesa
    ctx.lineTo(95, horizonY);
    ctx.lineTo(125, 412);
    ctx.lineTo(235, 412);
    ctx.lineTo(265, horizonY);
    // Spire
    ctx.lineTo(355, horizonY);
    ctx.lineTo(368, 430);
    ctx.lineTo(385, 430);
    ctx.lineTo(398, horizonY);
    // Center Flatiron
    ctx.lineTo(860, horizonY);
    ctx.lineTo(885, 435);
    ctx.lineTo(955, 435);
    ctx.lineTo(980, horizonY);
    // Right Grand Butte
    ctx.lineTo(1045, horizonY);
    ctx.lineTo(1080, 398);
    ctx.lineTo(1185, 398);
    ctx.lineTo(1220, horizonY);
    ctx.lineTo(ARENA.WIDTH, horizonY);
    ctx.lineTo(ARENA.WIDTH, ARENA.HEIGHT);
    ctx.lineTo(0, ARENA.HEIGHT);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Perspective Neon Frontier Grid below horizon
    ctx.save();
    ctx.strokeStyle = 'rgba(0, 245, 255, 0.13)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    // Horizontal receding lines
    const gridDepth = ARENA.HEIGHT - horizonY;
    for (let i = 0; i <= 8; i++) {
      const p = Math.pow(i / 8, 1.75);
      const y = horizonY + p * gridDepth;
      ctx.moveTo(0, y);
      ctx.lineTo(ARENA.WIDTH, y);
    }
    // Radial perspective lines from vanishing point
    for (let i = -10; i <= 10; i++) {
      const topX = sunX + i * 44;
      const botX = sunX + i * 195;
      ctx.moveTo(topX, horizonY);
      ctx.lineTo(botX, ARENA.HEIGHT);
    }
    ctx.stroke();
    ctx.restore();

    // Floating desert-neon embers
    for (const e of this.embers) {
      ctx.fillStyle = e.color;
      ctx.globalAlpha = 0.35;
      ctx.fillRect(e.x, e.y, e.size, e.size);
    }
    ctx.globalAlpha = 1;
  }

  drawArenaBoundaries(ctx, now, floorMode) {
    const left = 26;
    const right = ARENA.WIDTH - 26;
    const top = 34;
    const bottom = ARENA.HEIGHT - 28;

    ctx.save();
    // Side & top energy rails
    ctx.strokeStyle = 'rgba(0, 245, 255, 0.28)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(left, bottom - 14);
    ctx.lineTo(left, top);
    ctx.lineTo(right, top);
    ctx.lineTo(right, bottom - 14);
    ctx.stroke();

    // Glowing corner brackets
    ctx.strokeStyle = '#00f5ff';
    ctx.lineWidth = 3;
    const bLen = 22;
    // Top-left
    ctx.beginPath();
    ctx.moveTo(left, top + bLen);
    ctx.lineTo(left, top);
    ctx.lineTo(left + bLen, top);
    // Top-right
    ctx.moveTo(right - bLen, top);
    ctx.lineTo(right, top);
    ctx.lineTo(right, top + bLen);
    ctx.stroke();

    // Bottom Floor Rail based on active Floor Mode
    const pulse = 0.65 + 0.35 * Math.sin(now * 5);
    let floorColor = '#00f5ff';
    let floorLabel = '▲ CYBER REPULSOR PAD — BOUNCES PISTOLS UP ▲';
    if (floorMode === 'loop') {
      floorColor = '#b84dff';
      floorLabel = '∞ SKY-DROP WARP RIFT — WRAPS TO TOP ∞';
    } else if (floorMode === 'hazard') {
      floorColor = '#ff2a55';
      floorLabel = '⚠ OVERLOAD LASER FLOOR — INSTANT ELIMINATION ⚠';
    }

    const grad = ctx.createLinearGradient(0, bottom - 26, 0, bottom + 6);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, floorMode === 'hazard'
      ? `rgba(255, 42, 85, ${(0.22 * pulse).toFixed(2)})`
      : floorMode === 'loop'
      ? `rgba(184, 77, 255, ${(0.22 * pulse).toFixed(2)})`
      : `rgba(0, 245, 255, ${(0.18 * pulse).toFixed(2)})`
    );
    ctx.fillStyle = grad;
    ctx.fillRect(left, bottom - 26, right - left, 28);

    ctx.strokeStyle = floorColor;
    ctx.lineWidth = floorMode === 'hazard' ? 3.2 : 2.4;
    ctx.setLineDash(floorMode === 'loop' ? [14, 10] : []);
    ctx.lineDashOffset = -now * 40;
    ctx.beginPath();
    ctx.moveTo(left, bottom);
    ctx.lineTo(right, bottom);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = floorColor;
    ctx.globalAlpha = 0.55;
    ctx.font = '600 11px "Orbitron", "Chakra Petch", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(floorLabel, ARENA.WIDTH * 0.5, bottom + 17);
    ctx.restore();
  }

  drawSkyClamps(ctx, guns, now) {
    ctx.save();
    for (const gun of guns) {
      if (!gun.alive) continue;
      // Tether beam from top rail (y=34) to pistol
      ctx.strokeStyle = gun.color;
      ctx.globalAlpha = 0.5 + 0.3 * Math.sin(now * 14);
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(gun.x, 34);
      ctx.lineTo(gun.x, gun.y - 16);
      ctx.stroke();
      ctx.setLineDash([]);

      // Mechanical clamp housing on top rail
      ctx.globalAlpha = 0.9;
      ctx.fillStyle = '#141829';
      ctx.strokeStyle = gun.color;
      ctx.lineWidth = 2;
      ctx.fillRect(gun.x - 16, 30, 32, 12);
      ctx.strokeRect(gun.x - 16, 30, 32, 12);
    }
    ctx.restore();
  }

  drawCyberPistol(ctx, gun, isLocal, phase, now) {
    const theme = OUTLAW_SLOTS[gun.slot % OUTLAW_SLOTS.length];
    const color = gun.color || theme.color;
    const fy = gun.flipY || 1;
    const recoilKick = (gun.recoilAnim || 0) * 6.5;

    ctx.save();
    ctx.translate(gun.x, gun.y);

    // 1. Cyber Shield Hexagon Aura if gun has >1 HP remaining
    if (gun.hp > 1) {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.fillStyle = theme.glow.replace('0.75', '0.10');
      ctx.lineWidth = 1.8;
      ctx.globalAlpha = 0.55 + 0.2 * Math.sin(now * 8);
      ctx.beginPath();
      const r = 38;
      for (let i = 0; i < 6; i++) {
        const a = (Math.PI / 3) * i + now * 0.8;
        const px = Math.cos(a) * r;
        const py = Math.sin(a) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // 2. Rotated Pistol Space
    ctx.save();
    ctx.rotate(gun.angle);
    ctx.scale(1, fy);
    ctx.translate(-recoilKick, 0);

    // Faint Dotted Laser Sight along barrel axis so spinning shots are skill-based & readable!
    if (phase === 'active' || phase === 'countdown') {
      const sightLen = isLocal ? 340 : 210;
      const sightGrad = ctx.createLinearGradient(44, -9, 44 + sightLen, -9);
      sightGrad.addColorStop(0, color);
      sightGrad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.strokeStyle = sightGrad;
      ctx.globalAlpha = isLocal ? 0.62 : 0.28;
      ctx.lineWidth = isLocal ? 1.8 : 1.2;
      ctx.setLineDash([7, 7]);
      ctx.beginPath();
      ctx.moveTo(44, -9);
      ctx.lineTo(44 + sightLen, -9);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    }

    // Neon Glow Shadow
    ctx.shadowColor = color;
    ctx.shadowBlur = (isLocal ? 16 : 10) * this.glow;

    // --- OUTLAW GRIP ---
    ctx.fillStyle = '#181426';
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-7, -2);
    ctx.lineTo(-22, 18);
    ctx.quadraticCurveTo(-24, 24, -17, 25);
    ctx.lineTo(-8, 22);
    ctx.lineTo(-1, 5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Grip neon inlay stripe
    ctx.strokeStyle = theme.core;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-10, 3);
    ctx.lineTo(-17, 19);
    ctx.stroke();

    // --- TRIGGER GUARD & TRIGGER ---
    ctx.strokeStyle = '#8b9bb4';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(-2, 4);
    ctx.quadraticCurveTo(5, 14, 12, 5);
    ctx.stroke();

    // Trigger finger blade
    ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.moveTo(4, 3);
    ctx.lineTo(2 - (gun.recoilAnim || 0) * 2.5, 9);
    ctx.stroke();

    // --- RECEIVER FRAME & BARREL SHROUD ---
    ctx.fillStyle = '#12172a';
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.1;
    ctx.beginPath();
    ctx.moveTo(-13, -13);
    ctx.lineTo(42, -13);     // Top barrel rail
    ctx.lineTo(44, -9);      // Muzzle crown
    ctx.lineTo(41, -4);      // Lower muzzle bevel
    ctx.lineTo(15, -4);      // Underlug
    ctx.lineTo(11, 3);       // Frame step
    ctx.lineTo(-9, 3);       // Lower receiver
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // --- REVOLVING 6-CHAMBER CYBER CYLINDER ---
    ctx.fillStyle = '#1e2540';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.3;
    ctx.fillRect(-4, -11, 15, 11);
    ctx.strokeRect(-4, -11, 15, 11);

    // Glowing cylinder flutes
    ctx.fillStyle = gun.ammo > 0 ? color : '#444b66';
    ctx.fillRect(-2, -9.5, 11, 2.5);
    ctx.fillRect(-2, -4.5, 11, 2.5);

    // --- GLOWING PLASMA BARREL VENTS ---
    ctx.shadowBlur = 0;
    ctx.fillStyle = gun.recoilAnim > 0.2 ? '#ffffff' : theme.core;
    for (let vx = 18; vx <= 34; vx += 6) {
      ctx.fillRect(vx, -10, 3.5, 3);
    }

    // Front neon optic blade
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(37, -13);
    ctx.lineTo(41, -17);
    ctx.lineTo(42, -13);
    ctx.closePath();
    ctx.fill();

    // Mechanical Hammer (snaps on recoil)
    const hammerAngle = -0.35 - (gun.recoilAnim || 0) * 0.65;
    ctx.save();
    ctx.translate(-11, -11);
    ctx.rotate(hammerAngle);
    ctx.fillStyle = color;
    ctx.fillRect(-5, -4, 6, 4);
    ctx.restore();

    ctx.restore(); // end rotated gun space

    // 3. Upright Callsign & Magazine Indicator Floating Above Pistol
    const labelY = -42;
    ctx.textAlign = 'center';
    ctx.font = isLocal
      ? '700 11px "Orbitron", "Chakra Petch", system-ui, sans-serif'
      : '600 10px "Orbitron", "Chakra Petch", system-ui, sans-serif';

    const tagText = isLocal ? `★ ${gun.name} (YOU)` : gun.name;
    ctx.fillStyle = 'rgba(7, 8, 18, 0.72)';
    const textW = ctx.measureText(tagText).width + 12;
    ctx.fillRect(-textW * 0.5, labelY - 11, textW, 15);

    ctx.fillStyle = isLocal ? '#ffffff' : color;
    ctx.fillText(tagText, 0, labelY);

    // Magazine ammo pips beneath name tag (blink red while overheated)
    const pipW = 5;
    const gap = 2.5;
    const totalW = PHYSICS.MAX_AMMO * pipW + (PHYSICS.MAX_AMMO - 1) * gap;
    let startX = -totalW * 0.5;
    for (let i = 0; i < PHYSICS.MAX_AMMO; i++) {
      ctx.fillStyle = i < gun.ammo ? color : 'rgba(255,255,255,0.16)';
      if (gun.overheat > 0) {
        const blink = 0.45 + 0.55 * Math.abs(Math.sin(performance.now() * 0.012));
        ctx.fillStyle = `rgba(255, 59, 48, ${blink.toFixed(2)})`;
      }
      ctx.fillRect(startX + i * (pipW + gap), labelY + 6, pipW, 3.2);
    }
    if (gun.overheat > 0) {
      ctx.fillStyle = '#ff3b30';
      ctx.fillText(`OVERHEAT ${gun.overheat.toFixed(1)}s`, 0, labelY + 22);
    }

    ctx.restore();
  }

  drawBullets(ctx, bullets) {
    if (!bullets || !bullets.length) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    for (const b of bullets) {
      const color = b.color || OUTLAW_SLOTS[(b.ownerSlot || 0) % OUTLAW_SLOTS.length].color;
      const angle = Math.atan2(b.vy, b.vx);
      const tailLen = 36;
      const tx = b.x - Math.cos(angle) * tailLen;
      const ty = b.y - Math.sin(angle) * tailLen;

      // Glowing outer plasma trail
      const grad = ctx.createLinearGradient(tx, ty, b.x, b.y);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(1, color);

      ctx.strokeStyle = grad;
      ctx.lineWidth = 7.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();

      // White-hot kinetic slug core
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(b.x - Math.cos(angle) * 12, b.y - Math.sin(angle) * 12);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }

    ctx.restore();
  }

  drawCasingsAndDebris(ctx) {
    // Ejected shell casings
    for (const c of this.casings) {
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.rotate(c.angle);
      ctx.globalAlpha = Math.min(1, c.life * 1.4);
      ctx.fillStyle = '#ffd166';
      ctx.fillRect(-4, -1.8, 8, 3.6);
      ctx.fillStyle = c.color;
      ctx.fillRect(1, -1.8, 3, 3.6);
      ctx.restore();
    }

    // Shattered gun debris on elimination
    for (const s of this.shatterPieces) {
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.rotate(s.angle);
      ctx.globalAlpha = Math.max(0, s.life / s.maxLife);
      ctx.fillStyle = '#15192e';
      ctx.strokeStyle = s.color;
      ctx.lineWidth = 1.8;
      ctx.fillRect(-s.w * 0.5, -s.h * 0.5, s.w, s.h);
      ctx.strokeRect(-s.w * 0.5, -s.h * 0.5, s.w, s.h);
      ctx.restore();
    }
  }

  drawParticlesAndShockwaves(ctx) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    for (const sw of this.shockwaves) {
      const alpha = Math.max(0, sw.life / sw.maxLife);
      ctx.strokeStyle = sw.color;
      ctx.globalAlpha = alpha * 0.85;
      ctx.lineWidth = sw.width * alpha + 0.8;
      ctx.beginPath();
      ctx.arc(sw.x, sw.y, sw.currR || sw.r, 0, Math.PI * 2);
      ctx.stroke();
    }

    for (const p of this.particles) {
      const alpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (0.4 + 0.6 * alpha), 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  drawCenterBanner(ctx) {
    if (this.bannerTimer <= 0 || !this.bannerText) return;
    ctx.save();
    const alpha = Math.min(1, this.bannerTimer * 3.2);
    ctx.translate(ARENA.WIDTH * 0.5, ARENA.HEIGHT * 0.42);
    ctx.scale(this.bannerScale, this.bannerScale);
    ctx.globalAlpha = alpha;

    ctx.font = '900 58px "Orbitron", "Chakra Petch", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = this.bannerColor;
    ctx.shadowBlur = 26 * this.glow;
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = this.bannerColor;
    ctx.lineWidth = 3;
    ctx.strokeText(this.bannerText, 0, 0);
    ctx.fillText(this.bannerText, 0, 0);

    ctx.restore();
  }
}
