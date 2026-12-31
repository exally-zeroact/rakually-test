/* settei-men.mjs — ★設定の 保存中は テンプレートの 面を 触れない／釦と 知らせの 字が どの 幅でも 切れない★（K1b・2026-12-25）
 *  本物の index.html・皮（css）・setFusagu を Chromium と WebKit で 動かす。inert の 無い 古い iOS は pointer-events だけでも 指が 届かない事を 見る。
 *   node seikyu/tests/settei-men.mjs [--self-test]（借りられない 時は ★未測定★ exit 2） */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { borrow, launch } from '../../scripts/_borrow-playwright.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const yomu = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');
const app = yomu('seikyu/js/seikyu-app.js');
const FU = /  function setFusagu\(on\) \{[\s\S]*?\n  \}\n/.exec(app);
/* 画面に 出る 一番 長い 字（app の 字を そのまま 拾う。名は 10組 全部） */
const hirou = (re) => { const m = re.exec(app); if (!m) { console.log('✗ 字が 見つからない ' + re); process.exit(1); } return m[1]; };
const KUMI = [...hirou(/var SET_KUMI = \[([\s\S]*?)\];/).matchAll(/', '([^']+)'\]/g)].map((m) => m[1]);
if (!FU || KUMI.length !== 10) { console.log('✗ setFusagu か 組の 名が 見つからない ' + KUMI.length); process.exit(1); }
const JI = [['set-err', hirou(/'(保存できたか、まだ分かりません。[^']+)'/)], ['set-err', hirou(/'(前の保存ができていません。[^']+)'/)],
  ['set-err', hirou(/ji: '(自社の情報が読めていません。[^']+)'/)], ['set-ok', hirou(/'(別の端末で変わった設定に合わせました（)'/) + KUMI.join('・') + '）。']];
const CSS = ['css/rakunally-ui.css', 'seikyu/css/app.css', 'css/botan-takasa.css'].map(yomu).join('\n');
const HTML = yomu('seikyu/index.html').replace(/<script[\s\S]*?<\/script>/g, '').replace(/<link[^>]*>/g, '').replace('</head>', () => '<style>' + CSS + '</style></head>').replace('<div id="app" hidden>', '<div id="app">');
const HABA = [[280, 653], [320, 568], [360, 740], [390, 844], [440, 956], [844, 390], [1280, 800]];
const KOWASHI = {
  '面を 塞がない': { go: /保存中に/, js: (s) => s.replace("p.setAttribute('inert', '');", '').replace("on ? 'none' : ''", "''") },
  'inert だけ（古い iOS で 触れる）': { go: /inert の 無い/, js: (s) => s.replace("on ? 'none' : ''", "''") },
  '戻さない': { go: /戻らない/, js: (s) => s.replace("p.removeAttribute('inert')", '0') },
  '知らせを 1行に 押し込む': { go: /知らせ「/, css: '#set-err,#set-ok{white-space:nowrap;overflow:hidden}' },
  '釦を 細く': { go: /釦の 字/, css: '#b-set-save{width:60px !important;min-width:0 !important;flex:none !important;overflow:hidden}' },
};

async function hakaru(b, k) {
  const aka = [], pg = await b.newPage();
  await pg.setContent(HTML.replace('</head>', () => '<style>' + ((k && k.css) || '') + '</style></head>'));
  await pg.evaluate((src) => {
    window.$ = (id) => document.getElementById(id);
    window.setFusagu = new Function('function zumiKesu() {}' + src + '; return setFusagu;')();   /* 「保存しました」を 戻す 部品は hozon-ji が 見る */
    document.querySelectorAll('.screen').forEach((e) => { e.classList.toggle('on', e.id === 'scr-set'); if (e.id !== 'scr-set') e.style.display = 'none'; });
    $('scr-set').style.display = 'block';
    document.querySelectorAll('#scr-set .set-panel').forEach((p) => p.classList.toggle('on', p.id === 'set-p-tpl'));
    $('set-pv-card').classList.add('tojiru');      /* 貼り付く 紙の 下見は「閉じる ▲」の 形に（面の 上に 乗る） */
    document.querySelectorAll('#set-p-tpl details').forEach((d) => { d.open = true; });
  }, k && k.js ? k.js(FU[0]) : FU[0]);
  /* 指が 届くか＝真ん中に 在る 物が その 欄か。inertKeshi＝inert を 知らない 古い iOS の 真似 */
  const todoku = (inertKeshi) => pg.evaluate((ke) => {
    const p = $('set-p-tpl'), mae = p.hasAttribute('inert'); if (ke) p.removeAttribute('inert');
    let kazu = 0, tod = 0;
    p.querySelectorAll('input,select,textarea,button').forEach((e) => {
      const r0 = e.getBoundingClientRect(); if (!r0.width || !r0.height) return;
      e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
      if (x < 0 || x > innerWidth || y < 0 || y > innerHeight) return;
      kazu++; const u = document.elementFromPoint(x, y); if (u && (u === e || p.contains(u))) tod++;
    });
    if (ke && mae) p.setAttribute('inert', '');
    const nani = (() => { const u = document.elementFromPoint(innerWidth / 2, innerHeight / 2); return u ? u.tagName + '#' + u.id + '.' + u.className + ' in ' + ((u.closest('[id]') || {}).id) : ''; })();
    return { kazu, tod, nani };
  }, inertKeshi);
  for (const [w, h] of HABA) {
    const iu = (s) => aka.push(w + '×' + h + ' ' + s);
    await pg.setViewportSize({ width: w, height: h });
    const mae = await todoku(false);
    if (mae.kazu < 8 || mae.tod < mae.kazu * .8) iu('塞ぐ 前に 届かない（空振り）' + JSON.stringify(mae));
    const f = await pg.evaluate(() => { $('s-taxnote').focus(); const a = document.activeElement === $('s-taxnote'); setFusagu(true); const n = document.activeElement === $('s-taxnote'); $('s-taxnote').focus(); return { a, n, m: document.activeElement === $('s-taxnote') }; });
    if (!f.a) iu('打つ 前の 支度が 出来ない（空振り）'); if (f.n || f.m) iu('保存中に 欄へ 打てる ' + JSON.stringify(f));
    for (const ke of [false, true]) { const t = await todoku(ke); if (t.tod) iu((ke ? 'inert の 無い 端末で ' : '') + '保存中に 指が 届く ' + JSON.stringify(t)); }
    const jiHakaru = (id) => pg.evaluate((i) => {
      const e = $(i), r = e.getBoundingClientRect(), g = document.createRange(); g.selectNodeContents(e); const j = g.getBoundingClientRect(), rs = [...g.getClientRects()];
      return { ok: j.width > 0 && j.left >= r.left - .5 && j.right <= r.right + .5 && j.right <= innerWidth + .5 && j.left >= 0 && e.scrollWidth <= e.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth + 1, gyou: new Set(rs.map((x) => Math.round(x.top))).size };
    }, id);
    const bt = await jiHakaru('b-set-save'); if (!bt.ok || bt.gyou !== 1) iu('釦の 字 ' + JSON.stringify(bt));
    for (const [id, ji] of JI) {
      await pg.evaluate(([i, t]) => { ['set-ok', 'set-err'].forEach((x) => { $(x).style.display = x === i ? 'block' : 'none'; }); $(i).textContent = t; }, [id, ji]);
      const m = await jiHakaru(id); if (!m.ok) iu('知らせ「' + ji.slice(0, 12) + '」' + JSON.stringify(m));
    }
    const go = await pg.evaluate(() => { setFusagu(false); return $('b-set-save').textContent; });
    const ato = await todoku(false); if (go !== '保存' || ato.tod !== mae.tod) iu('返事の 後に 戻らない ' + go + JSON.stringify(ato));
  }
  await pg.close(); return aka;
}
let warui = 0;
for (const na of ['chromium', 'webkit']) {
  const e = await borrow('settei-men', na);
  if (!e) { console.log('🟡 ★未測定★ ' + na + ' を 借りられない'); process.exit(2); }
  const b = await launch('settei-men', e, undefined, na);
  if (process.argv.includes('--self-test')) for (const k of Object.keys(KOWASHI)) { const a = (await hakaru(b, KOWASHI[k])).filter((x) => KOWASHI[k].go.test(x)); if (!a.length) warui++; console.log((a.length ? '  ok ' : '  NG ') + na + ' 壊し「' + k + '」→ 赤 ' + a.length + (a[0] ? '　← ' + a[0].slice(0, 110) : '')); }
  else { const a = await hakaru(b); warui += a.length; console.log((a.length ? '  ✗ ' : '  ✓ ') + na + ' ' + HABA.length + '幅 赤 ' + a.length + (a.length ? '\n    ' + a.join('\n    ') : '')); }
  await b.close();
}
console.log(warui ? '★赤 ' + warui + '★' : '赤 0'); process.exit(warui ? 1 : 0);
