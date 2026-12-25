export type InstrumentLine = { instrument: string; pattern: string };

export const parseLine = (tabLine: string): InstrumentLine | null => {
  // Only split on the first '|' so internal bar separators remain part of the pattern.
  const firstSeparatorIndex = tabLine.indexOf("|");
  if (firstSeparatorIndex === -1) return null;

  const instrument = tabLine.slice(0, firstSeparatorIndex).trim();
  const rawPattern = tabLine.slice(firstSeparatorIndex + 1);

  // Preserve internal spacing (timing), but trim only trailing delimiters/padding.
  const pattern = rawPattern.replace(/\|+\s*$/, "").replace(/\s+$/, "");

  return instrument && pattern ? { instrument, pattern } : null;
};

export const parseTabToInstrumentLines = (tab: string): InstrumentLine[] => {
  // Standardize newlines just in case.
  const normalizedTab = tab.replace(/(\r\n)|\r|\n/g, "\n");
  const tabLines = normalizedTab.split(/\n/g);
  return tabLines
    .map(parseLine)
    .filter((line): line is InstrumentLine => line !== null);
};

// Internal '|' separators are visual only and do not consume rhythmic steps.
export const toPlayableSymbols = (pattern: string): string[] =>
  pattern.split("").filter((symbol) => symbol !== "|");

export const DRUMS = ["HH", "S", "B", "T1", "T2", "T3"] as const;
export type Drum = (typeof DRUMS)[number];

const toDrum = (instrument: string): Drum | null => {
  const name = instrument.toUpperCase();
  // Tabs commonly use either name for the bass drum
  if (name === "BD") return "B";
  return DRUMS.find((drum) => drum === name) ?? null;
};

/** One character of a pattern, lasting a 16th note */
export type Step = { isHit: boolean; column: number };

/** A line that can be played, and where it sits in the text */
export type Track = { drum: Drum; lineIndex: number; steps: Step[] };

/** A line that looks like it should play, but can't */
export type Problem = { lineIndex: number; instrument: string };

export const parseTab = (
  tab: string,
): { tracks: Track[]; problems: Problem[] } => {
  const tracks: Track[] = [];
  const problems: Problem[] = [];

  tab.split(/\r\n|\r|\n/).forEach((text, lineIndex) => {
    const line = parseLine(text);
    if (!line) return;

    const drum = toDrum(line.instrument);
    if (!drum) {
      problems.push({ lineIndex, instrument: line.instrument });
      return;
    }

    const patternStart = text.indexOf("|") + 1;
    const steps = [...line.pattern].flatMap((symbol, i) =>
      symbol === "|"
        ? []
        : [{ isHit: symbol === "x" || symbol === "o", column: patternStart + i }],
    );
    if (steps.length > 0) tracks.push({ drum, lineIndex, steps });
  });

  return { tracks, problems };
};

/** Each track loops at its own length, however long the others are */
export const stepAt = (track: Track, stepCount: number): Step =>
  track.steps[stepCount % track.steps.length]!;
