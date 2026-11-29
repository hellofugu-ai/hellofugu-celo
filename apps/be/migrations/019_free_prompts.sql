-- Every wallet user gets a few free prompts before pay as you go starts (FREE_PROMPTS, default 5). A counter on the
-- user, not a count of runs, so deleting a Mind (which deletes its runs) never gives the free prompts back.
alter table users add column free_prompts_used integer not null default 0;
