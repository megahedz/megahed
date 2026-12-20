// AdGuard Home مزيّف: بيسمع على بورت ويرد زي الـAPI الحقيقي (status/stats/clients/services/access)
// وبيتحقق من الـBasic auth، عشان التيست يجرّب البرنامج من غير ما يلمس سيرفر حقيقي.
import http from 'node:http';

export async function fakeAdguard({ version = '0.107.52', user = 'admin', pass = 's3cret', fail = false } = {}) {
  const calls = [];
  const state = {
    protection_enabled: true,
    blocked_services: ['facebook', 'instagram', 'tiktok', 'youtube', 'snapchat'],
    blocked_on: [],
    access: { allowed_clients: [], disallowed_clients: ['192.168.1.99'], blocked_hosts: [] },
    clients: [{ name: 'موبايل محمد', ids: ['192.168.1.20'], blocked_services: [], use_global_blocked_services: true }],
    clientUpdates: [],
  };
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks).toString();
    let body = {};
    try { body = raw ? JSON.parse(raw) : {}; } catch { res.writeHead(400); return res.end('bad json'); }
    const want = 'Basic ' + Buffer.from(`${user}:${pass}`).toString('base64');
    if (req.headers.authorization !== want) { res.writeHead(401); return res.end('auth'); }
    if (fail) { res.writeHead(502); return res.end('boom'); }
    calls.push({ path: req.url, body });
    const out = (o) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    const p = req.url.split('?')[0];
    if (p === '/control/status') return out({ version, running: true, protection_enabled: state.protection_enabled, dns_addresses: ['192.168.100.8'], dns_port: 53, upstreams: ['1.1.1.1'], http_port: 8083 });
    if (p === '/control/stats') return out({
      num_dns_queries: 1200, num_blocked_filtering: 300, time_units: 'hours',
      top_blocked_domains: [['facebook.com', 120], ['tiktok.com', 40]],
      top_clients: [['192.168.1.20', 500], ['192.168.1.30', 200]],
      top_upstreams: [['1.1.1.1', 900]],
    });
    if (p === '/control/clients') return out({ clients: state.clients, auto_clients: [{ name: 'لابتوب', ip: '192.168.1.30' }] });
    if (p === '/control/blocked_services/list') return out(state.blocked_services.map((id) => ({ id, name: id, rules: 3 })));
    if (p === '/control/blocked_services/update') {
      if (body.blocked && !state.blocked_on.includes(body.id)) state.blocked_on.push(body.id);
      if (!body.blocked) state.blocked_on = state.blocked_on.filter((x) => x !== body.id);
      return out({});
    }
    if (p === '/control/access/list') return out(state.access);
    if (p === '/control/access/set') { state.access = { allowed_clients: body.allowed_clients || [], disallowed_clients: body.disallowed_clients || [], blocked_hosts: body.blocked_hosts || [] }; return out({}); }
    if (p === '/control/clients/update') { state.clientUpdates.push(body); return out({}); }
    res.writeHead(404); res.end('nope');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}`;
  return { url, calls, state, close: () => new Promise((r) => server.close(r)) };
}
