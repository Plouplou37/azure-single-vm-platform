-- The audit trail filtered by action (the "Journal d'audit" screen: "fund.", "access.denied"…):
-- without this key, a rare action means reading the whole table, the one that grows fastest.
-- InnoDB adds the id to every secondary key: (action, id), the order the screen reads.
ALTER TABLE {{audit_log}} ADD KEY audit_action (action);
