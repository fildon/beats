import { describe, expect, it } from "vitest";
import { Timeline } from "./timeline";

/** Plan in small uneven stretches, as a real timer would */
const plan = (timeline: Timeline, from: number, to: number) => {
  const steps: { stepCount: number; time: number }[] = [];
  for (let t = from, i = 0; t < to; i++) {
    t = Math.min(to, t + 0.02 + (i % 3) * 0.007);
    steps.push(...timeline.planUntil(t));
  }
  return steps;
};

describe("Timeline", () => {
  it.each([40, 80, 97, 133, 200])("spaces 16th notes evenly at %i BPM", (bpm) => {
    const gap = 60 / bpm / 4;
    const steps = plan(new Timeline(5, bpm), 5, 5 + gap * 63.5);
    expect(steps.map((s) => s.stepCount)).toEqual([...Array(64).keys()]);
    steps.forEach(({ time }, i) => expect(time).toBeCloseTo(5 + i * gap, 9));
  });

  it("keeps its place when the tempo changes", () => {
    const timeline = new Timeline(0, 60); // a step every 0.25 seconds
    const before = plan(timeline, 0, 0.6);
    timeline.setBpm(120); // 0.6 of a step is left, now taking 0.075 seconds
    const after = plan(timeline, 0.6, 1);
    expect(before.map((s) => s.stepCount)).toEqual([0, 1, 2]);
    expect(after.map((s) => s.stepCount)).toEqual([3, 4, 5]);
    [0.675, 0.8, 0.925].forEach((time, i) =>
      expect(after[i]!.time).toBeCloseTo(time, 9),
    );
  });

  it("reports a position that agrees with the planned steps", () => {
    const timeline = new Timeline(2, 90);
    const steps = plan(timeline, 2, 2.5);
    timeline.setBpm(150);
    steps.push(...plan(timeline, 2.5, 2.9));
    for (const { stepCount, time } of steps)
      expect(timeline.at(time)).toBeCloseTo(stepCount, 9);
  });

  it("has no position before the start", () => {
    expect(new Timeline(3, 60).at(2.9)).toBeNull();
  });
});
