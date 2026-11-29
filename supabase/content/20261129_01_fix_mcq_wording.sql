-- Wording fixes for 4 MCQ rows already imported by 20260921_02 (that import is `on conflict do nothing`,
-- so editing it alone does not change an existing database). Answers and choices are unchanged. Idempotent.
-- 7 x 8 = 56 is exact, so "approximate" was wrong.
update hikmah.content set prompt='What is 7 × 8?' where id='mcq-3e2e0009c8f7';
update hikmah.content set prompt='ما ناتج 7 × 8؟' where id='mcq-374ff444a573';
-- Nile vs Amazon as the longest river in the world is disputed; the Nile as the longest in Africa is not.
update hikmah.content set prompt='What is the longest river in Africa?' where id='mcq-fa3b3047ae57';
update hikmah.content set prompt='ما أطول نهر في أفريقيا؟' where id='mcq-7e40dbb7bc98';
