// A publication as the API returns it, and how its codes read in French.
// A publication: information the managers allowed to publish send one way to the advisers they
// target (everyone, an organisation, some funds). Fixed once published: a correction is a new one.
import type { PillTone } from "@/shared/ui";

export type Category =
  | "investment_letter"
  | "market_summary"
  | "management_comment"
  | "convictions"
  | "regulatory"
  | "fund_news"
  | "note";
export type PublicationStatus = "draft" | "published" | "withdrawn";
export type TargetKind = "all" | "organisation" | "funds";
export type EmailStatus = "pending" | "sent" | "opted_out" | "failed" | "skipped";

export type Person = { id: number; name: string; email: string };
export type Link = { id: number; title: string; publishedAt: string | null };
// Same shape as the document entity's Attachment (entities do not import each other)
export type PublicationDocument = { id: number; name: string; contentType: string; size: number };
// A targeted fund, with the name of its range (null: a fund in no range)
export type TargetFund = { id: number; name: string; range?: string | null };

export type PublicationSummary = {
  id: number;
  category: Category;
  title: string;
  summary: string;
  target: TargetKind;
  organisation: { id: number; name: string } | null;
  funds: TargetFund[]; // the targeted funds the reader may see
  status: PublicationStatus;
  sendEmail: boolean;
  correctsId: number | null;
  corrected: boolean;
  author: Person;
  createdAt: string;
  updatedAt: string;
  publishedAt: string | null;
  withdrawnAt: string | null;
  read: boolean | null; // null: readings not tracked for this person (author, administrators)
  photos?: PublicationDocument[]; // its images, in the feed (not in the publisher's list)
};

export type ManagedPublication = PublicationSummary & { recipients: number | null; readers: number };

export type PublicationActions = { edit: boolean; delete: boolean; publish: boolean; withdraw: boolean; correct: boolean };

export type PublicationStats = {
  recipients: number;
  readers: number;
  lateReaders: number;
  emails: Record<"pending" | "sent" | "optedOut" | "failed" | "skipped", number>;
};

export type PublicationDetail = PublicationSummary & {
  html: string | null;
  documents: PublicationDocument[];
  corrects: Link | null;
  corrections: Link[];
  withdrawnBy: Person | null;
  withdrawReason: string | null;
  recipients: number | null;
  actions: PublicationActions;
  stats: PublicationStats | null;
};

export type Reader = {
  id: number;
  name: string;
  email: string;
  organisation: string | null;
  atPublication: boolean;
  readAt: string | null;
  emailStatus: EmailStatus | null;
};

export const CATEGORY_LABEL: Record<Category, string> = {
  investment_letter: "Lettre d'investissement",
  market_summary: "Résumé marchés",
  management_comment: "Commentaire de gestion",
  convictions: "Convictions / éclairages",
  regulatory: "Information réglementaire",
  fund_news: "Actualité fonds",
  note: "Note ponctuelle",
};

export const STATUS: Record<PublicationStatus, { label: string; tone: PillTone }> = {
  draft: { label: "Brouillon", tone: "neutral" },
  published: { label: "Publiée", tone: "success" },
  withdrawn: { label: "Retirée", tone: "error" },
};

export const TARGET_LABEL: Record<TargetKind, string> = {
  all: "Tous",
  organisation: "Une organisation",
  funds: "Certaines gammes",
};

export const EMAIL_STATUS_LABEL: Record<EmailStatus, string> = {
  pending: "E-mail en attente",
  sent: "E-mail envoyé",
  opted_out: "Désinscrit des e-mails",
  failed: "E-mail en échec",
  skipped: "E-mail non envoyé",
};

export const personName = (p: Person | null | undefined) => (p ? p.name || p.email : "—");

// Who it is for, in a few words: "Tous", "Cabinet Martin", "Gamme Horizon" (by range: access is
// given by range), the name of a fund in no range as it is
export function audienceText(p: Pick<PublicationSummary, "target" | "organisation" | "funds">): string {
  if (p.target === "all") return "Tous";
  if (p.target === "organisation") return p.organisation?.name ?? TARGET_LABEL.organisation;
  if (p.funds.length === 0) return TARGET_LABEL.funds;
  const ranges = [...new Set(p.funds.filter((f) => f.range).map((f) => f.range!))];
  const alone = p.funds.filter((f) => !f.range).map((f) => f.name);
  const named = ranges.length ? [`${ranges.length > 1 ? "Gammes" : "Gamme"} ${ranges.join(", ")}`] : [];
  return [...named, ...alone].join(", ");
}

// "12 lectures sur 40 (30 %)"
export function readingText(readers: number, recipients: number): string {
  if (recipients === 0) return "Aucun destinataire";
  const percent = Math.round((readers / recipients) * 100);
  return `${readers} lecture${readers > 1 ? "s" : ""} sur ${recipients} (${percent} %)`;
}
