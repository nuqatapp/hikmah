// The site's address, its public pages, and each page's title in English and Arabic.

export const publicPages=['/','/leaderboard','/privacy','/terms','/contact','/cookies','/licenses'] as const;
export const siteUrl='https://hikmahgame.com';
export const pageTitles:Record<string,readonly [string,string]>={
  '/':['Wisdom games','ألعاب الحكمة'],
  '/play':['Play','العب'],
  '/multiplayer':['Play together','العب مع الأصدقاء'],
  '/j':['Join a game','انضم إلى لعبة'],
  '/leaderboard':['Leaderboard','المتصدرون'],
  '/profile':['My journey','رحلتي'],
  '/settings':['Settings','الإعدادات'],
  '/admin':['Administration','الإدارة'],
  '/login':['Sign in','تسجيل الدخول'],
  '/reset-password':['Reset password','إعادة تعيين كلمة المرور'],
  '/auth/confirm':['Confirm email','تأكيد البريد'],
  '/privacy':['Privacy','الخصوصية'],
  '/terms':['Terms','الشروط'],
  '/cookies':['Cookies','ملفات الارتباط'],
  '/contact':['Contact','تواصل معنا'],
  '/licenses':['Credits and licences','المصادر والتراخيص'],
};
