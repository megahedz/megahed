// The session cookie has to work on the address the app is actually served from. His home address is
// plain http on the LAN, where a Secure cookie is dropped by every browser: the login passes on the
// server and then every request after it is anonymous, which looks exactly like a wrong password.
import assert from 'node:assert/strict';
import { scratchDb, startServer } from './lib.mjs';

const db = await scratchDb();
const port = 3400 + Math.floor(Math.random() * 200);
const { srv, base } = await startServer(db.url, port, { NODE_ENV: 'production', ALLOW_LOCAL_DB: '1' });
try {
  const cookieOf = (r) => r.headers.get('set-cookie') || '';

  // first run creates the household, exactly like his first login
  const setup = await fetch(base + '/api/setup', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: 'setup-secret-1', name: 'محمد', email: 'him@example.com', password: 'password-123' }) });
  assert.equal(setup.status, 200);
  const httpCookie = cookieOf(setup);
  assert.ok(httpCookie.startsWith('mh='), 'a session is set');
  assert.ok(!/;\s*Secure/i.test(httpCookie), 'over plain http the cookie must not be Secure, or the browser throws it away');
  assert.ok(/HttpOnly/i.test(httpCookie) && /SameSite=Strict/i.test(httpCookie), 'and it is still HttpOnly and SameSite=Strict');

  // and the session actually works on that origin
  const me = await fetch(base + '/api/me', { headers: { cookie: httpCookie.split(';')[0] } });
  assert.equal(me.status, 200, 'the session from a plain-http login is accepted on the next request');

  // behind https it is marked Secure, which is what the browser needs there
  const https = await fetch(base + '/api/login', { method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-Proto': 'https' },
    body: JSON.stringify({ email: 'him@example.com', password: 'password-123' }) });
  assert.equal(https.status, 200);
  assert.ok(/;\s*Secure/i.test(cookieOf(https)), 'over https the same cookie is marked Secure');
  console.log('ok the session cookie follows the origin: usable on the home http address, Secure behind https');
} finally { srv.kill(); await db.drop(); }
