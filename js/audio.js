/* 마이크 → 로그-멜 스펙트로그램 → 특징벡터.
   표준 음성인식과 같은 방식: 20~25ms 창마다 주파수 세기를 재고,
   사람 귀를 닮은 멜 척도(1kHz까지 선형, 그 위로는 로그)로 20개 대역에 모은다.
   시간은 16구간으로 맞춰 20×16 = 320개.
   마지막에 대역별 평균을 빼서(CMN) 목소리 음색과 마이크 색깔을 지운다.            */
(function (root) {
  'use strict';
  const BANDS  = 20;          // 멜 필터 개수
  const FRAMES = 16;          // 시간 구간
  const DIM    = BANDS * FRAMES;
  const FMIN = 80, FMAX = 7000;

  let ctx=null, stream=null, analyser=null, src=null, cancelFlag=false;
  let timeBuf=null, freqBuf=null, raf=0, filt=null;
  let noiseFloor = 0.012;

  const hz2mel = f => 2595 * Math.log10(1 + f / 700);
  const mel2hz = m => 700 * (10 ** (m / 2595) - 1);

  // 멜 삼각필터 20개를 FFT 빈 위에 깐다
  function buildFilters(nBins, sampleRate) {
    const nyq = sampleRate / 2, hi = Math.min(FMAX, nyq - 1);
    const m0 = hz2mel(FMIN), m1 = hz2mel(hi);
    const pts = [];
    for (let i = 0; i < BANDS + 2; i++) pts.push(mel2hz(m0 + (m1 - m0) * i / (BANDS + 1)));
    const bin = f => Math.min(nBins - 1, Math.max(0, Math.round(f / nyq * (nBins - 1))));
    const out = [];
    for (let b = 0; b < BANDS; b++) {
      let lo = bin(pts[b]), mid = bin(pts[b + 1]), hi2 = bin(pts[b + 2]);
      if (mid <= lo) mid = lo + 1;
      if (hi2 <= mid) hi2 = mid + 1;
      out.push({ lo, mid, hi: Math.min(nBins - 1, hi2) });
    }
    return out;
  }

  async function start() {
    if (ctx) return;
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: false }
    });
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') await ctx.resume();
    src = ctx.createMediaStreamSource(stream);
    analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;              // 48kHz 기준 약 21ms 창
    analyser.smoothingTimeConstant = 0;   // 시간 평활 끔 — 자음이 뭉개지면 안 된다
    analyser.minDecibels = -85;
    analyser.maxDecibels = -20;
    src.connect(analyser);
    timeBuf = new Uint8Array(analyser.fftSize);
    freqBuf = new Uint8Array(analyser.frequencyBinCount);
    filt = buildFilters(analyser.frequencyBinCount, ctx.sampleRate);
  }
  function stop() {
    cancelAnimationFrame(raf);
    if (stream) stream.getTracks().forEach(t => t.stop());
    if (ctx) ctx.close();
    ctx = stream = analyser = src = null;
  }
  const isOn = () => !!ctx;

  // 한 프레임: 소리 세기(RMS)와 멜 대역 20개
  function frame() {
    analyser.getByteTimeDomainData(timeBuf);
    let s = 0;
    for (let i = 0; i < timeBuf.length; i++) { const d = (timeBuf[i] - 128) / 128; s += d * d; }
    const level = Math.sqrt(s / timeBuf.length);

    analyser.getByteFrequencyData(freqBuf);
    const band = new Float64Array(BANDS);
    for (let b = 0; b < BANDS; b++) {
      const f = filt[b];
      let acc = 0, wsum = 0;
      for (let i = f.lo; i <= f.hi; i++) {
        const w = i <= f.mid ? (i - f.lo + 1) / (f.mid - f.lo + 1)
                             : (f.hi - i + 1) / (f.hi - f.mid + 1);
        acc += freqBuf[i] * w; wsum += w;
      }
      band[b] = wsum ? acc / wsum / 255 : 0;
    }
    return { level, band };
  }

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

  function capture(opt) {
    const o = Object.assign({ onTick:null, maxMs:2600, holdMs:260, minMs:150, timeoutMs:9000 }, opt);
    return new Promise(resolve => {
      const on = noiseFloor * 1.6, off = noiseFloor * 1.15;
      let state='wait', t0=performance.now(), startT=0, lastLoud=0;
      const frames=[], pre=[];
      cancelFlag = false;
      (function loop() {
        if (!ctx) return resolve({ ok:false, reason:'closed' });
        if (cancelFlag) { cancelFlag=false; cancelAnimationFrame(raf); return resolve({ ok:false, reason:'cancel' }); }
        const f = frame(), now = performance.now();
        if (o.onTick) o.onTick(f.level, state);
        if (state === 'wait') {
          pre.push(f.band); if (pre.length > 3) pre.shift();     // 시작 직전 3프레임도 담는다
          if (f.level > on) { state='voice'; startT=now; lastLoud=now; frames.push(...pre, f.band); }
          else if (now - t0 > o.timeoutMs) { cancelAnimationFrame(raf); return resolve({ ok:false, reason:'timeout' }); }
        } else {
          frames.push(f.band);
          if (f.level > off) lastLoud = now;
          const dur = now - startT;
          if ((now - lastLoud > o.holdMs && dur > o.minMs) || dur > o.maxMs) {
            cancelAnimationFrame(raf);
            if (frames.length < 6) return resolve({ ok:false, reason:'short' });
            return resolve({ ok:true, v: toVector(frames), ms: Math.round(dur) });
          }
        }
        raf = requestAnimationFrame(loop);
      })();
    });
  }

  /* 프레임 묶음 → 16구간 평균 → 대역별 평균 빼기(CMN) → 표준편차로 나눔 → 0~1 */
  function toVector(frames) {
    const n = frames.length, M = [];
    for (let t = 0; t < FRAMES; t++) {
      const lo = Math.floor(t * n / FRAMES), hi = Math.max(lo + 1, Math.floor((t + 1) * n / FRAMES));
      const row = new Float64Array(BANDS);
      for (let b = 0; b < BANDS; b++) {
        let s = 0; for (let i = lo; i < hi; i++) s += frames[i][b];
        row[b] = s / (hi - lo);
      }
      M.push(row);
    }
    // 대역별 평균 제거 — 목소리 음색과 마이크 색깔을 지운다
    for (let b = 0; b < BANDS; b++) {
      let m = 0; for (let t = 0; t < FRAMES; t++) m += M[t][b];
      m /= FRAMES;
      for (let t = 0; t < FRAMES; t++) M[t][b] -= m;
    }
    // 전체 표준편차로 나누고 0.5 중심으로 옮김
    let s2 = 0;
    for (let t = 0; t < FRAMES; t++) for (let b = 0; b < BANDS; b++) s2 += M[t][b] * M[t][b];
    const sd = Math.sqrt(s2 / (FRAMES * BANDS)) || 1e-6;
    const v = new Array(DIM);
    for (let t = 0; t < FRAMES; t++) for (let b = 0; b < BANDS; b++) {
      const x = M[t][b] / (3 * sd) + 0.5;
      v[t * BANDS + b] = Math.round(Math.min(1, Math.max(0, x)) * 1000) / 1000;
    }
    return v;
  }

  function cancelCapture() { cancelFlag = true; }
  root.Mic = { start, stop, isOn, frame, calibrate, floor, capture, cancelCapture, toVector,
               FRAMES, BANDS, DIM };
  root.DIM = DIM;
})(window);
