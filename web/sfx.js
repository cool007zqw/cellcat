// 暖暖猫舍 — 温润音效引擎（柔化滤波音效，零外部音频依赖）

const MODE_KEY = 'cellcat.soundMode';
const LEGACY_MUTE_KEY = 'cellcat.muted';

let ctx = null;
let mode = 'sfx'; // 'sfx' | 'mute'
let noiseBufCache = null;

try {
  const savedMode = localStorage.getItem(MODE_KEY);
  if (savedMode === 'mute') {
    mode = 'mute';
  } else if (savedMode === 'sfx' || savedMode === 'ambient') {
    mode = 'sfx';
  } else if (localStorage.getItem(LEGACY_MUTE_KEY) === '1') {
    mode = 'mute';
  }
} catch { /* 忽略 */ }

function ensureCtx(allowWhenMuted = false) {
  if (!allowWhenMuted && mode === 'mute') return null;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  if (!ctx) ctx = new AC();
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
}

function getPinkNoiseBuffer(c) {
  if (noiseBufCache && noiseBufCache.sampleRate === c.sampleRate) return noiseBufCache;
  const len = c.sampleRate * 3;
  const buf = c.createBuffer(1, len, c.sampleRate);
  const out = buf.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (let i = 0; i < len; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.96900 * b2 + white * 0.1538520;
    b3 = 0.86650 * b3 + white * 0.3104856;
    b4 = 0.55000 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.0168980;
    out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.045;
    b6 = white * 0.115926;
  }
  noiseBufCache = buf;
  return buf;
}

function persistMode() {
  try {
    localStorage.setItem(MODE_KEY, mode);
    localStorage.setItem(LEGACY_MUTE_KEY, mode === 'mute' ? '1' : '0');
  } catch { /* 忽略 */ }
}

export const soundMode = () => mode;
export const isMuted = () => mode === 'mute';

export function toggleMute() {
  if (mode === 'mute') {
    mode = 'sfx';
    persistMode();
    playTap();
  } else {
    mode = 'mute';
    persistMode();
  }
  return mode === 'mute';
}

/** 带柔化低通滤波的暖音合成器（毛毡钢琴/木质风铃质感） */
function warmTone(c, {
  type = 'sine',
  f0 = 440,
  f1 = f0,
  start = 0,
  dur = 0.14,
  gain = 0.055,
  attack = 0.012,
  cutoff = 1900,
}) {
  const t0 = c.currentTime + start;
  const osc = c.createOscillator();
  const filt = c.createBiquadFilter();
  const g = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(f0, t0);
  if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(Math.max(40, f1), t0 + dur);
  filt.type = 'lowpass';
  filt.frequency.setValueAtTime(cutoff, t0);
  filt.Q.value = 0.6;
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(gain, t0 + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(filt);
  filt.connect(g);
  g.connect(c.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.03);
}

/** 温润木质/毛毡轻敲按钮音 */
export function playTap() {
  const c = ensureCtx();
  if (!c) return;
  warmTone(c, { type: 'sine', f0: 460, f1: 340, dur: 0.055, gain: 0.04, attack: 0.004, cutoff: 1200 });
}

/** 手账翻页轻沙沙声 */
export function playPageTurn() {
  const c = ensureCtx();
  if (!c) return;
  const src = c.createBufferSource();
  src.buffer = getPinkNoiseBuffer(c);
  const filt = c.createBiquadFilter();
  filt.type = 'bandpass';
  filt.frequency.setValueAtTime(1600, c.currentTime);
  filt.frequency.exponentialRampToValueAtTime(900, c.currentTime + 0.11);
  filt.Q.value = 1.2;
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, c.currentTime);
  g.gain.linearRampToValueAtTime(0.22, c.currentTime + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + 0.12);
  src.connect(filt);
  filt.connect(g);
  g.connect(c.destination);
  src.start(c.currentTime, Math.random() * 1.5, 0.14);
}

/** 轻柔风铃单音 */
export function playChime() {
  const c = ensureCtx();
  if (!c) return;
  warmTone(c, { type: 'sine', f0: 659.25, dur: 0.34, gain: 0.04, cutoff: 1800 });
  warmTone(c, { type: 'sine', f0: 987.77, start: 0.06, dur: 0.4, gain: 0.032, cutoff: 1800 });
}

/** 对应 16 种 voice 基因的柔化共振峰软喵 / 呼噜声 */
const VOICE_PROFILES = [
  { f0: 510, f1: 650, f2: 460, dur: 0.25 },
  { f0: 580, f1: 730, f2: 540, dur: 0.29 },
  { f0: 710, f1: 910, f2: 660, dur: 0.22 },
  { f0: 250, f1: 215, f2: 195, dur: 0.26 },
  { purr: true },
  { f0: 780, f1: 980, f2: 760, dur: 0.15 },
  { f0: 540, f1: 750, f2: 480, dur: 0.32 },
  { f0: 410, f1: 540, f2: 370, dur: 0.21 },
  { f0: 460, f1: 420, f2: 495, dur: 0.23 },
  { f0: 820, f1: 1050, f2: 740, dur: 0.19 },
  { f0: 340, f1: 395, f2: 305, dur: 0.25 },
  { f0: 610, f1: 830, f2: 720, dur: 0.28 },
  { trill: true, f0: 590 },
  { f0: 530, f1: 690, f2: 485, dur: 0.4 },
  { f0: 630, f1: 760, f2: 600, dur: 0.13 },
  { silent: true },
];

export function playMeow(voiceIdx = 0) {
  const c = ensureCtx();
  if (!c) return;
  const p = VOICE_PROFILES[voiceIdx & 15] || VOICE_PROFILES[0];
  if (p.silent) {
    warmTone(c, { type: 'sine', f0: 1046, f1: 1175, dur: 0.16, gain: 0.022, cutoff: 1800 });
    return;
  }
  if (p.purr) {
    playPurr();
    return;
  }
  if (p.trill) {
    for (let i = 0; i < 4; i++) {
      warmTone(c, {
        type: 'sine',
        f0: p.f0 + i * 44,
        f1: p.f0 + (i + 1) * 52,
        start: i * 0.062,
        dur: 0.09,
        gain: 0.042,
        cutoff: 1650,
      });
    }
    return;
  }
  const t0 = c.currentTime;
  // 主软音 + 柔化共振峰，去除尖锐电子味
  const osc = c.createOscillator();
  const osc2 = c.createOscillator();
  const bp = c.createBiquadFilter();
  const lp = c.createBiquadFilter();
  const g = c.createGain();
  const g2 = c.createGain();

  osc.type = 'triangle';
  osc2.type = 'sine';
  osc.frequency.setValueAtTime(p.f0, t0);
  osc.frequency.exponentialRampToValueAtTime(p.f1, t0 + p.dur * 0.42);
  osc.frequency.exponentialRampToValueAtTime(p.f2, t0 + p.dur);

  osc2.frequency.setValueAtTime(p.f0 * 2, t0);
  osc2.frequency.exponentialRampToValueAtTime(p.f1 * 1.95, t0 + p.dur * 0.42);
  osc2.frequency.exponentialRampToValueAtTime(p.f2 * 1.9, t0 + p.dur);

  bp.type = 'peaking';
  bp.frequency.setValueAtTime(1150, t0);
  bp.Q.value = 1.4;
  bp.gain.value = 3.5;

  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(1650, t0);
  lp.Q.value = 0.7;

  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(0.056, t0 + 0.032);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + p.dur);
  g2.gain.value = 0.24;

  osc.connect(bp);
  osc2.connect(g2);
  g2.connect(bp);
  bp.connect(lp);
  lp.connect(g);
  g.connect(c.destination);

  osc.start(t0);
  osc2.start(t0);
  osc.stop(t0 + p.dur + 0.04);
  osc2.stop(t0 + p.dur + 0.04);
}

/** 温柔绵密呼噜声（低通调幅暖振） */
export function playPurr() {
  const c = ensureCtx();
  if (!c) return;
  const t0 = c.currentTime;
  const dur = 0.56;
  const carrier = c.createOscillator();
  const mod = c.createOscillator();
  const modGain = c.createGain();
  const lp = c.createBiquadFilter();
  const g = c.createGain();

  carrier.type = 'triangle';
  carrier.frequency.setValueAtTime(62, t0);
  carrier.frequency.linearRampToValueAtTime(54, t0 + dur);

  mod.type = 'sine';
  mod.frequency.value = 24;
  modGain.gain.value = 0.03;

  lp.type = 'lowpass';
  lp.frequency.value = 210;

  g.gain.setValueAtTime(0.0001, t0);
  g.gain.linearRampToValueAtTime(0.055, t0 + 0.09);
  g.gain.setValueAtTime(0.05, t0 + dur - 0.14);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

  mod.connect(modGain);
  modGain.connect(g.gain);
  carrier.connect(lp);
  lp.connect(g);
  g.connect(c.destination);

  carrier.start(t0);
  mod.start(t0);
  carrier.stop(t0 + dur + 0.03);
  mod.stop(t0 + dur + 0.03);
}

/** 日常陪伴：梳毛 / 喂小鱼干 / 逗猫棒 */
export function playCare(kind = 'brush') {
  const c = ensureCtx();
  if (!c) return;
  if (kind === 'fish') {
    [523.25, 659.25, 783.99].forEach((f, i) =>
      warmTone(c, { type: 'sine', f0: f, f1: f * 1.015, start: i * 0.075, dur: 0.16, gain: 0.045, cutoff: 1700 }),
    );
  } else if (kind === 'toy') {
    [659.25, 783.99, 987.77].forEach((f, i) =>
      warmTone(c, { type: 'sine', f0: f, f1: f * 1.02, start: i * 0.065, dur: 0.17, gain: 0.04, cutoff: 1900 }),
    );
  } else {
    playPageTurn();
    [440, 554.37, 659.25].forEach((f, i) =>
      warmTone(c, { type: 'sine', f0: f, f1: f * 0.99, start: 0.04 + i * 0.085, dur: 0.18, gain: 0.038, cutoff: 1500 }),
    );
  }
}

/** 破壳 3 连敲：温润木质轻敲递增 */
export function playEggTap(step = 1) {
  const c = ensureCtx();
  if (!c) return;
  const base = step === 1 ? 390 : step === 2 ? 520 : 680;
  warmTone(c, { type: 'triangle', f0: base, f1: base * 1.25, dur: 0.1, gain: 0.065, attack: 0.005, cutoff: 1600 });
  warmTone(c, { type: 'sine', f0: base * 1.65, f1: base * 1.4, start: 0.025, dur: 0.09, gain: 0.035, cutoff: 1800 });
  if (step >= 3) {
    warmTone(c, { type: 'sine', f0: 880, f1: 1174, start: 0.055, dur: 0.22, gain: 0.05, cutoff: 2000 });
  }
}

/** 破壳 / 迎新毛毡钢琴琶音（传说 5 星额外叠加璀璨金辉高音和弦） */
export function playReveal(stars = 1) {
  const c = ensureCtx();
  if (!c) return;
  if (stars >= 5) {
    // 温暖大调七和弦琶音 + 竖琴/钢片琴式星辉高音余韵
    const fanfare = [523.25, 659.25, 783.99, 987.77, 1046.5, 1318.51, 1567.98, 2093.0];
    fanfare.forEach((f, i) => {
      warmTone(c, {
        type: i >= 5 ? 'triangle' : 'sine',
        f0: f,
        start: i * 0.062,
        dur: i === fanfare.length - 1 ? 0.95 : 0.56,
        gain: i >= 5 ? 0.042 : 0.052,
        attack: 0.01,
        cutoff: 2600,
      });
    });
    // 柔暖低频金钟垫底，烘托稀有感
    warmTone(c, { type: 'sine', f0: 261.63, start: 0, dur: 0.95, gain: 0.045, attack: 0.02, cutoff: 900 });
    warmTone(c, { type: 'sine', f0: 392.0, start: 0.12, dur: 0.85, gain: 0.036, attack: 0.02, cutoff: 1100 });
    return;
  }
  const notes =
    stars >= 4
      ? [523.25, 659.25, 783.99, 987.77, 1046.5, 1318.5]
      : [523.25, 659.25, 783.99, 1046.5];
  notes.forEach((f, i) => {
    warmTone(c, { type: 'sine', f0: f, start: i * 0.075, dur: 0.44, gain: 0.048, attack: 0.012, cutoff: 1800 });
  });
}

/** 拆蝴蝶结礼盒八音盒音效 */
export function playGiftOpen() {
  const c = ensureCtx();
  if (!c) return;
  playPageTurn();
  [659.25, 783.99, 987.77, 1318.51].forEach((f, i) => {
    warmTone(c, { type: 'sine', f0: f, start: 0.04 + i * 0.08, dur: 0.36, gain: 0.045, cutoff: 1900 });
  });
}

export function playSuccess() {
  const c = ensureCtx();
  if (!c) return;
  warmTone(c, { type: 'sine', f0: 523.25, start: 0, dur: 0.16, gain: 0.042, cutoff: 1700 });
  warmTone(c, { type: 'sine', f0: 783.99, start: 0.085, dur: 0.24, gain: 0.046, cutoff: 1800 });
}

export function playSoftErr() {
  const c = ensureCtx();
  if (!c) return;
  warmTone(c, { type: 'sine', f0: 310, f1: 255, dur: 0.16, gain: 0.04, cutoff: 1100 });
}
