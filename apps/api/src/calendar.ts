// Business days in Paris: weekdays that are not French public holidays (metropolitan France).
// Used to count how long a request has been waiting (reminders after 5 and 10 business days).
// Days are written YYYY-MM-DD, as Paris calendar days (see parisToday in access.ts).

// The Paris calendar day of an instant
const parisDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" });
export const parisDate = (instant: Date): string => parisDay.format(instant);

// "2026-11-09" + n days
export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// Easter Sunday (anonymous Gregorian algorithm)
function easter(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function frenchHolidays(year: number): string[] {
  const e = easter(year);
  return [
    `${year}-01-01`,
    addDays(e, 1), // Easter Monday
    `${year}-05-01`,
    `${year}-05-08`,
    addDays(e, 39), // Ascension
    addDays(e, 50), // Whit Monday
    `${year}-07-14`,
    `${year}-08-15`,
    `${year}-11-01`,
    `${year}-11-11`,
    `${year}-12-25`,
  ];
}

export function isBusinessDay(day: string): boolean {
  const weekday = new Date(`${day}T12:00:00Z`).getUTCDay();
  if (weekday === 0 || weekday === 6) return false;
  return !frenchHolidays(Number(day.slice(0, 4))).includes(day);
}

// Business days after `from`, up to and including `to`: something done on a Monday is 5 business
// days old the next Monday
export function businessDaysBetween(from: string, to: string): number {
  let count = 0;
  for (let d = addDays(from, 1); d <= to && count <= 366; d = addDays(d, 1)) {
    if (isBusinessDay(d)) count++;
  }
  return count;
}
