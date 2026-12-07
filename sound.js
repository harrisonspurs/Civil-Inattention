// each visitor gets a note. on your own you're a bit out of tune,
// connect with someone and you both slide into tune.
// browsers block sound til you click something, so it starts from the menu

// chords from the key of A major. first 3 people get A major, next 3 get
// B minor and so on, so every meeting sounds a bit different
const CHORDS = [
  [220.0, 277.18, 329.63], // A major
  [246.94, 293.66, 369.99], // B minor
  [277.18, 329.63, 415.3], // C# minor
  [293.66, 369.99, 440.0], // D major
  [329.63, 415.3, 493.88], // E major
  [185.0, 220.0, 277.18], // F# minor
];
const DETUNE = 0.035; // how out of tune you are alone

// background crowd: a real field recording, see the README for the credit
const CROWD_FILE = "sounds/crowd.mp3";
const CROWD_LEVEL = 0.45;

let audioCtx = null;
let masterGain = null;
let crowd = null;
let crowdRecording = null;

function startSound() {
  if (audioCtx) return audioCtx.resume();
  try {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    masterGain = audioCtx.createGain();
    masterGain.gain.value = 0;
    masterGain.connect(audioCtx.destination);
    masterGain.gain.setTargetAtTime(0.6, audioCtx.currentTime, 0.4);
    loadCrowdRecording();
  } catch (e) {
    audioCtx = null; // no sound, the piece still works
  }
}

class Voice {
  constructor(id) {
    this.base = CHORDS[floor(id / 3) % CHORDS.length][id % 3];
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

async function loadCrowdRecording() {
  try {
    const res = await fetch(CROWD_FILE);
    if (!res.ok) return; // no recording, just the notes then
    crowdRecording = await audioCtx.decodeAudioData(await res.arrayBuffer());
  } catch (e) {
    return;
  }

  // muffles the city when people connect
  const muffle = audioCtx.createBiquadFilter();
  muffle.type = "lowpass";
  muffle.frequency.value = 12000;
  const gain = audioCtx.createGain();
  gain.gain.value = 0;
  muffle.connect(gain).connect(masterGain);

  crowd = { gain, muffle, nextLoopAt: 0 };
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

function updateSound() {
  if (!audioCtx) return;
  const t = audioCtx.currentTime;

  if (crowd) {
    if (t > crowd.nextLoopAt - 1) playRecordingLoop(crowd.nextLoopAt);
    // when people connect the city goes quiet and muffled, like through a wall
    const strongest = max([0, ...visitors.map((v) => v.bond)]);
    const hush = 1 - 0.65 * strongest;
    crowd.gain.gain.setTargetAtTime(CROWD_LEVEL * hush, t, 0.5);
    crowd.muffle.frequency.setTargetAtTime(map(hush, 0.35, 1, 700, 12000, true), t, 0.5);
  }

  for (const v of visitors) {
    if (!v.voice) v.voice = new Voice(v.id);
    v.voice.update(v.presence, v.bond);
  }
}
