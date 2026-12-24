/* shirase-haba.mjs — ★紙を 渡さなかった 時の 上の 帯が どの 幅でも 全部 読めて［閉じる］が 押せるか★（2026-12-25 件KAMIMON）
 *  本物の 皮（css）と index.html の 帯を Chromium と WebKit で 描いて 測る。280〜440幅・横向き・パソコン × 一番 長い 字。
 *   node seikyu/tests/shirase-haba.mjs [--self-test]（借りられない 時は ★未測定★ exit 2） */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { borrow, launch } from '../../scripts/_borrow-playwright.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const yomu = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');
const OBI = /<div id="shirase-obi"[\s\S]*?<\/div>/.exec(yomu('seikyu/index.html'));
const JI = /var KAMI_KAWATTA = '([^']+)'/.exec(yomu('seikyu/js/seikyu-app.js'));
if (!OBI || !JI) { console.log('✗ 帯か 字が 見つからない'); process.exit(1); }
const CSS = ['css/rakunally-ui.css', 'seikyu/css/app.css', 'css/botan-takasa.css'].map(yomu).join('\n');
const HABA = [[280, 653], [320, 568], [360, 740], [375, 667], [390, 844], [440, 956], [568, 320], [844, 390], [1280, 800]];
const KOWASHI = { '1行に 押し込む': '#shirase-obi-t{white-space:nowrap;overflow:hidden}', 'かぶせより 下': '#shirase-obi{z-index:50 !important}', '釦が 外へ': '#shirase-obi-t{flex:none;width:100%}' };

async function hakaru(b, tasu) {
  const aka = [], pg = await b.newPage();
  /* 後ろに 確認の かぶせ（100）・名前の 窓（130）・送る 帯（1000）と 同じ 重なりの 物を 置く */
  await pg.setContent('<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>' + CSS + (tasu || '') + '</style></head><body>' + OBI[0]
    + [100, 130, 1000].map((z) => '<div style="position:fixed;inset:0;background:#fff;z-index:' + z + '"></div>').join('') + '</body></html>');
  await pg.evaluate((j) => { document.getElementById('shirase-obi-t').textContent = j; document.getElementById('shirase-obi').classList.add('open'); }, JI[1]);
  for (const [w, h] of HABA) {
    await pg.setViewportSize({ width: w, height: h });
    const m = await pg.evaluate(() => {
      const o = document.getElementById('shirase-obi'), t = document.getElementById('shirase-obi-t'), k = o.querySelector('button'), r = o.getBoundingClientRect(), a = k.getBoundingClientRect();
      const g = document.createRange(); g.selectNodeContents(t); const j = g.getBoundingClientRect();
      const ue = (x, y) => { const e = document.elementFromPoint(x, y); return !!e && o.contains(e); };
      return { ue: Math.round(r.top), ji: j.width > 0 && j.left >= 0 && j.right <= innerWidth + .5 && j.bottom <= r.bottom + .5 && t.scrollWidth <= t.clientWidth + 1, kasanari: j.right > a.left + .5,
        k: a.width > 0 && a.left >= 0 && a.right <= innerWidth + .5 && a.bottom <= r.bottom + .5, osu: document.elementFromPoint(a.left + a.width / 2, a.top + a.height / 2) === k, mieru: ue(j.left + 3, j.top + 5), h: r.height / innerHeight };
    });
    if (m.ue !== 0 || !m.ji || m.kasanari || !m.k || !m.osu || !m.mieru || m.h > .5) aka.push(w + '×' + h + ' ' + JSON.stringify(m));
  }
  await pg.close(); return aka;
}
let warui = 0;
for (const na of ['chromium', 'webkit']) {
  const e = await borrow('shirase-haba', na);
  if (!e) { console.log('🟡 ★未測定★ ' + na + ' を 借りられない'); process.exit(2); }
  const b = await launch('shirase-haba', e, undefined, na);
  if (process.argv.includes('--self-test')) for (const k of Object.keys(KOWASHI)) { const n = (await hakaru(b, KOWASHI[k])).length; if (!n) warui++; console.log((n ? '  ok ' : '  NG ') + na + ' 壊し「' + k + '」→ 赤 ' + n); }
  else { const a = await hakaru(b); warui += a.length; console.log((a.length ? '  ✗ ' : '  ✓ ') + na + ' ' + (HABA.length - a.length) + '/' + HABA.length + (a.length ? '\n    ' + a.join('\n    ') : '')); }
  await b.close();
}
console.log(warui ? '★赤 ' + warui + '★' : '赤 0'); process.exit(warui ? 1 : 0);
