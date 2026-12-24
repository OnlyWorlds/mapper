// Which dates of a map to measure for the room its words take: any whole date of its line can be chosen, so it is
// not enough to look at its marks. Pure.
import { absoluteYear, approxYearLength, resolveEraDomains, yearLength, yearStartStep, type CalendarConfig } from '@onlyworlds/sdk/calendar';

/** The most days of one year looked at; a longer year is looked at in steps, and a line of no more dates than this whole. */
const DAYS = 800;

/**
 * Dates among which the longest in words is: the marks, both ends and, in a calendar, every day of the years at
 * the ends and of the first and last years of each era the line passes, and of the years beside them. A year's names come round every year, and
 * its number is longest at an end of the line or of an era.
 */
export function datesToMeasure(calendar: CalendarConfig | null, marks: readonly number[], range: { min: number; max: number }): number[] {
  const out = new Set([range.min, range.max, ...marks]);
  if (!calendar) return [...out];
  const add = (from: number, to: number) => {
    const [a, b] = [Math.max(from, range.min), Math.min(to, range.max)];
    const step = Math.max(1, Math.ceil((b - a) / DAYS));
    for (let d = a; d <= b; d += step) out.add(d);
  };
  if (range.max - range.min <= DAYS) add(range.min, range.max);
  else {
    const year = (d: number) => {
      const y = absoluteYear(calendar, d);
      const from = yearStartStep(calendar, y);
      add(from, from + yearLength(calendar, y) - 1);
    };
    const eras = resolveEraDomains(calendar.eras ?? []).flatMap((e) => [e.lo, e.hi - 1]).filter((d) => d > range.min && d < range.max);
    const long = approxYearLength(calendar);
    // The year beside each too: the line may pass no more of the one at its end than a day.
    for (const d of [range.min, range.max, ...eras]) for (const near of long === null ? [0] : [-long, 0, long]) {
      const at = Math.max(range.min, Math.min(range.max, d + near));
      if (long === null) out.add(at);
      else year(at);
    }
  }
  return [...out];
}
