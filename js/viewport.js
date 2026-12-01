// 3D viewport: three.js renderer, Blender-style turntable camera (Z-up), object meshes, particle impostors,
// picking and the navigation gizmo.
(function () {
  const AP = (window.AP = window.AP || {});
  const D2R = Math.PI / 180;

  const PT_VS = `
    attribute vec3 aColor; attribute float aSize;
    uniform float uScale; uniform float uOrtho; uniform float uClipOn; uniform float uClipY;
    varying vec3 vColor;
    void main(){
      vColor = aColor;
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      gl_Position = projectionMatrix * mv;
      float s = aSize * uScale;
      gl_PointSize = uOrtho > 0.5 ? s : s / max(-mv.z, 1e-3);
      if (aSize <= 0.0 || (uClipOn > 0.5 && position.y < uClipY)) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; }
    }`;
  const PT_FS = `
    varying vec3 vColor;
    void main(){
      vec2 c = gl_PointCoord * 2.0 - 1.0;
      float r2 = dot(c, c);
      if (r2 > 1.0) discard;
      vec3 n = vec3(c.x, -c.y, sqrt(1.0 - r2));
      float diff = max(dot(n, normalize(vec3(-0.35, 0.55, 0.75))), 0.0);
      float spec = pow(max(dot(n, normalize(vec3(-0.2, 0.35, 1.0))), 0.0), 28.0);
      gl_FragColor = vec4(vColor * (0.32 + 0.78 * diff) + spec * 0.18, 1.0);
    }`;

  class Viewport {
    constructor(container) {
      this.el = container;
      const r = (this.renderer = new THREE.WebGLRenderer({ antialias: true }));
      r.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      r.localClippingEnabled = true;
      r.setClearColor(0x3d3d3d);
      container.appendChild(r.domElement);

      this.scene = new THREE.Scene();
      this.persp = new THREE.PerspectiveCamera(40, 1, 1, 200000);
      this.orthoCam = new THREE.OrthographicCamera(-1, 1, 1, -1, -100000, 100000);
      this.cam = { target: new THREE.Vector3(-120, 0, 0), dist: 900, q: new THREE.Quaternion(), ortho: false, autoOrtho: false };
      this.setViewQuat('front');
      this.cam.q.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -35 * D2R));
      this.cam.q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -18 * D2R));

      this.scene.add(new THREE.HemisphereLight(0xdde6ff, 0x30302a, 0.75));
      const dl = new THREE.DirectionalLight(0xffffff, 0.75); dl.position.set(-300, -500, 800); this.scene.add(dl);
      const dl2 = new THREE.DirectionalLight(0xffffff, 0.25); dl2.position.set(400, 300, -200); this.scene.add(dl2);
      this.buildGrid();

      this.objGroup = new THREE.Group(); this.scene.add(this.objGroup);
      this.meshes = new Map();
      this.clipPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
      this.points = null;
      this.raycaster = new THREE.Raycaster();
      this.helpers = new THREE.Group(); this.scene.add(this.helpers);
      this.resize();
      window.addEventListener('resize', () => this.resize());
      new ResizeObserver(() => this.resize()).observe(container);
    }

    get camera() { return this.cam.ortho ? this.orthoCam : this.persp; }

    buildGrid() {
      const g = new THREE.Group();
      const mk = (step, ext, color, opacity) => {
        const pts = [];
        for (let v = -ext; v <= ext + 1e-6; v += step) {
          if (Math.abs(v) < 1e-6) continue;
          pts.push(-ext, v, 0, ext, v, 0, v, -ext, 0, v, ext, 0);
        }
        const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
        return new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false }));
      };
      g.add(mk(10, 1000, 0x555555, 0.55));
      g.add(mk(100, 1000, 0x6a6a6a, 0.9));
      const axis = (a, b, color) => {
        const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b], 3));
        return new THREE.Line(geo, new THREE.LineBasicMaterial({ color }));
      };
      g.add(axis([-1000, 0, 0], [1000, 0, 0], 0xd0384c));
      g.add(axis([0, -1000, 0], [0, 1000, 0], 0x7fbf22));
      g.renderOrder = -1;
      this.grid = g; this.scene.add(g);
    }

    resize() {
      const w = this.el.clientWidth || 1, h = this.el.clientHeight || 1;
      this.w = w; this.h = h;
      this.renderer.setSize(w, h, false);
      this.renderer.domElement.style.width = w + 'px'; this.renderer.domElement.style.height = h + 'px';
      this.persp.aspect = w / h; this.persp.updateProjectionMatrix();
      this.updateCamera();
    }

    // ── camera ──────────────────────────────────────────────────────────
    updateCamera() {
      const c = this.cam;
      const off = new THREE.Vector3(0, 0, 1).applyQuaternion(c.q).multiplyScalar(c.dist);
      for (const cam of [this.persp, this.orthoCam]) {
        cam.position.copy(c.target).add(off);
        cam.quaternion.copy(c.q);
      }
      const hh = c.dist * Math.tan((this.persp.fov * D2R) / 2), hw = hh * (this.w / this.h || 1);
      Object.assign(this.orthoCam, { left: -hw, right: hw, top: hh, bottom: -hh });
      this.orthoCam.updateProjectionMatrix();
      this.persp.near = Math.max(0.5, c.dist / 500); this.persp.far = c.dist * 200; this.persp.updateProjectionMatrix();
      for (const cam of [this.persp, this.orthoCam]) cam.updateMatrixWorld();
      this.dirtyCam = true;
    }
    worldPerPixel() { return (2 * this.cam.dist * Math.tan((this.persp.fov * D2R) / 2)) / this.h; }
    orbit(dx, dy) {
      const c = this.cam;
      if (c.autoOrtho) { c.ortho = false; c.autoOrtho = false; }
      const s = 0.0065;
      c.q.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -dx * s));
      c.q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -dy * s));
      c.q.normalize(); this.updateCamera();
    }
    orbitStep(axis, deg) {
      const c = this.cam;
      if (axis === 'z') c.q.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), deg * D2R));
      else c.q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), deg * D2R));
      if (c.autoOrtho) { c.ortho = false; c.autoOrtho = false; }
      this.updateCamera();
    }
    pan(dx, dy) {
      const k = this.worldPerPixel();
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.cam.q), up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.cam.q);
      this.cam.target.addScaledVector(right, -dx * k).addScaledVector(up, dy * k);
      this.updateCamera();
    }
    zoom(f, sx, sy) {
      // zoom toward cursor position
      const c = this.cam, before = sx !== undefined ? this.screenToPlane(sx, sy) : null;
      c.dist = Math.min(50000, Math.max(5, c.dist * f));
      this.updateCamera();
      if (before) { const after = this.screenToPlane(sx, sy); c.target.add(before.sub(after)); this.updateCamera(); }
    }
    screenToPlane(sx, sy) { // point on plane through target facing camera
      const ray = this.rayFrom(sx, sy);
      const n = new THREE.Vector3(0, 0, 1).applyQuaternion(this.cam.q);
      const pl = new THREE.Plane().setFromNormalAndCoplanarPoint(n, this.cam.target);
      const p = new THREE.Vector3(); return ray.intersectPlane(pl, p) ? p : this.cam.target.clone();
    }
    rayFrom(sx, sy) {
      const ndc = new THREE.Vector2((sx / this.w) * 2 - 1, -(sy / this.h) * 2 + 1);
      this.raycaster.setFromCamera(ndc, this.camera);
      return this.raycaster.ray.clone();
    }
    setViewQuat(name) {
      const qx = (d) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), d * D2R);
      const qz = (d) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), d * D2R);
      const V = { top: new THREE.Quaternion(), bottom: qx(180), front: qx(90), back: qz(180).multiply(qx(90)), right: qz(90).multiply(qx(90)), left: qz(-90).multiply(qx(90)) };
      this.cam.q.copy(V[name]);
    }
    setView(name) {
      this.setViewQuat(name);
      if (AP.prefs.autoPersp) { if (!this.cam.ortho) this.cam.autoOrtho = true; this.cam.ortho = true; }
      this.updateCamera();
    }
    toggleOrtho() { this.cam.ortho = !this.cam.ortho; this.cam.autoOrtho = false; this.updateCamera(); }
    frameBox(box) {
      if (box.isEmpty()) return;
      const s = box.getBoundingSphere(new THREE.Sphere());
      this.cam.target.copy(s.center);
      this.cam.dist = Math.max(20, (s.radius / Math.sin((this.persp.fov * D2R) / 2)) * 1.1);
      this.updateCamera();
    }
    project(v) {
      const p = v.clone().project(this.camera);
      return { x: ((p.x + 1) / 2) * this.w, y: ((1 - p.y) / 2) * this.h, z: p.z };
    }
    viewDir() { return new THREE.Vector3(0, 0, -1).applyQuaternion(this.cam.q); }

    // ── object meshes ───────────────────────────────────────────────────
    syncObjects(scene, st) {
      const seen = new Set();
      for (const o of scene.objects) {
        seen.add(o.id);
        const sig = JSON.stringify([o.type, o.size, o.material, o.faces, o.parts, o.velocity, o.hidden]);
        let rec = this.meshes.get(o.id);
        if (!rec || rec.sig !== sig) {
          if (rec) { this.objGroup.remove(rec.group); this.dispose(rec.group); }
          rec = { sig, group: o.type === 'armour' ? this.makeBox(o) : this.makeProjectile(o) };
          rec.group.userData.objId = o.id;
          this.meshes.set(o.id, rec); this.objGroup.add(rec.group);
        }
        this.applyTransform(rec.group, o);
        rec.group.visible = !o.hidden;
      }
      for (const [id, rec] of this.meshes) if (!seen.has(id)) { this.objGroup.remove(rec.group); this.dispose(rec.group); this.meshes.delete(id); }
      this.updateHighlight(st);
    }
    applyTransform(g, o) {
      g.position.set(...o.position);
      g.quaternion.copy(AP.objectQuaternion(o));
      g.updateMatrixWorld(true);
    }
    dispose(g) { g.traverse((c) => { if (c.geometry) c.geometry.dispose(); if (c.material) [].concat(c.material).forEach((m) => m.dispose()); }); }

    surfMat(color, extra) {
      return new THREE.MeshStandardMaterial(Object.assign({ color, roughness: 0.6, metalness: 0.15, transparent: true, opacity: 0.92, side: THREE.DoubleSide, clippingPlanes: [] }, extra || {}));
    }

    makeBox(o) {
      const g = new THREE.Group();
      const geo = new THREE.BoxGeometry(...o.size);
      const mats = [0, 1, 2, 3, 4, 5].map((i) => {
        const f = o.faces[i];
        return this.surfMat(AP.matColor(f && f.mat ? f.mat : o.material));
      });
      const mesh = new THREE.Mesh(geo, mats);
      mesh.userData = { objId: o.id, pick: 'box' };
      g.add(mesh);
      // face layers drawn as inner outlines
      const lineMat = new THREE.LineBasicMaterial({ color: 0x111111, transparent: true, opacity: 0.6, clippingPlanes: [] });
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo), lineMat);
      edges.userData.outline = true; g.add(edges);
      o.faces.forEach((f, i) => {
        if (!f || !f.mat || !(f.t > 0)) return;
        const a = i >> 1, sgn = i & 1 ? -1 : 1;
        const sz = o.size.slice(); const t = Math.min(f.t, o.size[a]); sz[a] = t;
        const lg = new THREE.EdgesGeometry(new THREE.BoxGeometry(...sz));
        const l = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: new THREE.Color(AP.matColor(f.mat)).multiplyScalar(0.7), clippingPlanes: [] }));
        l.position.setComponent(a, sgn * (o.size[a] / 2 - t / 2));
        g.add(l);
      });
      return g;
    }

    partProfile(p) {
      const N = p.shape === 'ogive' ? 28 : 2;
      const outer = [];
      for (let k = 0; k <= N; k++) { const u = (p.length * k) / N; outer.push([Math.max(0, AP.partRadius(p, u)), u]); }
      return outer;
    }
    lathe(points, x0, color, extra) {
      const pts = points.map(([r, u]) => new THREE.Vector2(Math.max(0.0001, r), u));
      const geo = new THREE.LatheGeometry(pts, 48);
      geo.rotateZ(-Math.PI / 2);
      geo.translate(x0, 0, 0);
      return new THREE.Mesh(geo, this.surfMat(color, extra));
    }
    makeProjectile(o) {
      const g = new THREE.Group();
      o.parts.forEach((p, idx) => {
        let mesh;
        if (p.shape === 'fins') {
          mesh = new THREE.Group();
          for (let k = 0; k < p.count; k++) {
            const th = (p.angle || 0) * D2R + (k * 2 * Math.PI) / p.count;
            const b = new THREE.Mesh(new THREE.BoxGeometry(p.length, p.span, Math.max(0.5, p.thick)), this.surfMat(AP.matColor(p.material)));
            const piv = new THREE.Group(); piv.rotation.x = th; b.position.set(p.x + p.length / 2, p.rootR + p.span / 2, 0);
            b.userData = { objId: o.id, partId: p.id, pick: 'part' };
            piv.add(b); mesh.add(piv);
          }
        } else {
          const outer = this.partProfile(p);
          if (p.material === 'void') {
            mesh = this.lathe([[0, 0], ...outer, [0, p.length]], p.x, 0x222222, { opacity: 0.15, depthWrite: false, wireframe: true });
          } else if (!p.hollow) {
            mesh = this.lathe([[0, 0], ...outer, [0, p.length]], p.x, AP.matColor(p.material));
          } else {
            const inner = outer.map(([r, u]) => [Math.max(0, r - p.wall), u]).reverse();
            mesh = this.lathe([...outer, ...inner, outer[0]], p.x, AP.matColor(p.material));
            if (p.fill !== 'none' && p.fill !== 'void' && AP.MATERIALS[p.fill]) {
              const fm = this.lathe([[0, 0], ...outer.map(([r, u]) => [Math.max(0, r - p.wall), u]), [0, p.length]], p.x, AP.matColor(p.fill), { opacity: 0.95 });
              fm.userData = { objId: o.id, partId: p.id, pick: 'part' };
              fm.renderOrder = idx;
              g.add(fm);
            }
          }
          mesh.userData = { objId: o.id, partId: p.id, pick: 'part' };
        }
        mesh.renderOrder = idx + 1;
        g.add(mesh);
      });
      const b = AP.projectileBounds(o);
      const arrow = new THREE.ArrowHelper(new THREE.Vector3(1, 0, 0), new THREE.Vector3(b.x1 + 4, 0, 0), 30 + o.velocity * 0.05, 0xffd23f, 14, 7);
      arrow.userData.helper = true;
      g.add(arrow);
      g.userData.arrow = arrow;
      return g;
    }

    updateHighlight(st) {
      const sel = new Set(st.selection);
      const ghost = st.view.ghost, xr = st.view.xray || ghost;
      for (const [id, rec] of this.meshes) {
        const isSel = sel.has(id), isAct = st.active === id;
        const o = AP.getObj(id);
        rec.group.traverse((c) => {
          if (!c.material || c.userData.helper) return;
          [].concat(c.material).forEach((m, mi) => {
            m.clippingPlanes = st.view.section ? [this.clipPlane] : [];
            if (c.isMesh && m.isMeshStandardMaterial) {
              if (m.wireframe) return;
              const editFace = st.mode === 'edit' && isAct && c.userData.pick === 'box' && st.editFaces.includes(mi);
              const editPart = st.mode === 'edit' && isAct && c.userData.partId && c.userData.partId === st.editPart;
              m.emissive = new THREE.Color(editFace || editPart ? 0xff8a1f : isSel && st.mode === 'object' ? 0x3a2408 : 0x000000);
              m.emissiveIntensity = editFace || editPart ? 0.55 : 1;
              m.opacity = ghost ? 0.1 : xr ? 0.3 : 0.92;
              m.depthWrite = !xr;
            }
            if (c.userData.outline) m.color = new THREE.Color(isAct ? 0xffb340 : isSel ? 0xf07d10 : 0x111111);
          });
        });
        if (o && o.type === 'projectile' && rec.group.userData.arrow) rec.group.userData.arrow.visible = !ghost;
      }
    }

    pick(sx, sy, filter) {
      this.rayFrom(sx, sy);
      const list = [];
      this.objGroup.traverse((c) => { if (c.isMesh && c.userData.objId && c.visible && (!filter || filter(c))) list.push(c); });
      const hits = this.raycaster.intersectObjects(list, false).filter((h) => {
        if (!this.sectionOn) return true;
        return h.point.y >= -1e-6;
      });
      return hits[0] || null;
    }

    // ── particles ───────────────────────────────────────────────────────
    setParticles(n, h) {
      if (this.points) { this.scene.remove(this.points); this.points.geometry.dispose(); this.points = null; }
      if (!n) return;
      const geo = new THREE.BufferGeometry();
      this.pPos = new Float32Array(3 * n); this.pCol = new Uint8Array(3 * n); this.pSize = new Float32Array(n).fill(h * 0.98);
      geo.setAttribute('position', new THREE.BufferAttribute(this.pPos, 3).setUsage(THREE.DynamicDrawUsage));
      geo.setAttribute('aColor', new THREE.BufferAttribute(this.pCol, 3, true).setUsage(THREE.DynamicDrawUsage));
      geo.setAttribute('aSize', new THREE.BufferAttribute(this.pSize, 1).setUsage(THREE.DynamicDrawUsage));
      geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e7);
      this.ptMat = new THREE.ShaderMaterial({
        vertexShader: PT_VS, fragmentShader: PT_FS,
        uniforms: { uScale: { value: 1 }, uOrtho: { value: 0 }, uClipOn: { value: 0 }, uClipY: { value: 0 } },
      });
      this.points = new THREE.Points(geo, this.ptMat);
      this.points.frustumCulled = false;
      this.scene.add(this.points);
      this.pN = n; this.pH = h;
    }
    markParticles() {
      if (!this.points) return;
      const a = this.points.geometry.attributes;
      a.position.needsUpdate = true; a.aColor.needsUpdate = true; a.aSize.needsUpdate = true;
    }

    render(st) {
      this.sectionOn = st.view.section;
      if (this.points) {
        const cam = this.camera;
        const pr = this.renderer.getPixelRatio();
        this.ptMat.uniforms.uScale.value = (this.h * pr / 2) * cam.projectionMatrix.elements[5];
        this.ptMat.uniforms.uOrtho.value = this.cam.ortho ? 1 : 0;
        this.ptMat.uniforms.uClipOn.value = st.view.section ? 1 : 0;
      }
      this.renderer.render(this.scene, this.camera);
      this.dirtyCam = false;
    }
  }
  AP.Viewport = Viewport;

  // ── navigation gizmo (axis ball, top-right) ───────────────────────────
  AP.NavGizmo = class {
    constructor(canvas, vp) {
      this.c = canvas; this.vp = vp; this.ctx = canvas.getContext('2d');
      this.size = 96; this.hover = null;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = this.size * dpr; canvas.height = this.size * dpr; canvas.style.width = canvas.style.height = this.size + 'px';
      this.ctx.scale(dpr, dpr);
      let drag = null;
      canvas.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, moved: false }; canvas.setPointerCapture(e.pointerId); e.stopPropagation(); });
      canvas.addEventListener('pointermove', (e) => {
        const r = canvas.getBoundingClientRect();
        this.hover = this.hit(e.clientX - r.left, e.clientY - r.top);
        if (drag) {
          const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
          if (Math.abs(dx) + Math.abs(dy) > 2) drag.moved = true;
          if (drag.moved) { vp.orbit(dx * 1.6, dy * 1.6); drag.x = e.clientX; drag.y = e.clientY; }
        }
      });
      canvas.addEventListener('pointerup', (e) => {
        if (drag && !drag.moved) {
          const r = canvas.getBoundingClientRect();
          const h = this.hit(e.clientX - r.left, e.clientY - r.top);
          if (h) vp.setView(h);
        }
        drag = null;
      });
      canvas.addEventListener('pointerleave', () => { this.hover = null; });
    }
    axes() {
      const q = this.vp.cam.q.clone().invert();
      const R = 34, cx = this.size / 2, cy = this.size / 2;
      const defs = [
        ['X', [1, 0, 0], '#e8475d', 'right'], ['Y', [0, 1, 0], '#8bd12c', 'back'], ['Z', [0, 0, 1], '#3f8ff5', 'top'],
        ['-X', [-1, 0, 0], '#e8475d', 'left'], ['-Y', [0, -1, 0], '#8bd12c', 'front'], ['-Z', [0, 0, -1], '#3f8ff5', 'bottom'],
      ];
      return defs.map(([name, v, col, view]) => {
        const p = new THREE.Vector3(...v).applyQuaternion(q);
        return { name, col, view, x: cx + p.x * R, y: cy - p.y * R, z: p.z, neg: name[0] === '-' };
      }).sort((a, b) => a.z - b.z);
    }
    hit(x, y) {
      const ax = this.axes().reverse();
      for (const a of ax) if (Math.hypot(a.x - x, a.y - y) < 9) return a.view;
      return null;
    }
    draw() {
      const g = this.ctx, s = this.size;
      g.clearRect(0, 0, s, s);
      if (this.hover !== undefined && this.hover !== null) { g.fillStyle = 'rgba(255,255,255,0.08)'; g.beginPath(); g.arc(s / 2, s / 2, 46, 0, Math.PI * 2); g.fill(); }
      for (const a of this.axes()) {
        if (!a.neg) { g.strokeStyle = a.col; g.lineWidth = 2; g.beginPath(); g.moveTo(s / 2, s / 2); g.lineTo(a.x, a.y); g.stroke(); }
        g.beginPath(); g.arc(a.x, a.y, a.neg ? 6.5 : 8, 0, Math.PI * 2);
        g.fillStyle = a.neg ? a.col + '55' : a.col; g.fill();
        if (a.neg) { g.strokeStyle = a.col; g.lineWidth = 1.2; g.stroke(); }
        if (this.hover === a.view) { g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.stroke(); }
        if (!a.neg) { g.fillStyle = '#111'; g.font = 'bold 10px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(a.name, a.x, a.y + 0.5); }
      }
    }
  };
})();
