/* Зимняя тема: гирлянда сверху, падающий снег и сугроб над нижним меню. */
(function (root) {
  "use strict";
  const STEP = 6, MAX_PILE = 46, FLAKES = 70;
  let canvas, ctx, garland, raf = 0, w = 0, h = 0, pile = [], flakes = [], last = 0;

  const calm = () => root.matchMedia && root.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const flake = (anyY) => ({ x: Math.random() * w, y: anyY ? Math.random() * h : -5,
    r: 1 + Math.random() * 2.2, v: 18 + Math.random() * 32, phase: Math.random() * 6.3 });

  function resize() {
    const app = document.getElementById("app"), tabs = document.getElementById("tabs");
    const dpr = Math.min(root.devicePixelRatio || 1, 2);
    w = app.clientWidth; h = app.clientHeight - tabs.offsetHeight;
    canvas.width = w * dpr; canvas.height = h * dpr;
    canvas.style.height = h + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // сугроб уже немного насыпан, чтобы его было видно сразу
    const n = Math.ceil(w / STEP) + 1;
    pile = Array.from({ length: n }, (_, i) => pile[i] || 16 + 7 * Math.sin(i / 7) + 4 * Math.sin(i / 2.6));
    garlandDraw();
  }

  function garlandDraw() {
    const colors = ["#ff5a5f", "#ffd166", "#4cd97b", "#4cb8ff", "#c58bff"];
    const span = 72, count = Math.ceil(w / span);
    let svg = "", k = 0;
    for (let i = 0; i < count; i++) {
      const x = i * span;
      svg += `<path d="M${x} 2 Q${x + span / 2} 20 ${x + span} 2" fill="none" stroke="#2f5d46" stroke-width="1.5"/>`;
      for (const t of [0.2, 0.5, 0.8]) {
        const bx = x + span * t, by = 2 + 36 * t * (1 - t), c = colors[k % colors.length];
        svg += `<g class="bulb" style="animation-delay:${(k % 3) * 0.5}s; color:${c}"><rect x="${bx - 2}" y="${by}" width="4" height="4" fill="#7d8aa5"/><ellipse cx="${bx}" cy="${by + 9}" rx="4" ry="5.5" fill="${c}"/></g>`;
        k++;
      }
    }
    garland.innerHTML = `<svg width="${w}" height="28" viewBox="0 0 ${w} 28">${svg}</svg>`;
  }

  function land(x, size) {
    const i = Math.round(x / STEP);
    for (let d = -2; d <= 2; d++) {
      const j = i + d;
      if (j >= 0 && j < pile.length && pile[j] < MAX_PILE) pile[j] += size * 0.12 * (3 - Math.abs(d)) / 3;
    }
  }

  function draw() {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "rgba(255,255,255,.7)";
    for (const f of flakes) { ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, 6.3); ctx.fill(); }
    const g = ctx.createLinearGradient(0, h - MAX_PILE, 0, h);
    g.addColorStop(0, "#ffffff"); g.addColorStop(1, "#c4d8f2");
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.moveTo(0, h);
    pile.forEach((v, i) => ctx.lineTo(i * STEP, h - v));
    ctx.lineTo(pile.length * STEP, h); ctx.fill();
  }

  function tick(now) {
    const dt = Math.min((now - last) / 1000, 0.05); last = now;
    for (let i = 0; i < flakes.length; i++) {
      const f = flakes[i];
      f.y += f.v * dt; f.phase += dt; f.x += Math.sin(f.phase) * 14 * dt;
      const floor = h - (pile[Math.round(f.x / STEP)] || 0);
      if (f.y >= floor) { land(f.x, f.r); flakes[i] = flake(false); }
    }
    // снег осыпается с острых мест, поэтому сугроб остаётся плавным
    for (let i = 1; i < pile.length - 1; i++) pile[i] += ((pile[i - 1] + pile[i + 1]) / 2 - pile[i]) * 0.05;
    draw();
    raf = requestAnimationFrame(tick);
  }

  function start() {
    if (canvas) return;
    const app = document.getElementById("app");
    garland = document.createElement("div"); garland.className = "garland"; garland.setAttribute("aria-hidden", "true");
    canvas = document.createElement("canvas"); canvas.className = "snow"; canvas.setAttribute("aria-hidden", "true");
    app.prepend(garland); app.append(canvas);
    ctx = canvas.getContext("2d");
    pile = []; resize();
    root.addEventListener("resize", resize);
    if (calm()) { draw(); return; } // «уменьшить движение»: только сугроб и гирлянда
    flakes = Array.from({ length: FLAKES }, () => flake(true));
    last = performance.now(); raf = requestAnimationFrame(tick);
  }

  function stop() {
    if (!canvas) return;
    cancelAnimationFrame(raf);
    root.removeEventListener("resize", resize);
    canvas.remove(); garland.remove(); canvas = garland = null; flakes = [];
  }

  root.Winter = { start, stop };
})(window);
