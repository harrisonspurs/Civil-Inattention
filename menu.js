// start screen + switching between modes. esc always comes back here

const menuEl = document.getElementById("menu");
const calibPanel = document.getElementById("calibrate-panel");
const recalibrateBtn = document.getElementById("recalibrate");
const noteEl = document.getElementById("note");

let noteUntil = 0;

function setMode(m) {
  mode = m;
  menuEl.hidden = m !== "menu";
  calibPanel.hidden = m !== "calibrate";
  recalibrateBtn.hidden = !hasCalibration();
  document.body.classList.toggle("no-cursor", m === "projector");
  if (m === "menu") keysUsed = false;

  if (m === "webcam") showNote("hold up a finger to walk in. esc to go back");
  else if (m === "mouse") showNote("move the mouse to walk around, arrow keys add a second person. esc to go back");
  else showNote("");
}

function enter(m) {
  startSound(); // the click counts as the "user gesture" browsers want
  if (m !== "mouse") startCamera(m === "webcam" ? 2 : MAX_HANDS);
  if (m === "projector" || m === "calibrate") {
    if (m === "projector" && !hasCalibration()) m = "calibrate"; // first time, line it up
    if (document.documentElement.requestFullscreen) {
      document.documentElement.requestFullscreen().catch(() => {});
    }
  }
  setMode(m);
}

function backToMenu() {
  if (mode === "menu") return;
  if (document.fullscreenElement) document.exitFullscreen();
  setMode("menu");
}

function showNote(text, ms = 6000) {
  noteEl.textContent = text;
  noteUntil = Date.now() + ms;
}

// camera problems stay on screen, normal hints fade out
setInterval(() => {
  if (usesCamera() && cameraStatus !== "tracking") {
    noteEl.textContent = cameraStatus;
    noteEl.classList.add("shown");
  } else {
    noteEl.classList.toggle("shown", Date.now() < noteUntil && noteEl.textContent !== "");
  }
}, 200);

for (const btn of document.querySelectorAll("[data-mode]")) {
  btn.addEventListener("click", () => enter(btn.dataset.mode));
}
recalibrateBtn.addEventListener("click", () => enter("calibrate"));

document.getElementById("calib-reset").addEventListener("click", resetCalibration);
document.getElementById("calib-done").addEventListener("click", () => {
  saveCalibration();
  setMode("projector");
});

window.addEventListener("keydown", (e) => {
  if (e.key === "Escape") backToMenu();
  if (e.key === "d" || e.key === "D") showTracking = !showTracking;
});
// in fullscreen the browser eats esc itself, so catch it leaving fullscreen
document.addEventListener("fullscreenchange", () => {
  if (!document.fullscreenElement && (mode === "projector" || mode === "calibrate")) backToMenu();
});

setMode(mode);
