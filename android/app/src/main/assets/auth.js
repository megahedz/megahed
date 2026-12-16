// Runs inside the page before the app's own scripts. It puts the phone's own token on every request
// to the app, so the session no longer depends on a cookie the WebView might drop. Same origin only:
// nothing is ever sent to another site.
(function () {
  var token = '__MH_TOKEN__';
  if (!token || token.indexOf('__MH_') === 0) return;
  var origin = location.origin;
  function mine(u) {
    try { return new URL(u, location.href).origin === origin; } catch (e) { return false; }
  }
  if (window.fetch) {
    var realFetch = window.fetch;
    window.fetch = function (input, init) {
      try {
        var url = typeof input === 'string' ? input : (input && input.url) || '';
        if (mine(url)) {
          init = init || {};
          var h = new Headers(init.headers || (input && input.headers) || {});
          if (!h.has('Authorization')) h.set('Authorization', 'Bearer ' + token);
          init.headers = h;
        }
      } catch (e) { /* fall through to the plain fetch */ }
      return realFetch.call(this, input, init);
    };
  }
  if (window.XMLHttpRequest) {
    var realSend = XMLHttpRequest.prototype.send;
    var realOpen = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (method, url) {
      this.__mhMine = mine(url);
      return realOpen.apply(this, arguments);
    };
    XMLHttpRequest.prototype.send = function () {
      try { if (this.__mhMine) this.setRequestHeader('Authorization', 'Bearer ' + token); } catch (e) {}
      return realSend.apply(this, arguments);
    };
  }
})();
