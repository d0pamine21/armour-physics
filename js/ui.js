// Panels: top menus, workspaces, viewport header/toolbar, outliner, properties editor, N sidebar, timeline, status bar.
(function () {
  const AP = (window.AP = window.AP || {});
  const W = AP.W, { el } = W;
  const st = () => AP.state;
  const $ = (id) => document.getElementById(id);

  const UI = (AP.ui = { tab: 'data' });

  // ── helpers bound to the model ───────────────────────────────────────
  // numeric field editing obj[key] (or obj[key][idx])
  function numF(obj, key, o) {
    const idx = o.idx;
    const get = () => (idx === undefined ? obj[key] : obj[key][idx]);
    const set = (v) => { if (idx === undefined) obj[key] = v; else obj[key][idx] = v; if (o.after) o.after(v); };
    return W.num(Object.assign({}, o, {
      value: get(),
      onInput: (v) => { set(v); UI.live(); },
      onChange: (v) => { set(v); AP.commit(o.undo || 'Edit', o.invalidate !== false); UI.refresh(); },
    }));
  }
  function selF(obj, key, options, o) {
    o = o || {};
    return W.select(obj[key], options, (v) => { obj[key] = v; if (o.after) o.after(v); AP.commit('Edit', o.invalidate !== false); UI.refresh(); });
  }
  function chkF(label, obj, key, o) {
    o = o || {};
    return W.check(label, obj[key], (v) => { obj[key] = v; if (o.after) o.after(v); AP.commit('Edit', o.invalidate !== false); UI.refresh(); });
  }
  const matSel = (obj, key, extra) => selF(obj, key, AP.matOptions(extra));

  UI.live = function () { AP.app.syncViewport(); if (st().workspace === 'designer') AP.designer.draw(); };
  UI.refreshLight = function () { UI.renderProperties(); AP.app.syncViewport(); };
  UI.refresh = function () {
    UI.renderOutliner(); UI.renderProperties(); UI.renderVPHeader(); UI.renderSidebarN(); UI.renderStatus();
    UI.renderWorkspaces();
    if (UI._lastEnd !== st().scene.settings.endTime) { UI._lastEnd = st().scene.settings.endTime; UI.renderTimeline(); }
    AP.app.syncViewport();
    if (st().workspace === 'designer') { AP.designer.header(); AP.designer.draw(); }
  };

  // ── top menus ────────────────────────────────────────────────────────
  UI.renderMenus = function () {
    const m = $('menus'); m.innerHTML = '';
    const menus = {
      File: () => [
        { label: 'New (empty scene)', action: () => AP.app.newScene(null) },
        { label: 'Examples', sub: Object.entries(AP.EXAMPLES).map(([k, ex]) => ({ label: ex.label, action: () => AP.app.newScene(k) })) },
        { sep: true },
        { label: 'Open scene…', sc: '⌘O', action: () => AP.app.openFile() },
        { label: 'Save scene…', sc: '⌘S', action: () => AP.app.saveFile() },
        { sep: true },
        { label: 'Import shell design…', action: () => AP.app.openFile(true) },
      ],
      Edit: () => [
        { label: 'Undo', sc: '⌘Z', action: () => AP.undo() },
        { label: 'Redo', sc: '⇧⌘Z', action: () => AP.redo() },
        { sep: true },
        { label: 'Select all', sc: 'A', action: () => AP.ops.selectAll(true) },
        { label: 'Duplicate', sc: '⇧D', action: () => AP.ops.duplicate() },
        { label: 'Delete', sc: 'X', action: () => AP.ops.deleteSel() },
        { sep: true },
        { label: 'Preferences…', action: () => UI.prefsDialog() },
      ],
      Add: () => UI.addMenuItems(),
      View: () => [
        { label: 'Frame all', sc: 'Home', action: () => AP.ops.frameAll() },
        { label: 'Frame selected', sc: 'Numpad .', action: () => AP.ops.frameSel() },
        { sep: true },
        { label: 'Front', sc: '1', action: () => AP.app.vp.setView('front') },
        { label: 'Right', sc: '3', action: () => AP.app.vp.setView('right') },
        { label: 'Top', sc: '7', action: () => AP.app.vp.setView('top') },
        { label: 'Perspective / Orthographic', sc: '5', action: () => AP.app.vp.toggleOrtho() },
        { sep: true },
        { label: 'Section view (cut at Y=0)', sc: '⌥Z', action: () => { st().view.section = !st().view.section; UI.refresh(); } },
        { label: 'Sidebar', sc: 'N', action: () => { $('sidebarN').classList.toggle('hidden'); UI.renderSidebarN(); } },
        { label: 'Toolbar', sc: 'T', action: () => $('toolbar').classList.toggle('hidden') },
        { sep: true },
        { label: 'Layout workspace', action: () => UI.setWorkspace('layout') },
        { label: 'Shell Designer workspace', action: () => UI.setWorkspace('designer') },
      ],
      Simulation: () => [
        { label: AP.app.playing ? 'Pause' : 'Play', sc: 'Space', action: () => AP.app.togglePlay() },
        { label: 'Jump to start', sc: '⇧←', action: () => AP.app.jumpStart() },
        { label: 'Rebuild particles', action: () => AP.app.rebuild(true) },
        { label: 'Clear simulation', action: () => AP.app.invalidate() },
      ],
      Help: () => [
        { label: 'Controls & shortcuts', sc: 'F1', action: () => UI.helpDialog() },
        { label: 'About the physics model', action: () => UI.physicsDialog() },
      ],
    };
    for (const name in menus) {
      const b = el('button', { class: 'menu-btn' }, name);
      b.addEventListener('click', () => { const r = b.getBoundingClientRect(); W.menu(r.left, r.bottom + 2, menus[name]()); });
      m.append(b);
    }
  };

  UI.addMenuItems = function (at) {
    const lib = AP.shellLibrary.list();
    return [
      { head: 'Armour' },
      ...Object.entries(AP.ARMOUR_PRESETS).map(([k, p]) => ({ icon: '▭', label: p.label, action: () => AP.ops.addArmour(k, at) })),
      { sep: true },
      { head: 'Projectile' },
      ...Object.entries(AP.PROJECTILE_PRESETS).map(([k, p]) => ({ icon: '➤', label: p.label, action: () => AP.ops.addProjectile(k) })),
      { label: 'My shells', icon: '★', sub: lib.length ? lib.map((d) => ({ label: d.name, action: () => AP.ops.addDesign(d) })) : [{ label: '(none saved — use Shell Designer)', action: () => UI.setWorkspace('designer') }] },
    ];
  };

  UI.renderWorkspaces = function () {
    const w = $('workspaces'); w.innerHTML = '';
    for (const [k, label] of [['layout', 'Layout'], ['designer', 'Shell Designer']]) {
      w.append(el('button', { class: 'ws-tab' + (st().workspace === k ? ' active' : ''), onclick: () => UI.setWorkspace(k) }, label));
    }
  };
  UI.setWorkspace = function (k) {
    if (AP.ops.modal) AP.ops.cancelModal();
    st().workspace = k;
    $('viewportWrap').classList.toggle('hidden', k !== 'layout');
    $('designerWrap').classList.toggle('hidden', k !== 'designer');
    if (k === 'designer') {
      const o = AP.designer.obj();
      if (o) { st().active = o.id; st().selection = [o.id]; }
      UI.tab = 'data';
      AP.designer.buildPalette();
      AP.designer.resize();
      if (o) AP.designer.fit();
    } else AP.app.vp.resize();
    UI.refresh();
  };

  // ── viewport header + toolbar + nav buttons ──────────────────────────
  UI.renderVPHeader = function () {
    const h = $('vpHeader'); h.innerHTML = '';
    const s = st();
    h.append(W.select(s.mode, [['object', '◧ Object Mode'], ['edit', '▦ Edit Mode']], (v) => AP.ops.setMode(v), 'hdr-select'));
    h.append(el('button', { class: 'hdr-btn', style: { marginLeft: '4px', borderRadius: '3px' }, onclick: (e) => { const r = e.target.getBoundingClientRect(); W.menu(r.left, r.bottom + 2, UI.addMenuItems()); } }, 'Add'));
    h.append(el('div', { class: 'spacer' }));
    h.append(el('span', { class: 'hdr-label' }, 'Colour'));
    h.append(W.select(s.view.colorMode, [['material', 'Material'], ['density', 'Density'], ['velocity', 'Velocity'], ['damage', 'Damage'], ['set', 'Permanent set'], ['pressure', 'Pressure / shock'], ['temperature', 'Temperature'], ['body', 'Object'], ['state', 'Phase']], (v) => { s.view.colorMode = v; AP.app.colorsDirty = true; UI.renderLegend(); }, 'hdr-select'));
    const tg = (label, key, title) => el('button', { class: 'hdr-btn' + (s.view[key] ? ' on' : ''), title, onclick: () => { s.view[key] = !s.view[key]; AP.app.colorsDirty = true; UI.refresh(); } }, label);
    h.append(el('div', { class: 'hdr-sep' }));
    h.append(el('div', { class: 'hdr-group' }, tg('✂ Section', 'section', 'Cut the view at the Y = 0 plane (Alt+Z)'), tg('◌ X-ray', 'xray', 'See-through object meshes'), tg('⬚ Meshes', 'showMeshes', 'Show object meshes while particles are shown'), tg('☁ Hide gas', 'hideGas', 'Hide detonation products so you can see the liner collapse and the jet')));
    h.append(el('div', { class: 'hdr-sep' }));
    h.append(el('button', { class: 'hdr-btn' + (AP.app.showParticles ? ' on' : ''), style: { borderRadius: '3px' }, title: 'Show particles (builds them if needed)', onclick: () => AP.app.toggleParticles() }, '⁘ Particles'));
  };

  UI.renderToolbar = function () {
    const t = $('toolbar'); t.innerHTML = '';
    const tools = [['select', '↖', 'Select (W)'], ['move', '✥', 'Move (G)'], ['rotate', '⟳', 'Rotate (R)'], ['scale', '⤢', 'Scale (S)']];
    for (const [k, ic, tip] of tools) t.append(el('button', { class: 'tool' + (AP.ops.tool === k ? ' on' : ''), title: tip, onclick: () => { AP.ops.tool = k; UI.renderToolbar(); } }, ic));
    t.append(el('div', { class: 'tool-sep' }));
    t.append(el('button', { class: 'tool', title: 'Add (Shift+A)', onclick: (e) => { const r = e.currentTarget.getBoundingClientRect(); W.menu(r.right + 4, r.top, UI.addMenuItems(), 'Add'); } }, '＋'));
    t.append(el('button', { class: 'tool', title: 'Shell Designer', onclick: () => UI.setWorkspace('designer') }, '✎'));
  };

  UI.renderNavButtons = function () {
    const nb = $('navButtons'); nb.innerHTML = '';
    const vp = AP.app.vp;
    const dragBtn = (ic, tip, fn) => {
      const b = el('button', { class: 'navb', title: tip }, ic);
      b.addEventListener('pointerdown', (e) => {
        b.setPointerCapture(e.pointerId); let x = e.clientX, y = e.clientY;
        const mv = (ev) => { fn(ev.clientX - x, ev.clientY - y); x = ev.clientX; y = ev.clientY; };
        const up = () => { b.removeEventListener('pointermove', mv); b.removeEventListener('pointerup', up); };
        b.addEventListener('pointermove', mv); b.addEventListener('pointerup', up);
      });
      return b;
    };
    nb.append(dragBtn('🔍', 'Drag to zoom', (dx, dy) => vp.zoom(Math.exp(dy * 0.01))));
    nb.append(dragBtn('✋', 'Drag to pan', (dx, dy) => vp.pan(dx, dy)));
    nb.append(el('button', { class: 'navb', title: 'Toggle perspective / orthographic (Numpad 5)', onclick: () => vp.toggleOrtho() }, '▦'));
    nb.append(el('button', { class: 'navb', title: 'Frame all (Home)', onclick: () => AP.ops.frameAll() }, '⌂'));
  };

  // ── outliner ─────────────────────────────────────────────────────────
  UI.renderOutliner = function () {
    const o = $('outliner'); o.innerHTML = '';
    const s = st();
    o.append(el('div', { class: 'ol-h' }, '☰  Scene', el('span', { class: 'spacer' }), el('span', {}, `${s.scene.objects.length} objects`)));
    for (const obj of s.scene.objects) {
      const isSel = s.selection.includes(obj.id), isAct = s.active === obj.id;
      const row = el('div', { class: 'ol-row' + (isAct ? ' act' : isSel ? ' sel' : '') + (obj.hidden ? ' hid' : '') },
        el('span', { class: 'ico' }, obj.type === 'projectile' ? '➤' : '▭'),
        el('span', { class: 'nm', title: 'Double-click to rename' }, obj.name),
        el('span', { class: 'note' }, obj.type === 'projectile' ? `${obj.velocity} m/s` : AP.matName(obj.material).split(' (')[0]),
        el('span', { class: 'eye', title: 'Hide (also excludes it from the simulation)', onclick: (e) => { e.stopPropagation(); obj.hidden = !obj.hidden; AP.commit('Toggle visibility'); UI.refresh(); } }, obj.hidden ? '◡' : '👁'));
      row.addEventListener('click', (e) => AP.ops.clickSelect(obj.id, e.shiftKey || e.ctrlKey || e.metaKey));
      row.addEventListener('dblclick', () => UI.rename(obj));
      row.addEventListener('contextmenu', (e) => { e.preventDefault(); AP.ops.clickSelect(obj.id, false); AP.ops.contextMenu(e.clientX, e.clientY); });
      o.append(row);
      if (obj.type === 'projectile' && isAct) {
        for (const p of obj.parts) {
          const pr = el('div', { class: 'ol-row child' + (s.editPart === p.id ? ' sel' : '') }, el('span', { class: 'swatch', style: { background: p.material === 'void' ? 'transparent' : AP.matColor(p.material) } }), el('span', { class: 'nm' }, p.name), el('span', { class: 'note' }, p.shape));
          pr.addEventListener('click', () => { s.editPart = p.id; UI.tab = 'data'; UI.refresh(); });
          o.append(pr);
        }
      }
    }
  };
  UI.rename = function (obj) {
    const inp = W.text(obj.name, () => {});
    W.dialog('Rename', inp, [{ label: 'Cancel' }, { label: 'OK', cls: 'primary', action: () => { obj.name = inp.value.trim() || obj.name; AP.commit('Rename', false); UI.refresh(); } }]);
    setTimeout(() => { inp.focus(); inp.select(); }, 20);
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { obj.name = inp.value.trim() || obj.name; AP.commit('Rename', false); W.closePopup(); UI.refresh(); } });
  };

  // ── properties editor ────────────────────────────────────────────────
  const TABS = [['sim', '⚙', 'Simulation'], ['object', '▣', 'Object'], ['data', '◆', 'Shell / Armour'], ['materials', '●', 'Materials'], ['results', '📈', 'Results']];
  UI.renderProperties = function () {
    const tabs = $('propTabs'); tabs.innerHTML = '';
    for (const [k, ic, tip] of TABS) tabs.append(el('button', { class: 'ptab' + (UI.tab === k ? ' active' : ''), title: tip, onclick: () => { UI.tab = k; UI.renderProperties(); } }, ic));
    const body = $('propBody');
    const scroll = body.scrollTop;
    body.innerHTML = '';
    const obj = AP.activeObj();
    const T = UI.tab;
    if (T === 'sim') body.append(...UI.simPanels());
    else if (T === 'materials') body.append(...UI.materialPanels());
    else if (T === 'results') body.append(...UI.resultPanels());
    else if (!obj) body.append(el('div', { class: 'note', style: { padding: '10px' } }, 'Nothing selected. Click an object in the viewport or outliner, or add one with Shift+A.'));
    else if (T === 'object') body.append(...UI.objectPanels(obj));
    else if (obj.type === 'projectile') body.append(...UI.shellPanels(obj));
    else body.append(...UI.armourPanels(obj));
    body.scrollTop = scroll;
  };

  UI.transformRows = function (obj) {
    const rows = [
      W.row('Location', ...[0, 1, 2].map((i) => numF(obj, 'position', { idx: i, label: 'XYZ'[i], step: 1, prec: 1, unit: 'mm', undo: 'Move' }))),
      W.row('Rotation', ...[0, 1, 2].map((i) => numF(obj, 'rotation', { idx: i, label: 'XYZ'[i], step: 1, prec: 1, unit: '°', undo: 'Rotate' }))),
    ];
    if (obj.type === 'armour') rows.push(W.row('Dimensions', ...[0, 1, 2].map((i) => numF(obj, 'size', { idx: i, label: 'XYZ'[i], step: 1, prec: 1, min: 0.5, unit: 'mm', undo: 'Resize' }))));
    else rows.push(W.row('Velocity', numF(obj, 'velocity', { step: 10, prec: 0, min: 0, max: 12000, unit: 'm/s' })));
    return rows;
  };

  UI.objectPanels = function (obj) {
    const out = [];
    out.push(W.panel(obj.type === 'projectile' ? 'Projectile' : 'Armour object', [
      W.row('Name', W.text(obj.name, (v) => { obj.name = v; AP.commit('Rename', false); UI.refresh(); })),
      ...UI.transformRows(obj),
    ]));
    if (obj.type === 'projectile') {
      const d = AP.projectileDir(obj);
      const los = AP.losAnalysis(st().scene, obj);
      out.push(W.panel('Impact geometry', [
        el('div', { class: 'kv' },
          el('span', { class: 'k' }, 'Flight dir'), el('span', {}, `${d.x.toFixed(3)}, ${d.y.toFixed(3)}, ${d.z.toFixed(3)}`),
          el('span', { class: 'k' }, 'Armour hit'), el('span', {}, los.segs.length ? `${los.segs.length} layer(s)` : 'none — projectile misses'),
          el('span', { class: 'k' }, 'Standoff'), el('span', {}, los.first !== null ? `${los.first.toFixed(1)} mm` : '—'),
          el('span', { class: 'k' }, 'LOS thickness'), el('span', {}, `${los.los.toFixed(1)} mm`),
          el('span', { class: 'k' }, 'Areal density'), el('span', {}, `${los.areal.toFixed(0)} kg/m²  (≈ ${los.rhaMassEq.toFixed(0)} mm RHA by mass)`)),
        el('div', { class: 'note' }, 'Rotate the projectile about Y (R, Y) to set pitch, or rotate the plate about Y for slope.'),
        el('div', { class: 'btns' }, W.btn('Aim at armour', () => { AP.placeProjectile(obj, true); AP.commit('Aim'); UI.refresh(); })),
      ]));
    }
    return out;
  };

  // Shell editor (also used in the Shell Designer workspace)
  UI.shellPanels = function (obj) {
    const out = [];
    const fuseRows = [W.row('Fuse', selF(obj.fuse, 'type', [['none', 'None (inert)'], ['impact', 'Impact']]))];
    if (obj.fuse.type !== 'none') {
      fuseRows.push(W.row('Initiation', selF(obj.fuse, 'init', [['base', 'Base (rear of charge)'], ['nose', 'Nose (front of charge)']])));
      fuseRows.push(W.row('Delay', numF(obj.fuse, 'delay', { step: 1, prec: 1, min: 0, unit: 'µs' })));
    }
    const hasLiner = obj.parts.some((p) => p.liner);
    out.push(W.panel('Shell', [
      W.row('Name', W.text(obj.name, (v) => { obj.name = v; AP.commit('Rename', false); UI.refresh(); })),
      W.row('Velocity', numF(obj, 'velocity', { step: 10, prec: 0, min: 0, max: 12000, unit: 'm/s' })),
      ...fuseRows,
      ...(hasLiner ? UI.jetRows(obj) : []),
      el('div', { class: 'btns' },
        W.btn('✎ Open in Shell Designer', () => UI.setWorkspace('designer'), st().workspace === 'designer' ? 'hidden' : ''),
        W.btn('★ Save to library', () => AP.designer.saveToLibrary())),
    ], { key: 'shell' }));

    // parts list
    const list = el('div', { class: 'plist' });
    obj.parts.slice().reverse().forEach((p) => {
      const i = obj.parts.indexOf(p);
      const item = el('div', { class: 'pitem' + (st().editPart === p.id ? ' sel' : '') },
        el('span', { class: 'swatch', style: { background: p.material === 'void' ? 'repeating-linear-gradient(45deg,#555 0 2px,transparent 2px 4px)' : AP.matColor(p.material) } }),
        el('span', { class: 'nm' }, p.name),
        el('span', { class: 'tag' }, (p.hollow ? 'hollow ' : '') + p.shape + (p.liner ? ' · liner' : '')),
        el('button', { class: 'mini', title: 'Move up (draw over more parts)', onclick: (e) => { e.stopPropagation(); if (i < obj.parts.length - 1) { [obj.parts[i], obj.parts[i + 1]] = [obj.parts[i + 1], obj.parts[i]]; AP.commit('Reorder'); UI.refresh(); } } }, '▲'),
        el('button', { class: 'mini', title: 'Move down', onclick: (e) => { e.stopPropagation(); if (i > 0) { [obj.parts[i], obj.parts[i - 1]] = [obj.parts[i - 1], obj.parts[i]]; AP.commit('Reorder'); UI.refresh(); } } }, '▼'),
        el('button', { class: 'mini', title: 'Duplicate', onclick: (e) => { e.stopPropagation(); const c = Object.assign(JSON.parse(JSON.stringify(p)), { id: AP.uid(), name: p.name + ' copy' }); obj.parts.splice(i + 1, 0, c); st().editPart = c.id; AP.commit('Duplicate part'); UI.refresh(); } }, '⧉'),
        el('button', { class: 'mini', title: 'Delete', onclick: (e) => { e.stopPropagation(); obj.parts.splice(i, 1); if (st().editPart === p.id) st().editPart = null; AP.commit('Delete part'); UI.refresh(); } }, '✕'));
      item.addEventListener('click', () => { st().editPart = p.id; UI.refresh(); });
      list.append(item);
    });
    const addBtn = W.btn('＋ Add part ▾', (e) => { const r = e.target.getBoundingClientRect(); W.menu(r.left, r.bottom + 2, Object.entries(AP.PART_TEMPLATES).map(([k, t]) => ({ label: t.label, action: () => AP.designer.addPart(k, null) }))); });
    out.push(W.panel('Parts', [
      el('div', { class: 'note' }, 'Top of the list wins where parts overlap. A hollow part\'s fill fills its inside; "Void" cuts material away.'),
      list,
      el('div', { class: 'btns' }, addBtn),
    ], { key: 'parts' }));

    const p = obj.parts.find((q) => q.id === st().editPart);
    if (p) out.push(W.panel('Part: ' + p.name, UI.partRows(obj, p), { key: 'part' }));
    return out;
  };

  UI.jetRows = function (obj) {
    obj.jet = Object.assign({ scale: 1, massK: 1 }, obj.jet || {});
    const est = AP.perEstimate(obj);
    const rows = [
      W.row('Jet drive ×', numF(obj.jet, 'scale', { step: 0.01, prec: 2, min: 0.3, max: 2.5, title: 'Multiplies the PER collapse velocity V0 (explosive quality, confinement)' })),
      W.row('Jet mass ×', numF(obj.jet, 'massK', { step: 0.01, prec: 2, min: 0.2, max: 4, title: 'Multiplies the PER jet mass fraction sin²(β/2)' })),
    ];
    if (est && !est.error) rows.push(el('div', { class: 'kv', style: { margin: '2px 0 4px' } },
      el('span', { class: 'k' }, 'Cone angle'), el('span', {}, `${est.angle.toFixed(0)}°`),
      el('span', { class: 'k' }, 'Jet tip → tail'), el('span', {}, `${(est.tip * 1000).toFixed(0)} → ${(est.tail * 1000).toFixed(0)} m/s`),
      el('span', { class: 'k' }, 'Slug'), el('span', {}, `${(est.slug * 1000).toFixed(0)} m/s`),
      el('span', { class: 'k' }, 'Jet mass'), el('span', {}, `${(est.fj * 100).toFixed(0)} % of liner`),
      el('span', { class: 'k' }, 'Standoff'), el('span', {}, `${est.standoff.toFixed(0)} mm (${est.standoffCD.toFixed(1)} CD)`),
      el('span', { class: 'k' }, 'Est. vs RHA'), el('span', {}, `≈ ${est.penRHA.toFixed(0)} mm (${(est.penRHA / est.cd).toFixed(1)} CD)`)));
    else if (est && est.error) rows.push(el('div', { class: 'note' }, est.error));
    return rows;
  };

  UI.partRows = function (obj, p) {
    const rows = [
      W.row('Name', W.text(p.name, (v) => { p.name = v; AP.commit('Rename', false); UI.refresh(); })),
      W.row('Shape', selF(p, 'shape', [['cylinder', 'Cylinder / tube'], ['cone', 'Cone / frustum'], ['ogive', 'Tangent ogive'], ['fins', 'Fins']], { after: (v) => { if (v === 'cylinder') p.r1 = p.r0; if (v === 'fins' && !p.span) p.span = 15; } })),
      W.row('Material', selF(p, 'material', AP.matOptions([['void', 'Void (cut-out)']]), { after: () => { p.density = null; } })),
      W.row('Start X', numF(p, 'x', { step: 1, prec: 1, unit: 'mm' })),
      W.row('Length', numF(p, 'length', { step: 1, prec: 1, min: 0.5, unit: 'mm' })),
    ];
    if (p.shape === 'fins') {
      rows.push(W.row('Count', numF(p, 'count', { step: 0.2, prec: 0, min: 1, max: 12, after: () => { p.count = Math.round(p.count); } })));
      rows.push(W.row('Root radius', numF(p, 'rootR', { step: 0.5, prec: 1, min: 0, unit: 'mm' })));
      rows.push(W.row('Span', numF(p, 'span', { step: 0.5, prec: 1, min: 0.5, unit: 'mm' })));
      rows.push(W.row('Thickness', numF(p, 'thick', { step: 0.1, prec: 1, min: 0.2, unit: 'mm' })));
      rows.push(W.row('Roll angle', numF(p, 'angle', { step: 1, prec: 0, unit: '°' })));
    } else {
      if (p.shape === 'cylinder') rows.push(W.row('Radius', numF(p, 'r0', { step: 0.5, prec: 1, min: 0, unit: 'mm', after: (v) => { p.r1 = v; } })));
      else if (p.shape === 'cone') rows.push(W.row('Radius rear / front', numF(p, 'r0', { label: 'R', step: 0.5, prec: 1, min: 0, unit: 'mm' }), numF(p, 'r1', { label: 'F', step: 0.5, prec: 1, min: 0, unit: 'mm' })));
      else rows.push(W.row('Base radius', numF(p, 'r0', { step: 0.5, prec: 1, min: 0.1, unit: 'mm' })));
      rows.push(W.row('', chkF('Hollow (shell / tube)', p, 'hollow')));
      if (p.hollow) {
        rows.push(W.row('Wall', numF(p, 'wall', { step: 0.1, prec: 1, min: 0.2, unit: 'mm' })));
        rows.push(W.row('Filling', matSel(p, 'fill', [['none', 'None (leave as is)'], ['void', 'Void (empty)']])));
        rows.push(W.row('', chkF('Shaped-charge liner', p, 'liner')));
      }
    }
    rows.push(W.row('Density', W.num({
      value: p.density || (AP.MATERIALS[p.material] ? AP.MATERIALS[p.material].rho : 0), step: 0.05, prec: 2, min: 0.01, unit: 'g/cm³',
      onInput: (v) => { p.density = v; UI.live(); }, onChange: (v) => { p.density = v; AP.commit('Density'); UI.refresh(); },
    }), p.density ? W.btn('↺', () => { p.density = null; AP.commit('Density'); UI.refresh(); }, 'small', 'Reset to material density') : null));
    return rows;
  };

  UI.armourPanels = function (obj) {
    const out = [];
    out.push(W.panel('Armour', [
      W.row('Name', W.text(obj.name, (v) => { obj.name = v; AP.commit('Rename', false); UI.refresh(); })),
      W.row('Body material', matSel(obj, 'material')),
      W.row('Size', ...[0, 1, 2].map((i) => numF(obj, 'size', { idx: i, label: 'XYZ'[i], step: 1, prec: 1, min: 0.5, unit: 'mm', undo: 'Resize' }))),
      W.row('', chkF('Clamp edges (fixed boundary)', obj, 'fixedEdges')),
      el('div', { class: 'kv' }, el('span', { class: 'k' }, 'Mass'), el('span', {}, `${(obj.size[0] * obj.size[1] * obj.size[2] * AP.boxMeanDensity(obj) * 1e-6).toFixed(2)} kg`)),
    ]));
    const s = st();
    const rows = [el('div', { class: 'note' }, s.mode === 'edit' ? 'Click faces in the viewport to select them (Shift = add). Selected faces are highlighted.' : 'Tip: Tab into Edit Mode and click faces in the viewport to pick them.')];
    obj.faces.forEach((f, i) => {
      const sel = s.mode === 'edit' && s.active === obj.id && s.editFaces.includes(i);
      const row = el('div', { class: 'row', style: sel ? { background: '#4a3a20', borderRadius: '3px' } : null },
        el('span', { class: 'lbl', style: { width: '28%', cursor: 'default' }, onclick: () => { s.mode = 'edit'; s.editFaces = [i]; UI.refresh(); } }, AP.FACE_NAMES[i]),
        el('div', { class: 'ctl' },
          W.select(f.mat || '', AP.matOptions([['', '— body material —']]), (v) => { f.mat = v || null; AP.commit('Face material'); UI.refresh(); }),
          f.mat ? numF(f, 't', { step: 0.5, prec: 1, min: 0.1, unit: 'mm', title: 'Layer thickness' }) : null));
      rows.push(row);
    });
    if (s.mode === 'edit' && s.editFaces.length > 1) {
      rows.push(W.row('Set selected', W.select('', AP.matOptions([['', 'Assign material…'], ['__clear', '— body material —']]), (v) => { s.editFaces.forEach((i) => { obj.faces[i].mat = v === '__clear' ? null : v || obj.faces[i].mat; }); AP.commit('Face material'); UI.refresh(); })));
    }
    out.push(W.panel('Face layers', rows, { key: 'faces' }));
    return out;
  };

  UI.simPanels = function () {
    const S = st().scene.settings;
    const h = AP.estimateSpacing(st().scene);
    const sim = AP.app.sim;
    return [
      W.panel('Resolution', [
        W.row('', chkF('Automatic spacing', S, 'autoH')),
        S.autoH ? W.row('Particle budget', numF(S, 'budget', { step: 500, prec: 0, min: 2000, max: 400000 })) : W.row('Spacing h', numF(S, 'h', { step: 0.05, prec: 2, min: 0.25, max: 40, unit: 'mm' })),
        el('div', { class: 'kv' }, el('span', { class: 'k' }, 'Spacing'), el('span', {}, `${h.toFixed(2)} mm`), el('span', { class: 'k' }, 'Built'), el('span', {}, sim ? `${sim.n.toLocaleString()} particles · ${sim.nb.toLocaleString()} bonds` : 'not built')),
        W.row('', chkF('Half model (mirror symmetry at Y = 0)', S, 'half')),
        el('div', { class: 'note' }, 'The half model simulates only Y > 0 with a mirror plane, doubling resolution for the same cost. Keep objects centred on Y = 0 and rotate them only about Y.'),
      ]),
      W.panel('Time', [
        W.row('End time', numF(S, 'endTime', { step: 5, prec: 0, min: 5, max: 20000, unit: 'µs', invalidate: false })),
        W.row('Safety factor', numF(S, 'safety', { step: 0.01, prec: 2, min: 0.1, max: 1 })),
        el('div', { class: 'note' }, sim ? `Time step ≈ ${(sim.dt * 1000).toFixed(1)} ns · ${sim.stepMs.toFixed(1)} ms per step` : 'Time step is chosen automatically from the stiffest material and the fastest particle.'),
      ]),
      W.panel('Physics', [
        W.row('Strength scale', numF(S, 'strengthScale', { step: 0.01, prec: 2, min: 0.1, max: 5, title: 'Multiplies every material yield strength' })),
        W.row('Bond damping', numF(S, 'bondDamping', { step: 0.005, prec: 3, min: 0, max: 1 })),
        W.row('Contact damping', numF(S, 'contactDamping', { step: 0.01, prec: 2, min: 0, max: 2 })),
        W.row('HEAT jet', selF(S, 'jetModel', [['assisted', 'PER theory (conical collapse → jet + slug)'], ['physical', 'Physical (gas-driven collapse)']])),
        el('div', { class: 'note' }, 'PER: each liner element is driven inward at its Gurney velocity (set by how much explosive is behind it), collapses conically onto the axis and splits into a fast jet and a slow slug. Physical lets the explosive gas collapse the liner on its own (needs very high resolution).'),
      ]),
    ];
  };

  UI.materialPanels = function () {
    const out = [el('div', { class: 'note', style: { padding: '2px 4px 6px' } }, 'Edit material constants. Changes are saved with the scene and reset the simulation.')];
    for (const [g, label] of AP.GROUPS) {
      const items = Object.values(AP.MATERIALS).filter((m) => m.group === g);
      const rows = [];
      for (const m of items) {
        const nf = (label, key, o) => W.row(label, W.num(Object.assign({ value: m[key], onChange: (v) => setMat(m, key, v) }, o)));
        const fields = [
          W.row('Behaviour', W.select(m.model, Object.entries(AP.MODEL_LABELS).filter(([k]) => k !== 'explosive' || m.he).map(([k, l]) => [k, l]), (v) => setMat(m, 'model', v))),
          W.row('Density', W.num({ value: m.rho, step: 0.05, prec: 2, min: 0.05, unit: 'g/cm³', onChange: (v) => setMat(m, 'rho', v) })),
          W.row("Young's E", W.num({ value: m.E, step: 1, prec: 1, min: 0.01, unit: 'GPa', onChange: (v) => setMat(m, 'E', v) })),
          W.row('Bulk K', W.num({ value: m.K, step: 1, prec: 1, min: 0.1, unit: 'GPa', onChange: (v) => setMat(m, 'K', v) })),
          W.row('Yield', W.num({ value: m.sy, step: 0.01, prec: 2, min: 0.001, unit: 'GPa', onChange: (v) => setMat(m, 'sy', v) })),
          W.row('Failure strain', W.num({ value: m.ef, step: 0.001, prec: 4, min: 0.0005, onChange: (v) => setMat(m, 'ef', v) })),
          W.row('Crush strain', W.num({ value: m.ec, step: 0.001, prec: 3, min: 0, title: '0 = never fails in compression', onChange: (v) => setMat(m, 'ec', v) })),
          W.row('Melting', W.num({ value: m.Tm, step: 10, prec: 0, min: 300, unit: 'K', onChange: (v) => setMat(m, 'Tm', v) })),
        ];
        if (m.model === 'metal') {
          fields.push(nf('Hardening B/A', 'hB', { step: 0.05, prec: 2, min: 0, title: 'Johnson–Cook strain hardening, B relative to the yield A' }));
          fields.push(nf('Hardening n', 'hn', { step: 0.01, prec: 2, min: 0.01, max: 1.5 }));
          fields.push(nf('Rate sens. C', 'C', { step: 0.001, prec: 3, min: 0, title: 'Johnson–Cook strain-rate coefficient' }));
          fields.push(nf('Thermal m', 'softExp', { step: 0.05, prec: 2, min: 0.1, title: 'Thermal softening exponent (lower = softens earlier)' }));
        } else if (m.model === 'polymer' || m.model === 'fibre') {
          fields.push(nf('Recovery', 'recover', { step: 0.01, prec: 2, min: 0, max: 1, title: 'Fraction of inelastic stretch that springs back (1 = fully elastic)' }));
          fields.push(nf('Relax time', 'tau', { step: 1, prec: 0, min: 0.1, unit: 'µs', title: 'How quickly the recoverable part springs back' }));
          fields.push(nf('Rate stiffening', 'C', { step: 0.005, prec: 3, min: 0, title: 'Stiffness and strength gain per ln(strain-rate)' }));
          fields.push(nf('Compression factor', 'comp', { step: 0.05, prec: 2, min: 0.02, title: 'Yield in compression ÷ yield in tension' }));
          if (m.model === 'polymer') fields.push(nf('Stretch stiffening', 'beta', { step: 0.05, prec: 2, min: 0, title: 'Chain-locking: stiffness × (1 + β·strain²)' }));
        }
        if (m.he) {
          fields.push(W.row('Det. velocity', W.num({ value: m.D, step: 0.05, prec: 2, min: 1, unit: 'km/s', onChange: (v) => setMat(m, 'D', v) })));
          fields.push(W.row('CJ pressure', W.num({ value: m.Pcj, step: 0.5, prec: 1, min: 1, unit: 'GPa', onChange: (v) => setMat(m, 'Pcj', v) })));
          fields.push(W.row('Shock init.', W.num({ value: m.Pinit, step: 0.1, prec: 1, min: 0.1, unit: 'GPa', onChange: (v) => setMat(m, 'Pinit', v) })));
        }
        rows.push(W.panel(m.name, fields, { collapsed: true, key: 'mat-' + m.id, extra: el('span', { class: 'swatch', style: { marginLeft: 'auto', background: m.color } }) }));
      }
      out.push(W.panel(label, rows, { key: 'mg-' + g }));
    }
    out.push(el('div', { class: 'btns' }, W.btn('Reset all materials', () => W.confirm('Reset materials', 'Restore every material to its default constants?', 'Reset', () => { st().scene.matOverrides = {}; AP.applyMaterialOverrides(st().scene); AP.commit('Reset materials'); UI.refresh(); }))));
    return out;
  };
  function setMat(m, k, v) {
    const s = st().scene;
    s.matOverrides = s.matOverrides || {};
    (s.matOverrides[m.id] = s.matOverrides[m.id] || {})[k] = v;
    m[k] = v;
    AP.commit('Material');
    UI.refresh();
  }

  UI.resultPanels = function () {
    const out = [];
    const sim = AP.app.sim;
    if (!sim) { out.push(el('div', { class: 'note', style: { padding: '10px' } }, 'Run the simulation (Space) to see results.')); return out; }
    const res = AP.app.lastResults || [];
    for (const r of res) {
      const los = r.los || {};
      out.push(W.panel(r.name, [
        el('div', { class: 'big-result ' + (r.perforated || r.spall > 0.02 ? 'bad' : 'ok') }, r.perforated ? 'Perforated' : r.spall > 0.02 ? `Rear spall — ${r.spall.toFixed(2)} kg scab` : los.first !== null && los.first !== undefined ? `Penetration ${r.depth.toFixed(1)} mm` : 'No armour on line of fire'),
        el('div', { class: 'kv' },
          el('span', { class: 'k' }, 'Depth'), el('span', {}, `${r.depth.toFixed(1)} mm of ${(los.los || 0).toFixed(1)} mm LOS`),
          el('span', { class: 'k' }, 'Residual v'), el('span', {}, r.residual !== null ? `${(r.residual * 1000).toFixed(0)} m/s (${r.massBeyond.toFixed(3)} kg behind armour)` : '—'),
          el('span', { class: 'k' }, 'Intact core'), el('span', {}, `${(100 * r.massIntact).toFixed(1)} % at ${(r.vIntact * 1000).toFixed(0)} m/s`),
          el('span', { class: 'k' }, 'Spall / plug'), el('span', {}, `${r.spall.toFixed(3)} kg ejected`),
          el('span', { class: 'k' }, 'Kinetic energy'), el('span', {}, `${(r.ke / 1e6).toFixed(3)} MJ`),
          r.jetTip > 0 ? el('span', { class: 'k' }, 'Jet tip') : null, r.jetTip > 0 ? el('span', {}, `${(r.jetTip * 1000).toFixed(0)} m/s`) : null,
          el('span', { class: 'k' }, 'Explosive'), el('span', {}, r.triggered ? `initiated at ${r.tInit.toFixed(1)} µs` : '—')),
      ], { key: 'res-' + r.name }));
    }
    const cv = el('canvas', { width: 600, height: 340, style: { width: '100%', height: '170px', background: '#222', borderRadius: '3px' } });
    out.push(W.panel('History', [cv, el('div', { class: 'note' }, 'Blue: penetration depth (mm) · Orange: intact-core velocity (m/s) · Green: residual velocity.')]));
    requestAnimationFrame(() => UI.drawChart(cv));
    let maxT = 0, broken = 0, alive = 0;
    for (let i = 0; i < sim.n; i++) { if (sim.temp[i] > maxT) maxT = sim.temp[i]; broken += sim.nbBroken[i]; alive += sim.alive[i]; }
    out.push(W.panel('Statistics', [el('div', { class: 'kv' },
      el('span', { class: 'k' }, 'Time'), el('span', {}, `${sim.t.toFixed(2)} µs (${sim.steps.toLocaleString()} steps)`),
      el('span', { class: 'k' }, 'Particles'), el('span', {}, `${alive.toLocaleString()} / ${sim.n.toLocaleString()} in domain`),
      el('span', { class: 'k' }, 'Bonds broken'), el('span', {}, `${(broken / 2).toLocaleString()} of ${sim.nb.toLocaleString()}`),
      el('span', { class: 'k' }, 'Gas particles'), el('span', {}, sim.gasCount.toLocaleString()),
      el('span', { class: 'k' }, 'Spall cracks'), el('span', {}, `${sim.spallCount.toLocaleString()} bonds`),
      el('span', { class: 'k' }, 'Peak temp.'), el('span', {}, `${maxT.toFixed(0)} K`))]));
    if (sim.events.length) out.push(W.panel('Events', sim.events.map((e) => el('div', { class: 'note' }, `${e.t.toFixed(1)} µs — ${e.msg}`))));
    return out;
  };
  UI.drawChart = function (cv) {
    const g = cv.getContext('2d'), H = AP.app.history;
    const w = cv.width, h = cv.height, pad = 34;
    g.clearRect(0, 0, w, h);
    if (!H.length) return;
    const T = Math.max(1, H[H.length - 1].t);
    let maxD = 1, maxV = 0.1;
    for (const s of H) for (const r of s.r) { maxD = Math.max(maxD, r.depth); maxV = Math.max(maxV, r.vIntact, r.residual || 0); }
    g.strokeStyle = '#444'; g.lineWidth = 1; g.strokeRect(pad, 8, w - pad - 8, h - pad - 8);
    g.fillStyle = '#999'; g.font = '18px system-ui';
    g.fillText(`${T.toFixed(0)} µs`, w - 80, h - 8); g.fillText('0', pad - 4, h - 8);
    g.fillStyle = '#7fb2ff'; g.fillText(`${maxD.toFixed(0)} mm`, 2, 24);
    g.fillStyle = '#ffae5c'; g.fillText(`${(maxV * 1000).toFixed(0)} m/s`, w - 140, 26);
    const X = (t) => pad + (t / T) * (w - pad - 8), Y = (v, m) => h - pad - (v / m) * (h - pad - 16);
    const line = (col, f, m) => { g.strokeStyle = col; g.lineWidth = 2.5; g.beginPath(); let first = true; for (const s of H) { const r = s.r[0]; if (!r) continue; const v = f(r); if (v === null) { first = true; continue; } const x = X(s.t), y = Y(v, m); first ? g.moveTo(x, y) : g.lineTo(x, y); first = false; } g.stroke(); };
    line('#7fb2ff', (r) => r.depth, maxD);
    line('#ffae5c', (r) => r.vIntact, maxV);
    line('#7fd17f', (r) => r.residual, maxV);
  };

  // ── N sidebar ────────────────────────────────────────────────────────
  UI.renderSidebarN = function () {
    const sb = $('sidebarN');
    if (sb.classList.contains('hidden')) return;
    sb.innerHTML = '';
    const obj = AP.activeObj();
    if (!obj) { sb.append(el('div', { class: 'note' }, 'No active object')); return; }
    sb.append(W.panel('Item · ' + obj.name, UI.transformRows(obj), { key: 'nItem' }));
    const v = AP.app.vp.cam;
    sb.append(W.panel('View', [el('div', { class: 'kv' },
      el('span', { class: 'k' }, 'Projection'), el('span', {}, v.ortho ? 'Orthographic' : 'Perspective'),
      el('span', { class: 'k' }, 'Distance'), el('span', {}, `${v.dist.toFixed(0)} mm`),
      el('span', { class: 'k' }, 'Pivot'), el('span', {}, v.target.toArray().map((x) => x.toFixed(0)).join(', ')))], { key: 'nView', collapsed: true }));
  };

  // ── legend ───────────────────────────────────────────────────────────
  UI.renderLegend = function () {
    const lg = $('legend'); lg.innerHTML = '';
    if (!AP.app.showParticles || !AP.app.sim) return;
    const mode = st().view.colorMode, sim = AP.app.sim;
    if (mode === 'material') {
      sim.matList.forEach((m) => lg.append(el('div', { class: 'leg-row' }, el('span', { class: 'leg-sw', style: { background: m.color } }), `${m.name}`, el('span', { class: 'note' }, `${m.rho} g/cm³`))));
      if (sim.heAll.length) lg.append(el('div', { class: 'leg-row' }, el('span', { class: 'leg-sw', style: { background: '#ffcc55' } }), 'Detonation products (gas)'));
    } else if (mode === 'body') {
      sim.bodies.forEach((b, i) => lg.append(el('div', { class: 'leg-row' }, el('span', { class: 'leg-sw', style: { background: AP.bodyColor(i) } }), b.name)));
    } else if (mode === 'state') {
      [['#8fa3b8', 'Intact solid'], ['#c66', 'Fractured (no bonds)'], ['#ffcc55', 'Detonation gas'], ['#ff8a3d', 'Jet / liner flow']].forEach(([c, n]) => lg.append(el('div', { class: 'leg-row' }, el('span', { class: 'leg-sw', style: { background: c } }), n)));
    } else {
      const sc = AP.colorScales[mode];
      lg.append(el('div', {}, sc.title));
      lg.append(el('div', { class: 'leg-bar', style: { background: sc.css } }));
      lg.append(el('div', { class: 'leg-scale' }, el('span', {}, sc.lo), el('span', {}, sc.hi)));
    }
  };

  // ── timeline ─────────────────────────────────────────────────────────
  UI.renderTimeline = function () {
    const tl = $('timeline'); tl.innerHTML = '';
    const app = AP.app;
    const bar = el('div', { class: 'tl-bar' },
      el('button', { class: 'tl-btn', title: 'Jump to start (Shift+←)', onclick: () => app.jumpStart() }, '⏮'),
      el('button', { class: 'tl-btn', title: 'Previous cached frame (←)', onclick: () => app.stepFrame(-1) }, '◂'),
      el('button', { class: 'tl-btn' + (app.playing ? ' on' : ''), id: 'tlPlay', title: 'Play / pause (Space)', onclick: () => app.togglePlay() }, app.playing ? '⏸' : '▶'),
      el('button', { class: 'tl-btn', title: 'Next frame / step (→)', onclick: () => app.stepFrame(1) }, '▸'),
      el('span', { class: 'tl-time', id: 'tlTime' }, ''),
      el('span', { class: 'hdr-label' }, 'End'),
      el('div', { style: { width: '100px' } }, numF(st().scene.settings, 'endTime', { step: 5, prec: 0, min: 5, max: 20000, unit: 'µs', invalidate: false })),
      el('span', { class: 'hdr-label' }, 'Speed'),
      W.select(String(app.speedCap), [['0', 'Max'], ['50', '50 µs/s'], ['20', '20 µs/s'], ['5', '5 µs/s'], ['1', '1 µs/s']], (v) => { app.speedCap = +v; }, 'hdr-select'),
      el('div', { class: 'spacer' }),
      el('span', { class: 'note', id: 'tlInfo' }, ''),
      W.btn('Rebuild particles', () => app.rebuild(true), 'small'));
    tl.append(bar);
    const cv = el('canvas', { id: 'tlTrack' });
    tl.append(cv);
    let drag = false;
    const seek = (e) => { const r = cv.getBoundingClientRect(); const T = st().scene.settings.endTime; app.seek(((e.clientX - r.left - 10) / (r.width - 20)) * T); };
    cv.addEventListener('pointerdown', (e) => { drag = true; cv.setPointerCapture(e.pointerId); seek(e); });
    cv.addEventListener('pointermove', (e) => { if (drag) seek(e); });
    cv.addEventListener('pointerup', () => { drag = false; });
    UI.drawTimeline();
  };
  UI.drawTimeline = function () {
    const cv = $('tlTrack'); if (!cv) return;
    const app = AP.app;
    const dpr = Math.min(2, window.devicePixelRatio || 1), w = cv.clientWidth, h = cv.clientHeight;
    if (cv.width !== w * dpr) { cv.width = w * dpr; cv.height = h * dpr; }
    const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#2a2a2a'; g.fillRect(0, 0, w, h);
    const T = st().scene.settings.endTime, X = (t) => 10 + (t / T) * (w - 20);
    // computed region
    const tc = app.sim ? app.sim.t : 0;
    g.fillStyle = '#3a4a63'; g.fillRect(X(0), h - 8, Math.max(0, X(Math.min(tc, T)) - X(0)), 5);
    // ticks
    const steps = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000];
    const step = steps.find((s) => (s / T) * (w - 20) > 40) || 10000;
    g.font = '10px system-ui'; g.textAlign = 'center';
    for (let t = 0; t <= T + 1e-9; t += step) {
      const x = Math.round(X(t)) + 0.5;
      g.strokeStyle = '#444'; g.beginPath(); g.moveTo(x, 14); g.lineTo(x, h - 10); g.stroke();
      g.fillStyle = '#888'; g.fillText(t + ' µs', x, 11);
    }
    // event markers
    if (app.sim) for (const e of app.sim.events) { const x = X(e.t); g.fillStyle = '#ffb340'; g.beginPath(); g.moveTo(x, h - 10); g.lineTo(x - 4, h - 2); g.lineTo(x + 4, h - 2); g.fill(); }
    // playhead
    const x = X(app.displayTime);
    g.strokeStyle = '#4772b3'; g.lineWidth = 2; g.beginPath(); g.moveTo(x, 14); g.lineTo(x, h); g.stroke(); g.lineWidth = 1;
    g.fillStyle = '#4772b3'; g.fillRect(x - 22, 14, 44, 14);
    g.fillStyle = '#fff'; g.fillText(app.displayTime.toFixed(1), x, 25);
    const tt = $('tlTime'); if (tt) tt.textContent = `t = ${app.displayTime.toFixed(2)} / ${T} µs`;
    const info = $('tlInfo');
    if (info) info.textContent = app.sim ? `${app.cache.frames.length} cached frames · ${(app.cache.bytes / 1048576).toFixed(0)} MB` : 'Press Space to build particles and run';
    const pb = $('tlPlay'); if (pb) { pb.textContent = app.playing ? '⏸' : '▶'; pb.classList.toggle('on', app.playing); }
  };

  // ── status bar ───────────────────────────────────────────────────────
  UI.renderStatus = function () {
    const sb = $('statusbar'); sb.innerHTML = '';
    const k = (s) => el('kbd', {}, s);
    const s = st();
    let hints;
    if (AP.ops.modal) hints = [[k('LMB') , ' / ', k('↵'), ' confirm'], [k('RMB'), ' / ', k('Esc'), ' cancel'], [k('X'), k('Y'), k('Z'), ' axis'], [k('⇧'), '+axis plane'], [k('Ctrl'), ' snap'], ['type a value']];
    else if (s.workspace === 'designer') hints = [['click/drag parts'], [k('⇧A'), ' add part'], [k('X'), ' delete'], [k('⇧D'), ' duplicate'], [k('↑↓'), ' reorder'], [k('Home'), ' frame'], [k('⌘Z'), ' undo']];
    else hints = [[k('MMB'), ' / ', k('⌥LMB'), ' orbit'], [k('⇧MMB'), ' pan'], ['wheel zoom'], [k('G'), k('R'), k('S'), ' move/rotate/scale'], [k('⇧A'), ' add'], [k('Tab'), ' edit mode'], [k('Space'), ' play'], [k('⌥Z'), ' section'], [k('F1'), ' help']];
    for (const h of hints) sb.append(el('span', {}, ...h));
    sb.append(el('span', { class: 'st-right' }, s.mode === 'edit' ? 'Edit Mode' : 'Object Mode'));
  };

  // ── dialogs ──────────────────────────────────────────────────────────
  UI.prefsDialog = function () {
    const P = AP.prefs;
    const save = () => AP.savePrefs();
    W.dialog('Preferences', el('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px', minWidth: '360px' } },
      W.row('Scroll wheel', W.select(P.wheel, [['auto', 'Auto (mouse zooms, trackpad orbits)'], ['zoom', 'Always zoom'], ['orbit', 'Two-finger scroll orbits']], (v) => { P.wheel = v; save(); })),
      W.row('', W.check('Emulate 3-button mouse (Alt + LMB)', P.emulate3, (v) => { P.emulate3 = v; save(); })),
      W.row('', W.check('Auto perspective (ortho in axis views)', P.autoPersp, (v) => { P.autoPersp = v; save(); })),
      W.row('', W.check('Emulate numpad (number row = views)', P.emulateNumpad, (v) => { P.emulateNumpad = v; save(); })),
      el('div', { class: 'note' }, 'Trackpad: pinch = zoom, two-finger drag = orbit, Shift + two-finger = pan, Ctrl + two-finger = zoom.')));
  };
  UI.helpDialog = function () {
    const rows = [
      ['Navigation'], ['MMB drag / Alt+LMB', 'Orbit'], ['Shift+MMB / Shift+Alt+LMB', 'Pan'], ['Wheel / Ctrl+MMB / pinch', 'Zoom'], ['Numpad 1 / 3 / 7 (or 1 3 7)', 'Front / right / top view (Ctrl = opposite)'], ['Numpad 5', 'Perspective / orthographic'], ['Numpad 2 4 6 8', 'Orbit in 15° steps'], ['Numpad . / Home', 'Frame selected / all'], ['Axis gizmo', 'Click an axis to align, drag to orbit'],
      ['Objects'], ['LMB / Shift+LMB', 'Select / extend selection'], ['A / Alt+A', 'Select all / none'], ['Shift+A', 'Add menu'], ['G / R / S', 'Grab, rotate, scale (then X/Y/Z, Shift+X …, type numbers, Ctrl snaps)'], ['Shift+D', 'Duplicate'], ['X / Delete', 'Delete'], ['H / Alt+H', 'Hide (excludes from sim) / unhide'], ['RMB', 'Context menu'], ['N / T', 'Sidebar / toolbar'], ['Tab', 'Edit mode: pick armour faces or shell parts'], ['Ctrl+Z / Ctrl+Shift+Z', 'Undo / redo'],
      ['Edit mode'], ['LMB on a box face', 'Select face (Shift adds) and set its layer material in ◆ properties'], ['G on a face', 'Move the face along its normal (resize)'], ['LMB on a shell part', 'Select part; G moves it along the axis, S scales it'],
      ['Simulation'], ['Space', 'Play / pause (builds particles first)'], ['Shift+← / ← / →', 'Jump to start / step frames'], ['Alt+Z', 'Section view'], ['Timeline', 'Click/drag to scrub through cached frames'],
      ['Shell Designer'], ['Palette', 'Click or drag a part onto the canvas'], ['Drag part / handles', 'Move / resize (Shift fine, Ctrl 5 mm)'], ['↑ ↓', 'Change part priority'], ['Shift+A, X, Shift+D', 'Add, delete, duplicate part'],
    ];
    const g = el('div', { class: 'help-grid' });
    for (const r of rows) {
      if (r.length === 1) g.append(el('h4', {}, r[0]));
      else g.append(el('span', { class: 'hk' }, el('span', { class: 'kbd' }, r[0])), el('span', {}, r[1]));
    }
    W.dialog('Controls & shortcuts', g);
  };
  UI.physicsDialog = function () {
    W.dialog('About the physics model', el('div', { class: 'note', style: { fontSize: '12px', lineHeight: '1.6', maxHeight: '60vh', overflowY: 'auto' } },
      el('p', {}, 'Every object is converted to particles on a cubic lattice (spacing h). Each particle carries mass, velocity, temperature and material. Neighbours within √3·h are joined by bonds.'),
      el('p', {}, 'Bonds have stiffness from Young\'s modulus and follow the material\'s behaviour model. Metals (Johnson–Cook-like) work-harden and rate-harden, heat up from plastic work and soften with heat (strongly in DU, which drives its self-sharpening); their deformation is permanent. Polymers are viscoelastic: stiffer at high rate and large stretch, stronger in compression, and part of their deformation springs back (rubber fully). Fibre laminates are strong in tension but kink in compression. Ceramics are brittle. Bonds break past the tensile failure strain, or the crush strain.'),
      el('p', {}, 'Particle mass is density × h³, so every metal carries its own density: a tungsten particle is 6× heavier than an aluminium one. Use the Density and Permanent-set colour modes to see it.'),
      el('p', {}, 'Any two particles closer than h repel through a stiff contact with damping and friction, scaled by the bulk modulus. This gives incompressible plastic flow, erosion, petalling, plugging and spall.'),
      el('p', {}, 'Shock waves and spall: every particle carries a mean stress computed from the forces on it (virial). Contact stiffens under strong compression (Hugoniot slope s), so shock fronts steepen. Pressure alone cannot make metal yield (only the deviatoric part of a bond stretch does), so when a compressive wave reflects from a free rear face as tension, that tension builds until it exceeds the spall strength and the material tears apart: a spall scab. Use the Pressure colour mode to watch the waves (blue = tension).'),
      el('p', {}, 'HESH: a thin case full of plastic explosive flattens against the plate, then a delayed base fuze fires it. The contact detonation drives a strong shock through the plate, and the reflected tension knocks a scab off the inside face without making a hole.'),
      el('p', {}, 'Explosives detonate from the fuse initiation point at their detonation velocity D (or when hit hard enough, which sets off ERA). Detonated particles become gas with SPH pressure P = Pcj·(φ/φ₀)³, which drives casing fragments, flyer plates and liners.'),
      el('p', {}, 'Units inside the solver: mm, µs, mg → km/s, kN, GPa, J. Explicit time integration with an automatic step limited by the stiffest material and by the fastest particle.'),
      el('p', {}, 'This is a qualitative, educational model. Use the strength scale and the material table to calibrate it against known results.')));
  };
})();
