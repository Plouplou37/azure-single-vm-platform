-- fund_access: who followed each fund, before the ranges. Replaced by range_access, into which
-- migration 057 copied every row, ended periods included (the history). No version still running
-- reads or writes it.
DROP TABLE fund_access;
