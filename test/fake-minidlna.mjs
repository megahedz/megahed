// A stand-in for MiniDLNA, strict in the ways the real one is (upnpsoap.c): it insists on the
// ContentDirectory SOAPAction, on ObjectID and on one of the two BrowseFlag names, it answers every
// UPnP error with HTTP 500 and the real reason in the fault body, and it serves the files themselves
// with Range support. The resource URLs it hands out carry a host that only it could reach, which is
// exactly what the app server has to rewrite before streaming.
import http from 'node:http';

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const BYTES = Buffer.alloc(1024 * 1024);
for (let i = 0; i < BYTES.length; i++) BYTES[i] = i % 251;

const TN = Buffer.from('this-is-the-small-thumbnail-jpeg');
const FULL = Buffer.from('this-is-the-big-original-jpeg');
const OBJECTS = {
  0: { dir: true, title: 'الميديا' },
  64: { dir: true, title: 'أفلام', parent: '0' },
  // فولدر صور: العنصر بيعرض نسختين، الأصل وJPEG_TN الصغيرة، زي ما MiniDLNA بيعمل لما بيعمل ثامبنيل
  300: { dir: true, title: 'صور الرحلات', parent: '0' },
  301: { title: 'شط البحر.jpg', parent: '300', path: '/MediaItems/301.jpg', mime: 'image/jpeg', size: FULL.length, thumbPath: '/MediaItems/301_tn.jpg', thumbSize: TN.length },
  100: { title: 'حلقة كرتون.mp4', parent: '0', path: '/MediaItems/100.mp4', mime: 'video/mp4', size: BYTES.length, duration: '0:03:21.000' },
  101: { title: 'فيلم قديم.mkv', parent: '0', path: '/MediaItems/101.mkv', mime: 'video/x-matroska', size: 734003200, duration: '1:32:10.000' },
  200: { title: 'أغنية.mp3', parent: '64', path: '/MediaItems/200.mp3', mime: 'audio/mpeg', size: 4194304, duration: '0:04:02.000' },
};
const CHILDREN = { 0: ['64', '300', '100', '101'], 64: ['200'], 300: ['301'] };

export async function fakeMinidlna() {
  let requests = 0;
  const seen = [];
  const srv = http.createServer(async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks).toString();
    const url = new URL(req.url, 'http://x');

    // the files themselves
    const media = Object.entries(OBJECTS).find(([, o]) => (o.path && o.path === url.pathname) || (o.thumbPath && o.thumbPath === url.pathname));
    if (media) {
      const [, o] = media;
      const isTn = o.thumbPath && o.thumbPath === url.pathname;
      const data = isTn ? TN
        : o.path.endsWith('.mp4') ? BYTES
        : o.path.endsWith('.jpg') ? FULL
        : Buffer.from('not really a video');
      const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
      if (m) {
        const start = m[1] ? Number(m[1]) : 0;
        const end = m[2] ? Number(m[2]) : data.length - 1;
        const slice = data.subarray(start, end + 1);
        res.writeHead(206, { 'Content-Type': o.mime, 'Content-Length': slice.length, 'Content-Range': `bytes ${start}-${end}/${data.length}`, 'Accept-Ranges': 'bytes' });
        return res.end(slice);
      }
      res.writeHead(200, { 'Content-Type': o.mime, 'Content-Length': data.length, 'Accept-Ranges': 'bytes' });
      return res.end(data);
    }

    requests++;
    seen.push({ soapaction: req.headers.soapaction || '', body });
    // every UPnP error is a 500 with the reason in the body, the way SoapError() does it
    const fault = (code, desc) => {
      res.writeHead(500, { 'Content-Type': 'text/xml; charset="utf-8"' });
      res.end(`<?xml version="1.0"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><s:Fault>` +
        `<faultcode>s:Client</faultcode><faultstring>UPnPError</faultstring><detail><UPnPError xmlns="urn:schemas-upnp-org:control-1-0">` +
        `<errorCode>${code}</errorCode><errorDescription>${desc}</errorDescription></UPnPError></detail></s:Fault></s:Body></s:Envelope>`);
    };
    if (!/ContentDirectory:1#Browse/.test(req.headers.soapaction || '')) return fault(401, 'Invalid Action');
    if (!/Browse/.test(body)) return fault(401, 'Invalid Action');
    const objectId = (body.match(/<ObjectID>([^<]*)<\/ObjectID>/) || [])[1];
    const flag = (body.match(/<BrowseFlag>([^<]*)<\/BrowseFlag>/) || [])[1];
    if (!objectId) return fault(402, 'Invalid Args');
    if (flag !== 'BrowseDirectChildren' && flag !== 'BrowseMetadata') return fault(402, 'Invalid Args');
    if (objectId === 'fault') return fault(402, 'Invalid Args');   // for the test that reads a fault
    const obj = OBJECTS[objectId];
    if (!obj) return fault(701, 'No such object');

    // the host here is deliberately one only MiniDLNA could reach
    const origin = 'http://10.255.255.1:8200';
    const one = (id, o) => (o.dir
      ? `<container id="${id}" parentID="${o.parent || '0'}" restricted="1"><dc:title>${esc(o.title)}</dc:title><upnp:class>object.container.storageFolder</upnp:class></container>`
      : `<item id="${id}" parentID="${o.parent || '0'}" restricted="1"><dc:title>${esc(o.title)}</dc:title><upnp:class>object.item.${o.mime.startsWith('video') ? 'videoItem' : o.mime.startsWith('image') ? 'imageItem' : 'audioItem'}</upnp:class>` +
        `<res protocolInfo="http-get:*:${o.mime}:*" size="${o.size}" duration="${o.duration || ''}">${origin}${o.path}</res>` +
        (o.thumbPath ? `<res protocolInfo="http-get:*:image/jpeg:DLNA.ORG_PN=JPEG_TN" size="${o.thumbSize}">${origin}${o.thumbPath}</res>` : '') +
        `</item>`);
    const ids = flag === 'BrowseMetadata' ? [objectId] : (CHILDREN[objectId] || []);
    const didl = ids.map((id) => one(id, OBJECTS[id])).join('');
    const xml = `<?xml version="1.0"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body>` +
      `<u:BrowseResponse xmlns:u="urn:schemas-upnp-org:service:ContentDirectory:1">` +
      `<Result>${esc(`<DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/">${didl}</DIDL-Lite>`)}</Result>` +
      `<NumberReturned>${ids.length}</NumberReturned><TotalMatches>${ids.length}</TotalMatches><UpdateID>1</UpdateID>` +
      `</u:BrowseResponse></s:Body></s:Envelope>`;
    res.writeHead(200, { 'Content-Type': 'text/xml; charset="utf-8"' }); res.end(xml);
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${srv.address().port}`;
  return { url, requests: () => requests, seen: () => seen, close: () => new Promise((r) => srv.close(r)) };
}
