// Scene model helpers: geometry of parts, transforms, volumes, line-of-sight analysis, undo history.
(function () {
  const AP = (window.AP = window.AP || {});
  const D2R = Math.PI / 180;

  // Outer radius of a revolved part at axial distance u from its start.
  AP.partRadius = function (p, u) {
    const L = Math.max(1e-6, p.length);
    if (p.shape === 'cylinder') return p.r0;
    if (p.shape === 'cone') return p.r0 + (p.r1 - p.r0) * (u / L);
    if (p.shape === 'ogive') {
      const R = p.r0;
      if (R <= 0) return 0;
      if (L < R) { const q = u / L; return q >= 1 ? 0 : R * Math.sqrt(1 - q * q); }
      const rho = (R * R + L * L) / (2 * R);
      const v = rho * rho - u * u;
      return v > 0 ? Math.max(0, Math.sqrt(v) - (rho - R)) : 0;
    }
    return 0;
  };

  AP.partMaxRadius = function (p) {
    if (p.shape === 'fins') return p.rootR + p.span;
    if (p.shape === 'cone') return Math.max(p.r0, p.r1);
    return p.r0;
  };

  // Classify a local point against a part. Returns null (outside) or {mat, f, liner}.
  // h = particle spacing; thin walls are widened to >= 1.2h and their density scaled so mass is preserved.
  AP.partAt = function (p, lx, ly, lz, h) {
    const u = lx - p.x;
    if (u < 0 || u > p.length) return null;
    if (p.shape === 'fins') {
      const tEff = Math.max(p.thick, 1.2 * h);
      const n = Math.max(1, p.count | 0);
      for (let k = 0; k < n; k++) {
        const th = (p.angle || 0) * D2R + (k * 2 * Math.PI) / n;
        const c = Math.cos(th), s = Math.sin(th);
        const sr = ly * c + lz * s, q = -ly * s + lz * c;
        if (sr >= p.rootR - 0.5 * h && sr <= p.rootR + p.span && Math.abs(q) <= tEff / 2) return { mat: p.material, f: p.thick / tEff, liner: false, p };
      }
      return null;
    }
    const r = Math.sqrt(ly * ly + lz * lz);
    const R = AP.partRadius(p, u);
    if (r > R) return null;
    if (!p.hollow) return { mat: p.material, f: 1, liner: !!p.liner, p };
    const wEff = Math.max(p.wall, 1.2 * h);
    const du = Math.min(1, p.length * 0.01);
    const slope = Math.abs(AP.partRadius(p, Math.min(p.length, u + du)) - AP.partRadius(p, Math.max(0, u - du))) / (2 * du);
    const radialWall = Math.min(5 * wEff, wEff * Math.sqrt(1 + slope * slope));
    if (r >= R - radialWall) return { mat: p.material, f: p.wall / wEff, liner: !!p.liner, p };
    if (p.fill === 'none') return null;
    return { mat: p.fill, f: 1, liner: false, p: null };
  };

  // Material at a projectile-local point (later parts override earlier ones). null = empty.
  AP.projectileAt = function (obj, lx, ly, lz, h) {
    let res = null;
    for (const p of obj.parts) {
      const m = AP.partAt(p, lx, ly, lz, h);
      if (m) res = m;
    }
    if (res && res.mat === 'void') return null;
    return res;
  };

  AP.projectileBounds = function (obj) {
    let x0 = Infinity, x1 = -Infinity, R = 0;
    for (const p of obj.parts) {
      x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x + p.length);
      R = Math.max(R, AP.partMaxRadius(p));
    }
    if (!isFinite(x0)) { x0 = 0; x1 = 1; }
    return { x0, x1, R };
  };

  AP.objectQuaternion = function (o) {
    return new THREE.Quaternion().setFromEuler(new THREE.Euler(o.rotation[0] * D2R, o.rotation[1] * D2R, o.rotation[2] * D2R, 'XYZ'));
  };
  AP.objectMatrix = function (o) {
    const m = new THREE.Matrix4();
    m.compose(new THREE.Vector3(...o.position), AP.objectQuaternion(o), new THREE.Vector3(1, 1, 1));
    return m;
  };
  AP.projectileDir = function (o) { return new THREE.Vector3(1, 0, 0).applyQuaternion(AP.objectQuaternion(o)); };

  // Approximate solid volume (mm³) for resolution estimates.
  AP.objectVolume = function (o) {
    if (o.type === 'armour') return o.size[0] * o.size[1] * o.size[2];
    let v = 0;
    const b = AP.projectileBounds(o);
    const N = 80, dx = (b.x1 - b.x0) / N;
    for (let i = 0; i < N; i++) {
      const x = b.x0 + (i + 0.5) * dx;
      let R = 0;
      for (const p of o.parts) {
        if (p.shape === 'fins' || p.material === 'void') continue;
        const u = x - p.x;
        if (u >= 0 && u <= p.length) R = Math.max(R, AP.partRadius(p, u));
      }
      v += Math.PI * R * R * dx;
    }
    for (const p of o.parts) if (p.shape === 'fins') v += p.count * p.span * p.length * Math.max(p.thick, 2);
    return Math.max(v, 1);
  };

  // Mass (kg) and composition of a projectile, sampled on a fine grid in the r–x plane.
  AP.projectileMass = function (o) {
    const b = AP.projectileBounds(o);
    const nx = 160, nr = 60, dx = (b.x1 - b.x0) / nx, dr = Math.max(b.R, 1) / nr;
    let mass = 0, he = 0;
    for (let i = 0; i < nx; i++) {
      const x = b.x0 + (i + 0.5) * dx;
      for (let j = 0; j < nr; j++) {
        const r = (j + 0.5) * dr;
        let res = null;
        for (const p of o.parts) { if (p.shape === 'fins') continue; const m = AP.partAt(p, x, r, 0, 0); if (m) res = m; }
        if (!res || res.mat === 'void') continue;
        const mat = AP.MATERIALS[res.mat]; if (!mat) continue;
        const rho = res.p && res.p.density ? res.p.density : mat.rho;
        const dm = rho * 2 * Math.PI * r * dr * dx * 1e-6; // g/cm³·mm³ → kg
        mass += dm; if (mat.he) he += dm;
      }
    }
    for (const p of o.parts) if (p.shape === 'fins') { const m = AP.MATERIALS[p.material]; if (m) mass += (p.density || m.rho) * p.count * p.span * p.length * p.thick * 1e-6; }
    return { mass, he };
  };

  // Intersect a world ray with an armour box; returns [tEnter, tExit] or null.
  AP.rayBox = function (o, origin, dir) {
    const inv = AP.objectMatrix(o).invert();
    const lo = origin.clone().applyMatrix4(inv);
    const ld = dir.clone().transformDirection(inv);
    let t0 = -Infinity, t1 = Infinity;
    for (let a = 0; a < 3; a++) {
      const h = o.size[a] / 2, oa = lo.getComponent(a), da = ld.getComponent(a);
      if (Math.abs(da) < 1e-12) { if (oa < -h || oa > h) return null; continue; }
      let ta = (-h - oa) / da, tb = (h - oa) / da;
      if (ta > tb) [ta, tb] = [tb, ta];
      t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
      if (t0 > t1) return null;
    }
    if (t1 < 0) return null;
    return [Math.max(0, t0), t1, o];
  };

  // Line-of-sight analysis along a projectile's flight line.
  AP.losAnalysis = function (scene, proj) {
    const q = AP.objectQuaternion(proj);
    const b = AP.projectileBounds(proj);
    const dir = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
    const nose = new THREE.Vector3(b.x1, 0, 0).applyQuaternion(q).add(new THREE.Vector3(...proj.position));
    const segs = [];
    for (const o of scene.objects) {
      if (o.type !== 'armour' || o.hidden) continue;
      const s = AP.rayBox(o, nose, dir);
      if (s) segs.push(s);
    }
    segs.sort((a, b) => a[0] - b[0]);
    let los = 0, areal = 0;
    for (const [t0, t1, o] of segs) {
      los += t1 - t0;
      areal += (t1 - t0) * AP.boxMeanDensity(o); // mm·g/cm³ → kg/m² (×1)
    }
    return {
      nose, dir, segs, los, areal,
      first: segs.length ? segs[0][0] : null,
      last: segs.length ? Math.max(...segs.map((s) => s[1])) : null,
      rhaMassEq: areal / 7.85,
    };
  };

  AP.boxMeanDensity = function (o) {
    const body = AP.MATERIALS[o.material];
    const V = o.size[0] * o.size[1] * o.size[2];
    let m = 0, used = 0;
    o.faces.forEach((f, i) => {
      if (!f.mat || !AP.MATERIALS[f.mat]) return;
      const a = i >> 1;
      const area = V / o.size[a];
      const vol = area * Math.min(f.t, o.size[a] / 2);
      m += vol * AP.MATERIALS[f.mat].rho; used += vol;
    });
    m += Math.max(0, V - used) * (body ? body.rho : 7.85);
    return m / V;
  };

  // PER (Pugh–Eichelberger–Rostoker) estimate for a shaped-charge liner, sampled along its length.
  // Same formulas as the solver: V0 from Gurney (open sandwich, C/M), δ from the detonation sweep, β = α + 2δ.
  AP.perEstimate = function (o) {
    const lp = o.parts.find((p) => p.liner && p.shape !== 'fins');
    if (!lp) return null;
    let he = null;
    for (const p of o.parts) { const m = AP.MATERIALS[p.material], f = AP.MATERIALS[p.fill]; if (m && m.he) he = m; else if (p.hollow && f && f.he) he = f; }
    if (!he) return { error: 'No explosive behind the liner' };
    const G = he.D / 2.97, rhoL = lp.density || (AP.MATERIALS[lp.material] || { rho: 8.9 }).rho;
    const scale = (o.jet && o.jet.scale) || 1, massK = (o.jet && o.jet.massK) || 1;
    const b = AP.projectileBounds(o);
    const heRadius = (x) => { let r = 0; for (let rr = 0.25; rr <= b.R; rr += 0.5) { const res = AP.projectileAt(o, x, rr, 0, 0); if (res && AP.MATERIALS[res.mat] && AP.MATERIALS[res.mat].he) r = rr; } return r; };
    const pts = [];
    for (let k = 0; k < 12; k++) {
      const u = lp.length * (0.04 + 0.92 * (k / 11)), x = lp.x + u, du = lp.length * 0.01;
      const R = AP.partRadius(lp, u);
      const al = Math.max(0.05, Math.min(1.4, Math.atan(Math.abs(AP.partRadius(lp, Math.min(lp.length, u + du)) - AP.partRadius(lp, Math.max(0, u - du))) / (2 * du))));
      const tHE = Math.max(0.5, (heRadius(x) - R) * Math.cos(al));
      const cm = Math.max(0.05, (he.rho * tHE * 1.4) / (rhoL * Math.max(0.2, lp.wall))), mc = 1 / cm;
      const V0 = G * Math.sqrt(3 / (1 + 5 * mc + 4 * mc * mc)) * scale;
      const de = Math.asin(Math.min(0.95, V0 / (2 * he.D / Math.cos(al))));
      const be = al + 2 * de;
      pts.push({ u, V0, vj: (V0 * Math.cos(al / 2)) / Math.sin(be / 2), vs: (V0 * Math.sin(al / 2)) / Math.cos(be / 2), fj: Math.min(0.6, Math.sin(be / 2) ** 2 * massK), al });
    }
    const v = o.velocity / 1000;
    const cd = 2 * Math.max(AP.partMaxRadius(lp), 1);
    const standoff = b.x1 - (lp.r0 <= lp.r1 ? lp.x + lp.length : lp.x);
    return {
      tip: v + pts[0].vj, tail: v + pts[pts.length - 1].vj, slug: v + pts.reduce((s, p) => s + p.vs, 0) / pts.length,
      fj: pts.reduce((s, p) => s + p.fj, 0) / pts.length, V0max: Math.max(...pts.map((p) => p.V0)),
      angle: (2 * pts[Math.floor(pts.length / 2)].al * 180) / Math.PI, cd, standoff, standoffCD: standoff / cd,
      // rough hydrodynamic estimate (stretched jet × √(ρjet/ρRHA)), calibrated against this solver's own HEAT results
      penRHA: cd * Math.min(7, 0.5 * (pts[0].vj - pts[pts.length - 1].vj) * Math.sqrt(rhoL / 7.85) * 1.6 * Math.min(1.25, 0.8 + 0.15 * standoff / cd)),
    };
  };

  // ── App state & undo ──────────────────────────────────────────────────
  AP.state = {
    scene: null,
    selection: [], active: null, mode: 'object', workspace: 'layout',
    editFaces: [], editPart: null,
    view: { colorMode: 'material', section: false, showMeshes: false, xray: false },
  };

  const hist = { undo: [], redo: [], last: null };
  AP.history = hist;
  AP.snapshot = () => JSON.stringify({ scene: AP.state.scene, selection: AP.state.selection, active: AP.state.active });
  AP.resetHistory = () => { hist.undo = []; hist.redo = []; hist.last = AP.snapshot(); };
  // Call after any committed edit. invalidate=false for edits that don't affect physics.
  AP.commit = function (label, invalidate = true) {
    const snap = AP.snapshot();
    if (snap === hist.last) return;
    hist.undo.push(hist.last); if (hist.undo.length > 120) hist.undo.shift();
    hist.redo = []; hist.last = snap;
    if (invalidate && AP.onSceneChanged) AP.onSceneChanged();
    AP.autosave();
  };
  function restore(snap) {
    const s = JSON.parse(snap);
    AP.state.scene = s.scene; AP.state.selection = s.selection || []; AP.state.active = s.active || null;
    hist.last = snap;
    if (AP.onSceneChanged) AP.onSceneChanged();
    AP.autosave();
  }
  AP.undo = () => { if (!hist.undo.length) return false; hist.redo.push(hist.last); restore(hist.undo.pop()); return true; };
  AP.redo = () => { if (!hist.redo.length) return false; hist.undo.push(hist.last); restore(hist.redo.pop()); return true; };

  AP.autosave = function () {
    try { localStorage.setItem('armourphysics.scene.v1', JSON.stringify(AP.state.scene)); } catch (e) { /* storage unavailable */ }
  };
  AP.loadAutosave = function () {
    try { const s = localStorage.getItem('armourphysics.scene.v1'); return s ? JSON.parse(s) : null; } catch (e) { return null; }
  };

  AP.getObj = (id) => (AP.state.scene ? AP.state.scene.objects.find((o) => o.id === id) : null);
  AP.activeObj = () => AP.getObj(AP.state.active);
  AP.selectedObjs = () => AP.state.selection.map(AP.getObj).filter(Boolean);
})();
