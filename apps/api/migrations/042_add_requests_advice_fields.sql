-- Requests become "Conseils". The status codes stay, their labels change (new = Envoyé,
-- in_progress = En analyse); draft: being written, seen by its author only.
-- outcome: abandoned added (the adviser gave up). reference: CON-<year>-<number>, given when the
-- request is sent. urgency and desired_on: set by the adviser. draft_message: the first message
-- of a draft, moved to the thread when it is sent. submitted_at: when it was sent.
ALTER TABLE requests
  MODIFY COLUMN status  ENUM('draft','new','in_progress','waiting_adviser','closed') NOT NULL DEFAULT 'new',
  MODIFY COLUMN outcome ENUM('followed','partly_followed','not_followed','abandoned','answered') NULL,
  ADD COLUMN reference     VARCHAR(20)            NULL AFTER id,
  ADD COLUMN urgency       ENUM('normal','high')  NOT NULL DEFAULT 'normal' AFTER subject,
  ADD COLUMN desired_on    DATE                   NULL AFTER urgency,
  ADD COLUMN draft_message TEXT                   NULL AFTER form,
  ADD COLUMN submitted_at  DATETIME               NULL AFTER created_at,
  ADD UNIQUE KEY requests_reference (reference);
