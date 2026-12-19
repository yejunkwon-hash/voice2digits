/* 모델 파일 — 학습한 가중치를 내보내고 다시 불러오는 형식.  (브라우저·서버 공용)

   형식 이름 "voice-digits-model", 버전 1. 확장자는 .json (UTF-8 JSON).
   {
     "format": "voice-digits-model", "version": 1, "savedAt": "...",
     "network":  { "shape": [320,24,24,10], "activation": "sigmoid", "loss": "half-squared-error" },
     "input":    { "bands": 20, "frames": 16, "order": "time-major", "range": [0,1] },
     "training": { "epochs", "learningRate", "seed", "samples", "loss", "accuracy",
                   "computedOn", "datasets": [{ "no", "count" }], "lossHistory": [...] },   ← 모두 없어도 됨
     "layers": [ { "name": "...", "W": [[…], …], "b": […] }, × 3 ]
   }
   W 는 행이 출력 뉴런, 열이 입력 — 유도 과정의 W⁽ˡ⁾ⱼᵢ 와 같은 배치(W[j][i]).
   한 줄로 펼친 배열(길이 출력×입력)도 받는다.                                           */
(function (root) {
  'use strict';
  const FORMAT = 'voice-digits-model', VERSION = 1;
  const SUP = '¹²³';

  function layerName(shape, l) {
    const lab = ['입력', '은닉', '은닉', '출력'];
    return `W${SUP[l]}, b${SUP[l]} — ${lab[l]} ${shape[l]} → ${lab[l + 1]} ${shape[l + 1]}`;
  }

  /* 모델 + 기록 → 파일 내용(객체) */
  function build(m, meta) {
    meta = meta || {};
    const sh = m.shape;
    const layers = m.W.map((w, l) => {
      const fi = sh[l], fo = sh[l + 1], rows = [];
      for (let j = 0; j < fo; j++) rows.push(Array.from(w.subarray ? w.subarray(j * fi, (j + 1) * fi) : w.slice(j * fi, (j + 1) * fi)));
      return { name: layerName(sh, l), W: rows, b: Array.from(m.b[l]) };
    });
    const tr = {};
    const put = (k, v) => { if (v !== undefined && v !== null && !(typeof v === 'number' && !Number.isFinite(v))) tr[k] = v; };
    put('epochs', meta.epochs);
    put('learningRate', meta.lr);
    put('seed', meta.seed != null ? meta.seed : m.seed);
    put('samples', meta.samples);
    put('loss', meta.loss);
    put('accuracy', meta.acc);
    put('computedOn', meta.computedOn);
    if (Array.isArray(meta.datasets) && meta.datasets.length) tr.datasets = meta.datasets;
    if (meta.hist && meta.hist.length) tr.lossHistory = Array.from(meta.hist, v => Number.isFinite(v) ? +v.toPrecision(7) : null);
    return {
      format: FORMAT, version: VERSION, savedAt: new Date().toISOString(),
      about: 'VOICE DIGITS 에서 학습한 다층 퍼셉트론의 가중치입니다. 이 앱의 학습 화면 → 모델 파일 → 불러오기로 다시 쓸 수 있습니다.',
      network: { shape: sh.slice(), activation: 'sigmoid', loss: 'half-squared-error' },
      input: meta.input || { bands: 20, frames: 16, order: 'time-major', range: [0, 1] },
      training: tr,
      layers
    };
  }

  /* 사람이 열어 보기 좋게: 숫자 배열은 한 줄, 나머지는 들여쓰기 */
  function stringify(v, ind) {
    ind = ind || '';
    const nx = ind + '  ';
    if (Array.isArray(v)) {
      if (v.every(x => typeof x === 'number' || x === null)) return '[' + v.map(x => JSON.stringify(x)).join(', ') + ']';
      if (!v.length) return '[]';
      return '[\n' + v.map(x => nx + stringify(x, nx)).join(',\n') + '\n' + ind + ']';
    }
    if (v && typeof v === 'object') {
      const ks = Object.keys(v);
      if (!ks.length) return '{}';
      return '{\n' + ks.map(k => nx + JSON.stringify(k) + ': ' + stringify(v[k], nx)).join(',\n') + '\n' + ind + '}';
    }
    return JSON.stringify(v);
  }

  /* 파일 내용(문자열 또는 객체) → { model, meta }.  잘못되면 한국어 메시지로 Error 를 던진다.
     expect = { dim: 320, out: 10, bands: 20, frames: 16 } — 이 앱과 맞는지 확인할 값 */
  function parse(src, expect) {
    expect = expect || {};
    let o = src;
    if (typeof src === 'string') {
      try { o = JSON.parse(src.replace(/^\uFEFF/, '')); }
      catch (e) { throw new Error('JSON 파일이 아니거나 깨졌습니다'); }
    }
    if (!o || typeof o !== 'object') throw new Error('내용이 비어 있습니다');
    if (o.format !== FORMAT) throw new Error('VOICE DIGITS 모델 파일이 아닙니다 (format 이 "' + FORMAT + '" 이어야 합니다)');
    if (!(o.version >= 1)) throw new Error('버전 정보가 없습니다');
    if (o.version > VERSION) throw new Error(`더 새로운 형식(버전 ${o.version})입니다. 앱을 새 판으로 바꿔 주세요`);
    const net = o.network || {};
    const sh = net.shape;
    if (!Array.isArray(sh) || sh.length !== 4 || !sh.every(n => Number.isInteger(n) && n >= 1 && n <= 4096))
      throw new Error('network.shape 는 [입력, 은닉, 은닉, 출력] 네 개의 정수여야 합니다');
    if (expect.dim && sh[0] !== expect.dim) throw new Error(`입력 개수가 다릅니다 — 파일 ${sh[0]}개, 이 앱 ${expect.dim}개`);
    if (sh[3] !== (expect.out || 10)) throw new Error(`출력 개수가 ${expect.out || 10}개(숫자 0~9)여야 합니다 — 파일 ${sh[3]}개`);
    if (sh[1] > 512 || sh[2] > 512) throw new Error('은닉층 뉴런은 512개까지 받습니다');
    if (net.activation && net.activation !== 'sigmoid') throw new Error(`활성화 함수가 다릅니다 (${net.activation}) — 이 앱은 시그모이드만 씁니다`);
    const inp = o.input || {};
    if (expect.bands && inp.bands != null && inp.bands !== expect.bands)
      throw new Error(`소리를 숫자로 바꾸는 방식이 다릅니다 — 멜 대역 파일 ${inp.bands}개, 이 앱 ${expect.bands}개`);
    if (expect.frames && inp.frames != null && inp.frames !== expect.frames)
      throw new Error(`소리를 숫자로 바꾸는 방식이 다릅니다 — 시간 구간 파일 ${inp.frames}개, 이 앱 ${expect.frames}개`);
    if (!Array.isArray(o.layers) || o.layers.length !== 3) throw new Error('layers 에 층 3개의 W, b 가 있어야 합니다');

    const W = [], b = [];
    const isNum = x => typeof x === 'number' && Number.isFinite(x);   // 문자열 "0.1", null, true 는 받지 않는다
    for (let l = 0; l < 3; l++) {
      const fi = sh[l], fo = sh[l + 1], L = o.layers[l] || {}, tag = `${l + 1}번째 층`;
      const w = new Float64Array(fo * fi);
      if (Array.isArray(L.W) && L.W.length === fo && L.W.every(Array.isArray)) {
        for (let j = 0; j < fo; j++) {
          const row = L.W[j];
          if (row.length !== fi) throw new Error(`${tag} W 의 ${j + 1}번째 행이 ${row.length}칸입니다 — ${fi}칸이어야 합니다`);
          for (let i = 0; i < fi; i++) {
            if (!isNum(row[i])) throw new Error(`${tag} W 에 숫자가 아닌 값이 있습니다 (${j + 1}행 ${i + 1}열)`);
            w[j * fi + i] = row[i];
          }
        }
      } else if (Array.isArray(L.W) && L.W.length === fo * fi && !L.W.some(Array.isArray)) {
        for (let k = 0; k < w.length; k++) {
          if (!isNum(L.W[k])) throw new Error(`${tag} W 에 숫자가 아닌 값이 있습니다 (${k + 1}번째)`);
          w[k] = L.W[k];
        }
      } else throw new Error(`${tag} W 는 ${fo}행 × ${fi}열이어야 합니다`);
      if (!Array.isArray(L.b) || L.b.length !== fo) throw new Error(`${tag} b 는 ${fo}개여야 합니다`);
      if (!L.b.every(isNum)) throw new Error(`${tag} b 에 숫자가 아닌 값이 있습니다`);
      W.push(w); b.push(Float64Array.from(L.b));
    }

    const t = o.training || {};
    const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : null);
    const meta = {
      epochs: Number.isInteger(t.epochs) && t.epochs >= 0 ? t.epochs : null,
      lr: num(t.learningRate) > 0 && t.learningRate <= 1000 ? t.learningRate : null,
      seed: Number.isInteger(t.seed) ? t.seed : null,
      samples: Number.isInteger(t.samples) && t.samples >= 0 ? t.samples : null,
      loss: num(t.loss), acc: num(t.accuracy) != null && t.accuracy >= 0 && t.accuracy <= 1 ? t.accuracy : null,
      computedOn: typeof t.computedOn === 'string' ? t.computedOn.slice(0, 40) : null,
      datasets: Array.isArray(t.datasets) ? t.datasets.slice(0, 500).filter(d => d && Number.isFinite(d.no))
                                              .map(d => ({ no: d.no, count: Number.isFinite(d.count) ? d.count : null })) : null,
      hist: Array.isArray(t.lossHistory) ? t.lossHistory.slice(0, 200000).filter(v => typeof v === 'number' && Number.isFinite(v)) : null,
      savedAt: typeof o.savedAt === 'string' ? o.savedAt : null
    };
    const model = { W, b, shape: sh.slice(), seed: meta.seed };
    return { model, meta, count: W.reduce((a, w) => a + w.length, 0) + b.reduce((a, v) => a + v.length, 0) };
  }

  const api = { FORMAT, VERSION, build, stringify, parse };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.ModelFile = api;
})(typeof self !== 'undefined' ? self : globalThis);
