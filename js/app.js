'use strict';
/* 화면 전환 · 녹음 흐름 · 저장 */
const $ = s => document.querySelector(s);
const sleep = ms => new Promise(r => setTimeout(r, ms));
let TOAST_T = 0;
function toast(msg, ms) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('on');
  clearTimeout(TOAST_T); TOAST_T = setTimeout(() => t.classList.remove('on'), ms || 2400);
}
function go(name) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('on'));
  $('#s-' + name).classList.add('on');
  if (name !== 'rec') abortRec();
  if (name !== 'test' && typeof TE !== 'undefined' && TE.busy) { TE.stopReq = true; Mic.cancelCapture(); }
  if (name === 'train') loadDatasets();
  if (name === 'test') enterTest();
  if (name === 'home') homeStat();
  scrollTo({ top: 0, behavior: 'smooth' });
}
async function homeStat() {
  try {
    const d = await Store.list();
    const n = d.reduce((a, x) => a + x.count, 0);
    $('#home-stat').textContent = d.length
      ? `지금까지 ${d.length}명이 참여해 ${n}개의 벡터가 모였습니다.`
      : '아직 모인 자료가 없습니다. 첫 번째로 녹음해 보세요.';
  } catch (e) { $('#home-stat').textContent = `자료를 불러오지 못했습니다 (${Store.where()}).`; }
}

/* ===================== 녹음 ===================== */
const REC = { plan: [], got: new Map(), i: -1, running: false, abort: false, sel: null };
const key = (d, r) => d + '_' + r;

function buildPlan(reps) {
  REC.plan = [];
  for (let r = 0; r < reps; r++) for (let d = 0; d <= 9; d++) REC.plan.push({ d, r });
}
function renderBeads() {
  $('#beads').innerHTML = REC.plan.map((p, i) =>
    `<div class="bead ${REC.got.has(key(p.d, p.r)) ? 'done' : ''} ${i === REC.i ? 'now' : ''}">${p.d}</div>`).join('');
}
const FR = () => Mic.FRAMES;
function heat(cv, v, cell) {
  const n = v.length / 8, px = cell || 10;
  const c = cv.getContext('2d'); cv.width = n * px; cv.height = 8 * px;
  for (let t = 0; t < n; t++) for (let b = 0; b < 8; b++) {
    const x = v[t * 8 + b];
    c.fillStyle = `rgb(${40 + x * 215},${32 + x * 130},${21 + x * 40})`;
    c.fillRect(t * px, (7 - b) * px, px, px);
  }
}
function renderTiles() {
  const host = $('#tiles'), arr = [...REC.got.values()].sort((a, b) => a.r - b.r || a.d - b.d);
  host.innerHTML = arr.map(s =>
    `<div class="tile ${REC.sel === key(s.d, s.r) ? 'sel' : ''}" data-k="${key(s.d, s.r)}">
       <canvas></canvas>
       <div class="lab"><span class="d">${s.d}</span><span>${s.r + 1}회차 · ${s.ms}ms</span></div>
     </div>`).join('');
  [...host.children].forEach((el, i) => heat(el.querySelector('canvas'), arr[i].v));
  host.querySelectorAll('.tile').forEach(el => el.onclick = () => {
    REC.sel = REC.sel === el.dataset.k ? null : el.dataset.k; renderTiles();
  });
  $('#cnt').textContent = REC.got.size;
  $('#b-send').disabled = REC.got.size === 0 || REC.running;
  $('#b-redo').disabled = !REC.sel || REC.running;
  $('#b-clear').disabled = REC.got.size === 0 || REC.running;
}

/* 소리 세기 그래프 */
const LV = new Array(220).fill(0);
function drawWave(level) {
  LV.push(Math.min(1, level * 6)); LV.shift();
  const cv = $('#wave'), r = cv.getBoundingClientRect();
  cv.width = r.width; cv.height = r.height;
  const c = cv.getContext('2d'), W = cv.width, H = cv.height;
  c.clearRect(0, 0, W, H);
  c.beginPath(); c.moveTo(0, H);
  LV.forEach((v, i) => c.lineTo(i / (LV.length - 1) * W, H - v * H * 0.9));
  c.lineTo(W, H); c.closePath();
  const g = c.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, 'rgba(255,255,255,.42)'); g.addColorStop(1, 'rgba(255,255,255,.10)');
  c.fillStyle = g; c.fill();
  c.strokeStyle = 'rgba(255,255,255,.80)'; c.lineWidth = 2;
  c.beginPath();
  LV.forEach((v, i) => i ? c.lineTo(i / (LV.length - 1) * W, H - v * H * 0.9)
                         : c.moveTo(0, H - v * H * 0.9));
  c.stroke();
  const th = Math.min(1, Mic.floor() * 1.6 * 6);
  c.strokeStyle = 'rgba(255,255,255,.34)'; c.lineWidth = 1; c.setLineDash([6, 6]);
  c.beginPath(); c.moveTo(0, H - th * H * .9); c.lineTo(W, H - th * H * .9); c.stroke();
  c.setLineDash([]);
}

async function captureOne(d, r) {
  $('#big').textContent = d;
  $('#hint').textContent = `“${d}” 라고 또박또박 말해 주세요`;
  const res = await Mic.capture({ onTick: (lv, st) => {
    drawWave(lv);
    if (st === 'voice') $('#hint').textContent = '듣고 있습니다…';
  }});
  if (!res || !res.ok) return res;
  REC.got.set(key(d, r), { d, r, v: res.v, ms: res.ms });
  renderTiles();
  $('#hint').textContent = `저장했습니다 — ${Mic.DIM ?? 64}개의 숫자로 바뀌었습니다`;
  return res;
}

async function runRec() {
  REC.running = true; REC.abort = false;
  $('#b-start').disabled = true; $('#b-skip').disabled = false; $('#b-stop').disabled = false;
  renderTiles();
  try { await Mic.start(); }
  catch { toast('마이크를 쓸 수 없습니다. 권한을 확인해 주세요.'); return endRec(); }

  $('#big').textContent = '!'; 
  $('#hint').textContent = '곧 0부터 9까지 차례로 나옵니다. 화면의 숫자를 또박또박 한 번씩 말하면 됩니다.';
  $('#rec-msg').textContent = '지침을 읽는 중… (3초)';
  const t0 = performance.now();
  while (performance.now() - t0 < 3000 && !REC.abort) { drawWave(Mic.frame().level); await sleep(33); }
  if (REC.abort) return endRec();

  $('#hint').textContent = '조용히 해주세요 — 주변 소음을 재는 중';
  $('#rec-msg').textContent = '소음 기준을 잡는 중…';
  await Mic.calibrate(900);
  $('#rec-msg').textContent = '';

  let lastRound = -1;
  for (let i = 0; i < REC.plan.length; i++) {
    if (REC.abort) break;
    REC.i = i; renderBeads();
    const p = REC.plan[i];
    if (p.r !== lastRound) {                       // 회차가 바뀌는 순간
      if (lastRound >= 0) {
        $('#big').textContent = '↻';
        $('#hint').textContent = `${p.r + 1}회차 — 다시 처음부터 하겠습니다`;
        $('#rec-msg').textContent = `${REC.plan.length / 10}회 중 ${p.r + 1}회차`;
        const t = performance.now();
        while (performance.now() - t < 2000 && !REC.abort) { drawWave(Mic.frame().level); await sleep(33); }
        if (REC.abort) break;
        $('#rec-msg').textContent = '';
      }
      lastRound = p.r;
    }
    if (REC.got.has(key(p.d, p.r))) continue;
    let res = await captureOne(p.d, p.r);
    if (REC.abort) break;
    if (!res || !res.ok) {
      if (res && res.reason === 'cancel') { i--; continue; }
      $('#hint').textContent = res && res.reason === 'short'
        ? '너무 짧습니다. 다시 한 번 말해 주세요' : '소리가 들리지 않습니다. 다시 시도합니다';
      await sleep(900); i--; continue;
    }
    await sleep(200);                        // 가라앉은 뒤 0.2초
  }
  REC.i = -1; renderBeads();
  if (!REC.abort) { $('#big').textContent = '✓'; $('#hint').textContent = '모두 마쳤습니다. 결과 전송을 눌러 주세요.'; }
  endRec();
}
function endRec() {
  REC.running = false;
  $('#b-start').disabled = false; $('#b-skip').disabled = true; $('#b-stop').disabled = true;
  Mic.stop(); renderTiles();
}
function abortRec() { if (REC.running) { REC.abort = true; Mic.cancelCapture(); } }

async function redoOne(k) {
  const [d, r] = k.split('_').map(Number);
  REC.running = true; renderTiles();
  $('#b-start').disabled = true; $('#b-stop').disabled = false;
  try { await Mic.start(); } catch { toast('마이크를 쓸 수 없습니다.'); REC.running = false; return renderTiles(); }
  await Mic.calibrate(700);
  const res = await captureOne(d, r);
  if (!res || !res.ok) toast('다시 받지 못했습니다. 한 번 더 눌러 주세요.');
  Mic.stop(); REC.running = false;
  $('#b-start').disabled = false; $('#b-stop').disabled = true;
  renderTiles();
}

/* 버튼 */
$('#b-start').onclick = () => { buildPlan(Math.max(4, Math.min(10, +$('#reps').value || 4))); renderBeads(); runRec(); };
$('#b-skip').onclick  = () => Mic.cancelCapture();
$('#b-stop').onclick  = () => { abortRec(); toast('녹음을 멈췄습니다. 타일을 눌러 다시 녹음할 수 있습니다.'); };
$('#b-redo').onclick  = () => { if (REC.sel) redoOne(REC.sel); };
$('#b-clear').onclick = () => { if (confirm('이 브라우저에 모아 둔 녹음 결과를 모두 지울까요?')) { REC.got.clear(); REC.sel = null; renderTiles(); renderBeads(); } };
$('#b-send').onclick  = async () => {
  const samples = [...REC.got.values()].map(s => ({ digit: s.d, rep: s.r, v: s.v }));
  if (!samples.length) return;
  $('#b-send').disabled = true;
  try {
    const d = await Store.save($('#who').value.trim(), samples);
    toast(`${Store.where()}에 저장했습니다. 자료 번호 ${d.no}번 · ${d.count}개`, 3400);
    REC.got.clear(); REC.sel = null; renderTiles(); renderBeads();
  } catch (e) { toast('전송하지 못했습니다: ' + e.message, 3400); }
  $('#b-send').disabled = false;
};
renderTiles(); homeStat();
