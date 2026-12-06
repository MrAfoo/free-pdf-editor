import type { TextColorRange } from "@/types/pdf";

export function applyTextColorRange(
  ranges: readonly TextColorRange[],
  update: TextColorRange
): TextColorRange[] {
  const { start, end } = update;
  const retained = ranges.flatMap((range) => {
    if (range.end <= start || range.start >= end) return [range];
    const pieces: TextColorRange[] = [];
    if (range.start < start) pieces.push({ ...range, end: start });
    if (range.end > end) pieces.push({ ...range, start: end });
    return pieces;
  });

  const merged: TextColorRange[] = [];
  for (const range of [...retained, update].sort((a, b) => a.start - b.start)) {
    const previous = merged.at(-1);
    if (previous?.end === range.start && previous.color === range.color) {
      previous.end = range.end;
    } else {
      merged.push({ ...range });
    }
  }
  return merged;
}

export function adjustTextColorRanges(
  ranges: readonly TextColorRange[],
  before: string,
  after: string
): TextColorRange[] {
  let prefix = 0;
  while (prefix < before.length && prefix < after.length && before[prefix] === after[prefix]) {
    prefix++;
  }
  let oldEnd = before.length;
  let newEnd = after.length;
  while (oldEnd > prefix && newEnd > prefix && before[oldEnd - 1] === after[newEnd - 1]) {
    oldEnd--;
    newEnd--;
  }

  const shift = newEnd - oldEnd;
  return ranges.flatMap((range) => {
    const unchanged: TextColorRange[] = [];
    if (range.start < prefix) {
      unchanged.push({ ...range, end: Math.min(range.end, prefix) });
    }
    if (range.end > oldEnd) {
      unchanged.push({
        ...range,
        start: Math.max(range.start, oldEnd) + shift,
        end: range.end + shift,
      });
    }
    return unchanged;
  });
}
