'use strict';
/* 관리자: 비밀번호를 맞히면 자료를 지울 수 있다.
   브라우저 안의 잠금이라 '실수 방지' 수준이지 보안은 아니다. README 참고. */
const ADMIN_PW = 'Owner2';
let admOk = false;

function admOpen() { $('#adm').classList.add('on'); admOk ? admLoad() : admLock(); }
function admLock() {
  admOk = false;
  $('#adm-lock').style.display = 'block';
  $('#adm-body').style.display = 'none';
  $('#adm-msg').textContent = '';
  $('#adm-pw').value = '';
  setTimeout(() => $('#adm-pw').focus(), 60);
}
function admTry() {
  if ($('#adm-pw').value === ADMIN_PW) {
    admOk = true;
    $('#adm-lock').style.display = 'none';
    $('#adm-body').style.display = 'block';
    admLoad();
  } else {
    $('#adm-msg').textContent = '비밀번호가 맞지 않습니다.';
    $('#adm-pw').select();
  }
}
async function boxLoad() {
  const host = $('#box-list');
  let bs;
  try { bs = await Store.boxes(); }
  catch (e) { host.innerHTML = `<p class="tiny">모음을 불러오지 못했습니다: ${e.message}</p>`; return; }
  if (!bs.length) { host.innerHTML = '<p class="tiny">모음이 없습니다. 아래에서 하나 만들어 주세요.</p>'; return; }
  host.innerHTML = bs.map(b => `<div class="boxrow ${b.active ? 'on' : ''}" data-id="${b.id}">
      <b style="flex:1;min-width:90px">${b.name}</b>
      ${b.active ? '<span class="tag">지금 모으는 중</span>'
                 : '<button class="act">여기로 모으기</button>'}
      <button class="rm">삭제</button></div>`).join('');
  host.querySelectorAll('.act').forEach(btn => btn.onclick = async () => {
    btn.disabled = true;
    try { await Store.boxActivate(btn.closest('.boxrow').dataset.id); toast('이제 여기로 모입니다.'); boxLoad(); refreshBox(); }
    catch (e) { btn.disabled = false; toast('바꾸지 못했습니다: ' + e.message, 4000); }
  });
  host.querySelectorAll('.rm').forEach(btn => btn.onclick = async () => {
    const row = btn.closest('.boxrow');
    if (!confirm(`모음 "${row.querySelector('b').textContent}" 을 지울까요? 안에 있던 자료는 남지만 모음에서 빠집니다.`)) return;
    btn.disabled = true;
    try { await Store.boxRemove(row.dataset.id); boxLoad(); refreshBox(); }
    catch (e) { btn.disabled = false; toast('지우지 못했습니다: ' + e.message, 4000); }
  });
}
$('#box-add').onclick = async () => {
  const n = $('#box-name').value.trim();
  if (!n) return toast('모음 이름을 적어 주세요.');
  $('#box-add').disabled = true;
  try { await Store.boxAdd(n); $('#box-name').value = ''; toast(`"${n}" 모음을 만들었습니다.`); boxLoad(); refreshBox(); }
  catch (e) { toast('만들지 못했습니다: ' + e.message, 4000); }
  $('#box-add').disabled = false;
};
$('#box-name').onkeydown = e => { if (e.key === 'Enter') $('#box-add').click(); };

async function admLoad() {
  boxLoad();
  const host = $('#adm-list');
  host.innerHTML = '<p class="tiny">불러오는 중…</p>';
  let rows;
  try { rows = await Store.list(); }
  catch (e) { host.innerHTML = `<p class="tiny">불러오지 못했습니다: ${e.message}</p>`; return; }
  if (!rows.length) { host.innerHTML = '<p class="tiny">저장된 자료가 없습니다.</p>'; return; }
  const total = rows.reduce((a, r) => a + r.count, 0);
  host.innerHTML = `<p class="tiny" style="margin-bottom:10px">자료 ${rows.length}건 · 표본 ${total}개</p>` +
    rows.map(r => {
      const t = new Date(r.createdAt), z = n => String(n).padStart(2, '0');
      return `<div class="admrow" data-id="${r.id}">
        <b style="min-width:46px">${r.no}번</b>
        <span style="flex:1;min-width:80px">${r.name ? maskName(r.name) : '<span class="tiny">이름 없음</span>'}</span>
        <span class="tiny num">${r.count}개</span>
        <span class="tiny num">${t.getFullYear()}.${z(t.getMonth()+1)}.${z(t.getDate())} ${z(t.getHours())}:${z(t.getMinutes())}</span>
        <button class="del">삭제</button></div>`;
    }).join('');
  host.querySelectorAll('.del').forEach(b => b.onclick = async () => {
    const row = b.closest('.admrow'), id = row.dataset.id;
    const who = row.querySelector('span').textContent.trim();
    if (!confirm(`${row.querySelector('b').textContent} ${who} 자료를 지울까요? 되돌릴 수 없습니다.`)) return;
    b.disabled = true; b.textContent = '지우는 중';
    try { await Store.remove(id); toast('지웠습니다.'); TR.all = null; admLoad(); if (TR.rows.length) loadDatasets(); }
    catch (e) { b.disabled = false; b.textContent = '삭제'; toast('지우지 못했습니다: ' + e.message, 4000); }
  });
}
$('#b-admin').onclick   = admOpen;
$('#adm-close').onclick = () => $('#adm').classList.remove('on');
$('#adm-go').onclick    = admTry;
$('#adm-pw').onkeydown  = e => { if (e.key === 'Enter') admTry(); };
$('#adm-reload').onclick = admLoad;
$('#adm-out').onclick   = admLock;
$('#adm').onclick = e => { if (e.target.id === 'adm') $('#adm').classList.remove('on'); };
