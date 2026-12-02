-- code: the fund's internal code, dropped: a fund is known by its name only. No version still running
-- reads or writes it. Its unique key (funds_code) goes with it.
ALTER TABLE funds DROP COLUMN code;
