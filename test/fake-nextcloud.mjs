// A stand-in for Nextcloud, kept in its own file so a test that needs no database can use it.
import http from 'node:http';

export async function fakeNextcloud({ user = 'home', pass = 'app-password-1' } = {}) {
  const files = new Map(); // path -> { data, mime } | { dir: true }
  const want = 'Basic ' + Buffer.from(`${user}:${pass}`).toString('base64');
  const srv = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    // status.php answers before auth, like the real thing
    if (url.pathname === '/status.php') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ installed: true, version: '31.0.0.0', versionstring: '31.0.0' }));
    }
    if ((req.headers.authorization || '') !== want) { res.writeHead(401); return res.end('auth'); }
    const prefix = `/remote.php/dav/files/${user}/`;
    if (!url.pathname.startsWith(prefix)) { res.writeHead(404); return res.end('not dav'); }
    const rel = decodeURIComponent(url.pathname.slice(prefix.length)).replace(/\/+$/, '');
    const chunks = []; for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks);
    if (req.method === 'MKCOL') { files.set(rel, { dir: true }); res.writeHead(201); return res.end(); }
    if (req.method === 'PUT') { files.set(rel, { data: body, mime: req.headers['content-type'] || 'application/octet-stream' }); res.writeHead(201); return res.end(); }
    if (req.method === 'GET') {
      const f = files.get(rel);
      if (!f || f.dir) { res.writeHead(404); return res.end('nope'); }
      res.writeHead(200, { 'Content-Type': f.mime, 'Content-Length': f.data.length }); return res.end(f.data);
    }
    if (req.method === 'DELETE') { files.delete(rel); res.writeHead(204); return res.end(); }
    if (req.method === 'PROPFIND') {
      const kids = [...files.entries()].filter(([k, v]) => !v.dir && k.startsWith(rel + '/') && !k.slice(rel.length + 1).includes('/'));
      const body = `<?xml version="1.0"?><d:multistatus xmlns:d="DAV:">${kids.map(([k, v]) => `<d:response><d:href>${encodeURI(k)}</d:href><d:propstat><d:prop><d:displayname>${k.split('/').pop()}</d:displayname><d:getcontentlength>${v.data.length}</d:getcontentlength><d:getcontenttype>${v.mime}</d:getcontenttype></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>`).join('')}</d:multistatus>`;
      res.writeHead(207, { 'Content-Type': 'application/xml' }); return res.end(body);
    }
    res.writeHead(405); res.end();
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${srv.address().port}`;
  return { url, user, pass, files, close: () => new Promise((r) => srv.close(r)) };
}
