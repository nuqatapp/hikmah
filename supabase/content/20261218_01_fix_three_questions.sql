-- Three content fixes Areej found while playing, 18 Dec 2026. Idempotent. No app release needed.
--
-- 1. "الآلهة تعين من يعين نفسه." talks about gods (plural), which is not acceptable for the audience.
--    Switched off (active=0) rather than deleted, so history stays and it can be switched back on.
--    The English twin "The gods help those who help themselves." has the same problem and is switched off too.
update hikmah.content set active = 0 where id in ('letters-2dbf403da3a7', 'letters-c71352e3ff76');

-- 2. The Saudi National Day question asked for a name ("ما اسم") but the answer is a date (23 سبتمبر).
--    Choices and answer are unchanged. The English twin already asks for the date.
update hikmah.content set prompt = 'متى اليوم الوطني السعودي؟' where id = 'mcq-12f01ac3ff07';

-- 3. Cryptogram "تعلم من الخطأ وعدل": the hint for "من" was "بسبب", which is not its meaning here.
--    New hint "عكس إلى" (the opposite of "to"), clearer than a generic hint that fits many words.
update hikmah.content
   set clues = replace(clues, '{"word":"من","hint":"بسبب"}', '{"word":"من","hint":"عكس إلى"}')
 where id = 'cryptogram-6a60f28cf920';
