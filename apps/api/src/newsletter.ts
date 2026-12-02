// The publication e-mail (the newsletter), and the task that sends it.
//
// When a publication goes out with "send an e-mail" ticked, each recipient gets a row with
// email_status 'pending' (routes/publications.ts). This task, run with the notifications (tasks.ts),
// handles them a batch at a time: sent, opted_out (the person unsubscribed from their account
// page), failed, or skipped (withdrawn meanwhile, account deactivated, sending not set up).
//
// The one e-mail that carries content: its title and the start of its text (600 characters at
// most), written by the author to be read. The rest of the text, its photos and its documents stay
// behind the sign-in.
import type { Db } from "./db.ts";
import type { Mail, Mailer } from "./mail.ts";
import { CATEGORIES, CATEGORY_LABEL, emailDecision, excerpt, type Category } from "./publications.ts";

const BATCH = 100;

export function newsletterMail(
  to: string,
  p: { category: string; title: string; summary: string; link: string; accountLink: string },
): Mail {
  const label = CATEGORIES.includes(p.category as Category) ? CATEGORY_LABEL[p.category as Category] : "Publication";
  return {
    to,
    subject: `Overlook : ${p.title}`,
    text: [
      "Bonjour,",
      "",
      `Nouvelle publication sur Overlook (${label}) :`,
      "",
      p.title,
      "",
      excerpt(p.summary),
      "",
      "Pour la lire, connectez-vous :",
      p.link,
      "",
      "Vous recevez cet e-mail parce que cette publication vous est destinée.",
      "Pour ne plus recevoir les e-mails des publications, décochez la case sur votre page Mon compte :",
      p.accountLink,
    ].join("\n"),
  };
}

type Pending = {
  publication_id: number;
  user_id: number;
  email: string;
  reachable: number;
  newsletter_opt_out: number;
  category: string;
  title: string;
  summary: string;
  status: string;
};

// Handles the e-mails waiting, in order; returns how many rows it handled
export async function sendNewsletters(db: Db, mailer: Mailer | null, publicUrl: string): Promise<number> {
  let handled = 0;
  for (let round = 0; round < 20; round++) {
    const rows = await db.rows<Pending>(
      `SELECT r.publication_id, r.user_id, u.email, (u.active AND (o.id IS NULL OR o.active)) AS reachable,
              u.newsletter_opt_out, p.category, p.title, p.summary, p.status
         FROM publication_recipients r
         JOIN publications p ON p.id = r.publication_id
         JOIN users u ON u.id = r.user_id
         LEFT JOIN organisations o ON o.id = u.organisation_id
        WHERE r.email_status = 'pending'
        ORDER BY r.publication_id, r.user_id
        LIMIT ${BATCH}`,
    );
    for (const r of rows) {
      const decision = emailDecision({
        published: r.status === "published",
        reachable: Boolean(Number(r.reachable)),
        optedOut: Boolean(Number(r.newsletter_opt_out)),
        canSend: mailer !== null,
      });
      let outcome: "sent" | "failed" | "opted_out" | "skipped" = decision === "send" ? "sent" : decision;
      if (decision === "send") {
        const mail = newsletterMail(r.email, {
          category: r.category,
          title: r.title,
          summary: r.summary,
          link: `${publicUrl}/publications/${r.publication_id}`,
          accountLink: `${publicUrl}/compte`,
        });
        try {
          await mailer!(mail);
        } catch (err) {
          outcome = "failed";
          console.error(`Publication ${r.publication_id}: e-mail to ${r.email} not sent:`, err instanceof Error ? err.message : err);
        }
      }
      await db.run(
        `UPDATE publication_recipients SET email_status = ?, emailed_at = ${outcome === "sent" ? "UTC_TIMESTAMP()" : "NULL"}
          WHERE publication_id = ? AND user_id = ? AND email_status = 'pending'`,
        [outcome, r.publication_id, r.user_id],
      );
    }
    handled += rows.length;
    if (rows.length < BATCH) break;
  }
  return handled;
}
