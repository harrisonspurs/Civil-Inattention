// lines up what the camera sees with where the projection lands.
// drag 4 corners in dev view, it works out a homography (same maths as
// corner pinning in projection mapping software). saves in the browser

const CORNER_LABELS = ["1 top-left", "2 top-right", "3 bottom-right", "4 bottom-left"];
const DEFAULT_CORNERS = [[0, 0], [1, 0], [1, 1], [0, 1]];

let calibCorners = DEFAULT_CORNERS.map((c) => [...c]);
let calibH = null;
let draggingCorner = -1;

// camera image is inset in dev view so you can grab the corners
function devRect() {
  const m = 60;
  return { x: m, y: m, w: width - 2 * m, h: height - 2 * m };
}

function loadCalibration() {
  try {
    const saved = JSON.parse(localStorage.getItem("floorCalibration"));
    if (Array.isArray(saved) && saved.length === 4) calibCorners = saved;
  } catch (e) {
    // nothing saved, just use defaults
  }
  rebuildCalibration();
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
  rebuildCalibration();
  saveCalibration();
}

function rebuildCalibration() {
  calibH = computeHomography(calibCorners, DEFAULT_CORNERS);
}

// camera point (0-1) to canvas pixels
function cameraToFloor(nx, ny) {
  if (!calibH) return createVector(nx * width, ny * height);
  const h = calibH;
  const w = h[6] * nx + h[7] * ny + 1;
  const u = (h[0] * nx + h[1] * ny + h[2]) / w;
  const v = (h[3] * nx + h[4] * ny + h[5]) / w;
  return createVector(u * width, v * height);
}

// 4 point pairs = 8 equations = 8 unknowns, then just solve it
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

// gaussian elimination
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

function calibrationMousePressed() {
  const r = devRect();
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

function calibrationMouseDragged() {
  if (draggingCorner < 0) return;
  const r = devRect();
  calibCorners[draggingCorner] = [
    constrain((mouseX - r.x) / r.w, 0, 1),
    constrain((mouseY - r.y) / r.h, 0, 1),
  ];
  rebuildCalibration();
}

function calibrationMouseReleased() {
  if (draggingCorner >= 0) saveCalibration();
  draggingCorner = -1;
}

function drawCalibration() {
  const r = devRect();
  stroke(255, 220, 120);
  strokeWeight(2);
  noFill();
  beginShape();
  for (const [cx, cy] of calibCorners) vertex(r.x + cx * r.w, r.y + cy * r.h);
  endShape(CLOSE);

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
