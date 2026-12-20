// بروكسي دوكر للحاوية: بيمسك السوكيت بنفسه، والبرنامج بيكلمه على شبكة داخلية بس.
// السبب: البرنامج هو نفسه اللي بيخدم عنوان الفانل العام، فلو حد كسب تنفيذ كود فيه
// ماينفعش يبقى معاه سوكيت دوكر (=root على الهوست). البروكسي ده بيسمح بقائمة مسارات
// محددة بالاسم: قراءة الحاويات واللوجز والنسخة والديسك، وريستارت/إيقاف/تشغيل حاوية.
// مفيش create ولا exec ولا images ولا volumes ولا أي POST تاني — مش بالفلاج، بالمسار نفسه.
import http from 'node:http';

const SOCK = process.env.SOCKET_PATH || '/var/run/docker.sock';
const PORT = Number(process.env.PORT || 2375);
const NAME = '[A-Za-z0-9_.-]+';
const V = '(?:/v[\\d.]+)?';

// كل مسار مسموح: الميثود + الشكل بالظبط. اللي مش هنا بياخد 403.
const RULES = [
  { m: 'GET', re: new RegExp(`^${V}/_ping$`) },
  { m: 'GET', re: new RegExp(`^${V}/version$`) },
  { m: 'GET', re: new RegExp(`^${V}/containers/json$`) },
  { m: 'GET', re: new RegExp(`^${V}/containers/${NAME}/logs$`) },
  { m: 'GET', re: new RegExp(`^${V}/system/df$`) },
  { m: 'POST', re: new RegExp(`^${V}/containers/${NAME}/(?:restart|stop|start)$`) },
];

function allowed(method, pathname) {
  let p = pathname;
  try { p = decodeURIComponent(pathname); } catch { return false; }
  if (p.includes('..') || p.includes('//')) return false;
  return RULES.some((r) => r.m === method && r.re.test(p));
}

const server = http.createServer((req, res) => {
  const u = new URL(req.url || '/', 'http://proxy');
  if (!allowed(req.method || 'GET', u.pathname)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('forbidden');
    return;
  }
  const up = http.request({ socketPath: SOCK, path: req.url, method: req.method, headers: { ...req.headers, host: 'docker' }, timeout: 60000 }, (r) => {
    res.writeHead(r.statusCode || 502, r.headers);
    r.pipe(res);
  });
  up.on('error', () => { if (!res.headersSent) res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('docker unreachable'); });
  up.on('timeout', () => up.destroy());
  req.pipe(up);
});

server.listen(PORT, () => console.log(`docker proxy on :${PORT} -> ${SOCK}`));
