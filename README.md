# Civil Inattention

*Cities teach us to leave each other alone, and that same politeness is what makes it so rare and so powerful when two strangers stop.*

The title is Erving Goffman's term for the way strangers in public notice each other, then politely look away.

An interactive floor projection made in p5.js. A crowd of strangers is seen from above, walking through a city. They politely step around each other and around you. If you stand still, the crowd gives you a wider berth. If two people walk towards each other, a line forms between them, and if they stop together the crowd around them slows down and softens, the city noise fades out, and their two notes drift into tune. When they leave, a warm mark stays on the floor for a few minutes where they met.

**Live version:** https://harrisonspurs.github.io/Civil-Inattention/

**Demo video:** [watch on YouTube](https://youtu.be/nKBU5ZYFhiQ) (or [demo.mp4](demo.mp4)) walks through the piece as a floor installation: a visitor walks in, a stranger approaches and they meet, then two more pairs form. It ends with screen footage of the working prototype using a webcam and hand tracking, plus the projector calibration.

## Ways to view it

The start screen has three options. Press esc at any point to come back to it.

- **Webcam:** each hand you hold up to the camera is a person. Walk two of them together and hold still.
- **Mouse and arrow keys:** for computers without a camera. The mouse is one person, the arrow keys are another.
- **Projector:** the full installation, fullscreen with a camera looking down at the floor.

The camera needs the page to be opened over https or localhost, so use the live link above or VS Code's Live Server rather than opening `index.html` directly.

## Setting up the installation

1. Point the projector and a webcam down at the floor, both covering the same area.
2. Set `FLOOR_WIDTH_M` at the top of `sketch.js` to the real width of the projected image in metres. Everything in the piece is measured in metres, so this keeps people and distances life-sized.
3. Open the live link, pick **Projector**, and drag the four corners onto the edges of the projection as the camera sees it. This is saved in the browser, so it only needs doing once per setup.

## How it works

- **The crowd** uses separation steering (Reynolds, 1987), so each passer-by eases away from anyone inside their personal space, and Perlin noise for wandering (adapted from Shiffman's *The Nature of Code*). People leave from the edges and new strangers arrive.
- **Visitors** are tracked with ml5.js HandPose. A visitor who stands still builds up "stillness", and the crowd gives them more room the longer they stay.
- **Connections** follow Hall's proxemics: a line appears at social distance (3.5 m) and warms in colour as two visitors get closer. Close and still for long enough, they connect.
- **Calibration** maps the camera image onto the floor with a homography worked out from the four corners.
- **Sound** is made with the Web Audio API. Each visitor gets a note from the chords of A major, three people per chord, so every meeting sounds different. Alone, a note sits slightly out of tune; connected, both notes slide into tune. Underneath is a real crowd recording that gets quieter and muffled when people connect.

## Credits

Crowd recording: "Busy town square" by CaganCelik, via Pixabay (Pixabay Content License): https://pixabay.com/sound-effects/city-busy-town-square-48608/. A 3-minute section is used, levelled and looped.

## Files

- `index.html`: the page and start screen
- `sketch.js`: the crowd and the main loop
- `visitors.js`: visitors, connections and traces
- `sound.js`: notes and the crowd recording
- `calibration.js`: projector calibration
- `sounds/crowd.mp3`: the crowd recording
- `demo.mp4`: demo video of the installation
- `menu.js`: the start screen and switching between modes

## References

Full references are in the project specification (APA 7). The main ones:

- CaganCelik. (2022). *Busy town square* [Sound effect]. Pixabay. https://pixabay.com/sound-effects/city-busy-town-square-48608/
- Casiez, G., Roussel, N., & Vogel, D. (2012). 1€ filter: A simple speed-based low-pass filter for noisy input in interactive systems. In *Proceedings of the SIGCHI Conference on Human Factors in Computing Systems* (pp. 2527–2530). ACM. https://doi.org/10.1145/2207676.2208639
- Goffman, E. (1963). *Behavior in public places: Notes on the social organization of gatherings*. Free Press.
- Hall, E. T. (1966). *The hidden dimension*. Doubleday.
- Hartley, R., & Zisserman, A. (2004). *Multiple view geometry in computer vision* (2nd ed.). Cambridge University Press.
- ml5.js. (n.d.). *handPose*. https://docs.ml5js.org/#/reference/handpose
- Mozilla. (n.d.). *Web Audio API*. MDN Web Docs. https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API
- p5.js. (n.d.). *Reference*. https://p5js.org/reference/
- Reynolds, C. W. (1987). Flocks, herds and schools: A distributed behavioral model. *Computer Graphics, 21*(4), 25–34. https://doi.org/10.1145/37402.37406
- Shiffman, D. (2024). *The nature of code: Simulating natural systems with JavaScript*. No Starch Press.
- Simmel, G. (2002). The metropolis and mental life. In G. Bridge & S. Watson (Eds.), *The Blackwell city reader* (pp. 11–19). Blackwell. (Original work published 1903)
