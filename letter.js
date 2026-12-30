(() => {
  "use strict";

  const canvas = document.getElementById("skyCanvas");
  const ctx = canvas.getContext("2d", { alpha: false });

  let W = window.innerWidth;
  let H = window.innerHeight;
  let dpr = Math.min(window.devicePixelRatio || 1, 2);

  const rand = (min, max) => min + Math.random() * (max - min);

  function paintBlob(x, y, rx, ry, color, alpha = 1) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(1, ry / Math.max(1, rx));
    const g = ctx.createRadialGradient(0, 0, rx * 0.08, 0, 0, rx);
    g.addColorStop(0, color);
    g.addColorStop(0.6, color);
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.globalAlpha = alpha;
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  const stars = [];
  const embers = [];
  const particles = [];
  const smokePuffs = [];
  const bokeh = [];
  let flashEnergy = 0;
  let flashX = 0.5;
  let flashY = 0.3;

  function resize() {
    W = window.innerWidth;
    H = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function seed() {
    for (let i = 0; i < 150; i++) {
      stars.push({
        x: Math.random(),
        y: Math.random() * 0.88,
        r: rand(0.6, 1.9),
        phase: rand(0, Math.PI * 2),
        speed: rand(0.8, 2.2),
        color: Math.random() > 0.3 ? "#fff3d6" : "#dcebff",
      });
    }

    for (let i = 0; i < 38; i++) {
      embers.push({
        x: Math.random(),
        y: Math.random(),
        r: rand(1.0, 2.8),
        vx: rand(-0.008, 0.012),
        vy: rand(-0.018, -0.006),
        alpha: rand(0.25, 0.72),
        phase: rand(0, Math.PI * 2),
      });
    }

    for (let i = 0; i < 16; i++) {
      bokeh.push({
        x: Math.random(),
        y: Math.random(),
        r: rand(26, 72),
        alpha: rand(0.035, 0.085),
        phase: rand(0, Math.PI * 2),
      });
    }
  }

  // Matches the rich multi-style golden fireworks from the main rooftop page
  function burst(x, y, forcedStyle = null) {
    const styles = ["willow", "chrysanthemum", "ring", "peony"];
    const style = forcedStyle || styles[Math.floor(Math.random() * styles.length)];
    const palettes = [
      ["#fff6d6", "#ffd578", "#f3a847", "#d97a2c"],
      ["#fff3de", "#ffe09a", "#f2b866", "#d88a46"],
      ["#fffaea", "#ffd884", "#f8b468", "#e8845a"],
    ];
    const pal = palettes[Math.floor(Math.random() * palettes.length)];
    const baseScale = Math.max(0.75, Math.min(1.28, Math.min(W, H) / 860));
    const count = style === "willow" ? 68 : style === "ring" ? 56 : 74;

    smokePuffs.push({
      x,
      y,
      r: 18 * baseScale,
      grow: 42 * baseScale,
      alpha: 0.22,
      life: 0,
      maxLife: 2.6,
      color: pal[1],
    });

    flashEnergy = Math.min(1, flashEnergy + 0.55);
    flashX = x / Math.max(1, W);
    flashY = y / Math.max(1, H);

    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + rand(-0.05, 0.05);
      let speed = 1;
      let maxLife = 2.0;
      let gravity = 50;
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

      particles.push({
        x,
        y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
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
  }

  // Click or tap anywhere on the second page to burst crackers right at that spot
  const skyTip = document.getElementById("skyTip");
  window.addEventListener("pointerdown", (e) => {
    if (e.target.closest(".back-link")) return;
    burst(e.clientX, e.clientY);
    if (skyTip) skyTip.classList.add("fade-out");
  });
  if (skyTip) setTimeout(() => skyTip.classList.add("fade-out"), 6500);

  window.addEventListener("resize", resize);
  resize();
  seed();

  // Welcoming opening fireworks
  setTimeout(() => burst(W * 0.16, H * 0.22, "willow"), 220);
  setTimeout(() => burst(W * 0.84, H * 0.24, "chrysanthemum"), 560);

  let timer = 2.6;
  let last = performance.now();
  let t = 0;

  function draw(now) {
    const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
    last = now;
    t += dt;

    flashEnergy *= Math.pow(0.28, dt);
    if (flashEnergy < 0.005) flashEnergy = 0;

    timer -= dt;
    if (timer <= 0) {
      timer = rand(2.3, 4.0);
      const left = Math.random() > 0.5;
      burst(
        W * (left ? rand(0.08, 0.28) : rand(0.72, 0.92)),
        H * rand(0.14, 0.44)
      );
    }

    // Lush indigo-to-warm-amber sky gradient
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0.0, "#071124");
    bg.addColorStop(0.35, "#0e2240");
    bg.addColorStop(0.68, "#25415b");
    bg.addColorStop(0.9, "#6e4a40");
    bg.addColorStop(1.0, "#bc7a45");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // Dynamic warm sky flash from bursts
    if (flashEnergy > 0.01) {
      const fx = flashX * W;
      const fy = flashY * H;
      const fg = ctx.createRadialGradient(fx, fy, 10, fx, fy, Math.max(W, H) * 0.44);
      fg.addColorStop(0, `rgba(255, 224, 152, ${0.24 * flashEnergy})`);
      fg.addColorStop(0.45, `rgba(242, 168, 76, ${0.11 * flashEnergy})`);
      fg.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = fg;
      ctx.fillRect(0, 0, W, H);
    }

    // Warm horizon glow
    const glow = ctx.createRadialGradient(W * 0.5, H * 0.92, 20, W * 0.5, H * 0.9, W * 0.65);
    glow.addColorStop(0, "rgba(255, 204, 122, 0.34)");
    glow.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);

    // Soft glowing bokeh orbs
    ctx.save();
    for (const b of bokeh) {
      const pulse = 0.72 + 0.28 * Math.sin(t * 0.9 + b.phase);
      const bx = b.x * W;
      const by = b.y * H;
      const g = ctx.createRadialGradient(bx, by, b.r * 0.12, bx, by, b.r);
      g.addColorStop(0, `rgba(255, 210, 128, ${b.alpha * pulse})`);
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(bx, by, b.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Twinkling stars
    ctx.save();
    for (const s of stars) {
      const tw = 0.5 + 0.5 * Math.sin(t * s.speed + s.phase);
      ctx.globalAlpha = tw * 0.85;
      ctx.fillStyle = s.color;
      ctx.beginPath();
      ctx.arc(s.x * W, s.y * H, s.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Floating warm golden embers
    ctx.save();
    for (const e of embers) {
      e.x += (e.vx + Math.sin(t * 0.8 + e.phase) * 0.004) * dt;
      e.y += e.vy * dt;
      if (e.y < -0.04) {
        e.y = 1.04;
        e.x = Math.random();
      }
      if (e.x < -0.04) e.x = 1.04;
      if (e.x > 1.04) e.x = -0.04;

      ctx.globalAlpha = e.alpha * (0.65 + 0.35 * Math.sin(t * 2 + e.phase));
      ctx.fillStyle = "#ffdb91";
      ctx.beginPath();
      ctx.arc(e.x * W, e.y * H, e.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Backlit smoke puffs
    for (let i = smokePuffs.length - 1; i >= 0; i--) {
      const s = smokePuffs[i];
      s.life += dt;
      s.r += s.grow * dt;
      s.x += 7 * dt;
      s.y -= 5 * dt;
      if (s.life >= s.maxLife) {
        smokePuffs.splice(i, 1);
        continue;
      }
      const st = s.life / s.maxLife;
      paintBlob(s.x, s.y, s.r, s.r * 0.82, s.color, s.alpha * (1 - st) * (1 - st));
    }

    // Golden fireworks with trailing silk tails & incandescent cores
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        particles.splice(i, 1);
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

      const progress = p.life / p.maxLife;
      let alpha = Math.pow(1 - progress, 1.35);
      if (p.twinkle && progress > 0.35) {
        alpha *= 0.45 + 0.55 * Math.sin(t * 22 + p.twinklePhase);
      }

      if (p.history.length > 1) {
        ctx.strokeStyle = p.color;
        ctx.globalAlpha = alpha * 0.65;
        ctx.lineWidth = Math.max(0.8, p.size * 0.72);
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(p.history[0].x, p.history[0].y);
        for (let k = 1; k < p.history.length; k++) ctx.lineTo(p.history[k].x, p.history[k].y);
        ctx.stroke();
      }

      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (1 - progress * 0.38), 0, Math.PI * 2);
      ctx.fill();

      if (progress < 0.4) {
        ctx.globalAlpha = alpha * 0.45;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();

    requestAnimationFrame(draw);
  }

  requestAnimationFrame(draw);
})();
