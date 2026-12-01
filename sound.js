// each visitor gets a note. on your own you're a bit out of tune,
// connect with someone and you both slide into tune.
// browsers block sound til you press something, so S turns it on

// chords from the key of A major. first 3 people get A major, next 3 get
// B minor and so on, so every meeting sounds a bit different
const CHORDS = [
  { name: "A major", notes: [220.0, 277.18, 329.63], letters: ["A", "C#", "E"] },
  { name: "B minor", notes: [246.94, 293.66, 369.99], letters: ["B", "D", "F#"] },
  { name: "C# minor", notes: [277.18, 329.63, 415.3], letters: ["C#", "E", "G#"] },
  { name: "D major", notes: [293.66, 369.99, 440.0], letters: ["D", "F#", "A"] },
  { name: "E major", notes: [329.63, 415.3, 493.88], letters: ["E", "G#", "B"] },
  { name: "F# minor", notes: [185.0, 220.0, 277.18], letters: ["F#", "A", "C#"] },
];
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
    if (!crowdLoadStarted) loadCrowdRecording();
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
    const chord = CHORDS[floor(id / 3) % CHORDS.length];
    this.base = chord.notes[id % 3];
    this.label = chord.letters[id % 3] + " (" + chord.name + ")";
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

// crowd noise. plays a real recording from the sounds folder if there is
// one, otherwise makes fake crowd noise from filtered noise.
// either way it goes quieter + muffled when people connect

const CROWD_FILES = ["sounds/crowd.mp3", "sounds/crowd.wav", "sounds/crowd.m4a"];
const RECORDING_LEVEL = 0.35; // turn this up/down to taste for your recording
const CROWD_LEVEL = 0.035;
const BABBLE_LEVEL = 0.012;

let crowd = null;
let crowdRecording = null;
let crowdLoadStarted = false;
let crowdLoadDone = false;

async function loadCrowdRecording() {
  crowdLoadStarted = true;
  for (const file of CROWD_FILES) {
    try {
      const res = await fetch(file);
      if (!res.ok) continue;
      crowdRecording = await audioCtx.decodeAudioData(await res.arrayBuffer());
      break;
    } catch (e) {
      // not there or can't play it, try the next one
    }
  }
  crowdLoadDone = true;
}

function startRecordedCrowd() {
  // muffles the city when people connect
  const muffle = audioCtx.createBiquadFilter();
  muffle.type = "lowpass";
  muffle.frequency.value = 12000;

  const gain = audioCtx.createGain();
  gain.gain.value = 0;
  muffle.connect(gain).connect(masterGain);

  crowd = { recorded: true, gain, muffle, nextLoopAt: 0 };
  playRecordingLoop(audioCtx.currentTime);
}

// each loop fades in over the end of the last one so you can't hear the join
function playRecordingLoop(when) {
  const dur = crowdRecording.duration;
  const fade = Math.min(3, dur / 4);

  const source = audioCtx.createBufferSource();
  source.buffer = crowdRecording;
  const xfade = audioCtx.createGain();
  xfade.gain.setValueAtTime(0, when);
  xfade.gain.linearRampToValueAtTime(1, when + fade);
  xfade.gain.setValueAtTime(1, when + dur - fade);
  xfade.gain.linearRampToValueAtTime(0, when + dur);

  source.connect(xfade).connect(crowd.muffle);
  source.start(when);
  crowd.nextLoopAt = when + dur - fade;
}

function updateRecordedCrowd(t, hush, busy) {
  if (t > crowd.nextLoopAt - 1) playRecordingLoop(crowd.nextLoopAt);
  crowd.gain.gain.setTargetAtTime(RECORDING_LEVEL * busy * hush, t, 0.5);
  // fully connected = sounds like it's through a wall
  crowd.muffle.frequency.setTargetAtTime(map(hush, 0.35, 1, 700, 12000, true), t, 0.5);
}

function crowdMode() {
  if (!audioCtx) return "off";
  if (!crowdLoadDone) return "loading…";
  return crowdRecording ? "recording" : "generated (no sounds/crowd file)";
}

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

  if (crowd.recorded) return updateRecordedCrowd(t, hush, busy);

  const swell = 1 + 0.25 * Math.sin(t * 0.3); // slow in and out
  crowd.gain.gain.setTargetAtTime(CROWD_LEVEL * busy * swell * hush, t, 0.5);

  if (t >= crowd.nextSyllable) {
    babbleSyllable(BABBLE_LEVEL * hush * (0.4 + Math.random() * 0.6));
    crowd.nextSyllable = t + (0.05 + Math.random() * 0.25) / (busy * hush + 0.1);
  }
}

function updateSound() {
  if (!audioCtx) return;
  if (!crowd && crowdLoadDone) crowdRecording ? startRecordedCrowd() : startCrowd();
  if (crowd) updateCrowd();
  for (const v of visitors) {
    if (!v.voice) v.voice = new Voice(v.id);
    v.voice.update(v.presence, v.bond);
  }
}
