export const WRAPPED_TIME_ZONE = "America/Denver";
export const FIRST_WRAPPED_YEAR = 2026;

// December is always Mountain Standard Time (UTC-7) — DST ends in early
// November — so every season boundary here can use a fixed offset.
function decemberMidnightDenver(year: number, day: number): Date {
  return new Date(Date.UTC(year, 11, day, 7));
}

// A season normally ends at the start of December 1 (so it covers Dec 1 of
// the year before through Nov 30). Wrapped launched mid-December 2026, so
// that first season instead runs through Dec 10, 2026.
const SEASON_END_OVERRIDES: Record<number, Date> = {
  2026: decemberMidnightDenver(2026, 11),
};

export function wrappedSeasonEnd(year: number): Date {
  return SEASON_END_OVERRIDES[year] ?? decemberMidnightDenver(year, 1);
}

// Each season starts exactly where the previous one ended, so a game can
// never land in two seasons — even across the 2026 override.
export function wrappedSeasonStart(year: number): Date | null {
  return year <= FIRST_WRAPPED_YEAR ? null : wrappedSeasonEnd(year - 1);
}

export function isInWrappedSeason(playedAt: Date, year: number): boolean {
  const start = wrappedSeasonStart(year);
  if (start && playedAt < start) return false;
  return playedAt < wrappedSeasonEnd(year);
}

// Wrapped is only shown during December (Denver time).
export function currentWrappedYear(now: Date = new Date()): number | null {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: WRAPPED_TIME_ZONE,
    year: "numeric",
    month: "numeric",
  }).formatToParts(now);
  const year = Number(parts.find((p) => p.type === "year")?.value);
  const month = Number(parts.find((p) => p.type === "month")?.value);
  if (month !== 12 || year < FIRST_WRAPPED_YEAR) return null;
  return year;
}
