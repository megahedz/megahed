// A stand-in for MiniDLNA: enough of the ContentDirectory SOAP service to exercise browsing,
// the direct media link, and the difference between a file the browser can play and one it cannot.
import http from 'node:http';

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export async function fakeMinidlna() {
  let requests = 0;
  const srv = http.createServer(async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks).toString();
    requests++;
    if (!/ContentDirectory/.test(req.headers.soapaction || '') || !/Browse/.test(body)) { res.writeHead(400); return res.end('bad'); }
    const objectId = (body.match(/<ObjectID>([^<]*)<\/ObjectID>/) || [])[1] || '0';
    const host = req.headers.host;
    const didl = objectId === '0'
      ? `<container id="64" parentID="0" restricted="1"><dc:title>أفلام</dc:title><upnp:class>object.container.storageFolder</upnp:class></container>` +
        `<item id="100" parentID="0" restricted="1"><dc:title>حلقة كرتون.mp4</dc:title><upnp:class>object.item.videoItem</upnp:class>` +
        `<res protocolInfo="http-get:*:video/mp4:*" size="10485760" duration="0:03:21.000">http://${host}/MediaItems/100.mp4</res></item>` +
        `<item id="101" parentID="0" restricted="1"><dc:title>فيلم قديم.mkv</dc:title><upnp:class>object.item.videoItem</upnp:class>` +
        `<res protocolInfo="http-get:*:video/x-matroska:*" size="734003200" duration="1:32:10.000">http://${host}/MediaItems/101.mkv</res></item>`
      : `<item id="200" parentID="64" restricted="1"><dc:title>أغنية.mp3</dc:title><upnp:class>object.item.audioItem.musicTrack</upnp:class>` +
        `<res protocolInfo="http-get:*:audio/mpeg:*" size="4194304" duration="0:04:02.000">http://${host}/MediaItems/200.mp3</res></item>`;
    const xml = `<?xml version="1.0"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body>` +
      `<u:BrowseResponse xmlns:u="urn:schemas-upnp-org:service:ContentDirectory:1">` +
      `<Result>${esc(`<DIDL-Lite xmlns="urn:schemas-upnp-org:metadata-1-0/DIDL-Lite/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:upnp="urn:schemas-upnp-org:metadata-1-0/upnp/">${didl}</DIDL-Lite>`)}</Result>` +
      `<NumberReturned>3</NumberReturned><TotalMatches>3</TotalMatches><UpdateID>1</UpdateID>` +
      `</u:BrowseResponse></s:Body></s:Envelope>`;
    res.writeHead(200, { 'Content-Type': 'text/xml; charset="utf-8"' }); res.end(xml);
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${srv.address().port}`;
  return { url, requests: () => requests, close: () => new Promise((r) => srv.close(r)) };
}
