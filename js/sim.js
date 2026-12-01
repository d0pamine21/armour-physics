// Particle solver.
//  • Elasto-plastic bonds (bond-based peridynamics-like lattice): yield → plastic flow, plastic work → heat,
//    thermal softening, tensile / compressive failure.
//  • Penalty contact with damping and friction between every pair of particles closer than h; contact stiffens with
//    compression (Hugoniot slope s) so shock fronts steepen.
//  • Per-particle mean stress from the virial of all pair forces → pressure field, shock visualisation and spall:
//    only the deviatoric part of a bond's stretch can yield, so hydrostatic tension from a reflected shock builds up
//    elastically until it exceeds the material's spall strength and the material tears apart.
//  • Explosives: detonation front at velocity D from the initiation point; detonated particles become
//    gas with an SPH pressure P = Pcj·(φ/φ0)^γ that pushes everything around them.
//  • Shaped-charge liners: physical (gas-driven collapse) or PER (Pugh–Eichelberger–Rostoker): each liner element is
//    driven inward at its Gurney velocity V0 (from its local C/M), tilted by the Taylor angle δ, collapses conically
//    onto the axis and there splits into a fast jet (mass sin²(β/2)) and a slow slug, conserving momentum.
(function () {
  const AP = (window.AP = window.AP || {});

  const ODX = [], ODY = [], ODZ = [];
  for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++)
    if (dz > 0 || (dz === 0 && dy > 0) || (dz === 0 && dy === 0 && dx > 0)) { ODX.push(dx); ODY.push(dy); ODZ.push(dz); }
  const NO = ODX.length;

  function hash(x, y, z, mask) { return (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) & mask; }

  class Grid {
    constructor(n, cell) {
      this.cell = cell; this.inv = 1 / cell;
      let T = 1; while (T < 2 * n) T <<= 1;
      this.T = T; this.mask = T - 1;
      this.start = new Int32Array(T + 1); this.cursor = new Int32Array(T);
      this.sorted = new Int32Array(n); this.key = new Int32Array(n);
      this.cx = new Int32Array(n); this.cy = new Int32Array(n); this.cz = new Int32Array(n);
    }
    build(P, alive, n) {
      const inv = this.inv, mask = this.mask, start = this.start, key = this.key, cx = this.cx, cy = this.cy, cz = this.cz;
      start.fill(0);
      for (let i = 0; i < n; i++) {
        if (!alive[i]) { key[i] = -1; continue; }
        const i3 = 3 * i;
        const a = Math.floor(P[i3] * inv), b = Math.floor(P[i3 + 1] * inv), c = Math.floor(P[i3 + 2] * inv);
        cx[i] = a; cy[i] = b; cz[i] = c;
        const k = hash(a, b, c, mask); key[i] = k; start[k + 1]++;
      }
      const T = this.T;
      for (let k = 1; k <= T; k++) start[k] += start[k - 1];
      const cur = this.cursor; cur.set(start.subarray(0, T));
      const sorted = this.sorted;
      for (let i = 0; i < n; i++) { const k = key[i]; if (k >= 0) sorted[cur[k]++] = i; }
    }
  }

  // cubic-spline SPH kernel with smoothing length hs, support 2hs
  function W(r, hs) {
    const q = r / hs, s = 1 / (Math.PI * hs * hs * hs);
    if (q < 1) return s * (1 - 1.5 * q * q + 0.75 * q * q * q);
    if (q < 2) { const t = 2 - q; return s * 0.25 * t * t * t; }
    return 0;
  }
  function dW(r, hs) { // magnitude of dW/dr (positive)
    const q = r / hs, s = 1 / (Math.PI * hs * hs * hs * hs);
    if (q < 1) return s * (3 * q - 2.25 * q * q);
    if (q < 2) { const t = 2 - q; return s * 0.75 * t * t; }
    return 0;
  }

  class Sim {
    constructor(d) {
      const n = (this.n = d.n), h = (this.h = d.h);
      this.half = d.half; this.S = d.settings;
      this.P = d.pos; this.V = d.vel; this.F = new Float64Array(3 * n);
      this.P0 = Float32Array.from(d.pos);
      this.mass = d.mass; this.invMass = new Float64Array(n);
      for (let i = 0; i < n; i++) this.invMass[i] = 1 / d.mass[i];
      this.mat = d.mat; this.body = d.body; this.fixed = d.fixed; this.liner = d.liner;
      this.matList = d.matList; this.bodies = d.bodies; this.domain = d.domain;
      this.alive = d.alive ? Uint8Array.from(d.alive) : new Uint8Array(n).fill(1);
      this.state = new Uint8Array(n); // 0 solid, 1 gas, 2 fluid (slug / liner flow), 3 jet in flight, 4 liner collapsing
      this.jetF = new Uint8Array(n);
      this.jetEnd = new Float64Array(n);
      this.twin = d.twin || new Int32Array(n).fill(-1); this.linA = d.linA; this.linCM = d.linCM;
      this.pVj = new Float32Array(n); this.pVs = new Float32Array(n); this.pFj = new Float32Array(n); this.pBva = new Float32Array(n);
      this.temp = new Float64Array(n).fill(293);
      this.softF = new Float64Array(n).fill(1);
      this.nb0 = d.nb0; this.nbBroken = new Uint16Array(n);
      this.detTime = new Float64Array(n).fill(Infinity);
      this.linerTime = new Float64Array(n).fill(Infinity);
      Object.assign(this, { bi: d.bonds.bi, bj: d.bonds.bj, bflag: d.bonds.bflag, bL0: d.bonds.bL0, bLp: d.bonds.bLp, bk: d.bonds.bk, bc: d.bonds.bc, bsy: d.bonds.bsy, bsf: d.bonds.bsf, bsfc: d.bonds.bsfc });
      this.nb = d.bonds.n;
      this.bmat = d.bonds.bmat; this.bLq = d.bonds.bLq; this.bEp = d.bonds.bEp;
      // per-material constitutive parameters (indexed by matList position)
      const nm = d.matList.length;
      this.mModel = new Uint8Array(nm); this.mHB = new Float64Array(nm); this.mHN = new Float64Array(nm); this.mC = new Float64Array(nm);
      this.mBeta = new Float64Array(nm); this.mRec = new Float64Array(nm); this.mTauInv = new Float64Array(nm); this.mComp = new Float64Array(nm);
      d.matList.forEach((m, k) => {
        this.mModel[k] = AP.MODEL_CODES[m.model] || 0;
        this.mHB[k] = m.hB || 0; this.mHN[k] = m.hn || 0.3; this.mC[k] = m.C || 0;
        this.mBeta[k] = m.beta || 0; this.mRec[k] = m.recover || 0; this.mTauInv[k] = 1 / Math.max(0.01, m.tau || 40); this.mComp[k] = m.comp || 1;
      });

      // per-particle material properties
      this.pK = new Float64Array(n); this.mu = new Float32Array(n); this.invMCp = new Float64Array(n);
      this.Tm = new Float32Array(n); this.softExp = new Float32Array(n);
      this.isHE = new Uint8Array(n); this.Pcj = new Float32Array(n); this.D = new Float32Array(n); this.pinitF = new Float64Array(n);
      this.rho0 = new Float32Array(n);
      let rateMax = 0;
      for (let i = 0; i < n; i++) {
        const m = this.matList[this.mat[i]];
        this.pK[i] = d.kappaC * m.K * h;
        this.mu[i] = m.mu; this.invMCp[i] = 1 / (d.mass[i] * m.cp * 1e-3);
        this.Tm[i] = m.Tm; this.softExp[i] = m.softExp;
        this.rho0[i] = m.rho;
        if (m.he) { this.isHE[i] = 1; this.Pcj[i] = m.Pcj; this.D[i] = m.D; this.pinitF[i] = m.Pinit * h * h; }
        const Si = d.stiff[i] + 12 * 1.8 * this.pK[i]; // contact may stiffen up to 1.8× under shock compression
        if (this.alive[i]) rateMax = Math.max(rateMax, Si / d.mass[i]);
        if (m.he) { const c = Math.sqrt((3 * m.Pcj * 2.25) / m.rho); rateMax = Math.max(rateMax, Math.pow(c / (0.6 * h), 2)); }
      }
      this.dt0 = (this.S.safety || 0.5) / Math.sqrt(rateMax);
      this.dt = this.dt0;
      this.zc = this.S.contactDamping;
      this.jetAssisted = this.S.jetModel === 'assisted';

      this.g1 = new Grid(n, h);
      this.g2 = null;
      this.gasList = new Int32Array(n); this.gasCount = 0;
      // stress state
      this.bspall = d.bonds.bspall;
      this.vir = new Float64Array(n); this.sigM = new Float64Array(n); // mean stress (GPa, tension +)
      this.em = new Float64Array(n); this.emSum = new Float64Array(n); this.emCnt = new Uint16Array(n); // mean elastic bond strain
      this.inv6V = 1 / (6 * h * h * h);
      this.sH = new Float32Array(n);
      for (let i = 0; i < n; i++) this.sH[i] = this.matList[this.mat[i]].sH || 1.4;
      this.spallSeen = new Uint8Array(d.bodies.length); this.spallCount = 0; this.spalled = new Uint8Array(n);
      this.gP = new Float64Array(n); this.gV = new Float64Array(n); this.gPhi = new Float64Array(n); this.gIso = new Float32Array(n);
      // lattice reference occupancy φ0 = Σ h³ W over a simple-cubic lattice
      let phi0 = 0;
      for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) for (let c = -2; c <= 2; c++) phi0 += W(Math.sqrt(a * a + b * b + c * c) * h, h) * h * h * h;
      this.phi0 = phi0;

      this.bodyProj = Uint8Array.from(this.bodies.map((B) => (B.type === 'projectile' ? 1 : 0)));
      this.armed = new Uint8Array(this.bodies.length);
      this.bodies.forEach((B, bi) => {
        B.triggered = false;
        if (B.fuse && B.fuse.type !== 'none' && B.ref !== undefined) this.armed[bi] = 1;
        if (B.ref !== undefined) B.ref0 = [this.P[3 * B.ref], this.P[3 * B.ref + 1], this.P[3 * B.ref + 2]];
      });
      this.heAll = []; this.linerAll = [];
      this.bodies.forEach((B) => { this.heAll.push(...B.he); this.linerAll.push(...B.liners); });
      this.jetting = [];
      this.anyTriggered = false;
      this.t = 0; this.steps = 0; this.vmax = 0;
      this.events = [];
      this.stepMs = 0;
    }

    // ── one explicit time step ──────────────────────────────────────────
    step() {
      const t0 = performance.now();
      const n = this.n;
      this.F.fill(0);
      this.vir.fill(0); this.emSum.fill(0); this.emCnt.fill(0);
      this.updateSoftening();
      this.bondForces();
      this.g1.build(this.P, this.alive, n);
      this.contactForces();
      if (this.gasCount > 0) {
        if (!this.g2) this.g2 = new Grid(n, 2 * this.h);
        this.g2.build(this.P, this.alive, n);
        this.gasForces();
      }
      this.finalizeStress();
      this.integrate();
      if (this.anyTriggered) this.detonationUpdate();
      this.t += this.dt;
      this.steps++;
      // adaptive step: never let a particle travel more than 12% of h per step
      let dt = Math.min(this.dt0, (0.12 * this.h) / Math.max(this.vmax, 1e-6));
      this.dt = dt;
      this.stepMs = 0.9 * this.stepMs + 0.1 * (performance.now() - t0);
    }

    updateSoftening() {
      const n = this.n, T = this.temp, sf = this.softF, Tm = this.Tm, ex = this.softExp;
      for (let i = 0; i < n; i++) {
        const t = T[i];
        if (t <= 300) { sf[i] = 1; continue; }
        const x = (t - 293) / (Tm[i] - 293);
        sf[i] = x >= 1 ? 0.03 : Math.max(0.03, 1 - Math.pow(x, ex[i]));
      }
    }

    breakBond(b, i, j) {
      this.bflag[b] |= 1;
      this.nbBroken[i]++;
      if (i !== j) this.nbBroken[j]++;
    }

    bondForces() {
      const P = this.P, V = this.V, F = this.F, alive = this.alive, state = this.state;
      const bi = this.bi, bj = this.bj, bflag = this.bflag, bL0 = this.bL0, bLp = this.bLp, bLq = this.bLq, bEp = this.bEp, bk = this.bk, bc = this.bc;
      const bsy = this.bsy, bsf = this.bsf, bsfc = this.bsfc, bmat = this.bmat, sf = this.softF, T = this.temp, iMC = this.invMCp;
      const mModel = this.mModel, mHB = this.mHB, mHN = this.mHN, mC = this.mC, mBeta = this.mBeta, mRec = this.mRec, mTauInv = this.mTauInv, mComp = this.mComp;
      const devK = this.S.devK ?? 1, nb = this.nb, dt = this.dt, em = this.em, emSum = this.emSum, emCnt = this.emCnt, vir = this.vir, sigM = this.sigM, bspall = this.bspall;
      for (let b = 0; b < nb; b++) {
        const fl = bflag[b];
        if (fl & 1) continue;
        const i = bi[b], j = bj[b];
        if (!alive[i] || !alive[j] || state[i] | state[j]) { this.breakBond(b, i, j); continue; }
        const mir = fl & 2;
        const i3 = 3 * i, j3 = 3 * j;
        const dx = P[j3] - P[i3];
        const dy = (mir ? -P[j3 + 1] : P[j3 + 1]) - P[i3 + 1];
        const dz = P[j3 + 2] - P[i3 + 2];
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        const L0 = bL0[b];
        const strain = (d - L0) / L0;
        if (strain > bsf[b] || -strain > bsfc[b] || d < 1e-9) { this.breakBond(b, i, j); continue; }
        // spall: hydrostatic tension (mean stress of both particles, previous step) above the spall strength tears the bond
        if (strain > 0 && sigM[i] + sigM[j] > 2 * bspall[b]) { this.breakBond(b, i, j); this.spallBreak(i, j); continue; }
        const inv = 1 / d, nx = dx * inv, ny = dy * inv, nz = dz * inv;
        const dvx = V[j3] - V[i3], dvy = (mir ? -V[j3 + 1] : V[j3 + 1]) - V[i3 + 1], dvz = V[j3 + 2] - V[i3 + 2];
        const vn = dvx * nx + dvy * ny + dvz * nz;
        const m = bmat[b], model = mModel[m];
        const visco = model === 1 || model === 2;
        let k = bk[b];
        let lp = bLp[b];
        let ey = bsy[b] * L0 * 0.5 * (sf[i] + sf[j]);
        if (visco) {
          // viscoelastic recovery: the recoverable part of the inelastic stretch relaxes back (shape memory)
          const lq = bLq[b];
          if (lp !== lq) lp += (lq - lp) * Math.min(1, dt * mTauInv[m]);
          // rate- and stretch-stiffening
          let mul = 1;
          const C = mC[m];
          if (C > 0) { const rate = Math.abs(vn) / L0; if (rate > 1e-6) mul = Math.min(2.5, 1 + C * Math.log(rate * 1e6)); }
          if (model === 1) mul *= 1 + mBeta[m] * strain * strain;
          k *= mul > 4 ? 4 : mul;
        }
        let ext = d - lp;
        // Under hydrostatic tension a metal stays elastic until it spalls, so the mean (volumetric) part of the stretch is
        // excluded from yield there — scaled by devK. Under compression the full stretch yields: an aligned lattice can't
        // flow sideways like a continuum, and pressure-insensitive yield there makes targets far too rigid.
        const emb = 0.5 * (em[i] + em[j]);
        // only in still-intact armour (little plastic strain yet): that is where reflected waves spall; heavily deformed
        // crater material tears ductilely instead (projectile bonds have bspall = ∞ and never split)
        const dev = emb > 0 && bspall[b] < 1e8 && bEp[b] < 0.12 ? ext - devK * emb * L0 : ext;
        if (dev < 0 && visco) ey *= mComp[m]; // polymers resist compression better; fibre laminates kink
        if (dev > ey || dev < -ey) {
          if (!visco) {
            // metal (Johnson–Cook-like): strain hardening and strain-rate hardening raise the flow stress
            const ep = bEp[b];
            if (ep > 0 && mHB[m] > 0) ey *= 1 + mHB[m] * Math.pow(ep, mHN[m]);
            const C = mC[m];
            if (C > 0) { const rate = Math.abs(vn) / L0; if (rate > 1e-6) ey *= Math.min(1.8, 1 + C * Math.log(rate * 1e6)); }
          }
          if (dev > ey || dev < -ey) {
            const lim = dev > 0 ? ey : -ey;
            const dp = dev - lim;
            lp += dp; ext -= dp;
            bEp[b] += Math.abs(dp) / L0;
            if (visco) bLq[b] += (1 - mRec[m]) * dp; // only part of polymer flow is permanent
            const heat = k * ey * Math.abs(dp);
            if (i === j) T[i] += heat * iMC[i];
            else { T[i] += 0.5 * heat * iMC[i]; T[j] += 0.5 * heat * iMC[j]; }
          }
        }
        bLp[b] = lp;
        const f = k * ext + bc[b] * vn;
        const fx = f * nx, fy = f * ny, fz = f * nz;
        F[i3] += fx; F[i3 + 1] += fy; F[i3 + 2] += fz;
        if (mir) { if (i !== j) { F[j3] -= fx; F[j3 + 1] += fy; F[j3 + 2] -= fz; } }
        else { F[j3] -= fx; F[j3 + 1] -= fy; F[j3 + 2] -= fz; }
        const es = ext / L0, fd = f * d; // mean elastic stretch (volumetric part) for next step's yield split
        emSum[i] += es; emCnt[i]++; vir[i] += fd;
        if (i !== j) { emSum[j] += es; emCnt[j]++; vir[j] += fd; }
      }
    }

    // Mean stress σm = Σ f·d / 6V (virial; tension positive) and mean elastic strain for next step's yield split.
    finalizeStress() {
      const n = this.n, vir = this.vir, sigM = this.sigM, em = this.em, emSum = this.emSum, emCnt = this.emCnt, st = this.state, gP = this.gP, k = this.inv6V;
      for (let i = 0; i < n; i++) {
        sigM[i] = st[i] === 1 ? -gP[i] : vir[i] * k;
        em[i] = emCnt[i] ? emSum[i] / emCnt[i] : 0;
      }
    }

    spallBreak(i, j) {
      this.spallCount++;
      const b = this.body[i];
      if (this.bodies[b].type === 'armour') { this.spalled[i] = 1; this.spalled[j] = 1; }
      if (!this.spallSeen[b] && this.bodies[b].type === 'armour') {
        this.spallSeen[b] = 1;
        const m = this.matList[this.mat[i]];
        this.event(`${this.bodies[b].name}: spall fracture (tension > ${m.spall} GPa)`);
      }
    }

    // Permanent set per particle: mean |rest-length change| of its intact bonds (0 = undeformed shape).
    permanentSet(out) {
      const n = this.n, nb = this.nb, bi = this.bi, bj = this.bj, bflag = this.bflag, bL0 = this.bL0, bLp = this.bLp;
      const cnt = this._setCnt || (this._setCnt = new Uint16Array(n));
      out.fill(0); cnt.fill(0);
      for (let b = 0; b < nb; b++) {
        if (bflag[b] & 1) continue;
        const e = Math.abs(bLp[b] - bL0[b]) / bL0[b], i = bi[b], j = bj[b];
        out[i] += e; cnt[i]++;
        if (i !== j) { out[j] += e; cnt[j]++; }
      }
      for (let i = 0; i < n; i++) if (cnt[i]) out[i] /= cnt[i];
      return out;
    }

    contactForces() {
      const n = this.n, h = this.h, rc2 = 0.99 * h * h, P = this.P, V = this.V, F = this.F, alive = this.alive;
      const g = this.g1, start = g.start, sorted = g.sorted, cx = g.cx, cy = g.cy, cz = g.cz, mask = g.mask;
      const half = this.half, pK = this.pK, mass = this.mass, zc = this.zc;
      for (let i = 0; i < n; i++) {
        if (!alive[i]) continue;
        const i3 = 3 * i, xi = P[i3], yi = P[i3 + 1], zi = P[i3 + 2];
        if (half && yi < 0.5 * h) {
          const ov = h - 2 * yi, vy = V[i3 + 1];
          const f = pK[i] * ov - zc * 2 * Math.sqrt(pK[i] * mass[i] * 0.5) * 2 * vy;
          if (f > 0) F[i3 + 1] += f;
        }
        const a = cx[i], b = cy[i], c = cz[i];
        let hh = hash(a, b, c, mask);
        for (let s = start[hh], e = start[hh + 1]; s < e; s++) {
          const j = sorted[s];
          if (j <= i || cx[j] !== a || cy[j] !== b || cz[j] !== c) continue;
          const j3 = 3 * j, dx = P[j3] - xi, dy = P[j3 + 1] - yi, dz = P[j3 + 2] - zi, d2 = dx * dx + dy * dy + dz * dz;
          if (d2 < rc2 && d2 > 1e-14) this.pair(i, j, dx, dy, dz, d2);
        }
        for (let o = 0; o < NO; o++) {
          const qa = a + ODX[o], qb = b + ODY[o], qc = c + ODZ[o];
          hh = hash(qa, qb, qc, mask);
          for (let s = start[hh], e = start[hh + 1]; s < e; s++) {
            const j = sorted[s];
            const j3 = 3 * j, dx = P[j3] - xi, dy = P[j3 + 1] - yi, dz = P[j3 + 2] - zi, d2 = dx * dx + dy * dy + dz * dz;
            if (d2 >= rc2 || d2 < 1e-14 || cx[j] !== qa || cy[j] !== qb || cz[j] !== qc) continue;
            this.pair(i, j, dx, dy, dz, d2);
          }
        }
      }
    }

    pair(i, j, dx, dy, dz, d2) {
      const i3 = 3 * i, j3 = 3 * j;
      const st = this.state, si = st[i], sj = st[j];
      if (si === 1 && sj === 1) return; // gas–gas handled by SPH
      if (this.jetF[i] && this.jetF[j]) return; // a free jet does not interact with itself
      if ((si >= 3 && sj === 1) || (si === 1 && sj >= 3)) return; // forming jet passes through its own products
      // a collapsing liner, its jet and its slug flow through one another (they are one continuum, already accounted for by PER)
      if (this.liner[i] && this.liner[j] && (si >= 2 || sj >= 2) && this.body[i] === this.body[j]) return;
      const V = this.V, F = this.F;
      const d = Math.sqrt(d2), inv = 1 / d, nx = dx * inv, ny = dy * inv, nz = dz * inv;
      const ki = this.pK[i], kj = this.pK[j], kc = (2 * ki * kj) / (ki + kj);
      const mi = this.mass[i], mj = this.mass[j], mred = (mi * mj) / (mi + mj);
      const dvx = V[j3] - V[i3], dvy = V[j3 + 1] - V[i3 + 1], dvz = V[j3 + 2] - V[i3 + 2];
      const vn = dvx * nx + dvy * ny + dvz * nz;
      const cd = this.zc * 2 * Math.sqrt(kc * mred);
      const ov = this.h - d, mu = Math.min(0.2, ov / this.h);
      let fn = kc * ov * (1 + (this.sH[i] + this.sH[j]) * mu) - cd * vn; // Hugoniot-like stiffening
      if (fn > 0) { const fd = fn * d; this.vir[i] -= fd; this.vir[j] -= fd; }
      if (fn <= 0) return;
      const ji = this.jetF[i], jj = this.jetF[j], bpi = this.bodyProj[this.body[i]], bpj = this.bodyProj[this.body[j]];
      const jetPair = (ji ^ jj) && this.body[i] !== this.body[j];
      const nbB = this.nbBroken, nb0 = this.nb0;
      // crushed material: a particle that has lost ≥ 30 % of its bonds behaves as a fluid under impact pressure
      const crushed = nbB[i] * 10 > nb0[i] * 3 || nbB[j] * 10 > nb0[j] * 3;
      const vthr = jetPair ? 0.8 : crushed ? 0.5 : Infinity;
      if (si !== 1 && sj !== 1 && -vn > vthr && this.S.flowSplit !== false) {
        // Hydrodynamic stagnation flow: at a crater bottom, under pressures far above material strength, material flows
        // sideways out of the way instead of being shoved ahead (a perfectly aligned lattice can't do this on its own:
        // head-on particles just stack). Applies to jet/penetrator–armour impacts and to impacts of crushed material
        // (a rod's eroding nose, crater debris). The force is turned outward from the closing direction, momentum kept.
        // Intact material (plates, shock waves, a HESH head squashing) is never affected.
        const jt = jetPair ? (ji ? i : j) : (bpi ^ bpj) ? (bpi ? i : j) : i, tg = jt === i ? j : i, jt3 = 3 * jt, tg3 = 3 * tg;
        // local penetration direction = closing velocity of the penetrator relative to the target
        let ex = V[jt3] - V[tg3], ey = V[jt3 + 1] - V[tg3 + 1], ez = V[jt3 + 2] - V[tg3 + 2];
        const ev = Math.sqrt(ex * ex + ey * ey + ez * ez) || 1; ex /= ev; ey /= ev; ez /= ev;
        let rx = this.P[tg3] - this.P[jt3], ry = this.P[tg3 + 1] - this.P[jt3 + 1], rz = this.P[tg3 + 2] - this.P[jt3 + 2];
        const ra = rx * ex + ry * ey + rz * ez;
        rx -= ra * ex; ry -= ra * ey; rz -= ra * ez;
        let rl = Math.sqrt(rx * rx + ry * ry + rz * rz);
        if (rl < 0.15 * this.h) { // dead ahead: pick a perpendicular from the particle index
          const ang = (tg * 2.399963) % (2 * Math.PI);
          let ux = -ey, uy = ex, uz = 0; let ul = Math.hypot(ux, uy); if (ul < 1e-6) { ux = 0; uy = -ez; uz = ey; ul = Math.hypot(uy, uz); }
          ux /= ul; uy /= ul; uz /= ul;
          const wx = ey * uz - ez * uy, wy = ez * ux - ex * uz, wz = ex * uy - ey * ux;
          rx = Math.cos(ang) * ux + Math.sin(ang) * wx; ry = Math.cos(ang) * uy + Math.sin(ang) * wy; rz = Math.cos(ang) * uz + Math.sin(ang) * wz;
          if (this.half && ry < 0) ry = -ry;
          rl = 1;
        }
        const c = jetPair ? 0.5 : 0.7071, sn = (jetPair ? 0.866 : 0.7071) / rl;
        const fx = fn * (c * ex + sn * rx), fy = fn * (c * ey + sn * ry), fz = fn * (c * ez + sn * rz);
        F[tg3] += fx; F[tg3 + 1] += fy; F[tg3 + 2] += fz;
        F[jt3] -= fx; F[jt3 + 1] -= fy; F[jt3 + 2] -= fz;
      } else {
      F[i3] -= fn * nx; F[i3 + 1] -= fn * ny; F[i3 + 2] -= fn * nz;
      F[j3] += fn * nx; F[j3 + 1] += fn * ny; F[j3 + 2] += fn * nz;
      // friction (regularised Coulomb)
      const tx = dvx - vn * nx, ty = dvy - vn * ny, tz = dvz - vn * nz;
      const vt = Math.sqrt(tx * tx + ty * ty + tz * tz);
      if (vt > 1e-9) {
        const mu = 0.5 * (this.mu[i] + this.mu[j]);
        const ft = Math.min(mu * fn, cd * vt) / vt;
        F[i3] += ft * tx; F[i3 + 1] += ft * ty; F[i3 + 2] += ft * tz;
        F[j3] -= ft * tx; F[j3 + 1] -= ft * ty; F[j3 + 2] -= ft * tz;
      }
      }
      const body = this.body, bi = body[i], bj = body[j];
      if (bi !== bj) {
        if (this.armed[bi]) this.fuseHit(bi);
        if (this.armed[bj]) this.fuseHit(bj);
        if (si === 3 && !this.jetF[j]) st[i] = 2;
        if (sj === 3 && !this.jetF[i]) st[j] = 2;
      }
      if (this.isHE[i] && si === 0 && fn > this.pinitF[i]) this.shockInit(i);
      if (this.isHE[j] && sj === 0 && fn > this.pinitF[j]) this.shockInit(j);
    }

    // ── explosives ──────────────────────────────────────────────────────
    fuseHit(b) {
      this.armed[b] = 0;
      const B = this.bodies[b];
      this.event(`${B.name}: fuse functioned` + (B.fuse.delay ? ` (delay ${B.fuse.delay} µs)` : ''));
      this.triggerBody(b, B.ref, B.fuse.delay || 0);
    }
    shockInit(i) {
      const b = this.body[i];
      if (this.bodies[b].triggered) return;
      this.event(`${this.bodies[b].name}: explosive shock-initiated`);
      this.triggerBody(b, i, 0);
    }
    triggerBody(b, src, delay) {
      const B = this.bodies[b];
      if (B.triggered) return;
      B.triggered = true; this.anyTriggered = true; this.armed[b] = 0;
      if (B.liner && B.ref !== undefined) { B.apexTrig = this.apexNow(B); B.apexT = this.t; }
      const P = this.P, s3 = 3 * src;
      const x0 = P[s3], y0 = P[s3 + 1], z0 = P[s3 + 2];
      const t0 = this.t + delay;
      B.tInit = t0;
      for (const i of B.he) {
        const i3 = 3 * i;
        const r = Math.hypot(P[i3] - x0, P[i3 + 1] - y0, P[i3 + 2] - z0);
        this.detTime[i] = t0 + r / (this.D[i] || 7);
      }
      const D = B.D || 7.5;
      for (const i of B.liners) {
        const i3 = 3 * i;
        this.linerTime[i] = t0 + Math.hypot(P[i3] - x0, P[i3 + 1] - y0, P[i3 + 2] - z0) / D;
      }
    }

    detonationUpdate() {
      const t = this.t, st = this.state, alive = this.alive;
      for (const i of this.heAll) {
        if (st[i] === 0 && alive[i] && this.detTime[i] <= t) { st[i] = 1; this.gasList[this.gasCount++] = i; }
      }
      for (const i of this.linerAll) {
        if (st[i] === 0 && this.jetF[i] === 0 && alive[i] && this.linerTime[i] <= t) this.activateLiner(i);
      }
      if (this.jetBreak && this.jetBreak.length) {
        const V = this.V;
        let w = 0;
        for (let k = 0; k < this.jetBreak.length; k++) {
          const e = this.jetBreak[k];
          if (t < e.t) { this.jetBreak[w++] = e; continue; }
          if (!this.alive[e.i] || this.state[e.i] !== 3) continue; // already hit something
          // tumble: small random lateral velocity (≈2 % of jet speed)
          const ang = (e.seq * 2.399963) % (2 * Math.PI), dv = 0.02 * e.v, i3 = 3 * e.i;
          const a = this.bodies[this.body[e.i]].liner.axis;
          let ux = -a[1], uy = a[0], uz = 0, ul = Math.hypot(ux, uy);
          if (ul < 1e-6) { ux = 0; uy = -a[2]; uz = a[1]; ul = Math.hypot(uy, uz); }
          ux /= ul; uy /= ul; uz /= ul;
          const wx = a[1] * uz - a[2] * uy, wy = a[2] * ux - a[0] * uz, wz = a[0] * uy - a[1] * ux;
          V[i3] += dv * (Math.cos(ang) * ux + Math.sin(ang) * wx);
          V[i3 + 1] += dv * (Math.cos(ang) * uy + Math.sin(ang) * wy);
          V[i3 + 2] += dv * (Math.cos(ang) * uz + Math.sin(ang) * wz);
          if (!this.jetBrokeAnnounced) { this.jetBrokeAnnounced = true; this.event('Jet breaking up into particles'); }
        }
        this.jetBreak.length = w;
      }
      if (this.jetting.length) {
        let w = 0;
        for (let k = 0; k < this.jetting.length; k++) {
          const i = this.jetting[k];
          if (t < this.jetEnd[i]) { this.jetting[w++] = i; continue; }
          this.splitAtAxis(i);
        }
        this.jetting.length = w;
      }
    }

    // Element reached the axis (collision point): it becomes jet or slug.
    // Jet particles keep full copper density (a real jet is thinner than one particle, so a light, particle-sized
    // "jet" would behave like spray). Which elements go to the jet is chosen by error diffusion so the jet receives
    // the PER mass fraction sin²(β/2), scaled by (h / d_jet)² to compensate for the lattice being coarser than the jet.
    splitAtAxis(i) {
      const B = this.bodies[this.body[i]], L = B.liner, a = L.axis;
      const P = this.P, V = this.V, i3 = 3 * i;
      const ap = this.apexNow(B);
      const rx = P[i3] - ap[0], ry = P[i3 + 1] - ap[1], rz = P[i3 + 2] - ap[2];
      const s = rx * a[0] + ry * a[1] + rz * a[2];
      P[i3] = ap[0] + s * a[0]; P[i3 + 1] = ap[1] + s * a[1]; P[i3 + 2] = ap[2] + s * a[2];
      if (this.half) P[i3 + 1] = Math.max(P[i3 + 1], 0.5 * this.h);
      // Hydrodynamic penetration ∝ jet mass / (crater area · √(ρj·ρt)). A real jet (≈3.5 % of charge diameter wide) is
      // thinner than one particle, so jet mass is scaled by (particle area / jet area); the factor → 1 as h shrinks.
      const dJet = 0.035 * L.cd, h = this.h;
      // in the half model a jet particle on the axis sits beside its mirror image → the jet column is two particles wide
      const resK = Math.min(12, Math.max(1, ((this.half ? 2 : 1) * h * h) / (0.785 * dJet * dJet)));
      const mFull = this.rho0[i] * h * h * h; // jet particles are full-density copper, never a diluted thin-wall particle
      B.jetAcc = (B.jetAcc || 0) + Math.min(1, this.pFj[i] * resK) * this.mass[i];
      const bva = this.pBva[i];
      if (B.jetAcc >= mFull) {
        B.jetAcc -= mFull;
        this.invMCp[i] *= this.mass[i] / mFull;
        this.mass[i] = mFull; this.invMass[i] = 1 / mFull;
        // spread over the slice's share of the tip→tail gradient (golden-ratio sequence) so the jet stretches continuously
        B.jetSeq = (B.jetSeq || 0) + 1;
        const u = (B.jetSeq * 0.6180339887) % 1;
        const v = bva + this.pVj[i] + (0.5 - u) * (L.dV || 0);
        V[i3] = v * a[0]; V[i3 + 1] = v * a[1]; V[i3 + 2] = v * a[2];
        this.state[i] = 3; this.jetF[i] = 1;
        B.jetCount = (B.jetCount || 0) + 1;
        // jet breakup: after t_b ≈ 1.5 µs per mm of charge diameter the stretching jet particulates and drifts
        (this.jetBreak || (this.jetBreak = [])).push({ i, t: this.t + 1.5 * L.cd, v: v, seq: B.jetSeq });
      } else {
        const v = bva + this.pVs[i];
        V[i3] = v * a[0]; V[i3 + 1] = v * a[1]; V[i3 + 2] = v * a[2];
        this.state[i] = 2;
      }
    }

    // Liner apex: tracked from the (still solid) HE reference particle until the fuze fires, then frozen and carried
    // along at the shell's velocity — the reference particle itself turns into gas and drifts away.
    apexNow(B) {
      const L = B.liner, v = B.v0;
      if (B.apexTrig) { const dt = this.t - B.apexT; return [B.apexTrig[0] + v[0] * dt, B.apexTrig[1] + v[1] * dt, B.apexTrig[2] + v[2] * dt]; }
      const P = this.P, r3 = 3 * B.ref;
      return [L.apex0[0] + P[r3] - B.ref0[0], L.apex0[1] + P[r3 + 1] - B.ref0[1], L.apex0[2] + P[r3 + 2] - B.ref0[2]];
    }

    // Detonation front reached liner element i: start its PER collapse.
    activateLiner(i) {
      const B = this.bodies[this.body[i]], L = B.liner;
      const P = this.P, V = this.V, i3 = 3 * i;
      if (!L || !this.jetAssisted) { this.state[i] = 2; return; }
      const a = L.axis, ap = this.apexNow(B);
      const rx = P[i3] - ap[0], ry = P[i3 + 1] - ap[1], rz = P[i3 + 2] - ap[2];
      const s = rx * a[0] + ry * a[1] + rz * a[2];
      let px = rx - s * a[0], py = ry - s * a[1], pz = rz - s * a[2];
      const r = Math.sqrt(px * px + py * py + pz * pz);
      if (r > 1e-6) { px /= r; py /= r; pz /= r; } else { px = 0; py = 1; pz = 0; }
      // PER: Gurney collapse velocity from local C/M, Taylor deflection δ, collapse angle β
      const al = this.linA[i], cm = Math.max(0.05, this.linCM[i]), mc = 1 / cm;
      const V0 = L.G * Math.sqrt(3 / (1 + 5 * mc + 4 * mc * mc)) * L.scale;
      const U = (B.D || 7.5) / Math.cos(al);
      const de = Math.asin(Math.min(0.95, V0 / (2 * U)));
      const be = al + 2 * de;
      const sb = Math.sin(be / 2), cb = Math.cos(be / 2);
      this.pVj[i] = (V0 * Math.cos(al / 2)) / sb;
      this.pVs[i] = (V0 * Math.sin(al / 2)) / cb;
      this.pFj[i] = Math.min(0.6, sb * sb * L.massK);
      // body velocity at this moment (from the HE reference particle's original motion)
      const r3 = 3 * B.ref;
      this.pBva[i] = B.v0[0] * a[0] + B.v0[1] * a[1] + B.v0[2] * a[2];
      void r3;
      // collapse direction: inward normal turned forward by δ → radial −cos(α+δ), axial +sin(α+δ)
      const cr = -Math.cos(al + de) * V0, ca = Math.sin(al + de) * V0, bva = this.pBva[i];
      V[i3] = (bva + ca) * a[0] + cr * px; V[i3 + 1] = (bva + ca) * a[1] + cr * py; V[i3 + 2] = (bva + ca) * a[2] + cr * pz;
      this.state[i] = 4;
      this.jetEnd[i] = this.t + r / Math.max(0.05, -cr);
      this.jetting.push(i);
      if (!B.jetAnnounced) { B.jetAnnounced = true; this.event(`${B.name}: liner collapsing — jet tip ≈ ${((bva + this.pVj[i]) * 1000).toFixed(0)} m/s`); }
    }

    gasForces() {
      const h = this.h, h3 = h * h * h, R2 = 4 * h * h, P = this.P, F = this.F, alive = this.alive, st = this.state;
      const g = this.g2, start = g.start, sorted = g.sorted, cx = g.cx, cy = g.cy, cz = g.cz, mask = g.mask;
      const list = this.gasList, ng = this.gasCount, gP = this.gP, gV = this.gV, gPhi = this.gPhi, phi0 = this.phi0, half = this.half;
      // pass 1: occupancy → pressure
      for (let k = 0; k < ng; k++) {
        const i = list[k]; if (!alive[i]) { gP[i] = 0; continue; }
        const i3 = 3 * i, xi = P[i3], yi = P[i3 + 1], zi = P[i3 + 2];
        let phi = 0;
        const a = cx[i], b = cy[i], c = cz[i];
        for (let da = -1; da <= 1; da++) for (let db = -1; db <= 1; db++) for (let dc = -1; dc <= 1; dc++) {
          const qa = a + da, qb = b + db, qc = c + dc, hh = hash(qa, qb, qc, mask);
          for (let s = start[hh], e = start[hh + 1]; s < e; s++) {
            const j = sorted[s];
            if (cx[j] !== qa || cy[j] !== qb || cz[j] !== qc) continue;
            const j3 = 3 * j, dx = P[j3] - xi, dz = P[j3 + 2] - zi;
            let dy = P[j3 + 1] - yi, r2 = dx * dx + dy * dy + dz * dz;
            if (r2 < R2) phi += W(Math.sqrt(r2), h);
            if (half && yi < 2 * h) { dy = -P[j3 + 1] - yi; r2 = dx * dx + dy * dy + dz * dz; if (r2 < R2) phi += W(Math.sqrt(r2), h); }
          }
        }
        phi = (phi * h3) / phi0;
        gPhi[i] = phi;
        // fully expanded products (only self in kernel) are retired after a few µs
        if (phi < 0.4) { this.gIso[i] += this.dt; if (this.gIso[i] > 4) { alive[i] = 0; gP[i] = 0; continue; } } else this.gIso[i] = 0;
        const pr = Math.min(phi, 1.3);
        gP[i] = this.Pcj[i] * pr * pr * pr;
        gV[i] = h3 / Math.max(phi, 0.05);
      }
      // pass 2: pressure forces, energy-conserving SPH form F = (Pi·Vi² + Pj·Vj²)·|∇W|
      for (let k = 0; k < ng; k++) {
        const i = list[k]; if (!alive[i]) continue;
        const i3 = 3 * i, xi = P[i3], yi = P[i3 + 1], zi = P[i3 + 2], Pi = gP[i], Vi = gV[i];
        if (Pi < 1e-4) continue;
        const a = cx[i], b = cy[i], c = cz[i];
        for (let da = -1; da <= 1; da++) for (let db = -1; db <= 1; db++) for (let dc = -1; dc <= 1; dc++) {
          const qa = a + da, qb = b + db, qc = c + dc, hh = hash(qa, qb, qc, mask);
          for (let s = start[hh], e = start[hh + 1]; s < e; s++) {
            const j = sorted[s];
            if (cx[j] !== qa || cy[j] !== qb || cz[j] !== qc) continue;
            const j3 = 3 * j, sj = st[j], dx = P[j3] - xi, dz = P[j3 + 2] - zi;
            const jetSkip = sj === 3 || sj === 4;
            if (j !== i && !jetSkip && !(sj === 1 && j < i)) {
              const dy = P[j3 + 1] - yi, r2 = dx * dx + dy * dy + dz * dz;
              if (r2 < R2 && r2 > 1e-12) {
                const r = Math.sqrt(r2);
                const PVj = sj === 1 ? gP[j] * gV[j] * gV[j] : 0;
                const f = ((Pi * Vi * Vi + PVj) * dW(r, h)) / r;
                F[j3] += f * dx; F[j3 + 1] += f * dy; F[j3 + 2] += f * dz;
                F[i3] -= f * dx; F[i3 + 1] -= f * dy; F[i3 + 2] -= f * dz;
                this.vir[j] -= f * r2; this.vir[i] -= f * r2;
                if (sj === 0 && this.isHE[j] && f * r > this.pinitF[j]) this.shockInit(j);
              }
            }
            if (half && yi < 2 * h && !jetSkip) {
              // interaction with mirror image j' of j (applied to i; and mirrored onto j if j is not gas)
              const dy = -P[j3 + 1] - yi, r2 = dx * dx + dy * dy + dz * dz;
              if (r2 < R2 && r2 > 1e-12) {
                const r = Math.sqrt(r2);
                const PVj = sj === 1 ? gP[j] * gV[j] * gV[j] : 0;
                const f = ((Pi * Vi * Vi + PVj) * dW(r, h)) / r;
                F[i3] -= f * dx; F[i3 + 1] -= f * dy; F[i3 + 2] -= f * dz;
                this.vir[i] -= f * r2;
                if (sj !== 1) { F[j3] += f * dx; F[j3 + 1] -= f * dy; F[j3 + 2] += f * dz; this.vir[j] -= f * r2; }
              }
            }
          }
        }
      }
    }

    integrate() {
      const n = this.n, P = this.P, V = this.V, F = this.F, im = this.invMass, alive = this.alive, fixed = this.fixed;
      const dt = this.dt, lo = this.domain.lo, hi = this.domain.hi, half = this.half, st = this.state, Dv = this.D;
      let v2max = 0;
      for (let i = 0; i < n; i++) {
        if (!alive[i]) continue;
        const i3 = 3 * i;
        if (fixed[i]) { V[i3] = V[i3 + 1] = V[i3 + 2] = 0; continue; }
        const w = im[i] * dt;
        let vx = (V[i3] += F[i3] * w), vy = (V[i3 + 1] += F[i3 + 1] * w), vz = (V[i3 + 2] += F[i3 + 2] * w);
        if (st[i] === 1) { // detonation products cannot outrun the detonation velocity
          const v = Math.sqrt(vx * vx + vy * vy + vz * vz), cap = Dv[i];
          if (v > cap) { const k = cap / v; vx = V[i3] *= k; vy = V[i3 + 1] *= k; vz = V[i3 + 2] *= k; }
        }
        const x = (P[i3] += vx * dt);
        let y = (P[i3 + 1] += vy * dt);
        const z = (P[i3 + 2] += vz * dt);
        if (half && y < 0) { P[i3 + 1] = y = 1e-3; if (vy < 0) V[i3 + 1] = 0; }
        const v2 = vx * vx + vy * vy + vz * vz;
        if (v2 > v2max) v2max = v2;
        if (x < lo[0] || x > hi[0] || y < lo[1] || y > hi[1] || z < lo[2] || z > hi[2] || v2 !== v2) alive[i] = 0;
      }
      this.vmax = Math.sqrt(v2max);
    }

    // Count particle pairs from different objects that start overlapping (geometry intersects).
    overlapCount() {
      const n = this.n, h = this.h, lim = 0.8 * h * h, P = this.P, body = this.body;
      const g = this.g1; g.build(P, this.alive, n);
      const start = g.start, sorted = g.sorted, cx = g.cx, cy = g.cy, cz = g.cz, mask = g.mask;
      const pairs = new Set(); let c = 0;
      for (let i = 0; i < n; i++) {
        const a = cx[i], b = cy[i], cc = cz[i], i3 = 3 * i;
        for (let da = -1; da <= 1; da++) for (let db = -1; db <= 1; db++) for (let dc = -1; dc <= 1; dc++) {
          const qa = a + da, qb = b + db, qc = cc + dc, hh = hash(qa, qb, qc, mask);
          for (let s = start[hh], e = start[hh + 1]; s < e; s++) {
            const j = sorted[s];
            if (j <= i || body[j] === body[i] || cx[j] !== qa || cy[j] !== qb || cz[j] !== qc) continue;
            const j3 = 3 * j, dx = P[j3] - P[i3], dy = P[j3 + 1] - P[i3 + 1], dz = P[j3 + 2] - P[i3 + 2];
            if (dx * dx + dy * dy + dz * dz < lim) { c++; pairs.add(Math.min(body[i], body[j]) + '-' + Math.max(body[i], body[j])); }
          }
        }
      }
      return { count: c, pairs: [...pairs].map((k) => k.split('-').map((x) => this.bodies[+x].name)) };
    }

    event(msg) { this.events.push({ t: this.t, msg }); if (AP.onSimEvent) AP.onSimEvent(this.t, msg); }

    // ── diagnostics ─────────────────────────────────────────────────────
    damage(i) { return this.nb0[i] ? this.nbBroken[i] / this.nb0[i] : 0; }

    results() {
      const out = [];
      const P = this.P, V = this.V, m = this.mass, alive = this.alive, st = this.state;
      for (let b = 0; b < this.bodies.length; b++) {
        const B = this.bodies[b];
        if (B.type !== 'projectile') continue;
        const los = B.los;
        const d = B.dir, nose = B.nose0;
        let depth = 0, mTot = 0, mInt = 0, pInt = 0, mBeyond = 0, pBeyond = 0, ke = 0, jetTip = 0, mass0 = 0;
        const tFirst = los && los.first !== null ? los.first : null, tLast = los && los.last !== null ? los.last : null;
        const foot = los && los.foot ? los.foot : null; // material passing outside the first plate's outline went around it
        for (let i = B.start; i < B.end; i++) {
          mass0 += m[i];
          if (!alive[i] || st[i] === 1) continue;
          const i3 = 3 * i;
          const rx = P[i3] - nose[0], ry = P[i3 + 1] - nose[1], rz = P[i3 + 2] - nose[2];
          const s = rx * d[0] + ry * d[1] + rz * d[2];
          const va = V[i3] * d[0] + V[i3 + 1] * d[1] + V[i3 + 2] * d[2];
          let inFoot = true;
          if (foot) {
            const e = foot.m, x = P[i3], y = P[i3 + 1], z = P[i3 + 2];
            let t0 = -Infinity, t1 = Infinity;
            for (let a = 0; a < 3 && inFoot; a++) {
              const l = e[a] * x + e[a + 4] * y + e[a + 8] * z + e[a + 12], da = foot.dl[a], hh = foot.half[a];
              if (Math.abs(da) < 1e-9) { if (Math.abs(l) > hh) inFoot = false; continue; }
              let ta = (-hh - l) / da, tb = (hh - l) / da;
              if (ta > tb) { const q = ta; ta = tb; tb = q; }
              if (ta > t0) t0 = ta; if (tb < t1) t1 = tb;
              if (t0 > t1) inFoot = false;
            }
          }
          mTot += m[i];
          ke += 0.5 * m[i] * (V[i3] * V[i3] + V[i3 + 1] * V[i3 + 1] + V[i3 + 2] * V[i3 + 2]);
          if (tFirst !== null && inFoot) depth = Math.max(depth, s - tFirst);
          if (this.damage(i) < 0.35 && st[i] === 0) { mInt += m[i]; pInt += m[i] * va; }
          if (tLast !== null && inFoot && s > tLast + this.h) { mBeyond += m[i]; pBeyond += m[i] * va; }
          if (this.jetF[i]) jetTip = Math.max(jetTip, va);
        }
        // armour material pushed out behind the last face (spall / plug)
        let spall = 0;
        if (tLast !== null) {
          for (let k = 0; k < this.bodies.length; k++) {
            const A = this.bodies[k]; if (A.type !== 'armour') continue;
            // spall is measured relative to the plate's own bulk motion (a free plate may be pushed as a whole)
            const vs = [];
            for (let i = A.start; i < A.end; i += 7) if (alive[i]) vs.push(V[3 * i] * d[0] + V[3 * i + 1] * d[1] + V[3 * i + 2] * d[2]);
            vs.sort((a, b) => a - b);
            const vBulk = vs.length ? vs[vs.length >> 1] : 0;
            for (let i = A.start; i < A.end; i++) {
              if (!alive[i]) continue;
              const i3 = 3 * i;
              const s = (P[i3] - nose[0]) * d[0] + (P[i3 + 1] - nose[1]) * d[1] + (P[i3 + 2] - nose[2]) * d[2];
              if (s > tLast + 2 * this.h) { const va = V[i3] * d[0] + V[i3 + 1] * d[1] + V[i3 + 2] * d[2]; if (va - vBulk > 0.1) spall += m[i]; }
            }
          }
        }
        const mf = this.half ? 2 : 1; // half model: report the full object's masses and energy
        out.push({
          name: B.name, body: b,
          depth: tFirst === null ? 0 : Math.max(0, depth),
          perforated: mBeyond > 0.002 * mass0,
          residual: mBeyond > 0 ? pBeyond / mBeyond : null,
          vIntact: mInt > 0 ? pInt / mInt : 0,
          massIntact: mass0 ? mInt / mass0 : 0,
          massBeyond: mBeyond * 1e-6 * mf, spall: spall * 1e-6 * mf,
          ke: ke * mf, jetTip, los,
          triggered: B.triggered, tInit: B.tInit,
        });
      }
      return out;
    }
  }
  AP.Sim = Sim;
})();
