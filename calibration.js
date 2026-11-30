// Calibration: lining up what the camera sees with where the projection lands.
//
// In the dev view (P) you drag four corners onto the edges of the projected
// floor as it appears in the camera image. From those four points we work out
// a homography: a transform that takes any point inside that (possibly
// skewed, rotated or mirrored) shape in the camera and gives the matching
// point on the projected canvas. It's the same maths as corner-pinning in
// projection-mapping software.
//
// The corners are saved in the browser, so you only do this once per setup.

const CORNER_LABELS = ["1 top-left", "2 top-right", "3 bottom-right", "4 bottom-left"];
const DEFAULT_CORNERS = [[0, 0], [1, 0], [1, 1], [0, 1]];

let calibCorners = DEFAULT_CORNERS.map((c) => [...c]); // camera image, 0 to 1
let calibH = null; // 3x3 matrix, camera (0-1) -> floor (0-1)
let draggingCorner = -1;

// Where the camera image sits in the dev view: inset from the screen edges
// so all four corners can be seen and grabbed.
function devRect() {
  const m = 60;
  return { x: m, y: m, w: width - 2 * m, h: height - 2 * m };
}

function loadCalibration() {
  try {
    const saved = JSON.parse(localStorage.getItem("floorCalibration"));
    if (Array.isArray(saved) && saved.length === 4) calibCorners = saved;
  } catch (e) {
    // No saved calibration, or storage not available: use the defaults
  }
  rebuildCalibration();
}

function saveCalibration() {
  try {
    localStorage.setItem("floorCalibration", JSON.stringify(calibCorners));
  } catch (e) {
    // Storage blocked: calibration still works until the page is reloaded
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

// Camera point (0 to 1) -> canvas pixels
function cameraToFloor(nx, ny) {
  if (!calibH) return createVector(nx * width, ny * height);
  const h = calibH;
  const w = h[6] * nx + h[7] * ny + 1;
  const u = (h[0] * nx + h[1] * ny + h[2]) / w;
  const v = (h[3] * nx + h[4] * ny + h[5]) / w;
  return createVector(u * width, v * height);
}

// Solve for the homography that maps 4 src points onto 4 dst points.
// Each pair of points gives two equations; 4 pairs give the 8 unknowns.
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
  return solveLinear(A, b); // null if the corners are degenerate
}

// Gaussian elimination with partial pivoting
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

// Dragging corners in the dev view
function calibrationMousePressed() {
  const r = devRect();
  draggingCorner = -1;
  let best = 30; // pixels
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
  // The projection's outline as the camera sees it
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
