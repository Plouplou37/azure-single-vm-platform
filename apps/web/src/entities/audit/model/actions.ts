// How the audit trail's actions read in French. An action missing here shows as its code.
export const ACTION_LABEL: Record<string, string> = {
  "auth.sign_in": "Connexion",
  "auth.sign_in_failed": "Connexion refusée",
  "auth.code_failed": "Code incorrect",
  "auth.sign_out": "Déconnexion",
  "user.created": "Compte créé",
  "user.admin_invited_from_server": "Administrateur invité depuis le serveur",
  "user.activation_restarted": "Nouveau lien d'activation",
  "user.activated": "Compte activé",
  "user.renamed": "Nom modifié",
  "user.organisation_changed": "Organisation modifiée",
  "user.org_admin_granted": "Nommé responsable de son organisation",
  "user.org_admin_removed": "N'est plus responsable de son organisation",
  "user.publish_granted": "Autorisé à publier",
  "user.publish_removed": "N'est plus autorisé à publier",
  "user.newsletter_subscribed": "Réabonné aux e-mails des publications",
  "user.newsletter_unsubscribed": "Désabonné des e-mails des publications",
  "user.request_emails_subscribed": "Réabonné aux e-mails des conseils",
  "user.request_emails_unsubscribed": "Désabonné des e-mails des conseils",
  "user.deactivated": "Compte désactivé",
  "user.reactivated": "Compte réactivé",
  "user.password_reset_requested": "Mot de passe oublié demandé",
  "user.password_reset": "Mot de passe changé",
  "organisation.created": "Organisation créée",
  "organisation.updated": "Organisation modifiée",
  "organisation.deactivated": "Organisation désactivée",
  "organisation.reactivated": "Organisation réactivée",
  "fund.created": "Fonds créé",
  "fund.updated": "Fonds modifié",
  "fund.profile_updated": "Fiche du fonds modifiée",
  "fund.share_class_added": "Part du fonds ajoutée",
  "fund.share_class_updated": "Part du fonds modifiée",
  "fund.contact_added": "Contact du fonds ajouté",
  "fund.contact_updated": "Contact du fonds modifié",
  "fund.contact_removed": "Contact du fonds supprimé",
  "fund.access_granted": "Accès au fonds ajouté",
  "fund.access_changed": "Accès au fonds modifié",
  "fund.access_removed": "Accès au fonds retiré",
  "fund.access_ended": "Accès au fonds clos",
  "fund.organisation_linked": "Organisation reliée au fonds",
  "fund.organisation_unlinked": "Organisation retirée du fonds",
  "fund.follower_added": "Suit le fonds",
  "fund.follower_removed": "Ne suit plus le fonds",
  "fund.leads_changed": "Gérants principaux modifiés",
  "range.created": "Gamme créée",
  "range.updated": "Gamme renommée",
  "range.deleted": "Gamme supprimée",
  "range.organisation_linked": "Organisation reliée à la gamme",
  "range.organisation_unlinked": "Organisation retirée de la gamme",
  "range.follower_added": "Suit la gamme",
  "range.follower_removed": "Ne suit plus la gamme",
  "range.leads_changed": "Gérants principaux de la gamme modifiés",
  "access.denied": "Accès refusé",
  "auditor.viewed": "Page consultée par un auditeur",
  "audit.exported": "Journal exporté",
  "request.created": "Conseil envoyé",
  "request.draft_saved": "Brouillon de conseil enregistré",
  "request.draft_deleted": "Brouillon de conseil supprimé",
  "request.note_added": "Note interne ajoutée",
  "request.reopened": "Conseil rouvert",
  "request.amended": "Conseil modifié (nouvelle version)",
  "request.viewed": "Conseil consulté",
  "request.message_added": "Message ajouté",
  "request.taken": "Conseil pris en charge",
  "request.status_changed": "Statut du conseil modifié",
  "request.close_proposed": "Clôture proposée",
  "request.close_contested": "Clôture contestée",
  "request.closed": "Conseil clôturé",
  "document.uploaded": "Document déposé",
  "document.blocked": "Document refusé par l'antivirus",
  "document.downloaded": "Document téléchargé",
  "document.previewed": "Document consulté en aperçu",
  "document.purged": "Document jamais envoyé supprimé",
  "official_document.published": "Document officiel publié",
  "official_document.updated": "Document officiel modifié",
  "official_document.replaced": "Document officiel remplacé",
  "official_document.archived": "Document officiel retiré",
  "document_category.created": "Catégorie de documents créée",
  "document_category.updated": "Catégorie de documents modifiée",
  "document_category.moved": "Catégorie de documents déplacée",
  "publication.created": "Publication rédigée",
  "publication.updated": "Brouillon modifié",
  "publication.deleted": "Brouillon supprimé",
  "publication.published": "Publication publiée",
  "publication.withdrawn": "Publication retirée",
  "publication.viewed": "Publication consultée",
  "feedback.sent": "Avis envoyé",
  "feedback.handled": "Avis marqué traité",
  "feedback.reopened": "Avis rouvert",
};

export const ACTION_GROUPS: [prefix: string, label: string][] = [
  ["auth.", "Connexions"],
  ["user.", "Comptes"],
  ["organisation.", "Organisations"],
  ["range.", "Gammes et accès"],
  ["fund.", "Fonds"],
  ["request.", "Conseils"],
  ["publication.", "Publications"],
  ["document.", "Documents"],
  ["official_document.", "Documents officiels"],
  ["document_category.", "Catégories de documents"],
  ["feedback.", "Avis des utilisateurs"],
  ["access.", "Accès refusés"],
  ["auditor.", "Consultations des auditeurs"],
  ["audit.", "Exports du journal"],
];

// The result of each entry: done, or why it did not happen
export type Outcome = "ok" | "denied" | "blocked" | "failed";
export const OUTCOME: Record<Outcome, { label: string; tone: "success" | "warning" | "error" | "neutral" }> = {
  ok: { label: "Fait", tone: "success" },
  denied: { label: "Refusé", tone: "error" },
  blocked: { label: "Bloqué", tone: "error" },
  failed: { label: "Échec", tone: "warning" },
};

// The role of the person when they acted
export const ROLE_LABEL: Record<string, string> = {
  admin: "Administrateur",
  auditor: "Auditeur",
  org_admin: "Responsable de son organisation",
  user: "Utilisateur",
};

export const actionLabel = (action: string) => (Object.hasOwn(ACTION_LABEL, action) ? ACTION_LABEL[action]! : action);

// The detail column, short: "avant → après" when the entry has both, otherwise key: value pairs
export function describeDetail(detail: unknown): string {
  if (detail == null || typeof detail !== "object") return "";
  const text = (v: unknown): string => (v == null ? "—" : typeof v === "object" ? JSON.stringify(v) : String(v));
  const d = detail as Record<string, unknown>;
  const changes = "before" in d && "after" in d ? `${text(d.before)} → ${text(d.after)}` : "";
  const rest = Object.entries(d)
    .filter(([key]) => key !== "before" && key !== "after")
    .map(([key, value]) => `${key}: ${text(value)}`);
  return [...rest, changes].filter(Boolean).join(" · ");
}
