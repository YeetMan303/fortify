'use strict';
// Audio: recorded samples (assets/audio, made with ElevenLabs) with a synthesized fallback
// for any sound whose file is missing or fails to load.
const AUDIO = {
  ctx: null, on: true, music: true, master: null, sfxBus: null, bedBus: null, musicBus: null,
  ambT: 0, buf: {}, last: {}, loops: {}, voiceUntil: 0,
};
// name -> file, volume, max seconds (long samples fade out), min gap between repeats
const SAMPLES = {
  place: { file: 'place.mp3', vol: 0.9, gap: 0.06 },
  built: { file: 'built.mp3', vol: 0.55, gap: 0.4 },
  coin: { file: 'coin.mp3', vol: 0.5, max: 1.6, gap: 0.15 },
  tree: { file: 'tree.mp3', vol: 0.45, max: 4.5, gap: 2.5 },
  demolish: { file: 'demolish.mp3', vol: 0.7, max: 3.5, gap: 0.3 },
  fanfare: { file: 'fanfare.mp3', vol: 0.6, gap: 1 },
  bell: { file: 'bell.mp3', vol: 0.5, max: 6, gap: 2 },
  vo_welcome: { file: 'vo_welcome.mp3', vol: 1, voice: true },
  vo_famine: { file: 'vo_famine.mp3', vol: 1, voice: true },
  ambience: { file: 'ambience.mp3' },
  music: { file: 'evening_in_the_vale.mp3', title: 'Evening in the Vale' },
  music2: { file: 'grand_village_circle.mp3', title: 'The Grand Village Circle' },
  music3: { file: 'the_millers_rest.mp3', title: "The Miller's Rest" },
};
function audioInit() {
  if (AUDIO.ctx) { if (AUDIO.ctx.state === 'suspended') AUDIO.ctx.resume(); return; }
  try {
    const A = AUDIO;
    A.ctx = new (window.AudioContext || window.webkitAudioContext)();
    A.master = A.ctx.createGain(); A.master.gain.value = A.on ? 0.8 : 0; A.master.connect(A.ctx.destination);
    A.sfxBus = A.ctx.createGain(); A.sfxBus.gain.value = 0.5; A.sfxBus.connect(A.master);
    A.bedBus = A.ctx.createGain(); A.bedBus.gain.value = 0.22; A.bedBus.connect(A.master);
    A.musicBus = A.ctx.createGain(); A.musicBus.gain.value = A.music ? 0.3 : 0; A.musicBus.connect(A.master);
    for (const [name, s] of Object.entries(SAMPLES)) loadSample(name, s.file);
  } catch (e) { AUDIO.ctx = null; }
}
function loadSample(name, file) {
  fetch('assets/audio/' + file).then(r => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); })
    .then(ab => AUDIO.ctx.decodeAudioData(ab))
    .then(b => { AUDIO.buf[name] = b; if (name === 'ambience') startLoop(name); else if (name.startsWith('music') && !AUDIO.loops.music) startMusic(name); })
    .catch(() => { /* keep the synth fallback */ });
}
// the songs play one after another, round and round
function startMusic(name) {
  const A = AUDIO; if (!A.ctx || !A.buf[name]) return;
  const src = A.ctx.createBufferSource(); src.buffer = A.buf[name];
  const g = A.ctx.createGain(); const t = A.ctx.currentTime;
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(1, t + 3);
  src.connect(g); g.connect(A.musicBus); src.start();
  src.onended = () => { if (A.loops.music && A.loops.music.src !== src) return; A.loops.music = null; const order = ['music', 'music2', 'music3'].filter(n => A.buf[n]); const next = order[(order.indexOf(name) + 1) % order.length] || name; setTimeout(() => startMusic(next), 2500); };
  A.loops.music = { src, g, name };
}
function startLoop(name) {
  const A = AUDIO; if (!A.ctx || A.loops[name] || !A.buf[name]) return;
  const src = A.ctx.createBufferSource(); src.buffer = A.buf[name]; src.loop = true;
  const g = A.ctx.createGain(); const t = A.ctx.currentTime;
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(1, t + 4); // fade in
  src.connect(g); g.connect(name === 'music' ? A.musicBus : A.bedBus); src.start();
  A.loops[name] = { src, g };
}
function setSoundOn(on) {
  AUDIO.on = on;
  if (AUDIO.master) AUDIO.master.gain.setTargetAtTime(on ? 0.8 : 0, AUDIO.ctx.currentTime, 0.1);
}
function setMusicOn(on) {
  AUDIO.music = on;
  if (AUDIO.musicBus) AUDIO.musicBus.gain.setTargetAtTime(on ? 0.3 : 0, AUDIO.ctx.currentTime, 0.4);
}
// Ambience follows the day: birds and village by day, quieter at night.
function setAmbienceLevel(v) {
  const L = AUDIO.loops.ambience; if (!L) return;
  L.g.gain.setTargetAtTime(Math.max(0.0001, v), AUDIO.ctx.currentTime, 1.5);
}
function playSample(name) {
  const A = AUDIO, s = SAMPLES[name], b = A.buf[name];
  if (!A.ctx || !A.on || !b) return false;
  const now = A.ctx.currentTime;
  if (s.gap && A.last[name] && now - A.last[name] < s.gap) return true;
  if (s.voice && now < A.voiceUntil) return true; // never talk over the herald
  A.last[name] = now;
  const src = A.ctx.createBufferSource(); src.buffer = b;
  src.playbackRate.value = s.voice ? 1 : 0.94 + Math.random() * 0.12; // slight variety
  const g = A.ctx.createGain(); g.gain.value = s.vol || 1;
  src.connect(g);
  if (s.voice) {
    g.connect(A.master); A.voiceUntil = now + b.duration + 0.5;
    // duck the music under speech
    if (A.musicBus && A.music) { A.musicBus.gain.setTargetAtTime(0.07, now, 0.2); A.musicBus.gain.setTargetAtTime(0.3, now + b.duration, 0.8); }
  } else g.connect(A.sfxBus);
  src.start();
  if (s.max && b.duration > s.max) { g.gain.setValueAtTime(s.vol || 1, now + s.max - 0.8); g.gain.linearRampToValueAtTime(0.0001, now + s.max); src.stop(now + s.max + 0.05); }
  return true;
}
// ---- synthesized fallback ----
function tone(freq, dur, type, vol, slide, delay) {
  const A = AUDIO; if (!A.ctx || !A.on) return;
  const t0 = A.ctx.currentTime + (delay || 0);
  const o = A.ctx.createOscillator(), g = A.ctx.createGain();
  o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t0);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * slide), t0 + dur);
  g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol || 0.3, t0 + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g); g.connect(A.sfxBus); o.start(t0); o.stop(t0 + dur + 0.05);
}
function noise(dur, vol, freq, delay) {
  const A = AUDIO; if (!A.ctx || !A.on) return;
  const t0 = A.ctx.currentTime + (delay || 0);
  const n = Math.floor(A.ctx.sampleRate * dur), buf = A.ctx.createBuffer(1, n, A.ctx.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 2);
  const s = A.ctx.createBufferSource(); s.buffer = buf;
  const f = A.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq || 1200;
  const g = A.ctx.createGain(); g.gain.value = vol || 0.3;
  s.connect(f); f.connect(g); g.connect(A.sfxBus); s.start(t0);
}
function synth(name) {
  switch (name) {
    case 'click': tone(660, 0.06, 'triangle', 0.25); break;
    case 'place': noise(0.18, 0.8, 500); tone(110, 0.15, 'sine', 0.5, 0.6); break;
    case 'built': case 'fanfare': tone(523, 0.25, 'triangle', 0.3); tone(659, 0.25, 'triangle', 0.3, 1, 0.1); tone(784, 0.4, 'triangle', 0.3, 1, 0.2); break;
    case 'coin': tone(1320, 0.08, 'square', 0.1); tone(1760, 0.15, 'square', 0.1, 1, 0.06); break;
    case 'tree': noise(0.5, 0.6, 300); tone(90, 0.4, 'sine', 0.35, 0.5); break;
    case 'demolish': noise(0.5, 1, 400); tone(80, 0.4, 'sawtooth', 0.2, 0.5); break;
    case 'alert': case 'bell': tone(392, 0.18, 'triangle', 0.3); tone(330, 0.3, 'triangle', 0.3, 1, 0.16); break;
    case 'chime': tone(784, 0.3, 'sine', 0.25); tone(988, 0.3, 'sine', 0.2, 1, 0.12); tone(1175, 0.5, 'sine', 0.17, 1, 0.24); break;
    case 'error': tone(180, 0.15, 'square', 0.13); break;
    case 'bird': { const f = 2200 + Math.random() * 1400; tone(f, 0.08, 'sine', 0.06, 1.3); tone(f * 1.1, 0.07, 'sine', 0.05, 0.8, 0.1); break; }
  }
}
// ---- game-facing ----
function playSound(name) {
  switch (name) {
    case 'starve': playSample('bell') || synth('alert'); setTimeout(() => playSample('vo_famine'), 900); return;
    case 'storm': playSample('bell') || synth('alert'); return;
    case 'welcome': playSample('fanfare') || synth('chime'); setTimeout(() => playSample('vo_welcome'), 1400); return;
  }
  if (SAMPLES[name] && playSample(name)) return;
  synth(name);
}
function ambientTick(dt, night) {
  setAmbienceLevel(night ? 0.25 : 1);
  if (AUDIO.loops.ambience) return; // the recorded bed has its own birds
  AUDIO.ambT -= dt;
  if (AUDIO.ambT <= 0) { AUDIO.ambT = 2 + Math.random() * 6; if (!night) playSound('bird'); }
}
SIM.hooks.sound = (n) => playSound(n);
