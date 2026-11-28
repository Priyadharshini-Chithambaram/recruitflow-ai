// Timezone helpers (no dependency on server-only so seed scripts and tests can use them).
export const DEFAULT_TZ = "Asia/Kolkata";

/** Offset in minutes of `tz` at the given UTC instant (e.g. +330 for Asia/Kolkata). */
export function tzOffsetMinutes(at: Date, tz: string): number {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(at);
  const v = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(v("year"), v("month") - 1, v("day"), v("hour"), v("minute"), v("second"));
  return Math.round((asUtc - at.getTime()) / 60000);
}

/** Wall-clock date ("YYYY-MM-DD") + time ("HH:mm") in `tz` → UTC instant. DST-safe. */
export function zonedToUtc(date: string, time: string, tz: string = DEFAULT_TZ): Date {
  const guess = new Date(`${date}T${time}:00Z`);
  const off1 = tzOffsetMinutes(guess, tz);
  const first = new Date(guess.getTime() - off1 * 60000);
  const off2 = tzOffsetMinutes(first, tz);
  return off1 === off2 ? first : new Date(guess.getTime() - off2 * 60000);
}

/** UTC instant → wall-clock { date, time } in `tz`. */
export function utcToZoned(at: Date, tz: string = DEFAULT_TZ): { date: string; time: string } {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(at);
  const v = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return { date: `${v("year")}-${v("month")}-${v("day")}`, time: `${v("hour")}:${v("minute")}` };
}
