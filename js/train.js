'use strict';
/* 자료 선택 · 경사하강 학습 · 손실 그래프 · 구조와 유도 · 모델 파일 */
const TR = { rows: [], sel: new Set(), samples: [], model: null, hist: [],
             running: false, job: null, run: null, lastEval: null, stoppedAt: 0, lr: null, seed: null,
             stats: null,      // 지금 모델의 학습 기록 { samples, loss, acc, datasets, fromFile }
             source: null,     // { kind: 'train' } 또는 { kind: 'file', name }
             dirty: false,     // 학습한 뒤 아직 내보내지 않음
             where: null,      // 어디서 계산했는지 (파일에 남긴다)
             used: [] };       // 마지막으로 불러온 자료 [{ no, count }]
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let BOXES = [];
async function loadBoxSel() {
  try { BOXES = await Store.boxes(); } catch { BOXES = []; }
  const sel = $('#boxsel'), keep = sel.value;
  sel.innerHTML = '<option value="">전체</option>' +
    BOXES.map(b => `<option value="${b.id}">${b.name}${b.active ? ' (지금 모으는 중)' : ''}</option>`).join('') +
    '<option value="__none">모음 없음</option>';
  if ([...sel.options].some(o => o.value === keep)) sel.value = keep;
}
async function loadDatasets() {
  refreshEngine();
  requestAnimationFrame(drawChart);              // 화면이 보인 뒤에 그래프 자리를 그린다
  const host = $('#dslist');
  host.innerHTML = '<p class="tiny">불러오는 중…</p>';
  await loadBoxSel();
  try { TR.rows = await Store.list(); }
  catch (e) { host.innerHTML = `<p class="tiny">자료를 불러오지 못했습니다 (${Store.where()}).<br>${e.message}</p>`; return; }
  TR.all = TR.rows;
  if (!TR.rows.length) {
    host.innerHTML = '<p class="tiny">아직 저장된 자료가 없습니다. 먼저 녹음해 주세요.</p>'; sumDs(); return; }
  const want = $('#boxsel').value;
  TR.rows = TR.all = TR.all || TR.rows;
  TR.rows = TR.all.filter(r => want === '' ? true : want === '__none' ? !r.boxId : r.boxId === want);
  if (!TR.rows.length) { host.innerHTML = '<p class="tiny">이 모음에는 자료가 없습니다.</p>'; TR.sel.clear(); sumDs(); return; }
  TR.sel = new Set(TR.rows.map(r => r.id));
  host.innerHTML = TR.rows.map(r => {
    const t = new Date(r.createdAt), z = n => String(n).padStart(2, '0');
    const when = `${t.getFullYear()}.${z(t.getMonth()+1)}.${z(t.getDate())} ${z(t.getHours())}:${z(t.getMinutes())}`;
    const miss = [...Array(10).keys()].filter(d => !r.perDigit[d]);
    return `<label class="ds">
      <input type="checkbox" data-id="${r.id}" checked>
      <span style="min-width:52px"><b>${r.no}번</b></span>
      <span class="nm">${r.name ? maskName(r.name) : '<span class="tiny">이름 없음</span>'}</span>
      <span class="tiny num">${r.count}개${miss.length ? ' · 빠진 숫자 ' + miss.join(',') : ''}</span>
      <span class="dt tiny num">${when}</span>
    </label>`; }).join('');
  host.querySelectorAll('input').forEach(cb => cb.onchange = () => {
    cb.checked ? TR.sel.add(cb.dataset.id) : TR.sel.delete(cb.dataset.id); sumDs(); });
  sumDs();
}
function sumDs() {
  const sel = TR.rows.filter(r => TR.sel.has(r.id));
  const n = sel.reduce((a, r) => a + r.count, 0);
  $('#dssum').textContent = `${sel.length}개 자료 · 표본 ${n}개 선택됨`;
  $('#b-train').disabled = n === 0 || TR.running;
}
$('#boxsel').onchange = () => { TR.all = null; loadDatasets(); };
$('#b-all').onclick  = () => { TR.sel = new Set(TR.rows.map(r => r.id));
  $('#dslist').querySelectorAll('input').forEach(c => c.checked = true); sumDs(); };
$('#b-none').onclick = () => { TR.sel.clear();
  $('#dslist').querySelectorAll('input').forEach(c => c.checked = false); sumDs(); };

/* ---------- 손실 그래프 ---------- */
function drawChart() {
  const cv = $('#chart'), r = cv.getBoundingClientRect();
  if (!r.width) return;
  cv.width = r.width * devicePixelRatio; cv.height = r.height * devicePixelRatio;
  const c = cv.getContext('2d'); c.scale(devicePixelRatio, devicePixelRatio);
  const W = r.width, H = r.height, P = { l: 52, r: 14, t: 16, b: 30 }, h = TR.hist;
  c.clearRect(0, 0, W, H);
  c.font = '11px Pretendard, sans-serif'; c.fillStyle = 'rgba(42,32,21,.55)';
  if (!h.length) { c.fillText('학습을 시작하면 여기에 그려집니다', P.l, H / 2); return; }
  let mx = -Infinity, mn = Infinity;
  for (const v of h) if (Number.isFinite(v)) { if (v > mx) mx = v; if (v < mn) mn = v; }
  if (mx < mn) { c.fillText('손실이 숫자가 아닙니다(발산)', P.l, H / 2); return; }
  const span = Math.max(1e-6, mx - mn);
  const hi = mx + span * .08, lo = Math.max(0, mn - span * .08);
  const X = i => P.l + i / Math.max(1, h.length - 1) * (W - P.l - P.r);
  const Y = v => P.t + (1 - (v - lo) / Math.max(1e-9, hi - lo)) * (H - P.t - P.b);
  c.strokeStyle = 'rgba(42,32,21,.14)'; c.lineWidth = 1;
  for (let k = 0; k <= 4; k++) {
    const v = lo + (hi - lo) * k / 4, y = Y(v);
    c.beginPath(); c.moveTo(P.l, y); c.lineTo(W - P.r, y); c.stroke();
    c.fillText(v.toFixed(3), 6, y + 4);
  }
  c.fillText('1', P.l, H - 8); c.fillText(h.length + '에폭', W - P.r - 52, H - 8);
  const g = c.createLinearGradient(0, P.t, 0, H - P.b);
  g.addColorStop(0, 'rgba(221,122,30,.30)'); g.addColorStop(1, 'rgba(221,122,30,0)');
  // 점이 화면 폭보다 훨씬 많으면 솎아서 그린다 (수천 회 학습해도 가볍게)
  const stride = Math.max(1, Math.floor(h.length / (W * 1.5))), idx = [];
  for (let i = 0; i < h.length; i += stride) if (Number.isFinite(h[i])) idx.push(i);
  if (idx[idx.length - 1] !== h.length - 1 && Number.isFinite(h[h.length - 1])) idx.push(h.length - 1);
  c.beginPath(); c.moveTo(X(idx[0]), H - P.b);
  idx.forEach(i => c.lineTo(X(i), Y(h[i])));
  c.lineTo(X(idx[idx.length - 1]), H - P.b); c.closePath(); c.fillStyle = g; c.fill();
  c.beginPath(); idx.forEach((i, k) => k ? c.lineTo(X(i), Y(h[i])) : c.moveTo(X(i), Y(h[i])));
  c.strokeStyle = '#DD7A1E'; c.lineWidth = 2.2; c.stroke();
  const last = idx[idx.length - 1];
  c.beginPath(); c.arc(X(last), Y(h[last]), 4, 0, 7);
  c.fillStyle = '#DD7A1E'; c.fill();
}

/* ---------- 학습 자료 ---------- */
async function fetchSamples() {
  if (!TR.sel.size) { toast('학습할 자료를 먼저 골라 주세요.'); return false; }
  try {
    const arr = await Store.samples([...TR.sel], NN.SHAPE[0]);
    TR.samples = arr.map(s => ({ digit: s.digit, v: Float64Array.from(s.v) }));
  } catch (e) { toast('자료를 불러오지 못했습니다: ' + e.message); return false; }
  if (!TR.samples.length) { toast('쓸 수 있는 표본이 없습니다.'); return false; }
  TR.used = TR.rows.filter(r => TR.sel.has(r.id)).map(r => ({ no: r.no, count: r.count }));
  return true;
}

/* ===================== 계산 엔진 =====================
   같은 학습(씨앗·학습률 자동 선택 → 전체 배치 경사하강)을 두 곳 중 하나에서 돌린다.
   · 이 기기 — Web Worker(js/train-worker.js) 안에서. 화면이 멈추지 않고 다른 탭에서도 계속된다.
   · 서버    — server.js 의 /api/train. 빌린 서버의 코어 여러 개로 나눠 계산한다.
   둘 다 같은 콜백으로 알린다: onPhase · onQueue · onPicked · onProgress(losses) · onDone · onError */
const KIND_LABEL = { 'wasm-simd': '빠른 엔진(WebAssembly SIMD)', js: '기본 엔진(JavaScript)' };
// index.html 이 붙인 버전(?v=7)을 작업 스레드 주소에도 붙여서, 예전 파일과 섞이지 않게 한다
const VD_VER = (() => { try { return new URL(document.currentScript.src).search; } catch { return ''; } })();

const Local = {
  w: null, kind: null, main: false, readyP: null, cb: null,
  init() {
    if (this.readyP) return this.readyP;
    this.readyP = new Promise(res => {
      let settled = false;
      const useMain = async () => {          // 작업 스레드를 못 쓰면 화면 스레드에서라도 돌린다
        if (settled) return; settled = true;
        if (this.w) { try { this.w.terminate(); } catch {} this.w = null; }
        this.main = true;
        try {
          if (typeof Engine === 'undefined') throw new Error('js/engine.js 를 불러오지 못했습니다');
          this.kind = await Engine.init();
        } catch (e) { this.kind = 'none'; this.err = e.message; }
        res(this.kind);
      };
      try {
        const w = new Worker('js/train-worker.js' + VD_VER);
        w.onerror = e => { if (e && e.preventDefault) e.preventDefault(); if (!settled) useMain(); else this.fail('계산 작업이 멈췄습니다'); };
        w.onmessage = ev => {
          if (!settled && ev.data && ev.data.type === 'ready') {
            settled = true; this.w = w; this.kind = ev.data.kernel; res(this.kind);
            w.onmessage = m => this.recv(m.data);
          }
        };
        w.postMessage({ cmd: 'hello' });
        setTimeout(useMain, 6000);
      } catch { useMain(); }
    });
    return this.readyP;
  },
  async start(job, cb) {
    await this.init();
    const { X, Y, N } = Engine.pack(TR.samples, NN.SHAPE[0]);
    this.cb = cb;
    if (this.main) return MainThread.start(job, X, Y, N, cb, this.kind);
    this.w.postMessage({ cmd: 'start', X: X.buffer, Y: Y.buffer, N, fresh: job.fresh, epochs: job.epochs,
                         model: job.model, lr: job.lr, seed: job.seed }, [X.buffer, Y.buffer]);
    return { stop: () => this.w.postMessage({ cmd: 'stop' }) };
  },
  recv(d) {
    const cb = this.cb; if (!cb || !d) return;
    if (d.type === 'phase') cb.onPhase(d.phase);
    else if (d.type === 'picked') cb.onPicked(d);
    else if (d.type === 'progress') cb.onProgress(d.losses);
    else if (d.type === 'done') { this.cb = null;
      cb.onDone({ model: d.model, lr: d.lr, seed: d.seed, stopped: d.stopped, diverged: d.diverged, ms: d.ms,
                  where: `browser (${d.kernel})`, label: '이 기기 · ' + KIND_LABEL[d.kernel] }); }
    else if (d.type === 'error') { this.cb = null; cb.onError(d.message); }
  },
  fail(msg) { const cb = this.cb; this.cb = null; if (cb) cb.onError(msg); }
};

/* 작업 스레드를 쓸 수 없을 때의 대안 — 같은 엔진을 화면 스레드에서 조금씩 끊어 돌린다 */
const MainThread = {
  start(job, X, Y, N, cb, kind) {
    let stop = false;
    const K = Engine.createKernel(job.model ? job.model.shape : NN.SHAPE, X, Y, N), st = {};
    const gen = Engine.session({ gradSum: m => K.grad(m), grads: K.grads, N, fresh: job.fresh, epochs: job.epochs,
                                 model: job.model ? Engine.clone(job.model) : null, lr: job.lr, seed: job.seed, state: st });
    const t0 = performance.now();
    Engine.run(gen, {
      onEvent: ev => ev.type === 'phase' ? cb.onPhase(ev.phase) : ev.type === 'picked' && cb.onPicked(ev),
      onProgress: l => cb.onProgress(l), shouldStop: () => stop, pause: () => new Promise(r => setTimeout(r, 0))
    }).then(r => {
      const fin = r.stopped ? st : r;
      cb.onDone({ model: fin.model || null, lr: fin.lr, seed: fin.seed, stopped: r.stopped, diverged: !!fin.diverged,
                  ms: performance.now() - t0, where: `browser-main (${kind})`, label: '이 기기 · ' + KIND_LABEL[kind] });
    }, e => cb.onError(e.message));
    return { stop: () => { stop = true; } };
  }
};

const Server = {
  info: null, probing: null,
  base() {                                   // '' = 이 페이지를 연 서버, null = 쓸 서버 없음
    const b = String(window.TRAIN_SERVER || '').trim().replace(/\/+$/, '');
    return b || (Store.useSb ? null : '');
  },
  headers(json) {
    const h = {};
    if (json) h['Content-Type'] = 'application/json';
    if (window.TRAIN_TOKEN) h['X-Train-Token'] = window.TRAIN_TOKEN;
    return h;
  },
  ok() { return !!this.info && (!this.info.token || this.info.tokenOK); },
  async req(path, opt) {
    const r = await fetch(this.base() + path, Object.assign({ cache: 'no-store' }, opt));
    const t = await r.text();
    let d = null; try { d = t ? JSON.parse(t) : null; } catch {}
    if (!r.ok) throw new Error((d && d.error) || `HTTP ${r.status}`);
    return d;
  },
  probe() {
    if (this.base() === null) { this.info = null; return Promise.resolve(null); }
    if (this.probing) return this.probing;
    this.probing = this.req('/api/compute', { headers: this.headers() })
      .then(d => (this.info = d && d.ok ? d : null), () => (this.info = null))
      .finally(() => { this.probing = null; });
    return this.probing;
  },
  start(job, cb) {
    let stopReq = false, id = null;
    const stopNow = () => this.req(`/api/train/${id}/stop`, { method: 'POST', headers: this.headers() }).catch(() => {});
    (async () => {
      cb.onPhase('upload');
      const body = { epochs: job.epochs, fresh: job.fresh, lr: job.lr, seed: job.seed,
                     samples: TR.samples.map(s => ({ digit: s.digit, v: Array.from(s.v) })),
                     model: job.model ? ModelFile.build(job.model, { lr: job.lr, seed: job.seed }) : null };
      try { id = (await this.req('/api/train', { method: 'POST', headers: this.headers(true), body: JSON.stringify(body) })).id; }
      catch (e) { return cb.onError('서버에 보내지 못했습니다: ' + e.message); }
      if (stopReq) stopNow();
      let since = 0, fails = 0, phase = null, picked = false;
      for (;;) {
        let s;
        try { s = await this.req(`/api/train/${id}?since=${since}`, { headers: this.headers() }); fails = 0; }
        catch (e) {
          if (/없는 학습/.test(e.message) || ++fails > 30) return cb.onError('서버와 연결이 끊겼습니다: ' + e.message);
          await sleep(700); continue;
        }
        if (s.state === 'queued') cb.onQueue(s.position);
        else if (s.phase && s.phase !== phase) { phase = s.phase; cb.onPhase(phase, s); }
        if (s.picked && !picked) { picked = true; cb.onPicked(s.picked); }
        if (s.hist && s.hist.length) { since += s.hist.length; cb.onProgress(s.hist); }
        if (s.state === 'done' || s.state === 'stopped') {
          const R = s.result || {};
          let model = null;
          try { if (R.model) model = ModelFile.parse(R.model, { dim: NN.SHAPE[0], out: 10 }).model; }
          catch (e) { return cb.onError('서버가 보낸 모델이 이상합니다: ' + e.message); }
          this.req(`/api/train/${id}`, { method: 'DELETE', headers: this.headers() }).catch(() => {});
          return cb.onDone({ model, lr: R.lr, seed: R.seed, stopped: s.state === 'stopped', diverged: !!R.diverged, ms: R.ms,
                             where: `server (${R.kernel || s.kernel}, ${R.threads || s.threads} threads)`,
                             label: `서버 · 코어 ${R.threads || s.threads}개` });
        }
        if (s.state === 'error') return cb.onError('서버에서 학습하지 못했습니다: ' + (s.error || ''));
        await sleep(s.state === 'queued' ? 700 : 250);
      }
    })();
    return { stop: () => { stopReq = true; if (id) stopNow(); } };
  }
};

/* ---------- 계산할 곳 고르기 ---------- */
const lsGet = k => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
const engChoice = () => (document.querySelector('input[name=eng]:checked') || {}).value || 'local';
let engTick = 0;
async function refreshEngine() {
  const my = ++engTick, d = $('#eng-desc');
  if (engChoice() === 'local') {
    const k = await Local.init();
    if (my !== engTick) return;
    if (k === 'none') {
      d.innerHTML = `<b>학습 엔진을 불러오지 못했습니다</b> — ${esc(Local.err || '')}. ` +
        'GitHub 저장소의 js 폴더 안에 engine.js · kernel-wasm.js · train-worker.js 가 있는지 확인해 주세요.';
      d.style.color = '#B3261E';
      return;
    }
    d.style.color = '';
    d.innerHTML = `이 브라우저에서 계산합니다 · <b>${KIND_LABEL[k]}</b>` +
      (Local.main ? ' · 작업 스레드(js/train-worker.js)를 쓸 수 없어 화면과 함께 돕니다' : '');
    return;
  }
  d.style.color = '';
  if (Server.base() === null) {
    d.innerHTML = 'Supabase 로 연 화면이라 같이 쓸 서버가 없습니다. <b>config.js 의 TRAIN_SERVER</b> 에 학습 서버 주소를 넣어 주세요.';
    return;
  }
  d.textContent = '학습 서버를 확인하는 중…';
  const info = await Server.probe();
  if (my !== engTick) return;
  const where = Server.base() ? ` (${esc(Server.base())})` : '';
  if (!info) d.innerHTML = `학습 서버에 연결하지 못했습니다${where}. 서버가 켜져 있는지, 주소가 HTTPS 인지 확인해 주세요.`;
  else if (info.token && !info.tokenOK) d.innerHTML = `서버가 토큰을 요구합니다${where}. <b>config.js 의 TRAIN_TOKEN</b> 을 확인해 주세요.`;
  else d.innerHTML = `서버에서 계산합니다${where} · 코어 ${info.cores}개 중 학습 하나에 <b>${info.threads}개</b> · ${KIND_LABEL[info.kernel] || info.kernel}` +
    ` · ${info.running ? `지금 ${info.running}개 학습 중` : '비어 있음'}${info.queued ? `, 대기 ${info.queued}개` : ''}`;
}
function initEngineChoice() {
  if (lsGet('vd-engine') === 'server') { const r = document.querySelector('input[name=eng][value=server]'); if (r) r.checked = true; }
  document.querySelectorAll('input[name=eng]').forEach(r => r.onchange = () => { lsSet('vd-engine', engChoice()); refreshEngine(); });
  refreshEngine();
}

/* ===================== 학습 ===================== */
function setButtons() {
  const busy = TR.running, has = !!TR.model;
  $('#b-pause').disabled = !busy;
  $('#b-cont').disabled  = busy || !has;
  $('#b-use').disabled   = busy || !has;
  $('#b-export').disabled = busy || !has;
  $('#b-import').disabled = busy;
  document.querySelectorAll('input[name=eng]').forEach(r => r.disabled = busy);
  sumDs();
  const src = $('#mf-src');
  if (!has) src.textContent = '';
  else if (TR.source && TR.source.kind === 'file') src.textContent = '지금 모델: 파일에서 불러옴';
  else src.textContent = TR.dirty ? '지금 모델: 아직 내보내지 않음' : '지금 모델: 내보냄';
}
const PHASE_TXT = { seed: '처음 가중치를 고르는 중…', lr: '학습률을 고르는 중…', upload: '서버로 자료를 보내는 중…' };
let uiRaf = 0;
function paintSoon() { if (!uiRaf) uiRaf = requestAnimationFrame(() => { uiRaf = 0; paintProgress(); }); }
function paintProgress() {
  const R = TR.run; if (!R) return;
  const ep = TR.hist.length, done = Math.max(0, ep - R.from), tot = R.total - R.from;
  const pct = Math.min(100, done / Math.max(1, tot) * 100);
  $('#progbar').style.width = pct.toFixed(1) + '%';
  if (R.phase === 'train')
    $('#progtxt').textContent = `${done} / ${tot}회 (${pct.toFixed(0)}%) · ${R.label} · 끝나면 분류할 수 있습니다`;
  $('#m-ep').textContent = ep + ' / ' + R.total;
  const L = TR.hist[ep - 1], P = TR.hist[ep - 2];
  if (L != null) $('#m-loss').textContent = L.toFixed(5);
  $('#m-d').textContent = P == null ? '—' : (L - P >= 0 ? '+' : '') + (L - P).toExponential(2);
  drawChart();
}

async function runTrain(fresh) {
  if (TR.running) return;
  const where = engChoice();
  if (where === 'local' && (await Local.init()) === 'none')
    return toast('학습 엔진을 불러오지 못했습니다. 계산할 곳 아래 안내를 확인해 주세요.', 4200);
  if (where === 'server') {
    if (!Server.ok()) await Server.probe();
    if (!Server.ok()) { refreshEngine(); return toast('학습 서버에 연결되지 않았습니다. 계산할 곳을 확인해 주세요.', 3600); }
  }
  $('#b-train').disabled = true; $('#b-cont').disabled = true;
  $('#prog').style.display = 'block'; $('#progbar').style.width = '0%';
  $('#progtxt').textContent = '준비하는 중…';
  if (fresh || !TR.samples.length) {
    $('#progtxt').textContent = '자료를 불러오는 중…';
    if (!(await fetchSamples())) { $('#progtxt').textContent = '시작하지 못했습니다'; setButtons(); return; }
  }
  const isFresh = fresh || !TR.model;
  const cap = where === 'server' ? (Server.info.maxEpochs || 20000) : 1000000;
  const epochs = Math.max(10, Math.min(cap, Math.round(+$('#ep').value) || 400));
  if (where === 'server' && TR.samples.length > (Server.info.maxSamples || 20000))
    return (toast(`서버는 표본 ${Server.info.maxSamples}개까지 받습니다.`), setButtons());
  const from = isFresh ? 0 : TR.hist.length;
  TR.run = { from, total: from + epochs, fresh: isFresh, where, t0: performance.now(),
             phase: isFresh ? 'seed' : (TR.lr > 0 ? 'train' : 'lr'),
             label: where === 'server' ? '서버' : '이 기기 · ' + (KIND_LABEL[Local.kind] || '') };
  TR.running = true; setButtons();
  $('#prog').style.display = 'block';
  $('#progbar').style.width = '0%';
  $('#progtxt').textContent = PHASE_TXT[TR.run.phase] || '시작하는 중…';
  $('#b-detail').disabled = false;
  $('#m-n').textContent = TR.samples.length;
  const job = { fresh: isFresh, epochs, model: isFresh ? null : TR.model,
                lr: isFresh ? null : TR.lr, seed: isFresh ? null : TR.seed };
  const R = TR.run;
  const cb = {
    onPhase(ph, s) {
      if (TR.run !== R) return;
      if (ph === 'train' && s && s.threads) R.label = `서버 · 코어 ${s.threads}개`;
      R.phase = ph === 'train' ? 'train' : ph;
      if (PHASE_TXT[ph]) $('#progtxt').textContent = PHASE_TXT[ph];
      else paintSoon();
    },
    onQueue(pos) { if (TR.run === R) $('#progtxt').textContent = `서버 대기 중 — 앞에 ${pos + 1}개가 있습니다`; },
    onPicked(p) {
      if (TR.run !== R) return;
      TR.lr = p.lr; TR.seed = p.seed;
      if (R.fresh) TR.hist = [];
      $('#autonote').textContent = p.auto === 'lr'
        ? `학습률을 자동으로 정했습니다 — η = ${p.lr} (불러온 가중치에서 시험해 고름).`
        : `자동으로 정했습니다 — 학습률 η = ${p.lr}, 처음 가중치 씨앗 ${p.seed}번.`;
    },
    onProgress(losses) {
      if (TR.run !== R) return;
      if (R.fresh && R.phase !== 'train') R.phase = 'train';
      for (const v of losses) TR.hist.push(v);
      paintSoon();
    },
    onDone(r) { if (TR.run === R) finish(r); },
    onError(msg) {
      if (TR.run !== R) return;
      TR.running = false; TR.job = null; TR.run = null;
      $('#progtxt').textContent = '학습하지 못했습니다';
      toast(msg, 4600); setButtons();
    }
  };
  try { TR.job = where === 'server' ? Server.start(job, cb) : await Local.start(job, cb); }
  catch (e) { cb.onError(String(e.message || e)); }
}

function finish(r) {
  const R = TR.run;
  TR.running = false; TR.job = null; TR.run = null;
  cancelAnimationFrame(uiRaf); uiRaf = 0;
  const secs = ((r.ms != null ? r.ms : performance.now() - R.t0) / 1000).toFixed(1);
  if (!r.model) {                                   // 고르는 단계에서 멈춤: 아무것도 바뀌지 않았다
    $('#progtxt').textContent = '시작하기 전에 멈췄습니다 — 가중치는 그대로입니다';
    setButtons(); drawChart(); return;
  }
  TR.model = r.model;
  if (r.lr > 0) TR.lr = r.lr;
  if (r.seed != null) TR.seed = r.seed;
  TR.source = { kind: 'train' }; TR.dirty = true; TR.where = r.where;
  const ep = TR.hist.length;
  const e = NN.evaluate(TR.model, TR.samples);
  TR.lastEval = e; TR.stoppedAt = ep;
  TR.stats = { samples: TR.samples.length, loss: e.loss, acc: e.acc, datasets: TR.used.slice() };
  paintMetrics();
  $('#progbar').style.width = '100%';
  $('#progtxt').textContent = r.diverged
    ? `${ep}회에서 손실이 발산해 멈췄습니다 — 새로 학습해 주세요`
    : `${ep}회 학습 완료 — ${secs}초 · ${r.label} · 이제 분류할 수 있습니다`;
  setButtons(); drawChart(); drawParams();
  if (r.diverged) toast('손실이 숫자가 아니게(발산) 되어 멈췄습니다.', 4200);
  else toast(!r.stopped ? `학습을 마쳤습니다 · 평균 손실 ${e.loss.toFixed(4)} · ${secs}초`
                        : `에폭 ${ep}에서 멈췄습니다 · 이 상태로 분류할 수 있습니다`);
}
function paintMetrics() {
  const ep = TR.hist.length, L = TR.hist[ep - 1], P = TR.hist[ep - 2], st = TR.stats || {};
  $('#m-ep').textContent = TR.stoppedAt || ep || '—';
  $('#m-loss').textContent = st.loss != null ? st.loss.toFixed(5) : (L != null ? L.toFixed(5) : '—');
  $('#m-d').textContent = P == null || L == null ? '—' : (L - P >= 0 ? '+' : '') + (L - P).toExponential(2);
  $('#m-acc').textContent = st.acc != null ? (st.acc * 100).toFixed(1) + '%' + (st.fromFile ? ' (파일 기록)' : '') : '—';
  $('#m-n').textContent = st.samples != null ? st.samples + (st.fromFile ? ' (파일 기록)' : '') : (TR.samples.length || '—');
}
$('#b-train').onclick = () => runTrain(true);
$('#b-cont').onclick  = () => runTrain(false);
$('#b-pause').onclick = () => {
  if (!TR.job) return;
  TR.job.stop(); $('#b-pause').disabled = true;
  $('#progtxt').textContent = '멈추는 중…';
};
$('#b-use').onclick   = () => { if (TR.running) return toast('학습이 끝난 뒤에 넘어갈 수 있습니다.'); go('test'); };

/* ===================== 모델 파일 ===================== */
function exportModel() {
  if (!TR.model || TR.running) return;
  if (!Engine.finite(TR.model)) return toast('가중치에 숫자가 아닌 값(발산)이 있어 내보낼 수 없습니다. 새로 학습해 주세요.', 4200);
  const st = TR.stats || {};
  const obj = ModelFile.build(TR.model, {
    epochs: TR.stoppedAt || TR.hist.length, lr: TR.lr, seed: TR.seed,
    samples: st.samples, loss: st.loss, acc: st.acc, datasets: st.datasets,
    computedOn: TR.where, hist: TR.hist,
    input: { bands: Mic.BANDS, frames: Mic.FRAMES, order: 'time-major', range: [0, 1] }
  });
  const text = ModelFile.stringify(obj);
  const t = new Date(), z = n => String(n).padStart(2, '0');
  const name = `voice-digits-model_${t.getFullYear()}${z(t.getMonth() + 1)}${z(t.getDate())}-${z(t.getHours())}${z(t.getMinutes())}_ep${obj.training.epochs || 0}.json`;
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  TR.dirty = false; setButtons();
  $('#mf-note').innerHTML = `<b>${esc(name)}</b> 로 내보냈습니다 (${Math.round(text.length / 1024)}KB). ` +
    '이 파일을 불러오면 지금 가중치가 그대로 돌아옵니다.';
  toast('모델 파일을 내보냈습니다');
}

async function importModel(file) {
  if (!file) return;
  if (TR.running) return toast('학습 중에는 불러올 수 없습니다. 먼저 멈춰 주세요.', 3200);
  if (file.size > 20 * 1024 * 1024) return toast('파일이 너무 큽니다 (20MB까지).', 3200);
  let text;
  try { text = await file.text(); } catch { return toast('파일을 읽지 못했습니다.'); }
  let r;
  try { r = ModelFile.parse(text, { dim: NN.SHAPE[0], out: 10, bands: Mic.BANDS, frames: Mic.FRAMES }); }
  catch (e) {
    $('#mf-note').innerHTML = `<b>${esc(file.name)}</b> 을 불러오지 못했습니다 — ${esc(e.message)}`;
    return toast('불러오지 못했습니다: ' + e.message, 4600);
  }
  if (TR.model && TR.dirty && !confirm('아직 내보내지 않은 학습 결과가 있습니다. 버리고 파일의 가중치로 바꿀까요?')) return;
  const m = r.meta;
  TR.model = r.model;
  TR.lr = m.lr; TR.seed = m.seed != null ? m.seed : r.model.seed;
  TR.hist = m.hist ? m.hist.slice() : [];
  TR.stoppedAt = m.epochs != null ? m.epochs : TR.hist.length;
  TR.stats = { samples: m.samples, loss: m.loss, acc: m.acc, datasets: m.datasets, fromFile: true };
  TR.lastEval = m.loss != null && m.acc != null ? { loss: m.loss, acc: m.acc } : null;
  TR.source = { kind: 'file', name: file.name }; TR.dirty = false; TR.where = m.computedOn;
  paintMetrics(); drawChart(); drawMLP();
  if ($('#params').style.display !== 'none') drawParams();
  $('#prog').style.display = 'block'; $('#progbar').style.width = '100%';
  $('#progtxt').textContent = `파일의 가중치 ${r.count}개로 바꿨습니다 — 바로 분류하거나 이어서 학습할 수 있습니다`;
  $('#autonote').textContent = TR.lr
    ? `파일에서 불러왔습니다 — 학습률 η = ${TR.lr}${TR.seed != null ? `, 처음 가중치 씨앗 ${TR.seed}번` : ''}.`
    : '파일에서 불러왔습니다 — 학습률 기록이 없어 이어서 학습할 때 자동으로 고릅니다.';
  const shape = r.model.shape.join(' → ');
  $('#mf-note').innerHTML = `<b>${esc(file.name)}</b> · 구조 ${shape} · ` +
    (m.epochs != null ? `${m.epochs}회 학습` : '학습 횟수 기록 없음') +
    (m.samples != null ? ` · 표본 ${m.samples}개` : '') + (m.savedAt ? ` · ${esc(m.savedAt.slice(0, 10))} 저장` : '');
  setButtons();
  toast(`가중치 ${r.count}개를 파일 값으로 바꿨습니다`);
}
$('#b-export').onclick = exportModel;
$('#b-import').onclick = () => $('#mf-file').click();
$('#mf-file').onchange = e => { const f = e.target.files[0]; e.target.value = ''; importModel(f); };
(function dropZone() {
  const z = $('#mf-panel');
  z.addEventListener('dragover', e => { e.preventDefault(); z.classList.add('over'); });
  z.addEventListener('dragleave', () => z.classList.remove('over'));
  z.addEventListener('drop', e => {
    e.preventDefault(); z.classList.remove('over');
    const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (f) importModel(f);
  });
})();

/* ---------- 구조 도식 ---------- */
function drawMLP() {
  if (!TR0shape()) return;
  const sh = TR0shape();
  const cols = [{ n: 8, label: '입력 ' + sh[0], tag: 'x' }, { n: 6, label: '은닉 ' + sh[1], tag: 'a¹' },
                { n: 6, label: '은닉 ' + sh[2], tag: 'a²' }, { n: 10, label: '출력 ' + sh[3], tag: 'a³' }];
  const H = 260, xs = [120, 350, 570, 800];
  let s = '';
  const pos = cols.map((c, ci) => {
    const gap = Math.min(22, (H - 86) / c.n), y0 = (H - 4) / 2 - (c.n - 1) * gap / 2;
    const r = Math.max(5, Math.min(9, gap * 0.40));
    return [...Array(c.n).keys()].map(i => ({ x: xs[ci], y: y0 + i * gap, r }));
  });
  for (let ci = 0; ci < 3; ci++) pos[ci].forEach(a => pos[ci + 1].forEach(b =>
    s += `<line x1="${a.x+a.r}" y1="${a.y}" x2="${b.x-b.r}" y2="${b.y}" stroke="rgba(42,32,21,.16)" stroke-width=".8"/>`));
  cols.forEach((c, ci) => {
    pos[ci].forEach((p, i) => {
      const last = ci === 3;
      s += `<circle cx="${p.x}" cy="${p.y}" r="${p.r}" fill="${last ? '#DD7A1E' : '#fff'}" stroke="${last ? '#DD7A1E' : 'rgba(42,32,21,.5)'}" stroke-width="1.4"/>`;
      if (last) s += `<text x="${p.x + p.r + 10}" y="${p.y + 4}" font-size="11.5" fill="#2A2015">${i}</text>`;
    });
    const lastY = pos[ci][pos[ci].length - 1].y;
    if (c.n < [sh[0], sh[1], sh[2], 10][ci])
      s += `<text x="${xs[ci]}" y="${lastY + 20}" font-size="15" text-anchor="middle" fill="rgba(42,32,21,.5)">⋮</text>`;
    s += `<text x="${xs[ci]}" y="24" font-size="12.5" text-anchor="middle" fill="#2A2015" font-weight="600">${c.label}</text>`;
    s += `<text x="${xs[ci]}" y="${H - 8}" font-size="11.5" text-anchor="middle" fill="rgba(42,32,21,.55)">${c.tag}</text>`;
  });
  [['W¹,b¹', 235], ['W²,b²', 460], ['W³,b³', 685]].forEach(([t, x]) =>
    s += `<text x="${x}" y="${H / 2 - 92}" font-size="12" text-anchor="middle" fill="#DD7A1E">${t}</text>`);
  ['#mlp', '#mlp2'].forEach(sel => {
    const el = $(sel); if (!el) return;
    el.setAttribute('viewBox', '0 0 900 ' + H); el.innerHTML = s;
  });
}
const TR0shape = () => (TR.model ? TR.model.shape : NN.SHAPE);

/* ---------- 매개변수 ---------- */
function drawParams() {
  const host = $('#params');
  if (!TR.model) { host.innerHTML = '<p class="tiny">학습을 한 번 돌리면 값이 생깁니다.</p>'; return; }
  const m = TR.model;
  const names = m.W.map((w, l) => `W${'¹²³'[l]} (${m.shape[l+1]}×${m.shape[l]}), b${'¹²³'[l]}`);
  const total = m.W.reduce((a, w) => a + w.length, 0) + m.b.reduce((a, b) => a + b.length, 0);
  $('#pcount').textContent = `모두 ${total}개의 수`;
  const st = arr => { let mn = Infinity, mx = -Infinity, s = 0;
    for (const x of arr) { mn = Math.min(mn, x); mx = Math.max(mx, x); s += x; }
    return `최소 ${mn.toFixed(3)} · 최대 ${mx.toFixed(3)} · 평균 ${(s / arr.length).toFixed(4)}`; };
  host.innerHTML = m.W.map((w, l) => `<div class="panel lite" style="margin:8px 0">
      <div class="row"><h3>${names[l]}</h3><span class="tiny sp">${w.length + m.b[l].length}개</span></div>
      <canvas class="pw" data-l="${l}" style="width:100%;height:${l===0?92:64}px;margin-top:8px;border-radius:9px"></canvas>
      <div class="tiny" style="margin-top:6px">W: ${st(w)}</div>
      <div class="tiny">b: ${st(m.b[l])}</div>
      <details style="margin-top:6px"><summary class="tiny" style="cursor:pointer">값 전부 보기</summary>
        <div class="tiny num" style="max-height:150px;overflow:auto;font-family:ui-monospace,monospace;margin-top:6px;line-height:1.7">
          ${[...w].map(x => x.toFixed(3)).join(' ')}</div></details></div>`).join('');
  host.querySelectorAll('.pw').forEach(cv => {
    const l = +cv.dataset.l, w = m.W[l], fi = m.shape[l], fo = m.shape[l + 1];
    cv.width = fi; cv.height = fo;
    const c = cv.getContext('2d'), im = c.createImageData(fi, fo);
    let mx = 0; for (const x of w) mx = Math.max(mx, Math.abs(x));
    for (let j = 0; j < fo; j++) for (let i = 0; i < fi; i++) {
      const v = w[j * fi + i] / (mx || 1), p = (j * fi + i) * 4;
      im.data[p]   = v > 0 ? 221 : 126; im.data[p+1] = v > 0 ? 122 : 133;
      im.data[p+2] = v > 0 ? 30 : 153;  im.data[p+3] = Math.min(255, Math.abs(v) * 255 + 22);
    }
    c.putImageData(im, 0, 0); cv.style.imageRendering = 'pixelated';
  });
}
$('#b-params').onclick = () => {
  const p = $('#params'), on = p.style.display === 'none';
  p.style.display = on ? 'block' : 'none';
  $('#b-params').textContent = on ? '매개변수 값 숨기기' : '매개변수 값 보기';
  if (on) drawParams();
};
/* ---------- 상세 ---------- */
$('#b-detail2').onclick = () => $('#b-detail').click();
$('#b-detail').onclick = () => {
  $('#detail').classList.add('on');
  const pr = $('#proof');
  if (!pr.dataset.filled) { pr.innerHTML = PROOF; pr.dataset.filled = '1'; }
  drawMLP();
  let tries = 0;
  (function wait() { if (renderMath(document.getElementById('detail'))) return;
    if (tries++ < 40) setTimeout(wait, 120); })();
};
$('#b-close').onclick = () => $('#detail').classList.remove('on');
$('#detail').onclick = e => { if (e.target.id === 'detail') $('#detail').classList.remove('on'); };
addEventListener('keydown', e => { if (e.key === 'Escape') $('#detail').classList.remove('on'); });

/* ---------- 표본 살펴보기 ---------- */
let BRW = [];
async function loadBrowser() {
  $('#b-load').disabled = true; $('#brw-n').textContent = '불러오는 중…';
  if (!(await fetchSamples())) { $('#b-load').disabled = false; $('#brw-n').textContent = '불러오지 못했습니다'; return; }
  BRW = TR.samples.map((s, i) => ({ i, digit: s.digit, v: Array.from(s.v) }));
  $('#brw-n').textContent = `${BRW.length}개`;
  $('#b-load').disabled = false;
  const sel = $('#brw-d');
  sel.innerHTML = '<option value="-1">전체</option>' +
    [...Array(10).keys()].map(d => `<option value="${d}">${d} (${BRW.filter(x=>x.digit===d).length}개)</option>`).join('');
  drawBrowser();
}
function drawBrowser() {
  const d = +$('#brw-d').value, host = $('#browser');
  const list = d < 0 ? BRW : BRW.filter(x => x.digit === d);
  if (!list.length) { host.innerHTML = '<p class="tiny">표본이 없습니다.</p>'; return; }
  host.innerHTML = list.slice(0, 200).map(x =>
    `<div class="sm" data-i="${x.i}"><span class="d">${x.digit}</span>
      <canvas></canvas><button class="play" title="AI가 듣는 소리">▶</button></div>`).join('');
  [...host.children].forEach(el => {
    const it = BRW[+el.dataset.i];
    const cv = el.querySelector('canvas'), n = it.v.length / Mic.BANDS, px = 5;
    cv.width = n * px; cv.height = Mic.BANDS * px;
    const c = cv.getContext('2d');
    for (let t = 0; t < n; t++) for (let b = 0; b < Mic.BANDS; b++) {
      const q = it.v[t * Mic.BANDS + b];
      c.fillStyle = `rgb(${40 + q * 215},${32 + q * 130},${21 + q * 40})`;
      c.fillRect(t * px, (Mic.BANDS - 1 - b) * px, px, px);
    }
    el.onclick = e => {
      if (e.target.closest('.play')) return;
      const nx = el.nextElementSibling;
      if (nx && nx.classList.contains('smx')) { nx.remove(); return; }
      host.querySelectorAll('.smx').forEach(x => x.remove());
      const box = document.createElement('div');
      box.className = 'smx';
      box.innerHTML = `<p class="tiny" style="margin-bottom:6px">시간에 따른 봉우리 값 — 가장 센 대역의 세기</p><canvas></canvas>`;
      el.after(box);
      drawPeaks(box.querySelector('canvas'), Mic.peaks(it.v));
    };
    el.querySelector('.play').onclick = async function (e) {
      e.stopPropagation();
      document.querySelectorAll('.sm .play.on').forEach(p => { p.classList.remove('on'); p.textContent = '▶'; });
      Mic.stopSound();
      this.classList.add('on'); this.textContent = '■';
      await Mic.sonify(it.v, 0.7);
      this.classList.remove('on'); this.textContent = '▶';
    };
  });
}
function drawPeaks(cv, pk) {
  const r = cv.getBoundingClientRect(), W = Math.max(220, r.width), H = 92;
  cv.width = W * devicePixelRatio; cv.height = H * devicePixelRatio;
  const c = cv.getContext('2d'); c.scale(devicePixelRatio, devicePixelRatio);
  const P = { l: 30, r: 8, t: 8, b: 18 };
  c.clearRect(0, 0, W, H);
  c.font = '10px Pretendard, sans-serif'; c.fillStyle = 'rgba(42,32,21,.5)';
  c.strokeStyle = 'rgba(42,32,21,.12)'; c.lineWidth = 1;
  [0, .5, 1].forEach(q => { const y = P.t + (1 - q) * (H - P.t - P.b);
    c.beginPath(); c.moveTo(P.l, y); c.lineTo(W - P.r, y); c.stroke();
    c.fillText(q.toFixed(1), 6, y + 3); });
  const X = i => P.l + i / (pk.length - 1) * (W - P.l - P.r);
  const Y = v => P.t + (1 - v) * (H - P.t - P.b);
  const g = c.createLinearGradient(0, P.t, 0, H - P.b);
  g.addColorStop(0, 'rgba(221,122,30,.34)'); g.addColorStop(1, 'rgba(221,122,30,0)');
  c.beginPath(); c.moveTo(X(0), H - P.b);
  pk.forEach((v, i) => c.lineTo(X(i), Y(v)));
  c.lineTo(X(pk.length - 1), H - P.b); c.closePath(); c.fillStyle = g; c.fill();
  c.beginPath(); pk.forEach((v, i) => i ? c.lineTo(X(i), Y(v)) : c.moveTo(X(i), Y(v)));
  c.strokeStyle = '#DD7A1E'; c.lineWidth = 2; c.stroke();
  pk.forEach((v, i) => { c.beginPath(); c.arc(X(i), Y(v), 2.6, 0, 7); c.fillStyle = '#DD7A1E'; c.fill(); });
  c.fillStyle = 'rgba(42,32,21,.5)';
  c.fillText('시간 →', W - P.r - 36, H - 5);
}
$('#b-load').onclick = loadBrowser;
$('#brw-d').onchange = drawBrowser;

addEventListener('resize', () => { drawChart(); drawMLP(); });
drawChart(); drawMLP(); setButtons(); initEngineChoice();
