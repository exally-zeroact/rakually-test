// yomi-kara-haba.mjs — ★給与の記録を読めない時の 字と［もう一度］が、どの幅のスマホでも 見切れず 押せる★（2027-01-02 YOMI-KARA-1）
//  本物の kyuyo/index.html を 実ブラウザで開く。倉庫の口は空（端末の中だけ）・外への通信は全部切る。読み口だけ わざと 失敗させる。
//  見る物＝年末調整と 帳票5つ × 幅280〜440と横向き：①字と釦が 画面の幅の中 ②釦の字が 折れて 切れない ③釦の上に 何も 被らない ④ページの幅が 増えない ⑤押すと 読み直す
//  使い方：node kyuyo/tests/yomi-kara-haba.mjs [webkit|chromium] [--waza]
//  --waza＝(ア)釦を 幅900にする (イ)［もう一度］の受け手を外す … どちらも 見分けられなければ 赤
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import * as pw from 'playwright';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const ENG = process.argv.includes('chromium') ? 'chromium' : 'webkit', WAZA = process.argv.includes('--waza');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const BOTAN = 'data-choyomi="1">もう一度', UKE = "if(e.target.closest('[data-choyomi]')){ choYomiNaosu(); return; }";
const app0 = fs.readFileSync(path.join(ROOT, 'kyuyo/js/app.js'), 'utf8');
if (app0.split(BOTAN).length !== 2 || app0.split(UKE).length !== 3) { console.log('✗ ★壊す所が app.js に 無い＝試験が 古い★'); process.exit(1); }
const PATCH = { '': (c) => c, futoi: (c) => c.replace(BOTAN, 'data-choyomi="1" style="width:900px">もう一度'), uke: (c) => c.split(UKE).join('') };
let pass = 0, fail = 0;
const T = (n, ok, m) => { if (ok) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + ' — ' + JSON.stringify(m)); } };
const srv = http.createServer((q, s) => {
  const url = new URL(q.url, 'http://x'), m = /^\/(_\w*)(\/.*)$/.exec(url.pathname) || [0, '_', url.pathname], u = decodeURIComponent(m[2]), p = path.join(ROOT, u);
  if (/supa-config|supabase-js|\/auth\.js/.test(u)) { s.writeHead(200, { 'content-type': 'text/javascript' }); return s.end(''); }
  if (!fs.existsSync(p) || fs.statSync(p).isDirectory()) { s.writeHead(404); return s.end(); }
  s.writeHead(200, { 'content-type': MIME[path.extname(p)] || 'application/octet-stream' });
  s.end(u === '/kyuyo/js/app.js' ? PATCH[m[1].slice(1)](app0) : fs.readFileSync(p));
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const O = 'http://127.0.0.1:' + srv.address().port, browser = await pw[ENG].launch();
const GAMEN = ['nen', 'daicho', 'santei', 'gekkaku', 'roudou', 'chosho'];

async function hiraku(w, h, patch = '') {
  const c = await browser.newContext({ viewport: { width: w, height: h }, isMobile: true, hasTouch: true });
  await c.route('**/*', (r) => (r.request().url().startsWith(O) ? r.continue() : r.abort()));
  await c.addInitScript(() => { localStorage.setItem('payslip_state_v1', JSON.stringify({ v: 1, company: { name: '試しの会社' }, month: '2026-12', employees: [{ id: 'K', name: '甲野' }] })); });
  const p = await c.newPage(); await p.goto(O + '/_' + patch + '/kyuyo/index.html'); await p.waitForFunction(() => window.Store && Store.getPayslipsTashika && document.querySelector('.seg-b[data-view="nen"]'));
  await p.evaluate(() => { const moto = Store.getPayslipsTashika; window.__ochiru = false; window.__kai = 0; Store.getPayslipsTashika = (a, b) => { window.__kai++; return window.__ochiru ? Promise.reject(new Error('わざと')) : moto(a, b); }; });
  /* 画面を 開いて 読み終わりを 待つ（釦は 本物・押すのは DOM の click） */
  const akeru = async (v, ochiru) => {
    const n = await p.evaluate(([v, o]) => { window.__ochiru = o; const k = window.__kai, osu = (s) => document.querySelector(s).click(); osu('.bn[data-scr="scr-list"]'); if (v === 'nen') osu('.seg-b[data-view="nen"]'); else { osu('.seg-b[data-view="cho"]'); osu('[data-cho="' + v + '"]'); } return k; }, [v, ochiru]);
    await p.waitForFunction(([v, n]) => window.__kai > n && !/読込中/.test(document.querySelector(v === 'nen' ? '#view-nen' : '#view-cho').textContent), [v, n], { timeout: 8000 }); await p.waitForTimeout(60);
  };
  const mita = () => p.evaluate(() => {
    const b = [...document.querySelectorAll('[data-choyomi]')].find((e) => e.offsetParent !== null); if (!b) return { nai: true, haba: document.documentElement.scrollWidth };
    b.scrollIntoView({ block: 'center' }); const j = b.previousElementSibling, W = document.documentElement.clientWidth, g = document.createRange(); g.selectNodeContents(j);
    const r = b.getBoundingClientRect(), t = g.getBoundingClientRect(), f = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { ji: j.textContent, naka: r.width > 0 && t.width > 0 && r.left >= 0 && r.right <= W && t.left >= 0 && t.right <= W, kire: b.scrollWidth > b.clientWidth + 1, ue: f === b, haba: document.documentElement.scrollWidth, W };
  });
  return { c, p, akeru, mita };
}
const yoi = (m, haba0) => !m.nai && m.ji === '給与の記録を読めません。' && m.naka && !m.kire && m.ue && m.haba <= Math.max(haba0, m.W);
const osu = async (x) => { await x.p.evaluate(() => { window.__ochiru = false; }); await x.p.locator('[data-choyomi]:visible').click(); await x.p.waitForTimeout(300); return x.mita(); };
try {
  if (WAZA) {
    const a = await hiraku(390, 844, 'futoi'); await a.akeru('nen', false); const h = (await a.mita()).haba; await a.akeru('nen', true); const m = await a.mita(); T('--waza 釦を 幅900に すると 見分ける', !m.nai && !yoi(m, h), m); await a.c.close();
    for (const v of ['nen', 'daicho']) { const b = await hiraku(390, 844, 'uke'); await b.akeru(v, true); const n = await osu(b); T('--waza 受け手を 外すと ' + v + ' の 字が 残る', !n.nai, n); await b.c.close(); }
  } else for (const [w, h] of [[280, 653], [320, 568], [360, 740], [390, 844], [440, 956], [844, 390]]) {
    const x = await hiraku(w, h);
    for (const v of GAMEN) {
      await x.akeru(v, false); const mae = await x.mita(); await x.akeru(v, true); const m = await x.mita();
      T(ENG + ' ' + w + '×' + h + ' ' + v + '：字と釦が 見切れず 押せる', mae.nai && yoi(m, mae.haba), { mae, m });
      const ato = m.nai ? { nai: false } : await osu(x); T(ENG + ' ' + w + '×' + h + ' ' + v + '：［もう一度］で 読み直す', !!ato.nai, ato);
    }
    await x.c.close();
  }
} finally { await browser.close(); srv.close(); }
console.log('\n[yomi-kara-haba] ' + pass + ' passed, ' + fail + ' failed'); process.exit(fail || !pass ? 1 : 0);
