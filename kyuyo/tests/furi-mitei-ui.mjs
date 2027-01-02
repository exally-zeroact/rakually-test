/* furi-mitei-ui.mjs — ★賞与の 源泉が 未定の 人が 居る 時の 振込の 画面を 実ブラウザで★（FURI-MITEI）
 *   幅280〜440・横向きで 釦の 字と 赤い 字が 切れない／灰色／入力画面で 前月を 打つと 全銀が 正しい 額で 落ちる（釦を 通らない 時の 止めは furi-mitei.test.mjs）
 * 使い方: node kyuyo/tests/furi-mitei-ui.mjs webkit|chromium [--waza] [--e=絵の 置き場] */
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { borrow, launch } from '../../scripts/_borrow-playwright.mjs';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const ENG = process.argv.includes('chromium') ? 'chromium' : 'webkit', WAZA = process.argv.includes('--waza');
const EDIR = (process.argv.find((x) => x.startsWith('--e=')) || '').slice(4);
const KOWASHI = { mitei: ['if(!yomiMi && (zeiMitei=zeiWake(e,_cb))) keisanOchi=true;', ''], oru: ["<div class=\"cr-warn\" style=\"margin:8px 0 0;color:#C0392B\">⚠ <b>'+esc(j.who)", "<div class=\"cr-warn\" style=\"margin:8px 0 0;color:#C0392B;white-space:nowrap\">⚠ <b>'+esc(j.who)"] };
const APPSRC = fs.readFileSync(path.join(ROOT, 'kyuyo/js/app.js'), 'utf8');
for (const [a] of Object.values(KOWASHI)) if (APPSRC.split(a).length !== 2) { console.log('✗ 壊す 所が 1か所で ない：' + a); process.exit(2); }
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };
const srv = http.createServer((q, s) => {
  const m = /^\/(_\w*)(\/.*)$/.exec(new URL(q.url, 'http://x').pathname), u = m ? decodeURIComponent(m[2]) : '/nai', p = path.join(ROOT, u);
  if (/supa-config|supabase-js/.test(u)) { s.writeHead(200, { 'content-type': 'text/javascript' }); return s.end(''); }
  if (!fs.existsSync(p) || fs.statSync(p).isDirectory()) { s.writeHead(404); return s.end(); }
  let b = fs.readFileSync(p); const w = KOWASHI[m[1].slice(1)];
  if (w && /kyuyo\/js\/app\.js$/.test(u)) b = String(b).replace(w[0], () => w[1]);
  s.writeHead(200, { 'content-type': MIME[path.extname(p)] || 'application/octet-stream' }); s.end(b);
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const O = 'http://127.0.0.1:' + srv.address().port, browser = await launch('furi-mitei-ui', await borrow('furi-mitei-ui', ENG), undefined, ENG);
async function hashiru(kowasu) {
  const aka = []; let n = 0; const T = (na, ok, m) => { n++; if (!ok) aka.push(na); if (!kowasu) console.log((ok ? '  ✓ ' : '  ✗ ') + na + (ok ? '' : ' — ' + JSON.stringify(m))); };
  const c = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    await c.route('**/*', (r) => r.request().url().startsWith(O) ? r.continue() : r.abort());
    const p = await c.newPage(); p.setDefaultTimeout(15000);
    await p.addInitScript(() => {
      if (localStorage.getItem('payslip_state_v1')) return;
      const hito = (id, name) => ({ id, name, pref: '東京都', birthYmd: '1996-01-01', joinYmd: '2015-04-01', payType: '月給', base: '300000', fuyou: '0', taxClass: 'ko', furiBankNo: '0001', furiBranchNo: '001', furiAccount: '1234567', furiKana: 'ﾀﾒｼ' });
      localStorage.setItem('payslip_state_v1', JSON.stringify({ v: 1, month: '2026-07', confirmed: {}, onboardDone: true, company: { name: '試しの会社', furiCode: '0000000001', furiName: 'ﾀﾒｼ', furiBankNo: '0001', furiBranchNo: '001', furiAccount: '1234567' },
        bonus: { payYm: '2026-07', payDay: '2026-07-10', byEmp: { K: { amount: '200000', prevAfter: '220000' }, O: { amount: '200000' }, P: { amount: '200000' }, Q: { amount: '200000' }, R: { amount: '200000' } } },
        employees: [hito('K', '甲野 太郎'), hito('O', '長宗我部 権左衛門之助'), hito('P', '勅使河原 キャサリン'), hito('Q', '丙野 花子'), hito('R', '丁野 次郎')] }));
    });
    await p.goto(O + '/_' + (kowasu || '') + '/kyuyo/index.html', { waitUntil: 'load' });
    await p.evaluate(() => { Store.getPayslipsTashika = () => Promise.resolve([]); });
    const furi = async () => { await p.click('.bn[data-scr="scr-print"]'); await p.click('.pmode[data-pmode="bonus"]'); await p.click('.bn[data-scr="scr-furikomi"]');
      await p.waitForFunction(() => { const x = document.querySelector('#b-furixlsx'); return x && !/読み込み中/.test(x.textContent); }); };
    await furi();
    const g = await p.evaluate(() => ({ z: document.querySelector('#b-zengin').textContent, zh: document.querySelector('#b-zengin').disabled, xh: document.querySelector('#b-furixlsx').disabled, ji: [...document.querySelectorAll('#furi-box .cr-warn')].map((e) => e.textContent).join('|') }));
    T('釦は 2つとも 灰色・「4名の源泉が未定」・名前は 3名＋ほか1名', g.zh && g.xh && g.z.includes('4名の源泉が未定') && g.ji.includes('ほか1名') && g.ji.includes('前月（2026-06）の給与が無く'), g);
    for (const [w, h] of [[280, 653], [320, 568], [360, 740], [390, 844], [440, 956], [844, 390]]) {
      await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(60);
      const kire = await p.evaluate(() => { const W = document.documentElement.clientWidth, out = [];
        for (const e of [...document.querySelectorAll('#b-zengin,#b-furixlsx,#furi-box .cr-warn')]) { const r = document.createRange(); r.selectNodeContents(e); const b = e.getBoundingClientRect();
          for (const q of r.getClientRects()) if (q.width && (q.left < -0.5 || q.right > W + 0.5 || q.right > b.right + 1 || q.left < b.left - 1)) { out.push([e.id || e.className, q.left, q.right, W]); break; } }
        if (document.documentElement.scrollWidth > W + 1) out.push(['page', document.documentElement.scrollWidth, W]); return out; });
      T('幅' + w + '×' + h + '＝見切れ 0', kire.length === 0, kire);
      if (EDIR && !kowasu) { await p.evaluate(() => document.querySelector('#b-zengin').scrollIntoView({ block: 'center' })); await p.screenshot({ path: path.join(EDIR, 'furi_' + w + '.png') }); }
    }
    await p.setViewportSize({ width: 390, height: 844 });
    /* 入力画面の 赤い箱に 前月の額を 打つ（本物の 手順） */
    await p.click('.bn[data-scr="scr-input"]'); await p.click('.imode[data-imode="bonus"]'); await p.waitForSelector('#bonus-view [data-bp="O"]');
    const hako = await p.evaluate(() => { const e = [...document.querySelectorAll('#bonus-view .cr-warn')].filter((x) => /未取得です/.test(x.textContent)); if (e[0]) e[0].scrollIntoView({ block: 'center' }); return e.map((x) => x.textContent); });
    if (EDIR && !kowasu) await p.screenshot({ path: path.join(EDIR, 'nyuryoku.png') });
    T('入力画面の 赤い箱＝4つ・「確定できません」', hako.length === 4 && hako.every((t) => t.includes('入れるまで 確定できません') && t.includes('0円以下になる人は 0')), hako);
    for (const id of ['O', 'P', 'Q', 'R']) { await p.fill('#bonus-view [data-bp="' + id + '"]', '220000'); await p.press('#bonus-view [data-bp="' + id + '"]', 'Tab'); await p.waitForTimeout(80); }
    await furi();
    T('前月を 打つと 釦が 押せる・赤い字が 消える', await p.evaluate(() => !document.querySelector('#b-zengin').disabled && !document.querySelector('#b-furixlsx').disabled && !/源泉所得税が決まりません/.test(document.querySelector('#furi-box').textContent)));
    const [d] = await Promise.all([p.waitForEvent('download'), p.click('#b-zengin')]); const naka = fs.readFileSync(await d.path()).toString('latin1');
    T('落ちた 全銀の 中身＝5人とも 163,652円', (naka.match(/0000163652/g) || []).length === 5, naka.slice(0, 400));
    if (EDIR && !kowasu) await p.screenshot({ path: path.join(EDIR, 'naotta.png') });
  } catch (e) { T(aka.length ? '（前の 赤で 続かない）' : '場面が 最後まで 走る', false, String((e && e.message) || e).slice(0, 300)); } finally { await c.close(); }
  return { n, aka };
}
let warui = 0;
if (WAZA) { for (const k of Object.keys(KOWASHI)) { const r = await hashiru(k); const ok = r.aka.length > 0 && !r.aka.some((x) => x.startsWith('場面が')); if (!ok) warui++; console.log((ok ? '  ✓ 壊すと 赤（' + r.aka.length + '）：' : '  ✗ 見逃し：') + k); } }
else { const r = await hashiru(''); warui = r.aka.length; console.log('[furi-mitei-ui ' + ENG + '] ' + (warui ? '赤 ' + warui : '緑（' + r.n + '本）')); }
await browser.close(); srv.close(); process.exit(warui ? 1 : 0);
