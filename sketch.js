// crowd from above for a floor projection. everything's in metres
// modes (picked on the start screen, see menu.js):
// menu, webcam, mouse, projector, calibrate

const FLOOR_WIDTH_M = 14; // how wide the floor is irl
const CROWD_DENSITY = 0.4; // people per m², busy pavement vibes

const BODY_M = 0.42;
const PERSONAL_SPACE_M = 1.2;
const VISITOR_SPACE = 1.6; // real people get a bit more room
const NEAR_MISS_M = 0.85;
const APPROACH_M = 3.5; // social distance (Hall)
const CONNECT_M = 1.2;
const MAX_HANDS = 4; // projector mode, up to 4 people

let mode = "menu";

let metre; // pixels per metre
let maxPush;
let agents = [];
let warmSpots = [];
let everyone = [];

let handPose;
let capture;
let trackedHands = [];
let handsFresh = false;
let cameraStatus = "starting camera…";

function setup() {
  createCanvas(windowWidth, windowHeight);
  pixelDensity(1); // hi-res laptop screens would draw 2-4x the pixels for no real gain
  setScale();
  loadCalibration();

  const floorArea = FLOOR_WIDTH_M * (height / metre);
  for (let i = 0; i < floor(floorArea * CROWD_DENSITY); i++) {
    agents.push(new Agent());
  }
}

function usesCamera() {
  return mode === "webcam" || mode === "projector" || mode === "calibrate";
}

// webcam mode only ever has your 2 hands. tracking fewer hands is a lot faster,
// because the model stops searching for more once it's found them all
function startCamera(maxHands = MAX_HANDS) {
  if (capture) {
    if (handPose && handLimit !== maxHands) startHandModel(maxHands);
    return;
  }
  // camera only works on localhost/https, so use live server or github pages
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    cameraStatus = "camera blocked, open it through Live Server or GitHub Pages";
    return;
  }
  if (typeof ml5 === "undefined") {
    cameraStatus = "hand tracking didn't load, check the internet connection";
    return;
  }

  // mirrored so it feels natural
  capture = createCapture(
    { video: { width: 640, height: 480 }, audio: false },
    { flipped: true }
  );
  capture.size(640, 480);
  capture.hide();

  startHandModel(maxHands);
}

let handLimit = 0;

function startHandModel(maxHands, runtime = "mediapipe") {
  if (handPose) handPose.detectStop();
  handLimit = maxHands;
  cameraStatus = "loading hand tracking…";
  const started = performance.now();
  // handPose + detectStart setup adapted from the ml5 docs example
  // https://docs.ml5js.org/#/reference/handpose
  // mediapipe runtime is google's own hand tracker, a lot quicker than ml5's default (tfjs)
  const model = ml5.handPose({ maxHands, modelType: "lite", runtime, flipped: true }, () => {
    if (handLimit !== maxHands) return; // switched mode while it was loading
    handPose = model;
    handPose.detectStart(capture, onHands);
  });
  // if mediapipe can't load (some networks block it), fall back to the slower one
  if (runtime === "mediapipe") {
    setTimeout(() => {
      const gotResults = trackerTimes.some((t) => t > started);
      if (!gotResults && handLimit === maxHands) startHandModel(maxHands, "tfjs");
    }, 15000);
  }
}

let trackerTimes = []; // when results came in, to show tracking speed in the D window

function onHands(hands) {
  trackerTimes.push(performance.now());
  if (trackerTimes.length > 30) trackerTimes.shift();
  cameraStatus = "tracking";
  trackedHands = hands || [];
  handsFresh = true;
}

function videoW() {
  return (capture && capture.elt.videoWidth) || 640;
}

function videoH() {
  return (capture && capture.elt.videoHeight) || 480;
}

function setScale() {
  metre = width / FLOOR_WIDTH_M;
  maxPush = 0.0012 * metre;
}

function draw() {
  updateVisitors();
  warmSpots = activeConnections();
  everyone = [...visitors, ...agents];
  updateSound();

  if (mode === "calibrate") {
    drawCalibrateView();
    return;
  }

  background(246, 244, 240, 80);
  drawTraces();

  for (const agent of agents) {
    agent.update();
    agent.show();
  }

  drawNearMisses();
  drawConnections();
  for (const v of visitors) v.show();
  if (showTracking) drawTrackingInset();
}

// D shows a little camera window with your hands being tracked (hidden, for demos)
let showTracking = false;

// joint pairs follow the 21 point mediapipe hand landmark layout
// https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker
const HAND_BONES = [
  [0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [0, 17], [17, 18], [18, 19], [19, 20],
];

function drawTrackingInset() {
  const w = width * 0.26;
  const h = (w * videoH()) / videoW();
  const x = width - w - 20;
  const y = height - h - 20;

  // always show the window so it's obvious D worked, even before the camera's on
  if (!usesCamera() || !capture || capture.elt.readyState < 2) {
    noStroke();
    fill(30);
    rect(x, y, w, h);
    fill(220);
    textFont("monospace");
    textSize(14);
    textAlign(CENTER, CENTER);
    text(usesCamera() ? cameraStatus : "pick Webcam or Projector first", x + w / 2, y + h / 2);
    return;
  }

  image(capture, x, y, w, h);
  const toInset = (k) => createVector(x + (k.x / videoW()) * w, y + (k.y / videoH()) * h);

  for (const hand of trackedHands) {
    if (!hand.keypoints) continue;
    const pts = hand.keypoints.map(toInset);
    stroke(255, 200);
    strokeWeight(1.5);
    for (const [a, b] of HAND_BONES) line(pts[a].x, pts[a].y, pts[b].x, pts[b].y);
    noStroke();
    fill(255);
    for (const p of pts) ellipse(p.x, p.y, 4);
  }

  // ring each fingertip in its dot's colour
  noFill();
  strokeWeight(3);
  for (const v of visitors) {
    if (!v.rawTip) continue;
    stroke(v.colour);
    ellipse(x + v.rawTip.x * w, y + v.rawTip.y * h, 22);
  }

  // how many times a second the tracker is updating
  const n = trackerTimes.length;
  const rate = n > 1 ? round(((n - 1) * 1000) / (trackerTimes[n - 1] - trackerTimes[0])) : 0;
  noStroke();
  fill(0, 150);
  rect(x, y, 230, 24);
  fill(255);
  textFont("monospace");
  textSize(13);
  textAlign(LEFT, CENTER);
  text("tracking " + rate + "/s   drawing " + round(frameRate()) + "/s", x + 8, y + 12);

  noFill();
  stroke(43);
  strokeWeight(1);
  rect(x, y, w, h);
}

class Agent {
  constructor(x = random(width), y = random(height)) {
    this.position = createVector(x, y);
    this.pace = random(0.7, 1.2); // m/s
    this.velocity = p5.Vector.random2D().mult(this.toStep(this.pace));
    this.noiseOffset = random(1000);
    this.noiseSpeed = random(0.005, 0.012);
    this.politeness = random(0.85, 1.15);
    this.size = random(BODY_M * 0.9, BODY_M * 1.15);
    this.grey = random(40, 70);
  }

  // m/s to pixels per frame
  toStep(metresPerSecond) {
    return (metresPerSecond * metre) / 60;
  }

  update() {
    // how close they are to a connection happening
    let warmth = 0;
    for (const spot of warmSpots) {
      const d = dist(this.position.x, this.position.y, spot.midpoint.x, spot.midpoint.y);
      const nearby = map(d, 0, 3.5 * metre, 1, 0, true);
      warmth = max(warmth, spot.strength * nearby);
    }

    // crowd chills out near a connection
    const personalSpace =
      lerp(PERSONAL_SPACE_M, PERSONAL_SPACE_M * 0.55, warmth) * this.politeness * metre;

    // separation steering, based on Reynolds (1987)
    for (const person of everyone) {
      if (person === this) continue;

      const distance = dist(this.position.x, this.position.y, person.position.x, person.position.y);

      // stand still longer = people give you more space
      const personSpace =
        person instanceof Person
          ? PERSONAL_SPACE_M *
            VISITOR_SPACE *
            (1 + 0.7 * person.stillness) *
            this.politeness *
            metre *
            person.presence
          : personalSpace;

      if (distance < personSpace && distance > 0) {
        const away = p5.Vector.sub(this.position, person.position);
        away.setMag(map(distance, 0, personSpace, maxPush, 0));
        this.velocity.add(away);
      }
    }

    // noise wander, adapted from Shiffman's Nature of Code
    const turn = map(noise(this.noiseOffset), 0, 1, -0.05, 0.05);
    this.velocity.rotate(turn);
    this.noiseOffset += this.noiseSpeed;

    // keeps them at walking pace, slows them down near a connection
    const pace = this.toStep(this.pace * (1 - warmth * 0.75));
    this.velocity.setMag(lerp(this.velocity.mag(), pace, 0.06));
    this.velocity.limit(this.toStep(1.8));
    this.position.add(this.velocity);

    // walked off = gone, someone new comes in instead
    const margin = 0.5 * metre;
    if (
      this.position.x < -margin || this.position.x > width + margin ||
      this.position.y < -margin || this.position.y > height + margin
    ) {
      this.arriveFromEdge();
    }
  }

  arriveFromEdge() {
    Object.assign(this, new Agent());

    const edge = floor(random(4)); // top, right, bottom, left
    const off = 0.4 * metre;
    if (edge === 0) this.position.set(random(width), -off);
    if (edge === 1) this.position.set(width + off, random(height));
    if (edge === 2) this.position.set(random(width), height + off);
    if (edge === 3) this.position.set(-off, random(height));

    // point roughly into the floor
    const inwards = [HALF_PI, PI, -HALF_PI, 0][edge];
    this.velocity = p5.Vector.fromAngle(inwards + random(-1, 1)).mult(this.toStep(this.pace));
  }

  show() {
    noStroke();
    fill(this.grey);
    const breath = 1 + 0.08 * sin(this.noiseOffset * 8); // tiny size wobble so they feel alive
    ellipse(this.position.x, this.position.y, this.size * metre * breath);
  }
}

function drawNearMisses() {
  for (let i = 0; i < everyone.length; i++) {
    for (let j = i + 1; j < everyone.length; j++) {
      const a = everyone[i];
      const b = everyone[j];
      const distance = p5.Vector.dist(a.position, b.position);

      // two visitors get the approach line instead
      const bothVisitors = a instanceof Person && b instanceof Person;
      if (bothVisitors && distance < APPROACH_M * metre) continue;

      // stronger lines around real people so you can see the crowd react
      const visitor = a instanceof Person ? a : b instanceof Person ? b : null;
      const limit = (visitor ? NEAR_MISS_M * 1.5 : NEAR_MISS_M) * metre;

      if (distance < limit) {
        const strength = visitor ? 150 * visitor.presence : 70;
        stroke(80, 80, 80, map(distance, 0, limit, strength, 0));
        strokeWeight(1);
        line(a.position.x, a.position.y, b.position.x, b.position.y);
      }
    }
  }
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
  setScale();
}
