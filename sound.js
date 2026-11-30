// each visitor hums a note from A major. on your own you're a bit out of
// tune, connect with someone and you both slide into tune.
// browsers block sound til you press something, so S turns it on

const NOTES = [110, 164.81, 220, 277.18, 329.63, 440];
const DETUNE = 0.035; // how out of tune you are alone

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
    this.direction = id % 2 === 0 ? 1 : -1; // some go sharp, some flat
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
    const level = (0.05 + 0.05 * bond) * (220 / this.base) ** 0.3; // low notes a bit louder
    this.gain.gain.setTargetAtTime(level * presence, t, 0.15);
  }

  stop() {
    const t = audioCtx.currentTime;
    this.gain.gain.setTargetAtTime(0, t, 0.1);
    this.osc.stop(t + 0.6);
  }
}

// crowd noise, all made from filtered noise, no recordings.
// murmur in the background + little bursts that sound like syllables,
// so you hear people talking but can't make out anything.
// goes quieter when people connect, like the city fades out for them

const CROWD_LEVEL = 0.035;
const BABBLE_LEVEL = 0.012;

let crowd = null;

// pink noise, less harsh than white noise
function makeNoiseBuffer(seconds) {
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

  // only keep roughly voice frequencies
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
  const length = 0.08 + Math.random() * 0.2;

  const source = audioCtx.createBufferSource();
  source.buffer = crowd.buffer;

  // narrow filter makes the noise sound like a vowel
  const vowel = audioCtx.createBiquadFilter();
  vowel.type = "bandpass";
  vowel.frequency.value = 300 + Math.random() * 1500;
  vowel.Q.value = 5;

  const env = audioCtx.createGain();
  env.gain.setValueAtTime(0, t);
  env.gain.linearRampToValueAtTime(level, t + 0.03);
  env.gain.linearRampToValueAtTime(0, t + length);

  const pan = audioCtx.createStereoPanner(); // spread left/right
  pan.pan.value = Math.random() * 1.6 - 0.8;

  source.connect(vowel).connect(env).connect(pan).connect(masterGain);
  source.start(t, Math.random() * 3.5, length + 0.05);
}

function updateCrowd() {
  const t = audioCtx.currentTime;
  const strongest = max([0, ...visitors.map((v) => v.bond)]);
  const hush = 1 - 0.65 * strongest;
  const busy = agents.length / 50; // more dots = louder

  const swell = 1 + 0.25 * Math.sin(t * 0.3); // slow in and out
  crowd.gain.gain.setTargetAtTime(CROWD_LEVEL * busy * swell * hush, t, 0.5);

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
