(() => {
  "use strict";

  const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const rand = (min, max) => min + Math.random() * (max - min);

  // Deterministic seeded PRNG so the painted skyline & stars stay consistent
  function mulberry32(seed) {
    let a = seed >>> 0;
    return () => {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Helper to convert rgba(...) or hex color with multiplied alpha for silky feathered gradients
  function withAlpha(color, factor) {
    const m = color.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/);
    if (m) {
      const a = (m[4] === undefined ? 1 : parseFloat(m[4])) * factor;
      return `rgba(${m[1]}, ${m[2]}, ${m[3]}, ${a.toFixed(4)})`;
    }
    if (color.startsWith("#") && (color.length === 7 || color.length === 4)) {
      const hex = color.length === 4
        ? `#${color[1]}${color[1]}${color[2]}${color[2]}${color[3]}${color[3]}`
        : color;
      const r = parseInt(hex.slice(1, 3), 16);
      const g = parseInt(hex.slice(3, 5), 16);
      const b = parseInt(hex.slice(5, 7), 16);
      return `rgba(${r}, ${g}, ${b}, ${factor.toFixed(4)})`;
    }
    return color;
  }

  // Soft watercolor brush puff helper (silky smooth falloff — zero concentric rings)
  function paintBlob(ctx, x, y, rx, ry, color, alpha = 1, rot = 0) {
    ctx.save();
    ctx.translate(x, y);
    if (rot) ctx.rotate(rot);
    ctx.scale(1, ry / Math.max(1, rx));
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
    g.addColorStop(0, withAlpha(color, 1));
    g.addColorStop(0.35, withAlpha(color, 0.72));
    g.addColorStop(0.68, withAlpha(color, 0.25));
    g.addColorStop(1, withAlpha(color, 0));
    ctx.globalAlpha = alpha;
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  class RooftopScene {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d", { alpha: false });
      this.width = window.innerWidth;
      this.height = window.innerHeight;
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);

      // Interactive state controlled by app.js
      this.settings = {
        fireworkRate: 1, // 0 = sparse, 1 = gentle, 2 = festive
        lanternWarmth: 0.85,
        showWinterDust: true,
        soundEnabled: false,
      };

      // Audio context (lazy created on user interaction when enabled)
      this.audioCtx = null;
      this.chimeTimer = 0;

      // Pointer parallax
      this.pointer = { x: 0, y: 0, tx: 0, ty: 0 };

      // Dynamic entities
      this.rockets = [];
      this.particles = [];
      this.smokePuffs = [];
      this.shootingStars = [];
      this.steamPuffs = [];
      this.dustMotes = [];
      this.bokehOrbs = [];
      this.stars = [];
      this.buildings = [];
      this.lanterns = [];
      this.fairyLights = [];
      this.windows = [];
      this.trainX = -0.2;
      this.trainSpeed = 0.022;
      this.flashEnergy = 0;
      this.flashX = 0.5;
      this.flashY = 0.3;
      this.fireworkTimer = 0.8;
      this.shootingStarTimer = 6.5;
      this.steamTimer = 0;
      this.time = 0;
      this.lastTime = 0;
      this.rafId = null;

      // Offscreen cached painterly textures
      this.skyCache = document.createElement("canvas");
      this.grainPattern = null;

      this.createPaperGrain();
      this.resize();
      this.seedWorld();

      // Seed a couple of graceful initial fireworks so the opening view immediately glows
      this.burstAt(this.width * 0.24, this.height * 0.26, "willow", false);
      this.burstAt(this.width * 0.77, this.height * 0.29, "chrysanthemum", false);
      this.stepSimulation(0.28);

      this.bindEvents();
      this.lastTime = performance.now();
      this.loop(this.lastTime);
    }

    bindEvents() {
      this._onResize = () => this.resize();
      window.addEventListener("resize", this._onResize);

      this._onPointerMove = (e) => {
        const rect = this.canvas.getBoundingClientRect();
        const nx = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
        const ny = ((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 - 1;
        this.pointer.tx = clamp(nx, -1, 1);
        this.pointer.ty = clamp(ny, -1, 1);
      };
      window.addEventListener("pointermove", this._onPointerMove, { passive: true });
    }

    destroy() {
      cancelAnimationFrame(this.rafId);
      window.removeEventListener("resize", this._onResize);
      window.removeEventListener("pointermove", this._onPointerMove);
    }

    createPaperGrain() {
      const tile = document.createElement("canvas");
      tile.width = 220;
      tile.height = 220;
      const tctx = tile.getContext("2d");
      const img = tctx.createImageData(tile.width, tile.height);
      const rng = mulberry32(2027);
      for (let i = 0; i < img.data.length; i += 4) {
        const n = rng();
        const v = Math.floor(215 + (n - 0.5) * 60);
        img.data[i] = v;
        img.data[i + 1] = Math.floor(v * 0.96);
        img.data[i + 2] = Math.floor(v * 0.88);
        img.data[i + 3] = Math.floor(9 + rng() * 14);
      }
      tctx.putImageData(img, 0, 0);

      // Add subtle horizontal gouache brush strokes
      tctx.globalAlpha = 0.04;
      for (let i = 0; i < 42; i++) {
        const y = rng() * tile.height;
        const len = 30 + rng() * 90;
        tctx.strokeStyle = rng() > 0.5 ? "#fff3dc" : "#1f2a3f";
        tctx.lineWidth = 0.8 + rng() * 1.4;
        tctx.beginPath();
        tctx.moveTo(rng() * tile.width, y);
        tctx.lineTo(rng() * tile.width + len, y + (rng() - 0.5) * 3);
        tctx.stroke();
      }
      this.grainPattern = this.ctx.createPattern(tile, "repeat");
    }

    resize() {
      this.width = window.innerWidth;
      this.height = window.innerHeight;
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);

      this.canvas.width = Math.round(this.width * this.dpr);
      this.canvas.height = Math.round(this.height * this.dpr);
      this.canvas.style.width = `${this.width}px`;
      this.canvas.style.height = `${this.height}px`;
      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

      this.buildSkyCache();
      this.buildLanternLayout();
    }

    buildSkyCache() {
      const W = this.width;
      const H = this.height;
      this.skyCache.width = Math.max(1, Math.round(W));
      this.skyCache.height = Math.max(1, Math.round(H));
      const c = this.skyCache.getContext("2d");
      const rng = mulberry32(99123);

      // Base lush Ghibli night sky gradient
      const sky = c.createLinearGradient(0, 0, 0, H * 0.72);
      sky.addColorStop(0.0, "#071124");
      sky.addColorStop(0.24, "#0d1f3c");
      sky.addColorStop(0.46, "#163352");
      sky.addColorStop(0.66, "#2c4c63");
      sky.addColorStop(0.81, "#6d4e47");
      sky.addColorStop(0.92, "#bc7744");
      sky.addColorStop(1.0, "#ebb265");
      c.fillStyle = sky;
      c.fillRect(0, 0, W, H);

      // Subtle atmospheric deep-blue wash corners to frame center amber glow
      paintBlob(c, W * 0.16, H * 0.14, W * 0.38, H * 0.3, "rgba(18, 42, 78, 0.45)", 1);
      paintBlob(c, W * 0.84, H * 0.16, W * 0.4, H * 0.28, "rgba(22, 48, 84, 0.42)", 1);

      // Warm amber city light dome over horizon
      const dome = c.createRadialGradient(W * 0.52, H * 0.68, W * 0.04, W * 0.52, H * 0.66, W * 0.58);
      dome.addColorStop(0, "rgba(255, 206, 126, 0.52)");
      dome.addColorStop(0.35, "rgba(232, 148, 76, 0.26)");
      dome.addColorStop(0.7, "rgba(122, 74, 62, 0.09)");
      dome.addColorStop(1, "rgba(0, 0, 0, 0)");
      c.fillStyle = dome;
      c.fillRect(0, 0, W, H);

      // Painterly gouache sky brushstrokes (subtle organic texture)
      for (let i = 0; i < 65; i++) {
        const bx = rng() * W;
        const by = rng() * H * 0.52;
        const brx = W * (0.06 + rng() * 0.12);
        const bry = H * (0.015 + rng() * 0.04);
        const col = by < H * 0.26 ? "rgba(28, 62, 104, 0.12)" : "rgba(74, 96, 122, 0.1)";
        paintBlob(c, bx, by, brx, bry, col, 1, (rng() - 0.5) * 0.14);
      }

      // Billowing Ghibli cloud banks on lower-left and lower-right horizon
      // keeping the upper-center calm and spacious for "Happy New Year 2027"
      const drawCloudBank = (cx, cy, scale, count) => {
        for (let i = 0; i < count; i++) {
          const ox = (i / Math.max(1, count - 1) - 0.5) * scale * 2.2 + (rng() - 0.5) * 45;
          const oy = (rng() - 0.5) * scale * 0.32 - Math.sin((i / count) * Math.PI) * scale * 0.28;
          const rx = scale * (0.42 + rng() * 0.4);
          const ry = scale * (0.22 + rng() * 0.2);

          // Cool shaded top puff
          paintBlob(c, cx + ox, cy + oy - ry * 0.12, rx, ry, "rgba(38, 60, 88, 0.48)", 1);
          // Warm amber-peach backlit lower belly
          paintBlob(c, cx + ox, cy + oy + ry * 0.24, rx * 0.92, ry * 0.62, "rgba(224, 152, 92, 0.28)", 1);
          paintBlob(c, cx + ox + 8, cy + oy + ry * 0.32, rx * 0.64, ry * 0.36, "rgba(255, 212, 140, 0.22)", 1);
        }
      };

      drawCloudBank(W * 0.14, H * 0.52, Math.min(W, H) * 0.15, 7);
      drawCloudBank(W * 0.87, H * 0.50, Math.min(W, H) * 0.16, 7);
      drawCloudBank(W * 0.48, H * 0.59, Math.min(W, H) * 0.11, 6);

      // Soft delicate crescent moon nestled in upper-left sky (truly carved via offscreen canvas)
      const mx = W * 0.165;
      const my = H * 0.175;
      const mr = clamp(Math.min(W, H) * 0.024, 14, 24);
      paintBlob(c, mx, my, mr * 4.4, mr * 4.4, "rgba(255, 232, 178, 0.17)", 1);
      paintBlob(c, mx, my, mr * 2.1, mr * 2.1, "rgba(255, 238, 198, 0.24)", 1);

      const moonSize = Math.ceil(mr * 3);
      const moonCanvas = document.createElement("canvas");
      moonCanvas.width = moonSize;
      moonCanvas.height = moonSize;
      const mc = moonCanvas.getContext("2d");
      mc.translate(moonSize / 2, moonSize / 2);
      mc.rotate(-0.35);
      mc.fillStyle = "#fff4d6";
      mc.beginPath();
      mc.arc(0, 0, mr, 0, Math.PI * 2);
      mc.fill();
      mc.globalCompositeOperation = "destination-out";
      mc.beginPath();
      mc.arc(mr * 0.44, -mr * 0.18, mr * 0.88, 0, Math.PI * 2);
      mc.fill();
      c.drawImage(moonCanvas, mx - moonSize / 2, my - moonSize / 2);
    }

    seedWorld() {
      const rng = mulberry32(20261231);

      // Twinkling stars
      this.stars = [];
      for (let i = 0; i < 190; i++) {
        const y = Math.pow(rng(), 1.35) * 0.56;
        const size = rng() > 0.92 ? rand(1.7, 2.5) : rand(0.65, 1.5);
        const palette = ["#fff7e6", "#ffe7be", "#dcebff", "#f7f3eb"];
        this.stars.push({
          x: rng(),
          y,
          r: size,
          color: palette[Math.floor(rng() * palette.length)],
          phase: rng() * Math.PI * 2,
          speed: 0.7 + rng() * 2.1,
          bright: size > 1.65,
        });
      }

      // Layered city skyline buildings (3 depth tiers)
      this.buildings = [];
      this.windows = [];
      const tiers = [
        { count: 48, baseY: 0.655, minH: 0.045, maxH: 0.14, minW: 0.018, maxW: 0.042, shade: "#2d354c", depth: 0.25 },
        { count: 38, baseY: 0.70, minH: 0.055, maxH: 0.165, minW: 0.022, maxW: 0.048, shade: "#1f263a", depth: 0.5 },
        { count: 28, baseY: 0.755, minH: 0.05, maxH: 0.155, minW: 0.028, maxW: 0.058, shade: "#151a2b", depth: 0.8 },
      ];

      tiers.forEach((tier, tIdx) => {
        for (let i = 0; i < tier.count; i++) {
          const w = rand(tier.minW, tier.maxW);
          const x = (i / tier.count) * 1.08 - 0.04 + (rng() - 0.5) * 0.018;
          // Gently valley-dip the center so horizon & water reflection breathe nicely
          const centerDip = 1 - Math.exp(-Math.pow((x - 0.5) / 0.23, 2)) * 0.36;
          const h = (tier.minH + rng() * (tier.maxH - tier.minH)) * centerDip;
          const roofType = rng() > 0.78 ? "slanted" : rng() > 0.62 ? "stepped" : "flat";
          const hasBeacon = tIdx === 0 && rng() > 0.88 && h > 0.09;

          const b = {
            tier: tIdx,
            depth: tier.depth,
            x,
            w,
            h,
            baseY: tier.baseY,
            shade: tier.shade,
            roofType,
            hasBeacon,
            beaconPhase: rng() * Math.PI * 2,
          };
          this.buildings.push(b);

          // Tiny glowing apartment & office windows
          const cols = Math.max(2, Math.floor((w * 1200) / 13));
          const rows = Math.max(2, Math.floor((h * 800) / 16));
          const density = tIdx === 0 ? 0.32 : tIdx === 1 ? 0.42 : 0.48;
          const winColors = ["#ffd78a", "#ffbe6b", "#ffe9bd", "#f5a558", "#c8e0f0"];

          for (let r = 0; r < rows; r++) {
            for (let col = 0; col < cols; col++) {
              if (rng() > density) continue;
              const wc = rng() > 0.9 ? winColors[4] : winColors[Math.floor(rng() * 4)];
              this.windows.push({
                tier: tIdx,
                depth: tier.depth,
                x: x + ((col + 0.35) / cols) * w,
                y: tier.baseY - h + ((r + 0.45) / rows) * h,
                w: (w / cols) * 0.46,
                h: (h / rows) * 0.38,
                color: wc,
                baseAlpha: 0.32 + rng() * 0.62,
                twinklePhase: rng() * Math.PI * 2,
                twinkleSpeed: rng() > 0.8 ? 1.4 + rng() * 2.2 : 0.2 + rng() * 0.5,
              });
            }
          }
        }
      });

      // Soft warm foreground & horizon bokeh lights
      this.bokehOrbs = [];
      for (let i = 0; i < 24; i++) {
        const isLower = rng() > 0.32;
        this.bokehOrbs.push({
          x: isLower ? rng() : rng() > 0.5 ? rand(0.02, 0.26) : rand(0.74, 0.98),
          y: isLower ? rand(0.58, 0.94) : rand(0.14, 0.52),
          r: isLower ? rand(14, 42) : rand(18, 48),
          color: rng() > 0.35 ? "rgba(255, 206, 122, 1)" : rng() > 0.5 ? "rgba(255, 178, 102, 1)" : "rgba(255, 236, 196, 1)",
          alpha: rand(0.035, 0.095),
          phase: rng() * Math.PI * 2,
          driftX: rand(-0.004, 0.004),
          driftY: rand(-0.003, 0.003),
        });
      }

      // Soft winter dust motes / gentle floating embers
      this.dustMotes = [];
      for (let i = 0; i < 58; i++) {
        this.dustMotes.push({
          x: rng(),
          y: rng(),
          r: rand(0.8, 2.5),
          vx: rand(0.004, 0.015),
          vy: rand(0.008, 0.024),
          phase: rng() * Math.PI * 2,
          alpha: rand(0.16, 0.55),
          warm: rng() > 0.55,
        });
      }

      this.buildLanternLayout();
    }

    buildLanternLayout() {
      // Festoon warm lanterns gracefully framing LEFT and RIGHT upper corners
      // leaving the upper center wide open for "Happy New Year 2027"
      this.lanterns = [
        // Left catenary arc
        { x: 0.055, y: 0.145, r: 15, phase: 0.2, hue: "#ffcb72", type: "chochin" },
        { x: 0.115, y: 0.195, r: 12, phase: 1.4, hue: "#ffd990", type: "round" },
        { x: 0.185, y: 0.23, r: 14, phase: 2.3, hue: "#ffbe64", type: "chochin" },
        // Right catenary arc
        { x: 0.815, y: 0.225, r: 14, phase: 0.8, hue: "#ffc86d", type: "chochin" },
        { x: 0.885, y: 0.19, r: 12, phase: 2.1, hue: "#ffdc99", type: "round" },
        { x: 0.945, y: 0.14, r: 15, phase: 3.1, hue: "#ffbf66", type: "chochin" },
      ];

      // Smaller warm fairy bulbs strung along both edges
      this.fairyLights = [];
      for (let i = 0; i <= 10; i++) {
        const t = i / 10;
        const lx = lerp(-0.01, 0.25, t);
        const ly = lerp(0.08, 0.21, t) + Math.sin(t * Math.PI) * 0.048;
        this.fairyLights.push({ x: lx, y: ly, phase: i * 0.7, side: "left" });

        const rx = lerp(0.75, 1.01, t);
        const ry = lerp(0.21, 0.075, t) + Math.sin(t * Math.PI) * 0.048;
        this.fairyLights.push({ x: rx, y: ry, phase: i * 0.9 + 1.1, side: "right" });
      }
    }

    // ---- Sound synthesis (gentle ambient Web Audio, opt-in) ----
    ensureAudio() {
      if (!this.settings.soundEnabled) return null;
      if (!this.audioCtx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return null;
        this.audioCtx = new AudioCtx();
      }
      if (this.audioCtx.state === "suspended") {
        this.audioCtx.resume().catch(() => {});
      }
      return this.audioCtx;
    }

    playFireworkPop(distanceFactor = 0.7) {
      const ac = this.ensureAudio();
      if (!ac) return;
      const now = ac.currentTime;

      // Soft muffled distant boom
      const osc = ac.createOscillator();
      const gain = ac.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(115 * rand(0.9, 1.15), now);
      osc.frequency.exponentialRampToValueAtTime(34, now + 0.55);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.065 * distanceFactor, now + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.75);
      osc.connect(gain);
      gain.connect(ac.destination);
      osc.start(now);
      osc.stop(now + 0.78);

      // Delicate warm sparkle crackle
      const bufferSize = Math.floor(ac.sampleRate * 0.45);
      const buffer = ac.createBuffer(1, bufferSize, ac.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.28));
      }
      const noise = ac.createBufferSource();
      noise.buffer = buffer;
      const filter = ac.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.value = rand(1800, 3200);
      filter.Q.value = 1.6;
      const nGain = ac.createGain();
      nGain.gain.setValueAtTime(0.022 * distanceFactor, now + 0.04);
      nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.48);
      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(ac.destination);
      noise.start(now + 0.03);
    }

    playGentleChime() {
      const ac = this.ensureAudio();
      if (!ac) return;
      const scale = [392.0, 440.0, 523.25, 587.33, 659.25, 783.99]; // warm G pentatonic
      const freq = scale[Math.floor(Math.random() * scale.length)];
      const now = ac.currentTime;
      const osc = ac.createOscillator();
      const g = ac.createGain();
      osc.type = "triangle";
      osc.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.018, now + 0.08);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 2.6);
      osc.connect(g);
      g.connect(ac.destination);
      osc.start(now);
      osc.stop(now + 2.7);
    }

    // ---- Fireworks system ----
    launchFirework(targetX, targetY) {
      const startX = clamp(targetX + rand(-55, 55), this.width * 0.08, this.width * 0.92);
      const startY = this.height * 0.64;
      const distY = startY - targetY;
      const flightTime = clamp(distY / 420, 0.58, 1.05);
      const gravity = 280;
      const vx = (targetX - startX) / flightTime;
      const vy = (targetY - startY - 0.5 * gravity * flightTime * flightTime) / flightTime;

      this.rockets.push({
        x: startX,
        y: startY,
        vx,
        vy,
        gravity,
        life: 0,
        maxLife: flightTime,
        trail: [],
      });
    }

    launchFinale() {
      const count = 6;
      const positions = [0.18, 0.34, 0.66, 0.82, 0.27, 0.74];
      for (let i = 0; i < count; i++) {
        setTimeout(() => {
          const x = this.width * (positions[i] + rand(-0.04, 0.04));
          const y = this.height * rand(0.18, 0.38);
          this.launchFirework(x, y);
        }, i * 320);
      }
    }

    burstAt(x, y, forcedStyle = null, playSound = true) {
      const styles = ["willow", "chrysanthemum", "ring", "peony"];
      const style = forcedStyle || styles[Math.floor(Math.random() * styles.length)];

      // Rich warm golden & champagne palettes
      const palettes = [
        ["#fff6d6", "#ffd578", "#f3a847", "#d97a2c"],
        ["#fff3de", "#ffe09a", "#f2b866", "#d88a46"],
        ["#fffaea", "#ffd884", "#f8b468", "#e8845a"],
      ];
      const pal = palettes[Math.floor(Math.random() * palettes.length)];

      const baseScale = clamp(Math.min(this.width, this.height) / 860, 0.75, 1.28);
      const count = style === "willow" ? 68 : style === "ring" ? 56 : 74;

      // Soft backlit smoke cloud puff
      this.smokePuffs.push({
        x,
        y,
        r: 18 * baseScale,
        grow: 42 * baseScale,
        alpha: 0.22,
        life: 0,
        maxLife: 2.8,
        color: pal[1],
      });

      // Dynamic golden sky lighting wash
      this.flashEnergy = Math.min(1, this.flashEnergy + 0.58);
      this.flashX = x / Math.max(1, this.width);
      this.flashY = y / Math.max(1, this.height);

      for (let i = 0; i < count; i++) {
        const angle = (i / count) * Math.PI * 2 + rand(-0.05, 0.05);
        let speed = 1;
        let maxLife = 2.0;
        let gravity = 52;
        let drag = 0.968;
        let color = pal[i % pal.length];
        let twinkle = Math.random() > 0.45;
        let size = rand(1.7, 3.0) * baseScale;

        if (style === "willow") {
          speed = rand(72, 165) * baseScale;
          maxLife = rand(2.2, 3.4);
          gravity = 64;
          drag = 0.964;
          color = Math.random() > 0.35 ? "#ffd783" : "#fff1c8";
          twinkle = Math.random() > 0.3;
        } else if (style === "chrysanthemum") {
          speed = rand(120, 178) * baseScale * (i % 2 === 0 ? 1 : 0.62);
          maxLife = rand(1.6, 2.5);
          gravity = 46;
          drag = 0.966;
        } else if (style === "ring") {
          const isOuter = i % 2 === 0;
          speed = (isOuter ? 162 : 98) * baseScale + rand(-8, 8);
          maxLife = isOuter ? 2.1 : 1.75;
          gravity = 38;
          drag = 0.972;
          color = isOuter ? "#ffd884" : "#fff3d1";
          size = (isOuter ? 2.4 : 2.0) * baseScale;
        } else {
          speed = rand(55, 172) * baseScale;
          maxLife = rand(1.7, 2.7);
          gravity = 48;
          drag = 0.962;
        }

        this.particles.push({
          x,
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          gravity,
          drag,
          color,
          size,
          life: 0,
          maxLife,
          twinkle,
          twinklePhase: rand(0, Math.PI * 2),
          history: [{ x, y }],
          maxTrail: style === "willow" ? 11 : 7,
        });
      }

      if (playSound) {
        this.playFireworkPop(rand(0.55, 0.9));
      }
    }

    handleSkyClick(clientX, clientY) {
      const rect = this.canvas.getBoundingClientRect();
      const x = clientX - rect.left;
      const y = clientY - rect.top;
      if (y < this.height * 0.66) {
        this.burstAt(x, y, null, true);
      } else {
        this.launchFirework(x, this.height * rand(0.2, 0.36));
      }
    }

    stepSimulation(dt) {
      this.time += dt;

      // Smooth pointer parallax easing
      this.pointer.x = lerp(this.pointer.x, this.pointer.tx, Math.min(1, dt * 3.5));
      this.pointer.y = lerp(this.pointer.y, this.pointer.ty, Math.min(1, dt * 3.5));

      // Gentle ambient firework choreography
      if (this.settings.fireworkRate >= 0) {
        this.fireworkTimer -= dt;
        if (this.fireworkTimer <= 0) {
          const interval =
            this.settings.fireworkRate === 0
              ? rand(4.8, 7.6)
              : this.settings.fireworkRate === 1
                ? rand(2.2, 3.8)
                : rand(0.95, 1.85);
          this.fireworkTimer = interval;

          // Favor graceful left/right horizon arcs to preserve clean center sky
          const side = Math.random() > 0.5 ? 1 : -1;
          const tx =
            side < 0
              ? this.width * rand(0.14, 0.39)
              : this.width * rand(0.61, 0.86);
          const ty = this.height * rand(0.19, 0.41);
          this.launchFirework(tx, ty);
        }
      }

      // Occasional soft wind chime when audio is enabled
      if (this.settings.soundEnabled) {
        this.chimeTimer -= dt;
        if (this.chimeTimer <= 0) {
          this.chimeTimer = rand(3.2, 6.2);
          this.playGentleChime();
        }
      }

      // Occasional shooting star
      this.shootingStarTimer -= dt;
      if (this.shootingStarTimer <= 0) {
        this.shootingStarTimer = rand(9, 17);
        this.shootingStars.push({
          x: this.width * rand(0.2, 0.72),
          y: this.height * rand(0.05, 0.24),
          vx: rand(240, 340),
          vy: rand(75, 120),
          life: 0,
          maxLife: 0.95,
        });
      }

      // Rising gentle steam wisps from the friend's warm mug
      this.steamTimer -= dt;
      if (this.steamTimer <= 0) {
        this.steamTimer = 0.24;
        this.steamPuffs.push({
          x: rand(-2, 2),
          y: 0,
          vx: rand(5, 14),
          vy: rand(-22, -32),
          r: rand(3.5, 6),
          life: 0,
          maxLife: rand(1.8, 2.7),
          phase: rand(0, Math.PI * 2),
        });
      }

      // Decay flash energy softly
      this.flashEnergy *= Math.pow(0.28, dt);
      if (this.flashEnergy < 0.005) this.flashEnergy = 0;

      // Update distant gliding train
      this.trainX += this.trainSpeed * dt;
      if (this.trainX > 1.28) this.trainX = -0.28;

      // Update rockets
      for (let i = this.rockets.length - 1; i >= 0; i--) {
        const r = this.rockets[i];
        r.life += dt;
        r.vy += r.gravity * dt;
        r.x += r.vx * dt;
        r.y += r.vy * dt;
        r.trail.push({ x: r.x, y: r.y });
        if (r.trail.length > 14) r.trail.shift();

        if (r.life >= r.maxLife) {
          this.burstAt(r.x, r.y, null, true);
          this.rockets.splice(i, 1);
        }
      }

      // Update firework particles
      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        p.life += dt;
        if (p.life >= p.maxLife) {
          this.particles.splice(i, 1);
          continue;
        }
        const dragStep = Math.pow(p.drag, dt * 60);
        p.vx *= dragStep;
        p.vy *= dragStep;
        p.vy += p.gravity * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;

        p.history.push({ x: p.x, y: p.y });
        if (p.history.length > p.maxTrail) p.history.shift();
      }

      // Update smoke puffs
      for (let i = this.smokePuffs.length - 1; i >= 0; i--) {
        const s = this.smokePuffs[i];
        s.life += dt;
        s.r += s.grow * dt;
        s.x += 7 * dt;
        s.y -= 5 * dt;
        if (s.life >= s.maxLife) this.smokePuffs.splice(i, 1);
      }

      // Update shooting stars
      for (let i = this.shootingStars.length - 1; i >= 0; i--) {
        const st = this.shootingStars[i];
        st.life += dt;
        st.x += st.vx * dt;
        st.y += st.vy * dt;
        if (st.life >= st.maxLife) this.shootingStars.splice(i, 1);
      }

      // Update mug steam
      for (let i = this.steamPuffs.length - 1; i >= 0; i--) {
        const sm = this.steamPuffs[i];
        sm.life += dt;
        sm.x += (sm.vx + Math.sin(this.time * 2.4 + sm.phase) * 9) * dt;
        sm.y += sm.vy * dt;
        sm.r += 4.5 * dt;
        if (sm.life >= sm.maxLife) this.steamPuffs.splice(i, 1);
      }

      // Update bokeh drift
      for (const b of this.bokehOrbs) {
        b.x += b.driftX * dt;
        b.y += b.driftY * dt;
        if (b.x < -0.08) b.x = 1.08;
        if (b.x > 1.08) b.x = -0.08;
        if (b.y < 0.08) b.y = 0.96;
        if (b.y > 0.98) b.y = 0.12;
      }

      // Update soft winter dust
      for (const d of this.dustMotes) {
        d.x += (d.vx + Math.sin(this.time * 0.9 + d.phase) * 0.008) * dt;
        d.y += d.vy * dt;
        if (d.x > 1.04) d.x = -0.04;
        if (d.y > 1.04) {
          d.y = -0.04;
          d.x = Math.random();
        }
      }
    }

    // ---- Rendering ----
    draw(ctx = this.ctx, W = this.width, H = this.height) {
      const px = this.pointer.x;
      const py = this.pointer.y;

      // 1. Cached hand-painted sky wash + billowing twilight clouds
      ctx.drawImage(this.skyCache, 0, 0, W, H);

      // 2. Dynamic warm golden illumination cast onto the sky by active fireworks
      if (this.flashEnergy > 0.01) {
        const fx = this.flashX * W;
        const fy = this.flashY * H;
        const glow = ctx.createRadialGradient(fx, fy, 10, fx, fy, Math.max(W, H) * 0.42);
        glow.addColorStop(0, `rgba(255, 224, 152, ${0.26 * this.flashEnergy})`);
        glow.addColorStop(0.45, `rgba(242, 168, 76, ${0.12 * this.flashEnergy})`);
        glow.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = glow;
        ctx.fillRect(0, 0, W, H);
      }

      // 3. Twinkling starfield
      this.drawStars(ctx, W, H, px, py);

      // 4. Shooting stars
      this.drawShootingStars(ctx);

      // 5. Golden firework smoke puffs, launch trails, and bursts (behind foreground rooftop)
      this.drawFireworks(ctx, W, H);

      // 6. Distant rolling mountains & atmospheric golden mist
      this.drawMountains(ctx, W, H, px, py);

      // 7. Layered glowing city skyline + twinkling windows + shimmering river + gliding train
      this.drawCitySkyline(ctx, W, H, px, py);

      // 8. Midground warm atmospheric haze band
      const haze = ctx.createLinearGradient(0, H * 0.62, 0, H * 0.8);
      haze.addColorStop(0, "rgba(255, 198, 118, 0)");
      haze.addColorStop(0.55, `rgba(235, 164, 92, ${0.11 + this.flashEnergy * 0.06})`);
      haze.addColorStop(1, "rgba(25, 28, 44, 0.25)");
      ctx.fillStyle = haze;
      ctx.fillRect(0, H * 0.62, W, H * 0.2);

      // 9. Overhead swaying warm paper lanterns & festoon string lights (left & right framing)
      this.drawLanterns(ctx, W, H, px, py);

      // 10. Quiet hand-painted rooftop parapet, railing, plants, brass table lantern, and two friends
      this.drawRooftopAndFriends(ctx, W, H, px, py);

      // 11. Soft out-of-focus bokeh orbs
      this.drawBokeh(ctx, W, H, px, py);

      // 12. Subtle drifting winter dust motes / golden embers
      if (this.settings.showWinterDust) {
        this.drawWinterDust(ctx, W, H);
      }

      // 13. Delicate watercolor/gouache paper grain overlay
      if (this.grainPattern) {
        ctx.save();
        ctx.globalCompositeOperation = "overlay";
        ctx.globalAlpha = 0.28;
        ctx.fillStyle = this.grainPattern;
        ctx.fillRect(0, 0, W, H);
        ctx.restore();
      }
    }

    drawStars(ctx, W, H, px, py) {
      ctx.save();
      const ox = -px * 5;
      const oy = -py * 3;
      for (const s of this.stars) {
        const twinkle = 0.55 + 0.45 * Math.sin(this.time * s.speed + s.phase);
        const sx = s.x * W + ox;
        const sy = s.y * H + oy;
        ctx.globalAlpha = twinkle * (1 - s.y * 0.9);
        ctx.fillStyle = s.color;
        ctx.beginPath();
        ctx.arc(sx, sy, s.r, 0, Math.PI * 2);
        ctx.fill();

        if (s.bright && twinkle > 0.78) {
          ctx.globalAlpha = (twinkle - 0.7) * 1.4;
          ctx.strokeStyle = s.color;
          ctx.lineWidth = 0.9;
          const arm = s.r * 3.1;
          ctx.beginPath();
          ctx.moveTo(sx - arm, sy);
          ctx.lineTo(sx + arm, sy);
          ctx.moveTo(sx, sy - arm);
          ctx.lineTo(sx, sy + arm);
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    drawShootingStars(ctx) {
      ctx.save();
      for (const st of this.shootingStars) {
        const t = st.life / st.maxLife;
        const alpha = Math.sin(t * Math.PI) * 0.85;
        const tx = st.x - st.vx * 0.16;
        const ty = st.y - st.vy * 0.16;
        const g = ctx.createLinearGradient(tx, ty, st.x, st.y);
        g.addColorStop(0, "rgba(255, 240, 200, 0)");
        g.addColorStop(1, `rgba(255, 244, 214, ${alpha})`);
        ctx.strokeStyle = g;
        ctx.lineWidth = 2;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.lineTo(st.x, st.y);
        ctx.stroke();
      }
      ctx.restore();
    }

    drawFireworks(ctx, W, H) {
      ctx.save();

      // Backlit smoke clouds
      for (const s of this.smokePuffs) {
        const t = s.life / s.maxLife;
        const alpha = s.alpha * (1 - t) * (1 - t);
        paintBlob(ctx, s.x, s.y, s.r, s.r * 0.82, s.color, alpha);
      }

      // Additive bloom for radiant golden sparks
      ctx.globalCompositeOperation = "lighter";

      // Rockets ascending
      for (const r of this.rockets) {
        if (r.trail.length > 1) {
          ctx.strokeStyle = "rgba(255, 224, 152, 0.72)";
          ctx.lineWidth = 2;
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(r.trail[0].x, r.trail[0].y);
          for (let i = 1; i < r.trail.length; i++) {
            ctx.lineTo(r.trail[i].x, r.trail[i].y);
          }
          ctx.stroke();
        }
        paintBlob(ctx, r.x, r.y, 12, 12, "rgba(255, 236, 178, 0.85)", 1);
      }

      // Burst sparks with trailing silk tails
      for (const p of this.particles) {
        const t = p.life / p.maxLife;
        let alpha = Math.pow(1 - t, 1.35);
        if (p.twinkle && t > 0.35) {
          alpha *= 0.45 + 0.55 * Math.sin(this.time * 22 + p.twinklePhase);
        }

        if (p.history.length > 1) {
          ctx.beginPath();
          ctx.moveTo(p.history[0].x, p.history[0].y);
          for (let i = 1; i < p.history.length; i++) {
            ctx.lineTo(p.history[i].x, p.history[i].y);
          }
          ctx.strokeStyle = p.color;
          ctx.globalAlpha = alpha * 0.65;
          ctx.lineWidth = Math.max(0.8, p.size * 0.72);
          ctx.lineCap = "round";
          ctx.stroke();
        }

        ctx.globalAlpha = alpha;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (1 - t * 0.38), 0, Math.PI * 2);
        ctx.fill();

        // Tiny bright incandescent core near start of burst
        if (t < 0.4) {
          ctx.globalAlpha = alpha * 0.45;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * 2.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      ctx.restore();
    }

    drawMountains(ctx, W, H, px, py) {
      const drawRidge = (baseY, amp, freq, phase, color, depth) => {
        ctx.save();
        const ox = -px * 8 * depth;
        const oy = -py * 4 * depth;
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(-40 + ox, H);
        const steps = 64;
        for (let i = 0; i <= steps; i++) {
          const u = i / steps;
          const x = u * (W + 80) - 40 + ox;
          const h =
            Math.sin(u * freq + phase) * amp +
            Math.sin(u * freq * 2.3 + phase * 1.4) * (amp * 0.38) +
            Math.cos(u * 3.1 + 0.6) * (amp * 0.42);
          ctx.lineTo(x, baseY * H - Math.abs(h) + oy);
        }
        ctx.lineTo(W + 60 + ox, H);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      };

      drawRidge(0.64, H * 0.048, 5.2, 0.8, "#3e4257", 0.16);
      drawRidge(0.67, H * 0.036, 6.8, 2.3, "#2b3248", 0.28);
    }

    drawCitySkyline(ctx, W, H, px, py) {
      // Shimmering distant river / bay band mirroring golden horizon & fireworks
      const riverY = H * 0.695;
      const riverH = H * 0.11;
      const rg = ctx.createLinearGradient(0, riverY, 0, riverY + riverH);
      rg.addColorStop(0, "rgba(232, 166, 94, 0.36)");
      rg.addColorStop(0.45, "rgba(88, 72, 86, 0.45)");
      rg.addColorStop(1, "rgba(19, 26, 44, 0.92)");
      ctx.fillStyle = rg;
      ctx.fillRect(0, riverY, W, riverH);

      // Soft horizontal shimmering light reflections on the water
      ctx.save();
      for (let i = 0; i < 42; i++) {
        const u = (i * 0.071 + 0.03) % 1;
        const ry = riverY + 4 + ((i * 19) % Math.max(12, riverH * 0.82));
        const rw = 16 + ((i * 13) % 44);
        const pulse = 0.25 + 0.75 * Math.sin(this.time * 1.4 + i * 1.3);
        ctx.fillStyle = `rgba(255, 206, 128, ${0.12 * pulse + this.flashEnergy * 0.08})`;
        ctx.fillRect(u * W - rw * 0.5 + Math.sin(this.time + i) * 3, ry, rw, 1.8);
      }
      ctx.restore();

      // Delicate distant observation tower (nostalgic Tokyo/Yokohama-like silhouette) on right flank
      ctx.save();
      const tx = W * 0.795 - px * 11;
      const tyBase = H * 0.665 - py * 4;
      const towerH = H * 0.21;
      ctx.strokeStyle = "#262c42";
      ctx.fillStyle = "#262c42";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(tx - 16, tyBase);
      ctx.quadraticCurveTo(tx - 6, tyBase - towerH * 0.45, tx - 2, tyBase - towerH * 0.85);
      ctx.lineTo(tx + 2, tyBase - towerH * 0.85);
      ctx.quadraticCurveTo(tx + 6, tyBase - towerH * 0.45, tx + 16, tyBase);
      ctx.closePath();
      ctx.fill();
      // Deck + spire
      ctx.fillRect(tx - 9, tyBase - towerH * 0.66, 18, 5);
      ctx.fillStyle = "rgba(255, 208, 124, 0.72)";
      ctx.fillRect(tx - 7, tyBase - towerH * 0.652, 14, 2.2);
      ctx.beginPath();
      ctx.moveTo(tx, tyBase - towerH * 0.85);
      ctx.lineTo(tx, tyBase - towerH * 1.05);
      ctx.stroke();
      const blink = 0.45 + 0.55 * Math.sin(this.time * 2.4);
      paintBlob(ctx, tx, tyBase - towerH * 1.05, 6.5, 6.5, `rgba(255, 138, 108, ${0.28 + blink * 0.42})`, 1);
      ctx.fillStyle = `rgba(255, 214, 196, ${0.45 + blink * 0.45})`;
      ctx.beginPath();
      ctx.arc(tx, tyBase - towerH * 1.05, 1.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Buildings by tier
      for (let t = 0; t < 3; t++) {
        const ox = -px * 16 * (t * 0.35 + 0.28);
        const oy = -py * 6 * (t * 0.35 + 0.28);

        for (const b of this.buildings) {
          if (b.tier !== t) continue;
          const x = b.x * W + ox;
          const w = b.w * W;
          const h = b.h * H;
          const yBottom = b.baseY * H + oy;
          const yTop = yBottom - h;

          ctx.fillStyle = b.shade;
          ctx.beginPath();
          if (b.roofType === "slanted") {
            ctx.moveTo(x, yBottom);
            ctx.lineTo(x, yTop + 6);
            ctx.lineTo(x + w * 0.5, yTop - 5);
            ctx.lineTo(x + w, yTop + 6);
            ctx.lineTo(x + w, yBottom);
          } else if (b.roofType === "stepped") {
            ctx.moveTo(x, yBottom);
            ctx.lineTo(x, yTop + 8);
            ctx.lineTo(x + w * 0.2, yTop + 8);
            ctx.lineTo(x + w * 0.2, yTop);
            ctx.lineTo(x + w * 0.8, yTop);
            ctx.lineTo(x + w * 0.8, yTop + 8);
            ctx.lineTo(x + w, yTop + 8);
            ctx.lineTo(x + w, yBottom);
          } else {
            ctx.rect(x, yTop, w, h);
          }
          ctx.closePath();
          ctx.fill();

          // Subtle warm golden rim glow on roof tops from horizon & fireworks
          ctx.strokeStyle = `rgba(242, 186, 108, ${0.08 + this.flashEnergy * 0.12})`;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(x, yTop + (b.roofType === "flat" ? 0 : 6));
          ctx.lineTo(x + w, yTop + (b.roofType === "flat" ? 0 : 6));
          ctx.stroke();

          if (b.hasBeacon) {
            const ba = 0.35 + 0.65 * Math.sin(this.time * 2.2 + b.beaconPhase);
            paintBlob(ctx, x + w * 0.5, yTop - 4, 5.5, 5.5, `rgba(255, 110, 88, ${ba})`, 1);
          }
        }

        // Lit windows for this tier
        ctx.save();
        for (const win of this.windows) {
          if (win.tier !== t) continue;
          const tw = 0.72 + 0.28 * Math.sin(this.time * win.twinkleSpeed + win.twinklePhase);
          ctx.globalAlpha = win.baseAlpha * tw;
          ctx.fillStyle = win.color;
          ctx.fillRect(
            win.x * W + ox,
            win.y * H + oy,
            Math.max(1.6, win.w * W),
            Math.max(1.5, win.h * H)
          );
        }
        ctx.restore();

        // Elevated commuter train gliding peacefully across midground viaduct after tier 1
        if (t === 1) {
          this.drawDistantTrain(ctx, W, H, ox, oy);
        }
      }
    }

    drawDistantTrain(ctx, W, H, ox, oy) {
      const vy = H * 0.708 + oy;
      // Viaduct beam
      ctx.fillStyle = "#161b2c";
      ctx.fillRect(0, vy, W, 5);
      // Tiny streetlights along bridge
      for (let i = 0; i < 18; i++) {
        const lx = ((i / 17) * W) + ox * 0.6;
        paintBlob(ctx, lx, vy - 2, 7, 5, "rgba(255, 206, 128, 0.32)", 1);
      }

      // Warm lit train cars
      const trainX = this.trainX * W + ox;
      const carW = 24;
      const gap = 3;
      const cars = 6;
      for (let c = 0; c < cars; c++) {
        const cx = trainX - c * (carW + gap);
        ctx.fillStyle = "#1a2034";
        ctx.fillRect(cx, vy - 6, carW, 5.5);
        ctx.fillStyle = "rgba(255, 224, 152, 0.92)";
        for (let w = 0; w < 4; w++) {
          ctx.fillRect(cx + 2.5 + w * 5.3, vy - 4.5, 3.6, 2.3);
        }
      }
      // Subtle headlight glow
      paintBlob(ctx, trainX + carW + 3, vy - 3, 18, 7, "rgba(255, 232, 178, 0.38)", 1);
    }

    drawLanterns(ctx, W, H, px, py) {
      const ox = -px * 26;
      const oy = -py * 12;
      const warmth = this.settings.lanternWarmth;

      ctx.save();
      // Left & right weathered wooden poles rising at screen edges
      const leftPoleX = W * 0.015 + ox;
      const rightPoleX = W * 0.985 + ox;
      ctx.strokeStyle = "#1d1a26";
      ctx.lineWidth = clamp(W * 0.009, 8, 14);
      ctx.beginPath();
      ctx.moveTo(leftPoleX, H * 0.95);
      ctx.lineTo(leftPoleX + 8, H * 0.04 + oy);
      ctx.moveTo(rightPoleX, H * 0.95);
      ctx.lineTo(rightPoleX - 8, H * 0.035 + oy);
      ctx.stroke();

      // Gentle catenary cables
      ctx.strokeStyle = "rgba(26, 22, 34, 0.85)";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(leftPoleX + 6, H * 0.08 + oy);
      ctx.quadraticCurveTo(W * 0.11 + ox, H * 0.25 + oy, W * 0.25 + ox, H * 0.21 + oy);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(rightPoleX - 6, H * 0.075 + oy);
      ctx.quadraticCurveTo(W * 0.89 + ox, H * 0.25 + oy, W * 0.75 + ox, H * 0.21 + oy);
      ctx.stroke();

      // Small glowing fairy bulbs
      for (const fl of this.fairyLights) {
        const fx = fl.x * W + ox;
        const fy = fl.y * H + oy;
        const pulse = 0.78 + 0.22 * Math.sin(this.time * 2.2 + fl.phase);
        paintBlob(ctx, fx, fy, 11 * warmth, 11 * warmth, `rgba(255, 206, 122, ${0.28 * pulse * warmth})`, 1);
        ctx.fillStyle = "#fff1c9";
        ctx.beginPath();
        ctx.arc(fx, fy, 2.3, 0, Math.PI * 2);
        ctx.fill();
      }

      // Warm swaying paper lanterns
      for (const l of this.lanterns) {
        const sway = Math.sin(this.time * 1.15 + l.phase) * 0.095;
        const anchorX = l.x * W + ox;
        const anchorY = l.y * H + oy - 16;

        ctx.save();
        ctx.translate(anchorX, anchorY);
        ctx.rotate(sway);

        // Short hanging cord
        ctx.strokeStyle = "#1f1924";
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, 12);
        ctx.stroke();

        const cy = 12 + l.r;
        const r = l.r;
        const breathe = 0.9 + 0.1 * Math.sin(this.time * 2.0 + l.phase * 1.7);

        // Large warm halo glow
        paintBlob(ctx, 0, cy, r * 4.4 * warmth, r * 4.4 * warmth, `rgba(255, 178, 86, ${0.26 * breathe * warmth})`, 1);
        paintBlob(ctx, 0, cy, r * 2.3 * warmth, r * 2.3 * warmth, `rgba(255, 214, 128, ${0.42 * breathe * warmth})`, 1);

        // Lantern paper body
        const lg = ctx.createRadialGradient(-r * 0.15, cy - r * 0.15, r * 0.1, 0, cy, r * 1.05);
        lg.addColorStop(0, "#fff8e1");
        lg.addColorStop(0.55, l.hue);
        lg.addColorStop(1, "#c96f32");
        ctx.fillStyle = lg;
        ctx.beginPath();
        if (l.type === "chochin") {
          ctx.ellipse(0, cy, r * 0.86, r * 1.06, 0, 0, Math.PI * 2);
        } else {
          ctx.arc(0, cy, r * 0.92, 0, Math.PI * 2);
        }
        ctx.fill();

        // Delicate bamboo ribs on paper lantern
        if (l.type === "chochin") {
          ctx.strokeStyle = "rgba(128, 62, 26, 0.35)";
          ctx.lineWidth = 0.9;
          for (let rib = -1; rib <= 1; rib++) {
            const ry = cy + rib * r * 0.42;
            const rw = r * (rib === 0 ? 0.84 : 0.72);
            ctx.beginPath();
            ctx.moveTo(-rw, ry);
            ctx.quadraticCurveTo(0, ry + 3, rw, ry);
            ctx.stroke();
          }
          // Top & bottom dark wooden caps
          ctx.fillStyle = "#2b1d1c";
          ctx.fillRect(-r * 0.42, cy - r * 1.12, r * 0.84, 3.8);
          ctx.fillRect(-r * 0.38, cy + r * 0.98, r * 0.76, 3.8);
        }

        ctx.restore();
      }
      ctx.restore();
    }

    drawRooftopAndFriends(ctx, W, H, px, py) {
      const ox = -px * 32;
      const oy = -py * 15;
      const warmth = this.settings.lanternWarmth;

      // Grounding baseline for rooftop ledge
      const ledgeY = H * 0.805 + oy;
      const deckY = H * 0.90 + oy;

      ctx.save();

      // 1. Iron rooftop guardrail behind the parapet
      ctx.strokeStyle = "#171c2b";
      ctx.lineWidth = 2.6;
      const railTop = ledgeY - Math.max(24, H * 0.042);
      ctx.beginPath();
      ctx.moveTo(-60 + ox, railTop);
      ctx.lineTo(W + 60 + ox, railTop + 4);
      ctx.stroke();

      ctx.lineWidth = 1.6;
      const posts = 18;
      for (let i = 0; i <= posts; i++) {
        const rx = (i / posts) * (W + 120) - 60 + ox;
        ctx.beginPath();
        ctx.moveTo(rx, railTop);
        ctx.lineTo(rx, ledgeY + 2);
        ctx.stroke();
      }

      // Warm golden glint along top rail from fireworks & lanterns
      ctx.strokeStyle = `rgba(255, 212, 140, ${0.18 + this.flashEnergy * 0.25})`;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(-60 + ox, railTop - 0.5);
      ctx.lineTo(W + 60 + ox, railTop + 3.5);
      ctx.stroke();

      // 2. Rooftop ledge top surface (terracotta-weathered concrete)
      const capGrad = ctx.createLinearGradient(0, ledgeY - 2, 0, deckY + 20);
      capGrad.addColorStop(0, "#3a3543");
      capGrad.addColorStop(0.28, "#292634");
      capGrad.addColorStop(1, "#14141f");
      ctx.fillStyle = capGrad;
      ctx.beginPath();
      ctx.moveTo(-60 + ox, ledgeY);
      ctx.quadraticCurveTo(W * 0.5 + ox, ledgeY - 8, W + 60 + ox, ledgeY + 4);
      ctx.lineTo(W + 60 + ox, H + 40);
      ctx.lineTo(-60 + ox, H + 40);
      ctx.closePath();
      ctx.fill();

      // Warm parapet bevel edge catching lantern & firework glow
      ctx.strokeStyle = `rgba(246, 186, 108, ${0.26 * warmth + this.flashEnergy * 0.28})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-60 + ox, ledgeY + 1);
      ctx.quadraticCurveTo(W * 0.5 + ox, ledgeY - 7, W + 60 + ox, ledgeY + 5);
      ctx.stroke();

      // Subtle painted concrete texture patches & tile seams
      ctx.strokeStyle = "rgba(12, 12, 20, 0.35)";
      ctx.lineWidth = 1.2;
      for (let i = 1; i < 12; i++) {
        const sx = (i / 12) * W + ox;
        ctx.beginPath();
        ctx.moveTo(sx, ledgeY - 3);
        ctx.lineTo(sx - (sx - W * 0.5) * 0.08, H + 20);
        ctx.stroke();
      }

      // Cozy rooftop foreground floor deck tint
      const deckGrad = ctx.createLinearGradient(0, deckY, 0, H);
      deckGrad.addColorStop(0, "#1c1a27");
      deckGrad.addColorStop(1, "#0c0c15");
      ctx.fillStyle = deckGrad;
      ctx.fillRect(-60 + ox, deckY, W + 120, H - deckY + 60);

      // 3. Left rooftop terracotta potted plants (hand-painted leafy Ghibli silhouettes)
      const scale = clamp(Math.min(W, H) / 760, 0.72, 1.32);
      this.drawPottedPlant(ctx, W * 0.14 + ox, ledgeY + 46 * scale, 1.05 * scale, "#284038", "#42624c");
      this.drawPottedPlant(ctx, W * 0.21 + ox, ledgeY + 62 * scale, 0.76 * scale, "#2a3b34", "#4b694f");

      // Right rooftop wooden crate & trailing plant
      ctx.save();
      const boxX = W * 0.805 + ox;
      const boxY = ledgeY + 26 * scale;
      ctx.fillStyle = "#2b2123";
      ctx.fillRect(boxX, boxY, 74 * scale, 52 * scale);
      ctx.strokeStyle = "#473530";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(boxX + 3 * scale, boxY + 4 * scale, 68 * scale, 44 * scale);
      ctx.beginPath();
      ctx.moveTo(boxX + 3 * scale, boxY + 20 * scale);
      ctx.lineTo(boxX + 71 * scale, boxY + 20 * scale);
      ctx.moveTo(boxX + 3 * scale, boxY + 34 * scale);
      ctx.lineTo(boxX + 71 * scale, boxY + 34 * scale);
      ctx.stroke();
      ctx.restore();
      this.drawPottedPlant(ctx, W * 0.855 + ox, ledgeY + 26 * scale, 0.92 * scale, "#273b36", "#44654f");

      // 4. Cozy plaid blanket draped beneath the two friends
      const fx = W * 0.495 + ox;
      const fy = ledgeY + 4 * scale;
      this.drawBlanket(ctx, fx, fy, scale);

      // 5. Warm glowing brass table lantern resting beside them (major storytelling light source!)
      const lampX = fx - 148 * scale;
      const lampY = fy - 2 * scale;
      this.drawDeskLantern(ctx, lampX, lampY, scale, warmth);

      // Warm golden light spilled onto rooftop edge near lantern & friends
      paintBlob(
        ctx,
        lampX + 42 * scale,
        fy + 16 * scale,
        175 * scale * warmth,
        52 * scale,
        `rgba(255, 182, 92, ${0.24 * warmth})`,
        1
      );

      // 6. The two friends sitting side by side, looking out at the skyline & fireworks
      this.drawFriends(ctx, fx, fy, scale, warmth);

      ctx.restore();
    }

    drawPottedPlant(ctx, x, y, s, darkLeaf, lightLeaf) {
      ctx.save();
      ctx.translate(x, y);

      // Painterly foliage cluster
      const leaves = [
        { ox: -16, oy: -48, rx: 14, ry: 22, rot: -0.45, c: darkLeaf },
        { ox: 14, oy: -46, rx: 13, ry: 20, rot: 0.48, c: darkLeaf },
        { ox: 0, oy: -58, rx: 15, ry: 24, rot: 0.06, c: lightLeaf },
        { ox: -24, oy: -34, rx: 12, ry: 16, rot: -0.78, c: lightLeaf },
        { ox: 24, oy: -32, rx: 11, ry: 15, rot: 0.72, c: lightLeaf },
        { ox: -4, oy: -38, rx: 16, ry: 18, rot: -0.1, c: darkLeaf },
      ];
      for (const lf of leaves) {
        ctx.save();
        ctx.translate(lf.ox * s, lf.oy * s);
        ctx.rotate(lf.rot);
        ctx.fillStyle = lf.c;
        ctx.beginPath();
        ctx.ellipse(0, 0, lf.rx * s, lf.ry * s, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Soft warm rim highlight on top leaves from lanterns/fireworks
      paintBlob(ctx, 2 * s, -62 * s, 26 * s, 12 * s, `rgba(255, 206, 128, ${0.14 + this.flashEnergy * 0.16})`, 1);

      // Terracotta pot
      ctx.fillStyle = "#5c342b";
      ctx.beginPath();
      ctx.moveTo(-22 * s, -22 * s);
      ctx.lineTo(22 * s, -22 * s);
      ctx.lineTo(16 * s, 18 * s);
      ctx.lineTo(-16 * s, 18 * s);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = "#764234";
      ctx.fillRect(-24 * s, -27 * s, 48 * s, 8 * s);

      ctx.restore();
    }

    drawBlanket(ctx, fx, fy, s) {
      ctx.save();
      ctx.translate(fx, fy);

      ctx.fillStyle = "#5d2e33";
      ctx.beginPath();
      ctx.moveTo(-116 * s, -4 * s);
      ctx.quadraticCurveTo(0, -10 * s, 118 * s, -2 * s);
      ctx.lineTo(126 * s, 28 * s);
      ctx.quadraticCurveTo(64 * s, 34 * s, 10 * s, 26 * s);
      ctx.quadraticCurveTo(-56 * s, 35 * s, -118 * s, 24 * s);
      ctx.closePath();
      ctx.fill();

      // Soft cozy plaid checks
      ctx.save();
      ctx.clip();
      ctx.strokeStyle = "rgba(232, 188, 122, 0.24)";
      ctx.lineWidth = 3 * s;
      for (let i = -108; i <= 116; i += 24) {
        ctx.beginPath();
        ctx.moveTo(i * s, -12 * s);
        ctx.lineTo((i + 6) * s, 38 * s);
        ctx.stroke();
      }
      ctx.strokeStyle = "rgba(248, 224, 184, 0.16)";
      ctx.lineWidth = 2 * s;
      ctx.beginPath();
      ctx.moveTo(-124 * s, 10 * s);
      ctx.lineTo(130 * s, 12 * s);
      ctx.moveTo(-124 * s, 22 * s);
      ctx.lineTo(130 * s, 24 * s);
      ctx.stroke();
      ctx.restore();

      ctx.restore();
    }

    drawDeskLantern(ctx, x, y, s, warmth) {
      const flicker = 0.92 + 0.08 * Math.sin(this.time * 7.4) + 0.04 * Math.sin(this.time * 13.1);
      ctx.save();
      ctx.translate(x, y);

      // Rich warm radial spill
      paintBlob(ctx, 0, -16 * s, 92 * s * warmth, 76 * s * warmth, `rgba(255, 178, 86, ${0.34 * flicker * warmth})`, 1);
      paintBlob(ctx, 0, -16 * s, 38 * s * warmth, 38 * s * warmth, `rgba(255, 224, 146, ${0.6 * flicker * warmth})`, 1);

      // Glass body
      ctx.fillStyle = "#ffe8b4";
      ctx.beginPath();
      ctx.roundRect(-10 * s, -28 * s, 20 * s, 26 * s, 5 * s);
      ctx.fill();

      // Inner warm flame core
      ctx.fillStyle = "#fffaf0";
      ctx.beginPath();
      ctx.ellipse(0, -13 * s, 4 * s * flicker, 6.5 * s * flicker, 0, 0, Math.PI * 2);
      ctx.fill();

      // Brass cap, base, and handle arch
      ctx.fillStyle = "#2b2021";
      ctx.fillRect(-13 * s, -4 * s, 26 * s, 6 * s);
      ctx.fillRect(-12 * s, -32 * s, 24 * s, 5 * s);
      ctx.strokeStyle = "#3a2925";
      ctx.lineWidth = 2 * s;
      ctx.beginPath();
      ctx.arc(0, -32 * s, 11 * s, Math.PI, 0);
      ctx.stroke();

      ctx.restore();
    }

    drawFriends(ctx, fx, fy, s, warmth) {
      const rimAlpha = clamp(0.42 * warmth + this.flashEnergy * 0.45, 0.25, 0.92);
      const sway = Math.sin(this.time * 1.65) * 3.5 * s;

      // Friendly gap between the two buddies with a cozy thermos & snack cup resting between them
      ctx.save();
      ctx.translate(fx - 2 * s, fy - 2 * s);
      // Thermos flask
      ctx.fillStyle = "#c98b49";
      ctx.beginPath();
      ctx.roundRect(-8 * s, -28 * s, 16 * s, 28 * s, 4 * s);
      ctx.fill();
      ctx.fillStyle = "#3c2a24";
      ctx.beginPath();
      ctx.roundRect(-9 * s, -34 * s, 18 * s, 8 * s, 3 * s);
      ctx.fill();
      ctx.fillStyle = `rgba(255, 226, 160, ${rimAlpha * 0.55})`;
      ctx.fillRect(-6 * s, -24 * s, 3 * s, 20 * s);
      // Small ceramic mug beside thermos
      ctx.fillStyle = "#efe0c4";
      ctx.beginPath();
      ctx.roundRect(12 * s, -13 * s, 12 * s, 12 * s, 3 * s);
      ctx.fill();
      ctx.restore();

      // ---------- BOY (Left — upright relaxed posture, olive puffer jacket, mustard scarf, short tousled hair) ----------
      ctx.save();
      ctx.translate(fx - 64 * s, fy);

      // Seated legs hanging comfortably over the rooftop ledge
      ctx.fillStyle = "#1f2433";
      ctx.beginPath();
      ctx.roundRect(-24 * s, 12 * s, 18 * s, 56 * s, 7 * s);
      ctx.roundRect(-2 * s, 12 * s, 18 * s, 54 * s, 7 * s);
      ctx.fill();

      // Slightly broader olive/forest winter puffer jacket torso (upright buddy pose)
      const jacket1 = ctx.createLinearGradient(-36 * s, -86 * s, 30 * s, 14 * s);
      jacket1.addColorStop(0, "#4a5d48");
      jacket1.addColorStop(0.55, "#334438");
      jacket1.addColorStop(1, "#222f2a");
      ctx.fillStyle = jacket1;
      ctx.beginPath();
      ctx.moveTo(-32 * s, 16 * s);
      ctx.quadraticCurveTo(-38 * s, -48 * s, -24 * s, -76 * s);
      ctx.quadraticCurveTo(0, -84 * s, 24 * s, -75 * s);
      ctx.quadraticCurveTo(35 * s, -44 * s, 29 * s, 16 * s);
      ctx.closePath();
      ctx.fill();

      // Subtle puffer horizontal stitch seams
      ctx.strokeStyle = "rgba(18, 25, 22, 0.48)";
      ctx.lineWidth = 1.6 * s;
      for (const py of [-52, -30, -8]) {
        ctx.beginPath();
        ctx.moveTo(-31 * s, py * s);
        ctx.quadraticCurveTo(0, (py + 5) * s, 29 * s, py * s);
        ctx.stroke();
      }

      // Warm golden rim light on jacket shoulder & top edge
      ctx.strokeStyle = `rgba(255, 212, 134, ${rimAlpha * 0.78})`;
      ctx.lineWidth = 2.6 * s;
      ctx.beginPath();
      ctx.moveTo(-28 * s, -12 * s);
      ctx.quadraticCurveTo(-35 * s, -52 * s, -22 * s, -76 * s);
      ctx.quadraticCurveTo(-2 * s, -82 * s, 20 * s, -74 * s);
      ctx.stroke();

      // Fluttering mustard-cream knit scarf tails
      ctx.fillStyle = "#c9964a";
      ctx.beginPath();
      ctx.moveTo(-8 * s, -72 * s);
      ctx.quadraticCurveTo(-24 * s + sway * 0.6, -50 * s, -34 * s + sway * 1.35, -24 * s);
      ctx.lineTo(-22 * s + sway * 1.25, -20 * s);
      ctx.quadraticCurveTo(-12 * s + sway * 0.5, -46 * s, 2 * s, -68 * s);
      ctx.closePath();
      ctx.fill();

      // Scarf wrap around neck
      ctx.fillStyle = "#e0af5d";
      ctx.beginPath();
      ctx.ellipse(0, -78 * s, 20 * s, 9 * s, -0.02, 0, Math.PI * 2);
      ctx.fill();

      // Head upright looking out toward the fireworks (no romantic lean)
      ctx.save();
      ctx.translate(0, -101 * s);
      ctx.fillStyle = "#221b22";
      ctx.beginPath();
      ctx.arc(0, 0, 21 * s, 0, Math.PI * 2);
      ctx.fill();
      // Short tousled boy hair tufts at crown & back
      ctx.beginPath();
      ctx.ellipse(-14 * s, -15 * s, 9 * s, 5.5 * s, -0.5, 0, Math.PI * 2);
      ctx.ellipse(12 * s, -16 * s, 8 * s, 5 * s, 0.45, 0, Math.PI * 2);
      ctx.ellipse(-18 * s, 1 * s, 4.5 * s, 7 * s, 0.15, 0, Math.PI * 2);
      ctx.fill();
      // Soft golden rim highlight along crown
      ctx.strokeStyle = `rgba(255, 222, 152, ${rimAlpha * 0.85})`;
      ctx.lineWidth = 2.4 * s;
      ctx.beginPath();
      ctx.arc(0, 0, 20.5 * s, Math.PI * 0.95, Math.PI * 1.75);
      ctx.stroke();
      ctx.restore();

      // Hand resting slightly out holding a warm steaming ceramic mug
      const mugX = -34 * s;
      const mugY = -46 * s;
      ctx.fillStyle = "#f2e2c8";
      ctx.beginPath();
      ctx.roundRect(mugX - 7 * s, mugY - 6 * s, 14 * s, 13 * s, 3 * s);
      ctx.fill();
      ctx.strokeStyle = "#f2e2c8";
      ctx.lineWidth = 1.8 * s;
      ctx.beginPath();
      ctx.arc(mugX - 7 * s, mugY, 4 * s, Math.PI * 0.5, Math.PI * 1.5);
      ctx.stroke();

      // Rising animated steam wisps
      ctx.save();
      for (const sm of this.steamPuffs) {
        const t = sm.life / sm.maxLife;
        const sa = Math.sin(t * Math.PI) * 0.24;
        paintBlob(ctx, mugX + sm.x * s, mugY - 8 * s + sm.y * s, sm.r * s, sm.r * 1.2 * s, `rgba(255, 244, 226, ${sa})`, 1);
      }
      ctx.restore();

      ctx.restore();

      // ---------- GIRL (Right — upright cheerful posture sitting a friendly space apart, burgundy coat, cream beanie, flowing hair/ponytail) ----------
      ctx.save();
      ctx.translate(fx + 62 * s, fy + 2 * s);

      // Seated legs
      ctx.fillStyle = "#1c2230";
      ctx.beginPath();
      ctx.roundRect(-18 * s, 10 * s, 16 * s, 54 * s, 7 * s);
      ctx.roundRect(4 * s, 10 * s, 16 * s, 52 * s, 7 * s);
      ctx.fill();

      // Cozy burgundy/rust wool winter coat — sitting upright (no leaning into the boy)
      const jacket2 = ctx.createLinearGradient(-26 * s, -78 * s, 28 * s, 14 * s);
      jacket2.addColorStop(0, "#7f3c3e");
      jacket2.addColorStop(0.55, "#5c2a30");
      jacket2.addColorStop(1, "#381c26");
      ctx.fillStyle = jacket2;
      ctx.beginPath();
      ctx.moveTo(-25 * s, 14 * s);
      ctx.quadraticCurveTo(-29 * s, -44 * s, -18 * s, -68 * s);
      ctx.quadraticCurveTo(0, -76 * s, 19 * s, -67 * s);
      ctx.quadraticCurveTo(29 * s, -36 * s, 24 * s, 14 * s);
      ctx.closePath();
      ctx.fill();

      // Coat shoulder & back rim light from fireworks
      ctx.strokeStyle = `rgba(255, 214, 142, ${rimAlpha * 0.72})`;
      ctx.lineWidth = 2.4 * s;
      ctx.beginPath();
      ctx.moveTo(-17 * s, -68 * s);
      ctx.quadraticCurveTo(2 * s, -75 * s, 19 * s, -67 * s);
      ctx.quadraticCurveTo(27 * s, -42 * s, 25 * s, -22 * s);
      ctx.stroke();

      // Soft dusty slate-blue scarf & gently fluttering end
      ctx.fillStyle = "#5c768d";
      ctx.beginPath();
      ctx.moveTo(8 * s, -64 * s);
      ctx.quadraticCurveTo(24 * s + sway * 0.5, -42 * s, 32 * s + sway * 1.1, -18 * s);
      ctx.lineTo(20 * s + sway * 1.0, -16 * s);
      ctx.quadraticCurveTo(12 * s + sway * 0.4, -38 * s, -2 * s, -60 * s);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = "#6e8ba3";
      ctx.beginPath();
      ctx.ellipse(0, -70 * s, 17 * s, 8.5 * s, 0.02, 0, Math.PI * 2);
      ctx.fill();

      // Soft flowing shoulder-length hair & slight breeze behind neck/coat
      ctx.fillStyle = "#261b21";
      ctx.beginPath();
      ctx.moveTo(-17 * s, -84 * s);
      ctx.quadraticCurveTo(-24 * s + sway * 0.4, -62 * s, -16 * s + sway * 0.65, -44 * s);
      ctx.quadraticCurveTo(0, -40 * s, 15 * s + sway * 0.65, -45 * s);
      ctx.quadraticCurveTo(24 * s + sway * 0.4, -62 * s, 17 * s, -84 * s);
      ctx.closePath();
      ctx.fill();

      // Subtle warm golden rim highlight on flowing hair edges
      ctx.strokeStyle = `rgba(255, 220, 148, ${rimAlpha * 0.55})`;
      ctx.lineWidth = 1.6 * s;
      ctx.beginPath();
      ctx.moveTo(17 * s, -78 * s);
      ctx.quadraticCurveTo(23 * s + sway * 0.35, -62 * s, 15 * s + sway * 0.6, -47 * s);
      ctx.stroke();

      // Head upright looking ahead at the fireworks
      ctx.save();
      ctx.translate(0, -90 * s);

      // Soft dark hair peeking beneath beanie
      ctx.fillStyle = "#261c22";
      ctx.beginPath();
      ctx.arc(0, 3 * s, 19.5 * s, 0, Math.PI * 2);
      ctx.fill();

      // Cozy cream knit beanie
      const beanieGrad = ctx.createRadialGradient(-5 * s, -12 * s, 4 * s, 0, -4 * s, 24 * s);
      beanieGrad.addColorStop(0, "#fff2d8");
      beanieGrad.addColorStop(0.6, "#dfd0b6");
      beanieGrad.addColorStop(1, "#9b8b76");
      ctx.fillStyle = beanieGrad;
      ctx.beginPath();
      ctx.arc(0, -2 * s, 20.5 * s, Math.PI * 0.96, Math.PI * 2.04);
      ctx.closePath();
      ctx.fill();

      // Folded beanie cuff
      ctx.fillStyle = "#cbb99d";
      ctx.beginPath();
      ctx.roundRect(-21 * s, -6 * s, 42 * s, 9 * s, 4 * s);
      ctx.fill();

      // Fluffy pom-pom on top
      ctx.fillStyle = "#f4e5c8";
      ctx.beginPath();
      ctx.arc(0, -25 * s, 7 * s, 0, Math.PI * 2);
      ctx.fill();
      paintBlob(ctx, 0, -25 * s, 13 * s, 13 * s, `rgba(255, 224, 152, ${rimAlpha * 0.35})`, 1);

      ctx.restore();
      ctx.restore();
    }

    drawBokeh(ctx, W, H, px, py) {
      ctx.save();
      ctx.globalCompositeOperation = "screen";
      const ox = -px * 44;
      const oy = -py * 20;
      for (const b of this.bokehOrbs) {
        const pulse = 0.78 + 0.22 * Math.sin(this.time * 0.85 + b.phase);
        const bx = b.x * W + ox;
        const by = b.y * H + oy;
        const g = ctx.createRadialGradient(bx, by, b.r * 0.15, bx, by, b.r);
        g.addColorStop(0, b.color);
        g.addColorStop(0.75, b.color);
        g.addColorStop(1, "rgba(0,0,0,0)");
        ctx.globalAlpha = b.alpha * pulse * (0.85 + this.flashEnergy * 0.25);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(bx, by, b.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    drawWinterDust(ctx, W, H) {
      ctx.save();
      for (const d of this.dustMotes) {
        const twinkle = 0.65 + 0.35 * Math.sin(this.time * 2.2 + d.phase);
        ctx.globalAlpha = d.alpha * twinkle;
        ctx.fillStyle = d.warm ? "#ffdfa2" : "#e7effa";
        ctx.beginPath();
        ctx.arc(d.x * W, d.y * H, d.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    exportPNG({ showText, titleText, subtitleText, fontStyle, position }) {
      const exportCanvas = document.createElement("canvas");
      exportCanvas.width = this.canvas.width;
      exportCanvas.height = this.canvas.height;
      const ex = exportCanvas.getContext("2d");

      // Draw crisp live illustration
      ex.drawImage(this.canvas, 0, 0);

      // Subtle vignette to match display
      const W = exportCanvas.width;
      const H = exportCanvas.height;
      const vig = ex.createRadialGradient(W * 0.5, H * 0.42, W * 0.28, W * 0.5, H * 0.48, W * 0.72);
      vig.addColorStop(0, "rgba(0,0,0,0)");
      vig.addColorStop(1, "rgba(4, 8, 18, 0.54)");
      ex.fillStyle = vig;
      ex.fillRect(0, 0, W, H);

      // Optionally bake the customized greeting text into the downloaded PNG
      if (showText && (titleText || subtitleText)) {
        const dpr = this.dpr;
        const centerY = (position === "center" ? 0.34 : 0.22) * H;
        ex.save();
        ex.textAlign = "center";
        ex.textBaseline = "middle";

        if (subtitleText) {
          ex.font = `500 ${Math.round(15 * dpr)}px "Plus Jakarta Sans", sans-serif`;
          ex.fillStyle = "rgba(255, 232, 194, 0.92)";
          ex.shadowColor = "rgba(10, 14, 28, 0.85)";
          ex.shadowBlur = 18 * dpr;
          ex.fillText(subtitleText.toUpperCase(), W / 2, centerY - 46 * dpr);
        }

        if (titleText) {
          let fontSpec = `500 ${Math.round(68 * dpr)}px "Cormorant Garamond", Georgia, serif`;
          if (fontStyle === "italic") {
            fontSpec = `italic 400 ${Math.round(70 * dpr)}px "Cormorant Garamond", Georgia, serif`;
          } else if (fontStyle === "clean") {
            fontSpec = `400 ${Math.round(48 * dpr)}px "Plus Jakarta Sans", sans-serif`;
          }
          ex.font = fontSpec;
          ex.fillStyle = "#fff6e6";
          ex.shadowColor = "rgba(244, 185, 92, 0.55)";
          ex.shadowBlur = 32 * dpr;
          ex.fillText(
            fontStyle === "clean" ? titleText.toUpperCase() : titleText,
            W / 2,
            centerY
          );
        }
        ex.restore();
      }

      return exportCanvas.toDataURL("image/png");
    }

    loop(now) {
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
      this.lastTime = now;
      this.stepSimulation(dt);
      this.draw();
      this.rafId = requestAnimationFrame((t) => this.loop(t));
    }
  }

  window.RooftopScene = RooftopScene;
})();
