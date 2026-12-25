import { Player } from "./player";
import { DRUMS, parseTab, stepAt } from "./tabParsing";

const editor = document.querySelector<HTMLTextAreaElement>("#drum-tab")!;
const highlights = document.querySelector<HTMLElement>("#highlights")!;
const problemList = document.querySelector<HTMLElement>("#problems")!;
const buttonReset = document.querySelector<HTMLButtonElement>("#button-reset")!;
const buttonStartStop =
  document.querySelector<HTMLButtonElement>("#button-start-stop")!;
const bpmDisplay = document.querySelector<HTMLOutputElement>("#bpm-display")!;
const rangeBPM = document.querySelector<HTMLInputElement>("#bpm")!;
const volumeInput = document.querySelector<HTMLInputElement>("#volume")!;

const DEFAULT_TAB_INPUT = `HH|x-x-x-x-x-x-x-x-||
 S|----o-------o---||
 B|o-----o---o-----||
   1 + 2 + 3 + 4 +`;

const DEFAULT_BPM = 80;

const player = new Player();

/** Keep the address up to date, so that it can be shared or reloaded */
let urlTimer: number | undefined;
const updateUrl = () => {
  // Safari refuses rapid updates, as when dragging a slider
  clearTimeout(urlTimer);
  urlTimer = window.setTimeout(() => {
    const sequence = encodeURIComponent(editor.value);
    history.replaceState(
      null,
      "",
      `${window.location.pathname}?sequence=${sequence}&bpm=${rangeBPM.value}`,
    );
  }, 200);
};

const createHighlight = (className: string, line: number, column: number) => {
  const element = document.createElement("span");
  element.className = className;
  element.style.setProperty("--line", `${line}`);
  element.style.setProperty("--column", `${column}`);
  return element;
};

/** One moving highlight per playable line, in the same order as the tracks */
let cursors: HTMLElement[] = [];
let paintedStep: number | null = null;
let nextFrame = 0;

const paint = () => {
  cancelAnimationFrame(nextFrame);
  const step = player.currentStep();
  if (step !== paintedStep) {
    paintedStep = step;
    player.tracks.forEach((track, i) => {
      const cursor = cursors[i]!;
      cursor.hidden = step === null;
      if (step === null) return;
      const { column, isHit } = stepAt(track, step);
      cursor.style.setProperty("--column", `${column}`);
      cursor.classList.toggle("hit", isHit);
    });
  }
  if (player.playing) nextFrame = requestAnimationFrame(paint);
};

const readTab = () => {
  const { tracks, problems } = parseTab(editor.value);
  player.tracks = tracks;

  cursors = tracks.map(({ lineIndex }) => createHighlight("cursor", lineIndex, 0));
  cursors.forEach((cursor) => (cursor.hidden = true));
  highlights.replaceChildren(
    ...cursors,
    ...problems.map(({ lineIndex, instrument }) => {
      const text = editor.value.split("\n")[lineIndex] ?? "";
      const mark = createHighlight("problem", lineIndex, text.indexOf(instrument));
      mark.style.setProperty("--length", `${instrument.length}`);
      return mark;
    }),
  );
  problemList.replaceChildren(
    ...problems.map(({ lineIndex, instrument }) => {
      const item = document.createElement("li");
      item.textContent = `Line ${lineIndex + 1} won't play: there's no drum called “${instrument}”. Try ${DRUMS.join(", ")}.`;
      return item;
    }),
  );
  paintedStep = null;
  updateUrl();
};

const readBpm = () => {
  bpmDisplay.value = rangeBPM.value;
  player.setBpm(rangeBPM.valueAsNumber);
  updateUrl();
};

const extractBpm = (urlBpm: string | null) => {
  const bpmValue = parseInt(urlBpm ?? "");
  return isNaN(bpmValue) || bpmValue < 40 || bpmValue > 200
    ? DEFAULT_BPM
    : bpmValue;
};

const query = new URLSearchParams(window.location.search);
editor.value = query.get("sequence") ?? DEFAULT_TAB_INPUT;
rangeBPM.value = `${extractBpm(query.get("bpm"))}`;
readTab();
readBpm();

editor.addEventListener("input", readTab);
editor.addEventListener("scroll", () => {
  highlights.style.translate = `${-editor.scrollLeft}px ${-editor.scrollTop}px`;
});

buttonReset.addEventListener("click", () => {
  editor.value = DEFAULT_TAB_INPUT;
  readTab();
});

rangeBPM.addEventListener("input", readBpm);

const readVolume = () => {
  const { min, value } = volumeInput;
  // The bottom of the slider is silent
  player.setVolume(value === min ? -Infinity : volumeInput.valueAsNumber);
};
volumeInput.addEventListener("input", readVolume);
readVolume(); // Browsers may restore the slider when a page is reloaded

buttonStartStop.addEventListener("click", async () => {
  if (player.playing) {
    player.stop();
  } else {
    buttonStartStop.disabled = true;
    try {
      await player.start();
    } catch (error) {
      console.error("Unable to start audio", error);
      const item = document.createElement("li");
      item.textContent = "The drum sounds didn't load. Press Start to try again.";
      problemList.replaceChildren(item);
    }
    buttonStartStop.disabled = false;
  }
  buttonStartStop.textContent = player.playing ? "Stop" : "Start";
  paint();
});
