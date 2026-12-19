'use strict';
/* 분류: 학습을 멈춘 그 순간의 가중치로 새 목소리를 판정한다. */
const TE = { log: [], busy: false, loop: false, stopReq: false };

function enterTest() {
  const has = !!TR.model && !TR.running;
  $('#nomodel').style.display = has ? 'none' : 'block';
  $('#haz').style.display     = has ? 'block' : 'none';
  if (!has) {
    $('#nomodel').querySelector('h3').textContent =
      TR.running ? '아직 학습이 끝나지 않았습니다' : '아직 학습한 모델이 없습니다';
    $('#nomodel').querySelector('p').textContent =
      TR.running ? '학습이 끝나야 그 가중치로 판정할 수 있습니다. 진척도를 확인해 주세요.'
                 : '학습 화면에서 자료를 고르고 한 번 돌린 뒤에 돌아와 주세요.';
    return;
  }
  // 파일에서 불러온 모델은 파일에 적힌 학습 기록을 보여 준다
  const st = TR.stats || {};
  const e = TR.lastEval || (TR.samples.length ? NN.evaluate(TR.model, TR.samples) : null);
  const sh = TR.model.shape.join(' → ');
  const ff = st.fromFile ? ' <span class="tiny">(파일 기록)</span>' : '';
  const n = st.samples != null ? st.samples : TR.samples.length;
  const src = TR.source && TR.source.kind === 'file'
    ? `<span><span class="tiny">모델</span><br><b>파일 ${esc(TR.source.name)}</b></span>` : '';
  $('#mstat').innerHTML =
    `<span><span class="tiny">멈춘 지점</span><br><b class="num">에폭 ${TR.stoppedAt || TR.hist.length}</b></span>
     <span><span class="tiny">평균 손실</span><br><b class="num">${e ? e.loss.toFixed(5) : '—'}</b>${e ? ff : ''}</span>
     <span><span class="tiny">학습 자료 정확도</span><br><b class="num">${e ? (e.acc*100).toFixed(1) + '%' : '—'}</b>${e ? ff : ''}</span>
     <span><span class="tiny">학습 표본</span><br><b class="num">${n ? n + '개' : '—'}</b></span>
     <span><span class="tiny">구조</span><br><b class="num">${sh}</b></span>${src}`;
  renderLog();
}
function bars(p, best) {
  return `<div class="bars">` + [...Array(10).keys()].map(k =>
    `<div class="bar"><span class="num" style="width:14px">${k}</span>
      <span class="track"><i style="width:${(p[k]*100).toFixed(1)}%;${k===best?'':'opacity:.5'}"></i></span>
      <span class="num" style="width:48px;text-align:right;opacity:.85">${p[k].toFixed(3)}</span></div>`).join('') + `</div>`;
}
function classify(v) {
  const p = NN.predict(TR.model, Float64Array.from(v));
  let best = 0, second = 0;
  for (let k = 0; k < 10; k++) if (p[k] > p[best]) best = k;
  for (let k = 0; k < 10; k++) if (k !== best && p[k] > p[second]) second = k;
  return { p: Array.from(p), best, margin: p[best] - p[second] };
}
async function listenOnce() {
  if (TE.busy || !TR.model) return;
  TE.busy = true; TE.stopReq = false;
  const btn = $('#b-listen'), st = $('#t-state');
  btn.classList.add('live'); btn.innerHTML = '듣는<br>중…';
  try { await Mic.start(); } catch { st.textContent = '마이크를 쓸 수 없습니다.'; return stopListen(); }
  st.textContent = '조용히 해주세요 — 주변 소음을 재는 중'; await Mic.calibrate(700);
  do {
    st.textContent = '숫자를 말해 보세요';
    const r = await Mic.capture({ onTick: (lv) => { if ($('#wave')) drawWave(lv); } });
    if (TE.stopReq) break;
    if (!r || !r.ok) { st.textContent = r && r.reason === 'short' ? '너무 짧습니다' : '소리를 못 들었습니다'; 
      if (!TE.loop) break; else continue; }
    const c = classify(r.v);
    TE.log.unshift({ id: Date.now() + Math.random(), ...c, v: r.v, ms: r.ms, truth: null });
    if (TE.log.length > 60) TE.log.pop();
    showResult(TE.log[0]); renderLog();
    st.textContent = TE.loop ? '계속 듣는 중 — 다음 숫자를 말해 보세요' : '';
  } while (TE.loop && !TE.stopReq);
  stopListen();
}
function stopListen() {
  TE.busy = false; Mic.stop();
  const btn = $('#b-listen');
  btn.classList.remove('live'); btn.innerHTML = TE.loop ? '계속<br>듣기' : '한 번<br>듣기';
  if (!TE.loop) $('#t-state').textContent = '버튼을 누르고 숫자를 말해 보세요.';
}
function showResult(it) {
  const conf = it.margin < .15 ? ' <span class="tiny">(자신 없음)</span>' : '';
  $('#t-result').innerHTML =
    `<div class="guess">${it.best}</div>
     <p class="tiny" style="text-align:center;margin:-4px 0 14px">1위와 2위 차이 ${it.margin.toFixed(3)}${conf}</p>
     ${bars(it.p, it.best)}
     <p class="tiny" style="margin-top:14px">들어간 입력 ${it.v.length}개</p>
     <canvas id="t-heat" style="width:100%;height:58px;border-radius:9px;margin-top:6px"></canvas>`;
  heat($('#t-heat'), it.v, 14);
}
function renderLog() {
  const host = $('#t-log');
  if (!TE.log.length) { host.innerHTML = '<p class="tiny">아직 시도가 없습니다.</p>'; $('#t-acc').textContent = '아직 없음'; return; }
  const judged = TE.log.filter(x => x.truth !== null);
  const hit = judged.filter(x => x.truth === x.best).length;
  $('#t-acc').textContent = judged.length
    ? `처음 듣는 목소리 정확도 ${hit}/${judged.length} · ${(hit/judged.length*100).toFixed(0)}%`
    : '맞았는지 표시해 주세요';
  host.innerHTML = TE.log.map(x => `<div class="logrow">
    <div class="top"><span class="g">${x.best}</span>
      <span class="tiny num" style="flex:1">차이 ${x.margin.toFixed(3)} · ${x.ms}ms</span>
      ${x.truth === null ? '<span class="tiny">판정 대기</span>'
        : x.truth === x.best ? '<span class="ok">맞음</span>'
        : `<span class="ng">틀림 · 정답 ${x.truth}</span>`}</div>
    ${x.truth === null ? `<div class="pick"><button data-i="${x.id}" data-t="${x.best}" class="ok">맞음</button>
      ${[...Array(10).keys()].map(k => `<button data-i="${x.id}" data-t="${k}">${k}</button>`).join('')}</div>` : ''}
  </div>`).join('');
  host.querySelectorAll('.pick button').forEach(b => b.onclick = () => {
    const it = TE.log.find(x => String(x.id) === b.dataset.i);
    if (it) { it.truth = +b.dataset.t; renderLog(); }
  });
}
$('#b-listen').onclick  = () => { TE.busy ? (TE.stopReq = true, Mic.cancelCapture()) : listenOnce(); };
$('#loopmode').onchange = e => { TE.loop = e.target.checked;
  $('#b-listen').innerHTML = TE.busy ? '듣는<br>중…' : (TE.loop ? '계속<br>듣기' : '한 번<br>듣기'); };
$('#b-tclear').onclick  = () => { TE.log = []; $('#t-result').innerHTML = ''; renderLog(); };
