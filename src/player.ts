import hihat from "../audio/hihat.mp3";
import kick from "../audio/kick.mp3";
import snare from "../audio/snare.mp3";
import tom1 from "../audio/tom1.mp3";
import tom2 from "../audio/tom2.mp3";
import tom3 from "../audio/tom3.mp3";
import { type Drum, stepAt, type Track } from "./tabParsing";
import { Timeline } from "./timeline";

const SAMPLE_URLS: Record<Drum, string> = {
  HH: hihat,
  S: snare,
  B: kick,
  T1: tom1,
  T2: tom2,
  T3: tom3,
};

/** How often to plan more steps, in milliseconds */
const PLAN_INTERVAL = 25;

/**
 * How far ahead to plan, in seconds.
 * Long enough to ride out a busy moment on a phone, short enough that edits feel instant.
 * Browsers slow timers down to about once a second in background tabs.
 */
const planAhead = () => (document.hidden ? 1.5 : 0.2);

/** Decoding this way needs no user gesture, so samples can load with the page */
const loadSamples = async (): Promise<Map<Drum, AudioBuffer>> => {
  const decoder = new OfflineAudioContext(1, 1, 44100);
  const entries = Object.entries(SAMPLE_URLS) as [Drum, string][];
  return new Map(
    await Promise.all(
      entries.map(async ([drum, url]) => {
        const response = await fetch(url);
        if (!response.ok) throw new Error(`Could not load ${url}`);
        const buffer = await decoder.decodeAudioData(await response.arrayBuffer());
        return [drum, buffer] as const;
      }),
    ),
  );
};

export class Player {
  tracks: Track[] = [];
  private bpm = 80;
  private volume = 1;
  private samples?: Promise<Map<Drum, AudioBuffer>>;
  private audio?: { context: AudioContext; master: GainNode };
  private session?: {
    timeline: Timeline;
    output: GainNode;
    samples: Map<Drum, AudioBuffer>;
    timer: number;
  };

  constructor() {
    void this.load().catch(() => {}); // Reported when starting instead
    document.addEventListener("visibilitychange", () => {
      // Android Firefox can suspend audio while the page is hidden
      if (this.session && !document.hidden) void this.audio?.context.resume();
      this.plan();
    });
  }

  get playing(): boolean {
    return this.session !== undefined;
  }

  setBpm(bpm: number): void {
    this.bpm = bpm;
    this.session?.timeline.setBpm(bpm);
  }

  setVolume(decibels: number): void {
    this.volume = decibels === -Infinity ? 0 : 10 ** (decibels / 20);
    if (!this.audio) return;
    const { context, master } = this.audio;
    // A very short glide avoids clicks
    master.gain.setTargetAtTime(this.volume, context.currentTime, 0.01);
  }

  async start(): Promise<void> {
    if (!this.audio) {
      const context = new AudioContext();
      const master = context.createGain();
      master.gain.value = this.volume;
      master.connect(context.destination);
      this.audio = { context, master };
    }
    const { context, master } = this.audio;
    // Must be called directly from the click, before waiting for anything
    void context.resume();
    const samples = await this.load();
    if (this.session) return;

    const output = context.createGain();
    output.connect(master);
    this.session = {
      timeline: new Timeline(context.currentTime + 0.05, this.bpm),
      output,
      samples,
      timer: window.setInterval(() => this.plan(), PLAN_INTERVAL),
    };
    this.plan();
  }

  stop(): void {
    if (!this.session) return;
    clearInterval(this.session.timer);
    // Also silences steps that were planned but not yet heard
    this.session.output.disconnect();
    this.session = undefined;
  }

  /** The step being heard right now, or null when nothing is */
  currentStep(): number | null {
    if (!this.session || !this.audio) return null;
    const { context } = this.audio;
    // Speakers lag behind the audio clock, noticeably so over Bluetooth
    const position = this.session.timeline.at(
      context.currentTime - (context.outputLatency || 0),
    );
    return position === null ? null : Math.floor(position);
  }

  private load(): Promise<Map<Drum, AudioBuffer>> {
    this.samples ??= loadSamples().catch((error: unknown) => {
      this.samples = undefined; // Try again next time
      throw error;
    });
    return this.samples;
  }

  private plan(): void {
    if (!this.session || !this.audio) return;
    const { context } = this.audio;
    const { timeline, output, samples } = this.session;
    for (const { stepCount, time } of timeline.planUntil(
      context.currentTime + planAhead(),
    )) {
      // Skip steps we were too late for, rather than playing them all at once
      if (time < context.currentTime) continue;
      for (const track of this.tracks) {
        if (!stepAt(track, stepCount).isHit) continue;
        const source = context.createBufferSource();
        source.buffer = samples.get(track.drum)!;
        source.connect(output);
        source.start(time);
      }
    }
  }
}
