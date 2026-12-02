-- A closure is proposed by the manager side, then validated by the adviser side (docs/roles-et-droits.md):
-- closing (« Clôture à valider ») holds the proposed outcome and conclusion until an adviser
-- validates it (closed) or contests it (back to in_progress). The version still running never
-- writes nor meets the new value: nothing is in closing before the new one starts.
ALTER TABLE requests
  MODIFY COLUMN status ENUM('draft','new','in_progress','waiting_adviser','closing','closed') NOT NULL DEFAULT 'new';
