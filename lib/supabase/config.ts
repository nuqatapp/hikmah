// Where the sign-in service is, and a safety check for "where to go next" addresses.

// The public Supabase address and key, or null when sign-in is not set up.
export function authConfig() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  return url && key ? {url, key} : null;
}

// Allows only a page on this site. Anything else becomes the home page, so a link cannot send players elsewhere.
export function safeNext(value: string | null | undefined) {
  if (!value || !value.startsWith('/') || value.startsWith('//') || /[\\\u0000-\u0020]/.test(value)) return '/';
  try {
    const parsed = new URL(value, 'https://hikmah.invalid');
    return parsed.origin === 'https://hikmah.invalid' ? parsed.pathname + parsed.search + parsed.hash : '/';
  } catch { return '/'; }
}
