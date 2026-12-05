/* 녹음이 끝나면 화면 한가운데에 큰 "결과 전송"을 띄운다.
   전송하지 않고 창을 닫으려 하면 한 번 붙잡는다.
   index.html 의 <script src="js/app.js"></script> 다음에 한 줄 넣으면 끝.  */
(function () {
  'use strict';
  let shown = false, polling = 0;

  /* ---------- 화면 ---------- */
  const el = document.createElement('div');
  el.id = 'sendgate';
  el.innerHTML = `
    <div class="sg-back"></div>
    <div class="sg-card" role="dialog" aria-modal="true" aria-labelledby="sg-t">
      <div class="sg-check">✓</div>
      <h2 id="sg-t">녹음을 마쳤습니다</h2>
      <p class="sg-sub"><b id="sg-n">0</b>개를 받았습니다. <b>아직 저장되지 않았습니다.</b><br>
         아래 단추를 눌러야 서버로 올라갑니다.</p>
      <label class="sg-lab">이름
        <input type="text" id="sg-who" maxlength="12" placeholder="예: 지호" autocomplete="off">
      </label>
      <p class="sg-mask" id="sg-mask">&nbsp;</p>
      <button type="button" class="sg-go" id="sg-go">결과 전송</button>
      <button type="button" class="sg-later" id="sg-later">나중에 보내기</button>
    </div>`;

  const css = document.createElement('style');
  css.textContent = `
    #sendgate{position:fixed;inset:0;z-index:9000;display:none}
    #sendgate.on{display:block}
    #sendgate .sg-back{position:absolute;inset:0;background:rgba(42,32,21,.55);backdrop-filter:blur(3px);
      animation:sgf .25s ease both}
    #sendgate .sg-card{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);
      width:min(92vw,470px);background:var(--cream,#FBF0DB);border-radius:28px;padding:34px 32px 26px;
      box-shadow:0 24px 60px rgba(42,32,21,.34);text-align:center;animation:sgp .3s cubic-bezier(.2,.9,.3,1) both}
    @keyframes sgf{from{opacity:0}to{opacity:1}}
    @keyframes sgp{from{opacity:0;transform:translate(-50%,-46%) scale(.96)}to{opacity:1;transform:translate(-50%,-50%) scale(1)}}
    #sendgate .sg-check{width:64px;height:64px;margin:0 auto 14px;border-radius:50%;
      background:var(--orange,#DD7A1E);color:#fff;font-size:34px;line-height:64px;font-weight:700}
    #sendgate h2{font-size:26px;letter-spacing:-.4px;margin-bottom:10px;color:var(--ink,#2A2015)}
    #sendgate .sg-sub{font-size:15px;line-height:1.65;color:rgba(42,32,21,.72);margin-bottom:20px}
    #sendgate .sg-lab{display:block;text-align:left;font-size:13px;color:rgba(42,32,21,.6);margin-bottom:4px}
    #sendgate input{width:100%;margin-top:6px;padding:13px 14px;font:400 17px/1 var(--sans,sans-serif);
      border:1.5px solid rgba(42,32,21,.18);border-radius:14px;background:#fff;color:var(--ink,#2A2015)}
    #sendgate input:focus{outline:2px solid var(--amber,#F0A64E);border-color:transparent}
    #sendgate .sg-mask{font-size:13px;color:rgba(42,32,21,.6);margin:7px 2px 16px;text-align:left;min-height:18px}
    #sendgate .sg-go{width:100%;padding:18px;border:0;border-radius:18px;cursor:pointer;
      background:var(--orange,#DD7A1E);color:#fff;font:600 21px/1 var(--sans,sans-serif);letter-spacing:-.3px;
      box-shadow:0 8px 20px rgba(221,122,30,.34)}
    #sendgate .sg-go:hover{filter:brightness(1.06)}
    #sendgate .sg-go:disabled{opacity:.6;cursor:default;box-shadow:none}
    #sendgate .sg-later{margin-top:12px;background:none;border:0;cursor:pointer;
      font:400 14px/1 var(--sans,sans-serif);color:rgba(42,32,21,.5);text-decoration:underline;padding:6px}
    @media (max-width:420px){ #sendgate .sg-card{padding:28px 20px 20px} #sendgate h2{font-size:23px} }`;

  function mount() {
    if (document.querySelector('#sendgate')) return;
    document.head.appendChild(css);
    document.body.appendChild(el);
    const who = el.querySelector('#sg-who'), mask = el.querySelector('#sg-mask');
    who.addEventListener('input', () => {
      const v = who.value.trim();
      const main = document.querySelector('#who');
      if (main) { main.value = who.value; main.dispatchEvent(new Event('input')); }
      mask.innerHTML = v ? `<b>${typeof maskName === 'function' ? maskName(v) : v}</b> 로 올라갑니다` : '&nbsp;';
    });
    who.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); send(); } });
    el.querySelector('#sg-go').onclick = send;
    el.querySelector('#sg-later').onclick = close;
    el.querySelector('.sg-back').onclick = close;
  }

  const open = () => {
    const main = document.querySelector('#who');
    const w = el.querySelector('#sg-who');
    if (main && main.value) { w.value = main.value; w.dispatchEvent(new Event('input')); }
    el.querySelector('#sg-n').textContent = REC.got.size;
    el.classList.add('on');
    setTimeout(() => w.focus(), 220);
  };
  const close = () => el.classList.remove('on');

  function send() {
    const w = el.querySelector('#sg-who'), go = el.querySelector('#sg-go');
    if (!w.value.trim()) { w.focus(); w.style.outline = '2px solid #DD7A1E';
      setTimeout(() => w.style.outline = '', 1600); return; }
    const main = document.querySelector('#who');
    if (main) main.value = w.value;
    go.disabled = true; go.textContent = '보내는 중…';
    document.querySelector('#b-send').click();
    // 전송에 성공하면 REC.got 가 비워진다. 그걸 보고 닫는다.
    clearInterval(polling);
    let t = 0;
    polling = setInterval(() => {
      if (REC.got.size === 0) { clearInterval(polling); go.disabled = false; go.textContent = '결과 전송'; close(); }
      else if (++t > 60) { clearInterval(polling); go.disabled = false; go.textContent = '다시 보내기'; }
    }, 250);
  }

  /* ---------- 녹음이 끝났는지 지켜본다 ---------- */
  setInterval(() => {
    if (typeof REC === 'undefined') return;
    if (REC.got.size === 0) { shown = false; return; }
    if (!REC.running && !shown) { shown = true; open(); }
  }, 400);

  /* ---------- 안 보내고 나가려 하면 붙잡는다 ---------- */
  addEventListener('beforeunload', e => {
    if (typeof REC !== 'undefined' && REC.got.size > 0) { e.preventDefault(); e.returnValue = ''; }
  });

  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', mount); else mount();
  window.SendGate = { open, close };
})();
