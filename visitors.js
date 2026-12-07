// real people. hands in webcam/projector mode, mouse + arrow keys in mouse mode

const VISITOR_COLOURS = [
  [214, 105, 60],
  [70, 135, 170],
  [118, 150, 82],
  [158, 96, 150],
  [196, 160, 58],
  [92, 98, 168],
];
const LOST_GRACE_MS = 500; // tracker drops frames sometimes, don't panic
const MATCH_M = 3; // hand this close to a dot = same person

let visitors = [];
let nextVisitorId = 0;
let connections = new Map(); // "idA-idB" -> { a, b, strength, trace }

const TRACE_FROM = 0.6;
const TRACE_LIFE_MS = 3 * 60 * 1000;
const MAX_TRACES = 40;
let traces = [];

let mouseVisitor = null;
let keysVisitor = null;
let mouseInside = false;
let keysUsed = false;

class Person {
  constructor(source, x, y) {
    this.id = nextVisitorId++;
    this.source = source; // "hand", "mouse" or "keys"
    this.colour = color(...VISITOR_COLOURS[this.id % VISITOR_COLOURS.length]);
    this.position = createVector(x, y);
    this.target = this.position.copy();
    this.rawTip = null; // fingertip in the camera image (0-1), for calibration view
    this.speed = 0;
    this.stillness = 0;
    this.presence = 0; // fades 0 to 1 when they arrive
    this.lastSeen = millis();
    this.bond = 0; // their strongest connection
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

    // hands: aim a little ahead between tracker updates so the dot keeps up
    let aim = this.target;
    if (this.source === "hand" && this.vel) {
      const ahead = min((millis() - this.lastFix) / 1000, 0.12);
      aim = p5.Vector.add(this.target, p5.Vector.mult(this.vel, ahead));
    }
    const follow = this.source === "hand" ? 0.75 : 0.5;
    const f = 1 - pow(1 - follow, min(deltaTime, 100) / 16.67); // same feel even if fps drops
    this.position.lerp(aim, f);

    this.presence += this.isHere() ? 0.02 : -0.015;
    this.presence = constrain(this.presence, 0, 1);

    this.speed = lerp(this.speed, p5.Vector.dist(before, this.position), 0.12);
    // stillness builds slow, drops fast
    this.stillness += this.isStill() ? 0.012 : -0.08;
    this.stillness = constrain(this.stillness, 0, 1);
  }

  isStill() {
    return this.speed < 0.015 * metre;
  }

  show() {
    noStroke();
    fill(red(this.colour), green(this.colour), blue(this.colour), 255 * this.presence);
    ellipse(this.position.x, this.position.y, (0.35 + 0.15 * this.presence) * metre);
  }
}

// 1€ filter (Casiez et al., 2012): smooths hard when you're nearly still,
// barely at all when you move, so dots are steady but don't lag
function smoothTo(v, pos) {
  const now = millis() / 1000;
  const x = pos.x / metre;
  const y = pos.y / metre;
  const f = v.filter;
  if (!f) {
    v.filter = { x, y, dx: 0, dy: 0, t: now };
    v.target = pos.copy();
    v.vel = createVector(0, 0);
    v.lastFix = millis();
    return;
  }
  const dt = max(now - f.t, 1 / 120);
  const alpha = (cutoff) => 1 / (1 + 1 / (TWO_PI * cutoff * dt));
  const ad = alpha(1.0);
  f.dx += ((x - f.x) / dt - f.dx) * ad;
  f.dy += ((y - f.y) / dt - f.dy) * ad;
  const a = alpha(1.0 + 4.0 * Math.hypot(f.dx, f.dy)); // faster hand = less smoothing
  f.x += (x - f.x) * a;
  f.y += (y - f.y) * a;
  f.t = now;
  v.target = createVector(f.x * metre, f.y * metre);
  v.vel = createVector(f.dx * metre, f.dy * metre);
  v.lastFix = millis();
}

// match new hands to existing dots, closest first. leftover hand = new person
function updateHandVisitors() {
  if (!usesCamera() || !handsFresh) return; // only bother when the tracker has new data
  handsFresh = false;

  const tips = [];
  for (const hand of trackedHands) {
    if ((hand.confidence ?? 1) < 0.3) continue;
    const k = hand.keypoints;
    if (!k || !k[8] || !k[7]) continue;
    // index fingertip, mixed a bit with the knuckle below so it's less shaky
    const nx = (0.75 * k[8].x + 0.25 * k[7].x) / videoW();
    const ny = (0.75 * k[8].y + 0.25 * k[7].y) / videoH();
    const floorPos = cameraToFloor(nx, ny);
    // skip hands outside the projection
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

  // if a hand just dropped out it can grab its old dot back from anywhere,
  // stops dots glitching into new colours
  const taken = new Set();
  for (const { t, v, d } of pairs) {
    const limit = v.isHere() ? MATCH_M * metre : Infinity;
    if (t.used || taken.has(v) || d > limit) continue;
    t.used = true;
    taken.add(v);
    if (!v.isHere() && d > MATCH_M * metre) {
      v.position = t.pos.copy();
      v.filter = null; // came back somewhere else, start the filter fresh
    }
    smoothTo(v, t.pos);
    v.rawTip = t.raw;
    v.lastSeen = millis();
  }

  for (const t of tips) {
    if (t.used) continue;
    const v = new Person("hand", t.pos.x, t.pos.y);
    smoothTo(v, t.pos);
    v.rawTip = t.raw;
    visitors.push(v);
  }

  for (const v of handVisitors) if (!v.isHere()) v.rawTip = null;
}

// mouse = one visitor, arrow keys = a second one (shows up on first press)
function updateMouseVisitors() {
  if (mode !== "mouse") return;

  if (mouseInside) {
    if (!mouseVisitor || mouseVisitor.isGone()) {
      mouseVisitor = new Person("mouse", mouseX, mouseY);
      visitors.push(mouseVisitor);
    }
    mouseVisitor.target.set(mouseX, mouseY);
    mouseVisitor.lastSeen = millis();
  }

  if (keysUsed) {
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
  updateMouseVisitors();
  for (const v of visitors) v.update();

  for (const v of visitors) if (v.isGone() && v.voice) v.voice.stop();
  visitors = visitors.filter((v) => !v.isGone());

  updateConnections();
}

// any two dots can connect if they're close + both still for a bit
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

  // proper connection leaves a mark on the floor
  for (const c of connections.values()) {
    if (!c.trace && c.strength > TRACE_FROM) {
      c.trace = { x: 0, y: 0, strength: 0, lastActive: 0 };
      traces.push(c.trace);
      if (traces.length > MAX_TRACES) traces.shift();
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

// where connections are, so the crowd can relax around them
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
  // line shows up at 3.5m and goes from blue to orange as they get closer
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

  // rings only once they've actually stopped together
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

function drawTraces() {
  noStroke();
  for (const t of traces) {
    const age = (millis() - t.lastActive) / TRACE_LIFE_MS;
    const fade = t.strength * (1 - age * age); // hangs about then fades quicker at the end
    // stacked circles = soft blurry edge
    for (let i = 8; i >= 1; i--) {
      fill(232, 160, 90, 4.5 * fade);
      ellipse(t.x, t.y, (0.4 + i * 0.15) * metre);
    }
  }
}

document.addEventListener("mousemove", () => (mouseInside = true));
document.documentElement.addEventListener("mouseleave", () => (mouseInside = false));
window.addEventListener("keydown", (e) => {
  if (e.key.startsWith("Arrow")) keysUsed = true;
});
