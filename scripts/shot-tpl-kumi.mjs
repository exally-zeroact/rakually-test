/* shot-tpl-kumi.mjs — ★司さんに 見せる絵★（TPL-KIRIKAE・型3つ＋［No.］［備考］［控除］）
 * 見張りでは ない（赤/緑を 出さない）。設定 ▸ 紙の様式 を 280/320/375/440 幅で 撮る。
 * 使い方: node scripts/shot-tpl-kumi.mjs <出す所> [URL]   URL 無し＝この作業木を 手元で 配る
 *   2枚目以降は 組を 変えて 撮る（品名＋No.なし＋備考あり＋控除あり＝前は 無かった組）
 */
import fs from 'node:fs'; import path from 'node:path'; import http from 'node:http';
import { createHash } from 'node:crypto';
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
for (const w of [280, 320, 375, 440]) {
  const pg = await b.newPage({ viewport: { width: w, height: 1400 }, deviceScaleFactor: 2 });
  const h = await hairu(pg, URL0, '.bn[data-scr]');
  if (!h || h.ok === false) { console.log('🟡 未測定 入れなかった ' + w + ' … ' + JSON.stringify(h)); await pg.close(); continue; }
  await pg.click('.bn[data-scr="scr-set"]'); await pg.waitForTimeout(400);
  const seg = await pg.$('#set-seg [data-setseg="tpl"]'); if (seg) { await seg.click(); await pg.waitForTimeout(300); }
  const op = await pg.$('#b-tpl-open'); if (op && await op.isVisible()) { await op.click(); await pg.waitForTimeout(300); }
  for (const [tag, clicks] of [['ima', []], ['hin-memo-koujo', ['[data-tk-kata="hin"]', '[data-tk-sw="no"][data-v="0"]', '[data-tk-sw="memo"][data-v="1"]', '[data-tk-sw="koujo"][data-v="1"]']]]) {
    for (const c of clicks) { await pg.click('#s-tpl ' + c); await pg.waitForTimeout(150); }
    await pg.waitForTimeout(1200);
    const card = await pg.$('#s-tpl-card');
    const f = path.join(OUT, 'tpl-' + w + '-' + tag + '.png');
    await card.screenshot({ path: f });
    const buf = fs.readFileSync(f);
    const sx = await pg.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    out.push(f + ' ' + buf.length + 'B sha ' + createHash('sha256').update(buf).digest('hex').slice(0, 8) + ' 横はみ出し ' + sx + 'px');
  }
  await pg.close();
}
await b.close(); if (srv) srv.close();
console.log(out.join('\n'));
