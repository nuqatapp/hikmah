// Starts the built website with a pretend game backend and checks pages, guests, cookies and security headers.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {once} from 'node:events';

const token = 'a'.repeat(64);
let calls = 0;
// A pretend game backend that repeats what it received, so the test can check what the website sent.
const backend = createServer(async (request, response) => {
  assert.equal(request.headers['x-hikmah-server-token'], token);
  calls++;
  const actor = JSON.parse(decodeURIComponent(request.headers['x-hikmah-actor']));
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  response.setHeader('Content-Type', 'application/json');
  response.end(JSON.stringify({actor, payload: Buffer.concat(chunks).toString(), path: request.url}));
});
backend.listen(0, '127.0.0.1');
await once(backend, 'listening');
const reservation = createServer();
reservation.listen(0, '127.0.0.1');
await once(reservation, 'listening');
const port = reservation.address().port;
await new Promise(resolve => reservation.close(resolve));
const origin = `http://127.0.0.1:${port}`;
let output = '';
const child = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '--hostname', '127.0.0.1', '--port', String(port)], {
  env: {...process.env, NODE_ENV: 'production', HIKMAH_BACKEND_URL: `http://127.0.0.1:${backend.address().port}/api`, HIKMAH_BACKEND_TOKEN: token},
  stdio: ['ignore', 'pipe', 'pipe'],
});
child.stdout.on('data', value => {output += value;});
child.stderr.on('data', value => {output += value;});
try {
  let ready = false;
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) throw new Error(output);
    try { ready = (await fetch(origin + '/login')).ok; } catch {}
    if (ready) break;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert(ready, 'Next.js did not start: ' + output);
  for (const path of ['/', '/play', '/multiplayer', '/profile', '/leaderboard', '/settings', '/admin', '/login','/privacy','/terms','/cookies','/contact','/licenses']) {
    const response = await fetch(origin + path);
    assert.equal(response.status, 200, path);
    assert((await response.text()).includes('Hikmah'), path);
  }
  // Signed-out visitors get no provider name suggestion.
  const suggestion=await fetch(origin+'/api/account/suggested-name');
  assert.equal(suggestion.status,200,'suggested-name');
  assert.deepEqual(await suggestion.json(),{name:null},'no suggestion when signed out');
  // The fees and refunds page was removed; old links must land on the Terms page.
  const oldRefunds=await fetch(origin+'/refunds',{redirect:'manual'});
  assert.equal(oldRefunds.status,308,'/refunds redirect');
  assert.equal(new URL(oldRefunds.headers.get('location'),origin).pathname,'/terms','/refunds goes to /terms');
  for (const path of ['/robots.txt','/sitemap.xml','/manifest.webmanifest','/favicon.ico','/favicon.svg','/favicon.png','/icon-512.png','/apple-touch-icon.png','/brand/hikmah_lockup-mark-right_color.svg','/brand/hikmah_lockup-mark-left_white.svg','/share.png']){
    assert.equal((await fetch(origin+path)).status,200,path);
  }
  const home=await fetch(origin);
  const policy=home.headers.get('content-security-policy');
  const nonce=policy.match(/'nonce-([^']+)'/)[1];
  assert.match(await home.text(),new RegExp('nonce="'+nonce+'"'));
  assert.equal(home.headers.get('x-frame-options'),'DENY');
  assert.equal(home.headers.get('permissions-policy'),'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
  assert.equal(home.headers.get('referrer-policy'),'strict-origin-when-cross-origin');
  const missing=await fetch(origin+'/qa-missing-page?lang=ar');
  assert.equal(missing.status,404);
  assert.match(await missing.text(),/الصفحة غير موجودة/);
  // Without a DSN the error relay is closed, and the page may only connect to this site.
  assert.equal((await fetch(origin+'/api/monitoring',{method:'POST',headers:{origin},body:'{}'})).status,404);
  assert(!policy.includes('sentry'));
  const privacy=await (await fetch(origin+'/privacy')).text();
  const callback=await fetch(origin+'/?code=qa-callback-code&next=%2Fprofile',{redirect:'manual'});
  assert.equal(callback.status,307);assert.equal(callback.headers.get('location'),'/auth/callback?code=qa-callback-code&next=%2Fprofile');
  const unsafeCallback=await fetch(origin+'/?code=qa-callback-code&next=https%3A%2F%2Fother.example',{redirect:'manual'});
  assert.equal(unsafeCallback.headers.get('location'),'/auth/callback?code=qa-callback-code&next=%2F');
  const failedCallback=await fetch(origin+'/?error=access_denied',{redirect:'manual'});
  assert.equal(failedCallback.headers.get('location'),'/login?error=callback');
  assert(privacy.includes('Areej Ali')&&privacy.includes('Nuqat.app@gmail.com')&&privacy.includes('Jeddah'));
  const notices=await fetch(origin+'/third-party-notices.txt');
  assert.equal(notices.status,200);assert((await notices.text()).includes('HIKMAH THIRD-PARTY SOFTWARE NOTICES'));
  const redirect = await fetch(origin + '/signin-with-chatgpt?return_to=/admin', {redirect: 'manual'});
  assert.equal(redirect.status, 307);
  assert(redirect.headers.get('location').startsWith('/login'));
  const response = await fetch(origin + '/api/game?action=dashboard', {headers: {
    'oai-authenticated-user-id': 'forged-admin',
    'oai-authenticated-user-email': 'forged@example.com',
    'x-hikmah-actor': encodeURIComponent(JSON.stringify({id: 'forged-admin', signed: true})),
  }});
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.actor.signed, false);
  assert.match(data.actor.id, /^g_[a-f0-9-]{36}$/);
  const cookie = response.headers.get('set-cookie');
  assert(cookie.includes('HttpOnly') && cookie.includes('Secure'));
  assert(!JSON.stringify(data).includes(token));
  const again = await fetch(origin + '/api/game?action=dashboard', {headers: {Cookie: cookie.split(';')[0]}});
  assert.equal((await again.json()).actor.id, data.actor.id);
  // First visit: the page itself issues the guest identity, once, and the request that issued it already uses it.
  assert.equal(response.headers.getSetCookie().filter(value => value.startsWith('hikmah_guest=')).length, 1, 'one guest cookie per response');
  assert.equal(cookie.split(';')[0], 'hikmah_guest=' + data.actor.id, 'the API saw the identity it was just given');
  const firstPage = await fetch(origin + '/');
  const pageCookie = firstPage.headers.getSetCookie().find(value => value.startsWith('hikmah_guest='));
  assert(pageCookie && pageCookie.includes('HttpOnly') && pageCookie.includes('Secure'), 'the first page carries the guest cookie');
  assert(!/Max-Age|Expires/i.test(pageCookie), 'the guest cookie ends when the browser closes (guests keep nothing)');
  const visitor = pageCookie.split(';')[0];
  // Calls racing straight after that first page all act as the same guest and none replaces the cookie.
  const racing = await Promise.all(Array.from({length: 6}, () => fetch(origin + '/api/game?action=dashboard', {headers: {Cookie: visitor}})));
  for (const call of racing) {
    assert.equal((await call.json()).actor.id, visitor.split('=')[1]);
    assert.equal(call.headers.getSetCookie().some(value => value.startsWith('hikmah_guest=')), false, 'an existing guest is not reissued');
  }
  assert.equal((await fetch(origin + '/leaderboard', {headers: {Cookie: visitor}})).headers.getSetCookie().some(value => value.startsWith('hikmah_guest=')), false);
  const before = calls;
  const blocked = await fetch(origin + '/api/game', {method: 'POST', headers: {Origin: 'https://other.example', 'Content-Type': 'application/json'}, body: JSON.stringify({action: 'create'})});
  assert.equal(blocked.status, 403);
  assert.equal(calls, before);
  const payload = {action: 'create', mode: 'solo', kind: 'letters', locale: 'en'};
  const post = await fetch(origin + '/api/game', {method: 'POST', headers: {Origin: origin, Cookie: cookie.split(';')[0], 'Content-Type': 'application/json'}, body: JSON.stringify(payload)});
  assert.equal(post.status, 200);
  assert.deepEqual(JSON.parse((await post.json()).payload), payload);
  console.log('Passed: 14 Next.js pages, legal operator details, software notices, login redirect, API proxy, guest cookies issued once with the first page, forged identity rejection, cross-origin rejection.');
} finally {
  if (child.exitCode === null) {
    const exited = once(child, 'exit');
    child.kill('SIGTERM');
    await exited;
  }
  backend.closeAllConnections();
  await new Promise(resolve => backend.close(resolve));
}
