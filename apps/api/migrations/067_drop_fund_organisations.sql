-- fund_organisations: the organisations linked to each fund, before the ranges. Replaced by
-- range_organisations, into which migration 057 copied every link. No version still running reads
-- or writes it.
DROP TABLE fund_organisations;
