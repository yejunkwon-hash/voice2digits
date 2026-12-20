/* 학습 엔진 — 브라우저 Web Worker(train-worker.js)와 Node 서버(compute/)가 같은 파일을 쓴다.

   하는 일은 nn.js 의 step() 과 똑같다. 다만 빠르게 하려고
   ① 기울기 계산 핵심을 WebAssembly SIMD(kernel/kernel.c)로 돌리고 — 안 되는 브라우저는 JS 로,
   ② 표본마다 배열을 새로 만들지 않고 미리 잡아 둔 버퍼를 다시 쓴다.
   식과 계산 순서가 같아서 결과는 nn.js 와 반올림 차이(1e-16 정도)만 난다.

   학습 순서도 예전 화면과 같다:
   처음 가중치 씨앗 1~6 중 출발 손실이 가장 낮은 것 → 학습률 후보 6개를 12회씩 시험 → 전체 배치 경사하강. */
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports && typeof require === 'function';
  const NN  = isNode ? require('./nn.js') : root.NN;
  const B64 = isNode ? require('./kernel-wasm.js') : root.VD_KERNEL_WASM;

  const LR_CANDS = [0.3, 0.6, 1.2, 2.5, 5, 10];
  const LR_PROBE = 12;
  const SEEDS = 6;

  /* ---------- 준비: WASM 을 컴파일해 둔다. 안 되면 JS ---------- */
  let wasmModule = null, kind = null;
  function bytesOf(b64) {
    if (isNode) return new Uint8Array(Buffer.from(b64, 'base64'));
    const s = atob(b64), u = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
    return u;
  }
  async function init(opt) {
    if (kind && !(opt && opt.force)) return kind;
    wasmModule = null; kind = 'js';
    if (opt && opt.js) return kind;
    try {
      if (typeof WebAssembly === 'undefined' || !B64) throw 0;
      const bytes = bytesOf(B64);
      if (!WebAssembly.validate(bytes)) throw 0;           // SIMD 를 모르는 엔진이면 false
      wasmModule = await WebAssembly.compile(bytes);
      kind = 'wasm-simd';
    } catch (e) { wasmModule = null; kind = 'js'; }
    return kind;
  }

  /* ---------- 표본 → 연속된 배열 ---------- */
  function pack(samples, n0) {
    const N = samples.length, X = new Float64Array(N * n0), Y = new Uint8Array(N);
    for (let k = 0; k < N; k++) { X.set(samples[k].v, k * n0); Y[k] = samples[k].digit; }
    return { X, Y, N };
  }
  const sizesOf = sh => [sh[1] * sh[0], sh[1], sh[2] * sh[1], sh[2], sh[3] * sh[2], sh[3]];
  const paramsOf = m => [m.W[0], m.b[0], m.W[1], m.b[1], m.W[2], m.b[2]];

  /* 계산 핵심 만들기. kernel.grad(model) 은 표본 N개의 손실 합을 돌려주고,
     기울기 합을 kernel.grads = [∂W¹, ∂b¹, ∂W², ∂b², ∂W³, ∂b³] 에 쓴다. */
  function createKernel(shape, X, Y, N) {
    if (!shape || shape.length !== 4) throw new Error('층이 4개(입력·은닉·은닉·출력)인 모델만 됩니다');
    return wasmModule ? wasmKernel(shape, X, Y, N) : jsKernel(shape, X, Y, N);
  }

  function wasmKernel(shape, X, Y, N) {
    const [n0, n1, n2, n3] = shape, sz = sizesOf(shape);
    let off = 1 << 17;                          // 앞쪽 128KB 는 wasm 스택 자리
    const al = (n, b) => { const p = off; off += Math.ceil(n * b / 16) * 16; return p; };
    const pX = al(N * n0, 8), pY = al(N, 1);
    const pP = sz.map(s => al(s, 8)), pG = sz.map(s => al(s, 8));
    const pS = [n1, n2, n3, n1, n2, n3].map(s => al(s, 8));
    const mem = new WebAssembly.Memory({ initial: Math.ceil(off / 65536) + 1 });
    const inst = new WebAssembly.Instance(wasmModule, { env: { memory: mem } });
    new Float64Array(mem.buffer, pX, N * n0).set(X.subarray(0, N * n0));
    new Uint8Array(mem.buffer, pY, N).set(Y.subarray(0, N));
    const P = sz.map((s, i) => new Float64Array(mem.buffer, pP[i], s));
    const grads = sz.map((s, i) => new Float64Array(mem.buffer, pG[i], s));
    const fn = inst.exports.grad;
    return {
      N, grads, kind: 'wasm-simd',
      grad(m) {
        const src = paramsOf(m);
        for (let i = 0; i < 6; i++) P[i].set(src[i]);
        return fn(N, n0, n1, n2, n3, pX, pY, pP[0], pP[1], pP[2], pP[3], pP[4], pP[5],
                  pG[0], pG[1], pG[2], pG[3], pG[4], pG[5], pS[0], pS[1], pS[2], pS[3], pS[4], pS[5]);
      }
    };
  }

  /* JS 판: nn.js 의 accumulate() 를 버퍼 재사용으로 옮긴 것. 결과가 nn.js 와 비트 단위로 같다. */
  function jsKernel(shape, X, Y, N) {
    const [n0, n1, n2, n3] = shape, sz = sizesOf(shape);
    const a1 = new Float64Array(n1), a2 = new Float64Array(n2), a3 = new Float64Array(n3);
    const d1 = new Float64Array(n1), d2 = new Float64Array(n2), d3 = new Float64Array(n3);
    const grads = sz.map(s => new Float64Array(s));
    return {
      N, grads, kind: 'js',
      grad(m) {
        const [W1, W2, W3] = m.W, [b1, b2, b3] = m.b;
        const [g1, h1, g2, h2, g3, h3] = grads;
        for (const g of grads) g.fill(0);
        let loss = 0;
        for (let n = 0; n < N; n++) {
          const off = n * n0;
          for (let j = 0; j < n1; j++) { let z = b1[j]; const base = j * n0;
            for (let i = 0; i < n0; i++) z += W1[base + i] * X[off + i];
            a1[j] = 1 / (1 + Math.exp(-z)); }
          for (let j = 0; j < n2; j++) { let z = b2[j]; const base = j * n1;
            for (let i = 0; i < n1; i++) z += W2[base + i] * a1[i];
            a2[j] = 1 / (1 + Math.exp(-z)); }
          for (let j = 0; j < n3; j++) { let z = b3[j]; const base = j * n2;
            for (let i = 0; i < n2; i++) z += W3[base + i] * a2[i];
            a3[j] = 1 / (1 + Math.exp(-z)); }
          const y = Y[n];
          let ls = 0;                                    // 표본 하나의 손실을 먼저 더한 뒤 합에 넣는다(nn.js 와 같은 순서)
          for (let k = 0; k < n3; k++) {
            const e = a3[k] - (k === y ? 1 : 0);
            ls += 0.5 * e * e; d3[k] = e * a3[k] * (1 - a3[k]);
          }
          loss += ls;
          for (let j = 0; j < n3; j++) { const d = d3[j], base = j * n2; h3[j] += d;
            for (let i = 0; i < n2; i++) g3[base + i] += d * a2[i]; }
          for (let i = 0; i < n2; i++) { let s = 0;
            for (let j = 0; j < n3; j++) s += W3[j * n2 + i] * d3[j];
            d2[i] = s * a2[i] * (1 - a2[i]); }
          for (let j = 0; j < n2; j++) { const d = d2[j], base = j * n1; h2[j] += d;
            for (let i = 0; i < n1; i++) g2[base + i] += d * a1[i]; }
          for (let i = 0; i < n1; i++) { let s = 0;
            for (let j = 0; j < n2; j++) s += W2[j * n1 + i] * d2[j];
            d1[i] = s * a1[i] * (1 - a1[i]); }
          for (let j = 0; j < n1; j++) { const d = d1[j], base = j * n0; h1[j] += d;
            for (let i = 0; i < n0; i++) g1[base + i] += d * X[off + i]; }
        }
        return loss;
      }
    };
  }

  /* ---------- 모델 다루기 ---------- */
  function clone(m) {
    return { W: m.W.map(w => Float64Array.from(w)), b: m.b.map(v => Float64Array.from(v)),
             shape: m.shape.slice(), seed: m.seed };
  }
  // w ← w − (η/N)·Σ∇
  function apply(m, grads, k) {
    for (let l = 0; l < 3; l++) {
      const w = m.W[l], g = grads[2 * l], b = m.b[l], h = grads[2 * l + 1];
      for (let i = 0; i < w.length; i++) w[i] -= k * g[i];
      for (let j = 0; j < b.length; j++) b[j] -= k * h[j];
    }
  }
  function finite(m) {
    for (const arr of [...m.W, ...m.b]) for (let i = 0; i < arr.length; i++) if (!Number.isFinite(arr[i])) return false;
    return true;
  }
  // 정확도·손실 — nn.js 의 evaluate() 와 같고, 표본 대신 연속 배열을 받는다
  function evaluate(m, X, Y, N) {
    const n0 = m.shape[0];
    let loss = 0, hit = 0;
    for (let k = 0; k < N; k++) {
      const o = NN.predict(m, X.subarray(k * n0, (k + 1) * n0));
      let best = 0;
      for (let c = 0; c < 10; c++) {
        const e = o[c] - (c === Y[k] ? 1 : 0); loss += 0.5 * e * e;
        if (o[c] > o[best]) best = c;
      }
      if (best === Y[k]) hit++;
    }
    return { loss: loss / (N || 1), acc: hit / (N || 1) };
  }

  /* ---------- 학습 순서 (제너레이터) ----------
     o = { gradSum(model) → 손실 합, grads, N, fresh, epochs, model, lr, seed, state }
     내놓는 것: {type:'phase', phase:'seed'|'lr'|'train'} · {type:'picked', seed, lr, auto}
               · {type:'epoch', loss} · {type:'tick'}(시험 계산 한 번)
     o.state.model 에 지금 학습 중인 모델이 들어 있어, 중간에 멈춰도 그 순간의 가중치를 꺼낼 수 있다. */
  function* session(o) {
    const st = o.state || {};
    const step = (m, lr) => { const L = o.gradSum(m) / o.N; apply(m, o.grads, lr / o.N); return L; };
    function* probe(make) {                     // 학습률 후보를 12회씩 돌려 보고 손실이 가장 낮은 것
      let best = LR_CANDS[0], bestL = Infinity;
      for (const lr of LR_CANDS) {
        const m = make(); let L = Infinity;
        for (let e = 0; e < LR_PROBE; e++) { L = step(m, lr); yield { type: 'tick' }; }
        if (Number.isFinite(L) && L < bestL) { bestL = L; best = lr; }   // 발산(NaN)한 후보는 버린다
      }
      return best;
    }
    let model = o.fresh ? null : o.model, lr = o.fresh ? null : o.lr, seed = o.fresh ? null : o.seed;
    if (!model) {
      yield { type: 'phase', phase: 'seed' };
      let best = 1, bestL = Infinity;
      for (let s = 1; s <= SEEDS; s++) {
        const L = o.gradSum(NN.init(s)) / o.N;
        if (L < bestL) { bestL = L; best = s; }
        yield { type: 'tick' };
      }
      seed = best;
      yield { type: 'phase', phase: 'lr' };
      lr = yield* probe(() => NN.init(seed));
      model = NN.init(seed);
      yield { type: 'picked', seed, lr, auto: 'both' };
    } else if (!(lr > 0)) {                     // 불러온 모델에 학습률 기록이 없을 때: 지금 가중치에서 시험
      yield { type: 'phase', phase: 'lr' };
      lr = yield* probe(() => clone(model));
      yield { type: 'picked', seed, lr, auto: 'lr' };
    }
    st.model = model; st.lr = lr; st.seed = seed; st.diverged = false;
    yield { type: 'phase', phase: 'train' };
    for (let e = 0; e < o.epochs; e++) {
      const L = step(model, lr);
      yield { type: 'epoch', loss: L };
      if (!Number.isFinite(L)) { st.diverged = true; break; }
    }
    return { model, lr, seed, diverged: st.diverged };
  }

  /* 비동기 진행기 — 브라우저용. 40ms 마다 이벤트 루프에 양보해서 '멈춤' 메시지를 받는다.
     h = { onEvent(ev), onProgress(losses[]), shouldStop(), pause() → Promise } */
  async function run(gen, h) {
    const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
    let buf = [], tPost = now(), tYield = now();
    const flush = () => { if (buf.length) { h.onProgress(buf); buf = []; } tPost = now(); };
    for (;;) {
      const r = gen.next();
      if (r.done) { flush(); return Object.assign({ stopped: false }, r.value); }
      const ev = r.value;
      if (ev.type === 'epoch') buf.push(ev.loss);
      else if (ev.type !== 'tick') { flush(); h.onEvent(ev); }
      const t = now();
      if (buf.length && t - tPost >= 80) flush();
      if (t - tYield >= 40) {
        await h.pause(); tYield = now();
        if (h.shouldStop()) { flush(); return { stopped: true }; }
      }
    }
  }

  const api = { init, kind: () => kind, pack, createKernel, session, run, clone, apply, finite, evaluate,
                sizesOf, paramsOf, LR_CANDS, LR_PROBE, SEEDS };
  if (isNode) module.exports = api; else root.Engine = api;
})(typeof self !== 'undefined' ? self : globalThis);
