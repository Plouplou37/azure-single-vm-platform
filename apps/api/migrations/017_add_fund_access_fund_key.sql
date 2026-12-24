-- An index on (fund_id, user_id) that is not the primary key: the foreign key on fund_id needs one
-- before 018 replaces the primary key.
ALTER TABLE fund_access ADD KEY fund_access_fund_user (fund_id, user_id);
