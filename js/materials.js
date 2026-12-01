// Material database.
// Internal unit system: length mm, time µs, mass mg  →  velocity km/s, force kN, pressure GPa, energy J.
//
// Common:  rho g/cm³ (= mg/mm³)   E, K GPa (Young's / bulk modulus)   sy GPa initial yield
//          ef tensile failure strain   ec compressive failure strain (0 = never)
//          cp J/(g·K)   Tm melting/softening K   softExp thermal-softening exponent   mu friction
//
// model:
//  'metal'    Johnson–Cook-like: yield = sy·(1 + hB·εpⁿ)·(1 + C·ln ε̇*)·(1 − T*^m).
//             Plastic flow is permanent — a dent stays a dent.  hB = B/A hardening ratio, n exponent, C rate sensitivity.
//  'polymer'  Viscoelastic-plastic: stiffens at large stretch (beta), strongly rate-sensitive (C, also raises stiffness),
//             yields more easily in tension than compression (comp), and springs back: a fraction `recover` of the
//             inelastic stretch relaxes away with time constant `tau` µs. Rubber recovers fully; thermoplastics partly.
//  'fibre'    Fibre laminate: elastic and very strong in tension, rate-sensitive, but kinks/crushes in compression (comp ≪ 1).
//  'ceramic'  Brittle: elastic to fracture, comminutes under compression (ec).
//  'explosive' Soft solid until detonation: he, D (km/s), Pcj (GPa), Pinit (shock-initiation GPa).
//
// Shock & spall:  sH   Hugoniot slope s in Us = c0 + s·up — the material stiffens under strong compression, so
//                      shock fronts steepen instead of spreading out.
//                 spall dynamic tensile (spall) strength, GPa — a reflected tensile wave above this cracks the material.
(function () {
  const AP = (window.AP = window.AP || {});

  const base = {
    model: 'metal', E: 200, K: 150, sy: 1, ef: 0.15, ec: 0, cp: 0.46, Tm: 1790, softExp: 1.0, mu: 0.15,
    hB: 0, hn: 0.3, C: 0.01, beta: 0, recover: 0, tau: 40, comp: 1, sH: 1.4, spall: 2,
  };
  const M = {
    // ── Penetrator metals ────────────────────────────────────────────────
    steel:      { name: 'Steel (AP, hardened)', group: 'Penetrator', color: '#8f9bab', rho: 7.85, E: 210, K: 160, sy: 1.6, ef: 0.10, cp: 0.477, Tm: 1790, hB: 0.3, hn: 0.26, C: 0.014, sH: 1.49, spall: 3.5 },
    maraging:   { name: 'Maraging steel (300)', group: 'Penetrator', color: '#7d8796', rho: 8.0, E: 190, K: 160, sy: 2.0, ef: 0.06, cp: 0.45, Tm: 1720, hB: 0.05, hn: 0.1, C: 0.01, sH: 1.49, spall: 4.0 },
    steel_mild: { name: 'Steel (mild, shell body / cap)', group: 'Penetrator', color: '#a8896c', rho: 7.85, E: 205, K: 160, sy: 0.45, ef: 0.25, cp: 0.477, Tm: 1790, hB: 1.2, hn: 0.32, C: 0.03, sH: 1.49, spall: 1.7 },
    tungsten:   { name: 'Tungsten heavy alloy (93W)', group: 'Penetrator', color: '#5a6f93', rho: 17.6, E: 360, K: 300, sy: 1.4, ef: 0.09, cp: 0.134, Tm: 1720, hB: 0.12, hn: 0.12, C: 0.016, sH: 1.24, spall: 3.0 },
    du:         { name: 'Depleted uranium (U-0.75Ti)', group: 'Penetrator', color: '#6f8f4a', rho: 18.6, E: 172, K: 110, sy: 1.1, ef: 0.07, cp: 0.117, Tm: 1405, softExp: 0.6, hB: 0.9, hn: 0.25, C: 0.007, sH: 1.53, spall: 1.8 },
    tantalum:   { name: 'Tantalum (EFP liner)', group: 'Penetrator', color: '#8a7fa6', rho: 16.65, E: 186, K: 196, sy: 0.35, ef: 0.5, cp: 0.14, Tm: 3290, hB: 1.4, hn: 0.3, C: 0.06, sH: 1.2, spall: 5.0 },
    wc:         { name: 'Tungsten carbide (APDS core)', group: 'Penetrator', color: '#48525e', model: 'ceramic', rho: 15.0, E: 600, K: 380, sy: 4.0, ef: 0.006, ec: 0.06, cp: 0.2, Tm: 3000, softExp: 1.5, sH: 1.3, spall: 1.0 },
    aluminium:  { name: 'Aluminium (7075-T6)', group: 'Penetrator', color: '#c9d3dc', rho: 2.81, E: 72, K: 72, sy: 0.52, ef: 0.12, cp: 0.96, Tm: 900, hB: 0.6, hn: 0.4, C: 0.01, sH: 1.34, spall: 1.2 },
    copper:     { name: 'Copper (OFHC, HEAT liner)', group: 'Penetrator', color: '#d9824a', rho: 8.96, E: 117, K: 140, sy: 0.12, ef: 0.6, cp: 0.385, Tm: 1356, hB: 2.4, hn: 0.31, C: 0.025, sH: 1.49, spall: 1.4 },
    brass:      { name: 'Brass (cartridge, 70/30)', group: 'Penetrator', color: '#c9a44a', rho: 8.52, E: 110, K: 112, sy: 0.11, ef: 0.45, cp: 0.38, Tm: 1189, hB: 4.5, hn: 0.42, C: 0.009, sH: 1.43, spall: 1.5 },
    lead:       { name: 'Lead (antimonial)', group: 'Penetrator', color: '#6d7078', rho: 11.34, E: 16, K: 46, sy: 0.015, ef: 0.6, cp: 0.13, Tm: 600, hB: 3, hn: 0.4, C: 0.1, mu: 0.3, sH: 1.46, spall: 0.6 },
    magnesium:  { name: 'Magnesium (AZ31)', group: 'Penetrator', color: '#b9c9b4', rho: 1.77, E: 45, K: 36, sy: 0.22, ef: 0.12, cp: 1.0, Tm: 900, hB: 1.7, hn: 0.28, C: 0.013, sH: 1.24, spall: 0.9 },

    // ── Armour metals ────────────────────────────────────────────────────
    rha:        { name: 'Rolled homogeneous armour (RHA)', group: 'Armour', color: '#7c8a8e', rho: 7.85, E: 210, K: 160, sy: 0.95, ef: 0.16, cp: 0.46, Tm: 1790, hB: 0.55, hn: 0.26, C: 0.014, sH: 1.49, spall: 3.5 },
    hha:        { name: 'High-hardness armour (HHA 500)', group: 'Armour', color: '#8b9aa0', rho: 7.85, E: 210, K: 160, sy: 1.5, ef: 0.09, cp: 0.46, Tm: 1790, hB: 0.3, hn: 0.2, C: 0.01, sH: 1.49, spall: 3.2 },
    cast:       { name: 'Cast steel armour', group: 'Armour', color: '#8d7f72', rho: 7.80, E: 200, K: 155, sy: 0.75, ef: 0.09, cp: 0.46, Tm: 1780, hB: 0.45, hn: 0.3, C: 0.014, sH: 1.49, spall: 1.8 },
    fhs:        { name: 'Face-hardened steel (face layer)', group: 'Armour', color: '#b6b99e', rho: 7.85, E: 210, K: 160, sy: 2.1, ef: 0.025, cp: 0.46, Tm: 1790, hB: 0.1, hn: 0.2, C: 0.01, sH: 1.49, spall: 2.0 },
    al5083:     { name: 'Aluminium armour (5083-H131)', group: 'Armour', color: '#b9c5cd', rho: 2.66, E: 70, K: 70, sy: 0.17, ef: 0.16, cp: 0.9, Tm: 900, hB: 3.5, hn: 0.5, C: 0.006, sH: 1.34, spall: 1.0 },
    al7039:     { name: 'Aluminium armour (7039)', group: 'Armour', color: '#aebcc6', rho: 2.78, E: 70, K: 70, sy: 0.34, ef: 0.12, cp: 0.88, Tm: 900, hB: 1.1, hn: 0.4, C: 0.01, sH: 1.34, spall: 1.4 },
    titanium:   { name: 'Titanium (Ti-6Al-4V)', group: 'Armour', color: '#a8a1ba', rho: 4.43, E: 114, K: 110, sy: 1.0, ef: 0.12, cp: 0.53, Tm: 1900, hB: 1.0, hn: 0.93, C: 0.014, sH: 1.03, spall: 4.0 },

    // ── Ceramics ─────────────────────────────────────────────────────────
    alumina:    { name: 'Alumina ceramic (Al₂O₃)', group: 'Composite', color: '#ebe4cf', model: 'ceramic', rho: 3.9, E: 370, K: 230, sy: 3.5, ef: 0.003, ec: 0.03, cp: 0.88, Tm: 2300, softExp: 2, sH: 1.0, spall: 0.5 },
    sic:        { name: 'Silicon carbide (SiC)', group: 'Composite', color: '#5f6e5a', model: 'ceramic', rho: 3.2, E: 450, K: 220, sy: 5.0, ef: 0.0025, ec: 0.03, cp: 0.75, Tm: 2700, softExp: 2, sH: 0.9, spall: 0.6 },
    b4c:        { name: 'Boron carbide (B₄C)', group: 'Composite', color: '#3e4a51', model: 'ceramic', rho: 2.52, E: 460, K: 235, sy: 6.0, ef: 0.0025, ec: 0.025, cp: 0.95, Tm: 2700, softExp: 2, sH: 1.0, spall: 0.4 },
    du_armour:  { name: 'DU mesh (armour insert)', group: 'Composite', color: '#5e7b44', rho: 18.6, E: 172, K: 110, sy: 1.0, ef: 0.06, cp: 0.117, Tm: 1405, softExp: 0.6, hB: 0.8, hn: 0.25, C: 0.007, sH: 1.53, spall: 1.5 },

    // ── Fibre laminates ──────────────────────────────────────────────────
    grp:        { name: 'Glass textolite (GRP)', group: 'Fibre', color: '#9fba8c', model: 'fibre', rho: 1.85, E: 25, K: 15, sy: 0.6, ef: 0.03, ec: 0.3, cp: 1.0, Tm: 600, C: 0.04, comp: 0.45, recover: 0.4, tau: 40, sH: 1.6, spall: 0.12 },
    aramid:     { name: 'Aramid laminate (Kevlar)', group: 'Fibre', color: '#d8c46a', model: 'fibre', rho: 1.44, E: 30, K: 10, sy: 1.3, ef: 0.05, cp: 1.4, Tm: 700, C: 0.05, comp: 0.15, recover: 0.6, tau: 30, sH: 1.6, spall: 0.08 },
    uhmwpe:     { name: 'UHMWPE laminate (Dyneema)', group: 'Fibre', color: '#efefe4', model: 'fibre', rho: 0.97, E: 28, K: 5, sy: 1.5, ef: 0.06, cp: 1.9, Tm: 420, softExp: 1.5, C: 0.06, comp: 0.1, recover: 0.6, tau: 30, sH: 1.6, spall: 0.06 },

    // ── Polymers ─────────────────────────────────────────────────────────
    rubber:     { name: 'Rubber (NERA interlayer)', group: 'Polymer', color: '#34343a', model: 'polymer', rho: 1.15, E: 0.2, K: 2.5, sy: 1.0, ef: 3.0, cp: 1.8, Tm: 500, mu: 0.6, beta: 0.4, C: 0.08, recover: 1, tau: 15, comp: 1, sH: 2.0, spall: 0.3 },
    polycarb:   { name: 'Polycarbonate', group: 'Polymer', color: '#a9cfe0', model: 'polymer', rho: 1.2, E: 2.4, K: 4.0, sy: 0.07, ef: 0.9, cp: 1.2, Tm: 420, beta: 0.6, C: 0.06, recover: 0.5, tau: 30, comp: 1.25, sH: 2.0, spall: 0.16 },
    nylon:      { name: 'Nylon 6/6', group: 'Polymer', color: '#e6e0c8', model: 'polymer', rho: 1.14, E: 3.0, K: 5.0, sy: 0.08, ef: 0.6, cp: 1.7, Tm: 530, beta: 0.4, C: 0.05, recover: 0.4, tau: 35, comp: 1.2, sH: 1.8, spall: 0.15 },
    pmma:       { name: 'Acrylic (PMMA)', group: 'Polymer', color: '#cfe7ef', model: 'polymer', rho: 1.18, E: 3.2, K: 5.1, sy: 0.12, ef: 0.05, cp: 1.45, Tm: 430, beta: 0.2, C: 0.04, recover: 0.3, tau: 30, comp: 1.3, sH: 1.55, spall: 0.14 },

    // ── High explosives ──────────────────────────────────────────────────
    tnt:        { name: 'HE: TNT', group: 'Explosive', color: '#e3b84a', model: 'explosive', rho: 1.63, E: 5, K: 8, sy: 0.05, ef: 0.02, cp: 1.4, Tm: 600, he: true, D: 6.93, Pcj: 21, Pinit: 9, sH: 2.0, spall: 0.05 },
    compb:      { name: 'HE: Comp B (RDX/TNT)', group: 'Explosive', color: '#ec9a3a', model: 'explosive', rho: 1.72, E: 5, K: 8, sy: 0.05, ef: 0.02, cp: 1.3, Tm: 600, he: true, D: 7.98, Pcj: 29.5, Pinit: 6, sH: 2.0, spall: 0.05 },
    octol:      { name: 'HE: Octol (HMX/TNT)', group: 'Explosive', color: '#f0803a', model: 'explosive', rho: 1.81, E: 5, K: 8, sy: 0.05, ef: 0.02, cp: 1.2, Tm: 600, he: true, D: 8.48, Pcj: 34, Pinit: 6, sH: 2.0, spall: 0.05 },
    pe4:        { name: 'HE: Plastic explosive (PE4 / C4)', group: 'Explosive', color: '#f4d27a', model: 'explosive', rho: 1.6, E: 0.4, K: 6, sy: 0.004, ef: 1.5, cp: 1.3, Tm: 600, mu: 0.6, he: true, D: 8.04, Pcj: 25, Pinit: 8, sH: 2.0, spall: 0.05 },
    era_he:     { name: 'HE: ERA sheet (PETN plastic)', group: 'Explosive', color: '#f0634a', model: 'explosive', rho: 1.5, E: 2, K: 6, sy: 0.03, ef: 0.05, cp: 1.3, Tm: 600, he: true, D: 7.2, Pcj: 20, Pinit: 2.5, sH: 2.0, spall: 0.05 },
  };
  for (const k in M) M[k] = Object.assign({ id: k }, base, M[k]);
  AP.MATERIALS = M;
  AP.DEFAULT_MATERIALS = JSON.parse(JSON.stringify(M));
  AP.MODEL_CODES = { metal: 0, polymer: 1, fibre: 2, ceramic: 3, explosive: 4 };
  AP.MODEL_LABELS = { metal: 'Metal (work-hardening, permanent set)', polymer: 'Polymer (viscoelastic, springs back)', fibre: 'Fibre laminate (strong in tension)', ceramic: 'Ceramic (brittle)', explosive: 'Explosive' };

  AP.GROUPS = [
    ['Penetrator', 'Penetrator metals'],
    ['Armour', 'Armour metals'],
    ['Composite', 'Ceramics / inserts'],
    ['Fibre', 'Fibre laminates'],
    ['Polymer', 'Polymers'],
    ['Explosive', 'High explosives'],
  ];

  AP.matName = (id) => (id === 'void' ? 'Void (empty)' : id === 'none' ? '—' : (M[id] ? M[id].name : id));
  AP.matColor = (id) => (M[id] ? M[id].color : '#ff00ff');
  const fmtRho = (r) => (r >= 10 ? r.toFixed(1) : r.toFixed(2));

  // Options list for <select>: [{group, items:[[value,label]]}] — density shown so materials can be compared at a glance.
  AP.matOptions = function (extra) {
    const out = [];
    if (extra) out.push({ group: '', items: extra });
    for (const [g, label] of AP.GROUPS) {
      out.push({ group: label, items: Object.values(M).filter((m) => m.group === g).map((m) => [m.id, `${m.name} · ${fmtRho(m.rho)} g/cm³`]) });
    }
    return out;
  };
})();
