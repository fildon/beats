"use strict";
(() => {
  // audio/hihat.mp3
  var hihat_default = "./hihat-LGNLSE6T.mp3";

  // audio/kick.mp3
  var kick_default = "./kick-QQS2AU4H.mp3";

  // audio/snare.mp3
  var snare_default = "./snare-EPYO426O.mp3";

  // audio/tom1.mp3
  var tom1_default = "./tom1-Z2CZQZQV.mp3";

  // audio/tom2.mp3
  var tom2_default = "./tom2-FUW7JDRU.mp3";

  // audio/tom3.mp3
  var tom3_default = "./tom3-EZX26TG3.mp3";

  // src/tabParsing.ts
  var parseLine = (tabLine) => {
    const firstSeparatorIndex = tabLine.indexOf("|");
    if (firstSeparatorIndex === -1) return null;
    const instrument = tabLine.slice(0, firstSeparatorIndex).trim();
    const rawPattern = tabLine.slice(firstSeparatorIndex + 1);
    const pattern = rawPattern.replace(/\|+\s*$/, "").replace(/\s+$/, "");
    return instrument && pattern ? { instrument, pattern } : null;
  };
  var DRUMS = ["HH", "S", "B", "T1", "T2", "T3"];
  var toDrum = (instrument) => {
    const name = instrument.toUpperCase();
    if (name === "BD") return "B";
    return DRUMS.find((drum) => drum === name) ?? null;
  };
  var parseTab = (tab) => {
    const tracks = [];
    const problems = [];
    tab.split(/\r\n|\r|\n/).forEach((text, lineIndex) => {
      const line = parseLine(text);
      if (!line) return;
      const drum = toDrum(line.instrument);
      if (!drum) {
        problems.push({ lineIndex, instrument: line.instrument });
        return;
      }
      const patternStart = text.indexOf("|") + 1;
      const steps = [...line.pattern].flatMap(
        (symbol, i) => symbol === "|" ? [] : [{ isHit: symbol === "x" || symbol === "o", column: patternStart + i }]
      );
      if (steps.length > 0) tracks.push({ drum, lineIndex, steps });
    });
    return { tracks, problems };
  };
  var stepAt = (track, stepCount) => track.steps[stepCount % track.steps.length];

  // src/timeline.ts
  var STEPS_PER_BEAT = 4;
  var toStepsPerSecond = (bpm) => bpm * STEPS_PER_BEAT / 60;
  var Timeline = class {
    /** The start, then every horizon since, oldest first */
    points;
    rates;
    constructor(startTime, bpm) {
      this.points = [{ time: startTime, position: 0 }];
      this.rates = [toStepsPerSecond(bpm)];
    }
    setBpm(bpm) {
      this.rates[this.rates.length - 1] = toStepsPerSecond(bpm);
    }
    /** Move the horizon to `time`, returning the steps passed over on the way */
    planUntil(time) {
      const from = this.points.at(-1);
      const rate = this.rates.at(-1);
      if (time <= from.time) return [];
      const position = from.position + (time - from.time) * rate;
      const steps = [];
      for (let i = Math.ceil(from.position); i < Math.ceil(position); i++)
        steps.push({ stepCount: i, time: from.time + (i - from.position) / rate });
      this.points.push({ time, position });
      this.rates.push(rate);
      return steps;
    }
    /** The position at a moment up to the horizon, or null before the start */
    at(time) {
      while (this.points.length > 1 && this.points[1].time < time - 1) {
        this.points.shift();
        this.rates.shift();
      }
      const index = this.points.findLastIndex((point2) => point2.time <= time);
      if (index === -1) return null;
      const point = this.points[index];
      return point.position + (time - point.time) * this.rates[index];
    }
  };

  // src/player.ts
  var SAMPLE_URLS = {
    HH: hihat_default,
    S: snare_default,
    B: kick_default,
    T1: tom1_default,
    T2: tom2_default,
    T3: tom3_default
  };
  var PLAN_INTERVAL = 25;
  var planAhead = () => document.hidden ? 1.5 : 0.2;
  var loadSamples = async () => {
    const decoder = new OfflineAudioContext(1, 1, 44100);
    const entries = Object.entries(SAMPLE_URLS);
    return new Map(
      await Promise.all(
        entries.map(async ([drum, url]) => {
          const response = await fetch(url);
          if (!response.ok) throw new Error(`Could not load ${url}`);
          const buffer = await decoder.decodeAudioData(await response.arrayBuffer());
          return [drum, buffer];
        })
      )
    );
  };
  var Player = class {
    tracks = [];
    bpm = 80;
    volume = 1;
    samples;
    audio;
    session;
    constructor() {
      void this.load().catch(() => {
      });
      document.addEventListener("visibilitychange", () => {
        if (this.session && !document.hidden) void this.audio?.context.resume();
        this.plan();
      });
    }
    get playing() {
      return this.session !== void 0;
    }
    setBpm(bpm) {
      this.bpm = bpm;
      this.session?.timeline.setBpm(bpm);
    }
    setVolume(decibels) {
      this.volume = decibels === -Infinity ? 0 : 10 ** (decibels / 20);
      if (!this.audio) return;
      const { context, master } = this.audio;
      master.gain.setTargetAtTime(this.volume, context.currentTime, 0.01);
    }
    async start() {
      if (!this.audio) {
        const context2 = new AudioContext();
        const master2 = context2.createGain();
        master2.gain.value = this.volume;
        master2.connect(context2.destination);
        this.audio = { context: context2, master: master2 };
      }
      const { context, master } = this.audio;
      void context.resume();
      const samples = await this.load();
      if (this.session) return;
      const output = context.createGain();
      output.connect(master);
      this.session = {
        timeline: new Timeline(context.currentTime + 0.05, this.bpm),
        output,
        samples,
        timer: window.setInterval(() => this.plan(), PLAN_INTERVAL)
      };
      this.plan();
    }
    stop() {
      if (!this.session) return;
      clearInterval(this.session.timer);
      this.session.output.disconnect();
      this.session = void 0;
    }
    /** The step being heard right now, or null when nothing is */
    currentStep() {
      if (!this.session || !this.audio) return null;
      const { context } = this.audio;
      const position = this.session.timeline.at(
        context.currentTime - (context.outputLatency || 0)
      );
      return position === null ? null : Math.floor(position);
    }
    load() {
      this.samples ??= loadSamples().catch((error) => {
        this.samples = void 0;
        throw error;
      });
      return this.samples;
    }
    plan() {
      if (!this.session || !this.audio) return;
      const { context } = this.audio;
      const { timeline, output, samples } = this.session;
      for (const { stepCount, time } of timeline.planUntil(
        context.currentTime + planAhead()
      )) {
        if (time < context.currentTime) continue;
        for (const track of this.tracks) {
          if (!stepAt(track, stepCount).isHit) continue;
          const source = context.createBufferSource();
          source.buffer = samples.get(track.drum);
          source.connect(output);
          source.start(time);
        }
      }
    }
  };

  // src/index.ts
  var editor = document.querySelector("#drum-tab");
  var highlights = document.querySelector("#highlights");
  var problemList = document.querySelector("#problems");
  var buttonReset = document.querySelector("#button-reset");
  var buttonStartStop = document.querySelector("#button-start-stop");
  var bpmDisplay = document.querySelector("#bpm-display");
  var rangeBPM = document.querySelector("#bpm");
  var volumeInput = document.querySelector("#volume");
  var DEFAULT_TAB_INPUT = `HH|x-x-x-x-x-x-x-x-||
 S|----o-------o---||
 B|o-----o---o-----||
   1 + 2 + 3 + 4 +`;
  var DEFAULT_BPM = 80;
  var player = new Player();
  var urlTimer;
  var updateUrl = () => {
    clearTimeout(urlTimer);
    urlTimer = window.setTimeout(() => {
      const sequence = encodeURIComponent(editor.value);
      history.replaceState(
        null,
        "",
        `${window.location.pathname}?sequence=${sequence}&bpm=${rangeBPM.value}`
      );
    }, 200);
  };
  var createHighlight = (className, line, column) => {
    const element = document.createElement("span");
    element.className = className;
    element.style.setProperty("--line", `${line}`);
    element.style.setProperty("--column", `${column}`);
    return element;
  };
  var cursors = [];
  var paintedStep = null;
  var nextFrame = 0;
  var paint = () => {
    cancelAnimationFrame(nextFrame);
    const step = player.currentStep();
    if (step !== paintedStep) {
      paintedStep = step;
      player.tracks.forEach((track, i) => {
        const cursor = cursors[i];
        cursor.hidden = step === null;
        if (step === null) return;
        const { column, isHit } = stepAt(track, step);
        cursor.style.setProperty("--column", `${column}`);
        cursor.classList.toggle("hit", isHit);
      });
    }
    if (player.playing) nextFrame = requestAnimationFrame(paint);
  };
  var readTab = () => {
    const { tracks, problems } = parseTab(editor.value);
    player.tracks = tracks;
    cursors = tracks.map(({ lineIndex }) => createHighlight("cursor", lineIndex, 0));
    cursors.forEach((cursor) => cursor.hidden = true);
    highlights.replaceChildren(
      ...cursors,
      ...problems.map(({ lineIndex, instrument }) => {
        const text = editor.value.split("\n")[lineIndex] ?? "";
        const mark = createHighlight("problem", lineIndex, text.indexOf(instrument));
        mark.style.setProperty("--length", `${instrument.length}`);
        return mark;
      })
    );
    problemList.replaceChildren(
      ...problems.map(({ lineIndex, instrument }) => {
        const item = document.createElement("li");
        item.textContent = `Line ${lineIndex + 1} won't play: there's no drum called \u201C${instrument}\u201D. Try ${DRUMS.join(", ")}.`;
        return item;
      })
    );
    paintedStep = null;
    updateUrl();
  };
  var readBpm = () => {
    bpmDisplay.value = rangeBPM.value;
    player.setBpm(rangeBPM.valueAsNumber);
    updateUrl();
  };
  var extractBpm = (urlBpm) => {
    const bpmValue = parseInt(urlBpm ?? "");
    return isNaN(bpmValue) || bpmValue < 40 || bpmValue > 200 ? DEFAULT_BPM : bpmValue;
  };
  var query = new URLSearchParams(window.location.search);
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
  var readVolume = () => {
    const { min, value } = volumeInput;
    player.setVolume(value === min ? -Infinity : volumeInput.valueAsNumber);
  };
  volumeInput.addEventListener("input", readVolume);
  readVolume();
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
})();
