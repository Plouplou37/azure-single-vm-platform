-- Publications: information the managers allowed to publish (users.can_publish) send one way to the
-- advisers they target. No reaction, no comment: whoever wants to answer opens a request.
-- target: all (everyone with a current access to a fund), organisation (its active accounts),
-- funds (the current members of the funds in publication_funds).
-- status: draft (seen by its author only), published (fixed from then on), withdrawn (gone for the
-- readers, kept for its author, the administrators and the audit trail).
-- corrects_id: a correction is a new publication that points to the one it corrects.
-- send_email: the author's choice; the e-mail goes to the recipients who did not unsubscribe.
-- html: optional content, shown by the pages in a sandboxed frame, never served as a page.
CREATE TABLE publications (
  id               BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  category         VARCHAR(32)     NOT NULL,
  title            VARCHAR(200)    NOT NULL,
  summary          TEXT            NOT NULL,
  html             MEDIUMTEXT      NULL,
  target           ENUM('all','organisation','funds') NOT NULL,
  organisation_id  BIGINT UNSIGNED NULL,
  send_email       BOOLEAN         NOT NULL DEFAULT TRUE,
  status           ENUM('draft','published','withdrawn') NOT NULL DEFAULT 'draft',
  corrects_id      BIGINT UNSIGNED NULL,
  author_id        BIGINT UNSIGNED NOT NULL,
  created_at       DATETIME        NOT NULL DEFAULT (UTC_TIMESTAMP()),
  updated_at       DATETIME        NOT NULL DEFAULT (UTC_TIMESTAMP()),
  published_at     DATETIME        NULL,
  recipient_count  INT UNSIGNED    NULL,     -- recipients when it was published
  withdrawn_at     DATETIME        NULL,
  withdrawn_by     BIGINT UNSIGNED NULL,
  withdraw_reason  TEXT            NULL,
  KEY publications_feed (status, published_at),
  KEY publications_author (author_id, status),
  KEY publications_corrects (corrects_id),
  CONSTRAINT publications_organisation_fk FOREIGN KEY (organisation_id) REFERENCES organisations (id),
  CONSTRAINT publications_corrects_fk     FOREIGN KEY (corrects_id)     REFERENCES publications (id),
  CONSTRAINT publications_author_fk       FOREIGN KEY (author_id)       REFERENCES users (id),
  CONSTRAINT publications_withdrawn_by_fk FOREIGN KEY (withdrawn_by)    REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
