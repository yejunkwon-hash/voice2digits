/* 마이크 → 소리 세기 그래프 → 64차원 특징벡터.
   8개 시간 구간 × 8개 주파수 대역 = 64. 길이가 달라도 항상 8구간으로 맞춘다. */
(function (root) {
  'use strict';
  const BANDS = [100, 200, 350, 550, 850, 1300, 2000, 3000, 4500]; // 8개 대역의 경계(Hz)
  const FRAMES = 8;            // 시간 구간 수. 8×8대역 = 64차원

  let ctx = null, stream = null, analyser = null, src = null, cancelFlag = false;
  let timeBuf = null, freqBuf = null, raf = 0;
  let noiseFloor = 0.012;

  async function start() {
    if (ctx) return;
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: false }
    });
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') await ctx.resume();
    src = ctx.createMediaStreamSource(stream);
    analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    analyser.smoothingTimeConstant = 0.15;
    src.connect(analyser);
    timeBuf = new Uint8Array(analyser.fftSize);
    freqBuf = new Uint8Array(analyser.frequencyBinCount);
  }

  function stop() {
    cancelAnimationFrame(raf);
    if (stream) stream.getTracks().forEach(t => t.stop());
    if (ctx) ctx.close();
    ctx = stream = analyser = src = null;
  }
  const isOn = () => !!ctx;

  // 현재 프레임의 소리 세기(RMS)와 8개 대역 세기
  function frame() {
    analyser.getByteTimeDomainData(timeBuf);
    let sum = 0;
    for (let i = 0; i < timeBuf.length; i++) { const d = (timeBuf[i] - 128) / 128; sum += d * d; }
    const level = Math.sqrt(sum / timeBuf.length);

    analyser.getByteFrequencyData(freqBuf);
    const nyq = ctx.sampleRate / 2, n = freqBuf.length;
    const band = new Float64Array(8);
    for (let b = 0; b < 8; b++) {
      const lo = Math.max(0, Math.floor(BANDS[b] / nyq * n));
      const hi = Math.min(n - 1, Math.ceil(BANDS[b + 1] / nyq * n));
      let s = 0, c = 0;
      for (let i = lo; i <= hi; i++) { s += freqBuf[i]; c++; }
      band[b] = c ? s / c / 255 : 0;
    }
    return { level, band };
  }

  // 조용한 환경의 바닥 소음을 1초쯤 재서 문턱값을 정한다
  function calibrate(ms) {
    return new Promise(res => {
      const t0 = performance.now(); let peak = 0;
      (function loop() {
        if (!ctx) return res(noiseFloor);
        peak = Math.max(peak, frame().level);
        if (performance.now() - t0 < (ms || 900)) raf = requestAnimationFrame(loop);
        else { noiseFloor = Math.max(0.010, Math.min(0.06, peak * 1.9)); res(noiseFloor); }
      })();
    });
  }
  const floor = () => noiseFloor;

  /* 한 번의 발음을 잡는다.
     onTick(level, state) 로 그래프를 그리게 하고,
     소리가 올라왔다 다시 바닥으로 가라앉으면 끝낸다.                       */
  function capture(opt) {
    const o = Object.assign({ onTick: null, maxMs: 2600, holdMs: 240, minMs: 140, timeoutMs: 9000 }, opt);
    return new Promise(resolve => {
      const on = noiseFloor * 1.6, off = noiseFloor * 1.15;
      let state = 'wait', t0 = performance.now(), startT = 0, lastLoud = 0;
      const frames = [];
      cancelFlag = false;
      (function loop() {
        if (!ctx) return resolve({ ok: false, reason: 'closed' });
        if (cancelFlag) { cancelFlag = false; cancelAnimationFrame(raf); return resolve({ ok: false, reason: 'cancel' }); }
        const f = frame(), now = performance.now();
        if (o.onTick) o.onTick(f.level, state);
        if (state === 'wait') {
          if (f.level > on) { state = 'voice'; startT = now; lastLoud = now; frames.push(f.band); }
          else if (now - t0 > o.timeoutMs) { cancelAnimationFrame(raf); return resolve({ ok: false, reason: 'timeout' }); }
        } else {
          frames.push(f.band);
          if (f.level > off) lastLoud = now;
          const dur = now - startT;
          if ((now - lastLoud > o.holdMs && dur > o.minMs) || dur > o.maxMs) {
            cancelAnimationFrame(raf);
            if (frames.length < 4) return resolve({ ok: false, reason: 'short' });
            return resolve({ ok: true, v: toVector(frames), ms: Math.round(dur) });
          }
        }
        raf = requestAnimationFrame(loop);
      })();
    });
  }

  // 프레임 묶음 → 8구간으로 평균 압축 → 전체 최댓값으로 정규화 → 64개
  function toVector(frames) {
    const v = new Float64Array(FRAMES * 8);
    const n = frames.length;
    for (let t = 0; t < FRAMES; t++) {
      const lo = Math.floor(t * n / FRAMES), hi = Math.max(lo + 1, Math.floor((t + 1) * n / FRAMES));
      for (let b = 0; b < 8; b++) {
        let s = 0;
        for (let i = lo; i < hi; i++) s += frames[i][b];
        v[t * 8 + b] = s / (hi - lo);
      }
    }
    let mx = 0;
    for (let i = 0; i < v.length; i++) if (v[i] > mx) mx = v[i];
    if (mx > 1e-6) for (let i = 0; i < v.length; i++) v[i] = v[i] / mx;
    return Array.from(v, x => Math.round(x * 1000) / 1000);
  }

  function cancelCapture(){ cancelFlag = true; }
  root.DIM = FRAMES * 8;
  root.Mic = { start, stop, isOn, frame, calibrate, floor, capture, cancelCapture, toVector, FRAMES, BANDS };
})(window);
