// Dates come from the API in UTC; the screens show Paris time
export const parisTime = (iso: string | null | undefined, empty = "jamais") =>
  iso ? new Date(iso).toLocaleString("fr-FR", { timeZone: "Europe/Paris", dateStyle: "short", timeStyle: "short" }) : empty;

// The Paris day of a moment: 02/11/2026
export const parisDate = (iso: string | null | undefined, empty = "—") =>
  iso ? new Date(iso).toLocaleDateString("fr-FR", { timeZone: "Europe/Paris", day: "2-digit", month: "2-digit", year: "numeric" }) : empty;

// To the second, for logs: rows line up in a fixed-width font
export const parisStamp = (iso: string) =>
  new Date(iso).toLocaleString("fr-FR", {
    timeZone: "Europe/Paris",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });

// A calendar day from the API (YYYY-MM-DD, already a Paris day) as 31/12/2026
export const frenchDay = (day: string | null | undefined, empty = "—") => {
  const match = day ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(day) : null;
  return match ? `${match[3]}/${match[2]}/${match[1]}` : empty;
};
