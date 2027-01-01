/* meisai-mitei-ui.mjs — ★賞与の 源泉が 未定の 人が 居る 時の 印刷の 画面を 実ブラウザで★（MEISAI-MITEI）
 *   本物の 下絵（srcdoc）・幅280〜440・横向きで 釦の 字と 赤い 字が 切れない／灰色／Excel を 押すと 窓／前月を 打つと 正しい 額の 紙と Excel が 出る（釦を 通らない 時の 止めは meisai-mitei.test.mjs）
 * 使い方: node kyuyo/tests/meisai-mitei-ui.mjs webkit|chromium [--waza] [--e=絵の 置き場] */
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { borrow, launch } from '../../scripts/_borrow-playwright.mjs';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const ENG = process.argv.includes('chromium') ? 'chromium' : 'webkit', WAZA = process.argv.includes('--waza');
const EDIR = (process.argv.find((x) => x.startsWith('--e=')) || '').slice(4);
const KOWASHI = { mitei: ['if(_zm.length||_om.length) return { enabled:false', 'if(false) return { enabled:false'], oru: ["margin:8px 0;color:#C0392B\">⚠ <b>'+esc(j.who)", "margin:8px 0;color:#C0392B;white-space:nowrap\">⚠ <b>'+esc(j.who)"] };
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
const O = 'http://127.0.0.1:' + srv.address().port, browser = await launch('meisai-mitei-ui', await borrow('meisai-mitei-ui', ENG), undefined, ENG);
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
    const insatsu = async () => { await p.click('.bn[data-scr="scr-print"]'); await p.click('.pmode[data-pmode="bonus"]');
      await p.waitForFunction(() => { const d = document.querySelector('#frame').contentDocument; return d && d.querySelector('meta[name="shitae-no"]') && d.readyState === 'complete' && !/読み込み中/.test(document.querySelector('#b-print').textContent); }); await p.waitForTimeout(150); };
    const kami = () => p.evaluate(() => document.querySelector('#frame').contentDocument.body.textContent);
    await insatsu();
    const g = await p.evaluate(() => ({ b: document.querySelector('#b-print').textContent, h: document.querySelector('#b-print').disabled, ji: [...document.querySelectorAll('#p-stale .cr-warn')].map((e) => e.textContent).join('|') }));
    T('印刷の 釦は 灰色・「4名の源泉が未定」・赤い 字に 3名＋ほか1名と 訳', g.h && g.b.includes('4名の源泉が未定') && g.ji.includes('ほか1名') && g.ji.includes('前月（2026-06）の給与が無く'), g);
    const k0 = await kami(); T('下絵＝未定の 人は「—」・170,620 は 無い・そろった 人の 163,652 は 在る', (k0.match(/—/g) || []).length >= 12 && !k0.includes('170,620') && k0.includes('163,652'), k0.slice(0, 400));
    for (const [w, h] of [[280, 653], [320, 568], [360, 740], [390, 844], [440, 956], [844, 390]]) {
      await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(60);
      const kire = await p.evaluate(() => { const W = document.documentElement.clientWidth, out = [];
        for (const e of [...document.querySelectorAll('#b-print,#b-xlsx,#p-stale .cr-warn')]) { const r = document.createRange(); r.selectNodeContents(e); const b = e.getBoundingClientRect();
          for (const q of r.getClientRects()) if (q.width && (q.left < -0.5 || q.right > W + 0.5 || q.right > b.right + 1 || q.left < b.left - 1 || q.bottom > b.bottom + 1 || q.top < b.top - 1)) { out.push([e.id || e.className, q.left, q.right, q.top, q.bottom, b.top, b.bottom, W]); break; } }
        if (document.documentElement.scrollWidth > W + 1) out.push(['page', document.documentElement.scrollWidth, W]); return out; });
      T('幅' + w + '×' + h + '＝見切れ 0', kire.length === 0, kire);
      if (EDIR && !kowasu) { await p.evaluate(() => document.querySelector('#p-stale').scrollIntoView({ block: 'start' })); await p.screenshot({ path: path.join(EDIR, 'insatsu_' + w + '.png') }); await p.evaluate(() => document.querySelector('#b-print').scrollIntoView({ block: 'center' })); await p.screenshot({ path: path.join(EDIR, 'kan_' + w + '.png') }); }
    }
    /* Excel の 釦＝押せるが 作らない・窓で 言う */
    await p.setViewportSize({ width: 280, height: 653 });
    await p.evaluate(() => { window.__x = []; const d0 = PayslipXlsx.download; PayslipXlsx.download = function (people, o) { window.__x.push(people.map((q) => JSON.stringify(PayslipXlsx.meishiAOA(q, o).aoa)).join(' ')); }; });
    await p.click('#b-xlsx'); await p.waitForSelector('.ui-modal-card'); if (EDIR && !kowasu) { await p.waitForTimeout(400); await p.screenshot({ path: path.join(EDIR, 'mado_280.png') }); }
    const m = await p.evaluate(() => { const c = document.querySelector('.ui-modal-card'), b = c.getBoundingClientRect(); return { ji: c.textContent, n: window.__x.length, haba: b.left >= 0 && b.right <= innerWidth && c.scrollWidth <= c.clientWidth + 1, ok: document.querySelector('.ui-modal-btn').getBoundingClientRect().bottom <= innerHeight }; });
    T('Excel を 押す＝0件・窓に 題と 訳・幅280で 収まる', m.n === 0 && m.ji.includes('源泉所得税が決まっていない人がいます') && m.ji.includes('この 明細は 作りません') && m.haba && m.ok, m);
    await p.click('.ui-modal-btn'); await p.setViewportSize({ width: 390, height: 844 });
    /* 入力画面で 前月の額を 打つ（本物の 手順） */
    await p.click('.bn[data-scr="scr-input"]'); await p.click('.imode[data-imode="bonus"]'); await p.waitForSelector('#bonus-view [data-bp="O"]');
    for (const id of ['O', 'P', 'Q', 'R']) { await p.fill('#bonus-view [data-bp="' + id + '"]', '220000'); await p.press('#bonus-view [data-bp="' + id + '"]', 'Tab'); await p.waitForTimeout(80); }
    await insatsu();
    T('前月を 打つと 釦が 押せる・赤い 字が 消える', await p.evaluate(() => !document.querySelector('#b-print').disabled && !/源泉所得税が決まりません/.test(document.querySelector('#p-stale').textContent)));
    const k1 = await kami(); T('下絵＝5人とも 手取り 163,652・源泉 6,968', (k1.match(/163,652/g) || []).length >= 5 && (k1.match(/6,968/g) || []).length >= 5 && !k1.includes('—'), k1.slice(0, 400));
    await p.click('#b-xlsx'); await p.waitForFunction(() => window.__x.length > 0); const x = await p.evaluate(() => window.__x[0]);
    T('Excel の 中身＝5人とも 163652・6968', (x.match(/163652/g) || []).length >= 5 && (x.match(/6968/g) || []).length >= 5, x.slice(0, 300));
    if (EDIR && !kowasu) await p.screenshot({ path: path.join(EDIR, 'naotta.png') });
  } catch (e) { T(aka.length ? '（前の 赤で 続かない）' : '場面が 最後まで 走る', false, String((e && e.message) || e).slice(0, 300)); } finally { await c.close(); }
  return { n, aka };
}
let warui = 0;
if (WAZA) { for (const k of Object.keys(KOWASHI)) { const r = await hashiru(k); const ok = r.aka.length > 0 && !r.aka.some((x) => x.startsWith('場面が')); if (!ok) warui++; console.log((ok ? '  ✓ 壊すと 赤（' + r.aka.length + '）：' : '  ✗ 見逃し：') + k); } }
else { const r = await hashiru(''); warui = r.aka.length; console.log('[meisai-mitei-ui ' + ENG + '] ' + (warui ? '赤 ' + warui : '緑（' + r.n + '本）')); }
await browser.close(); srv.close(); process.exit(warui ? 1 : 0);
