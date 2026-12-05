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
  if (name === 'rec') refreshBox();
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

/* ---------- 반복 횟수 다이얼 (1~5) ---------- */
const DIAL = { v: 3, min: 1, max: 5, span: 240 };      // -120° ~ +120°
function dialAngle(v) { return -DIAL.span / 2 + (v - DIAL.min) / (DIAL.max - DIAL.min) * DIAL.span; }
function dialDraw() {
  $('#dptr').style.transform = `rotate(${dialAngle(DIAL.v)}deg)`;
  $('#dval').textContent = DIAL.v;
  const d = $('#dial'); d.setAttribute('aria-valuenow', DIAL.v);
  $('#dticks').querySelectorAll('text').forEach(t =>
    t.classList.toggle('on', +t.dataset.v === DIAL.v));
}
function dialSet(v, quiet) {
  v = Math.max(DIAL.min, Math.min(DIAL.max, Math.round(v)));
  if (v === DIAL.v) return;
  DIAL.v = v; dialDraw();
  if (!quiet && navigator.vibrate) navigator.vibrate(8);
}
(function initDial() {
  const g = $('#dticks');
  let h = '';
  for (let v = DIAL.min; v <= DIAL.max; v++) {
    const a = (dialAngle(v) - 90) * Math.PI / 180;
    h += `<text class="dtick" data-v="${v}" x="${66 + Math.cos(a) * 62}" y="${66 + Math.sin(a) * 62 + 4}">${v}</text>`;
  }
  g.innerHTML = h;
  g.querySelectorAll('text').forEach(t => t.onclick = e => { e.stopPropagation(); dialSet(+t.dataset.v); });

  const d = $('#dial');
  let dragging = false;
  const fromPoint = (cx, cy) => {
    const r = d.getBoundingClientRect();
    const x = cx - (r.left + r.width / 2), y = cy - (r.top + r.height / 2);
    let deg = Math.atan2(x, -y) * 180 / Math.PI;           // 위쪽이 0도
    deg = Math.max(-DIAL.span / 2, Math.min(DIAL.span / 2, deg));
    return DIAL.min + (deg + DIAL.span / 2) / DIAL.span * (DIAL.max - DIAL.min);
  };
  const move = e => { if (!dragging) return; e.preventDefault();
    const p = e.touches ? e.touches[0] : e; dialSet(fromPoint(p.clientX, p.clientY)); };
  const up = () => { dragging = false; };
  d.addEventListener('pointerdown', e => { if (REC.running) return;
    dragging = true; d.setPointerCapture?.(e.pointerId); dialSet(fromPoint(e.clientX, e.clientY)); });
  d.addEventListener('pointermove', move);
  addEventListener('pointerup', up); addEventListener('pointercancel', up);
  d.addEventListener('wheel', e => { if (REC.running) return;
    e.preventDefault(); dialSet(DIAL.v + (e.deltaY < 0 ? 1 : -1)); }, { passive: false });
  d.addEventListener('keydown', e => {
    if (REC.running) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp')   { e.preventDefault(); dialSet(DIAL.v + 1); }
    if (e.key === 'ArrowLeft'  || e.key === 'ArrowDown') { e.preventDefault(); dialSet(DIAL.v - 1); }
  });
  dialDraw();
})();

/* ---------- 모음(녹음 파일) ---------- */
let ACTIVE_BOX = null;
async function refreshBox() {
  try {
    const bs = await Store.boxes();
    ACTIVE_BOX = bs.find(b => b.active) || null;
    $('#boxnow').innerHTML = ACTIVE_BOX
      ? `이 녹음은 <b>${ACTIVE_BOX.name}</b> 모음에 들어갑니다.`
      : '모음이 아직 없습니다. 모음 없이 저장됩니다.';
  } catch { $('#boxnow').textContent = '모음을 확인하지 못했습니다.'; }
}

/* ===================== 녹음 ===================== */
const REC = { plan: [], got: new Map(), i: -1, running: false, abort: false, sel: null };
const key = (d, r) => d + '_' + r;

function buildPlan(reps) {
  REC.plan = [];
  for (let r = 0; r < reps; r++) for (let d = 0; d <= 9; d++) REC.plan.push({ d, r });
  REC.reps = reps;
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
function showMsg(opt) {                       // {title, sub, count, dots, quiet, ring}
  const m = $('#msg');
  if (!opt) { m.classList.remove('on', 'quiet'); $('#big').style.visibility = ''; return; }
  m.classList.add('on');
  m.classList.toggle('quiet', !!opt.quiet);
  $('#big').style.visibility = 'hidden';
  $('#mtitle').textContent = opt.title || '';
  $('#msub').textContent   = opt.sub || '';
  $('#mcount').innerHTML = opt.count != null
    ? `녹음이 곧 시작됩니다 <b>${opt.count}</b>`
    : (opt.ring ? '<span class="ring"></span>' : '');
  $('#mdots').innerHTML = opt.dots
    ? [...Array(opt.dots.n).keys()].map(i => `<i class="${i < opt.dots.on ? 'on' : ''}"></i>`).join('')
    : '';
}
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

const READ = ['영','일','이','삼','사','오','육','칠','팔','구'];   // 숫자를 읽는 법을 통일한다
async function captureOne(d, r) {
  $('#big').textContent = d;
  $('#hint').textContent = `“${READ[d]}” — 또박또박 말해 주세요`;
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

  // 1단계 — 배경 소음 측정 (따로 보여 준다)
  showMsg({ quiet: true, ring: true,
            title: '배경 소음을 재는 중',
            sub: '잠깐만 조용히 해주세요. 주변 소리를 기준으로 잡습니다.' });
  $('#hint').textContent = '1단계 · 소음 측정';
  $('#rec-msg').textContent = '';
  await Mic.calibrate(1300);
  if (REC.abort) { showMsg(null); return endRec(); }

  // 2단계 — 안내 + 3, 2, 1
  const TITLE = '영 · 일 · 이 · 삼 · 사 · 오 · 육 · 칠 · 팔 · 구';
  const SUB   = '이대로 또박또박 큰 소리로 이어서 말해 주세요. ‘하나, 둘, 셋’이 아닙니다. 숫자마다 한 박자씩 쉬면 쉬는 구간으로 열 개를 끊어 냅니다.';
  $('#hint').textContent = '2단계 · 곧 시작합니다';
  for (let c = 3; c >= 1; c--) {
    if (REC.abort) break;
    showMsg({ title: TITLE, sub: SUB, count: c });
    const t = performance.now();
    while (performance.now() - t < 1000 && !REC.abort) { drawWave(Mic.frame().level); await sleep(33); }
  }
  showMsg(null);
  if (REC.abort) return endRec();

  for (let r = 0; r < REC.reps; r++) {
    if (REC.abort) break;
    if (r > 0) {                                   // 회차 사이
      $('#hint').textContent = `${r + 1}회차`;
      $('#rec-msg').textContent = `${REC.reps}회 중 ${r + 1}회차`;
      for (let c = 2; c >= 1; c--) {
        if (REC.abort) break;
        showMsg({ title: `${r + 1}회차 — 다시 처음부터`, sub: SUB, count: c,
                  dots: { n: REC.reps, on: r } });
        const t = performance.now();
        while (performance.now() - t < 1000 && !REC.abort) { drawWave(Mic.frame().level); await sleep(33); }
      }
      showMsg(null);
      if (REC.abort) break;
    }
    let done = false, tries = 0;
    while (!done && !REC.abort && tries < 6) {
      tries++;
      REC.i = r * 10; renderBeads();
      $('#rec-msg').textContent = `${REC.reps}회 중 ${r + 1}회차` + (tries > 1 ? ` · ${tries}번째 시도` : '');
      $('#big').textContent = '0';
      $('#hint').textContent = '지금부터 0, 1, 2 … 9 순서로 말해 주세요';
      const res = await Mic.captureSequence({ need: 10, onTick: (lv, n, voicing) => {
        drawWave(lv);
        $('#big').textContent = n >= 10 ? '✓' : String(n);
        $('#hint').textContent = n >= 10 ? '열 개를 다 받았습니다 — 그만 말해도 됩니다'
                 : voicing ? `듣고 있습니다 — ${n}개까지 들었습니다`
                           : `${n} / 10 개 들었습니다`;
      }});
      if (REC.abort) break;
      const segs = (res && res.segs) || [];
      if (res && res.reason === 'cancel') continue;
      if (res && res.reason === 'timeout') {
        $('#hint').textContent = '소리가 들리지 않았습니다. 다시 시작합니다';
        await sleep(1200); continue;
      }
      if (segs.length === 10) {
        segs.forEach((v, d) => REC.got.set(key(d, r), { d, r, v, ms: 0 }));
        renderTiles(); renderBeads();
        $('#big').textContent = '✓';
        $('#hint').textContent = `열 개를 모두 받았습니다 (${r + 1}회차)`;
        done = true; await sleep(900);
      } else {
        showMsg({ title: `${segs.length}개로 들렸습니다`,
                  sub: segs.length < 10
                    ? '열 개가 안 됐습니다. 영·일·이·삼·사·오·육·칠·팔·구 를 더 큰 소리로, 한 박자씩 쉬며 다시 해주세요.'
                    : '열 개보다 많습니다. 한 숫자를 두 번 끊어 말했을 수 있습니다. 이어서 또박또박 말해 주세요.' });
        $('#hint').textContent = '다시 합니다';
        await sleep(2800);
        showMsg(null);
      }
    }
    if (!done && !REC.abort) { toast('여러 번 실패했습니다. 조용한 곳에서 다시 해보세요.', 4000); break; }
  }
  REC.i = -1; renderBeads();
  if (!REC.abort && REC.got.size) {
    $('#big').textContent = '✓';
    $('#hint').textContent = '모두 마쳤습니다. 이름을 적고 결과 전송을 눌러 주세요.';
  }
  endRec();
}
function endRec() {
  showMsg(null);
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
$('#b-start').onclick = () => { buildPlan(DIAL.v); renderBeads(); runRec(); };
$('#b-skip').onclick  = () => Mic.cancelCapture();
$('#b-stop').onclick  = () => { abortRec(); toast('녹음을 멈췄습니다. 타일을 눌러 다시 녹음할 수 있습니다.'); };
$('#b-redo').onclick  = () => { if (REC.sel) redoOne(REC.sel); };
$('#b-clear').onclick = () => { if (confirm('이 브라우저에 모아 둔 녹음 결과를 모두 지울까요?')) { REC.got.clear(); REC.sel = null; renderTiles(); renderBeads(); } };
$('#b-send').onclick  = async () => {
  const samples = [...REC.got.values()].map(s => ({ digit: s.d, rep: s.r, v: s.v }));
  if (!samples.length) return;
  const who = $('#who').value.trim();
  if (!who) {
    toast('이름을 먼저 적어 주세요. 누가 보낸 자료인지 알아야 합니다.', 3200);
    $('#who').focus();
    $('#who').style.outline = '2px solid #FFD9A8';
    setTimeout(() => $('#who').style.outline = '', 2200);
    return;
  }
  $('#b-send').disabled = true;
  try {
    const d = await Store.save(who, samples, ACTIVE_BOX && ACTIVE_BOX.id);
    toast(`${Store.where()}에 저장했습니다. 자료 번호 ${d.no}번 · ${d.count}개`, 3400);
    REC.got.clear(); REC.sel = null; renderTiles(); renderBeads();
  } catch (e) { toast('전송하지 못했습니다: ' + e.message, 3400); }
  $('#b-send').disabled = false;
};
$('#who').addEventListener('input', () => {
  const v = $('#who').value.trim();
  $('#whomask').innerHTML = v ? `<b>${maskName(v)}</b> 로 올라갑니다` : '&nbsp;';
});
renderTiles(); homeStat(); refreshBox();
