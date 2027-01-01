/* yomi-kara-2d1b-furi-ui.mjs — ★賞与の［全銀ファイル］［振込一覧Excel］＝別の 端末で 前月の 給与が 直った 後に 押すと、1回目は 落とさず 字を 出し、2回目に 直った 額で 落ちる★（YOMI-KARA-2D-1b・実ブラウザ・390px）
 * ★期待値は 手計算★ 前月22万＝163,652円 ／ 前月30万＝160,168円（賞与20万・東京・30歳・扶養0・2026-07支給）
 * 使い方: node kyuyo/tests/yomi-kara-2d1b-furi-ui.mjs webkit|chromium [--waza] [--e=絵の 置き場] */
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { borrow, launch } from '../../scripts/_borrow-playwright.mjs';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const ENG = process.argv.includes('chromium') ? 'chromium' : 'webkit', WAZA = process.argv.includes('--waza');
const EDIR = (process.argv.find((x) => x.startsWith('--e=')) || '').slice(4);
const KOWASHI = { zengin: ["(mode==='bonus' && !sumi)?", 'false?'], excel: ["(furiMode()==='bonus' && !sumi)?", 'false?'], hikae: ["if(bonusF && byAiteru('scr-furikomi')) bmEgaita('furi');", ''], ooi: ["try{ _ooiDasu(); p=Promise.resolve(bySouko(ym));", "try{ p=Promise.resolve(bySouko(ym));"] };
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
const O = 'http://127.0.0.1:' + srv.address().port, browser = await launch('yomi-kara-2d1b-furi-ui', await borrow('yomi-kara-2d1b-furi-ui', ENG), undefined, ENG);
async function hashiru(kowasu) {
  const aka = []; let n = 0; const T = (na, ok, m) => { n++; if (!ok) aka.push(na); if (!kowasu) console.log((ok ? '  ✓ ' : '  ✗ ') + na + (ok ? '' : ' — ' + JSON.stringify(m))); };
  const c = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    await c.route('**/*', (r) => r.request().url().startsWith(O) ? r.continue() : r.abort());
    const p = await c.newPage(); p.setDefaultTimeout(15000);
    await p.addInitScript(() => {
      if (localStorage.getItem('payslip_state_v1')) return;
      localStorage.setItem('payslip_state_v1', JSON.stringify({ v: 1, month: '2026-07', confirmed: {}, onboardDone: true, company: { name: '試しの会社', furiCode: '0000000001', furiName: 'ﾀﾒｼ', furiBankNo: '0001', furiBranchNo: '001', furiAccount: '1234567' },
        bonus: { payYm: '2026-07', payDay: '2026-07-10', byEmp: { K: { amount: '200000' } } },
        employees: [{ id: 'K', name: '甲野 太郎', pref: '東京都', birthYmd: '1996-01-01', joinYmd: '2015-04-01', payType: '月給', base: '300000', fuyou: '0', taxClass: 'ko', furiBankNo: '0001', furiBranchNo: '001', furiAccount: '1234567', furiKana: 'ﾀﾒｼ' }] }));
    });
    await p.goto(O + '/_' + (kowasu || '') + '/kyuyo/index.html', { waitUntil: 'load' });
    /* 偽の 倉庫＝window.__mae が 前月の 課税の 額。__nigiru の 間は 返さない */
    await p.evaluate(() => { window.__mae = 220000; window.__exc = []; Store.getPayslipsTashika = async () => { if (window.__nigiru) await window.__nigiru; return [{ id: 'x', ym: '2026-06', employee_id: 'K', data: { kind: 'monthly', confirmed: true, kazei: window.__mae, net: 1 } }]; };
      const d0 = PayslipXlsx.downloadSheets; PayslipXlsx.downloadSheets = function (s) { window.__exc.push(s[0].aoa); return d0.apply(this, arguments); }; });
    let ochita = 0; p.on('download', () => { ochita++; });
    const mae = (v) => p.evaluate((x) => { window.__mae = x; }, v), ji = () => p.evaluate(() => document.querySelector('#furi-box').textContent), mado = () => p.evaluate(() => [...document.querySelectorAll('.ui-modal-card')].map((e) => e.textContent).join('|'));
    const otosu = async (b) => { const [d] = await Promise.all([p.waitForEvent('download'), p.click(b)]); return fs.readFileSync(await d.path()); };
    const NAOTTA = '前月の給与か今年度の賞与が変わっていたので、計算し直しました。額を見て、もう一度押してください';
    await p.click('.bn[data-scr="scr-print"]'); await p.click('.pmode[data-pmode="bonus"]'); await p.click('.bn[data-scr="scr-furikomi"]');
    await p.waitForFunction(() => /163,652/.test(document.querySelector('#furi-box').textContent) && !document.querySelector('#b-zengin').disabled);
    /* 読みの 間＝覆いが 釦の 上に 在る */
    await p.evaluate(() => { window.__nigiru = new Promise((r) => { window.__hanasu = () => { window.__nigiru = null; r(); }; }); });
    await p.click('#b-zengin'); await p.waitForTimeout(150);
    const ue = await p.evaluate(() => { const e = document.querySelector('#b-zengin'); e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(), t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!(t && t.closest('.kt-ooi')); });
    T('読みの 間＝覆いが 釦を 隠す・まだ 落ちない', ue && ochita === 0, { ue, ochita });
    if (EDIR && !kowasu) await p.screenshot({ path: path.join(EDIR, 'yomi.png') });
    { const w = p.waitForEvent('download'); w.catch(() => {}); await p.evaluate(() => window.__hanasu()); if (ochita === 0) await w; await p.waitForTimeout(150); }
    T('放すと 1個だけ 落ちる・窓は 無い・覆いは 外れる', ochita === 1 && (await mado()) === '' && !(await p.$('.kt-ooi')), { ochita, m: await mado() });
    T('変わって いない＝1回で 落ちる・全銀 163,652円', /0000163652/.test((await otosu('#b-zengin')).toString('latin1')));
    { const x = await otosu('#b-furixlsx'), a = await p.evaluate(() => window.__exc.pop()); T('変わって いない＝1回で 落ちる・Excel 163,652円', x.slice(0, 2).toString() === 'PK' && a[1][8] === 163652 && a[a.length - 1][8] === 163652, a); }
    for (const [na, b, v, kin] of [['全銀', '#b-zengin', 300000, '160,168'], ['Excel', '#b-furixlsx', 220000, '163,652']]) {
      await mae(v); const mae0 = ochita; await p.click(b); await p.waitForTimeout(500);
      const m = await mado(), g = await ji(); T(na + '：前月の 給与が 直って いた＝落ちない・訳の 窓・画面は ' + kin, ochita === mae0 && m.includes(NAOTTA) && g.includes(kin), { o: ochita - mae0, m });
      if (EDIR && !kowasu && na === '全銀') await p.screenshot({ path: path.join(EDIR, 'naotta.png') });
      if (na === '全銀') for (const [w, h] of [[280, 653], [320, 568], [360, 740], [390, 844], [440, 956], [844, 390]]) {
        await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(60);
        const k = await p.evaluate(() => { const W = document.documentElement.clientWidth, H = innerHeight, out = [], c = document.querySelector('.ui-modal-card'); if (!c) return ['窓が 無い'];
          const r0 = c.getBoundingClientRect(); if (r0.left < 0 || r0.right > W + 0.5 || r0.top < -0.5 || r0.bottom > H + 0.5) out.push(['窓', r0.left, r0.right, r0.top, r0.bottom]);
          for (const e of c.querySelectorAll('*')) { const r = document.createRange(); r.selectNodeContents(e); for (const q of r.getClientRects()) if (q.width && (q.left < r0.left - 0.5 || q.right > r0.right + 0.5)) { out.push([e.className, q.left, q.right]); break; } } return out; });
        T('窓の 見切れ 0（' + w + '×' + h + '）', k.length === 0, k); }
      await p.setViewportSize({ width: 390, height: 844 });
      await p.click('.ui-modal-btn.primary'); await p.waitForTimeout(80);
      const f = await otosu(b), a = await p.evaluate(() => window.__exc.pop());
      T(na + '：もう1回＝直った 額で 落ちる ' + kin, na === '全銀' ? /0000160168/.test(f.toString('latin1')) && !/0000163652/.test(f.toString('latin1')) : a[1][8] === 163652, a); }
  } catch (e) { T(aka.length ? '（前の 赤で 続かない）' : '場面が 最後まで 走る', false, String((e && e.message) || e).slice(0, 300)); } finally { await c.close(); }
  return { n, aka };
}
let warui = 0;
if (WAZA) { for (const k of Object.keys(KOWASHI)) { const r = await hashiru(k); const ok = r.aka.length > 0 && !r.aka.some((x) => x.startsWith('場面が')); if (!ok) warui++; console.log((ok ? '  ✓ 壊すと 赤（' + r.aka.length + '）：' : '  ✗ 見逃し：') + k); } }
else { const r = await hashiru(''); warui = r.aka.length; console.log('[yomi-kara-2d1b-furi-ui ' + ENG + '] ' + (warui ? '赤 ' + warui : '緑（' + r.n + '本）')); }
await browser.close(); srv.close(); process.exit(warui ? 1 : 0);
