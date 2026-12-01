// Turns the editable scene into particles + bonds for the solver.
// Every object becomes one body on its own lattice (spacing h, aligned to the object's local frame).
// Neighbours within √2·h are joined by elasto-plastic bonds; bodies interact through contact.
(function () {
  const AP = (window.AP = window.AP || {});
  const KAPPA = 0.4; // bond stiffness factor: k = κ·E·h for an 18-neighbour (face + edge) cubic lattice
  const KAPPA_C = 1.0; // contact stiffness factor: kc = κc·K·h
  // A bond lattice is intrinsically stronger than the continuum it represents (yield is per bond, flow needs many bonds
  // to slip together), so bond yield strains are calibrated down. 0.6 reproduces long-rod penetration and keeps spall.
  const LATTICE_YIELD = 0.6;

  const OFF13 = [];
  for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++)
    if ((dz > 0 || (dz === 0 && dy > 0) || (dz === 0 && dy === 0 && dx > 0)) && Math.abs(dx) + Math.abs(dy) + Math.abs(dz) <= 2) OFF13.push([dx, dy, dz]);
  const key3 = (i, j, k) => ((i + 4096) * 8192 + (j + 4096)) * 8192 + (k + 4096);

  AP.estimateSpacing = function (scene) {
    const S = scene.settings;
    if (!S.autoH) return S.h;
    let vol = 0;
    for (const o of scene.objects) if (!o.hidden) vol += AP.objectVolume(o);
    if (S.half) vol *= 0.5;
    return Math.max(0.25, Math.min(40, Math.cbrt(vol / Math.max(1000, S.budget))));
  };

  AP.buildSimulation = function (scene) {
    const S = scene.settings;
    const h = AP.estimateSpacing(scene);
    const half = !!S.half;
    const objs = scene.objects.filter((o) => !o.hidden);

    const px = [], py = [], pz = [], vx = [], vy = [], vz = [];
    const mass = [], matIdx = [], bodyIdx = [], fixed = [], liner = [], lxA = [], rA = [];
    const alive0 = [], twinArr = [], linA = [], linCM = []; // liner geometry + explosive loading (for PER jet formation)
    const matList = [], matMap = {};
    const getMat = (id) => { if (!(id in matMap)) { matMap[id] = matList.length; matList.push(AP.MATERIALS[id]); } return matMap[id]; };
    const bonds = { i: [], j: [], mirror: [] };
    const bodies = [];

    for (const o of objs) {
      const m4 = AP.objectMatrix(o);
      const q = AP.objectQuaternion(o);
      const pts = []; // {i,j,k, lx,ly,lz, mat, f, liner, fixed}
      if (o.type === 'armour') {
        const n = o.size.map((s) => Math.max(1, Math.round(s / h)));
        if (half) n[1] = Math.max(2, 2 * Math.round(o.size[1] / (2 * h)));
        const hl = n.map((c) => (c * h) / 2);
        const thin = o.size.indexOf(Math.min(...o.size));
        for (let i = 0; i < n[0]; i++) for (let j = 0; j < n[1]; j++) for (let k = 0; k < n[2]; k++) {
          const l = [(i - (n[0] - 1) / 2) * h, (j - (n[1] - 1) / 2) * h, (k - (n[2] - 1) / 2) * h];
          let mat = o.material, f = 1, best = Infinity;
          for (let fi = 0; fi < 6; fi++) {
            const fc = o.faces[fi];
            if (!fc || !fc.mat || !(fc.t > 0)) continue;
            const a = fi >> 1, sgn = fi & 1 ? -1 : 1;
            const dist = hl[a] - sgn * l[a]; // distance from face plane to particle centre
            const layers = Math.max(1, Math.round(fc.t / h));
            if (dist < layers * h && dist < best) { best = dist; mat = fc.mat; f = Math.min(1, fc.t / (layers * h)); }
          }
          if (!AP.MATERIALS[mat]) continue;
          let fx = false;
          if (o.fixedEdges) {
            for (let a = 0; a < 3; a++) if (a !== thin && Math.abs(l[a]) > hl[a] - h * 1.01 && !(half && a === 1 && l[a] < 0)) fx = true;
          }
          pts.push({ i, j, k, l, mat, f, liner: false, fixed: fx });
        }
      } else {
        const b = AP.projectileBounds(o);
        const nx = Math.max(1, Math.ceil((b.x1 - b.x0) / h));
        const K = Math.max(1, Math.ceil(b.R / h));
        for (let i = 0; i < nx; i++) for (let j = -K; j < K; j++) for (let k = -K; k < K; k++) {
          const l = [b.x0 + (i + 0.5) * h, (j + 0.5) * h, (k + 0.5) * h];
          const res = AP.projectileAt(o, l[0], l[1], l[2], h);
          if (!res || !AP.MATERIALS[res.mat]) continue;
          const dens = res.p && res.p.density && res.mat === res.p.material ? res.p.density / AP.MATERIALS[res.mat].rho : 1;
          pts.push({ i, j, k, l, mat: res.mat, f: res.f * dens, liner: res.liner, lp: res.liner ? res.p : null, fixed: false });
        }
      }
      // explosive radius per axial slice: how much charge sits behind each liner element
      const heR = new Map();
      let heRho = 0;
      for (const p of pts) {
        const m = AP.MATERIALS[p.mat];
        if (!m.he) continue;
        heRho = Math.max(heRho, m.rho);
        const r = Math.hypot(p.l[1], p.l[2]);
        if (!(heR.get(p.i) >= r)) heR.set(p.i, r);
      }

      // transform → world, apply symmetry cut
      const bIdx = bodies.length;
      const start = px.length;
      const map = new Map();
      const v = new THREE.Vector3();
      const vel = o.type === 'projectile' ? new THREE.Vector3(1, 0, 0).applyQuaternion(q).multiplyScalar(o.velocity / 1000) : new THREE.Vector3();
      for (const p of pts) {
        v.set(p.l[0], p.l[1], p.l[2]).applyMatrix4(m4);
        if (half && v.y <= 1e-6) continue;
        const mi = getMat(p.mat);
        const mat = AP.MATERIALS[p.mat];
        map.set(key3(p.i, p.j, p.k), px.length);
        px.push(v.x); py.push(v.y); pz.push(v.z);
        vx.push(vel.x); vy.push(vel.y); vz.push(vel.z);
        mass.push(mat.rho * p.f * h * h * h);
        matIdx.push(mi); bodyIdx.push(bIdx); fixed.push(p.fixed ? 1 : 0); liner.push(p.liner ? 1 : 0);
        lxA.push(p.l[0]); rA.push(Math.hypot(p.l[1], p.l[2]));
        alive0.push(1); twinArr.push(-1);
        if (p.lp) {
          // local liner half-angle and charge-to-liner mass ratio C/M for this element
          const lp = p.lp, u = p.l[0] - lp.x, du = Math.max(0.2, lp.length * 0.01);
          const slope = (AP.partRadius(lp, Math.min(lp.length, u + du)) - AP.partRadius(lp, Math.max(0, u - du))) / (2 * du);
          const alpha = Math.max(0.05, Math.min(1.4, Math.atan(Math.abs(slope))));
          const r = Math.hypot(p.l[1], p.l[2]);
          const rHE = Math.max(heR.get(p.i - 1) || 0, heR.get(p.i) || 0, heR.get(p.i + 1) || 0);
          const tHE = Math.max(0.5 * h, (rHE - r) * Math.cos(alpha));
          const rhoL = lp.density || AP.MATERIALS[lp.material].rho;
          linA.push(alpha); linCM.push((heRho * tHE * 1.4) / (rhoL * Math.max(0.2, lp.wall))); // 1.4: steel-case confinement
        } else { linA.push(0); linCM.push(0); }
      }
      const end0 = px.length;
      if (end0 === start) continue;

      // internal bonds via lattice indices
      for (const p of pts) {
        const a = map.get(key3(p.i, p.j, p.k));
        if (a === undefined) continue;
        for (const [dx, dy, dz] of OFF13) {
          const c = map.get(key3(p.i + dx, p.j + dy, p.k + dz));
          if (c !== undefined) { bonds.i.push(a); bonds.j.push(c); bonds.mirror.push(0); }
        }
      }
      // mirror bonds across the symmetry plane y = 0
      if (half) {
        const rb = 1.5 * h, near = [];
        for (let a = start; a < end0; a++) if (py[a] < rb) near.push(a);
        const cells = new Map();
        const ck = (x, y, z) => key3(Math.floor(x / rb), Math.floor(y / rb), Math.floor(z / rb));
        for (const a of near) { const kk = ck(px[a], py[a], pz[a]); if (!cells.has(kk)) cells.set(kk, []); cells.get(kk).push(a); }
        for (const a of near) {
          const mx = px[a], my = -py[a], mz = pz[a];
          const cx = Math.floor(mx / rb), cy = Math.floor(my / rb), cz = Math.floor(mz / rb);
          for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 2; dy++) for (let dz = -1; dz <= 1; dz++) {
            const list = cells.get(key3(cx + dx, cy + dy, cz + dz));
            if (!list) continue;
            for (const c of list) {
              if (c < a) continue;
              const d = Math.hypot(px[c] - mx, py[c] - my, pz[c] - mz);
              if (d > 0.5 * h && d < rb) { bonds.i.push(a); bonds.j.push(c); bonds.mirror.push(1); }
            }
          }
        }
      }

      const end = px.length;

      // body metadata
      const B = { type: o.type, objId: o.id, name: o.name, start, end, he: [], liners: [], fuse: null, liner: null, v0: vel.toArray() };
      for (let a = start; a < end; a++) {
        if (AP.MATERIALS[matList[matIdx[a]].id].he) B.he.push(a);
        if (liner[a]) B.liners.push(a);
      }
      if (o.type === 'projectile') {
        B.dir = new THREE.Vector3(1, 0, 0).applyQuaternion(q).toArray();
        const bb = AP.projectileBounds(o);
        B.nose0 = new THREE.Vector3(bb.x1, 0, 0).applyMatrix4(m4).toArray();
        B.length = bb.x1 - bb.x0;
        if (B.he.length) {
          // initiation reference particle: rear-most (base) or front-most (nose) HE particle near the axis
          let best = -1, bs = Infinity;
          for (const a of B.he) {
            const s = (o.fuse.init === 'nose' ? -lxA[a] : lxA[a]) + 0.5 * rA[a];
            if (s < bs) { bs = s; best = a; }
          }
          B.ref = best;
          B.fuse = { type: o.fuse.type, delay: o.fuse.delay || 0 };
          let D = 0; for (const a of B.he) D = Math.max(D, matList[matIdx[a]].D || 0); B.D = D;
        }
        const lp = o.parts.find((p) => p.liner && p.shape !== 'fins');
        if (lp && B.liners.length && B.he.length) {
          const apexL = lp.r0 <= lp.r1 ? lp.x : lp.x + lp.length;
          const axisSign = lp.r0 <= lp.r1 ? 1 : -1;
          B.liner = {
            apex0: new THREE.Vector3(apexL, 0, 0).applyMatrix4(m4).toArray(),
            axis: new THREE.Vector3(axisSign, 0, 0).applyQuaternion(q).toArray(),
            // jet velocity spread within one lattice slice (lets a slice's jet particles stretch into single file)
            dV: (() => { const e = AP.perEstimate(o); return e && !e.error ? (Math.abs(e.tip - e.tail) / (0.92 * lp.length)) * h : 0; })(),
            cd: 2 * Math.max(AP.partMaxRadius(lp), 1), len: lp.length, scale: (o.jet && o.jet.scale) || 1, massK: (o.jet && o.jet.massK) || 1, G: B.D / 2.97, // Gurney √2E ≈ D/2.97
          };
        }
      }
      bodies.push(B);
    }

    const n = px.length;
    const pos = new Float64Array(3 * n), velA = new Float64Array(3 * n);
    for (let a = 0; a < n; a++) {
      pos[3 * a] = px[a]; pos[3 * a + 1] = py[a]; pos[3 * a + 2] = pz[a];
      velA[3 * a] = vx[a]; velA[3 * a + 1] = vy[a]; velA[3 * a + 2] = vz[a];
    }

    // bond properties — each bond is governed by the weaker (lower-yield) of its two materials
    const nb = bonds.i.length;
    const bi = Int32Array.from(bonds.i), bj = Int32Array.from(bonds.j);
    const bflag = new Uint8Array(nb), bmat = new Uint8Array(nb);
    const bL0 = new Float64Array(nb), bLp = new Float64Array(nb), bLq = new Float64Array(nb), bEp = new Float32Array(nb);
    const bk = new Float64Array(nb), bc = new Float64Array(nb);
    const bsy = new Float64Array(nb), bsf = new Float64Array(nb), bsfc = new Float64Array(nb), bspall = new Float64Array(nb);
    const nb0 = new Uint16Array(n), stiff = new Float64Array(n);
    const zb = S.bondDamping, ss = S.strengthScale;
    for (let b = 0; b < nb; b++) {
      const i = bi[b], j = bj[b], mir = bonds.mirror[b];
      bflag[b] = mir ? 2 : 0;
      const dyv = mir ? -py[j] - py[i] : py[j] - py[i];
      const L = Math.hypot(px[j] - px[i], dyv, pz[j] - pz[i]);
      const mi = matList[matIdx[i]], mj = matList[matIdx[j]];
      const gov = mi.sy <= mj.sy ? matIdx[i] : matIdx[j];
      const mg = matList[gov];
      bmat[b] = gov;
      const Eb = (2 * mi.E * mj.E) / (mi.E + mj.E);
      const k = KAPPA * Eb * h;
      bL0[b] = L; bLp[b] = L; bLq[b] = L; bk[b] = k;
      const mred = (mass[i] * mass[j]) / (mass[i] + mass[j]);
      bc[b] = zb * 2 * Math.sqrt(k * mred);
      bsy[b] = (Math.min(mi.sy, mj.sy) * ss * LATTICE_YIELD) / Eb;
      bsf[b] = Math.min(mi.ef, mj.ef);
      const eci = mi.ec > 0 ? mi.ec : 1e9, ecj = mj.ec > 0 ? mj.ec : 1e9;
      bsfc[b] = Math.min(eci, ecj);
      // spall strength (GPa) of the weaker side; penetrators themselves don't spall here (their compressive stress isn't
      // capped by flow strength in a lattice, so reflections from their tails would be exaggerated)
      bspall[b] = bodies[bodyIdx[i]].type === 'projectile' ? 1e9 : Math.min(mi.spall, mj.spall);
      // polymers/fibres stiffen with rate and stretch: budget for up to 4× in the stable time step
      const kmax = mg.model === 'polymer' || mg.model === 'fibre' ? 4 * k : k;
      nb0[i]++; stiff[i] += kmax;
      if (!(mir && i === j)) { nb0[j]++; stiff[j] += kmax; }
    }

    // bounding domain (particles leaving it are removed)
    let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let a = 0; a < n; a++) for (let c = 0; c < 3; c++) { lo[c] = Math.min(lo[c], pos[3 * a + c]); hi[c] = Math.max(hi[c], pos[3 * a + c]); }
    const ext = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
    const margin = Math.max(80, 0.6 * ext);
    const domain = { lo: lo.map((x) => x - margin), hi: hi.map((x) => x + margin) };

    return {
      n, h, half, pos, vel: velA, mass: Float64Array.from(mass), mat: Uint8Array.from(matIdx), body: Uint16Array.from(bodyIdx),
      fixed: Uint8Array.from(fixed), liner: Uint8Array.from(liner), alive: Uint8Array.from(alive0), twin: Int32Array.from(twinArr), linA: Float32Array.from(linA), linCM: Float32Array.from(linCM), matList, bodies, nb0, stiff,
      bonds: { n: nb, bi, bj, bflag, bmat, bL0, bLp, bLq, bEp, bk, bc, bsy, bsf, bsfc, bspall },
      domain, settings: Object.assign({}, S), kappaC: KAPPA_C,
      sceneSnapshot: JSON.parse(JSON.stringify(scene)),
    };
  };
})();
