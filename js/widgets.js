// Small Blender-flavoured widget kit: drag-to-edit number fields, selects, panels, popup menus, dialogs.
(function () {
  const AP = (window.AP = window.AP || {});
  const W = (AP.W = {});

  W.el = function (tag, attrs, ...kids) {
    const e = document.createElement(tag);
    if (attrs) for (const k in attrs) {
      const v = attrs[k];
      if (v === undefined || v === null || v === false) continue;
      if (k === 'class') e.className = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (k === 'html') e.innerHTML = v;
      else e.setAttribute(k, v === true ? '' : v);
    }
    for (const k of kids.flat(5)) if (k !== null && k !== undefined && k !== false) e.append(k.nodeType ? k : document.createTextNode(String(k)));
    return e;
  };
  const el = W.el;
  // Escape text before it goes into an HTML string (object names can come from opened scene files).
  W.esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const fmt = (v, prec, unit) => {
    if (v === null || v === undefined || Number.isNaN(v)) return '—';
    let s = Math.abs(v) >= 1e5 ? v.toExponential(2) : v.toFixed(prec);
    if (prec > 0 && s.includes('.')) s = s.replace(/\.?0+$/, '');
    return s + (unit ? ' ' + unit : '');
  };
  W.fmt = fmt;

  // Number field: drag horizontally to scrub, click to type, Ctrl = coarse, Shift = fine.
  // opts: {label, value, step, min, max, prec, unit, onInput(v), onChange(v), slider}
  W.num = function (o) {
    const prec = o.prec ?? 2;
    const box = el('div', { class: 'num', title: o.title || '' });
    const fill = o.slider ? el('div', { class: 'nfill' }) : null;
    const lbl = o.label ? el('span', { class: 'nlbl' }, o.label) : null;
    const val = el('span', { class: 'nval' });
    if (fill) box.append(fill);
    if (lbl) box.append(lbl);
    box.append(val);
    let value = o.value;
    const clamp = (v) => Math.min(o.max ?? Infinity, Math.max(o.min ?? -Infinity, v));
    const show = () => {
      val.textContent = fmt(value, prec, o.unit);
      if (fill) fill.style.width = (100 * (value - o.min)) / (o.max - o.min) + '%';
    };
    show();
    box.setValue = (v) => { value = v; show(); };
    let drag = null;
    box.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || box.querySelector('input')) return;
      drag = { x: e.clientX, v0: value, moved: false };
      box.setPointerCapture(e.pointerId);
      e.preventDefault();
    });
    box.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x;
      if (!drag.moved && Math.abs(dx) < 3) return;
      drag.moved = true;
      let st = o.step ?? 0.1;
      if (e.shiftKey) st *= 0.1;
      if (e.ctrlKey || e.metaKey) st *= 10;
      let v = clamp(drag.v0 + dx * st * 0.5);
      if (e.ctrlKey || e.metaKey) v = Math.round(v / st) * st;
      value = +v.toFixed(Math.max(prec + 1, 3));
      show();
      o.onInput && o.onInput(value);
    });
    box.addEventListener('pointerup', () => {
      if (!drag) return;
      const moved = drag.moved; drag = null;
      if (moved) { o.onChange && o.onChange(value); return; }
      const inp = el('input', { type: 'text', value: String(+(+value).toFixed(6)) });
      box.append(inp); inp.focus(); inp.select();
      let done = false;
      const finish = (ok) => {
        if (done) return; done = true;
        if (ok) {
          let v = W.evalExpr(inp.value, value);
          if (v !== null) { value = clamp(v); o.onChange && o.onChange(value); }
        }
        inp.remove(); show();
      };
      inp.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Enter') finish(true);
        else if (e.key === 'Escape') finish(false);
        else if (e.key === 'Tab') { e.preventDefault(); finish(true); }
      });
      inp.addEventListener('blur', () => finish(true));
    });
    return box;
  };
  // Accept simple arithmetic in fields, e.g. "120/2", "30*1.5".
  W.evalExpr = function (s, prev) {
    s = String(s).trim();
    if (!s) return null;
    if (!/^[-+*/().\d\se]+$/i.test(s)) return null;
    try { const v = Function('"use strict";return (' + s + ')')(); return Number.isFinite(v) ? v : null; } catch (e) { return prev; }
  };

  W.row = (label, ...ctls) => el('div', { class: 'row' }, el('span', { class: 'lbl' }, label), el('div', { class: 'ctl' }, ...ctls));

  // options: array of [value,label] or [{group, items:[[v,l]...]}]
  W.select = function (value, options, onChange, cls) {
    const s = el('select', { class: cls || 'sel' });
    const add = (parent, [v, l]) => { const op = el('option', { value: v }, l); if (v === value) op.selected = true; parent.append(op); };
    for (const o of options) {
      if (o && o.group !== undefined) {
        if (!o.group) o.items.forEach((it) => add(s, it));
        else { const g = el('optgroup', { label: o.group }); o.items.forEach((it) => add(g, it)); s.append(g); }
      } else add(s, o);
    }
    s.addEventListener('change', () => onChange(s.value));
    s.addEventListener('keydown', (e) => e.stopPropagation());
    return s;
  };
  W.check = function (label, checked, onChange) {
    const i = el('input', { type: 'checkbox' }); i.checked = !!checked;
    i.addEventListener('change', () => onChange(i.checked));
    return el('label', { class: 'chk' }, i, label);
  };
  W.text = function (value, onChange) {
    const i = el('input', { class: 'txt', type: 'text', value: value || '' });
    i.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') i.blur(); });
    i.addEventListener('change', () => onChange(i.value));
    return i;
  };
  W.btn = (label, onClick, cls, title) => el('button', { class: 'btn ' + (cls || ''), onclick: onClick, title }, label);

  const collapsedState = {};
  W.panel = function (title, body, opts) {
    opts = opts || {};
    const key = opts.key || title;
    const p = el('div', { class: 'panel' + ((collapsedState[key] ?? opts.collapsed) ? ' collapsed' : '') });
    const h = el('div', { class: 'panel-h' }, el('span', { class: 'tri' }, '▼'), title, opts.extra || null);
    const upd = () => { h.firstChild.textContent = p.classList.contains('collapsed') ? '▶' : '▼'; };
    h.addEventListener('click', (e) => { if (e.target.closest('button,select,input')) return; p.classList.toggle('collapsed'); collapsedState[key] = p.classList.contains('collapsed'); upd(); });
    upd();
    p.append(h, el('div', { class: 'panel-b' }, ...[].concat(body)));
    return p;
  };

  // ── popups ────────────────────────────────────────────────────────────
  const layer = () => document.getElementById('popupLayer');
  let openPopup = null;
  W.closePopup = function () { if (openPopup) { openPopup.remove(); openPopup = null; document.removeEventListener('pointerdown', outside, true); } };
  function outside(e) { if (openPopup && !openPopup.contains(e.target)) { W.closePopup(); } }
  W.isPopupOpen = () => !!openPopup;
  // items: [{label, sc, action, sub:[...], sep, head}]
  W.menu = function (x, y, items, title) {
    W.closePopup();
    const p = buildMenu(items, title);
    layer().append(p);
    place(p, x, y);
    openPopup = p;
    setTimeout(() => document.addEventListener('pointerdown', outside, true), 0);
    return p;
  };
  function buildMenu(items, title) {
    const p = el('div', { class: 'popup' });
    if (title) p.append(el('div', { class: 'ttl' }, title));
    let subOpen = null;
    for (const it of items) {
      if (it.sep) { p.append(el('div', { class: 'msep' })); continue; }
      if (it.head) { p.append(el('div', { class: 'mhead' }, it.head)); continue; }
      const m = el('div', { class: 'mi' + (it.sub ? ' sub' : '') }, it.icon ? el('span', {}, it.icon) : null, it.label, it.sc ? el('span', { class: 'sc' }, it.sc) : null);
      m.addEventListener('pointerenter', () => {
        if (subOpen && subOpen.owner !== m) { subOpen.remove(); subOpen = null; }
        if (it.sub && !subOpen) {
          const s = buildMenu(it.sub);
          s.owner = m; p.append(s);
          const r = m.getBoundingClientRect(), pr = p.getBoundingClientRect();
          s.style.left = pr.width - 4 + 'px'; s.style.top = r.top - pr.top - 4 + 'px';
          requestAnimationFrame(() => {
            const sr = s.getBoundingClientRect();
            if (sr.right > innerWidth) s.style.left = -sr.width + 4 + 'px';
            if (sr.bottom > innerHeight) s.style.top = (r.top - pr.top) - (sr.bottom - innerHeight) - 8 + 'px';
          });
          subOpen = s;
        }
      });
      m.addEventListener('click', (e) => { e.stopPropagation(); if (it.sub) return; W.closePopup(); it.action && it.action(); });
      p.append(m);
    }
    return p;
  }
  function place(p, x, y) {
    p.style.left = x + 'px'; p.style.top = y + 'px';
    requestAnimationFrame(() => {
      const r = p.getBoundingClientRect();
      if (r.right > innerWidth - 4) p.style.left = Math.max(4, innerWidth - r.width - 4) + 'px';
      if (r.bottom > innerHeight - 4) p.style.top = Math.max(4, innerHeight - r.height - 4) + 'px';
    });
  }

  W.dialog = function (title, body, buttons) {
    W.closePopup();
    const d = el('div', { class: 'dialog' }, el('h3', {}, title), body);
    const bs = el('div', { class: 'btns' });
    const close = () => { d.remove(); if (openPopup === d) openPopup = null; };
    for (const b of buttons || [{ label: 'Close' }]) bs.append(W.btn(b.label, () => { close(); b.action && b.action(); }, b.cls));
    d.append(bs);
    layer().append(d);
    openPopup = d;
    setTimeout(() => document.addEventListener('pointerdown', outside, true), 0);
    d.addEventListener('keydown', (e) => e.stopPropagation());
    return d;
  };
  W.confirm = (title, msg, okLabel, action) => W.dialog(title, el('div', { class: 'note' }, msg), [{ label: 'Cancel' }, { label: okLabel, cls: 'primary', action }]);

  W.toast = function (msg) {
    const log = document.getElementById('eventLog');
    if (!log) return;
    const e = el('div', { class: 'ev' }, msg);
    log.append(e);
    setTimeout(() => e.remove(), 6000);
    while (log.children.length > 6) log.firstChild.remove();
  };
})();
