-- Internal notes: messages of the manager side that the adviser side never sees
ALTER TABLE messages ADD COLUMN internal BOOLEAN NOT NULL DEFAULT FALSE AFTER side;
