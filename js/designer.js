// Shell Designer workspace: a 2D half-section editor for projectiles.
// The section is rasterised from the same geometry functions the particle builder uses, so what you see is
// exactly what gets simulated. Drag parts from the palette, drag handles to resize, drag a part to move it.
(function () {
  const AP = (window.AP = window.AP || {});
  const { el } = AP.W;

  const ICONS = {
    cylinder: '<rect x="2" y="5" width="16" height="10" fill="currentColor"/>',
    tube: '<rect x="2" y="4" width="16" height="12" fill="none" stroke="currentColor" stroke-width="2.4"/>',
    cone: '<path d="M2 4 L18 8.5 L18 11.5 L2 16Z" fill="currentColor"/>',
    ogive: '<path d="M2 4 Q14 4 18 10 Q14 16 2 16Z" fill="currentColor"/>',
    filling: '<rect x="2" y="4" width="16" height="12" fill="none" stroke="currentColor" stroke-width="1.5"/><rect x="5" y="7" width="10" height="6" fill="#e3b84a"/>',
    cap: '<path d="M2 4 Q12 4 15 10 Q12 16 2 16Z" fill="currentColor" opacity=".7"/>',
    windshield: '<path d="M2 5 Q12 5 18 10 Q12 15 2 15" fill="none" stroke="currentColor" stroke-width="1.6"/>',
    liner: '<path d="M18 3 L4 10 L18 17" fill="none" stroke="#d9824a" stroke-width="2.2"/>',
    fins: '<path d="M2 10 L18 10 M4 10 L4 3 L12 10 M4 10 L4 17 L12 10" fill="none" stroke="currentColor" stroke-width="1.6"/>',
    void: '<rect x="3" y="5" width="14" height="10" fill="none" stroke="currentColor" stroke-dasharray="2 2"/>',
    plasticHE: '<path d="M2 6 Q10 3 18 7 L18 13 Q10 17 2 14Z" fill="#f4d27a"/>',
  };
  const icon = (k) => el('span', { html: `<svg width="20" height="20" viewBox="0 0 20 20">${ICONS[k] || ''}</svg>` });

  class Designer {
    constructor() {
      this.wrap = document.getElementById('designerWrap');
      this.canvas = document.getElementById('dsCanvas');
      this.ctx = this.canvas.getContext('2d');
      this.view = { scale: 1.5, ox: 60, cy: 300, fitted: false };
      this.full = true; // draw full section (mirrored) rather than half
      this.raster = null; this.rasterSig = '';
      this.drag = null;
      this.buildPalette();
      this.bind();
      new ResizeObserver(() => this.resize()).observe(this.canvas.parentElement);
    }

    obj() {
      const a = AP.activeObj();
      if (a && a.type === 'projectile') return a;
      return AP.state.scene.objects.find((o) => o.type === 'projectile') || null;
    }
    part() { const o = this.obj(); return o ? o.parts.find((p) => p.id === AP.state.editPart) || null : null; }

    buildPalette() {
      const pal = document.getElementById('dsPalette');
      pal.innerHTML = '';
      pal.append(el('div', { class: 'pal-h' }, 'Add part (click or drag)'));
      for (const [k, t] of Object.entries(AP.PART_TEMPLATES)) {
        const b = el('button', { class: 'pal-btn', title: t.label }, icon(k), t.label.replace(/ \(.*\)/, ''));
        b.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          const ghost = el('div', { style: { position: 'fixed', pointerEvents: 'none', zIndex: 200, background: '#4772b3', padding: '3px 8px', borderRadius: '3px', left: e.clientX + 8 + 'px', top: e.clientY + 8 + 'px' } }, t.label);
          document.body.append(ghost);
          const mv = (ev) => { ghost.style.left = ev.clientX + 8 + 'px'; ghost.style.top = ev.clientY + 8 + 'px'; };
          const up = (ev) => {
            ghost.remove(); window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up);
            const r = this.canvas.getBoundingClientRect();
            const inside = ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom;
            const moved = Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) > 6;
            if (inside && moved) this.addPart(k, this.toWorld(ev.clientX - r.left, ev.clientY - r.top));
            else if (!moved) this.addPart(k, null);
          };
          window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
        });
        pal.append(b);
      }
      pal.append(el('div', { class: 'pal-h' }, 'Start from preset'));
      for (const [k, pr] of Object.entries(AP.PROJECTILE_PRESETS)) {
        pal.append(el('button', { class: 'pal-btn', title: pr.label, onclick: () => this.loadPreset(k) }, el('b', { style: { width: '52px' } }, k), el('span', { class: 'note' }, pr.velocity + ' m/s')));
      }
      const lib = AP.shellLibrary.list();
      pal.append(el('div', { class: 'pal-h' }, 'My shells' + (lib.length ? '' : ' (none saved yet)')));
      for (const d of lib) {
        pal.append(el('div', { style: { display: 'flex', gap: '2px' } },
          el('button', { class: 'pal-btn', style: { flex: 1, minWidth: 0, overflow: 'hidden' }, title: 'Load ' + d.name, onclick: () => this.loadDesign(d) }, '★ ' + d.name),
          el('button', { class: 'pal-btn', title: 'Delete from library', onclick: () => AP.W.confirm('Delete shell', `Remove "${d.name}" from your library?`, 'Delete', () => { AP.shellLibrary.remove(d.name); this.buildPalette(); }) }, '×')));
      }
    }

    header() {
      const h = document.getElementById('dsHeader');
      h.innerHTML = '';
      const o = this.obj();
      const projs = AP.state.scene.objects.filter((x) => x.type === 'projectile');
      h.append(el('span', { class: 'hdr-label' }, 'Shell'));
      if (projs.length) h.append(AP.W.select(o ? o.id : '', projs.map((p) => [p.id, p.name]), (id) => { AP.state.active = id; AP.state.selection = [id]; AP.state.editPart = null; AP.ui.refresh(); }, 'hdr-select'));
      h.append(el('div', { class: 'hdr-sep' }));
      h.append(el('div', { class: 'hdr-group' },
        el('button', { class: 'hdr-btn', onclick: () => this.newShell() }, '+ New shell'),
        el('button', { class: 'hdr-btn', onclick: () => this.saveToLibrary(), disabled: !o }, '★ Save to library'),
        el('button', { class: 'hdr-btn', onclick: () => this.exportShell(), disabled: !o }, 'Export…')));
      h.append(el('div', { class: 'hdr-sep' }));
      h.append(el('div', { class: 'hdr-group' },
        el('button', { class: 'hdr-btn' + (this.full ? ' on' : ''), onclick: () => { this.full = !this.full; this.header(); this.draw(); } }, 'Full section'),
        el('button', { class: 'hdr-btn', onclick: () => { this.fit(); this.draw(); } }, 'Frame (Home)')));
      h.append(el('div', { class: 'spacer' }));
      h.append(el('button', { class: 'hdr-btn', onclick: () => AP.ui.setWorkspace('layout') }, 'Test in Layout ▸'));
    }

    // ── actions ─────────────────────────────────────────────────────────
    ensureObj() {
      let o = this.obj();
      if (!o) { o = AP.makeProjectile('AP'); o.parts = []; o.name = 'Custom shell'; AP.state.scene.objects.push(o); AP.placeProjectile(o); }
      AP.state.active = o.id; if (!AP.state.selection.includes(o.id)) AP.state.selection = [o.id];
      return o;
    }
    addPart(kind, at) {
      const o = this.ensureObj();
      const b = AP.projectileBounds(o);
      const R = o.parts.length ? Math.max(5, b.R * (kind === 'fins' ? 0.3 : 1)) : 38;
      let x;
      if (at) x = Math.round(at.x);
      else if (!o.parts.length) x = 0;
      else if (['ogive', 'cone', 'cap', 'windshield'].includes(kind)) x = Math.round(b.x1);
      else if (kind === 'fins') x = Math.round(b.x0);
      else if (['filling', 'liner', 'void'].includes(kind)) x = Math.round(b.x0 + (b.x1 - b.x0) * 0.35);
      else x = Math.round(b.x1);
      const p = AP.PART_TEMPLATES[kind].make(x, R);
      if (kind === 'fins') { const rod = o.parts.find((q) => q.shape === 'cylinder'); if (rod) { p.rootR = rod.r0 * 0.9; p.span = rod.r0 * 2; } }
      if (at && kind !== 'fins' && at.r > 1) { const s = at.r / Math.max(1e-6, AP.partMaxRadius(p)); if (['filling', 'void'].includes(kind)) { p.r0 = p.r1 = Math.round(at.r); } else if (s < 0.95) { p.r0 *= s; p.r1 *= s; } }
      o.parts.push(p);
      AP.state.editPart = p.id;
      AP.commit('Add part');
      AP.ui.refresh();
    }
    loadPreset(k) {
      const o = this.ensureObj();
      const pr = AP.PROJECTILE_PRESETS[k];
      const apply = () => {
        o.parts = pr.parts(); o.velocity = pr.velocity; o.preset = k; o.name = k;
        o.fuse = Object.assign({ type: 'none', init: 'base', delay: 0 }, pr.fuse || {});
        o.jet = Object.assign({ vtip: 8.5, vtail: 1.5 }, pr.jet || {});
        AP.state.editPart = null; AP.placeProjectile(o);
        AP.commit('Load preset'); this.fit(); AP.ui.refresh();
      };
      if (o.parts.length) AP.W.confirm('Replace shell', `Replace the parts of "${o.name}" with the ${k} preset?`, 'Replace', apply); else apply();
    }
    loadDesign(d) {
      const o = this.ensureObj();
      const apply = () => {
        const n = AP.projectileFromDesign(d);
        Object.assign(o, { parts: n.parts, velocity: n.velocity, fuse: n.fuse, jet: n.jet, name: d.name });
        AP.state.editPart = null; AP.placeProjectile(o);
        AP.commit('Load shell'); this.fit(); AP.ui.refresh();
      };
      if (o.parts.length) AP.W.confirm('Replace shell', `Replace the parts of "${o.name}" with "${d.name}"?`, 'Replace', apply); else apply();
    }
    newShell() {
      const o = AP.makeProjectile('AP'); o.parts = []; o.name = 'Shell ' + (AP.state.scene.objects.filter((x) => x.type === 'projectile').length + 1);
      AP.state.scene.objects.push(o); AP.state.active = o.id; AP.state.selection = [o.id]; AP.state.editPart = null;
      AP.placeProjectile(o);
      AP.commit('New shell'); AP.ui.refresh();
    }
    saveToLibrary() {
      const o = this.obj(); if (!o) return;
      const inp = AP.W.text(o.name, () => {});
      AP.W.dialog('Save shell to library', el('div', {}, el('div', { class: 'note', style: { marginBottom: '6px' } }, 'Saved shells appear in the palette and in Add ▸ Projectile ▸ My shells. They are stored in this browser.'), inp), [
        { label: 'Cancel' },
        { label: 'Save', cls: 'primary', action: () => { const name = inp.value.trim() || o.name; if (AP.shellLibrary.save(o, name)) { o.name = name; AP.commit('Rename', false); AP.W.toast(`Saved "${name}" to library`); } else AP.W.toast('Could not save (browser storage unavailable)'); this.buildPalette(); AP.ui.refresh(); } },
      ]);
      setTimeout(() => { inp.focus(); inp.select(); }, 30);
    }
    exportShell() {
      const o = this.obj(); if (!o) return;
      const data = JSON.stringify({ name: o.name, velocity: o.velocity, fuse: o.fuse, jet: o.jet, parts: o.parts }, null, 1);
      AP.downloadText((o.name || 'shell').replace(/\W+/g, '_') + '.shell.json', data);
    }

    // ── coordinates ─────────────────────────────────────────────────────
    resize() {
      const r = this.canvas.parentElement.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      this.W = r.width; this.H = r.height; this.dpr = dpr;
      this.canvas.width = Math.max(1, r.width * dpr); this.canvas.height = Math.max(1, r.height * dpr);
      this.rasterSig = '';
      if (!this.view.fitted) this.fit();
      this.draw();
    }
    fit() {
      const o = this.obj();
      const b = o && o.parts.length ? AP.projectileBounds(o) : { x0: 0, x1: 300, R: 40 };
      const len = Math.max(20, b.x1 - b.x0), R = Math.max(5, b.R);
      const top = 175, bottom = 40; // leave room for the info box and the ruler
      const sx = (this.W - 120) / len, sy = (this.H - top - bottom) / (this.full ? 2 * R : R);
      const s = Math.max(0.05, Math.min(sx, sy, 12));
      this.view.scale = s;
      this.view.ox = (this.W - len * s) / 2 - b.x0 * s;
      this.view.cy = this.full ? top + (this.H - top - bottom) / 2 : this.H - bottom;
      this.view.fitted = this.W > 10;
      this.rasterSig = '';
    }
    toPx(x, r) { return [this.view.ox + x * this.view.scale, this.view.cy - r * this.view.scale]; }
    toWorld(px, py) { return { x: (px - this.view.ox) / this.view.scale, r: (this.view.cy - py) / this.view.scale }; }

    // ── interaction ─────────────────────────────────────────────────────
    handles() {
      const p = this.part(); if (!p) return [];
      const H = [];
      if (p.shape === 'fins') {
        H.push({ id: 'fx0', x: p.x, r: p.rootR + p.span, tip: 'Drag: fin start / span' });
        H.push({ id: 'fx1', x: p.x + p.length, r: p.rootR + p.span, tip: 'Drag: fin length / span' });
        H.push({ id: 'froot', x: p.x + p.length / 2, r: p.rootR, tip: 'Drag: root radius' });
      } else {
        H.push({ id: 'x0', x: p.x, r: AP.partRadius(p, 0), tip: 'Drag: rear edge / rear radius' });
        H.push({ id: 'x1', x: p.x + p.length, r: AP.partRadius(p, p.length), tip: 'Drag: length / front radius' });
        if (p.hollow) { const u = p.length * 0.5; H.push({ id: 'wall', x: p.x + u, r: Math.max(0, AP.partRadius(p, u) - p.wall), tip: 'Drag: wall thickness', round: true }); }
      }
      return H;
    }
    hitHandle(px, py) {
      for (const hd of this.handles()) {
        const [hx, hy] = this.toPx(hd.x, hd.r);
        if (Math.abs(hx - px) < 7 && Math.abs(hy - py) < 7) return hd;
      }
      return null;
    }
    hitPart(px, py) {
      const o = this.obj(); if (!o) return null;
      const w = this.toWorld(px, py);
      const r = Math.abs(w.r);
      for (let i = o.parts.length - 1; i >= 0; i--) {
        const p = o.parts[i];
        if (AP.partAt(p, w.x, r, 0, 0)) return p;
        if (p.material === 'void' || p.fill === 'void') { const u = w.x - p.x; if (u >= 0 && u <= p.length && r <= AP.partRadius(p, u)) return p; }
      }
      return null;
    }
    snap(v, e) { const s = e.shiftKey ? 0.1 : e.ctrlKey || e.metaKey ? 5 : 0.5; return Math.round(v / s) * s; }

    bind() {
      const c = this.canvas;
      c.addEventListener('contextmenu', (e) => e.preventDefault());
      c.addEventListener('wheel', (e) => {
        e.preventDefault();
        const r = c.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
        if (!e.ctrlKey && Math.abs(e.deltaX) > Math.abs(e.deltaY) * 0.5 && Math.abs(e.deltaX) > 0) { this.view.ox -= e.deltaX; this.view.cy -= e.deltaY; this.rasterSig = ''; this.draw(); return; }
        const f = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015));
        const w = this.toWorld(mx, my);
        this.view.scale = Math.max(0.05, Math.min(60, this.view.scale * f));
        this.view.ox = mx - w.x * this.view.scale; this.view.cy = my + w.r * this.view.scale;
        this.rasterSig = ''; this.draw();
      }, { passive: false });
      c.addEventListener('pointerdown', (e) => {
        const r = c.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
        c.setPointerCapture(e.pointerId);
        if (e.button === 1 || e.button === 2 || (e.button === 0 && (e.altKey || this.space))) { this.drag = { kind: 'pan', mx, my, ox: this.view.ox, cy: this.view.cy }; return; }
        if (e.button !== 0) return;
        const hd = this.hitHandle(mx, my);
        const p = this.part();
        if (hd && p) { this.drag = { kind: 'handle', hd, p0: JSON.parse(JSON.stringify(p)), mx, my, mirror: my > this.view.cy }; return; }
        const hit = this.hitPart(mx, my);
        AP.state.editPart = hit ? hit.id : null;
        if (hit) this.drag = { kind: 'move', p0: JSON.parse(JSON.stringify(hit)), w0: this.toWorld(mx, my), mx, my, moved: false };
        AP.ui.refresh();
      });
      c.addEventListener('pointermove', (e) => {
        const r = c.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top;
        this.mouse = { mx, my };
        const d = this.drag;
        if (!d) {
          const hd = this.hitHandle(mx, my);
          c.style.cursor = hd ? (hd.id === 'wall' || hd.id === 'froot' ? 'ns-resize' : 'move') : this.hitPart(mx, my) ? 'grab' : 'default';
          document.getElementById('dsHint').textContent = hd ? hd.tip + '   (Shift fine · Ctrl 5 mm steps)' : 'Click a part to select · drag it to move · drag handles to resize · wheel zoom · Alt/MMB drag pan · X delete · Shift+D duplicate';
          this.drawCursor(mx, my);
          return;
        }
        if (d.kind === 'pan') { this.view.ox = d.ox + mx - d.mx; this.view.cy = d.cy + my - d.my; this.rasterSig = ''; this.draw(); return; }
        const p = this.part(); if (!p) return;
        const w = this.toWorld(mx, my);
        if (d.mirror) w.r = -w.r;
        const s = (v) => this.snap(v, e);
        if (d.kind === 'move') {
          if (!d.moved && Math.hypot(mx - d.mx, my - d.my) < 3) return;
          d.moved = true;
          p.x = s(d.p0.x + (w.x - d.w0.x));
        } else if (d.kind === 'handle') {
          const q = d.p0, id = d.hd.id;
          if (id === 'x0') {
            const end = q.x + q.length;
            p.x = Math.min(s(w.x), end - 0.5); p.length = +(end - p.x).toFixed(3);
            const R = Math.max(0, s(w.r));
            if (p.shape === 'cylinder') { p.r0 = p.r1 = R; } else p.r0 = R;
          } else if (id === 'x1') {
            p.length = Math.max(0.5, s(w.x) - q.x);
            const R = Math.max(0, s(w.r));
            if (p.shape === 'cylinder') { p.r0 = p.r1 = R; } else if (p.shape === 'cone') p.r1 = R;
          } else if (id === 'wall') {
            const R = AP.partRadius(p, p.length * 0.5);
            p.wall = Math.max(0.2, Math.min(R, s(R - w.r)));
          } else if (id === 'fx0') {
            const end = q.x + q.length; p.x = Math.min(s(w.x), end - 0.5); p.length = end - p.x; p.span = Math.max(0.5, s(w.r) - p.rootR);
          } else if (id === 'fx1') {
            p.length = Math.max(0.5, s(w.x) - q.x); p.span = Math.max(0.5, s(w.r) - p.rootR);
          } else if (id === 'froot') {
            const tip = q.rootR + q.span; p.rootR = Math.max(0, Math.min(tip - 0.5, s(w.r))); p.span = tip - p.rootR;
          }
        }
        this.liveUpdate();
      });
      c.addEventListener('pointerup', () => {
        const d = this.drag; this.drag = null;
        if (d && (d.kind === 'handle' || (d.kind === 'move' && d.moved))) { AP.commit('Edit part'); AP.ui.refresh(); }
      });
      window.addEventListener('keydown', (e) => { if (e.code === 'Space' && AP.state.workspace === 'designer') this.space = true; });
      window.addEventListener('keyup', (e) => { if (e.code === 'Space') this.space = false; });
    }
    liveUpdate() {
      this.draw();
      AP.ui.refreshLight();
    }

    keydown(e) {
      const k = e.key.toLowerCase(), o = this.obj(), p = this.part();
      if (k === 'home') { this.fit(); this.draw(); return true; }
      if (!o) return false;
      if ((k === 'x' || k === 'delete' || k === 'backspace') && p && !e.ctrlKey && !e.metaKey) {
        o.parts = o.parts.filter((q) => q !== p); AP.state.editPart = null; AP.commit('Delete part'); AP.ui.refresh(); return true;
      }
      if (k === 'd' && e.shiftKey && p) {
        const c = Object.assign(JSON.parse(JSON.stringify(p)), { id: AP.uid(), name: p.name + ' copy' });
        c.x = p.x + p.length; o.parts.push(c); AP.state.editPart = c.id; AP.commit('Duplicate part'); AP.ui.refresh(); return true;
      }
      if (k === 'a' && e.shiftKey) {
        const r = this.canvas.getBoundingClientRect(); const m = this.mouse || { mx: 200, my: 200 };
        AP.W.menu(r.left + m.mx, r.top + m.my, Object.entries(AP.PART_TEMPLATES).map(([key, t]) => ({ label: t.label, action: () => this.addPart(key, this.toWorld(m.mx, m.my)) })), 'Add part');
        return true;
      }
      if (p && (k === 'arrowleft' || k === 'arrowright')) { p.x += (k === 'arrowleft' ? -1 : 1) * (e.shiftKey ? 0.1 : e.ctrlKey ? 10 : 1); AP.commit('Nudge'); AP.ui.refresh(); return true; }
      if (p && (k === 'arrowup' || k === 'arrowdown')) {
        const i = o.parts.indexOf(p), j = k === 'arrowup' ? i + 1 : i - 1;
        if (j >= 0 && j < o.parts.length) { [o.parts[i], o.parts[j]] = [o.parts[j], o.parts[i]]; AP.commit('Reorder'); AP.ui.refresh(); }
        return true;
      }
      return false;
    }

    // ── drawing ─────────────────────────────────────────────────────────
    buildRaster(o) {
      const step = 2; // CSS px per sample
      const W = Math.ceil(this.W / step), H = Math.ceil(this.H / step);
      const img = new ImageData(W, H);
      const cache = {};
      const rgb = (id) => cache[id] || (cache[id] = new THREE.Color(AP.matColor(id)).toArray().map((v) => Math.round(v * 255)));
      for (let j = 0; j < H; j++) {
        const py = (j + 0.5) * step;
        const r = Math.abs((this.view.cy - py) / this.view.scale);
        if (!this.full && py > this.view.cy) continue;
        for (let i = 0; i < W; i++) {
          const x = ((i + 0.5) * step - this.view.ox) / this.view.scale;
          const res = AP.projectileAt(o, x, r, 0, 0);
          if (!res) continue;
          const c = rgb(res.mat), k = 4 * (j * W + i);
          img.data[k] = c[0]; img.data[k + 1] = c[1]; img.data[k + 2] = c[2]; img.data[k + 3] = 235;
        }
      }
      const oc = document.createElement('canvas'); oc.width = W; oc.height = H;
      oc.getContext('2d').putImageData(img, 0, 0);
      return oc;
    }

    draw() {
      if (AP.state.workspace !== 'designer' || !this.W) return;
      const g = this.ctx, dpr = this.dpr;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.fillStyle = '#2b2b2b'; g.fillRect(0, 0, this.W, this.H);
      this.drawGrid(g);
      const o = this.obj();
      if (!o || !o.parts.length) {
        g.fillStyle = '#888'; g.font = '14px system-ui'; g.textAlign = 'center';
        g.fillText(o ? 'Empty shell — click or drag a part from the palette, or start from a preset.' : 'No projectile yet — pick a preset on the left or drag a part in.', this.W / 2, this.H / 2 - 40);
        this.info(o);
        return;
      }
      const sig = JSON.stringify([o.parts, this.view, this.W, this.H, this.full]);
      if (sig !== this.rasterSig) { this.raster = this.buildRaster(o); this.rasterSig = sig; }
      g.imageSmoothingEnabled = false;
      g.drawImage(this.raster, 0, 0, this.raster.width * 2, this.raster.height * 2);
      // part outlines
      for (const p of o.parts) this.outline(g, p, p.id === AP.state.editPart);
      // axis
      g.strokeStyle = 'rgba(255,255,255,.35)'; g.setLineDash([8, 4, 2, 4]); g.lineWidth = 1;
      g.beginPath(); g.moveTo(0, this.view.cy); g.lineTo(this.W, this.view.cy); g.stroke(); g.setLineDash([]);
      this.dims(g, o);
      // handles
      for (const hd of this.handles()) {
        const [x, y] = this.toPx(hd.x, hd.r);
        g.fillStyle = '#ffb340'; g.strokeStyle = '#111'; g.lineWidth = 1.5;
        g.beginPath();
        if (hd.round) g.arc(x, y, 5.5, 0, Math.PI * 2); else g.rect(x - 5, y - 5, 10, 10);
        g.fill(); g.stroke();
      }
      this.info(o);
    }
    drawCursor(mx, my) {
      this.draw();
      const w = this.toWorld(mx, my), g = this.ctx;
      g.fillStyle = 'rgba(0,0,0,.6)'; g.fillRect(mx + 12, my + 10, 110, 18);
      g.fillStyle = '#ddd'; g.font = '11px ui-monospace, Menlo, monospace'; g.textAlign = 'left';
      g.fillText(`x ${w.x.toFixed(1)}  r ${Math.abs(w.r).toFixed(1)} mm`, mx + 16, my + 23);
    }
    drawGrid(g) {
      const s = this.view.scale;
      const steps = [0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500];
      let st = steps.find((v) => v * s >= 14) || 1000;
      const major = st * 5;
      const x0 = Math.floor(this.toWorld(0, 0).x / st) * st, x1 = this.toWorld(this.W, 0).x;
      for (let x = x0; x <= x1; x += st) {
        const px = Math.round(this.toPx(x, 0)[0]) + 0.5, isM = Math.abs(x / major - Math.round(x / major)) < 1e-6;
        g.strokeStyle = isM ? '#3c3c3c' : '#323232'; g.beginPath(); g.moveTo(px, 0); g.lineTo(px, this.H); g.stroke();
        if (isM) { g.fillStyle = '#777'; g.font = '10px system-ui'; g.textAlign = 'center'; g.fillText(+x.toFixed(1) + '', px, this.H - 6); }
      }
      const r0 = Math.floor(this.toWorld(0, this.H).r / st) * st, r1 = this.toWorld(0, 0).r;
      for (let r = r0; r <= r1; r += st) {
        const py = Math.round(this.toPx(0, r)[1]) + 0.5, isM = Math.abs(r / major - Math.round(r / major)) < 1e-6;
        g.strokeStyle = isM ? '#3c3c3c' : '#323232'; g.beginPath(); g.moveTo(0, py); g.lineTo(this.W, py); g.stroke();
        if (isM && Math.abs(r) > 1e-6) { g.fillStyle = '#777'; g.font = '10px system-ui'; g.textAlign = 'left'; g.fillText(Math.abs(+r.toFixed(1)) + '', 4, py - 3); }
      }
      g.fillStyle = '#666'; g.textAlign = 'right'; g.fillText('mm', this.W - 6, this.H - 6);
    }
    outline(g, p, sel) {
      g.lineWidth = sel ? 2 : 1;
      g.strokeStyle = sel ? '#ffb340' : 'rgba(0,0,0,.55)';
      const sides = this.full ? [1, -1] : [1];
      for (const sgn of sides) {
        g.beginPath();
        if (p.shape === 'fins') {
          const [ax, ay] = this.toPx(p.x, sgn * p.rootR), [bx, by] = this.toPx(p.x + p.length, sgn * (p.rootR + p.span));
          g.rect(ax, Math.min(ay, by), bx - ax, Math.abs(by - ay));
        } else {
          const N = p.shape === 'ogive' ? 40 : 1;
          for (let k = 0; k <= N; k++) { const u = (p.length * k) / N; const [x, y] = this.toPx(p.x + u, sgn * AP.partRadius(p, u)); k ? g.lineTo(x, y) : g.moveTo(x, y); }
          if (p.hollow) {
            for (let k = N; k >= 0; k--) { const u = (p.length * k) / N; const [x, y] = this.toPx(p.x + u, sgn * Math.max(0, AP.partRadius(p, u) - p.wall)); g.lineTo(x, y); }
            g.closePath();
          } else {
            const [ex, ey] = this.toPx(p.x + p.length, 0); g.lineTo(ex, ey);
            const [sx, sy] = this.toPx(p.x, 0); g.lineTo(sx, sy); g.closePath();
          }
        }
        if (p.material === 'void') { g.setLineDash([4, 3]); g.stroke(); g.setLineDash([]); } else g.stroke();
      }
      if (sel) {
        const [lx, ly] = this.toPx(p.x + p.length / 2, AP.partMaxRadius(p));
        g.fillStyle = '#ffb340'; g.font = '11px system-ui'; g.textAlign = 'center';
        g.fillText(p.name, lx, ly - 8);
      }
    }
    dims(g, o) {
      const b = AP.projectileBounds(o);
      const yTop = this.toPx(0, b.R)[1] - 22;
      const [x0] = this.toPx(b.x0, 0), [x1] = this.toPx(b.x1, 0);
      g.strokeStyle = '#8ab4ff'; g.fillStyle = '#8ab4ff'; g.lineWidth = 1;
      g.beginPath(); g.moveTo(x0, yTop); g.lineTo(x1, yTop); g.moveTo(x0, yTop - 5); g.lineTo(x0, yTop + 5); g.moveTo(x1, yTop - 5); g.lineTo(x1, yTop + 5); g.stroke();
      g.font = '11px system-ui'; g.textAlign = 'center';
      g.fillText(`${(b.x1 - b.x0).toFixed(1)} mm`, (x0 + x1) / 2, yTop - 5);
      if (this.full) {
        const xr = x1 + 24, [, ya] = this.toPx(0, b.R), [, yb] = this.toPx(0, -b.R);
        g.beginPath(); g.moveTo(xr, ya); g.lineTo(xr, yb); g.moveTo(xr - 5, ya); g.lineTo(xr + 5, ya); g.moveTo(xr - 5, yb); g.lineTo(xr + 5, yb); g.stroke();
        g.save(); g.translate(xr + 13, (ya + yb) / 2); g.rotate(-Math.PI / 2); g.fillText(`⌀ ${(2 * b.R).toFixed(1)} mm`, 0, 0); g.restore();
      }
    }
    info(o) {
      const box = document.getElementById('dsInfo');
      if (!o || !o.parts.length) { box.innerHTML = ''; box.style.display = 'none'; return; }
      box.style.display = '';
      const b = AP.projectileBounds(o);
      const m = AP.projectileMass(o);
      const len = b.x1 - b.x0, cal = 2 * b.R;
      const rod = o.parts.find((p) => p.shape === 'cylinder' && !p.hollow);
      const dPen = rod ? 2 * rod.r0 : cal;
      const v = o.velocity;
      const ke = 0.5 * m.mass * v * v / 1e6;
      const mats = [...new Set(o.parts.flatMap((p) => [p.material, p.hollow && p.fill !== 'none' ? p.fill : null]).filter((x) => x && x !== 'void'))];
      box.innerHTML = '';
      box.append(
        el('div', { style: { fontWeight: 600, marginBottom: '2px' } }, o.name),
        el('div', { class: 'kv' },
          el('span', { class: 'k' }, 'Calibre'), el('span', {}, `${cal.toFixed(1)} mm`),
          el('span', { class: 'k' }, 'Length'), el('span', {}, `${len.toFixed(1)} mm  (L/D ${(len / Math.max(1, dPen)).toFixed(1)})`),
          el('span', { class: 'k' }, 'Mass'), el('span', {}, `${m.mass.toFixed(2)} kg` + (m.he > 0 ? `  · HE ${(m.he * 1000).toFixed(0)} g (${((100 * m.he) / m.mass).toFixed(1)}%)` : '')),
          el('span', { class: 'k' }, 'Velocity'), el('span', {}, `${v} m/s  · KE ${ke.toFixed(2)} MJ`),
          el('span', { class: 'k' }, 'Fuse'), el('span', {}, o.fuse.type === 'none' ? 'none' : `${o.fuse.type}, ${o.fuse.init} initiation, ${o.fuse.delay} µs`),
          ...(() => {
            const e = AP.perEstimate(o);
            if (!e) return [];
            if (e.error) return [el('span', { class: 'k' }, 'Jet'), el('span', {}, e.error)];
            return [el('span', { class: 'k' }, 'Jet (PER)'), el('span', {}, `${(e.tip * 1000).toFixed(0)} → ${(e.tail * 1000).toFixed(0)} m/s, ${(e.fj * 100).toFixed(0)} % of liner · standoff ${e.standoffCD.toFixed(1)} CD`),
              el('span', { class: 'k' }, 'Est. vs RHA'), el('span', {}, `≈ ${e.penRHA.toFixed(0)} mm (${(e.penRHA / e.cd).toFixed(1)} CD)`)];
          })(),
        ),
        el('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '4px' } }, mats.map((id) => el('span', { style: { display: 'flex', alignItems: 'center', gap: '4px' } }, el('span', { class: 'swatch', style: { background: AP.matColor(id) } }), AP.MATERIALS[id] ? AP.MATERIALS[id].name : id))),
      );
    }
  }
  AP.Designer = Designer;
})();
