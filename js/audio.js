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
        else { noiseFloor = Math.max(0.008, Math.min(0.045, peak * 1.8)); res(noiseFloor); }
      })();
    });
  }
  const floor = () => noiseFloor;

  function capture(opt) {
    const o = Object.assign({ onTick:null, maxMs:2600, holdMs:260, minMs:150, timeoutMs:9000 }, opt);
    return new Promise(resolve => {
      const on = noiseFloor * 1.6, off = noiseFloor * 1.15;
      let state='wait', t0=performance.now(), startT=0, lastLoud=0;
      const frames=[];
      let lastLoudIdx = -1;                                   // 마지막으로 소리가 있던 프레임
      cancelFlag = false;
      (function loop() {
        if (!ctx) return resolve({ ok:false, reason:'closed' });
        if (cancelFlag) { cancelFlag=false; cancelAnimationFrame(raf); return resolve({ ok:false, reason:'cancel' }); }
        const f = frame(), now = performance.now();
        if (o.onTick) o.onTick(f.level, state);
        if (state === 'wait') {
          /* 앞의 pre-roll 을 담지 않는다.
             학습 자료를 만드는 segmentize() 는 문턱을 넘은 프레임부터 시작하므로
             여기서 앞뒤를 더 담으면 같은 발음이라도 다른 벡터가 된다.          */
          if (f.level > on) { state='voice'; startT=now; lastLoud=now; frames.push(f.band); lastLoudIdx = 0; }
          else if (now - t0 > o.timeoutMs) { cancelAnimationFrame(raf); return resolve({ ok:false, reason:'timeout' }); }
        } else {
          frames.push(f.band);
          if (f.level > off) { lastLoud = now; lastLoudIdx = frames.length - 1; }
          const dur = now - startT;
          if ((now - lastLoud > o.holdMs && dur > o.minMs) || dur > o.maxMs) {
            cancelAnimationFrame(raf);
            /* 뒤쪽 무음을 잘라낸다. segmentize() 의 cur.slice(0, len - quiet) 와 같은 처리.
               이것을 빼면 16구간 가운데 뒤 1/3이 침묵으로 채워져 학습 때와 시간축이 어긋난다. */
            const seg = frames.slice(0, Math.max(1, lastLoudIdx + 1));
            if (seg.length < 6) return resolve({ ok:false, reason:'short' });
            return resolve({ ok:true, v: toVector(seg), ms: Math.round(dur), frames: seg.length });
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

  /* 0~9 를 한 번에 받는다.
     먼저 끝까지 녹음해 두고, 나중에 나눔 기준(문턱값·쉬는 길이)을 바꿔 가며
     정확히 열 덩어리가 되는 조합을 찾는다. 한 번에 안 되면 말하는 사람이 아니라
     기준이 문제인 경우가 많기 때문이다.                                     */
  function segmentize(frames, onThr, offThr, gapN, minN) {
    const segs = []; let cur = null, quiet = 0;
    for (const f of frames) {
      if (!cur) { if (f.level > onThr) { cur = [f.band]; quiet = 0; } }
      else {
        cur.push(f.band);
        if (f.level > offThr) quiet = 0; else quiet++;
        if (quiet >= gapN) {
          if (cur.length - quiet >= minN) segs.push(cur.slice(0, cur.length - quiet));
          cur = null; quiet = 0;
        }
      }
    }
    if (cur && cur.length >= minN) segs.push(cur);
    return segs;
  }
  function bestSplit(frames, need, floorV) {
    const tries = [];
    for (const onM of [1.25, 1.5, 1.8, 2.2, 2.8, 3.6])
      for (const gapMs of [160, 220, 280, 360, 460]) {
        const gapN = Math.max(2, Math.round(gapMs / 16));
        const segs = segmentize(frames, floorV * onM, floorV * Math.max(1.05, onM * 0.72), gapN, 6);
        tries.push({ onM, gapMs, n: segs.length, segs });
      }
    const hit = tries.filter(t => t.n === need);
    if (hit.length) return hit[Math.floor(hit.length / 2)];       // 가운데 기준을 고른다
    tries.sort((x, y) => Math.abs(x.n - need) - Math.abs(y.n - need));
    return tries[0];
  }
  function captureSequence(opt) {
    const o = Object.assign({ need:10, onTick:null, tailMs:1700, maxMs:60000, startWaitMs:15000 }, opt);
    return new Promise(resolve => {
      const frames = [];
      const on = noiseFloor * 1.8, off = noiseFloor * 1.2;
      let started = false, lastLoud = 0, t0 = performance.now(), live = 0, inSeg = false, quiet = 0;
      cancelFlag = false;
      (function loop() {
        if (!ctx) return resolve({ ok:false, reason:'closed', segs:[] });
        if (cancelFlag) { cancelFlag = false; cancelAnimationFrame(raf);
          return resolve({ ok:false, reason:'cancel', segs:[] }); }
        const f = frame(), now = performance.now();
        frames.push(f);
        // 화면에 보여줄 대략의 진행 수
        if (!inSeg) { if (f.level > on) { inSeg = true; quiet = 0; started = true; lastLoud = now; } }
        else {
          if (f.level > off) { quiet = 0; lastLoud = now; } else quiet++;
          if (quiet > 16) { inSeg = false; live++; }
        }
        if (o.onTick) o.onTick(f.level, live, inSeg);

        // 열 개를 다 받으면 바로 멈춘다 — 뒤에 "십"을 더 말해도 안 들어가게
        if (live >= o.need && !inSeg) {
          cancelAnimationFrame(raf);
          const best = bestSplit(frames, o.need, noiseFloor);
          return resolve({ ok:true, segs: best.segs.map(toVector), tried: best, full:true });
        }

        if (!started && now - t0 > o.startWaitMs) { cancelAnimationFrame(raf);
          return resolve({ ok:false, reason:'timeout', segs:[] }); }
        if (started && !inSeg && now - lastLoud > o.tailMs) {
          cancelAnimationFrame(raf);
          const best = bestSplit(frames, o.need, noiseFloor);
          return resolve({ ok:true, segs: best.segs.map(toVector), tried: best });
        }
        if (now - t0 > o.maxMs) { cancelAnimationFrame(raf);
          const best = bestSplit(frames, o.need, noiseFloor);
          return resolve({ ok:true, segs: best.segs.map(toVector), tried: best }); }
        raf = requestAnimationFrame(loop);
      })();
    });
  }

  /* 벡터의 시간별 봉우리 값 — 각 구간에서 가장 센 대역의 값 */
  function peaks(v) {
    const out = [];
    for (let t = 0; t < FRAMES; t++) {
      let m = 0;
      for (let b = 0; b < BANDS; b++) m = Math.max(m, v[t * BANDS + b]);
      out.push(m);
    }
    return out;
  }

  function cancelCapture() { cancelFlag = true; }

  /* 저장된 320개 숫자만으로 소리를 되살린다.
     원본 목소리가 아니라 "AI가 받는 것"이다. 위상이 버려졌으므로 말소리로는 안 들리고,
     대역별 세기의 시간 변화만 들린다.                                        */
  let playCtx = null, playing = null;
  function melCenters(sampleRate) {
    const nyq = (sampleRate || 44100) / 2, hi = Math.min(FMAX, nyq - 1);
    const m0 = hz2mel(FMIN), m1 = hz2mel(hi), out = [];
    for (let b = 0; b < BANDS; b++) out.push(mel2hz(m0 + (m1 - m0) * (b + 1) / (BANDS + 1)));
    return out;
  }
  function sonify(v, durSec) {
    stopSound();
    playCtx = playCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (playCtx.state === 'suspended') playCtx.resume();
    const sr = playCtx.sampleRate, dur = durSec || 0.7, N = Math.floor(sr * dur);
    const buf = playCtx.createBuffer(1, N, sr), ch = buf.getChannelData(0);
    const cf = melCenters(sr);
    const phase = new Float64Array(BANDS);
    for (let i = 0; i < N; i++) {
      const tt = i / N * (FRAMES - 1);
      const t0 = Math.min(FRAMES - 1, Math.floor(tt)), t1 = Math.min(FRAMES - 1, t0 + 1), fr = tt - t0;
      let acc = 0;
      for (let b = 0; b < BANDS; b++) {
        const a0 = v[t0 * BANDS + b], a1 = v[t1 * BANDS + b];
        const amp = Math.max(0, (a0 + (a1 - a0) * fr) - 0.46) * 2.2;
        if (amp <= 0) continue;
        phase[b] += 2 * Math.PI * cf[b] / sr;
        acc += Math.sin(phase[b]) * amp;
      }
      // 앞뒤 20ms 페이드로 '툭' 소리 방지
      const fade = Math.min(1, i / (sr * 0.02), (N - i) / (sr * 0.02));
      ch[i] = Math.max(-1, Math.min(1, acc / BANDS * 3)) * fade;
    }
    const srcN = playCtx.createBufferSource(), g = playCtx.createGain();
    srcN.buffer = buf; g.gain.value = 0.9;
    srcN.connect(g); g.connect(playCtx.destination);
    srcN.start(); playing = srcN;
    return new Promise(r => { srcN.onended = () => { playing = null; r(); }; });
  }
  function stopSound() { if (playing) { try { playing.stop(); } catch {} playing = null; } }
  root.Mic = { start, stop, isOn, frame, calibrate, floor, capture, captureSequence, cancelCapture,
               toVector, peaks, sonify, stopSound, FRAMES, BANDS, DIM };
  root.DIM = DIM;
})(window);
