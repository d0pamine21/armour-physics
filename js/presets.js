// Projectile (shell) presets, armour presets, shell library and example scenes.
// Projectile local frame: +X is the flight direction, X = 0 at the base. Radii in mm.
(function () {
  const AP = (window.AP = window.AP || {});
  let _uid = 1;
  AP.uid = () => 'o' + (_uid++).toString(36) + Math.random().toString(36).slice(2, 6);

  const PART_DEFAULTS = {
    name: 'Part', shape: 'cylinder', x: 0, length: 50, r0: 10, r1: 10,
    hollow: false, wall: 3, fill: 'none', material: 'steel', density: null, liner: false,
    count: 4, span: 15, thick: 2, rootR: 0, angle: 0,
  };
  AP.part = (o) => Object.assign({ id: AP.uid() }, JSON.parse(JSON.stringify(PART_DEFAULTS)), o);

  // Part templates for the Shell Designer palette.
  AP.PART_TEMPLATES = {
    cylinder:   { label: 'Cylinder (solid)', make: (x, R) => AP.part({ name: 'Cylinder', shape: 'cylinder', x, length: R * 2, r0: R, r1: R }) },
    tube:       { label: 'Tube (hollow)', make: (x, R) => AP.part({ name: 'Tube', shape: 'cylinder', x, length: R * 3, r0: R, r1: R, hollow: true, wall: Math.max(2, R * 0.12), material: 'steel_mild' }) },
    cone:       { label: 'Cone / frustum', make: (x, R) => AP.part({ name: 'Cone', shape: 'cone', x, length: R * 2, r0: R, r1: R * 0.2 }) },
    ogive:      { label: 'Ogive nose', make: (x, R) => AP.part({ name: 'Ogive nose', shape: 'ogive', x, length: R * 2.4, r0: R }) },
    filling:    { label: 'Filling (HE core)', make: (x, R) => AP.part({ name: 'Filling', shape: 'cylinder', x, length: R * 2, r0: R * 0.5, r1: R * 0.5, material: 'tnt' }) },
    cap:        { label: 'AP cap (blunt)', make: (x, R) => AP.part({ name: 'AP cap', shape: 'ogive', x, length: R * 1.6, r0: R, material: 'steel_mild' }) },
    windshield: { label: 'Ballistic cap / windshield', make: (x, R) => AP.part({ name: 'Windshield', shape: 'ogive', x, length: R * 3, r0: R * 0.85, hollow: true, wall: 2.5, fill: 'void', material: 'steel_mild' }) },
    liner:      { label: 'Shaped-charge liner', make: (x, R) => AP.part({ name: 'Liner', shape: 'cone', x, length: R * 2.2, r0: 0, r1: R * 0.92, hollow: true, wall: Math.max(2, R * 0.06), fill: 'void', material: 'copper', liner: true }) },
    fins:       { label: 'Fins', make: (x, R) => AP.part({ name: 'Fins', shape: 'fins', x, length: R * 4, rootR: R * 0.9, span: R * 2, thick: 2, count: 6, material: 'aluminium' }) },
    plasticHE:  { label: 'Plastic HE (HESH filler)', make: (x, R) => AP.part({ name: 'Plastic HE', shape: 'cylinder', x, length: R * 2.5, r0: R * 0.9, r1: R * 0.9, material: 'pe4' }) },
    void:       { label: 'Void (cut-out)', make: (x, R) => AP.part({ name: 'Void', shape: 'cylinder', x, length: R, r0: R * 0.5, r1: R * 0.5, material: 'void' }) },
  };

  const P = AP.part;
  AP.PROJECTILE_PRESETS = {
    AP: {
      label: 'AP — armour-piercing solid shot', velocity: 800,
      parts: () => [
        P({ name: 'Body', shape: 'cylinder', x: 0, length: 210, r0: 38, r1: 38, material: 'steel' }),
        P({ name: 'Nose', shape: 'ogive', x: 210, length: 95, r0: 38, material: 'steel' }),
      ],
    },
    APC: {
      label: 'APC — AP with soft cap', velocity: 790,
      parts: () => [
        P({ name: 'Body', shape: 'cylinder', x: 0, length: 190, r0: 38, r1: 38, material: 'steel' }),
        P({ name: 'AP cap', shape: 'ogive', x: 190, length: 80, r0: 38, material: 'steel_mild' }),
        P({ name: 'Core nose', shape: 'ogive', x: 190, length: 62, r0: 38, material: 'steel' }),
      ],
    },
    APCBC: {
      label: 'APCBC — capped, ballistic cap', velocity: 790,
      parts: () => [
        P({ name: 'Body', shape: 'cylinder', x: 0, length: 190, r0: 38, r1: 38, material: 'steel' }),
        P({ name: 'AP cap', shape: 'ogive', x: 190, length: 80, r0: 38, material: 'steel_mild' }),
        P({ name: 'Core nose', shape: 'ogive', x: 190, length: 62, r0: 38, material: 'steel' }),
        P({ name: 'Ballistic cap', shape: 'ogive', x: 225, length: 110, r0: 32, hollow: true, wall: 2.5, fill: 'none', material: 'steel_mild' }),
      ],
    },
    APHE: {
      label: 'APHE — AP with HE burster', velocity: 780,
      fuse: { type: 'impact', init: 'base', delay: 120 },
      parts: () => [
        P({ name: 'Body', shape: 'cylinder', x: 0, length: 200, r0: 38, r1: 38, material: 'steel' }),
        P({ name: 'Nose', shape: 'ogive', x: 200, length: 95, r0: 38, material: 'steel' }),
        P({ name: 'HE filler', shape: 'cylinder', x: 95, length: 70, r0: 13, r1: 13, material: 'tnt' }),
      ],
    },
    HE: {
      label: 'HE — high-explosive shell', velocity: 680,
      fuse: { type: 'impact', init: 'nose', delay: 0 },
      parts: () => [
        P({ name: 'Base', shape: 'cylinder', x: 0, length: 14, r0: 38, r1: 38, material: 'steel_mild' }),
        P({ name: 'Case', shape: 'cylinder', x: 14, length: 200, r0: 38, r1: 38, hollow: true, wall: 7, fill: 'tnt', material: 'steel_mild' }),
        P({ name: 'Ogive', shape: 'ogive', x: 214, length: 110, r0: 38, hollow: true, wall: 7, fill: 'tnt', material: 'steel_mild' }),
      ],
    },
    HEAT: {
      label: 'HEAT — shaped charge', velocity: 1000,
      fuse: { type: 'impact', init: 'base', delay: 0 },
      jet: { scale: 1, massK: 1 },
      parts: () => [
        P({ name: 'Base', shape: 'cylinder', x: 0, length: 12, r0: 50, r1: 50, material: 'steel_mild' }),
        P({ name: 'Body + charge', shape: 'cylinder', x: 12, length: 158, r0: 50, r1: 50, hollow: true, wall: 4, fill: 'compb', material: 'steel_mild' }),
        P({ name: 'Liner', shape: 'cone', x: 60, length: 110, r0: 0, r1: 46, hollow: true, wall: 3, fill: 'void', material: 'copper', liner: true }),
        P({ name: 'Windshield', shape: 'cone', x: 170, length: 130, r0: 50, r1: 12, hollow: true, wall: 3, fill: 'void', material: 'aluminium' }),
      ],
    },
    HESH: {
      label: 'HESH — squash head (spalls the plate)', velocity: 730,
      fuse: { type: 'impact', init: 'base', delay: 280 }, // base fuze waits for the head to squash into a pancake
      parts: () => [
        P({ name: 'Base + fuze', shape: 'cylinder', x: 0, length: 30, r0: 52.5, r1: 52.5, material: 'steel_mild' }),
        P({ name: 'Thin case + PE4', shape: 'cylinder', x: 30, length: 190, r0: 52.5, r1: 52.5, hollow: true, wall: 4, fill: 'pe4', material: 'steel_mild' }),
        P({ name: 'Soft nose + PE4', shape: 'ogive', x: 220, length: 62, r0: 52.5, hollow: true, wall: 3, fill: 'pe4', material: 'steel_mild' }),
      ],
    },
    APDS: {
      label: 'APDS — discarding-sabot core', velocity: 1200,
      parts: () => [
        P({ name: 'Sheath', shape: 'cylinder', x: 0, length: 150, r0: 20, r1: 20, material: 'steel_mild' }),
        P({ name: 'Core', shape: 'cylinder', x: 12, length: 118, r0: 14, r1: 14, material: 'wc' }),
        P({ name: 'Core nose', shape: 'ogive', x: 130, length: 28, r0: 14, material: 'wc' }),
        P({ name: 'Ballistic cap', shape: 'ogive', x: 150, length: 55, r0: 20, hollow: true, wall: 2, fill: 'none', material: 'aluminium' }),
      ],
    },
    APFSDS: {
      label: 'APFSDS — long-rod penetrator', velocity: 1650,
      parts: () => [
        P({ name: 'Rod', shape: 'cylinder', x: 0, length: 330, r0: 10, r1: 10, material: 'du' }),
        P({ name: 'Tip', shape: 'cone', x: 330, length: 30, r0: 10, r1: 2, material: 'steel' }),
        P({ name: 'Fins', shape: 'fins', x: 0, length: 45, rootR: 9, span: 20, thick: 2, count: 6, material: 'aluminium' }),
      ],
    },
  };

  AP.makeProjectile = function (key, extra) {
    const pr = AP.PROJECTILE_PRESETS[key];
    return Object.assign({
      id: AP.uid(), name: key, type: 'projectile', preset: key,
      position: [-400, 0, 0], rotation: [0, 0, 0],
      velocity: pr.velocity,
      fuse: Object.assign({ type: 'none', init: 'base', delay: 0 }, pr.fuse || {}),
      jet: Object.assign({ scale: 1, massK: 1 }, pr.jet || {}),
      parts: pr.parts(), hidden: false,
    }, extra || {});
  };

  // Build a projectile from a saved shell design ({parts, velocity, fuse, jet}).
  AP.projectileFromDesign = function (d, extra) {
    const parts = JSON.parse(JSON.stringify(d.parts)).map((p) => Object.assign(AP.part({}), p, { id: AP.uid() }));
    return Object.assign({
      id: AP.uid(), name: d.name || 'Shell', type: 'projectile',
      position: [-400, 0, 0], rotation: [0, 0, 0], velocity: d.velocity || 800,
      fuse: Object.assign({ type: 'none', init: 'base', delay: 0 }, d.fuse || {}),
      jet: Object.assign({ scale: 1, massK: 1 }, d.jet || {}),
      parts, hidden: false,
    }, extra || {});
  };

  // ── Shell library (user designs, stored per browser) ─────────────────
  const LIB_KEY = 'armourphysics.shells.v1';
  AP.shellLibrary = {
    list() { try { return JSON.parse(localStorage.getItem(LIB_KEY) || '[]'); } catch (e) { return []; } },
    save(obj, name) {
      const lib = this.list();
      const entry = { name, velocity: obj.velocity, fuse: obj.fuse, jet: obj.jet, parts: obj.parts, saved: Date.now() };
      const i = lib.findIndex((e) => e.name === name);
      if (i >= 0) lib[i] = entry; else lib.push(entry);
      try { localStorage.setItem(LIB_KEY, JSON.stringify(lib)); } catch (e) { return false; }
      return true;
    },
    remove(name) {
      const lib = this.list().filter((e) => e.name !== name);
      try { localStorage.setItem(LIB_KEY, JSON.stringify(lib)); } catch (e) { /* ignore */ }
    },
  };

  // ── Armour ────────────────────────────────────────────────────────────
  // faces: [+X, -X, +Y, -Y, +Z, -Z]  each {mat:null|id, t:mm}
  const noFaces = () => [0, 1, 2, 3, 4, 5].map(() => ({ mat: null, t: 10 }));
  AP.FACE_NAMES = ['+X (rear)', '−X (strike)', '+Y', '−Y', '+Z (top)', '−Z (bottom)'];
  AP.makeArmour = function (o) {
    return Object.assign({
      id: AP.uid(), name: 'Plate', type: 'armour', shape: 'box',
      position: [0, 0, 0], rotation: [0, 0, 0], size: [60, 200, 200],
      material: 'rha', faces: noFaces(), fixedEdges: false, hidden: false,
    }, o || {});
  };
  const face = (arr) => { const f = noFaces(); arr.forEach(([i, mat, t]) => { f[i] = { mat, t }; }); return f; };

  AP.ARMOUR_PRESETS = {
    plate:     { label: 'RHA plate', make: () => [AP.makeArmour({ name: 'RHA plate' })] },
    sheet:     { label: 'Thin sheet (aluminium)', make: () => [AP.makeArmour({ name: 'Sheet', size: [10, 200, 200], material: 'al5083' })] },
    cast:      { label: 'Cast steel block', make: () => [AP.makeArmour({ name: 'Cast block', size: [100, 180, 180], material: 'cast' })] },
    fhs:       { label: 'Face-hardened plate', make: () => [AP.makeArmour({ name: 'FH plate', size: [80, 200, 200], material: 'rha', faces: face([[1, 'fhs', 15]]) })] },
    composite: { label: 'Composite (steel / ceramic / steel)', make: () => [AP.makeArmour({ name: 'Composite', size: [100, 200, 200], material: 'alumina', faces: face([[0, 'rha', 25], [1, 'rha', 15]]) })] },
    textolite: { label: 'Composite (steel / textolite / steel)', make: () => [AP.makeArmour({ name: 'Textolite array', size: [180, 200, 200], material: 'grp', faces: face([[0, 'rha', 50], [1, 'rha', 80]]) })] },
    era:       { label: 'ERA brick (steel / HE / steel)', make: () => [AP.makeArmour({ name: 'ERA', size: [14, 160, 220], material: 'era_he', faces: face([[0, 'rha', 4], [1, 'rha', 4]]) })] },
    nera:      { label: 'NERA (steel / rubber / steel)', make: () => [AP.makeArmour({ name: 'NERA', size: [30, 160, 220], material: 'rubber', faces: face([[0, 'rha', 6], [1, 'rha', 6]]) })] },
    spaced:    { label: 'Spaced armour (2 plates)', make: () => [
      AP.makeArmour({ name: 'Spaced front', size: [15, 200, 200], material: 'hha', position: [-120, 0, 0] }),
      AP.makeArmour({ name: 'Main plate', size: [60, 200, 200], material: 'rha' }),
    ] },
  };

  AP.defaultSettings = () => ({
    budget: 30000, autoH: true, h: 3, half: true, endTime: 250,
    jetModel: 'assisted', safety: 0.8, bondDamping: 0.03, contactDamping: 0.12, strengthScale: 1.0, v: 2,
  });

  // ── Example scenes ───────────────────────────────────────────────────
  AP.EXAMPLES = {
    apfsds: {
      label: 'APFSDS vs 60° sloped RHA',
      make() {
        const plate = AP.makeArmour({ name: 'Glacis (RHA)', size: [60, 140, 260], rotation: [0, 60, 0] });
        const proj = AP.makeProjectile('APFSDS', { position: [-430, 0, 0] });
        return { objects: [plate, proj], settings: Object.assign(AP.defaultSettings(), { endTime: 260 }) };
      },
    },
    heat_era: {
      label: 'HEAT vs ERA + RHA',
      make() {
        const era = AP.makeArmour(Object.assign(AP.ARMOUR_PRESETS.era.make()[0], { position: [-90, 0, 0], rotation: [0, 55, 0], size: [14, 110, 150] }));
        const plate = AP.makeArmour({ name: 'Hull (RHA)', size: [200, 100, 100], position: [110, 0, 0] });
        const proj = AP.makeProjectile('HEAT', { position: [-470, 0, 0] });
        return { objects: [era, plate, proj], settings: Object.assign(AP.defaultSettings(), { endTime: 150, budget: 45000 }) };
      },
    },
    heat_rha: {
      label: 'HEAT vs thick RHA',
      make() {
        const plate = AP.makeArmour({ name: 'RHA block', size: [500, 90, 90], position: [200, 0, 0] });
        const proj = AP.makeProjectile('HEAT', { position: [-365, 0, 0] });
        return { objects: [plate, proj], settings: Object.assign(AP.defaultSettings(), { endTime: 300 }) };
      },
    },
    apcbc: {
      label: 'APCBC vs 30° RHA',
      make() {
        const plate = AP.makeArmour({ name: 'RHA 80mm', size: [80, 200, 260], rotation: [0, 30, 0] });
        const proj = AP.makeProjectile('APCBC', { position: [-390, 0, 0] });
        return { objects: [plate, proj], settings: Object.assign(AP.defaultSettings(), { endTime: 520 }) };
      },
    },
    aphe: {
      label: 'APHE vs spaced armour',
      make() {
        const objs = AP.ARMOUR_PRESETS.spaced.make();
        objs[1].size = [40, 200, 200];
        const proj = AP.makeProjectile('APHE', { position: [-432, 0, 0] });
        proj.fuse.delay = 160;
        return { objects: [...objs, proj], settings: Object.assign(AP.defaultSettings(), { endTime: 420 }) };
      },
    },
    he: {
      label: 'HE shell vs aluminium sheet',
      make() {
        const plate = AP.makeArmour({ name: 'Al sheet', size: [20, 220, 220], material: 'al5083' });
        const proj = AP.makeProjectile('HE', { position: [-340, 0, 0] });
        return { objects: [plate, proj], settings: Object.assign(AP.defaultSettings(), { endTime: 200 }) };
      },
    },
    hesh: {
      label: 'HESH vs 70 mm RHA (spalling)',
      make() {
        const plate = AP.makeArmour({ name: 'RHA 70mm', size: [70, 220, 220], fixedEdges: true });
        const proj = AP.makeProjectile('HESH', { position: [-330, 0, 0] });
        return { objects: [plate, proj], settings: Object.assign(AP.defaultSettings(), { endTime: 460, budget: 30000 }) };
      },
    },
    flyer: {
      label: 'Flyer-plate spall test (shock wave)',
      make() {
        const target = AP.makeArmour({ name: 'Target plate (RHA 12mm)', size: [12, 110, 110], fixedEdges: true });
        const proj = AP.makeProjectile('AP', { name: 'Flyer plate', position: [-13, 0, 0] });
        proj.parts = [AP.part({ name: 'Flyer (6mm RHA)', shape: 'cylinder', x: 0, length: 6, r0: 32, r1: 32, material: 'rha' })];
        proj.velocity = 600; proj.preset = null;
        return { objects: [target, proj], settings: Object.assign(AP.defaultSettings(), { endTime: 30, budget: 40000 }) };
      },
    },
    apds: {
      label: 'APDS vs ceramic composite',
      make() {
        const comp = AP.ARMOUR_PRESETS.composite.make()[0];
        comp.size = [90, 140, 140];
        const proj = AP.makeProjectile('APDS', { position: [-260, 0, 0] });
        return { objects: [comp, proj], settings: Object.assign(AP.defaultSettings(), { endTime: 220 }) };
      },
    },
  };
})();
