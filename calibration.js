// projector calibration. lines up what the camera sees with where the
// projection lands: drag 4 corners, it works out a homography (same maths as
// corner pinning in projection mapping software). saves in the browser.
// only used in projector mode, webcam mode just uses the camera as is

const CORNER_LABELS = ["1 top-left", "2 top-right", "3 bottom-right", "4 bottom-left"];
const DEFAULT_CORNERS = [[0, 0], [1, 0], [1, 1], [0, 1]];

let calibCorners = DEFAULT_CORNERS.map((c) => [...c]);
let calibH = null;
let draggingCorner = -1;

// camera image is inset on the calibration screen so you can grab the corners
function camRect() {
  const m = 60;
  return { x: m, y: m, w: width - 2 * m, h: height - 2 * m };
}

function hasCalibration() {
  try {
    return localStorage.getItem("floorCalibration") !== null;
  } catch (e) {
    return false;
  }
}

function loadCalibration() {
  try {
    const saved = JSON.parse(localStorage.getItem("floorCalibration"));
    if (Array.isArray(saved) && saved.length === 4) calibCorners = saved;
  } catch (e) {
    // nothing saved, just use defaults
  }
  calibH = computeHomography(calibCorners, DEFAULT_CORNERS);
}

function saveCalibration() {
  try {
    localStorage.setItem("floorCalibration", JSON.stringify(calibCorners));
  } catch (e) {
    // can't save, still works til you refresh
  }
}

function resetCalibration() {
  calibCorners = DEFAULT_CORNERS.map((c) => [...c]);
  calibH = computeHomography(calibCorners, DEFAULT_CORNERS);
}

// camera point (0-1) to canvas pixels
function cameraToFloor(nx, ny) {
  const calibrated = mode === "projector" || mode === "calibrate";
  if (!calibrated || !calibH) return createVector(nx * width, ny * height);
  const h = calibH;
  const w = h[6] * nx + h[7] * ny + 1;
  const u = (h[0] * nx + h[1] * ny + h[2]) / w;
  const v = (h[3] * nx + h[4] * ny + h[5]) / w;
  return createVector(u * width, v * height);
}

// 4 point pairs = 8 equations = 8 unknowns, then just solve it.
// standard homography method (Hartley & Zisserman, 2004, Multiple View Geometry)
function computeHomography(src, dst) {
  const A = [];
  const b = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i];
    const [u, v] = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }
  return solveLinear(A, b);
}

// gaussian elimination with partial pivoting, textbook method
function solveLinear(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(M[r][col]) > Math.abs(M[pivot][col])) pivot = r;
    }
    if (Math.abs(M[pivot][col]) < 1e-10) return null;
    [M[col], M[pivot]] = [M[pivot], M[col]];
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = M[r][col] / M[col][col];
      for (let k = col; k <= n; k++) M[r][k] -= f * M[col][k];
    }
  }
  return M.map((row, i) => row[n] / row[i]);
}

function mousePressed() {
  if (mode !== "calibrate") return;
  const r = camRect();
  draggingCorner = -1;
  let best = 30;
  calibCorners.forEach(([cx, cy], i) => {
    const d = dist(mouseX, mouseY, r.x + cx * r.w, r.y + cy * r.h);
    if (d < best) {
      best = d;
      draggingCorner = i;
    }
  });
}

function mouseDragged() {
  if (mode !== "calibrate" || draggingCorner < 0) return;
  const r = camRect();
  calibCorners[draggingCorner] = [
    constrain((mouseX - r.x) / r.w, 0, 1),
    constrain((mouseY - r.y) / r.h, 0, 1),
  ];
  calibH = computeHomography(calibCorners, DEFAULT_CORNERS);
}

function mouseReleased() {
  draggingCorner = -1;
}

// what the projector shows while calibrating: the camera feed with the corners
// on top, plus a white border so the edges of the projection show up on camera
function drawCalibrateView() {
  background(15);
  const r = camRect();

  if (capture && capture.elt.readyState >= 2) {
    tint(255, 190);
    image(capture, r.x, r.y, r.w, r.h);
    noTint();
  }

  noFill();
  stroke(255);
  strokeWeight(8);
  rect(4, 4, width - 8, height - 8);

  // fingertips, so you can check tracking
  strokeWeight(3);
  for (const v of visitors) {
    if (!v.rawTip) continue;
    stroke(v.colour);
    ellipse(r.x + v.rawTip.x * r.w, r.y + v.rawTip.y * r.h, 34);
  }

  drawFloorMap();

  // the corners themselves
  stroke(255, 220, 120);
  strokeWeight(2);
  noFill();
  beginShape();
  for (const [cx, cy] of calibCorners) vertex(r.x + cx * r.w, r.y + cy * r.h);
  endShape(CLOSE);

  textFont("monospace");
  calibCorners.forEach(([cx, cy], i) => {
    const x = r.x + cx * r.w;
    const y = r.y + cy * r.h;
    stroke(255, 220, 120);
    fill(draggingCorner === i ? color(255, 220, 120) : color(0, 120));
    ellipse(x, y, 22);
    noStroke();
    fill(255, 220, 120);
    textSize(12);
    textAlign(cx < 0.5 ? LEFT : RIGHT, cy < 0.5 ? TOP : BOTTOM);
    text(CORNER_LABELS[i], x + (cx < 0.5 ? 16 : -16), y + (cy < 0.5 ? 14 : -14));
  });
}

// mini map of where the dots land on the floor, to check the corners are right
function drawFloorMap() {
  const w = 220;
  const h = (w * height) / width;
  const x0 = width - w - 76;
  const y0 = height - h - 76;
  noStroke();
  fill(246, 244, 240);
  rect(x0, y0, w, h);
  for (const v of visitors) {
    fill(red(v.colour), green(v.colour), blue(v.colour), 255 * v.presence);
    ellipse(x0 + (v.position.x / width) * w, y0 + (v.position.y / height) * h, 10);
  }
}
