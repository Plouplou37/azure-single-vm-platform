-- The conseils written before: about their one fund
INSERT IGNORE INTO request_funds (request_id, fund_id) SELECT r.id, r.fund_id FROM requests r;
