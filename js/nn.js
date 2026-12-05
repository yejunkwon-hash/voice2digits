/* 다층 퍼셉트론: 320 → 24 → 24 → 10, 모든 뉴런에 편향, 활성화는 시그모이드.
   손실은 L = (1/2)Σ_k (a_k − y_k)², 선택된 표본 전체에 대한 평균.           */
(function (root) {
  'use strict';
  const SHAPE = [320, 24, 24, 10];

  const sig = z => 1 / (1 + Math.exp(-z));

  // 시드 고정 난수 — 같은 씨앗이면 같은 초기값. 초기값 비교 실험에 쓴다.
  function rng(seed) {
    let s = seed >>> 0 || 1;
    return () => (s ^= s << 13, s >>>= 0, s ^= s >> 17, s ^= s << 5, s >>>= 0, s / 4294967296);
  }

  function init(seed) {
    const r = rng(seed);
    const W = [], b = [];
    for (let l = 0; l < SHAPE.length - 1; l++) {
      const fi = SHAPE[l], fo = SHAPE[l + 1];
      const lim = Math.sqrt(6 / (fi + fo));           // 작고, 서로 다른 값
      const w = new Float64Array(fo * fi);
      for (let i = 0; i < w.length; i++) w[i] = (r() * 2 - 1) * lim;
      W.push(w); b.push(new Float64Array(fo));
    }
    return { W, b, shape: SHAPE.slice(), seed };
  }

  // 순전파. 각 층의 활성값을 모두 돌려준다(역전파에 필요).
  function forward(m, x) {
    const a = [x];
    for (let l = 0; l < m.W.length; l++) {
      const fi = m.shape[l], fo = m.shape[l + 1];
      const w = m.W[l], bb = m.b[l], prev = a[l], out = new Float64Array(fo);
      for (let j = 0; j < fo; j++) {
        let z = bb[j], base = j * fi;
        for (let i = 0; i < fi; i++) z += w[base + i] * prev[i];
        out[j] = sig(z);
      }
      a.push(out);
    }
    return a;
  }

  const predict = (m, x) => forward(m, x)[3];

  function zeroGrad(m) {
    return { W: m.W.map(w => new Float64Array(w.length)), b: m.b.map(v => new Float64Array(v.length)) };
  }

  /* 한 표본의 기울기를 g에 누적하고 손실을 돌려준다.
     δ⁽ᴸ⁾ = (a⁽ᴸ⁾ − y) ⊙ a⁽ᴸ⁾(1 − a⁽ᴸ⁾)
     δ⁽ˡ⁾ = (Wᵀ⁽ˡ⁺¹⁾ δ⁽ˡ⁺¹⁾) ⊙ a⁽ˡ⁾(1 − a⁽ˡ⁾)                                */
  function accumulate(m, g, x, digit) {
    const a = forward(m, x), out = a[3];
    let loss = 0;
    let delta = new Float64Array(10);
    for (let k = 0; k < 10; k++) {
      const y = k === digit ? 1 : 0, e = out[k] - y;
      loss += 0.5 * e * e;
      delta[k] = e * out[k] * (1 - out[k]);
    }
    for (let l = m.W.length - 1; l >= 0; l--) {
      const fi = m.shape[l], fo = m.shape[l + 1], prev = a[l];
      const gw = g.W[l], gb = g.b[l];
      for (let j = 0; j < fo; j++) {
        const d = delta[j], base = j * fi;
        gb[j] += d;
        for (let i = 0; i < fi; i++) gw[base + i] += d * prev[i];
      }
      if (l > 0) {
        const w = m.W[l], nd = new Float64Array(fi);
        for (let i = 0; i < fi; i++) {
          let s = 0;
          for (let j = 0; j < fo; j++) s += w[j * fi + i] * delta[j];
          nd[i] = s * prev[i] * (1 - prev[i]);
        }
        delta = nd;
      }
    }
    return loss;
  }

  // 전체 표본 1회(1 에폭) 경사하강. 평균 손실을 돌려준다.
  function step(m, samples, lr) {
    const g = zeroGrad(m);
    let loss = 0;
    for (const s of samples) loss += accumulate(m, g, s.v, s.digit);
    const n = samples.length || 1, k = lr / n;
    for (let l = 0; l < m.W.length; l++) {
      const w = m.W[l], gw = g.W[l], bb = m.b[l], gb = g.b[l];
      for (let i = 0; i < w.length; i++) w[i] -= k * gw[i];
      for (let j = 0; j < bb.length; j++) bb[j] -= k * gb[j];
    }
    return loss / n;
  }

  function evaluate(m, samples) {
    let loss = 0, hit = 0;
    for (const s of samples) {
      const o = predict(m, s.v);
      let best = 0;
      for (let k = 0; k < 10; k++) {
        const y = k === s.digit ? 1 : 0, e = o[k] - y;
        loss += 0.5 * e * e;
        if (o[k] > o[best]) best = k;
      }
      if (best === s.digit) hit++;
    }
    const n = samples.length || 1;
    return { loss: loss / n, acc: hit / n };
  }

  // 수치미분으로 역전파 기울기를 검증한다. 두 값이 거의 같아야 식이 옳다.
  function gradCheck(m, samples, eps) {
    eps = eps || 1e-5;
    const g = zeroGrad(m);
    for (const s of samples) accumulate(m, g, s.v, s.digit);
    const L = ss => ss.reduce((t, s) => {
      const o = predict(m, s.v); let v = 0;
      for (let k = 0; k < 10; k++) { const e = o[k] - (k === s.digit ? 1 : 0); v += 0.5 * e * e; }
      return t + v;
    }, 0);
    let worst = 0;
    for (let l = 0; l < m.W.length; l++) {
      for (let t = 0; t < 12; t++) {
        const i = Math.floor(Math.random() * m.W[l].length), old = m.W[l][i];
        m.W[l][i] = old + eps; const p = L(samples);
        m.W[l][i] = old - eps; const q = L(samples);
        m.W[l][i] = old;
        const num = (p - q) / (2 * eps), ana = g.W[l][i];
        const rel = Math.abs(num - ana) / Math.max(1e-8, Math.abs(num) + Math.abs(ana));
        if (rel > worst) worst = rel;
      }
    }
    return worst;
  }

  const api = { SHAPE, sig, rng, init, forward, predict, step, evaluate, gradCheck, zeroGrad, accumulate };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.NN = api;
})(typeof window !== 'undefined' ? window : globalThis);
