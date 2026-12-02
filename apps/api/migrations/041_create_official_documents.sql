-- A fund's official documents (docs/roles-et-droits.md): a file (documents: format, antivirus,
-- SHA-256, storage) published in one of the fund's categories, with a title, the date it is for
-- (as_of: the month of a reporting, the date of a prospectus…) and, if it concerns one only, a
-- share class (a KID, a TPT per ISIN).
-- Deposited by the managers following the fund; seen by everyone following it.
-- replaces_id: the version it replaced, archived at the same time. archived_at: no longer in force
-- (replaced, or withdrawn): seen by the managers, the administrators and the auditors only.
-- Never deleted. One file is one official document at most (document_id unique).
CREATE TABLE official_documents (
  id             BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  fund_id        BIGINT UNSIGNED NOT NULL,
  category_id    BIGINT UNSIGNED NOT NULL,
  share_class_id BIGINT UNSIGNED NULL,
  document_id    BIGINT UNSIGNED NOT NULL,
  title          VARCHAR(200)    NOT NULL,
  as_of          DATE            NOT NULL,
  replaces_id    BIGINT UNSIGNED NULL,
  created_by     BIGINT UNSIGNED NOT NULL,
  created_at     DATETIME        NOT NULL DEFAULT (UTC_TIMESTAMP()),
  updated_at     DATETIME        NOT NULL DEFAULT (UTC_TIMESTAMP()),
  archived_by    BIGINT UNSIGNED NULL,
  archived_at    DATETIME        NULL,
  UNIQUE KEY official_documents_document (document_id),
  KEY official_documents_fund (fund_id, archived_at, category_id),
  CONSTRAINT official_documents_fund_fk        FOREIGN KEY (fund_id)        REFERENCES funds (id),
  CONSTRAINT official_documents_category_fk    FOREIGN KEY (category_id)    REFERENCES document_categories (id),
  CONSTRAINT official_documents_share_class_fk FOREIGN KEY (share_class_id) REFERENCES fund_share_classes (id),
  CONSTRAINT official_documents_document_fk    FOREIGN KEY (document_id)    REFERENCES documents (id),
  CONSTRAINT official_documents_replaces_fk    FOREIGN KEY (replaces_id)    REFERENCES official_documents (id),
  CONSTRAINT official_documents_created_by_fk  FOREIGN KEY (created_by)     REFERENCES users (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
