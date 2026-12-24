/* kami-ji.js — ★紙の字体を 画面でも PDF と同じにする★（2026-12-24 司さん「アプリで見せるフォントと印刷されるものを揃える」）
 * PDF … vendor/fonts/RkKami-*.ttf（seikyu-pdf.js が 測る時も 刷る時も 同じファイル）
 * 画面 … 同じ字（Noto Sans JP）を、アプリが もう読んでいる fonts-google.css の 切り分け（124枚）から
 *        ★この紙で 使う字の分だけ★ 紙の中へ 書き入れる（紙は iframe＝親の字体は 届かない）。
 *   ★表が まだ読めていない・取れない時は 何も足さない★＝端末の字で 出る（今までと 同じ）。PDF は 変わらない。
 * 【利用】window.KamiJi.faces(html) → '<style id="kami-ji">…</style>' か '' */
(function (root) {
  'use strict';
  var FAM = 'Noto Sans JP';
  var _map = null;

  /** 親の画面の fonts-google.css から [{url, r:[[始,終],…]}] を作る（1回だけ・空は 覚えない） */
  function table() {
    if (_map) return _map;
    var out = [], seen = {}, ss = root.document ? root.document.styleSheets : [];
    for (var i = 0; i < ss.length; i++) {
      if (!/fonts-google\.css/.test(String(ss[i].href || ''))) continue;
      var rules; try { rules = ss[i].cssRules; } catch (e) { rules = null; /* 読めない＝何も足さない */ }
      for (var j = 0; rules && j < rules.length; j++) {
        var t = String(rules[j].cssText || '');
        if (!/^@font-face/.test(t) || t.indexOf(FAM) < 0) continue;
        var u = /url\(\s*["']?([^"')]+)["']?\s*\)/.exec(t), g = /unicode-range:\s*([^;}]+)/i.exec(t);
        if (!u || !g || seen[u[1]]) continue;
        seen[u[1]] = true;
        out.push({ url: u[1], r: g[1].split(',').map(function (x) {
          var m = /U\+([0-9a-f?]+)(?:-([0-9a-f]+))?/i.exec(x);
          if (!m) return [1, 0];
          return [parseInt(m[1].replace(/\?/g, '0'), 16), parseInt(m[2] || m[1].replace(/\?/g, 'F'), 16)];
        }) });
      }
    }
    if (out.length) _map = out;
    return out;
  }

  function faces(html) {
    var tb = table();
    if (!tb.length) return '';
    var ji = {}, s = String(html || '').replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<[^>]*>/g, '')
      + '&<>"\'';   /* 紙では &quot; 等に なっている字も 落とさない */
    Array.from(s).forEach(function (c) { ji[c.codePointAt(0)] = true; });
    var cps = Object.keys(ji).map(Number), css = '';
    tb.forEach(function (f) {
      var hit = cps.filter(function (c) { return f.r.some(function (r) { return c >= r[0] && c <= r[1]; }); });
      if (!hit.length) return;
      css += "@font-face{font-family:'" + FAM + "';font-weight:400 700;font-display:swap;src:url(" + f.url + ") format('woff2');unicode-range:"
        + hit.map(function (c) { return 'U+' + c.toString(16); }).join(',') + ';}';
    });
    return css ? '<style id="kami-ji">' + css + '</style>' : '';
  }
  /** PDF は 自分の字体を 持つ＝画面用の 字体は 外す（外の字を 待って 固まらない） */
  function hazusu(html) { return String(html || '').replace(/<style id="kami-ji">[\s\S]*?<\/style>/, ''); }

  root.KamiJi = { faces: faces, hazusu: hazusu };
})(typeof window !== 'undefined' ? window : globalThis);
