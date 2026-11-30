// Sound: each visitor hums a quiet tone.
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

function updateSound() {
  if (!audioCtx) return;
  for (const v of visitors) {
    if (!v.voice) v.voice = new Voice(v.id);
    v.voice.update(v.presence, v.bond);
  }
}
