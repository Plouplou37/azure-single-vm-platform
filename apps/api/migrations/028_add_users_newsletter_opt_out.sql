-- newsletter_opt_out: the person does not want the publication e-mails (set from their account page).
-- The publications stay in their feed; only the e-mail stops.
ALTER TABLE users
  ADD COLUMN newsletter_opt_out BOOLEAN NOT NULL DEFAULT FALSE AFTER can_publish;
