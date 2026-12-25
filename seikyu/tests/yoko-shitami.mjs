/* yoko-shitami.mjs — ★設定の 釦と 欄が 貼り付く「紙の下見」に 覆われず どの 大きさでも 触れる★（YOKO-SHITAMI・2026-12-25）
 *  横向き（667×375）で 下見 502px が 画面を 覆い、テンプレートの 欄の 19個中 16個に 触れなかった。
 *  本物の index.html・皮（css）・setPvHiraku／bindSetPv を Chromium と WebKit で 動かし、転がして 指が 届くかを 数える。
 *   node seikyu/tests/yoko-shitami.mjs [--self-test]（借りられない 時は ★未測定★ exit 2） */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { borrow, launch } from '../../scripts/_borrow-playwright.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const yomu = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');
const app = yomu('seikyu/js/seikyu-app.js');
const toru = (na) => { const m = new RegExp('  function ' + na + '\\([^)]*\\) \\{[\\s\\S]*?\\n  \\}\\n').exec(app); if (!m) { console.log('✗ ' + na + ' が 見つからない'); process.exit(1); } return m[0]; };
const JS = toru('setPvHiraku') + toru('bindSetPv');
const CSS = ['css/rakunally-ui.css', 'seikyu/css/app.css', 'css/botan-takasa.css'].map(yomu).join('\n');
const HTML = yomu('seikyu/index.html').replace(/<script[\s\S]*?<\/script>/g, '').replace(/<link[^>]*>/g, '').replace('<div id="app" hidden>', '<div id="app">');
/* [幅, 高さ, 始めは 畳んでいるか] */
const OOKISA = [[280, 653, 1], [375, 667, 1], [440, 956, 1], [568, 320, 1], [667, 375, 1], [844, 390, 1], [956, 440, 1], [1024, 768, 0], [1280, 720, 0]];
const KOWASHI = {
  '横向きでも 貼り付ける': { go: /下見を 開くと 触れない/, css: '.set-pv-card{position:sticky !important}' },
  '高さを 見ずに 畳む': { go: /始めの 形/, js: (s) => s.replace('Math.min(global.innerWidth || 0, global.innerHeight || 0)', '(global.innerWidth || 0)') },
};

async function hakaru(b, k) {
  const aka = [];
  const js = k && k.js ? k.js(JS) : JS;
  if (k && k.js && js === JS) return ['★壊せていない★'];
  const pg = await b.newPage();
  for (const [w, h, tojiru] of OOKISA) {
    await pg.setViewportSize({ width: w, height: h });
    await pg.setContent(HTML.replace('</head>', () => '<style>' + CSS + ((k && k.css) || '') + '</style></head>'));
    const r = await pg.evaluate(async (src) => {
      const $ = (id) => document.getElementById(id), oboe = {};
      const g = { innerWidth, innerHeight, localStorage: { getItem: (x) => (x in oboe ? oboe[x] : null), setItem: (x, v) => { oboe[x] = v; } } };
      new Function('$', 'global', 'SET_PV_KEY', 'drawSetPaper', src + ';bindSetPv();')($, g, 'k', () => {});
      document.querySelectorAll('.screen').forEach((e) => e.classList.toggle('active', e.id === 'scr-set'));
      document.querySelectorAll('#scr-set .set-panel').forEach((p) => p.classList.toggle('on', p.id === 'set-p-tpl'));
      document.querySelectorAll('#set-p-tpl details').forEach((d) => { d.open = true; });
      const c = $('set-pv-card'), out = { hajime: c.classList.contains('tojiru'), men: [] };
      const kazoeru = () => {
        const l = [...document.querySelectorAll('#scr-set button, #scr-set input, #scr-set select')].filter((e) => { const s = getComputedStyle(e), q = e.getBoundingClientRect(); return !c.contains(e) && e.offsetParent && q.width > 4 && q.height > 4 && s.visibility !== 'hidden' && s.opacity !== '0' && s.pointerEvents !== 'none' && !/radio|checkbox/.test(e.type); });
        const dame = [];
        for (const e of new Set(l)) { let ok = false; const y0 = scrollY + e.getBoundingClientRect().top;
          for (let t = 8; t < innerHeight && !ok; t += 16) { scrollTo(0, y0 - t); const q = e.getBoundingClientRect(), x = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2); ok = !!x && (e.contains(x) || x.contains(e) && x.tagName === 'LABEL'); }
          if (!ok) dame.push(e.id || e.textContent.trim().slice(0, 12) || e.type); }
        return { kazu: new Set(l).size, dame };
      };
      if (out.hajime) $('set-pv-toggle').click();   /* 開いた 形で 数える（一番 覆う 形） */
      out.hiraita = !c.classList.contains('tojiru'); out.takasa = Math.round(c.getBoundingClientRect().height); out.r = kazoeru();
      $('set-pv-toggle').click(); out.t = kazoeru(); return out;
    }, js);
    const iu = (s) => aka.push(w + '×' + h + ' ' + s);
    if (r.r.kazu < 5 || !r.hiraita || r.takasa < 300) iu('空振り ' + JSON.stringify(r));
    if (r.hajime !== !!tojiru) iu('始めの 形が 違う 畳む=' + r.hajime);
    if (h <= 600 && r.r.dame.length) iu('下見を 開くと 触れない ' + r.r.dame.length + '/' + r.r.kazu + ' ' + r.r.dame.slice(0, 5).join('・'));
    if (r.t.dame.length) iu('下見を 閉じても 触れない ' + r.t.dame.length + '/' + r.t.kazu + ' ' + r.t.dame.slice(0, 5).join('・'));
  }
  await pg.close(); return aka;
}
let warui = 0;
for (const na of ['chromium', 'webkit']) {
  const e = await borrow('yoko-shitami', na);
  if (!e) { console.log('🟡 ★未測定★ ' + na + ' を 借りられない'); process.exit(2); }
  const b = await launch('yoko-shitami', e, undefined, na);
  if (process.argv.includes('--self-test')) for (const k of Object.keys(KOWASHI)) { const a = (await hakaru(b, KOWASHI[k])).filter((x) => KOWASHI[k].go.test(x)); if (!a.length) warui++; console.log((a.length ? '  ok ' : '  NG ') + na + ' 壊し「' + k + '」→ 赤 ' + a.length + (a[0] ? '　← ' + a[0].slice(0, 110) : '')); }
  else { const a = await hakaru(b); warui += a.length; console.log((a.length ? '  ✗ ' : '  ✓ ') + na + ' ' + OOKISA.length + '通り 赤 ' + a.length + (a.length ? '\n    ' + a.join('\n    ') : '')); }
  await b.close();
}
console.log(warui ? '★赤 ' + warui + '★' : '赤 0'); process.exit(warui ? 1 : 0);
