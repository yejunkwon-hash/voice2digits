/* 이 기기에서 학습할 때 쓰는 Web Worker.
   화면(메인 스레드)과 따로 돌아서 학습 중에도 화면이 멈추지 않고,
   다른 탭으로 넘어가도 학습이 계속된다(예전에는 requestAnimationFrame 이라 멈췄다).

   받는 메시지:  {cmd:'hello'} · {cmd:'start', X, Y, N, fresh, epochs, model, lr, seed} · {cmd:'stop'}
   보내는 메시지: {type:'ready', kernel} · {type:'phase'} · {type:'picked'} · {type:'progress', losses}
                · {type:'done', model, lr, seed, stopped, diverged, ms, kernel} · {type:'error', message}  */
const V = self.location.search || '';                  // 'js/train-worker.js?v=7' 의 '?v=7'
importScripts('nn.js' + V, 'kernel-wasm.js' + V, 'engine.js' + V);

const ready = Engine.init();
let busy = false, stopReq = false;

// 0ms 양보: 타이머는 4ms 로 묶이므로 MessageChannel 로 이벤트 루프를 한 바퀴 돌린다
const ch = new MessageChannel(), waiters = [];
ch.port1.onmessage = () => { const r = waiters.shift(); if (r) r(); };
const pause = () => new Promise(r => { waiters.push(r); ch.port2.postMessage(0); });

onmessage = async ({ data: m }) => {
  if (m.cmd === 'stop') { stopReq = true; return; }
  if (m.cmd === 'hello') { postMessage({ type: 'ready', kernel: await ready }); return; }
  if (m.cmd !== 'start') return;
  if (busy) { postMessage({ type: 'error', message: '이미 학습 중입니다' }); return; }
  busy = true; stopReq = false;
  try {
    const kernel = await ready;
    const X = new Float64Array(m.X), Y = new Uint8Array(m.Y), N = m.N;
    const shape = m.model ? m.model.shape : NN.SHAPE;
    const K = Engine.createKernel(shape, X, Y, N);
    const st = {};
    const gen = Engine.session({
      gradSum: mm => K.grad(mm), grads: K.grads, N,
      fresh: !!m.fresh, epochs: m.epochs,
      model: m.model ? Engine.clone(m.model) : null, lr: m.lr, seed: m.seed, state: st
    });
    const t0 = performance.now();
    const r = await Engine.run(gen, {
      onEvent: ev => postMessage(ev),
      onProgress: losses => postMessage({ type: 'progress', losses }),
      shouldStop: () => stopReq, pause
    });
    const fin = r.stopped ? st : r;
    postMessage({ type: 'done', stopped: r.stopped, diverged: !!fin.diverged,
                  model: fin.model || null, lr: fin.lr, seed: fin.seed,
                  ms: performance.now() - t0, kernel });
  } catch (e) {
    postMessage({ type: 'error', message: String((e && e.message) || e) });
  }
  busy = false;
};
