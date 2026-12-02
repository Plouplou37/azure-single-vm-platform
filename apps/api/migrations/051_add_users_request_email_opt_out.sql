-- request_email_opt_out: the person does not want the e-mails about conseils (new conseil, reply,
-- status change, reminders), set from their account page. The notifications stay in the bell;
-- only the e-mail stops.
ALTER TABLE users
  ADD COLUMN request_email_opt_out BOOLEAN NOT NULL DEFAULT FALSE AFTER newsletter_opt_out;
