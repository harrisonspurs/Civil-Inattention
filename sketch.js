// crowd from above for a floor projection. everything's in metres
// keys: P dev view, S sound, M mouse dot on/off, K keys dot off,
// R reset calibration (in dev view), arrows = test dot

const FLOOR_WIDTH_M = 14; // how wide the floor is irl
const CROWD_DENSITY = 0.4; // people per m², busy pavement vibes

const BODY_M = 0.42;
const PERSONAL_SPACE_M = 1.2;
const VISITOR_SPACE = 1.6; // real people get a bit more room
const NEAR_MISS_M = 0.85;
const APPROACH_M = 3.5; // social distance (Hall)
const CONNECT_M = 1.2;
const MAX_HANDS = 4; // more = slower tracking, lite model makes up for it

let metre; // pixels per metre
let maxPush;
let agents = [];
let warmSpots = [];
let everyone = [];

let handPose;
let capture;
let trackedHands = [];
let cameraStatus = "starting camera…";
let devMode = false;

function setup() {
  createCanvas(windowWidth, windowHeight);
  setScale();
  loadCalibration();

  const floorArea = FLOOR_WIDTH_M * (height / metre);
  for (let i = 0; i < floor(floorArea * CROWD_DENSITY); i++) {
    agents.push(new Agent());
  }

  startCamera();
}

function startCamera() {
  // camera only works on localhost/https, so use live server not file://
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    cameraStatus = "camera blocked: open via Live Server (http://127.0.0.1), not file://";
    return;
  }
  if (typeof ml5 === "undefined") {
    cameraStatus = "ml5 didn't load: check your internet connection";
    return;
  }

  // mirrored so it feels natural
  capture = createCapture(
    { video: { width: 640, height: 480 }, audio: false },
    { flipped: true }
  );
  capture.size(640, 480);
  capture.hide();
  capture.elt.addEventListener("loadeddata", () => {
    cameraStatus = "camera on, loading hand model…";
  });

  handPose = ml5.handPose({ maxHands: MAX_HANDS, modelType: "lite", flipped: true }, () => {
    cameraStatus = "hand model starting…";
    handPose.detectStart(capture, onHands);
  });
}

let handsFresh = false;
let trackerUpdates = 0;
let trackerFps = 0;
setInterval(() => {
  trackerFps = trackerUpdates;
  trackerUpdates = 0;
}, 1000);

function onHands(hands) {
  cameraStatus = "tracking";
  trackedHands = hands || [];
  handsFresh = true;
  trackerUpdates++;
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

  if (devMode) {
    for (const agent of agents) agent.update(); // crowd keeps going in the background
    drawDevView();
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
  const people = everyone;

  for (let i = 0; i < people.length; i++) {
    for (let j = i + 1; j < people.length; j++) {
      const a = people[i];
      const b = people[j];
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

// dev view (P): camera, hand skeletons, calibration corners, mini floor map

const HAND_BONES = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [0, 17], [17, 18], [18, 19], [19, 20],
];

function drawDevView() {
  background(15);
  const r = devRect();

  if (capture && capture.elt.readyState >= 2) {
    tint(255, 190);
    image(capture, r.x, r.y, r.w, r.h);
    noTint();
  } else {
    fill(120);
    noStroke();
    textAlign(CENTER, CENTER);
    textSize(16);
    text("no camera image yet: " + cameraStatus, width / 2, height / 2);
  }

  for (const hand of trackedHands) {
    if (!hand.keypoints) continue;
    const pts = hand.keypoints.map((k) =>
      createVector(r.x + (k.x / videoW()) * r.w, r.y + (k.y / videoH()) * r.h)
    );
    stroke(255, 180);
    strokeWeight(2);
    for (const [a, b] of HAND_BONES) {
      if (pts[a] && pts[b]) line(pts[a].x, pts[a].y, pts[b].x, pts[b].y);
    }
    noStroke();
    fill(255);
    for (const p of pts) ellipse(p.x, p.y, 6);
  }

  // ring each fingertip in its dot's colour
  noFill();
  strokeWeight(3);
  for (const v of visitors) {
    if (!v.rawTip) continue;
    stroke(v.colour);
    ellipse(r.x + v.rawTip.x * r.w, r.y + v.rawTip.y * r.h, 34);
  }

  drawFloorMap();

  const lines = [
    "DEV VIEW  (P to go back)",
    "camera: " + cameraStatus,
    "hands: " + trackedHands.length + "    visitors: " + visitors.length +
      "    tracker: " + trackerFps + "/s   draw: " + round(frameRate()) + "/s",
    "strongest connection: " + nf(max([0, ...[...connections.values()].map((c) => c.strength)]), 1, 2),
    "sound: " + (soundOn ? "on" : "off") + " (S)    mouse visitor: " + (mouseEnabled ? "on" : "off") + " (M)",
    "crowd: " + crowdMode(),
    "notes: " + (visitors.filter((v) => v.voice).map((v) => v.voice.label).join(", ") || "-"),
    "",
    "Calibrate: drag the 4 yellow corners onto the",
    "corners of the projection as the camera sees it.",
    "R resets. Saved automatically.",
  ];
  noStroke();
  fill(0, 170);
  rect(12, 12, 520, 22 + lines.length * 18, 4);
  fill(255);
  textFont("monospace");
  textSize(13);
  textAlign(LEFT, TOP);
  lines.forEach((l, i) => text(l, 22, 22 + i * 18));

  drawCalibration(); // last so nothing covers the corners
}

// mini map of where the dots actually land, handy for checking calibration
function drawFloorMap() {
  const w = 220;
  const h = (w * height) / width;
  const x0 = width - w - 16;
  const y0 = height - h - 16;
  noStroke();
  fill(246, 244, 240);
  rect(x0, y0, w, h);
  for (const v of visitors) {
    fill(red(v.colour), green(v.colour), blue(v.colour), 255 * v.presence);
    ellipse(x0 + (v.position.x / width) * w, y0 + (v.position.y / height) * h, 10);
  }
  fill(60);
  textSize(11);
  textAlign(LEFT, BOTTOM);
  text("floor", x0 + 6, y0 + h - 4);
}

// keys go on the window so they work whatever's focused
window.addEventListener(
  "keydown",
  (e) => {
    if (e.repeat) return;
    const k = e.key.toLowerCase();
    if (k === "p") toggleDevMode();
    else if (k === "s") toggleSound();
    else if (k === "m") mouseEnabled = !mouseEnabled;
    else if (k === "k") keysEnabled = false;
    else if (k === "r" && devMode) resetCalibration();
    else if (e.key.startsWith("Arrow")) keysEnabled = true;
  },
  true
);

function toggleDevMode() {
  devMode = !devMode;
}

function keyPressed() {
  return false; // stops arrows scrolling the page
}

function mousePressed() {
  if (devMode) calibrationMousePressed();
  else agents.push(new Agent(mouseX, mouseY));
}

function mouseDragged() {
  if (devMode) calibrationMouseDragged();
}

function mouseReleased() {
  if (devMode) calibrationMouseReleased();
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
  setScale();
}

// text for the little status thing top right
function statusLine() {
  if (cameraStatus !== "tracking") return cameraStatus + "   ·   P dev view";
  return (
    "visitors: " + visitors.length +
    "   ·   P dev view   ·   S sound " + (soundOn ? "on" : "off")
  );
}
