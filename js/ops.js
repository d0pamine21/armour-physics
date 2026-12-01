// Operators and input handling (Blender-style keymap).
(function () {
  const AP = (window.AP = window.AP || {});
  const W = AP.W;
  const st = () => AP.state;
  const D2R = Math.PI / 180, R2D = 180 / Math.PI;
  const AX = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)];
  const AXN = ['X', 'Y', 'Z'];

  const ops = (AP.ops = { tool: 'select', modal: null, mouse: { x: 0, y: 0 } });

  // ── selection ────────────────────────────────────────────────────────
  ops.clickSelect = function (id, extend) {
    const s = st();
    if (!id) { if (!extend) { s.selection = []; s.active = null; } }
    else if (extend) {
      if (s.selection.includes(id) && s.active === id) { s.selection = s.selection.filter((x) => x !== id); s.active = s.selection[s.selection.length - 1] || null; }
      else { if (!s.selection.includes(id)) s.selection.push(id); s.active = id; }
    } else { s.selection = [id]; s.active = id; }
    s.editPart = null; s.editFaces = [];
    AP.commit('Select', false);
    AP.ui.refresh();
  };
  ops.selectAll = function (on) {
    const s = st();
    if (s.mode === 'edit') {
      const o = AP.activeObj();
      if (o && o.type === 'armour') s.editFaces = on ? [0, 1, 2, 3, 4, 5] : [];
      AP.ui.refresh(); return;
    }
    s.selection = on ? s.scene.objects.filter((o) => !o.hidden).map((o) => o.id) : [];
    s.active = on ? s.active || s.selection[0] || null : null;
    AP.commit('Select', false); AP.ui.refresh();
  };

  ops.setMode = function (m) {
    const s = st();
    if (m === 'edit' && !AP.activeObj()) { W.toast('Select an object first'); m = 'object'; }
    s.mode = m; s.editFaces = []; if (m === 'object') s.editPart = s.editPart;
    if (m === 'edit') { s.selection = s.active ? [s.active] : []; AP.ui.tab = 'data'; }
    AP.ui.refresh();
  };

  // ── add / delete / duplicate ─────────────────────────────────────────
  AP.placeProjectile = function (o, aim) {
    const s = st();
    const armours = s.scene.objects.filter((x) => x.type === 'armour' && !x.hidden);
    const dir = AP.projectileDir(o);
    const b = AP.projectileBounds(o);
    if (!armours.length) { const p = dir.clone().multiplyScalar(-b.x1 - 60); o.position = [p.x, 0, p.z]; return; }
    // aim at the armour object whose centre is nearest along -dir (the first one hit)
    let best = null, bt = Infinity;
    for (const a of armours) {
      const c = new THREE.Vector3(...a.position);
      const tt = c.dot(dir);
      if (tt < bt) { bt = tt; best = a; }
    }
    const C = aim ? new THREE.Vector3(...best.position) : new THREE.Vector3(best.position[0], 0, best.position[2]);
    const start = C.clone().addScaledVector(dir, -5000);
    let tEnter = 5000;
    for (const a of armours) { const hit = AP.rayBox(a, start, dir); if (hit) tEnter = Math.min(tEnter, hit[0]); }
    const nose = start.addScaledVector(dir, tEnter - 12);
    const pos = nose.addScaledVector(dir, -b.x1);
    o.position = [+pos.x.toFixed(2), +pos.y.toFixed(2), +pos.z.toFixed(2)];
  };
  ops.addArmour = function (k) {
    const s = st();
    const objs = AP.ARMOUR_PRESETS[k].make();
    const existing = s.scene.objects.filter((o) => o.type === 'armour');
    if (existing.length) {
      let maxX = -Infinity;
      for (const o of existing) maxX = Math.max(maxX, o.position[0] + o.size[0] / 2);
      const minX0 = Math.min(...objs.map((o) => o.position[0] - o.size[0] / 2));
      for (const o of objs) o.position[0] += maxX + 30 - minX0;
    }
    s.scene.objects.push(...objs);
    s.selection = objs.map((o) => o.id); s.active = objs[objs.length - 1].id; s.mode = 'object';
    AP.commit('Add armour'); AP.ui.refresh();
  };
  ops.addProjectile = function (k) {
    const s = st();
    const o = AP.makeProjectile(k);
    s.scene.objects.push(o); AP.placeProjectile(o);
    s.selection = [o.id]; s.active = o.id; s.mode = 'object';
    AP.commit('Add projectile'); AP.ui.refresh();
  };
  ops.addDesign = function (d) {
    const s = st();
    const o = AP.projectileFromDesign(d);
    s.scene.objects.push(o); AP.placeProjectile(o);
    s.selection = [o.id]; s.active = o.id;
    AP.commit('Add shell'); AP.ui.refresh();
  };
  ops.deleteSel = function () {
    const s = st();
    if (s.mode === 'edit') {
      const o = AP.activeObj();
      if (o && o.type === 'projectile' && s.editPart) { o.parts = o.parts.filter((p) => p.id !== s.editPart); s.editPart = null; AP.commit('Delete part'); AP.ui.refresh(); }
      return;
    }
    if (!s.selection.length) return;
    s.scene.objects = s.scene.objects.filter((o) => !s.selection.includes(o.id));
    s.selection = []; s.active = null;
    AP.commit('Delete'); AP.ui.refresh();
  };
  ops.duplicate = function () {
    const s = st();
    if (s.mode !== 'object' || !s.selection.length) return;
    const copies = AP.selectedObjs().map((o) => {
      const c = JSON.parse(JSON.stringify(o)); c.id = AP.uid();
      const m = c.name.match(/^(.*)\.(\d{3})$/); c.name = (m ? m[1] : c.name) + '.' + String((m ? +m[2] : 0) + 1).padStart(3, '0');
      if (c.parts) c.parts.forEach((p) => { p.id = AP.uid(); });
      return c;
    });
    s.scene.objects.push(...copies);
    s.selection = copies.map((c) => c.id); s.active = copies[copies.length - 1].id;
    AP.ui.refresh();
    ops.startModal('G');
  };
  ops.hide = function (unselected) {
    const s = st();
    for (const o of s.scene.objects) if (unselected ? !s.selection.includes(o.id) : s.selection.includes(o.id)) o.hidden = true;
    if (!unselected) { s.selection = []; s.active = null; }
    AP.commit('Hide'); AP.ui.refresh();
  };
  ops.unhideAll = function () { for (const o of st().scene.objects) o.hidden = false; AP.commit('Unhide'); AP.ui.refresh(); };

  ops.frameAll = function () {
    const box = new THREE.Box3();
    for (const [, rec] of AP.app.vp.meshes) if (rec.group.visible) box.expandByObject(rec.group);
    if (box.isEmpty()) box.setFromCenterAndSize(new THREE.Vector3(), new THREE.Vector3(300, 300, 300));
    AP.app.vp.frameBox(box);
  };
  ops.frameSel = function () {
    const box = new THREE.Box3();
    for (const id of st().selection) { const rec = AP.app.vp.meshes.get(id); if (rec) box.expandByObject(rec.group); }
    if (box.isEmpty()) return ops.frameAll();
    AP.app.vp.frameBox(box);
  };

  ops.contextMenu = function (x, y) {
    const s = st(), o = AP.activeObj();
    const items = [];
    if (s.mode === 'object' && s.selection.length) {
      items.push({ label: 'Duplicate', sc: '⇧D', action: () => ops.duplicate() });
      items.push({ label: 'Delete', sc: 'X', action: () => ops.deleteSel() });
      items.push({ label: 'Hide', sc: 'H', action: () => ops.hide(false) });
      items.push({ sep: true });
      if (o && o.type === 'projectile') {
        items.push({ label: 'Open in Shell Designer', action: () => AP.ui.setWorkspace('designer') });
        items.push({ label: 'Aim at armour', action: () => { AP.placeProjectile(o, true); AP.commit('Aim'); AP.ui.refresh(); } });
      }
      items.push({ label: 'Edit Mode', sc: 'Tab', action: () => ops.setMode('edit') });
      items.push({ label: 'Frame selected', sc: '.', action: () => ops.frameSel() });
    } else {
      items.push({ label: 'Add…', sc: '⇧A', sub: AP.ui.addMenuItems() });
      items.push({ label: 'Frame all', sc: 'Home', action: () => ops.frameAll() });
      if (s.mode === 'edit') items.push({ label: 'Object Mode', sc: 'Tab', action: () => ops.setMode('object') });
    }
    W.menu(x, y, items, s.mode === 'edit' ? 'Edit' : 'Object');
  };

  // ── modal transform (G / R / S) ──────────────────────────────────────
  ops.startModal = function (type) {
    const s = st();
    if (s.workspace !== 'layout') return;
    const vp = AP.app.vp;
    let target;
    if (s.mode === 'edit') {
      const o = AP.activeObj(); if (!o) return;
      if (o.type === 'armour') { if (!s.editFaces.length || type !== 'G') return; target = { kind: 'face', o, face: s.editFaces[0] }; }
      else { const p = o.parts.find((q) => q.id === s.editPart); if (!p || type === 'R') return; target = { kind: 'part', o, p }; }
    } else {
      const objs = AP.selectedObjs(); if (!objs.length) return;
      target = { kind: 'objects', objs };
    }
    const snap = JSON.parse(JSON.stringify(s.scene.objects));
    let pivot = new THREE.Vector3();
    if (target.kind === 'objects') { target.objs.forEach((o) => pivot.add(new THREE.Vector3(...o.position))); pivot.multiplyScalar(1 / target.objs.length); }
    else pivot.set(...target.o.position);
    if (target.kind === 'face') {
      const o = target.o, a = target.face >> 1, sg = target.face & 1 ? -1 : 1;
      const n = AX[a].clone().multiplyScalar(sg).applyQuaternion(AP.objectQuaternion(o));
      pivot.add(n.clone().multiplyScalar(o.size[a] / 2));
      target.normal = n;
    }
    if (target.kind === 'part') {
      const q = AP.objectQuaternion(target.o);
      target.axisW = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
      pivot.addScaledVector(target.axisW, target.p.x + target.p.length / 2);
    }
    ops.modal = { type, target, snap, pivot, m0: Object.assign({}, ops.mouse), axis: null, plane: false, num: '', ctrl: false, value: 0 };
    AP.ui.renderStatus();
    ops.updateModal();
  };

  function screenAxis(pivot, dir) {
    const vp = AP.app.vp;
    const L = vp.worldPerPixel() * 100;
    const a = vp.project(pivot), b = vp.project(pivot.clone().addScaledVector(dir, L));
    const sx = b.x - a.x, sy = b.y - a.y, len = Math.hypot(sx, sy);
    return { ux: sx / (len || 1), uy: sy / (len || 1), pxPerUnit: len / L };
  }
  function viewPlaneDelta(dx, dy) {
    const vp = AP.app.vp, k = vp.worldPerPixel();
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(vp.cam.q), up = new THREE.Vector3(0, 1, 0).applyQuaternion(vp.cam.q);
    return right.multiplyScalar(dx * k).addScaledVector(up, -dy * k);
  }

  ops.updateModal = function () {
    const M = ops.modal; if (!M) return;
    const s = st(), vp = AP.app.vp;
    // restore snapshot state of touched objects
    const restoreObj = (o) => { const src = M.snap.find((x) => x.id === o.id); if (src) Object.assign(o, JSON.parse(JSON.stringify(src))); };
    const tg = M.target;
    if (tg.kind === 'objects') tg.objs.forEach(restoreObj); else restoreObj(tg.o);
    if (tg.kind === 'part') tg.p = tg.o.parts.find((q) => q.id === s.editPart);
    const dx = ops.mouse.x - M.m0.x, dy = ops.mouse.y - M.m0.y;
    const numV = M.num !== '' && M.num !== '-' ? parseFloat(M.num) : null;
    const snapTo = (v, st) => (M.ctrl ? Math.round(v / st) * st : v);
    let text = '';

    if (M.type === 'G') {
      let delta;
      if (tg.kind === 'face' || tg.kind === 'part') {
        const dir = tg.kind === 'face' ? tg.normal : tg.axisW;
        const sa = screenAxis(M.pivot, dir);
        let amt = numV !== null ? numV : (dx * sa.ux + dy * sa.uy) / sa.pxPerUnit;
        amt = snapTo(amt, 1);
        if (tg.kind === 'face') {
          const o = tg.o, a = tg.face >> 1;
          const ns = Math.max(0.5, o.size[a] + amt); amt = ns - o.size[a];
          o.size[a] = +ns.toFixed(3);
          const p = new THREE.Vector3(...o.position).addScaledVector(tg.normal, amt / 2);
          o.position = p.toArray().map((v) => +v.toFixed(3));
          text = `Move face ${AP.FACE_NAMES[tg.face]}: ${amt.toFixed(2)} mm   thickness ${ns.toFixed(1)} mm`;
        } else {
          tg.p.x = +(tg.p.x + amt).toFixed(3);
          text = `Move part "${tg.p.name}" along axis: ${amt.toFixed(2)} mm`;
        }
      } else {
        if (M.axis !== null && !M.plane) {
          const sa = screenAxis(M.pivot, AX[M.axis]);
          let amt = numV !== null ? numV : (dx * sa.ux + dy * sa.uy) / sa.pxPerUnit;
          amt = snapTo(amt, 1);
          delta = AX[M.axis].clone().multiplyScalar(amt);
          text = `D: ${amt.toFixed(2)} mm along ${AXN[M.axis]}`;
        } else {
          delta = viewPlaneDelta(dx, dy);
          if (M.plane) delta.addScaledVector(AX[M.axis], -delta.dot(AX[M.axis]));
          if (numV !== null) { delta = new THREE.Vector3(numV, 0, 0); if (M.plane) delta = AX[(M.axis + 1) % 3].clone().multiplyScalar(numV); }
          delta.set(snapTo(delta.x, 1), snapTo(delta.y, 1), snapTo(delta.z, 1));
          text = `D: ${delta.x.toFixed(2)}  ${delta.y.toFixed(2)}  ${delta.z.toFixed(2)} mm` + (M.plane ? `  (locking ${AXN[M.axis]})` : '');
        }
        for (const o of tg.objs) o.position = o.position.map((v, i) => +(v + delta.getComponent(i)).toFixed(3));
      }
    } else if (M.type === 'R') {
      const c = vp.project(M.pivot);
      const a0 = Math.atan2(M.m0.y - c.y, M.m0.x - c.x), a1 = Math.atan2(ops.mouse.y - c.y, ops.mouse.x - c.x);
      let ang = numV !== null ? numV * D2R : -(a1 - a0);
      const vd = vp.viewDir();
      let axis = M.axis !== null ? AX[M.axis].clone() : vd.clone().negate();
      if (M.axis !== null && numV === null && axis.dot(vd) > 0) ang = -ang;
      ang = M.ctrl ? Math.round((ang * R2D) / 5) * 5 * D2R : ang;
      const qd = new THREE.Quaternion().setFromAxisAngle(axis, ang);
      for (const o of tg.objs) {
        const q = AP.objectQuaternion(o).premultiply(qd);
        const e = new THREE.Euler().setFromQuaternion(q, 'XYZ');
        o.rotation = [e.x, e.y, e.z].map((v) => +(v * R2D).toFixed(3));
        const p = new THREE.Vector3(...o.position).sub(M.pivot).applyQuaternion(qd).add(M.pivot);
        o.position = p.toArray().map((v) => +v.toFixed(3));
      }
      text = `Rotation: ${(ang * R2D).toFixed(2)}°` + (M.axis !== null ? ` about ${AXN[M.axis]}` : ' about view axis');
    } else if (M.type === 'S') {
      const c = vp.project(M.pivot);
      const d0 = Math.hypot(M.m0.x - c.x, M.m0.y - c.y) || 1, d1 = Math.hypot(ops.mouse.x - c.x, ops.mouse.y - c.y);
      let f = numV !== null ? numV : d1 / d0;
      f = M.ctrl ? Math.max(0.1, Math.round(f * 10) / 10) : Math.max(0.01, f);
      const ax = M.axis;
      const scalePart = (p, fl, fr) => {
        p.x *= fl; p.length *= fl;
        p.r0 *= fr; p.r1 *= fr; p.wall *= fr; p.span *= fr; p.rootR *= fr; p.thick *= fr;
      };
      if (tg.kind === 'part') {
        const fl = ax === null || ax === 0 ? f : 1, fr = ax === null || ax > 0 ? f : 1;
        const cx = tg.p.x + tg.p.length / 2; scalePart(tg.p, fl, fr); tg.p.x = cx - tg.p.length / 2;
        text = `Scale part "${tg.p.name}": ${f.toFixed(3)}` + (ax !== null ? (ax === 0 ? ' (length)' : ' (radius)') : '');
      } else {
        for (const o of tg.objs) {
          if (o.type === 'armour') {
            o.size = o.size.map((v, i) => +(ax === null || ax === i ? Math.max(0.5, v * f) : v).toFixed(3));
          } else {
            const fl = ax === null || ax === 0 ? f : 1, fr = ax === null || ax > 0 ? f : 1;
            o.parts.forEach((p) => scalePart(p, fl, fr));
          }
          if (ax === null) { const p = new THREE.Vector3(...o.position).sub(M.pivot).multiplyScalar(f).add(M.pivot); o.position = p.toArray().map((v) => +v.toFixed(3)); }
        }
        text = `Scale: ${f.toFixed(3)}` + (ax !== null ? ` along local ${AXN[ax]}` : '');
      }
    }
    if (M.num !== '') text += `   [${M.num}]`;
    const hdr = document.getElementById('opHeader');
    hdr.style.display = 'block'; hdr.textContent = text;
    AP.app.syncViewport();
    AP.ui.renderSidebarN();
    AP.app.drawConstraint(M);
  };
  ops.confirmModal = function () {
    const M = ops.modal; if (!M) return;
    ops.modal = null;
    document.getElementById('opHeader').style.display = 'none';
    AP.app.drawConstraint(null);
    AP.commit({ G: 'Move', R: 'Rotate', S: 'Scale' }[M.type]);
    AP.ui.refresh();
  };
  ops.cancelModal = function () {
    const M = ops.modal; if (!M) return;
    ops.modal = null;
    st().scene.objects = M.snap;
    document.getElementById('opHeader').style.display = 'none';
    AP.app.drawConstraint(null);
    AP.ui.refresh();
  };
  function modalKey(e) {
    const M = ops.modal, k = e.key;
    if (k === 'Escape') return ops.cancelModal();
    if (k === 'Enter' || k === ' ') return ops.confirmModal();
    const lk = k.toLowerCase();
    if (['x', 'y', 'z'].includes(lk)) {
      const a = 'xyz'.indexOf(lk);
      if (M.axis === a && M.plane === e.shiftKey) { M.axis = null; M.plane = false; } else { M.axis = a; M.plane = e.shiftKey && M.type !== 'R'; }
    } else if (/^[0-9.]$/.test(k)) M.num += k;
    else if (/^Numpad[0-9]$/.test(e.code)) M.num += e.code.slice(6);
    else if (k === '-' || e.code === 'Minus' || e.code === 'NumpadSubtract') M.num = M.num.startsWith('-') ? M.num.slice(1) : '-' + M.num;
    else if (k === 'Backspace') M.num = M.num.slice(0, -1);
    else if (k === 'Control' || k === 'Meta') M.ctrl = true;
    else if (lk === 'g' || lk === 'r' || lk === 's') { if (st().mode === 'object' || lk !== 'r') { const t = lk.toUpperCase(); if (t !== M.type) { ops.cancelModal(); ops.startModal(t); } return; } }
    else return;
    ops.updateModal();
  }

  // ── viewport mouse ───────────────────────────────────────────────────
  ops.bindViewport = function (vpEl) {
    const vp = AP.app.vp;
    let nav = null, lmb = null;
    const local = (e) => { const r = vpEl.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    vpEl.addEventListener('contextmenu', (e) => e.preventDefault());
    vpEl.addEventListener('pointerdown', (e) => {
      vpEl.focus();
      ops.mouse = local(e);
      if (ops.modal) { if (e.button === 0) ops.confirmModal(); else if (e.button === 2) ops.cancelModal(); e.preventDefault(); return; }
      const emu = AP.prefs.emulate3 && e.button === 0 && e.altKey;
      if (e.button === 1 || emu) {
        e.preventDefault();
        nav = { mode: e.shiftKey ? 'pan' : e.ctrlKey || e.metaKey ? 'zoom' : 'orbit', x: e.clientX, y: e.clientY };
        vpEl.setPointerCapture(e.pointerId);
        return;
      }
      if (e.button === 2) { const m = local(e); const hit = vp.pick(m.x, m.y); if (hit && st().mode === 'object' && !st().selection.includes(hit.object.userData.objId)) ops.clickSelect(hit.object.userData.objId, false); ops.contextMenu(e.clientX, e.clientY); return; }
      if (e.button === 0) { lmb = { x: ops.mouse.x, y: ops.mouse.y, shift: e.shiftKey, ctrl: e.ctrlKey || e.metaKey }; vpEl.setPointerCapture(e.pointerId); }
    });
    vpEl.addEventListener('pointermove', (e) => {
      ops.mouse = local(e);
      if (nav) {
        const dx = e.clientX - nav.x, dy = e.clientY - nav.y; nav.x = e.clientX; nav.y = e.clientY;
        if (nav.mode === 'orbit') vp.orbit(dx, dy); else if (nav.mode === 'pan') vp.pan(dx, dy); else vp.zoom(Math.exp(dy * 0.01));
        return;
      }
      if (ops.modal) { ops.modal.ctrl = e.ctrlKey || e.metaKey; ops.updateModal(); return; }
      if (lmb && ops.tool !== 'select' && Math.hypot(ops.mouse.x - lmb.x, ops.mouse.y - lmb.y) > 4) {
        // tool drag: select under cursor if needed, then start the modal op from the press point
        const hit = vp.pick(lmb.x, lmb.y);
        if (hit && st().mode === 'object' && !st().selection.includes(hit.object.userData.objId)) ops.clickSelect(hit.object.userData.objId, false);
        const cur = ops.mouse; ops.mouse = { x: lmb.x, y: lmb.y };
        ops.startModal({ move: 'G', rotate: 'R', scale: 'S' }[ops.tool]);
        ops.mouse = cur;
        if (ops.modal) ops.modal.fromDrag = true;
        lmb = null; ops.updateModal();
      }
    });
    vpEl.addEventListener('pointerup', (e) => {
      if (nav) { nav = null; return; }
      if (ops.modal && ops.modal.fromDrag) { ops.confirmModal(); return; }
      if (!lmb || e.button !== 0) return;
      const m = local(e), l = lmb; lmb = null;
      if (Math.hypot(m.x - l.x, m.y - l.y) > 4) return;
      const s = st();
      if (s.mode === 'edit') {
        const a = AP.activeObj();
        const hit = vp.pick(m.x, m.y, (c) => c.userData.objId === s.active);
        if (a && a.type === 'armour') {
          const fi = hit && hit.face ? hit.face.materialIndex : null;
          if (fi === null) { if (!l.shift) s.editFaces = []; }
          else if (l.shift) s.editFaces = s.editFaces.includes(fi) ? s.editFaces.filter((x) => x !== fi) : [...s.editFaces, fi];
          else s.editFaces = [fi];
        } else if (a) s.editPart = hit ? hit.object.userData.partId || null : null;
        AP.ui.tab = 'data';
        AP.ui.refresh();
        return;
      }
      const hit = vp.pick(m.x, m.y);
      ops.clickSelect(hit ? hit.object.userData.objId : null, l.shift || l.ctrl);
    });
    vpEl.addEventListener('wheel', (e) => {
      e.preventDefault();
      const P = AP.prefs;
      const isMouse = e.deltaMode !== 0 || (e.deltaX === 0 && Math.abs(e.deltaY) >= 50 && Number.isInteger(e.deltaY));
      const m = local(e);
      if (e.ctrlKey) { vp.zoom(Math.exp(e.deltaY * 0.01), m.x, m.y); return; } // pinch
      const mode = P.wheel === 'auto' ? (isMouse ? 'zoom' : 'orbit') : P.wheel;
      if (mode === 'zoom') { vp.zoom(Math.exp(Math.sign(e.deltaY) * Math.min(Math.abs(e.deltaY), 120) * 0.0018), m.x, m.y); return; }
      if (e.shiftKey) vp.pan(-e.deltaX, -e.deltaY);
      else if (e.metaKey) vp.zoom(Math.exp(e.deltaY * 0.004), m.x, m.y);
      else vp.orbit(-e.deltaX, -e.deltaY);
    }, { passive: false });
  };

  // ── keyboard ─────────────────────────────────────────────────────────
  ops.bindKeys = function () {
    window.addEventListener('keyup', (e) => { if ((e.key === 'Control' || e.key === 'Meta') && ops.modal) { ops.modal.ctrl = false; ops.updateModal(); } });
    window.addEventListener('keydown', (e) => {
      const tag = (e.target && e.target.tagName) || '';
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      if (W.isPopupOpen()) { if (e.key === 'Escape') { W.closePopup(); e.preventDefault(); } return; }
      if (ops.modal) { e.preventDefault(); modalKey(e); return; }
      const s = st(), k = e.key, lk = k.toLowerCase(), ctrl = e.ctrlKey || e.metaKey, code = e.code;
      // global
      if (ctrl && lk === 'z') { e.preventDefault(); (e.shiftKey ? AP.redo : AP.undo)(); return; }
      if (ctrl && lk === 'y') { e.preventDefault(); AP.redo(); return; }
      if (ctrl && lk === 's') { e.preventDefault(); AP.app.saveFile(); return; }
      if (ctrl && lk === 'o') { e.preventDefault(); AP.app.openFile(); return; }
      if (k === 'F1') { e.preventDefault(); AP.ui.helpDialog(); return; }
      if (code === 'Space' && s.workspace === 'layout') { e.preventDefault(); AP.app.togglePlay(); return; }
      if (s.workspace === 'designer') { if (AP.designer.keydown(e)) e.preventDefault(); return; }
      if (k === 'ArrowLeft' && e.shiftKey) { e.preventDefault(); AP.app.jumpStart(); return; }
      if (k === 'ArrowLeft') { e.preventDefault(); AP.app.stepFrame(-1); return; }
      if (k === 'ArrowRight') { e.preventDefault(); AP.app.stepFrame(1); return; }
      if (lk === 'z' && e.altKey) { e.preventDefault(); s.view.section = !s.view.section; AP.ui.refresh(); return; }
      if (k === 'Tab') { e.preventDefault(); ops.setMode(s.mode === 'edit' ? 'object' : 'edit'); return; }
      if (lk === 'a' && e.shiftKey) { e.preventDefault(); const r = document.getElementById('viewport').getBoundingClientRect(); W.menu(r.left + ops.mouse.x, r.top + ops.mouse.y, AP.ui.addMenuItems(), 'Add'); return; }
      if (lk === 'd' && e.shiftKey) { e.preventDefault(); ops.duplicate(); return; }
      if (lk === 'a' && e.altKey) { e.preventDefault(); ops.selectAll(false); return; }
      if (lk === 'a' && !ctrl) { e.preventDefault(); ops.selectAll(true); return; }
      if (lk === 'g' || lk === 'r' || lk === 's') { if (!ctrl) { e.preventDefault(); ops.startModal(lk.toUpperCase()); } return; }
      if (lk === 'x' && !ctrl) {
        if (s.mode === 'edit') { ops.deleteSel(); return; }
        if (!s.selection.length) return;
        const r = document.getElementById('viewport').getBoundingClientRect();
        W.menu(r.left + ops.mouse.x, r.top + ops.mouse.y, [{ label: 'Delete', action: () => ops.deleteSel() }], 'OK?');
        return;
      }
      if (k === 'Delete' || k === 'Backspace') { ops.deleteSel(); return; }
      if (lk === 'h') { if (e.altKey) ops.unhideAll(); else ops.hide(e.shiftKey); return; }
      if (lk === 'n') { document.getElementById('sidebarN').classList.toggle('hidden'); AP.ui.renderSidebarN(); return; }
      if (lk === 't') { document.getElementById('toolbar').classList.toggle('hidden'); return; }
      if (lk === 'w') { ops.tool = 'select'; AP.ui.renderToolbar(); return; }
      if (k === 'Home') { ops.frameAll(); return; }
      // views: numpad, or number row when "emulate numpad"
      const isNum = code.startsWith('Numpad') || (AP.prefs.emulateNumpad && code.startsWith('Digit'));
      const d = code.replace('Numpad', '').replace('Digit', '');
      const vp = AP.app.vp;
      if (code === 'NumpadDecimal' || (k === '.' && !code.startsWith('Numpad'))) { ops.frameSel(); return; }
      if (isNum) {
        if (d === '1') vp.setView(ctrl ? 'back' : 'front');
        else if (d === '3') vp.setView(ctrl ? 'left' : 'right');
        else if (d === '7') vp.setView(ctrl ? 'bottom' : 'top');
        else if (d === '5') vp.toggleOrtho();
        else if (d === '4') vp.orbitStep('z', -15);
        else if (d === '6') vp.orbitStep('z', 15);
        else if (d === '8') vp.orbitStep('x', -15);
        else if (d === '2') vp.orbitStep('x', 15);
        else if (d === '0' || d === '9') { vp.setView('front'); }
        else return;
        e.preventDefault();
      }
    });
  };
})();
