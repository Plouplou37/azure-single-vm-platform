// The day a publication went out, in Paris: "10 novembre 2026"
export const frenchDate = (iso: string | null | undefined, empty = "—") =>
  iso ? new Date(iso).toLocaleDateString("fr-FR", { timeZone: "Europe/Paris", day: "numeric", month: "long", year: "numeric" }) : empty;
