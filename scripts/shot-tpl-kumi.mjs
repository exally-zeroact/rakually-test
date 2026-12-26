/* shot-tpl-kumi.mjs — ★司さんに 見せる絵★（TPL-KIRIKAE・型3つ＋［No.］［備考］［控除］）
 * 見張りでは ない（赤/緑を 出さない）。設定 ▸ 紙の様式 を 280/320/375/440 幅で 撮る。
 * 使い方: node scripts/shot-tpl-kumi.mjs <出す所> [URL]   URL 無し＝この作業木を 手元で 配る
 *   2枚目以降は 組を 変えて 撮る（品名＋No.なし＋備考あり＋控除あり＝前は 無かった組）
 */
import fs from 'node:fs'; import path from 'node:path'; import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { borrow, launch as pwLaunch } from './_borrow-playwright.mjs';
import { hairu } from '../tests/_hairu.mjs';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = process.argv[2];
let URL0 = process.argv[3];
if (!OUT) { console.log('出す所を 付けてください'); process.exit(2); }
fs.mkdirSync(OUT, { recursive: true });
const ch = await borrow('shot-tpl-kumi', 'chromium');
if (!ch) { console.log('🟡 未測定 playwright を 借りられない'); process.exit(2); }
let srv = null;
if (!URL0) {
  const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
  srv = http.createServer((rq, rs) => {
    let p = path.join(ROOT, decodeURIComponent(rq.url.split('?')[0]));
    if (fs.existsSync(p) && fs.statSync(p).isDirectory()) p = path.join(p, 'index.html');
    if (!fs.existsSync(p)) { rs.writeHead(404); rs.end('x'); return; }
    rs.writeHead(200, { 'content-type': MIME[path.extname(p)] || 'application/octet-stream' });
    rs.end(fs.readFileSync(p));
  });
  await new Promise((r) => srv.listen(0, r));
  URL0 = 'http://localhost:' + srv.address().port + '/seikyu/index.html';
}
const b = await pwLaunch('shot-tpl-kumi', ch, undefined, 'chromium');
const out = [];
/* ★選ぶ ボタンと 見本の 全体が 同時に 見えるか★（TPL-MIRU・司さん 2026-12-26）を 全部の 大きさで 数える。
   見える＝その点を 押すと この札の 中に 当たる（上の帯・下の釦・別の札に 隠れていない・画面の外で ない）。 */
const SIZE = [[280, 653], [320, 568], [360, 640], [360, 740], [375, 667], [390, 844], [412, 915], [440, 956],
  [568, 320], [653, 280], [667, 375], [740, 360], [844, 390], [956, 440], [768, 1024], [1024, 768], [1280, 720], [1280, 900], [1440, 900], [1920, 1080]]
  .filter(([w]) => !process.env.HABA || process.env.HABA.split(',').includes(String(w)));
let aka = 0;
for (const [w, hh] of SIZE) {
  const pg = await b.newPage({ viewport: { width: w, height: hh }, deviceScaleFactor: 2 });
  const h = await hairu(pg, URL0, '.bn[data-scr]');
  if (!h || h.ok === false) { console.log('🟡 未測定 入れなかった ' + w + ' … ' + JSON.stringify(h)); await pg.close(); aka++; continue; }
  await pg.click('.bn[data-scr="scr-set"]'); await pg.waitForTimeout(400);
  const seg = await pg.$('#set-seg [data-setseg="tpl"]'); if (seg) { await seg.click(); await pg.waitForTimeout(300); }
  await pg.evaluate(() => document.querySelector('#b-tpl-open').click()); await pg.waitForTimeout(1200);
  let y0 = null;
  for (const [tag, clicks] of [['1_osumae', []], ['2_kata_kou', ['[data-tk-kata="kou"]']], ['3_koujo_nashi', ['[data-tk-sw="koujo"][data-v="1"]', '[data-tk-sw="koujo"][data-v="0"]']], ['4_kin_zenbu', ['[data-tk-kata="kin"]', '[data-tk-sw="no"][data-v="1"]', '[data-tk-sw="memo"][data-v="1"]', '[data-tk-sw="koujo"][data-v="1"]']]]) {
    let nuke = 0;
    for (const c of clicks) {
      nuke += await pg.evaluate(async (c) => {
        const S = document.querySelector('#s-tpl .tk-shot'); document.querySelector('#s-tpl ' + c).click(); let n = 0;
        for (let k = 0; k < 30; k++) { await new Promise((r) => requestAnimationFrame(r)); const l = S.lastElementChild; const d = l && l.contentDocument; if (!d || !d.querySelector('.sheet')) n++; }
        return n;
      }, c);
    }
    await pg.waitForTimeout(500);
    const r = await pg.evaluate(() => {
      const host = document.querySelector('#s-tpl'), S = host.querySelector('.tk-shot'), q = S.getBoundingClientRect(), warui = [];
      const mie = (x, y) => { const e = document.elementFromPoint(x, y); return !!e && host.contains(e); };
      for (const [x, y] of [[q.left + 9, q.top + 2], [q.right - 9, q.top + 2], [q.left + 9, q.bottom - 2], [q.right - 9, q.bottom - 2]]) if (!mie(x, y)) warui.push('見本の角 ' + Math.round(y));
      const bs = [...host.querySelectorAll('button')], rs = bs.map((e) => e.getBoundingClientRect());
      bs.forEach((e, i) => { const a = rs[i];
        if (!mie(a.left + a.width / 2, a.top + 1) || !mie(a.left + a.width / 2, a.bottom - 1)) warui.push('隠れ ' + e.textContent);
        if (e.scrollWidth > e.clientWidth + 1 || e.getClientRects().length > 1 || a.height > 40) warui.push('字 ' + e.textContent + ' ' + a.height);
        rs.forEach((z, k) => { if (k > i && a.left < z.right - .5 && z.left < a.right - .5 && a.top < z.bottom - .5 && z.top < a.bottom - .5) warui.push('重なり ' + e.textContent); });
        if (a.left < q.right && q.left < a.right && a.top < q.bottom && q.top < a.bottom) warui.push('見本と 重なり ' + e.textContent); });
      const sh = S.firstElementChild.contentDocument.querySelector('.sheet').getBoundingClientRect();
      if (sh.height > q.height + 2 || sh.width > q.width + 2) warui.push('紙が 枠より 大きい');
      if (S.children.length !== 1) warui.push('見本が ' + S.children.length + '枚');
      if (document.documentElement.scrollWidth > innerWidth) warui.push('横はみ出し');
      return { warui, haba: Math.round(q.width) + 'x' + Math.round(q.height), y: Math.round(scrollY), top: Math.round(rs[0].top), h: rs[0].height };
    });
    if (y0 === null) y0 = r.top; else if (Math.abs(r.top - y0) > 1) r.warui.push('画面が 飛んだ ' + (r.top - y0));
    if (nuke) r.warui.push('白く 抜けた ' + nuke + 'こま');
    aka += r.warui.length;
    const f = path.join(OUT, w + 'x' + hh + '_' + tag + '.png'); await pg.screenshot({ path: f });
    out.push((r.warui.length ? '✗ ' : '○ ') + w + 'x' + hh + ' ' + tag + ' 見本 ' + r.haba + ' 釦 ' + r.h + ' ' + r.warui.join('／'));
  }
  await pg.close();
}
out.push('悪い所 ' + aka);
await b.close(); if (srv) srv.close();
console.log(out.join('\n'));
