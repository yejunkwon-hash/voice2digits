'use strict';
/* 자료 선택 · 경사하강 학습 · 손실 그래프 · 구조와 유도 */
const TR = { rows: [], sel: new Set(), samples: [], model: null, hist: [],
             running: false, raf: 0, stop: false, lastEval: null, stoppedAt: 0, lr: 2, seed: 1 };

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
  const mx = Math.max(...h), mn = Math.min(...h), span = Math.max(1e-6, mx - mn);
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
  c.beginPath(); c.moveTo(X(0), H - P.b);
  h.forEach((v, i) => c.lineTo(X(i), Y(v)));
  c.lineTo(X(h.length - 1), H - P.b); c.closePath(); c.fillStyle = g; c.fill();
  c.beginPath(); h.forEach((v, i) => i ? c.lineTo(X(i), Y(v)) : c.moveTo(X(i), Y(v)));
  c.strokeStyle = '#DD7A1E'; c.lineWidth = 2.2; c.stroke();
  c.beginPath(); c.arc(X(h.length - 1), Y(h[h.length - 1]), 4, 0, 7);
  c.fillStyle = '#DD7A1E'; c.fill();
}
addEventListener('resize', () => { 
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

drawChart(); drawMLP(); });

/* ---------- 학습 ---------- */
async function fetchSamples() {
  if (!TR.sel.size) return false;
  try {
    const arr = await Store.samples([...TR.sel], NN.SHAPE[0]);
    TR.samples = arr.map(s => ({ digit: s.digit, v: Float64Array.from(s.v) }));
  } catch (e) { toast('자료를 불러오지 못했습니다: ' + e.message); return false; }
  if (!TR.samples.length) { toast('쓸 수 있는 표본이 없습니다.'); return false; }
  return true;
}
/* 학습률을 자동으로 고른다: 후보마다 짧게 돌려 보고 손실이 가장 낮은 것을 쓴다.
   발산해서 NaN 이 되는 후보는 버린다.                                        */
function pickLR(samples, seed) {
  const cands = [0.3, 0.6, 1.2, 2.5, 5, 10], probe = 12;
  let best = cands[0], bestL = Infinity;
  for (const lr of cands) {
    const m = NN.init(seed);
    let L = Infinity;
    for (let e = 0; e < probe; e++) L = NN.step(m, samples, lr);
    if (Number.isFinite(L) && L < bestL) { bestL = L; best = lr; }
  }
  return best;
}
/* 처음 가중치: 씨앗을 몇 개 시험해서 출발 손실이 가장 낮은 것을 고른다 */
function pickSeed(samples) {
  let best = 1, bestL = Infinity;
  for (let s = 1; s <= 6; s++) {
    const e = NN.evaluate(NN.init(s), samples);
    if (e.loss < bestL) { bestL = e.loss; best = s; }
  }
  return best;
}
async function runTrain(fresh) {
  $('#b-train').disabled = true; $('#b-cont').disabled = true;
  if (fresh || !TR.samples.length) { if (!(await fetchSamples())) { sumDs(); return; } }
  $('#prog').style.display = 'block';
  $('#progtxt').textContent = '학습률을 고르는 중…';
  $('#progbar').style.width = '0%';
  await new Promise(r => setTimeout(r, 30));
  if (fresh || !TR.model) {
    TR.seed = pickSeed(TR.samples);
    TR.lr   = pickLR(TR.samples, TR.seed);
    TR.model = NN.init(TR.seed);
    if (fresh) TR.hist = [];
    $('#autonote').textContent =
      `자동으로 정했습니다 — 학습률 η = ${TR.lr}, 처음 가중치 씨앗 ${TR.seed}번.`;
  }
  TR.stop = false; TR.running = true;
  $('#b-pause').disabled = false; $('#b-use').disabled = true; $('#b-detail').disabled = false;
  $('#m-n').textContent = TR.samples.length;
  const lr = TR.lr;
  const total = TR.hist.length + Math.max(10, +$('#ep').value || 1000);
  const from = TR.hist.length;
  let ep = TR.hist.length;
  const tick = () => {
    if (TR.stop) return finish(ep, total);
    const t0 = performance.now();
    while (ep < total && performance.now() - t0 < 24) {
      TR.hist.push(NN.step(TR.model, TR.samples, lr)); ep++;
    }
    const L = TR.hist[TR.hist.length - 1], P = TR.hist[TR.hist.length - 2];
    const pct = Math.min(100, (ep - from) / Math.max(1, total - from) * 100);
    $('#progbar').style.width = pct.toFixed(1) + '%';
    $('#progtxt').textContent = `${ep - from} / ${total - from}회  (${pct.toFixed(0)}%) · 끝나면 분류할 수 있습니다`;
    $('#m-ep').textContent = ep + ' / ' + total;
    $('#m-loss').textContent = L.toFixed(5);
    $('#m-d').textContent = P == null ? '—' : (L - P >= 0 ? '+' : '') + (L - P).toExponential(2);
    drawChart();
    if (ep < total) TR.raf = requestAnimationFrame(tick); else finish(ep, total);
  };
  TR.raf = requestAnimationFrame(tick);
}
function finish(ep, total) {
  cancelAnimationFrame(TR.raf); TR.running = false;
  $('#b-pause').disabled = true; $('#b-cont').disabled = false; $('#b-use').disabled = false;
  $('#progbar').style.width = '100%';
  $('#progtxt').textContent = `${ep}회 학습 완료 — 이제 분류할 수 있습니다`;
  sumDs();
  const e = NN.evaluate(TR.model, TR.samples);
  TR.lastEval = e; TR.stoppedAt = ep;
  $('#m-acc').textContent = (e.acc * 100).toFixed(1) + '%';
  toast(ep >= total ? `학습을 마쳤습니다 · 평균 손실 ${e.loss.toFixed(4)}`
                    : `에폭 ${ep}에서 멈췄습니다 · 이 상태로 분류할 수 있습니다`);
  drawParams();
}
$('#b-train').onclick = () => runTrain(true);
$('#b-cont').onclick  = () => runTrain(false);
$('#b-pause').onclick = () => { TR.stop = true; };
$('#b-use').onclick   = () => { if (TR.running) return toast('학습이 끝난 뒤에 넘어갈 수 있습니다.'); go('test'); };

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

drawChart(); drawMLP();
