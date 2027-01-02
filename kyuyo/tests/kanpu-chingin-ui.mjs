/* kanpu-chingin-ui.mjs — ★還付金が 入っているか 分からない 給与の 知らせと 窓を 実ブラウザで★（KANPU-CHINGIN）
 *   労働保険・月額変更・算定の 知らせ、Excel の 前の 確かめ、自動入力の 窓の 字が 幅280〜440・横向きで 切れない（額の 正しさは kanpu-chingin.test.mjs）
 * 使い方: node kyuyo/tests/kanpu-chingin-ui.mjs webkit|chromium [--waza] [--e=絵の 置き場] */
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { borrow, launch } from '../../scripts/_borrow-playwright.mjs';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const ENG = process.argv.includes('chromium') ? 'chromium' : 'webkit', WAZA = process.argv.includes('--waza');
const EDIR = (process.argv.find((x) => x.startsWith('--e=')) || '').slice(4);
if (EDIR) fs.mkdirSync(EDIR, { recursive: true });
const KOWASHI = {
  oru: ['<div class="cr-warn kanpu-fumei" style="margin:0 0 10px;overflow-wrap:anywhere">', '<div class="cr-warn kanpu-fumei" style="margin:0 0 10px;white-space:nowrap">'],
  dasanai: ['note+kanpuFumeiHTML(kanpuFumei(withData),', 'note+kanpuFumeiHTML([],'],
  mado: ['kanpuTashikame(kanpuFumeiRoudou(rsum),', 'kanpuTashikame([],'],
};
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
const O = 'http://127.0.0.1:' + srv.address().port, browser = await launch('kanpu-chingin-ui', await borrow('kanpu-chingin-ui', ENG), undefined, ENG);
const HABA = [[280, 653], [320, 568], [360, 740], [390, 844], [440, 956], [844, 390]];
async function hashiru(kowasu) {
  const aka = []; let n = 0; const T = (na, ok, m) => { n++; if (!ok) aka.push(na); if (!kowasu) console.log((ok ? '  ✓ ' : '  ✗ ') + na + (ok ? '' : ' — ' + JSON.stringify(m))); };
  const c = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    await c.route('**/*', (r) => r.request().url().startsWith(O) ? r.continue() : r.abort());
    const p = await c.newPage(); p.setDefaultTimeout(15000);
    await p.addInitScript(() => {
      if (localStorage.getItem('payslip_state_v1')) return;
      localStorage.setItem('payslip_state_v1', JSON.stringify({ v: 1, month: '2026-07', confirmed: {}, onboardDone: true, company: { name: '試しの会社', pref: 'tokyo' }, employees: [{ id: 'K', name: '甲野 太郎', pref: '東京都', payType: '月給', base: '300000' }] }));
    });
    await p.goto(O + '/_' + (kowasu || '') + '/kyuyo/index.html', { waitUntil: 'load' });
    await p.waitForFunction(() => !!window.__PAYSLIP_TEST);
    await p.waitForTimeout(300);
    /* 4人×4〜6月。本物の compute の 出しから 確定済みの 行を 作る（所得税還付金＝名前だけでは 還付の 行と 決められない） */
    await p.evaluate(() => {
      const A = window.__PAYSLIP_TEST, st = A.state, J = (x) => JSON.parse(JSON.stringify(x)), recs = [];
      const mk = (id, name) => Object.assign(A.defEmp(), { id, name, base: '300000', pref: '東京', birthYmd: '1985-05-05', joinYmd: '2015-04-01', fuyou: 0, shikyu: [], shaho: { henkoYm: '2026-04', fixedChanged: true, prevHyojun: 280000, months: [] } });
      st.employees = [mk('K', '長宗我部 権左衛門之助'), mk('O', '勅使河原 キャサリン'), mk('P', 'Christopher-Montgomery Wolfeschlegelstein'), mk('Q', '丙野 花子')];
      for (const e of st.employees) for (const ym of ['2026-04', '2026-05', '2026-06']) {
        const m = st.month; st.month = ym; const r = A.compute(Object.assign(J(e), { shikyu: [{ label: '所得税還付金', value: '15000' }] })); st.month = m;
        recs.push({ ym, employee_id: e.id, data: J({ kind: 'monthly', confirmed: true, paymentDays: 20, name: e.name, shikyuTotal: r.shikyuTotal, genbutsuTotal: 0, shikyu: r.shikyu, kojo: r.kojo, kojoTotal: r.kojoTotal, net: r.net }) });
      }
      Store.getPayslipsTashika = (a, b) => Promise.resolve(recs.filter((r) => r.ym >= a && r.ym <= b).map(J));
      window.__deta = 0; PayslipXlsx.downloadSheets = () => { window.__deta++; };
    });
    const osu = (q) => p.evaluate((s) => { const b = document.querySelector(s); if (!b) throw new Error('釦が 無い ' + s); b.click(); }, q);
    const e = async (na) => { if (EDIR && !kowasu) await p.screenshot({ path: path.join(EDIR, na + '.png') }); };
    /* 字の 行が 箱と 画面から 出ない・見えている。知らせを 隠した 時より 頁が 横に 伸びない */
    const hakaru = (q) => p.evaluate((s) => { const W = document.documentElement.clientWidth, out = [], el = [...document.querySelectorAll(s)].filter((x) => x.getBoundingClientRect().width).pop();
      if (!el) return ['見えない ' + s];
      const b = el.getBoundingClientRect(), r = document.createRange(); r.selectNodeContents(el); let gyo = 0;
      for (const k of r.getClientRects()) if (k.width) { gyo++; if (k.left < -0.5 || k.right > W + 0.5 || k.right > b.right + 1 || k.left < b.left - 1) { out.push(['切れる', k.left, k.right, W]); break; } }
      if (!gyo) out.push('字が 無い');
      const de = document.documentElement, ari = de.scrollWidth, d = el.style.display; el.style.display = 'none'; const nashi = de.scrollWidth; el.style.display = d; if (ari > nashi) out.push(['頁が 伸びる', nashi, ari]);
      return out; }, q);
    const mado = '.ui-modal-ov';
    const madoHakaru = (ji) => p.evaluate(([s, ji]) => { const ov = [...document.querySelectorAll(s)].pop(), W = document.documentElement.clientWidth, H = window.innerHeight; if (!ov || !ov.textContent.includes(ji)) return ['窓が 無い'];
      const out = [], r = document.createRange(); r.selectNodeContents(ov); for (const k of r.getClientRects()) if (k.width && (k.left < -0.5 || k.right > W + 0.5 || k.top < -0.5 || k.bottom > H + 0.5)) { out.push([k.left, k.right, k.top, k.bottom, W, H]); break; }
      return out; }, [mado, ji]);
    const tojiru = (ji) => p.evaluate(([s, ji]) => { const b = [...document.querySelectorAll(s + ' button')].filter((x) => x.textContent.trim() === ji).pop(); if (!b) throw new Error('窓の 釦が 無い ' + ji); b.click(); }, [mado, ji]);
    await osu('.bn[data-scr="scr-list"]'); await osu('.seg-b[data-view="cho"]');
    for (const [v, na] of [['roudou', '労働保険'], ['gekkaku', '月額変更'], ['santei', '算定']]) {
      await p.setViewportSize({ width: 390, height: 844 }); await osu('[data-cho="' + v + '"]');
      await p.waitForSelector('#view-cho .kanpu-fumei', { timeout: 5000 }).catch(() => {});
      const ji = await p.evaluate(() => { const x = document.querySelector('#view-cho .kanpu-fumei'); return x ? x.textContent : ''; });
      T(na + '＝知らせが 出る・3人＋ほか1人・5月の 行', ji.includes('2026年5月') && ji.includes('ほか1人') && ji.includes('引く前の額です'), ji); if (!ji) continue;
      for (const [w, h] of HABA) { await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(60); const k = await hakaru('#view-cho .kanpu-fumei'); T(na + ' 幅' + w + '×' + h + '＝切れ 0', k.length === 0, k);
        await p.evaluate(() => document.querySelector('#view-cho .kanpu-fumei').scrollIntoView({ block: 'center' })); await e('shirase_' + v + '_' + w); }
    }
    await p.setViewportSize({ width: 390, height: 844 }); await osu('[data-cho="roudou"]'); await p.waitForSelector('[data-choxlsx="roudou"]', { state: 'attached' });
    await osu('[data-choxlsx="roudou"]'); await p.waitForTimeout(100);
    for (const [w, h] of HABA) { await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(60); const k = await madoHakaru('引く前の額のまま出しますか'); T('Excel の 前の 窓 幅' + w + '×' + h + '＝切れ 0', k.length === 0, k); await e('mado_excel_' + w); }
    T('答える 前は 出ない', await p.evaluate(() => window.__deta === 0)); await tojiru('キャンセル'); await p.waitForTimeout(100);
    T('キャンセル＝出ない', await p.evaluate(() => window.__deta === 0));
    /* 標準報酬の 自動入力（3か月ぶん 分からない＝一番 長い 字） */
    await p.evaluate(() => { const A = window.__PAYSLIP_TEST, st = A.state; document.querySelectorAll('.ui-modal-ov').forEach((x) => x.remove()); st.employees[0].shaho.mode = 'auto'; st.open = { K: true, DK: true, DSKshaho: true }; A.renderEmpMaster();
      let b = document.querySelector('.sh-mode[data-mode="teiji"]'); if (!b) { b = document.createElement('button'); b.className = 'sh-mode'; b.dataset.mode = 'teiji'; document.querySelector('.mco').appendChild(b); } b.click(); });
    await p.waitForTimeout(200);
    for (const [w, h] of HABA) { await p.setViewportSize({ width: w, height: h }); await p.waitForTimeout(60); const k = await madoHakaru('4月・5月・6月の給与に還付金が入っているか分かりません'); T('自動入力の 窓 幅' + w + '×' + h + '＝切れ 0', k.length === 0, k); await e('mado_jidou_' + w); }
  } catch (x) { T(aka.length ? '（前の 赤で 続かない）' : '場面が 最後まで 走る', false, String((x && x.message) || x).slice(0, 300)); } finally { await c.close(); }
  return { n, aka };
}
let warui = 0;
if (WAZA) { for (const k of Object.keys(KOWASHI)) { const r = await hashiru(k); const ok = r.aka.length > 0 && !r.aka.some((x) => x.startsWith('場面が')); if (!ok) warui++; console.log((ok ? '  ✓ 壊すと 赤（' + r.aka.length + '）：' : '  ✗ 見逃し：') + k); } }
else { const r = await hashiru(''); warui = r.aka.length; console.log('[kanpu-chingin-ui ' + ENG + '] ' + (warui ? '赤 ' + warui : '緑（' + r.n + '本）')); }
await browser.close(); srv.close(); process.exit(warui ? 1 : 0);
