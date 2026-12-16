/* الكتاب: مجسّم ثلاثي الأبعاد (Three.js) بورق ينحني فعلاً.
   كتاب عربي: الغلاف الأمامي على اليسار والكعب على اليمين، والورقة تنقلب من اليسار إلى اليمين.
   pos = عدد الأوراق المقلوبة. الورقة 0 الغلاف الأمامي، والورقة n+1 الغلاف الخلفي. */
'use strict';
THREE.ColorManagement.enabled = false;      // الألوان تظهر كما هي في الملف، بدون أي تحويل

const VS = `
uniform float uRot, uSgn;
varying float vS, vV, vX; varying vec3 vN;
void main(){
  float c=cos(uRot), s=sin(uRot);
  vS=uv.x; vV=uv.y;
  vX=position.x*c+position.z*s;
  vN=vec3(normal.x*c+normal.z*s, normal.y, -normal.x*s+normal.z*c)*uSgn;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
}`;
const FS = `
uniform sampler2D map; uniform float uHas, uFlip, uGut, uGrain, uGroove, uW, uMir; uniform vec3 uPaper; uniform vec4 uSh;
varying float vS, vV, vX; varying vec3 vN;
float rnd(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
void main(){
  vec3 c=uPaper;
  float u=uFlip>.5?1.-vS:vS; if(uMir>.5) u=1.-u;        // اتجاه الكتاب لا يعكس الصورة نفسها
  if(uHas>.5) c=texture2D(map, vec2(u, vV), -.6).rgb;
  else c*=1.-uGrain*rnd(floor(vec2(vS,vV)*700.));
  vec3 n=normalize(vN), L=vec3(-.36,.2,.911);
  float lit=clamp(dot(n,L)/.911,0.,1.18);              // صفحة مستوية = 1 بالضبط: ألوان التصميم الأصلية
  float shade=mix(1.,lit,.62);
  shade*=1.-uGut*exp(-vS*uW/.022);
  shade*=1.-uGroove*exp(-pow((vS*uW-.036)/.0055,2.));
  float d=max(max(uSh.x-vX,vX-uSh.y),0.);
  shade*=1.-uSh.w*exp(-d/uSh.z);
  gl_FragColor=vec4(c*shade,1.);
}`;

class Book {
  constructor(canvas, { onRest, onChange, onFrame, reduced }) {
    Object.assign(this, { canvas, onRest, onChange, onFrame, slow: reduced ? .45 : 1 });
    this.r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.r.setClearColor(0, 0); this.r.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.scene = new THREE.Scene();
    this.cam = new THREE.PerspectiveCamera(26, 1, .1, 20);
    this.root = new THREE.Group(); this.inner = new THREE.Group();
    this.world = new THREE.Group(); this.scene.add(this.world); this.world.add(this.root); this.root.add(this.inner);
    this.pages = []; this.pos = 0; this.focus = 'L'; this.active = new Map(); this.camX = null;
    this.tex = new Map(); this.queue = null; this.insets = { top: 0, bottom: 0 };
    this.mobile = matchMedia('(pointer:coarse)').matches;
    this.tick = this.tick.bind(this);
    canvas.addEventListener('webglcontextlost', e => e.preventDefault());
    canvas.addEventListener('webglcontextrestored', () => { this.dropTextures(); this.need(); this.wake(); });
  }
  get n() { return Math.ceil(this.pages.length / 2); }
  get total() { return this.n + 2; }
  get resting() { return !this.active.size && this.settled; }

  /* ---------- بناء المجسّم ---------- */
  setData({ pages, ratio, paper, front, back, dir }) {
    this.pages = pages; this.covers = { front, back };
    const mir = dir === 'ltr', sig = [ratio, paper, mir].join();
    if (sig !== this.sig) { this.sig = sig; this.ratio = ratio; this.paper = paper; this.mir = mir; this.world.scale.x = mir ? -1 : 1; this.dropTextures(); this.build(); }
    this.T = clamp(.034 + this.n * .0018, .034, .13);
    this.active.clear(); this.pos = clamp(this.pos, 0, this.total);
    this.fixFocus(); this.camX = null; this.restSent = false; this.cleanTextures(); this.need(); this.wake(); this.onChange();
  }
  mat(o = {}) {
    return new THREE.ShaderMaterial({
      vertexShader: VS, fragmentShader: FS, side: o.side ?? THREE.FrontSide,
      uniforms: {
        map: { value: null }, uHas: { value: 0 }, uFlip: { value: o.flip ? 1 : 0 }, uSgn: { value: o.sgn ?? 1 }, uRot: { value: 0 }, uMir: { value: this.mir ? 1 : 0 },
        uPaper: { value: new THREE.Color(o.color || this.paper) }, uGrain: { value: o.grain ?? .035 }, uGut: { value: o.gut ?? .24 },
        uGroove: { value: o.groove || 0 }, uW: { value: o.w || this.ratio }, uSh: { value: new THREE.Vector4(0, 0, 1, 0) }
      }
    });
  }
  /* شبكة: s من الكعب (0) إلى الحافة (1) */
  grid(nx, ny, w, h, dir, z = 0) {
    const g = new THREE.BufferGeometry(), P = [], N = [], U = [], F = [], B = [], row = nx + 1;
    for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
      P.push(dir * w * i / nx, h * (j / ny - .5), z); N.push(0, 0, 1); U.push(i / nx, j / ny);
    }
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const a = j * row + i, b = a + 1, d = a + row, c = d + 1;
      F.push(a, c, b, a, d, c); B.push(a, b, c, a, c, d);
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
    g.setIndex(dir < 0 ? F : B);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 9);
    return g;
  }
  build() {
    this.inner.traverse(o => { o.geometry?.dispose(); o.material?.dispose?.(); });
    this.inner.clear();
    const W = this.W = this.ratio, ov = .007;
    this.b = .011; this.Wb = W * (1 + 2 * ov); this.Hb = 1 + 2 * ov; this.ox = this.Wb - W;
    const add = (g, m, p = this.inner) => { const o = new THREE.Mesh(g, m); o.frustumCulled = false; p.add(o); return o; };
    // الصفحتان الثابتتان
    this.left = add(this.grid(1, 1, W, 1, -1), this.mat({ flip: 1 }));
    this.right = add(this.grid(1, 1, W, 1, 1), this.mat());
    // كتلة الورق: الحواف الظاهرة من الجوانب
    const edge = side => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(36), 3).setUsage(THREE.DynamicDrawUsage));
      g.setAttribute('uv', new THREE.Float32BufferAttribute([0,0, 1,0, 1,1, 0,1, 0,0, 1,0, 1,1, 0,1, 0,0, 1,0, 1,1, 0,1], 2));
      g.setIndex([0,1,2, 0,2,3, 4,5,6, 4,6,7, 8,9,10, 8,10,11]);
      const m = add(g, new THREE.ShaderMaterial({
        side: THREE.DoubleSide, uniforms: { uPaper: { value: new THREE.Color(this.paper) }, uN: { value: 8 } },
        vertexShader: 'varying vec2 v; void main(){ v=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
        fragmentShader: `uniform vec3 uPaper; uniform float uN; varying vec2 v;
          float r(float x){ return fract(sin(x*91.7)*4375.5); }
          void main(){ float k=v.y*uN, w=fwidth(k); float line=smoothstep(.5,.1,abs(fract(k)-.5))*(1.-smoothstep(.4,1.2,w));
            gl_FragColor=vec4(uPaper*(.8-.3*line-.07*r(floor(k))+.06*v.y),1.); }`
      }));
      m.side = side; return m;
    };
    this.stackL = edge(-1); this.stackR = edge(1);
    // الغلافان
    const cloth = '#14100b', end = '#2c2419';
    const board = outerFront => {
      const G = new THREE.Group(); this.inner.add(G);
      const o = this.mat({ flip: 1, color: outerFront ? cloth : end, gut: outerFront ? 0 : .5, groove: outerFront ? .3 : 0, w: this.Wb, grain: .12 });
      const i = this.mat({ side: THREE.BackSide, sgn: -1, color: outerFront ? end : cloth, gut: outerFront ? .5 : 0, groove: outerFront ? 0 : .3, w: this.Wb, grain: .12 });
      const box = new THREE.Mesh(new THREE.BoxGeometry(this.Wb, this.Hb, this.b * .98), new THREE.MeshBasicMaterial({ color: '#4a3a24' }));
      box.position.x = -this.Wb / 2; box.frustumCulled = false; G.add(box);
      G.faces = [add(this.grid(1, 1, this.Wb, this.Hb, -1, this.b / 2), o, G), add(this.grid(1, 1, this.Wb, this.Hb, -1, -this.b / 2), i, G)];
      return G;
    };
    this.front = board(true); this.back = board(false);
    // الكعب
    this.spine = add(new THREE.BufferGeometry(), new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      vertexShader: 'varying vec2 v; void main(){ v=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: 'varying vec2 v; void main(){ float k=sin(v.x*3.14159); gl_FragColor=vec4(vec3(.078,.063,.043)*(.6+1.7*pow(k,3.)),1.); }'
    }));
    // ظل الكتاب على الطاولة
    this.ground = add(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { uR: { value: new THREE.Vector4() }, uS: { value: new THREE.Vector2() } },
      vertexShader: 'uniform vec2 uS; varying vec2 q; void main(){ q=position.xy*uS; gl_Position=projectionMatrix*modelViewMatrix*vec4(q,0.,1.); }',
      fragmentShader: `uniform vec4 uR; varying vec2 q; void main(){ vec2 c=vec2((uR.x+uR.y)*.5,-.012), h=vec2((uR.y-uR.x)*.5,uR.z);
        vec2 d=abs(q-c)-h; float e=length(max(d,0.))+min(max(d.x,d.y),0.); gl_FragColor=vec4(0.,0.,0.,.8*exp(-max(e,0.)/.035)); }`
    }));
    this.ground.renderOrder = -1; this.ground.position.z = -.012;
    this.ground.material.uniforms.uS.value.set(W * 2 + 1.5, 2.4);
    // أوراق متحركة جاهزة للاستعمال
    this.pool = [];
    for (let i = 0; i < 8; i++) {
      const g = this.grid(40, 10, W, 1, -1), G = new THREE.Group(); this.inner.add(G); G.visible = false; G.geo = g;
      G.faces = [add(g, this.mat({ flip: 1 }), G), add(g, this.mat({ side: THREE.BackSide, sgn: -1 }), G)];
      this.pool.push(G);
    }
  }

  /* ---------- الحجم والكاميرا ---------- */
  resize(w, h, insets) {
    if (!w || !h) return;
    this.w = w; this.h = h; this.insets = insets || this.insets;
    const was = this.single;
    this.single = w < h * 1.02;
    this.dpr = Math.min(devicePixelRatio || 1, 2.5);
    this.r.setPixelRatio(this.dpr); this.r.setSize(w, h, false);
    this.cam.aspect = w / h;
    if (was !== this.single) { this.fixFocus(); this.camX = null; }
    clearTimeout(this.rt); this.rt = setTimeout(() => this.need(), 250);
    this.wake(); this.onChange();
  }
  fixFocus() {
    if (this.pos === 0) this.focus = 'L';
    else if (this.pos === this.total) this.focus = 'R';
  }
  prog(k) { const a = this.active.get(k); return a ? a.p : k < this.pos ? 1 : 0; }
  place(dt) {
    const p0 = this.prog(0), pl = this.prog(this.total - 1), { Wb, Hb, W } = this;
    const ez = x => x * x * (3 - 2 * x);
    const open = ez(p0) * (1 - ez(pl)), c = 1 - open;
    let target;
    if (this.single) {
      const d = [...this.active.values()].find(a => a.drag);
      target = (this.focus === 'L' ? -W / 2 : W / 2) + (this.panX || 0);
      if (this.pos === 0 && !this.active.size) target = -Wb / 2;
      if (this.pos === this.total && !this.active.size) target = Wb / 2;
      if (d) target = -W / 2 + W * ez(d.p);
      if (this.camX === null) this.camX = target;
      this.camX += (target - this.camX) * (1 - Math.exp(-dt * 7.5));
      if (Math.abs(target - this.camX) < .0004) this.camX = target;
    } else this.camX = target = -Wb / 2 * (1 - ez(p0)) + Wb / 2 * ez(pl);
    this.settled = this.camX === target;
    const mix = (a, b) => a + (b - a) * c;
    const { top, bottom } = this.insets;
    const ppu = this.ppu = Math.min(this.w * (this.single ? .97 : .95) / mix(this.single ? W * 1.02 : 2 * Wb, Wb * 1.16), Math.max(80, this.h - top - bottom) / mix(Hb * 1.015, Hb * 1.17));
    this.F = this.h / 2 / Math.tan(this.cam.fov * Math.PI / 360);
    this.zm = this.b + this.T / 2;
    const dist = this.F / ppu, zp = this.b + this.T - this.zm;
    this.cam.position.set(0, (top - bottom) / 2 / ppu, dist + zp);
    this.cam.near = Math.max(.05, dist - W * 1.3 - .3); this.cam.far = dist + 3; this.cam.updateProjectionMatrix();
    const sgn = pl > .5 ? -1 : 1;
    this.root.rotation.set(-.2 * c, .5 * c * sgn, 0);
    if (p0 > 0 && pl > 0) this.root.rotation.y = .5 * ((1 - ez(p0)) - ez(pl));
    this.inner.position.set(-this.camX, 0, -this.zm);
    this.openness = open;
  }
  /* مكان الصفحة على الشاشة بالبكسل (والكتاب مفتوح ومستقر) */
  pageRect(side) {
    const top = this.b + (side === 'L' ? this.tl : this.tr) - this.zm, k = this.F / (this.cam.position.z - top);
    const left = this.w / 2 + ((side === 'L' ? -this.W : 0) - this.camX) * k;
    return { x: this.mir ? this.w - left - this.W * k : left, y: this.h / 2 - (.5 - this.cam.position.y) * k, w: this.W * k, h: k };
  }
  /* كل الحساب يتم لكتاب عربي، والاتجاه الثاني انعكاس له */
  flipX(px) { return this.mir ? this.w - px : px; }
  worldX(px) { return (px - this.w / 2) / this.ppu + this.camX; }
  worldY(py) { return clamp((this.h / 2 - py) / this.ppu + this.cam.position.y + .5, 0, 1); }

  /* ---------- الصفحات الظاهرة ---------- */
  cover(side) { return this.covers[side].blob ? side : null; }
  faces(k) {
    if (k === 0) return [this.cover('front'), null];
    if (k === this.total - 1) return [null, this.cover('back')];
    return [this.pages[2 * k - 2] || null, this.pages[2 * k - 1] || null];
  }
  /* رقم الصفحة الظاهرة على كل جهة، أو null */
  spread() {
    const L = 2 * this.pos - 1, R = 2 * (this.pos - 1), N = this.pages.length, ok = this.pos > 0 && this.pos < this.total;
    return { L: ok && L <= N && L >= 1 ? L : null, R: ok && R >= 1 && R <= N ? R : null };
  }
  visible() {
    const s = this.spread();
    return this.single ? [s[this.focus] && { side: this.focus, num: s[this.focus] }].filter(Boolean)
      : ['R', 'L'].filter(k => s[k]).map(k => ({ side: k, num: s[k] }));
  }

  /* ---------- الحركة ---------- */
  anim(k, goal, o = {}) {
    let a = this.active.get(k);
    if (!a) { a = { p: goal ? 0 : 1, mirror: !goal, k: .55, kd: .2, v0: .05 }; this.active.set(k, a); }
    const cover = k === 0 || k === this.total - 1;
    const full = (cover ? 1250 : 950) * this.slow;
    Object.assign(a, { drag: false, from: a.p, to: goal, t0: performance.now() + (o.delay || 0), dur: Math.max(160, (o.dur || full) * (.35 + .65 * Math.abs(goal - a.p))), ease: o.ease || 'io', virtual: !!o.virtual });
    this.wake();
  }
  next() {
    if (this.single && this.focus === 'R' && this.pos < this.total - 1) { this.focus = 'L'; this.moved(); return true; }
    if (this.pos >= this.total) return false;
    this.anim(this.pos, 1); this.pos++;
    this.focus = 'R';
    if (this.single && this.pos === 1) this.focus = 'L';      // بعد الغلاف ننتقل مباشرة للصفحة الأولى
    this.moved(); return true;
  }
  prev() {
    if (this.single && this.focus === 'L' && this.pos > 1) { this.focus = 'R'; this.moved(); return true; }
    if (this.pos <= 0) return false;
    this.pos--; this.anim(this.pos, 0);
    this.focus = this.single && this.pos === this.total - 1 && this.pos > 1 ? 'R' : 'L';
    this.moved(); return true;
  }
  goPage(num) {
    if (num <= 0) return this.goPos(0, 'L');
    if (num > this.pages.length) return this.goPos(this.total, 'R');
    return num % 2 ? this.goPos((num + 1) / 2, 'L') : this.goPos(num / 2 + 1, 'R');
  }
  goPos(to, focus) {
    to = clamp(to, 0, this.total);
    const from = this.pos, d = Math.sign(to - from);
    this.focus = focus;
    if (d) {
      const list = [];
      for (let k = from; k !== to; k += d) list.push(d > 0 ? k : k - 1);
      const hidden = list.length > 7 ? new Set(list.slice(4, -3)) : new Set();
      this.pos = to;
      let delay = 0;
      for (const k of list) {
        if (hidden.has(k)) { this.anim(k, d > 0 ? 1 : 0, { virtual: true }); continue; }
        this.anim(k, d > 0 ? 1 : 0, { delay });
        delay += (k === 0 || k === this.total - 1 ? 420 : 110) * this.slow;
        if (d > 0 ? k === this.total - 2 : k === 1) delay += 320 * this.slow;   // الغلاف ينتظر الورق
      }
    }
    this.fixFocus(); this.moved();
  }
  moved() { this.panX = 0; this.restSent = false; this.need(); this.wake(); this.onChange(); }

  /* السحب بالإصبع أو الماوس: الحافة تتبع الإصبع تماماً */
  dragStart(dir, px, py) {
    px = this.flipX(px); if (this.mir) dir = -dir;
    if (this.single && ((dir > 0 && this.focus === 'R' && this.pos < this.total - 1) || (dir < 0 && this.focus === 'L' && this.pos > 1))) {
      this.drag = { pan: true, dir, px }; return true;
    }
    const k = dir > 0 ? this.pos : this.pos - 1;
    if (k < 0 || k >= this.total) return false;
    if ([...this.active.values()].some(a => a.virtual)) return false;
    let a = this.active.get(k);
    if (!a) { a = { p: dir > 0 ? 0 : 1, mirror: dir < 0, k: .72, kd: .22, v0: this.worldY(py) }; this.active.set(k, a); }
    a.drag = true; a.virtual = false;
    const cover = k === 0 || k === this.total - 1, sx = clamp(this.worldX(px), -this.W, this.W);
    this.drag = { k, a, dir, px, cover, edge: this.edgeX(a, a.p, cover), gain: clamp(2 * this.W / Math.max(.2, this.W - dir * sx), 1, this.single ? 2 : 2.2), v: 0, t: performance.now(), last: a.p };
    this.pos += dir; this.focus = dir > 0 ? 'R' : 'L';
    this.restSent = false; this.need(); this.wake(); this.onChange();
    return true;
  }
  dragMove(px) {
    const d = this.drag; if (!d) return;
    px = this.flipX(px);
    const dx = (px - d.px) / this.ppu;
    if (d.pan) { this.panX = d.dir > 0 ? clamp(-dx, -this.W, 0) : clamp(-dx, 0, this.W); return this.wake(); }
    const x = clamp(d.edge + dx * d.gain, -this.W, this.W);
    if (d.cover) d.a.p = Math.acos(clamp(-x / this.W, -1, 1)) / Math.PI;
    else { let lo = 0, hi = 1; for (let i = 0; i < 18; i++) { const m = (lo + hi) / 2; this.edgeX(d.a, m) < x ? lo = m : hi = m; } d.a.p = (lo + hi) / 2; }
    const now = performance.now(), dt = Math.max(1, now - d.t);
    d.v = d.v * .6 + (d.a.p - d.last) / dt * 400; d.last = d.a.p; d.t = now;
    this.wake();
  }
  dragEnd(cancel) {
    const d = this.drag; if (!d) return; this.drag = null;
    if (d.pan) {
      if (!cancel && Math.abs(this.panX || 0) > this.W * .16) this.focus = d.dir > 0 ? 'L' : 'R';
      return this.moved();
    }
    const moved = d.dir > 0 ? d.a.p : 1 - d.a.p, v = performance.now() - d.t > 90 ? 0 : d.v * d.dir;
    const ok = !cancel && (v > .25 || (v > -.25 && moved > .33));
    this.anim(d.k, (d.dir > 0) === ok ? 1 : 0, { ease: 'out', dur: 850 * this.slow });
    if (!ok) { this.pos -= d.dir; this.focus = d.dir > 0 ? 'L' : 'R'; }
    else if (this.single && this.pos === 1 && d.dir > 0) this.focus = 'L';
    else if (this.single && this.pos === this.total - 1 && d.dir < 0 && this.pos > 1) this.focus = 'R';
    this.fixFocus(); this.moved();
  }
  /* زاوية الورقة عند كل نقطة: الحافة تسبق والكعب يلحق = انحناء حقيقي */
  bend(a, p, u, v) {
    const P = a.mirror ? 1 - p : p;
    const t = clamp(P * (1 + a.k + a.kd) - a.k * (1 - u) - a.kd * .5 * (1 - (2 * a.v0 - 1) * (2 * v - 1)), 0, 1), q = t * t * (3 - 2 * t);
    return a.mirror ? 1 - q : q;
  }
  edgeX(a, p, cover) {
    if (cover) return -Math.cos(Math.PI * p) * this.W;
    let x = 0; for (let i = 0; i < 40; i++) x -= Math.cos(Math.PI * this.bend(a, p, (i + .5) / 40, a.v0)) * this.W / 40;
    return x;
  }
  shape(G, a, zl, zr) {
    const P = G.geo.attributes.position, N = G.geo.attributes.normal, nx = 40, ny = 10, ds = this.W / nx;
    let i = 0, lo = 9, hi = -9, hz = 0;
    for (let j = 0; j <= ny; j++) {
      let x = 0, z = 0; const v = j / ny;
      for (let s = 0; s <= nx; s++, i++) {
        const q = this.bend(a, a.p, s / nx, v), th = Math.PI * q;
        P.setZ(i, z + zl + (zr - zl) * q + .0005); P.setX(i, x);
        N.setXYZ(i, Math.sin(th), 0, Math.cos(th));
        if (x < lo) lo = x; if (x > hi) hi = x; if (z > hz) hz = z;
        const m = Math.PI * this.bend(a, a.p, (s + .5) / nx, v);
        x -= Math.cos(m) * ds; z += Math.sin(m) * ds;
      }
    }
    P.needsUpdate = N.needsUpdate = true;
    return { lo, hi, hz };
  }
  setFace(mesh, face) {
    const u = mesh.material.uniforms, t = face ? this.best(face) : null;
    u.map.value = t; u.uHas.value = t ? 1 : 0;
  }
  block(m, side, t, open) {
    const on = t > 1e-5; m.visible = on; if (!on) return;
    const { W, b } = this, sl = (Math.min(.018, t * .35) + W * t * this.ppu / this.F) * open, P = m.geometry.attributes.position;
    const i = side * W, o = side * (W + sl), z0 = b, z1 = b + t, h = .5;
    const v = [o, -h, z0, o, h, z0, i, h, z1, i, -h, z1,  0, -h, z0, o, -h, z0, i, -h, z1, 0, -h, z1,  0, h, z0, o, h, z0, i, h, z1, 0, h, z1];
    P.array.set(v); P.needsUpdate = true;
    m.material.uniforms.uN.value = Math.max(5, Math.min(90, t / this.T * Math.max(6, this.n)));
  }
  draw() {
    const { n, b, T, active } = this, last = this.total - 1;
    let L = this.pos, R = this.pos - 1;
    while (active.has(L) && L <= last) L++;
    while (active.has(R) && R >= 0) R--;
    // أوراق فوق ورقة متحركة ما زالت في مكانها
    for (const k of active.keys()) { if (k >= L) L = k + 1; if (k <= R) R = k - 1; }
    const per = n ? T / n : 0;
    const nl = clamp(n - Math.max(L, 1) + 1, 0, n), nr = clamp(R, 0, n);
    const p0 = this.prog(0), pl = this.prog(last);
    this.tl = nl * per; this.tr = nr * per;
    const f = k => this.faces(k);
    this.left.visible = nl > 0; this.right.visible = nr > 0;
    if (nl) { this.left.position.z = b + this.tl; this.setFace(this.left, f(L < 1 ? 1 : L)[0]); }
    if (nr) { this.right.position.z = b + this.tr; this.setFace(this.right, f(Math.min(R, n))[1]); }
    this.block(this.stackL, -1, this.tl, this.openness); this.block(this.stackR, 1, this.tr, this.openness);

    let lo = 9, hi = -9, hz = 0, used = 0;
    this.pool.forEach(G => { G.visible = false; });
    for (const [k, a] of active) {
      if (a.virtual) continue;
      if (k === 0 || k === last) {
        const x = -Math.cos(Math.PI * a.p) * this.W;
        lo = Math.min(lo, x, 0); hi = Math.max(hi, x, 0); hz = Math.max(hz, Math.sin(Math.PI * a.p) * this.W); continue;
      }
      const G = this.pool[used++]; if (!G) continue;
      G.visible = true;
      const s = this.shape(G, a, b + (n - k + 1) * per, b + k * per), [ff, bf] = f(k);
      this.setFace(G.faces[0], ff); this.setFace(G.faces[1], bf);
      lo = Math.min(lo, s.lo); hi = Math.max(hi, s.hi); hz = Math.max(hz, s.hz);
    }
    const shade = m => m.material.uniforms.uSh.value.set(lo, hi, .03 + hz * .3, hz ? .42 * Math.min(1, hz * 5) : 0);
    // الغلافان: لوحان صلبان يدوران حول الكعب
    const lerp = (x, y, p) => x + (y - x) * p;
    for (const [G, p, zl, zr] of [[this.front, p0, b * 1.5 + T, b / 2], [this.back, pl, b / 2, b * 1.5 + T]]) {
      G.rotation.y = Math.PI * p; G.position.z = lerp(zl, zr, p);
      for (const m of G.faces) { m.material.uniforms.uRot.value = G.rotation.y; shade(m); }
    }
    if (!this.shown && (!this.cover('front') || this.best('front'))) { this.shown = true; this.canvas.classList.add('in'); }   // يظهر الكتاب جاهزاً مع غلافه
    for (const [m, side] of [[this.front.faces[0], 'front'], [this.back.faces[1], 'back']]) {
      this.setFace(m, this.cover(side)); m.material.uniforms.uPaper.value.set(this.cover(side) ? '#14100b' : '#4a3722');
    }
    if (active.has(0)) this.front.faces.forEach(m => { m.material.uniforms.uSh.value.w = 0; });
    if (active.has(last)) this.back.faces.forEach(m => { m.material.uniforms.uSh.value.w = 0; });
    shade(this.left); shade(this.right);
    // الكعب
    const Th = T + 2 * b;
    if (this.spineT !== Th) {
      this.spineT = Th; const P = [], U = [], I = [], m = 16, bulge = Math.min(.03, Th * .45);
      for (let i = 0; i <= m; i++) { const f = Math.PI * i / m, z = (1 - Math.cos(f)) / 2 * Th, x = Math.sin(f) * bulge; P.push(x, -this.Hb / 2, z, x, this.Hb / 2, z); U.push(i / m, 0, i / m, 1); if (i < m) { const q = i * 2; I.push(q, q + 1, q + 3, q, q + 3, q + 2); } }
      const g = this.spine.geometry; g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I);
    }
    const end = pl > 0;
    this.spine.scale.x = end ? -1 : 1;
    this.spine.rotation.y = (end ? -(1 - pl) : p0) * Math.PI / 2;
    this.spine.position.z = this.openness > .99 ? -.004 : 0;
    this.spine.visible = this.openness < .97;
    const cover = (p, side) => side < 0 ? 1 - p : p;
    const gl = Math.max(cover(p0, -1) > .5 ? 1 : 0, cover(pl, -1)), gr = Math.max(p0, 0);
    this.ground.material.uniforms.uR.value.set(-this.Wb * Math.max(gl, 1 - pl), this.Wb * gr, this.Hb / 2, 0);
    this.r.render(this.scene, this.cam);
  }
  wake() { if (!this.raf && this.w && this.ratio) { this.lt = 0; this.raf = requestAnimationFrame(this.tick); } }
  tick(now) {
    this.raf = 0;
    if (this.paused) return;
    const t = performance.now(), dt = this.lt ? Math.min(.05, (t - this.lt) / 1000) : .016; this.lt = t;
    let real = 0;
    for (const [k, a] of this.active) {
      if (a.drag || a.virtual) { if (a.drag) real++; continue; }
      const u = (t - a.t0) / a.dur;
      if (u >= 1) { this.active.delete(k); continue; }
      real++;
      const e = u <= 0 ? 0 : a.ease === 'out' ? 1 - Math.pow(1 - u, 3) : u < .5 ? 2 * u * u * (1.5 - u) * 1 + 0 : 1 - 2 * (1 - u) * (1 - u) * (1.5 - (1 - u));
      a.p = a.from + (a.to - a.from) * clamp(e, 0, 1);
    }
    if (!real) for (const [k, a] of this.active) if (a.virtual) this.active.delete(k);
    this.place(dt); this.draw(); this.onFrame();
    if (this.active.size ? [...this.active.values()].some(a => !a.drag) || !this.settled : !this.settled) this.raf = requestAnimationFrame(this.tick);
    else this.lt = 0;
    if (this.resting && !this.restSent && !this.drag) { this.restSent = true; this.onRest(); this.pump(); }
  }

  /* ---------- الصور في ذاكرة الرسم: المصغّرة أولاً ثم الكاملة، والبعيد يُحذف ---------- */
  key(face) { return face === 'front' ? 'c:front:' + this.covers.front.key : face === 'back' ? 'c:back:' + this.covers.back.key : face.id + ':' + (face.rev || 0); }
  best(face) {
    const e = this.tex.get(this.key(face)); if (!e) { this.need(); return null; }
    return (e.full && e.full.t) || (e.thumb && e.thumb.t) || null;
  }
  needH() {
    const px = (this.ppu || 600) * this.dpr * 1.4;
    return Math.round(Math.min(px, this.mobile ? 2600 : 4096, this.r.capabilities.maxTextureSize));
  }
  /* ترتيب التحميل حسب القرب من الصفحة المفتوحة */
  wants() {
    const out = [], seen = new Set(), near = this.mobile ? 1 : 2;
    for (let d = 0; d <= 4; d++) for (const k of d ? [this.pos + d, this.pos - 1 - d] : [this.pos - 1, this.pos]) {
      if (k < 0 || k >= this.total) continue;
      const fs = this.faces(k);
      for (const f of fs) if (f && !seen.has(f)) { seen.add(f); out.push({ f, far: d > 1, full: d < near || (d === near && f === fs[k >= this.pos ? 0 : 1]) }); }
    }
    for (const k of this.active.keys()) for (const f of this.faces(k)) if (f && !seen.has(f)) { seen.add(f); out.push({ f, full: false }); }
    for (const f of [this.cover('front'), this.cover('back')]) if (f && !seen.has(f)) out.push({ f, full: false });
    return out;
  }
  need() { if (!this.needT) this.needT = setTimeout(() => { this.needT = 0; this.pump(); }, 0); }
  async pump() {
    if (this.pumping) { this.again = true; return; }
    if (!this.covers || !this.w || this.paused) return;
    this.pumping = true;
    try {
      do {
        this.again = false;
        const list = this.wants(), H = this.needH(), keep = new Map(list.map(x => [this.key(x.f), x]));
        for (const [k, e] of this.tex) {
          const w = keep.get(k);
          if (!w || !w.full) if (e.full) { e.full.t.dispose(); e.full = null; }
          if (!w && !k.startsWith('c:')) { e.thumb?.t.dispose(); this.tex.delete(k); }
        }
        const jobs = [...list.map(x => ({ ...x, full: false })), ...list.filter(x => x.full).map(x => ({ ...x }))];
        for (const j of jobs) {
          const k = this.key(j.f); let e = this.tex.get(k); if (!e) this.tex.set(k, e = {});
          const size = j.full ? H : 440;
          if (j.full ? e.full && (e.full.h >= H * .85 || e.full.max) : e.thumb || e.full || e.bad) continue;
          if (j.full && e.bad) continue;
          if ((j.full || j.far) && this.active.size) { this.again = false; break; }       // لا نرفع صوراً ثقيلة أثناء الحركة
          try {
            const c = await this.paint(j.f, size, !j.full);
            while (j.full && this.active.size) await new Promise(r => setTimeout(r, 60));   // الرفع بعد ما تستقر الورقة
            if (this.tex.get(k) !== e) { c.free(); continue; }
            const t = new THREE.Texture(c.img); t.flipY = !c.flipped; t.needsUpdate = true;
            t.anisotropy = Math.min(8, this.r.capabilities.getMaxAnisotropy()); t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
            this.r.initTexture(t);
            const o = { t, h: c.h, max: c.h < size * .99 };
            c.free();                                              // نحرّر ذاكرة اللوحة فوراً
            if (j.full) { e.full?.t.dispose(); e.full = o; } else e.thumb = o;
            this.wake();
          } catch (err) { e.bad = true; console.warn('page image', err); }
          if (this.again) break;
        }
      } while (this.again);
    } finally { this.pumping = false; }
  }
  async paint(face, H, small) {
    if (typeof face !== 'string') {
      const full = Math.max(face.h, face.w / this.ratio);
      return Img.render(await Img.pageJob(face, this.ratio, small ? H : Math.min(H, Math.max(900, full)), this.paper, small));
    }
    const cv = this.covers[face];
    H = Math.round(small ? H : Math.min(H, Math.max(900, cv.h * 1.02)));
    // أي فرق بالمقاس يكون عند الكعب
    return Img.render({ W: Math.round(H * this.ratio), H, paper: '#14100b', src: cv.blob, dims: { w: cv.w, h: cv.h }, ax: (face === 'front') === !this.mir ? 0 : 1, media: [] });
  }
  cleanTextures() {
    const ok = new Set(this.pages.map(p => this.key(p)).concat(this.key('front'), this.key('back')));
    for (const [k, e] of this.tex) if (!ok.has(k)) { e.full?.t.dispose(); e.thumb?.t.dispose(); this.tex.delete(k); }
  }
  dropTextures() { for (const e of this.tex.values()) { e.full?.t.dispose(); e.thumb?.t.dispose(); } this.tex.clear(); }
  pause(v) { this.paused = v; if (!v) { this.lt = 0; this.need(); this.wake(); } }
}
