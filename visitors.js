// Visitors: the real people in the room.
//
// Every hand the camera finds becomes a visitor. A visitor fades in when a
// hand appears and fades out when it leaves, so people can walk in and out
// of the piece. The mouse and the arrow keys can add a visitor each, for
// testing without a camera.

const VISITOR_COLOURS = [
  [214, 105, 60], // orange
  [70, 135, 170], // blue
  [118, 150, 82], // green
  [158, 96, 150], // plum
  [196, 160, 58], // mustard
  [92, 98, 168], // indigo
];
const LOST_GRACE_MS = 500; // the tracker drops the odd frame; don't fade for that
const MATCH_M = 3; // a hand this close to a visitor last update is the same person

let visitors = [];
let nextVisitorId = 0;
let connections = new Map(); // "idA-idB" -> { a, b, strength, trace }

// Traces: the floor remembers where two strangers stopped for each other
const TRACE_FROM = 0.6; // how formed a connection must be to leave a mark
const TRACE_LIFE_MS = 3 * 60 * 1000; // fades over three minutes after they leave
const MAX_TRACES = 40;
let traces = [];

// Test visitors
let mouseVisitor = null;
let keysVisitor = null;
let mouseEnabled = true; // M toggles (turn off on the projector)
let mouseInside = false;
let keysEnabled = false; // switches on the first time you press an arrow key

class Person {
  constructor(source, x, y) {
    this.id = nextVisitorId++;
    this.source = source; // "hand", "mouse" or "keys"
    this.colour = color(...VISITOR_COLOURS[this.id % VISITOR_COLOURS.length]);
    this.position = createVector(x, y);
    this.target = this.position.copy();
    this.rawTip = null; // where the fingertip is in the camera image (0 to 1)
    this.speed = 0; // smoothed, so a slightly shaky hand still counts as still
    this.stillness = 0; // 0 to 1, how long they have been standing still
    this.presence = 0; // 0 to 1, fades in on arrival and out on leaving
    this.lastSeen = millis();
    this.bond = 0; // strongest connection this visitor is part of
    this.voice = null;
  }

  isHere() {
    return millis() - this.lastSeen < LOST_GRACE_MS;
  }

  isGone() {
    return this.presence <= 0 && !this.isHere();
  }

  update() {
    const before = this.position.copy();

    // Adaptive smoothing: tiny movements (tracker jitter) are followed
    // slowly, big movements (actually walking) quickly. The same idea as the
    // "1€ filter" used for smoothing noisy tracking input.
    const gap = p5.Vector.dist(this.position, this.target);
    // (Mouse and keys aren't noisy, so they just follow closely.)
    const follow = this.source === "hand" ? map(gap, 0.03 * metre, 0.8 * metre, 0.08, 0.45, true) : 0.5;
    // Scaled by frame time, so it feels the same if the laptop drops frames
    const f = 1 - pow(1 - follow, min(deltaTime, 100) / 16.67);
    this.position.lerp(this.target, f);

    // Fade in over about a second, fade out a little slower
    this.presence += this.isHere() ? 0.02 : -0.015;
    this.presence = constrain(this.presence, 0, 1);

    this.speed = lerp(this.speed, p5.Vector.dist(before, this.position), 0.12);
    // Standing still builds slowly and is lost as soon as you move
    this.stillness += this.isStill() ? 0.012 : -0.08;
    this.stillness = constrain(this.stillness, 0, 1);
  }

  isStill() {
    return this.speed < 0.015 * metre;
  }

  show() {
    noStroke();
    const c = color(red(this.colour), green(this.colour), blue(this.colour), 255 * this.presence);
    fill(c);
    // Grows slightly as it arrives, so it reads as someone stepping in
    ellipse(this.position.x, this.position.y, (0.35 + 0.15 * this.presence) * metre);
  }
}

// Match this frame's hands to last frame's visitors, nearest first.
// A hand with no visitor nearby is someone new arriving.
function updateHandVisitors() {
  // Only act on genuinely new tracking results; between them, visitors just
  // keep gliding towards their last known position.
  if (!handsFresh) return;
  handsFresh = false;

  const tips = [];
  for (const hand of trackedHands) {
    // Low bar: a briefly unsure hand is better than a dot that blinks out
    if ((hand.confidence ?? 1) < 0.3) continue;
    const k = hand.keypoints;
    if (!k || !k[8] || !k[7]) continue;
    // Index fingertip, steadied slightly by the joint just below it
    const nx = (0.75 * k[8].x + 0.25 * k[7].x) / videoW();
    const ny = (0.75 * k[8].y + 0.25 * k[7].y) / videoH();
    const floorPos = cameraToFloor(nx, ny);
    // Ignore hands outside the projection (calibration decides where that is)
    if (floorPos.x < -20 || floorPos.x > width + 20 || floorPos.y < -20 || floorPos.y > height + 20) continue;
    tips.push({ raw: createVector(nx, ny), pos: floorPos, used: false });
  }

  const handVisitors = visitors.filter((v) => v.source === "hand");
  const pairs = [];
  for (const t of tips) {
    for (const v of handVisitors) {
      pairs.push({ t, v, d: p5.Vector.dist(t.pos, v.target) });
    }
  }
  pairs.sort((p, q) => p.d - q.d);

  // A visitor whose hand just dropped out (still fading) can be reclaimed by
  // a hand anywhere, so a tracking blip keeps the same dot and colour rather
  // than spawning a "new person". Nearest pairs are still matched first.
  const taken = new Set();
  for (const { t, v, d } of pairs) {
    const limit = v.isHere() ? MATCH_M * metre : Infinity;
    if (t.used || taken.has(v) || d > limit) continue;
    t.used = true;
    taken.add(v);
    if (!v.isHere() && d > MATCH_M * metre) v.position = t.pos.copy(); // reappeared elsewhere
    v.target = t.pos;
    v.rawTip = t.raw;
    v.lastSeen = millis();
  }

  for (const t of tips) {
    if (t.used) continue;
    const v = new Person("hand", t.pos.x, t.pos.y);
    v.rawTip = t.raw;
    visitors.push(v);
  }

  // A hand that has gone has no fingertip to show in the dev view
  for (const v of handVisitors) if (!v.isHere()) v.rawTip = null;
}

function updateTestVisitors() {
  // Mouse: present while the pointer is over the window
  if (mouseEnabled && mouseInside) {
    if (!mouseVisitor || mouseVisitor.isGone()) {
      mouseVisitor = new Person("mouse", mouseX, mouseY);
      visitors.push(mouseVisitor);
    }
    mouseVisitor.target.set(mouseX, mouseY);
    mouseVisitor.lastSeen = millis();
  }

  // Arrow keys (not WASD: S is the sound key)
  if (keysEnabled) {
    if (!keysVisitor || keysVisitor.isGone()) {
      keysVisitor = new Person("keys", width * 0.65, height / 2);
      visitors.push(keysVisitor);
    }
    const step = (2 * metre) / 100;
    const t = keysVisitor.target;
    if (keyIsDown(LEFT_ARROW)) t.x -= step;
    if (keyIsDown(RIGHT_ARROW)) t.x += step;
    if (keyIsDown(UP_ARROW)) t.y -= step;
    if (keyIsDown(DOWN_ARROW)) t.y += step;
    t.x = constrain(t.x, 0, width);
    t.y = constrain(t.y, 0, height);
    keysVisitor.lastSeen = millis();
  }
}

function updateVisitors() {
  updateHandVisitors();
  updateTestVisitors();
  for (const v of visitors) v.update();

  // Let go of anyone who has fully faded out
  for (const v of visitors) if (v.isGone() && v.voice) v.voice.stop();
  visitors = visitors.filter((v) => !v.isGone());

  updateConnections();
}

// Any two visitors can connect: close AND both still, building over time.
function updateConnections() {
  const live = new Set();
  for (let i = 0; i < visitors.length; i++) {
    for (let j = i + 1; j < visitors.length; j++) {
      const a = visitors[i];
      const b = visitors[j];
      const key = a.id + "-" + b.id;
      live.add(key);
      if (!connections.has(key)) connections.set(key, { a, b, strength: 0 });
      const c = connections.get(key);

      const here = a.presence > 0.5 && b.presence > 0.5;
      const close = p5.Vector.dist(a.position, b.position) < CONNECT_M * metre;
      const still = a.isStill() && b.isStill();

      c.strength += here && close && still ? 0.005 : -0.01;
      c.strength = constrain(c.strength, 0, 1);
    }
  }
  for (const key of connections.keys()) if (!live.has(key)) connections.delete(key);

  // A connection that has properly formed leaves a trace where it happened
  for (const c of connections.values()) {
    if (!c.trace && c.strength > TRACE_FROM) {
      c.trace = { x: 0, y: 0, strength: 0, lastActive: 0 };
      traces.push(c.trace);
      if (traces.length > MAX_TRACES) traces.shift(); // oldest goes first
    }
    if (c.trace && c.strength > 0) {
      const mid = p5.Vector.add(c.a.position, c.b.position).div(2);
      c.trace.x = mid.x;
      c.trace.y = mid.y;
      c.trace.strength = max(c.trace.strength, c.strength);
      c.trace.lastActive = millis();
    }
  }
  traces = traces.filter((t) => millis() - t.lastActive < TRACE_LIFE_MS);

  for (const v of visitors) v.bond = 0;
  for (const c of connections.values()) {
    c.a.bond = max(c.a.bond, c.strength);
    c.b.bond = max(c.b.bond, c.strength);
  }
}

// Where connections are happening, for the crowd to soften around
function activeConnections() {
  const list = [];
  for (const c of connections.values()) {
    if (c.strength <= 0) continue;
    list.push({
      strength: c.strength * min(c.a.presence, c.b.presence),
      midpoint: p5.Vector.add(c.a.position, c.b.position).div(2),
    });
  }
  return list;
}

function drawConnections() {
  // Approach lines: appear at social distance (3.5m) and warm from cool
  // grey-blue to orange as two visitors walk towards each other. No stillness
  // needed: the line is the invitation to stop.
  for (const c of connections.values()) {
    const distance = p5.Vector.dist(c.a.position, c.b.position);
    if (distance >= APPROACH_M * metre) continue;
    const fade = min(c.a.presence, c.b.presence);
    const closeness = map(distance, APPROACH_M * metre, 0, 0, 1);
    const lineColour = lerpColor(color(130, 160, 180), color(230, 150, 70), closeness);
    lineColour.setAlpha(map(closeness, 0, 1, 10, 160) * fade);
    stroke(lineColour);
    strokeWeight(0.5 + closeness * 2);
    line(c.a.position.x, c.a.position.y, c.b.position.x, c.b.position.y);
  }

  // Rings only appear once a connection has built up (close + still + time).
  // This is the payoff: the moment two strangers have actually stopped together.
  noStroke();
  for (const v of visitors) {
    if (v.bond <= 0.2) continue;
    const ring = map(v.bond, 0.2, 1, 0, 1, true);
    const glow = lerpColor(color(170, 190, 205), color(240, 170, 90), v.bond);
    glow.setAlpha(25 * ring * v.presence);
    fill(glow);
    ellipse(v.position.x, v.position.y, (0.5 + ring * 0.8) * metre);
  }
}

// Soft warm marks under everything else. Fade is eased so a trace lingers,
// then slips away near the end rather than dimming at a steady rate.
function drawTraces() {
  noStroke();
  for (const t of traces) {
    const age = (millis() - t.lastActive) / TRACE_LIFE_MS; // 0 fresh, 1 gone
    const fade = t.strength * (1 - age * age);
    // A few stacked circles make a soft-edged blot
    for (let i = 8; i >= 1; i--) {
      fill(232, 160, 90, 4.5 * fade);
      ellipse(t.x, t.y, (0.4 + i * 0.15) * metre);
    }
  }
}

// Mouse in / out of the window
document.addEventListener("mousemove", () => (mouseInside = true));
document.documentElement.addEventListener("mouseleave", () => (mouseInside = false));
