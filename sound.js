// Sound: each visitor hums a quiet tone, over the murmur of a crowd
// (the crowd is further down this file).
//
// The notes all belong to one chord (A major), so any two visitors *could*
// sound good together. On their own each tone is pulled slightly out of tune
// and wavers; as a connection builds, both settle onto the true note and
// blend. Strangers are slightly off; meeting someone brings you into tune.
//
// Browsers only allow sound after a key press or click, so it starts off.
// Press S to turn it on.

const NOTES = [110, 164.81, 220, 277.18, 329.63, 440]; // A2 E3 A3 C#4 E4 A4
const DETUNE = 0.035; // how far out of tune a lone visitor is (3.5%)

let audioCtx = null;
let masterGain = null;
let soundOn = false;

function startSound() {
  try {
    if (!audioCtx) {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      masterGain = audioCtx.createGain();
      masterGain.gain.value = 0;
      masterGain.connect(audioCtx.destination);
    }
    audioCtx.resume();
    masterGain.gain.setTargetAtTime(0.6, audioCtx.currentTime, 0.4);
    soundOn = true;
  } catch (e) {
    soundOn = false;
  }
}

function stopSound() {
  if (audioCtx) masterGain.gain.setTargetAtTime(0, audioCtx.currentTime, 0.2);
  soundOn = false;
}

function toggleSound() {
  if (soundOn) stopSound();
  else startSound();
}

class Voice {
  constructor(id) {
    this.base = NOTES[id % NOTES.length];
    this.direction = id % 2 === 0 ? 1 : -1; // half drift sharp, half flat
    this.phase = Math.random() * 1000;

    this.osc = audioCtx.createOscillator();
    this.osc.type = "sine";
    this.osc.frequency.value = this.base;
    this.gain = audioCtx.createGain();
    this.gain.gain.value = 0;
    this.osc.connect(this.gain).connect(masterGain);
    this.osc.start();
  }

  update(presence, bond) {
    const t = audioCtx.currentTime;
    const loneliness = 1 - bond;
    const waver = 0.008 * Math.sin(millis() / 650 + this.phase);
    const freq = this.base * (1 + loneliness * (DETUNE * this.direction + waver));
    this.osc.frequency.setTargetAtTime(freq, t, 0.15);
    // Lower notes a touch louder so the chord feels balanced
    const level = (0.05 + 0.05 * bond) * (220 / this.base) ** 0.3;
    this.gain.gain.setTargetAtTime(level * presence, t, 0.15);
  }

  stop() {
    const t = audioCtx.currentTime;
    this.gain.gain.setTargetAtTime(0, t, 0.1);
    this.osc.stop(t + 0.6);
  }
}

// ── The crowd ──────────────────────────────────────────────────────────────
// A quiet bed of city murmur under everything. There are no recordings: it
// is all made from random noise, filtered.
//
// 1. Murmur: noise through a filter that keeps roughly the range of human
//    voices (a few hundred Hz). Sounds like a distant crowd.
// 2. Babble: every fraction of a second, a short burst of noise is pushed
//    through a narrow filter at a random "vowel" pitch and given a speech-
//    length envelope. Each one is like a syllable from a stranger: you can
//    tell it's people talking, but never what they say. Civil inattention,
//    in sound.
//
// When two visitors connect, the crowd dips: the city falls away for them.

const CROWD_LEVEL = 0.035; // murmur volume
const BABBLE_LEVEL = 0.012; // each syllable's volume

let crowd = null;

function makeNoiseBuffer(seconds) {
  // "Pink" noise: softer in the highs than plain white noise, closer to a room
  const length = audioCtx.sampleRate * seconds;
  const buffer = audioCtx.createBuffer(1, length, audioCtx.sampleRate);
  const data = buffer.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0;
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.99765 * b0 + white * 0.099046;
    b1 = 0.963 * b1 + white * 0.2965164;
    b2 = 0.57 * b2 + white * 1.0526913;
    data[i] = (b0 + b1 + b2 + white * 0.1848) * 0.2;
  }
  return buffer;
}

function startCrowd() {
  const buffer = makeNoiseBuffer(4);

  const source = audioCtx.createBufferSource();
  source.buffer = buffer;
  source.loop = true;

  const band = audioCtx.createBiquadFilter();
  band.type = "bandpass";
  band.frequency.value = 450;
  band.Q.value = 0.6;

  const gain = audioCtx.createGain();
  gain.gain.value = 0;

  source.connect(band).connect(gain).connect(masterGain);
  source.start();

  crowd = { buffer, gain, band, nextSyllable: audioCtx.currentTime };
}

function babbleSyllable(level) {
  const t = audioCtx.currentTime;
  const length = 0.08 + Math.random() * 0.2; // about one syllable

  const source = audioCtx.createBufferSource();
  source.buffer = crowd.buffer;

  // A narrow filter at a voice-like pitch makes noise sound like a vowel
  const vowel = audioCtx.createBiquadFilter();
  vowel.type = "bandpass";
  vowel.frequency.value = 300 + Math.random() * 1500;
  vowel.Q.value = 5;

  const env = audioCtx.createGain();
  env.gain.setValueAtTime(0, t);
  env.gain.linearRampToValueAtTime(level, t + 0.03);
  env.gain.linearRampToValueAtTime(0, t + length);

  // Spread voices left and right so the crowd surrounds you
  const pan = audioCtx.createStereoPanner();
  pan.pan.value = Math.random() * 1.6 - 0.8;

  source.connect(vowel).connect(env).connect(pan).connect(masterGain);
  source.start(t, Math.random() * 3.5, length + 0.05);
}

function updateCrowd() {
  const t = audioCtx.currentTime;
  const strongest = max([0, ...visitors.map((v) => v.bond)]);
  const hush = 1 - 0.65 * strongest; // dips when people connect
  const busy = agents.length / 50; // a bigger crowd is a louder crowd

  // Murmur breathes slowly in and out
  const swell = 1 + 0.25 * Math.sin(t * 0.3);
  crowd.gain.gain.setTargetAtTime(CROWD_LEVEL * busy * swell * hush, t, 0.5);

  // Syllables: several a second, fewer when hushed
  if (t >= crowd.nextSyllable) {
    babbleSyllable(BABBLE_LEVEL * hush * (0.4 + Math.random() * 0.6));
    crowd.nextSyllable = t + (0.05 + Math.random() * 0.25) / (busy * hush + 0.1);
  }
}

function updateSound() {
  if (!audioCtx) return;
  if (!crowd) startCrowd();
  updateCrowd();
  for (const v of visitors) {
    if (!v.voice) v.voice = new Voice(v.id);
    v.voice.update(v.presence, v.bond);
  }
}
