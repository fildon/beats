/** Each character of a tab is a 16th note, so there are four to a beat */
const STEPS_PER_BEAT = 4;

const toStepsPerSecond = (bpm: number) => (bpm * STEPS_PER_BEAT) / 60;

/**
 * Tracks where we are in the music as the clock moves on.
 *
 * Position is measured in steps since the start.
 * Steps are planned slightly ahead of the clock, up to the "horizon".
 * A tempo change takes effect at the horizon, so it never disturbs planned steps.
 */
export class Timeline {
  /** The start, then every horizon since, oldest first */
  private points: { time: number; position: number }[];
  private rates: number[];

  constructor(startTime: number, bpm: number) {
    this.points = [{ time: startTime, position: 0 }];
    this.rates = [toStepsPerSecond(bpm)];
  }

  setBpm(bpm: number): void {
    this.rates[this.rates.length - 1] = toStepsPerSecond(bpm);
  }

  /** Move the horizon to `time`, returning the steps passed over on the way */
  planUntil(time: number): { stepCount: number; time: number }[] {
    const from = this.points.at(-1)!;
    const rate = this.rates.at(-1)!;
    if (time <= from.time) return [];
    const position = from.position + (time - from.time) * rate;

    const steps = [];
    // Counting whole steps means none are missed or repeated between calls
    for (let i = Math.ceil(from.position); i < Math.ceil(position); i++)
      steps.push({ stepCount: i, time: from.time + (i - from.position) / rate });

    this.points.push({ time, position });
    this.rates.push(rate);
    return steps;
  }

  /** The position at a moment up to the horizon, or null before the start */
  at(time: number): number | null {
    // Forget points that are too old to be asked about again
    while (this.points.length > 1 && this.points[1]!.time < time - 1) {
      this.points.shift();
      this.rates.shift();
    }
    const index = this.points.findLastIndex((point) => point.time <= time);
    if (index === -1) return null;
    const point = this.points[index]!;
    return point.position + (time - point.time) * this.rates[index]!;
  }
}
