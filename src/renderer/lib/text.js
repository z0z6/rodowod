'use strict';
// Drobne narzędzia tekstowe wspólne dla parserów (przeglądarka, Electron i testy w Node).
(function (root, factory) {
  const mod = factory();
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else (root.Rodowod = root.Rodowod || {}).text = mod;
})(typeof self !== 'undefined' ? self : this, function () {
  const NAMED = {
    amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', shy: '',
    oacute: 'ó', Oacute: 'Ó', eacute: 'é', aacute: 'á', uuml: 'ü', ouml: 'ö', auml: 'ä', Uuml: 'Ü', Ouml: 'Ö', Auml: 'Ä', szlig: 'ß',
    ndash: '–', mdash: '—', hellip: '…', laquo: '«', raquo: '»', bdquo: '„', rdquo: '”', ldquo: '“', rsquo: '’', lsquo: '‘', middot: '·', deg: '°', sect: '§', copy: '©'
  };

  function unescape(s) {
    return String(s == null ? '' : s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
      if (e[0] === '#') {
        const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        try { return String.fromCodePoint(code); } catch (_) { return m; }
      }
      return e in NAMED ? NAMED[e] : m;
    });
  }

  function tidy(value) {
    let v = String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
    v = v.replace(/\s+([,;:)])/g, '$1').replace(/\(\s+/g, '(').replace(/(;\s*)+;/g, ';');
    return v.replace(/^[\s;,]+|[\s;,]+$/g, '');
  }

  // Fragment HTML jako jedna linia zwykłego tekstu.
  function text(fragment) {
    let f = String(fragment == null ? '' : fragment);
    f = f.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ');
    f = f.replace(/<br\s*\/?>/gi, ' ; ');
    f = f.replace(/<[^>]+>/g, ' ');
    return tidy(unescape(f));
  }

  // Małe litery bez polskich znaków: „Łódź” → „lodz”.
  function fold(value) {
    return String(value == null ? '' : value).replace(/ł/g, 'l').replace(/Ł/g, 'L')
      .normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  }

  function attr(tag, name) {
    const m = new RegExp(name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\')', 'i').exec(tag);
    return m ? unescape(m[1] != null ? m[1] : m[2]) : null;
  }

  function urlencode(obj) {
    return Object.entries(obj).map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v == null ? '' : v)).join('&');
  }

  function cap(s) {
    return String(s || '').toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase());
  }

  function uid(prefix) {
    return (prefix || '') + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  return { unescape, tidy, text, fold, attr, urlencode, cap, uid };
});
