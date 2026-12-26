// Runs before every page. It refreshes the login, gives a new visitor a guest id, passes on the language choice,
// and sets the safety headers.
import {contentSecurityPolicy} from '@/lib/content-security';
import {createServerClient} from '@supabase/ssr';
import {NextResponse, type NextRequest} from 'next/server';
import {authConfig} from '@/lib/supabase/config';
// The order matters: the guest id and the refreshed login must be on the request before the page reads them.
export async function proxy(request: NextRequest) {
  const forwarded=new Headers(request.headers);
  const nonce=crypto.randomUUID().replaceAll('-','');
  const policy=contentSecurityPolicy(nonce);
  forwarded.set('Content-Security-Policy',policy);
  const language=request.nextUrl.searchParams.get('lang');
  forwarded.set('x-hikmah-language', language==='ar'||language==='en'?language:'');
  forwarded.set('x-hikmah-path',request.nextUrl.pathname);
  // A visitor's guest identity is issued here, with the first page, and passed on to that same request.
  // Issued later by the game API instead, two calls racing on a first visit each made their own, so a game
  // started with one id could be refused when the next request arrived carrying the other.
  let guest=request.cookies.get('hikmah_guest')?.value;
  const mintGuest=!guest||!/^g_[a-f0-9-]{36}$/.test(guest);
  if(mintGuest){
    guest='g_'+crypto.randomUUID();
    request.cookies.set('hikmah_guest',guest);
    forwarded.set('cookie',request.cookies.toString());
  }
  let response=NextResponse.next({request:{headers:forwarded}});
  const config = authConfig();
  if (config) {
    const client = createServerClient(config.url, config.key, {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll(values) {
          for (const {name, value} of values) request.cookies.set(name, value);
          forwarded.set('cookie', request.cookies.toString());
          response=NextResponse.next({request:{headers:forwarded}});
          for (const {name, value, options} of values) response.cookies.set(name, value, options);
        },
      },
    });
    await client.auth.getClaims();
  }
  // Browser-session cookie: a guest keeps nothing once the browser closes (see lib/site-identity.ts).
  if(mintGuest)response.cookies.set('hikmah_guest',guest!,{httpOnly:true,sameSite:'lax',secure:process.env.NODE_ENV==='production',path:'/'});
  response.headers.set('Content-Security-Policy',policy);
  response.headers.set('Cache-Control', 'private, no-store');
  return response;
}
export const config = {matcher: ['/((?!_next/static|_next/image|assets/|favicon.ico|robots.txt|sitemap.xml|manifest.webmanifest|.*\\.(?:svg|png|jpg|jpeg|gif|webp|woff2|txt|html)$).*)']};
