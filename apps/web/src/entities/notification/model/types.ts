// Notifications as GET /api/notifications returns them: one entry per request, with what is new
// on it since the person last looked, and how that reads on screen.

type Person = { id: number; name: string; email: string };

export type NotificationEntry = {
  lastId: number; // for the next page
  request: { id: number; subject: string };
  fund: { id: number; name: string };
  unread: number;
  news: Partial<Record<string, number>>; // unread, by event type
  latest: { type: string; detail: Record<string, unknown> | null; createdAt: string; author: Person | null };
};

const STATUS_TEXT: Record<string, string> = {
  new: "Envoyé",
  in_progress: "En analyse",
  waiting_adviser: "Attente conseiller",
  closing: "Clôture à valider",
  closed: "Clôturé",
};

const plural = (n: number, one: string, many: string) => (n > 1 ? `${n} ${many}` : one);

// One event in words: "Anne a répondu"
export function describeEvent(e: NotificationEntry["latest"]): string {
  const who = e.author ? e.author.name || e.author.email : "Quelqu'un";
  switch (e.type) {
    case "request.created":
      return `${who} a envoyé un conseil`;
    case "request.message_added":
      return `${who} a répondu`;
    case "request.taken":
      return `${who} a pris en charge le conseil`;
    case "request.status_changed": {
      const to = String(e.detail?.to ?? "");
      return `${who} a passé le conseil en « ${STATUS_TEXT[to] ?? to} »`;
    }
    case "request.close_proposed":
      return `${who} propose de clôturer le conseil : à valider`;
    case "request.close_contested":
      return `${who} a contesté la clôture`;
    case "request.closed":
      // Validated by an adviser (proposed before), or closed by a manager before the validation existed
      return e.detail?.from === "closing" ? `${who} a validé la clôture` : `${who} a clôturé le conseil`;
    case "request.note_added":
      return `${who} a ajouté une note interne`;
    case "request.reopened":
      return `${who} a rouvert le conseil`;
    case "request.amended":
      return `${who} a modifié le conseil`;
    case "request.reminder":
      return `Relance : ${Number(e.detail?.days) || 5} jours ouvrés sans nouvelle activité`;
    default:
      return "Nouvelle activité";
  }
}

// What an entry says: a single unread event in words ("Anne a répondu"); several, summed up
// ("5 nouvelles réponses · prise en charge"); nothing unread, the latest event
export function describeEntry(n: NotificationEntry): { text: string; href: string } {
  const href = `/conseils/${n.request.id}`;
  if (n.unread <= 1) return { text: describeEvent(n.latest), href };
  const count = (type: string) => n.news[type] ?? 0;
  const parts = [
    count("request.created") ? "nouveau conseil" : "",
    count("request.note_added") ? plural(count("request.note_added"), "note interne", "notes internes") : "",
    count("request.reopened") ? "rouvert" : "",
    count("request.amended") > 1 ? `modifié ${count("request.amended")} fois` : count("request.amended") ? "modifié" : "",
    count("request.message_added") ? plural(count("request.message_added"), "nouvelle réponse", "nouvelles réponses") : "",
    count("request.taken") ? "prise en charge" : "",
    count("request.status_changed") ? "statut modifié" : "",
    count("request.close_proposed") ? "clôture à valider" : "",
    count("request.close_contested") ? "clôture contestée" : "",
    count("request.closed") ? "clôturée" : "",
    count("request.reminder") ? "relance" : "",
  ].filter(Boolean);
  const text = parts.join(" · ");
  return { text: text.charAt(0).toUpperCase() + text.slice(1), href };
}
