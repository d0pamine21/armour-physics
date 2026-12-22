// App glue: initialisation, simulation playback loop, frame cache (timeline scrubbing), particle colouring,
// results sampling, files and preferences.
(function () {
  const AP = (window.AP = window.AP || {});
  const W = AP.W;
  const st = () => AP.state;

  // ── preferences ──────────────────────────────────────────────────────
  AP.prefs = { wheel: 'auto', emulate3: true, autoPersp: true, emulateNumpad: true };
  try { Object.assign(AP.prefs, JSON.parse(localStorage.getItem('armourphysics.prefs') || '{}')); } catch (e) { /* ignore */ }
  AP.savePrefs = () => { try { localStorage.setItem('armourphysics.prefs', JSON.stringify(AP.prefs)); } catch (e) { /* ignore */ } };

  // Older scenes used heavier damping, which soaked up too much impact energy (penetrators far too weak).
  AP.migrateSettings = function (S) {
    if ((S.v || 1) < 2) { S.contactDamping = 0.12; S.bondDamping = 0.03; S.v = 2; }
    return S;
  };

  // A scene the app can load. A broken one must never be autosaved, or the app would fail on every start.
  AP.isScene = function (d) {
    const nums = (a) => Array.isArray(a) && a.length === 3 && a.every(Number.isFinite);
    return !!d && Array.isArray(d.objects) && d.objects.every((o) => o && o.id && nums(o.position) && nums(o.rotation) &&
      (o.type === 'armour' ? nums(o.size) : o.type === 'projectile' && Array.isArray(o.parts)));
  };

  AP.applyMaterialOverrides = function (scene) {
    for (const id in AP.DEFAULT_MATERIALS) Object.assign(AP.MATERIALS[id], JSON.parse(JSON.stringify(AP.DEFAULT_MATERIALS[id])));
    const ov = scene.matOverrides || {};
    for (const id in ov) if (AP.MATERIALS[id]) Object.assign(AP.MATERIALS[id], ov[id]);
  };

  // Outline of an armour box as seen along the line of fire: world → local transform, half sizes and the shot direction
  // in local coordinates. A particle is "in the footprint" if the line through it along the shot crosses the box.
  AP.footprint = function (o, dir) {
    if (!o || !dir) return null;
    const inv = AP.objectMatrix(o).invert();
    const dl = dir.clone().transformDirection(inv);
    return { m: inv.elements.slice(), half: o.size.map((s) => s / 2), dl: [dl.x, dl.y, dl.z] };
  };

  AP.downloadText = function (name, text) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    a.download = name; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };

  // ── colour scales ────────────────────────────────────────────────────
  const lerpStops = (stops, t) => {
    t = Math.min(1, Math.max(0, t));
    for (let i = 1; i < stops.length; i++) if (t <= stops[i][0]) {
      const [t0, a] = stops[i - 1], [t1, b] = stops[i], f = (t - t0) / (t1 - t0 || 1);
      return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
    }
    return stops[stops.length - 1][1];
  };
  const VEL = [[0, [40, 50, 120]], [0.25, [40, 140, 230]], [0.5, [60, 210, 140]], [0.75, [250, 210, 50]], [1, [240, 60, 40]]];
  const DMG = [[0, [70, 110, 170]], [0.4, [200, 200, 110]], [0.75, [235, 120, 50]], [1, [200, 40, 40]]];
  const TMP = [[0, [35, 35, 45]], [0.35, [150, 30, 20]], [0.65, [240, 120, 20]], [0.85, [255, 220, 90]], [1, [255, 255, 240]]];
  const RHO = [[0, [235, 235, 210]], [0.3, [120, 200, 160]], [0.55, [70, 140, 210]], [0.8, [120, 70, 190]], [1, [40, 20, 70]]];
  const SET = [[0, [55, 65, 80]], [0.15, [70, 120, 170]], [0.45, [230, 200, 70]], [1, [240, 70, 50]]];
  const PRC = [[0, [70, 70, 78]], [0.45, [230, 90, 40]], [0.8, [255, 215, 60]], [1, [255, 255, 230]]];
  const PRT = [[0, [70, 70, 78]], [0.5, [120, 170, 240]], [1, [40, 110, 255]]];
  const css = (stops) => 'linear-gradient(90deg,' + stops.map(([t, c]) => `rgb(${c.map(Math.round)}) ${t * 100}%`).join(',') + ')';
  AP.colorScales = {
    velocity: { title: 'Speed', css: css(VEL), lo: '0 m/s', hi: '' },
    damage: { title: 'Damage (broken bond fraction)', css: css(DMG), lo: 'intact', hi: 'fully fractured' },
    temperature: { title: 'Temperature', css: css(TMP), lo: '293 K', hi: '1800 K' },
    density: { title: 'Density (log scale)', css: css(RHO), lo: '0.9 g/cm³', hi: '19 g/cm³' },
    pressure: { title: 'Pressure — shock waves (blue = tension)', css: 'linear-gradient(90deg,rgb(40,110,255) 0%,rgb(120,170,240) 25%,rgb(70,70,78) 50%,rgb(230,90,40) 72%,rgb(255,215,60) 90%,rgb(255,255,230) 100%)', lo: '−5 GPa', hi: '+20 GPa' },
    set: { title: 'Permanent set (inelastic strain that stays)', css: css(SET), lo: '0 — springs back', hi: '≥ 30 %' },
  };
  const BODY_COLS = ['#8fa8c8', '#e0a050', '#7fc27f', '#c47fd0', '#d0c06a', '#6ac4c4', '#d07878', '#a0a0a0'];
  AP.bodyColor = (i) => BODY_COLS[i % BODY_COLS.length];
  const hexRGB = (h) => { const c = new THREE.Color(h); return [c.r * 255, c.g * 255, c.b * 255]; };

  // ── app ──────────────────────────────────────────────────────────────
  const app = (AP.app = {
    sim: null, playing: false, showParticles: false, displayTime: 0, speedCap: 0,
    cache: { frames: [], bytes: 0, interval: 1, next: 0 }, history: [], lastResults: null, colorsDirty: true,
  });

  app.init = function () {
    const saved = AP.loadAutosave();
    if (saved && !AP.isScene(saved)) { // keep a copy: the next edit overwrites the autosave
      try { localStorage.setItem('armourphysics.scene.v1.unreadable', JSON.stringify(saved)); } catch (e) { /* ignore */ }
      setTimeout(() => W.toast('The saved scene could not be read, so an example was loaded instead'), 600);
    }
    const scene = AP.isScene(saved) ? saved : AP.EXAMPLES.apfsds.make();
    scene.settings = AP.migrateSettings(Object.assign(AP.defaultSettings(), scene.settings || {}));
    st().scene = scene;
    AP.applyMaterialOverrides(scene);
    const proj = scene.objects.find((o) => o.type === 'projectile');
    st().selection = proj ? [proj.id] : []; st().active = proj ? proj.id : null;

    app.vp = new AP.Viewport(document.getElementById('viewport'));
    app.gizmo = new AP.NavGizmo(document.getElementById('navGizmo'), app.vp);
    AP.designer = new AP.Designer();
    AP.ops.bindViewport(document.getElementById('viewport'));
    AP.ops.bindKeys();
    AP.ui.renderMenus(); AP.ui.renderToolbar(); AP.ui.renderNavButtons(); AP.ui.renderTimeline();
    AP.resetHistory();
    AP.onSceneChanged = () => { app.invalidate(); app.scheduleRefresh(); };
    AP.onSimEvent = (t, msg) => W.toast(`${t.toFixed(1)} µs — ${msg}`);
    AP.ui.refresh();
    setTimeout(() => AP.ops.frameAll(), 30);
    app.bindSplitters();
    requestAnimationFrame(app.loop);
    if (!saved) setTimeout(() => W.toast('Press Space to simulate · F1 for controls · Shell Designer tab to build shells'), 600);
  };
  let refreshPending = false;
  app.scheduleRefresh = () => { if (refreshPending) return; refreshPending = true; requestAnimationFrame(() => { refreshPending = false; AP.ui.refresh(); }); };

  app.syncViewport = function () {
    const s = st();
    s.view.ghost = app.showParticles && !!app.sim;
    const ghostHide = s.view.ghost && !s.view.showMeshes;
    app.vp.syncObjects(s.scene, s);
    app.vp.objGroup.visible = !ghostHide;
  };

  app.invalidate = function () {
    if (!app.sim && !app.showParticles) return;
    app.sim = null; app.playing = false; app.displayTime = 0;
    app.cache = { frames: [], bytes: 0, interval: 1, next: 0 }; app.history = []; app.lastResults = null;
    app.vp.setParticles(0);
    app.showParticles = false;
    AP.ui.renderLegend();
    AP.ui.drawTimeline();
  };

  app.rebuild = function (force) {
    if (app.sim && !force) return true;
    const scene = st().scene;
    const vis = scene.objects.filter((o) => !o.hidden);
    if (!vis.length) { W.toast('Nothing to simulate — add armour and a projectile (Shift+A)'); return false; }
    const t0 = performance.now();
    let data;
    try { data = AP.buildSimulation(scene); } catch (err) { console.error(err); W.toast('Build failed: ' + err.message); return false; }
    if (data.n === 0) { W.toast('No particles generated — check object sizes / half-model setting'); return false; }
    if (data.n > 600000) { W.toast(`Too many particles (${data.n.toLocaleString()}) — lower the budget`); return false; }
    app.sim = new AP.Sim(data);
    const ov = app.sim.overlapCount();
    if (ov.count > 0) W.dialog('Objects overlap', W.el('div', { class: 'note' }, `${ov.count} particle pairs start inside each other (${ov.pairs.map((p) => p.join(' ↔ ')).join(', ')}). Overlapping geometry creates huge forces at t = 0 — move the objects apart. You can still run it.`));
    for (const B of app.sim.bodies) if (B.type === 'projectile') {
      const o = scene.objects.find((x) => x.id === B.objId);
      const los = AP.losAnalysis(scene, o);
      // lateral footprint of the first plate hit: material outside it went around, not through, the armour
      B.los = { first: los.first, last: los.last, los: los.los, areal: los.areal, foot: AP.footprint(los.segs.length ? los.segs[0][2] : null, los.dir) };
    }
    app.vp.setParticles(data.n, data.h);
    app.showParticles = true; app.displayTime = 0;
    const bytesPerFrame = data.n * 23;
    const maxFrames = Math.max(30, Math.min(400, Math.floor(6e8 / bytesPerFrame)));
    app.cache = { frames: [], bytes: 0, interval: scene.settings.endTime / maxFrames, next: 0, max: maxFrames };
    app.history = [];
    app.vScale = Math.max(0.3, ...app.sim.bodies.map((b) => Math.hypot(...b.v0)), ...app.sim.bodies.filter((b) => b.liner).map((b) => b.liner.vtip * 0.6));
    AP.colorScales.velocity.hi = (app.vScale * 1000).toFixed(0) + ' m/s';
    app.cacheFrame();
    app.colorsDirty = true;
    W.toast(`Built ${data.n.toLocaleString()} particles, ${data.bonds.n.toLocaleString()} bonds (h = ${data.h.toFixed(2)} mm) in ${(performance.now() - t0).toFixed(0)} ms`);
    AP.ui.refresh();
    return true;
  };

  app.toggleParticles = function () {
    if (app.showParticles) { app.showParticles = false; app.playing = false; }
    else if (!app.sim) app.rebuild(); else app.showParticles = true;
    app.colorsDirty = true; AP.ui.refresh();
  };
  app.togglePlay = function () {
    if (AP.ops.modal) return;
    if (!app.sim && !app.rebuild()) return;
    app.showParticles = true;
    const end = st().scene.settings.endTime;
    if (!app.playing && app.displayTime >= end - 1e-6) { W.toast('Reached end time — raise "End" in the timeline to continue'); return; }
    app.playing = !app.playing;
    app.lastFrameT = performance.now();
    AP.ui.refresh();
    AP.ui.drawTimeline();
  };
  app.jumpStart = function () { app.playing = false; if (app.sim) app.displayTime = 0; app.colorsDirty = true; AP.ui.drawTimeline(); };
  app.seek = function (t) {
    if (!app.sim) return;
    app.playing = false;
    app.displayTime = Math.max(0, Math.min(t, app.sim.t));
    app.colorsDirty = true; AP.ui.drawTimeline();
  };
  app.stepFrame = function (dir) {
    if (!app.sim) { if (dir > 0 && app.rebuild()) {} return; }
    app.playing = false;
    if (dir < 0) { const f = app.frameAt(app.displayTime - 1e-6, true); app.displayTime = f ? f.t : 0; }
    else if (app.displayTime < app.sim.t - 1e-6) { const f = app.cache.frames.find((x) => x.t > app.displayTime + 1e-6); app.displayTime = f ? f.t : app.sim.t; }
    else { const target = app.sim.t + app.cache.interval; while (app.sim.t < target) app.simStep(); app.displayTime = app.sim.t; }
    app.colorsDirty = true; AP.ui.drawTimeline();
  };

  // ── cache ────────────────────────────────────────────────────────────
  app.cacheFrame = function () {
    const s = app.sim, n = s.n, C = app.cache;
    const f = { t: s.t, pos: new Float32Array(3 * n), speed: new Float32Array(n), temp: new Uint16Array(n), dmg: new Uint8Array(n), set: new Uint8Array(n), pres: new Int16Array(n), state: new Uint8Array(n), alive: new Uint8Array(n) };
    const setBuf = s.permanentSet(app.setBuf && app.setBuf.length === n ? app.setBuf : (app.setBuf = new Float32Array(n)));
    const P = s.P, V = s.V;
    for (let i = 0; i < n; i++) {
      const i3 = 3 * i;
      f.pos[i3] = P[i3]; f.pos[i3 + 1] = P[i3 + 1]; f.pos[i3 + 2] = P[i3 + 2];
      f.speed[i] = Math.sqrt(V[i3] * V[i3] + V[i3 + 1] * V[i3 + 1] + V[i3 + 2] * V[i3 + 2]);
      f.temp[i] = Math.min(65535, s.temp[i]);
      f.dmg[i] = Math.min(255, Math.round(255 * s.damage(i)));
      f.set[i] = Math.min(255, Math.round(setBuf[i] * 850));
      f.pres[i] = Math.max(-32000, Math.min(32000, Math.round(-s.sigM[i] * 100)));
      f.state[i] = s.state[i] | (s.jetF[i] ? 8 : 0) | (s.gPhi[i] > 0 ? Math.min(7, Math.round(s.gPhi[i] * 4)) << 4 : 0);
      f.alive[i] = s.alive[i];
    }
    C.frames.push(f); C.bytes += n * 23;
    C.next = s.t + C.interval;
    if (C.frames.length > C.max) { // decimate: keep every other frame, double the interval
      C.frames = C.frames.filter((_, i) => i % 2 === 0 || i === C.frames.length - 1);
      C.bytes = C.frames.length * n * 23; C.interval *= 2;
    }
    const r = s.results();
    app.lastResults = r;
    app.history.push({ t: s.t, r: r.map((x) => ({ depth: x.depth, vIntact: x.vIntact, residual: x.residual })) });
  };
  app.frameAt = function (t, before) {
    const F = app.cache.frames;
    let best = null;
    for (const f of F) { if (f.t <= t + 1e-9) best = f; else break; }
    return best || (before ? null : F[0]);
  };

  app.simStep = function () {
    const s = app.sim;
    s.step();
    if (s.t >= app.cache.next) app.cacheFrame();
  };

  // ── colouring ────────────────────────────────────────────────────────
  app.updateParticles = function () {
    const s = app.sim, vp = app.vp;
    if (!s || !vp.points) return;
    const live = app.displayTime >= s.t - 1e-9;
    const f = live ? null : app.frameAt(app.displayTime);
    const n = s.n, pos = vp.pPos, col = vp.pCol, size = vp.pSize, h = s.h;
    const mode = st().view.colorMode, hideGas = st().view.hideGas;
    const matRGB = s.matList.map((m) => hexRGB(m.color));
    const bodyRGB = s.bodies.map((_, i) => hexRGB(AP.bodyColor(i)));
    const vS = app.vScale;
    const P = s.P, V = s.V;
    const h3 = h * h * h, lnLo = Math.log(0.9), lnSpan = Math.log(19) - Math.log(0.9);
    const setLive = live && mode === 'set' ? s.permanentSet(app.setBuf && app.setBuf.length === n ? app.setBuf : (app.setBuf = new Float32Array(n))) : null;
    for (let i = 0; i < n; i++) {
      const i3 = 3 * i;
      let alive, state, jet, speed, temp, dmg, phi, pset = 0, pres = 0;
      if (live) {
        alive = s.alive[i]; state = s.state[i]; jet = s.jetF[i];
        pos[i3] = P[i3]; pos[i3 + 1] = P[i3 + 1]; pos[i3 + 2] = P[i3 + 2];
        if (mode === 'velocity') speed = Math.sqrt(V[i3] * V[i3] + V[i3 + 1] * V[i3 + 1] + V[i3 + 2] * V[i3 + 2]);
        temp = s.temp[i]; dmg = s.nb0[i] ? s.nbBroken[i] / s.nb0[i] : 0; phi = s.gPhi[i];
        if (setLive) pset = setLive[i];
        pres = -s.sigM[i];
      } else {
        alive = f.alive[i]; const sb = f.state[i]; state = sb & 7; jet = sb & 8; phi = (sb >> 4) / 4;
        pos[i3] = f.pos[i3]; pos[i3 + 1] = f.pos[i3 + 1]; pos[i3 + 2] = f.pos[i3 + 2];
        speed = f.speed[i]; temp = f.temp[i]; dmg = f.dmg[i] / 255; pset = f.set ? f.set[i] / 850 : 0; pres = f.pres ? f.pres[i] / 100 : 0;
      }
      if (!alive) { size[i] = 0; continue; }
      const gas = state === 1;
      if (gas && hideGas) { size[i] = 0; continue; }
      size[i] = gas ? h * (0.35 + 0.45 * Math.min(1, phi)) : h * 0.98;
      let c;
      if (mode === 'material') {
        if (gas) c = [255, 200 - 60 * (1 - Math.min(1, phi)), 80];
        else { const m = matRGB[s.mat[i]]; const k = 1 - 0.45 * Math.min(1, dmg * 1.4); c = jet || state >= 2 ? [Math.min(255, m[0] * 1.15 + 30), m[1] * 0.95, m[2] * 0.8] : [m[0] * k, m[1] * k, m[2] * k]; }
      } else if (mode === 'velocity') c = lerpStops(VEL, speed / vS);
      else if (mode === 'damage') c = gas ? [255, 210, 90] : lerpStops(DMG, dmg);
      else if (mode === 'temperature') c = gas ? [255, 230, 160] : lerpStops(TMP, (temp - 293) / (1800 - 293));
      else if (mode === 'body') c = bodyRGB[s.body[i]];
      else if (mode === 'density') c = gas ? [255, 210, 90] : lerpStops(RHO, (Math.log(s.mass[i] / h3) - lnLo) / lnSpan);
      else if (mode === 'pressure') {
        if (gas) c = [255, 200, 120];
        else if (pres >= 0) c = lerpStops(PRC, Math.sqrt(Math.min(1, pres / 20)));
        else c = lerpStops(PRT, Math.sqrt(Math.min(1, -pres / 5)));
        if (s.spalled[i] && live) { c = [c[0] * 0.5 + 60, c[1] * 0.5 + 200, c[2] * 0.5 + 220]; }
      }
      else if (mode === 'set') c = gas ? [255, 210, 90] : lerpStops(SET, pset / 0.3);
      else c = gas ? [255, 204, 85] : jet || state >= 2 ? [255, 138, 61] : dmg > 0.85 ? [204, 102, 102] : [143, 163, 184];
      col[i3] = c[0]; col[i3 + 1] = c[1]; col[i3 + 2] = c[2];
    }
    vp.markParticles();
  };

  // ── main loop ────────────────────────────────────────────────────────
  let lastUI = 0, stepsThisSec = 0, stepRate = 0, rateT = performance.now();
  app.loop = function (now) {
    const s = app.sim;
    if (app.playing && s) {
      const end = st().scene.settings.endTime;
      const dtReal = Math.min(0.1, (now - (app.lastFrameT || now)) / 1000);
      app.lastFrameT = now;
      if (app.displayTime < s.t - 1e-6) {
        // replay cached frames
        const rate = app.speedCap || Math.max(end / 6, 20);
        app.displayTime = Math.min(s.t, app.displayTime + rate * dtReal);
      } else if (s.t < end) {
        const t0 = performance.now(), simT0 = s.t;
        const cap = app.speedCap ? app.speedCap * dtReal : Infinity;
        while (performance.now() - t0 < 34 && s.t < end && s.t - simT0 < cap) { app.simStep(); stepsThisSec++; }
        app.displayTime = s.t;
      } else { app.playing = false; app.displayTime = s.t; AP.ui.refresh(); W.toast(`Finished at ${s.t.toFixed(1)} µs`); }
      app.colorsDirty = true;
    }
    if (app.showParticles && s && app.colorsDirty) { app.updateParticles(); app.colorsDirty = false; }
    if (app.vp.points) app.vp.points.visible = app.showParticles;
    if (st().workspace === 'layout') { app.vp.render(st()); app.gizmo.draw(); }
    if (now - rateT > 1000) { stepRate = stepsThisSec / ((now - rateT) / 1000); stepsThisSec = 0; rateT = now; }
    if (now - lastUI > 120) {
      lastUI = now;
      app.updateInfo(stepRate);
      AP.ui.drawTimeline();
      if (app.playing && AP.ui.tab === 'results' && now - (app.lastResUI || 0) > 600) { app.lastResUI = now; AP.ui.renderProperties(); }
    }
    requestAnimationFrame(app.loop);
  };

  app.updateInfo = function (rate) {
    const s = app.sim, el = document.getElementById('vpInfo');
    const S = st();
    const lines = [];
    const cam = app.vp.cam;
    lines.push(`<b>${cam.ortho ? 'Orthographic' : 'Perspective'}</b> · ${S.mode === 'edit' ? 'Edit Mode' : 'Object Mode'}` + (S.view.section ? ' · Section Y=0' : ''));
    const a = AP.activeObj();
    if (a) lines.push(`(${S.selection.length}) <b>${W.esc(a.name)}</b>`);
    if (s) {
      lines.push(`t = <b>${app.displayTime.toFixed(2)} µs</b>` + (app.displayTime < s.t - 1e-6 ? ` (cache · computed to ${s.t.toFixed(1)})` : ''));
      lines.push(`${s.n.toLocaleString()} particles · h ${s.h.toFixed(2)} mm · dt ${(s.dt * 1000).toFixed(1)} ns`);
      if (app.playing && rate) lines.push(`${rate.toFixed(0)} steps/s · ${(rate * s.dt).toFixed(2)} µs/s`);
      const r = app.lastResults && app.lastResults[0];
      if (r) lines.push(r.perforated ? `<b style="color:#ff8b7b">PERFORATED</b> · residual ${r.residual !== null ? (r.residual * 1000).toFixed(0) : '—'} m/s` : `penetration ${r.depth.toFixed(1)} / ${(r.los && r.los.los ? r.los.los : 0).toFixed(0)} mm LOS`);
    } else lines.push('<span style="opacity:.75">Space: build particles & simulate</span>');
    el.innerHTML = lines.join('<br>');
    const ts = document.getElementById('topstats');
    ts.textContent = s ? `${s.n.toLocaleString()} particles · ${s.steps.toLocaleString()} steps` : `h ≈ ${AP.estimateSpacing(S.scene).toFixed(2)} mm (est.)`;
  };

  // axis constraint line during G/R/S
  app.drawConstraint = function (M) {
    const g = app.vp.helpers;
    while (g.children.length) { const c = g.children.pop(); c.geometry.dispose(); }
    if (!M || M.axis === null) return;
    const cols = [0xe8475d, 0x8bd12c, 0x3f8ff5];
    const axes = M.plane ? [0, 1, 2].filter((a) => a !== M.axis) : [M.axis];
    for (const a of axes) {
      const d = new THREE.Vector3().setComponent(a, 5000);
      const geo = new THREE.BufferGeometry().setFromPoints([M.pivot.clone().sub(d), M.pivot.clone().add(d)]);
      g.add(new THREE.Line(geo, new THREE.LineBasicMaterial({ color: cols[a], depthTest: false })));
    }
  };

  // ── files ────────────────────────────────────────────────────────────
  app.newScene = function (exampleKey) {
    const go = () => {
      const scene = exampleKey ? AP.EXAMPLES[exampleKey].make() : { objects: [], settings: AP.defaultSettings() };
      scene.matOverrides = {};
      st().scene = scene; AP.applyMaterialOverrides(scene);
      const proj = scene.objects.find((o) => o.type === 'projectile');
      st().selection = proj ? [proj.id] : []; st().active = proj ? proj.id : null; st().mode = 'object'; st().editPart = null;
      app.invalidate();
      AP.commit('New scene');
      AP.ui.refresh();
      setTimeout(() => AP.ops.frameAll(), 20);
    };
    if (st().scene.objects.length) W.confirm('New scene', 'Replace the current scene? (You can undo with Ctrl+Z.)', 'Replace', go); else go();
  };
  app.saveFile = function () {
    AP.downloadText('armour-scene.json', JSON.stringify(st().scene, null, 1));
  };
  app.openFile = function (shellOnly) {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = '.json,application/json';
    inp.onchange = () => {
      const f = inp.files[0]; if (!f) return;
      f.text().then((txt) => {
        let d;
        try { d = JSON.parse(txt); } catch (e) { W.toast('Not a valid JSON file'); return; }
        if (!d || typeof d !== 'object') { W.toast('No scene objects in that file'); return; }
        if (shellOnly || (d.parts && !d.objects)) {
          if (!Array.isArray(d.parts)) { W.toast('No shell parts in that file'); return; }
          AP.ops.addDesign(d); W.toast(`Imported shell "${d.name || 'Shell'}"`);
          return;
        }
        if (!AP.isScene(d)) { W.toast('That file is not a valid scene'); return; }
        d.settings = AP.migrateSettings(Object.assign(AP.defaultSettings(), d.settings || {}));
        st().scene = d; AP.applyMaterialOverrides(d); st().selection = []; st().active = null;
        app.invalidate(); AP.commit('Open'); AP.ui.refresh(); setTimeout(() => AP.ops.frameAll(), 20);
      });
    };
    inp.click();
  };

  app.bindSplitters = function () {
    const sp = document.getElementById('splitR'), right = document.getElementById('right');
    sp.addEventListener('pointerdown', (e) => {
      sp.setPointerCapture(e.pointerId);
      const x0 = e.clientX, w0 = right.offsetWidth;
      const mv = (ev) => { right.style.width = Math.max(240, Math.min(700, w0 - (ev.clientX - x0))) + 'px'; };
      const up = () => { sp.removeEventListener('pointermove', mv); sp.removeEventListener('pointerup', up); };
      sp.addEventListener('pointermove', mv); sp.addEventListener('pointerup', up);
    });
    const so = document.getElementById('splitO'), ol = document.getElementById('outliner');
    so.addEventListener('pointerdown', (e) => {
      so.setPointerCapture(e.pointerId);
      const y0 = e.clientY, h0 = ol.offsetHeight;
      const mv = (ev) => { ol.style.height = Math.max(60, Math.min(600, h0 + ev.clientY - y0)) + 'px'; };
      const up = () => { so.removeEventListener('pointermove', mv); so.removeEventListener('pointerup', up); };
      so.addEventListener('pointermove', mv); so.addEventListener('pointerup', up);
    });
  };

  window.addEventListener('DOMContentLoaded', () => {
    if (!window.THREE) { document.body.innerHTML = '<p style="padding:20px;color:#eee">Could not load three.js from the CDN — check your internet connection.</p>'; return; }
    app.init();
  });
})();
