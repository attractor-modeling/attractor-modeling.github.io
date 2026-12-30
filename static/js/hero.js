// The landing animation. HERO_DATA (hero-data.js) holds the energy of the three-mode DED toy run at training steps 0 to
// 400 on a 101 x 101 grid over [-4, 4]^2, its 700 data points and the run's sampler settings. The page draws the energy
// as contours while it morphs through those checkpoints, and runs the toy's own Langevin sampler (the update rule of
// energy_terrain_web's dedSampler: geometric step sizes, clipped gradient, K = 32 steps) on whatever energy is current.
// A click drops a handful of chains at that point. With reduced motion it draws one finished set of chains, no loop.
// Everything is drawn inside the framed panel next to the title; its data-theme ("light" or "dark") picks the colours.
(function() {
  var D = window.HERO_DATA, hero = document.getElementById('hero-panel'), canvas = document.getElementById('hero-canvas');
  var stage = hero;
  if (!D || !hero || !canvas || !canvas.getContext) { if (hero) hero.closest('figure').classList.add('no-hero'); return; }
  var ctx = canvas.getContext('2d');
  var stepEl = document.getElementById('hero-step'), hint = document.getElementById('hero-hint');
  var replay = document.getElementById('hero-replay');
  var REDUCE = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  // wash: RGB of the low-energy tint and its peak alpha; contour, data, chain and drop colours as "r, g, b"; cMajor and
  // cMinor: contour alpha at the lowest level and how much it drops by the highest; lw: chain line width; halo: alpha of
  // the soft disc around each chain head.
  var PALETTES = {
    dark: { wash: [64, 180, 174], washA: 200, contour: '150, 226, 210', cMajor: [0.62, 0.36], cMinor: [0.42, 0.3],
            data: 'rgba(141, 184, 255, 0.5)', chain: '255, 154, 82', chainHead: '255, 214, 170',
            drop: '192, 140, 255', dropHead: '232, 214, 255', lw: 1.3, halo: 0.18 },
    light: { wash: [14, 116, 144], washA: 95, contour: '30, 64, 82', cMajor: [0.42, 0.3], cMinor: [0.2, 0.14],
             data: 'rgba(37, 99, 235, 0.5)', chain: '217, 92, 32', chainHead: '194, 65, 12',
             drop: '124, 58, 237', dropHead: '109, 40, 217', lw: 1.1, halo: 0.12 }
  };
  var PAL = PALETTES[hero.getAttribute('data-theme')] || PALETTES.light;

  // ---------------------------------------------------------------- data (same encodings as energy_terrain_web)
  function bytes(s) { var b = atob(s), u = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u.buffer; }
  function grid(g) { var q = new Uint16Array(bytes(g.q)), o = new Float32Array(q.length), sc = (g.hi - g.lo) / 65535;
    for (var i = 0; i < q.length; i++) o[i] = g.lo + q[i] * sc; return o; }
  function pts(s) { var q = new Int16Array(bytes(s)), o = new Float32Array(q.length); for (var i = 0; i < q.length; i++) o[i] = q[i] / 2000; return o; }

  var n = D.n, lim = D.lim, h = 2 * lim / (n - 1), S = D.sampler, NN = n * n;
  function grads(E) {
    var gx = new Float32Array(NN), gy = new Float32Array(NN);
    for (var iy = 0; iy < n; iy++) for (var ix = 0; ix < n; ix++) {
      var x0 = Math.max(ix - 1, 0), x1 = Math.min(ix + 1, n - 1), y0 = Math.max(iy - 1, 0), y1 = Math.min(iy + 1, n - 1);
      gx[iy * n + ix] = (E[iy * n + x1] - E[iy * n + x0]) / ((x1 - x0) * h);
      gy[iy * n + ix] = (E[y1 * n + ix] - E[y0 * n + ix]) / ((y1 - y0) * h);
    }
    return [gx, gy];
  }
  var snaps = D.snaps.map(function(s) { var E = grid(s.E), g = grads(E); return { step: s.step, E: E, gx: g[0], gy: g[1] }; });
  var data = pts(D.data);
  var last = snaps[snaps.length - 1];
  var cur = { E: new Float32Array(NN), gx: new Float32Array(NN), gy: new Float32Array(NN) };

  function bil(A, x, y) {
    var fx = Math.min(Math.max((x + lim) / h, 0), n - 1.000001), fy = Math.min(Math.max((y + lim) / h, 0), n - 1.000001);
    var ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy, i = iy * n + ix;
    return (A[i] * (1 - tx) + A[i + 1] * tx) * (1 - ty) + (A[i + n] * (1 - tx) + A[i + n + 1] * tx) * ty;
  }

  // Contour levels and colour range come from the trained energy inside the view, spaced closer near the wells.
  var VIEW = { cx: -0.2, cy: -0.15, wx: 3.3, wy: 2.7 };
  var eMin, eHi, levels = [];
  (function() {
    var v = [];
    for (var iy = 0; iy < n; iy++) for (var ix = 0; ix < n; ix++) {
      var x = -lim + ix * h, y = -lim + iy * h;
      if (Math.abs(x - VIEW.cx) <= VIEW.wx && Math.abs(y - VIEW.cy) <= VIEW.wy) v.push(last.E[iy * n + ix]);
    }
    v.sort(function(a, b) { return a - b; });
    eMin = v[0]; eHi = v[Math.floor(0.9 * (v.length - 1))];
    for (var k = 0; k < 15; k++) levels.push(eMin + (eHi - eMin) * Math.pow((k + 0.6) / 15, 1.7));
  })();

  // ---------------------------------------------------------------- the energy at a point of the training replay
  var MORPH_MS = 6500, SEG = snaps.length - 1;
  var morphing = !REDUCE, morphT = 0, shownStep = -1;
  function setField(t) {   // t in [0, 1] over the replay; each checkpoint gap gets equal time
    var u = Math.min(Math.max(t, 0), 1) * SEG, j = Math.min(Math.floor(u), SEG - 1), f = u - j, a = snaps[j], b = snaps[j + 1];
    for (var i = 0; i < NN; i++) {
      cur.E[i] = a.E[i] + (b.E[i] - a.E[i]) * f;
      cur.gx[i] = a.gx[i] + (b.gx[i] - a.gx[i]) * f;
      cur.gy[i] = a.gy[i] + (b.gy[i] - a.gy[i]) * f;
    }
    var step = Math.round(a.step + (b.step - a.step) * f);
    if (step !== shownStep && stepEl) { stepEl.textContent = String(step); shownStep = step; }
  }

  // ---------------------------------------------------------------- layout: map [-4, 4]^2 into the stage
  var W = 0, H = 0, dpr = 1, map = { ox: 0, oy: 0, s: 1 };
  var bg = document.createElement('canvas'), bgx = bg.getContext('2d');
  var tex = document.createElement('canvas'), texx = tex.getContext('2d'), img = texx.createImageData(n, n);
  tex.width = n; tex.height = n;
  function layout() {
    var hr = hero.getBoundingClientRect(), sr = stage.getBoundingClientRect();
    W = hr.width; H = hr.height; dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = bg.width = Math.round(W * dpr); canvas.height = bg.height = Math.round(H * dpr);
    var sw = sr.width, sh = sr.height;
    map.s = Math.min(sw / (2 * VIEW.wx), sh / (2 * VIEW.wy));
    map.ox = sr.left - hr.left + sw / 2 - VIEW.cx * map.s;
    map.oy = sr.top - hr.top + sh / 2 + VIEW.cy * map.s;
  }
  function sx(x) { return map.ox + x * map.s; }
  function sy(y) { return map.oy - y * map.s; }

  // ---------------------------------------------------------------- background: shaded wells, contours, data
  // Marching squares on the grid; each level is one path.
  function contour(E, L) {
    bgx.beginPath();
    for (var iy = 0; iy < n - 1; iy++) for (var ix = 0; ix < n - 1; ix++) {
      var i = iy * n + ix, a = E[i], b = E[i + 1], c = E[i + n + 1], d = E[i + n];   // (x,y) (x+1,y) (x+1,y+1) (x,y+1)
      var m = (a > L ? 1 : 0) | (b > L ? 2 : 0) | (c > L ? 4 : 0) | (d > L ? 8 : 0);
      if (m === 0 || m === 15) continue;
      var x = -lim + ix * h, y = -lim + iy * h;
      var pb = [x + h * (L - a) / (b - a), y], pr = [x + h, y + h * (L - b) / (c - b)];
      var pt = [x + h * (L - d) / (c - d), y + h], pl = [x, y + h * (L - a) / (d - a)];
      var segs;
      switch (m) {
        case 1: case 14: segs = [pl, pb]; break;
        case 2: case 13: segs = [pb, pr]; break;
        case 3: case 12: segs = [pl, pr]; break;
        case 4: case 11: segs = [pr, pt]; break;
        case 6: case 9: segs = [pb, pt]; break;
        case 7: case 8: segs = [pl, pt]; break;
        case 5: segs = [pl, pb, pr, pt]; break;
        case 10: segs = [pb, pr, pt, pl]; break;
      }
      for (var k = 0; k < segs.length; k += 2) {
        bgx.moveTo(sx(segs[k][0]), sy(segs[k][1])); bgx.lineTo(sx(segs[k + 1][0]), sy(segs[k + 1][1]));
      }
    }
  }
  function drawBackground() {
    var E = cur.E;
    bgx.setTransform(1, 0, 0, 1, 0, 0); bgx.clearRect(0, 0, bg.width, bg.height); bgx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // low energy is tinted, high energy fades into the panel
    var px = img.data, wc = PAL.wash;
    for (var iy = 0; iy < n; iy++) for (var ix = 0; ix < n; ix++) {
      var e = (E[iy * n + ix] - eMin) / (eHi - eMin); e = e < 0 ? 0 : e > 1 ? 1 : e;
      var w = Math.pow(1 - e, 2.2), o = ((n - 1 - iy) * n + ix) * 4;
      px[o] = wc[0]; px[o + 1] = wc[1]; px[o + 2] = wc[2]; px[o + 3] = PAL.washA * w;
    }
    texx.putImageData(img, 0, 0);
    bgx.imageSmoothingEnabled = true; bgx.imageSmoothingQuality = 'high';
    bgx.globalAlpha = 0.55;
    bgx.drawImage(tex, sx(-lim - h / 2), sy(lim + h / 2), (2 * lim + h) * map.s, (2 * lim + h) * map.s);
    bgx.globalAlpha = 1;
    bgx.lineJoin = 'round';
    for (var li = 0; li < levels.length; li++) {
      var f = li / (levels.length - 1), major = li % 4 === 0;
      var ca = major ? PAL.cMajor : PAL.cMinor;
      bgx.strokeStyle = 'rgba(' + PAL.contour + ', ' + (ca[0] - ca[1] * f).toFixed(3) + ')';
      bgx.lineWidth = major ? 1.3 : 0.8;
      contour(E, levels[li]); bgx.stroke();
    }
    bgx.fillStyle = PAL.data;
    for (var p = 0; p < data.length; p += 2) { bgx.fillRect(sx(data[p]) - 0.9, sy(data[p + 1]) - 0.9, 1.8, 1.8); }
    // fade the square grid out into the panel
    var cx = sx(VIEW.cx), cy = sy(VIEW.cy), R = 3.75 * map.s;
    var g = bgx.createRadialGradient(cx, cy, R * 0.45, cx, cy, R);
    g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    bgx.globalCompositeOperation = 'destination-in'; bgx.fillStyle = g;
    bgx.fillRect(0, 0, W, H);
    bgx.globalCompositeOperation = 'source-over';
  }

  // ---------------------------------------------------------------- chains
  var STEP_MS = 80, HOLD_MS = 1500, FADE_MS = 700, K = S.K;
  var sched = []; for (var k = 0; k < K; k++) sched.push(S.s_hi * Math.pow(S.s_lo / S.s_hi, k / (K - 1)));
  var spare = null;
  function randn() { if (spare !== null) { var s = spare; spare = null; return s; }
    var u = 0; while (u < 1e-12) u = Math.random(); var v = Math.random(), m = Math.sqrt(-2 * Math.log(u));
    spare = m * Math.sin(2 * Math.PI * v); return m * Math.cos(2 * Math.PI * v); }
  function noiseStart() {   // the sampler's N(0, sig0^2) start, kept inside the view
    for (var t = 0; t < 50; t++) {
      var x = S.sig0 * randn(), y = S.sig0 * randn();
      if (Math.abs(x - VIEW.cx) < VIEW.wx * 0.95 && Math.abs(y - VIEW.cy) < VIEW.wy * 0.95) return [x, y];
    }
    return [VIEW.cx, VIEW.cy];
  }
  // A chain keeps the states it has computed in path; the head eases from state k to state k + 1, which is computed one
  // step ahead so the drawn motion includes the noise.
  function langevin(c) {
    var st = sched[c.n], gx = bil(cur.gx, c.x, c.y), gy = bil(cur.gy, c.x, c.y);
    var gn = Math.hypot(gx, gy), cl = gn > S.clip ? S.clip / gn : 1, sd = Math.sqrt(2 * st * S.T);
    c.x += -st * cl * gx + sd * randn(); c.y += -st * cl * gy + sd * randn(); c.n++;
    c.path.push(c.x, c.y);
  }
  function restart(c, x, y, t0) { c.x = x; c.y = y; c.n = 0; c.k = 0; c.path = [x, y]; c.t = t0; c.phase = 'run'; langevin(c); return c; }
  function chain(x, y, t0, drop) { return restart({ drop: drop }, x, y, t0); }

  var chains = [], drops = [], clock = 0;
  function seed() {
    var count = Math.max(22, Math.min(54, Math.round(map.s * map.s * 4 * VIEW.wx * VIEW.wy / 5200)));
    chains = [];
    for (var i = 0; i < count; i++) { var p = noiseStart(); chains.push(chain(p[0], p[1], clock + Math.random() * 2600, false)); }
  }
  function advance(c) {
    if (c.phase === 'run') {
      while (c.k < K && clock >= c.t + STEP_MS) { c.t += STEP_MS; c.k++; if (c.n < K) langevin(c); }
      if (c.k >= K) { c.phase = 'hold'; c.t = clock; }
    } else if (c.phase === 'hold' && clock >= c.t + HOLD_MS + FADE_MS) {
      if (c.drop) { c.phase = 'dead'; return; }
      var p = noiseStart(); restart(c, p[0], p[1], clock + Math.random() * 500);
    }
  }
  function drawChain(c, rgb, headRgb) {
    var alpha = 1;
    if (c.phase === 'hold') alpha = 1 - Math.max(0, clock - c.t - HOLD_MS) / FADE_MS;
    else if (c.phase === 'run' && clock < c.t) return;   // still waiting to start
    if (alpha <= 0) return;
    var P = c.path, k = c.k, hx = P[2 * k], hy = P[2 * k + 1];
    if (c.phase === 'run' && k < K) {
      var f = Math.min(1, (clock - c.t) / STEP_MS); f = f * f * (3 - 2 * f);
      hx += (P[2 * k + 2] - hx) * f; hy += (P[2 * k + 3] - hy) * f;
    }
    ctx.lineWidth = PAL.lw; ctx.lineCap = 'round';
    for (var i = 1; i <= k; i++) {
      var age = (k - i) / K;
      ctx.strokeStyle = 'rgba(' + rgb + ',' + (alpha * (0.85 - 0.7 * Math.min(age, 1))).toFixed(3) + ')';
      ctx.beginPath(); ctx.moveTo(sx(P[2 * i - 2]), sy(P[2 * i - 1])); ctx.lineTo(sx(P[2 * i]), sy(P[2 * i + 1])); ctx.stroke();
    }
    if (c.phase === 'run' && k < K) {
      ctx.strokeStyle = 'rgba(' + rgb + ',' + (0.85 * alpha).toFixed(3) + ')';
      ctx.beginPath(); ctx.moveTo(sx(P[2 * k]), sy(P[2 * k + 1])); ctx.lineTo(sx(hx), sy(hy)); ctx.stroke();
    }
    var X = sx(hx), Y = sy(hy);
    ctx.fillStyle = 'rgba(' + headRgb + ',' + (PAL.halo * alpha).toFixed(3) + ')';
    ctx.beginPath(); ctx.arc(X, Y, 6, 0, 6.2832); ctx.fill();
    ctx.fillStyle = 'rgba(' + headRgb + ',' + alpha.toFixed(3) + ')';
    ctx.beginPath(); ctx.arc(X, Y, 2.3, 0, 6.2832); ctx.fill();
  }

  // ---------------------------------------------------------------- frame loop
  var running = false, visible = true, lastNow = 0, raf = 0, bgDirty = true;
  function render() {
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bg, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    for (var i = 0; i < chains.length; i++) drawChain(chains[i], PAL.chain, PAL.chainHead);
    for (var j = 0; j < drops.length; j++) drawChain(drops[j], PAL.drop, PAL.dropHead);
  }
  function frame(now) {
    raf = 0;
    if (!running) return;
    var dt = lastNow ? Math.min(now - lastNow, 50) : 16; lastNow = now; clock += dt;
    if (morphing) {
      morphT += dt / MORPH_MS;
      if (morphT >= 1) { morphT = 1; morphing = false; if (replay) replay.hidden = false; }
      setField(morphT); bgDirty = true;
    }
    if (bgDirty) { drawBackground(); bgDirty = false; }
    for (var i = 0; i < chains.length; i++) advance(chains[i]);
    for (var j = 0; j < drops.length; j++) advance(drops[j]);
    drops = drops.filter(function(c) { return c.phase !== 'dead'; });
    render();
    raf = requestAnimationFrame(frame);
  }
  function setRunning() {
    var go = visible && !document.hidden && !REDUCE;
    if (go === running) return;
    running = go; lastNow = 0;
    if (running && !raf) raf = requestAnimationFrame(frame);
  }

  // Reduced motion: the trained energy and one finished set of chains, redrawn on resize and click.
  function drawStill() {
    drawBackground();
    render();
  }
  function finish(list) { list.forEach(function(c) { while (c.n < K) langevin(c); c.k = K; c.phase = 'hold'; c.t = clock; }); }

  // ---------------------------------------------------------------- interaction
  hero.addEventListener('pointerdown', function(e) {
    if (e.target.closest('a, button')) return;
    var r = hero.getBoundingClientRect(), x = (e.clientX - r.left - map.ox) / map.s, y = (map.oy - (e.clientY - r.top)) / map.s;
    if (Math.abs(x) > lim || Math.abs(y) > lim) return;
    for (var i = 0; i < 12; i++) drops.push(chain(x + 0.04 * randn(), y + 0.04 * randn(), clock + i * 25, true));
    if (drops.length > 72) drops.splice(0, drops.length - 72);
    if (hint) hint.classList.add('gone');
    if (REDUCE) { finish(drops); render(); }
  });
  if (replay) replay.addEventListener('click', function() {
    morphT = 0; morphing = true; replay.hidden = true; drops = []; seed();
  });

  function resize() {
    layout(); bgDirty = true;
    if (!chains.length) seed();
    if (REDUCE) drawStill();
  }
  if ('ResizeObserver' in window) new ResizeObserver(resize).observe(hero);
  else window.addEventListener('resize', resize);
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(function(entries) { visible = entries[0].isIntersecting; setRunning(); }).observe(hero);
  }
  document.addEventListener('visibilitychange', setRunning);
  // Fonts change the text column's height and so the panel; lay out again once they are in.
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(resize);

  setField(REDUCE ? 1 : 0);
  layout(); seed();
  if (REDUCE) { finish(chains); drawStill(); if (stepEl) stepEl.textContent = String(last.step); }
  else setRunning();
})();
