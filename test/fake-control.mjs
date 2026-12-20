// n8n مزيّف للتحكم: بيسمع على بورت، وبيتحقق من التوكن زي Header Auth، وبيرد زي ما الوركفلو بيرد.
import http from 'node:http';

export async function fakeControl({ token = 'control-token-1', fail = false } = {}) {
  const calls = [];
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks).toString() || '{}';
    if (req.headers['x-mh-token'] !== token) { res.writeHead(401); return res.end('no'); }
    let j = {};
    try { j = JSON.parse(body); } catch { res.writeHead(400); return res.end('bad json'); }
    calls.push(j);
    if (fail) { res.writeHead(500); return res.end('boom'); }
    const out = (o) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (j.action === 'list') return out({ ok: true, containers: [{ name: 'app', state: 'running', status: 'Up 2 hours' }, { name: 'db', state: 'running' }] });
    if (j.action === 'logs') return out({ ok: true, lines: ['line one', 'line two'] });
    if (j.action === 'disk') return out({ ok: true, disks: [{ path: '/', used_pct: 61 }] });
    if (j.action === 'downloads') return out({ ok: true, items: [{ name: 'ubuntu.iso', progress: 42 }] });
    if (['start', 'stop', 'restart', 'suspend'].includes(j.action)) return out({ ok: true, done: j.action, target: j.target || '', minutes: j.minutes || 0 });
    return out({ ok: false, why: 'أمر مش معروف' });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/webhook/mh-control`;
  return { url, calls, close: () => new Promise((r) => server.close(r)) };
}
