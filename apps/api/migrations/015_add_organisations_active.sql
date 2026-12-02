-- An organisation can be deactivated: none of its accounts can sign in any more (they are signed
-- out at once), nothing is deleted. Reactivating gives the accounts back as they were.
ALTER TABLE organisations ADD COLUMN active BOOLEAN NOT NULL DEFAULT TRUE AFTER type;
