-- range_id: the range a fund belongs to (one only). NULL while the version still running creates
-- funds without one; such a fund is seen by administrators and auditors only, until one gives it a range.
ALTER TABLE funds
  ADD COLUMN range_id BIGINT UNSIGNED NULL AFTER name,
  ADD CONSTRAINT funds_range_fk FOREIGN KEY (range_id) REFERENCES fund_ranges (id);
