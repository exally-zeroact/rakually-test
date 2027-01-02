/* bonus-mieru-ui.mjs — ★賞与の「確定済み／未確定」の 字を 実ブラウザで 見る★（BONUS-MIERU v6 の M5・M9）
 *  本物の kyuyo/index.html を 配り、倉庫の 口は 空（端末だけ）＝★外への 通信は 全部 切る★。口の 名（kakuKuchi）と 読みの 返事だけ 試験が 握る。
 *  見る 事＝M5 支給日と 賞与額の 打ちかけ中に 返事が 着いても 欄の 値・焦点・字の 位置が 残る（前月・年度の 読みは 先に 済ませる）
 *    M9 280〜440幅と 横向きで、全部の 顔（確かめています・額・違います・空です・額が読めません・未確定・在籍の外・返事がまだ・読み込めません）が 見切れない
 *  どの 時に どの 字かは bonus-mieru.test.mjs（jsdom）が 見る。
 *  使い方: node kyuyo/tests/bonus-mieru-ui.mjs [webkit|chromium] [--waza]  （★WebKit は webkit.yml で 数える★）
 */
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { borrow, launch } from '../../scripts/_borrow-playwright.mjs';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const ENG = process.argv.includes('chromium') ? 'chromium' : 'webkit', WAZA = process.argv.includes('--waza');
const KOWASHI = {   /* 配る 時だけ 壊す（repo の 字は 変えない） */
  kaku: ['if(bonusDeteru()) mieru();', 'if(bonusDeteru()) renderBonus();'],   /* 返事で 画面を 丸ごと 描き直す 形＝打ちかけが 消える */
  oru: ['<div class="hint" data-bmieru="', '<div class="hint" style="white-space:nowrap" data-bmieru="'] };
const APPSRC = fs.readFileSync(path.join(ROOT, 'kyuyo/js/app.js'), 'utf8');
for (const [a] of Object.values(KOWASHI)) if (APPSRC.split(a).length !== 2) { console.log('✗ 壊す 所が 1か所で ない：' + a); process.exit(1); }
const kind = await borrow('bonus-mieru-ui', ENG);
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
const O = 'http://127.0.0.1:' + srv.address().port, browser = await launch('bonus-mieru-ui', kind, undefined, ENG);
let pass = 0, fail = 0;
const T = (n, ok, m) => { if (ok) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + ' — ' + JSON.stringify(m)); } };

/* 人は 業務委託＝控除なし ⇒ 手取り＝賞与額。行の net は 手で 置く */
const GAKU = { a: '12345678', b: '12345678', c: '', d: '300000', e: '300000' };
const GYOU = [['a', 12345678], ['b', 98765432], ['c', 12345678], ['d', null], ['x1', 1], ['x2', 1]].map(([id, net]) => ({ employee_id: id, data: { kind: 'bonus', net, confirmed: true } }));
async function hiraku(w, h, kowasu = '') {
  const c = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: true });
  await c.route('**/*', (r) => r.request().url().startsWith(O) ? r.continue() : r.abort());
  const p = await c.newPage();
  await p.addInitScript((gaku) => {
    if (!localStorage.getItem('payslip_state_v1')) localStorage.setItem('payslip_state_v1', JSON.stringify({ v: 1, company: {}, month: '2026-07', confirmed: {}, onboardDone: true,
      bonus: { payYm: '', payDay: '2026-07-10', byEmp: Object.fromEntries(Object.entries(gaku).map(([id, a]) => [id, { amount: a, prevAfter: '', ytd: '' }])) },
      employees: Object.keys(gaku).map((id) => ({ id, name: '人' + id, payType: '月給', base: '250000', pref: '東京', employmentType: 'contractor' })) }));
    const st = window.setTimeout; window.setTimeout = function (f, ms, ...a) { return st.call(window, f, ms === 30000 ? 300 : ms, ...a); };   /* 30秒を 0.3秒に */
  }, GAKU);
  await p.goto(O + '/_' + kowasu + '/kyuyo/index.html', { waitUntil: 'domcontentloaded' });
  await p.evaluate(() => { Store.kakuKuchi = () => 'u1'; window.__yomi = []; Store.bonusKakuteiOf = () => new Promise((ok, ng) => { window.__yomi.push({ ok, ng }); }); });
  await p.click('.bn[data-scr="scr-input"]'); await p.click('.imode[data-imode="bonus"]'); await p.waitForSelector('#bonus-view [data-ba="a"]');
  await p.waitForTimeout(300);   /* 前月・年度の 読み（loadBonusPrev／Ytd）が 済んで 描き直した 後から 測る */
  const kotae = async (rows) => { await p.evaluate((r) => { const x = window.__yomi[window.__yomi.length - 1]; if (r) x.ok({ uid: 'u1', rows: r }); else x.ng(new Error('x')); }, rows); await p.waitForTimeout(60); };
  const mita = () => p.evaluate(() => {
    const W = document.documentElement.clientWidth, waku = [], els = [document.querySelector('[data-bmieru-atama]'), ...document.querySelectorAll('[data-bmieru]')];
    for (const el of els) {
      if (!el || !el.textContent) continue;
      const r = document.createRange(); r.selectNodeContents(el); const ko = el.parentElement.getBoundingClientRect();
      for (const x of [...r.getClientRects(), ...[...el.querySelectorAll('button')].map((b) => b.getBoundingClientRect())]) if (x.width && (x.left < Math.max(0, ko.left) - 0.5 || x.right > Math.min(W, ko.right) + 0.5)) waku.push([el.textContent.slice(0, 30), Math.round(x.left), Math.round(x.right), Math.round(ko.right)]);
      if (el.scrollWidth > el.clientWidth + 1) waku.push([el.textContent.slice(0, 30), 'scroll', el.scrollWidth, el.clientWidth]);
    }
    const b = document.querySelector('[data-bmieru-mou]');
    /* この 字の せいで 画面の 横幅が 増えないか＝字を 隠した 時と 比べる（元から 在る 欄の 幅は 別の 網が 見る） */
    const ima = document.documentElement.scrollWidth; els.forEach((x) => { if (x) x.style.display = 'none'; }); const nashi = document.documentElement.scrollWidth; els.forEach((x) => { if (x) x.style.display = ''; });
    return { atama: (els[0] || {}).textContent, fuda: [...document.querySelectorAll('[data-bmieru]')].map((x) => x.textContent), waku, haba: ima - nashi, mou: b ? b.scrollWidth <= b.clientWidth + 1 && b.getBoundingClientRect().height < 60 : null };
  });
  return { c, p, kotae, mita };
}
const ATAMA = /^2026年7月支給：確定済み 4名・未確定 1名（\d\d:\d\d 確認）ほかに確定済み 2名（この月の在籍の外）/;
const FUDA = ['確定済み：手取り ¥12,345,678', '確定済み：手取り ¥98,765,432（今の欄の額と違います）', '確定済み：手取り ¥12,345,678（今の欄は空です。0円に直す時は 0 と入れて確定）', '確定済み：額が読めません', '未確定'];
/* 打ちかけ中に 返事＝欄の 値・焦点・字の 位置 */
async function uchikake(g, sel, ji) {
  await g.p.click('.imode[data-imode="monthly"]'); await g.p.click('.imode[data-imode="bonus"]');
  await g.p.evaluate((s) => { const e = document.querySelector(s); window.__e = e; e.focus(); e.setSelectionRange(0, e.value.length); }, sel);
  await g.p.keyboard.type(ji); await g.kotae(GYOU);
  return g.p.evaluate((s) => { const e = document.querySelector(s), a = document.activeElement; return { onaji: a === window.__e && e === window.__e, v: e.value, ichi: a && a.selectionStart, atama: document.querySelector('[data-bmieru-atama]').textContent }; }, sel);
}

if (WAZA) {
  { const g = await hiraku(390, 844, 'kaku'); const m = await uchikake(g, '[data-bn="payDay"]', '2026-07-2'); T('--waza 返事で 丸ごと 描き直すと 打ちかけが 消える', !m.onaji || m.v !== '2026-07-2', m); await g.c.close(); }
  { const g = await hiraku(280, 653, 'oru'); await g.kotae(GYOU); const m = await g.mita(); T('--waza 札が 折れない 形だと 280幅で 見切れる', m.waku.length > 0, m); await g.c.close(); }
} else {
  /* ★0円に 直す 人が 居る 時の 確定の 釦と 札★（SHOYO-ZERO-UE）＝空の 人に 0と 打つ */
  for (const [w, h] of [[280, 653], [360, 740], [440, 956], [653, 280]]) {
    const g = await hiraku(w, h); await g.kotae(GYOU);
    await g.p.evaluate(() => { const id = document.querySelectorAll('[data-bmieru]')[2].dataset.bmieru, x = document.querySelector('#bonus-view [data-ba="' + id + '"]'); x.value = '0'; x.dispatchEvent(new Event('input', { bubbles: true })); x.dispatchEvent(new Event('change', { bubbles: true })); });
    await g.kotae(GYOU); const m = await g.mita(), b = await g.p.evaluate(() => { const l = document.querySelectorAll('[data-confirm-bonus]'), x = l[0]; if (!x) return { n: 0 }; const r = x.getBoundingClientRect(), g = document.createRange(); g.selectNodeContents(x); const ji = [...g.getClientRects()].filter((q) => q.width);   /* 高さは 字の 矩形で 見る＝低い 釦は 見えない 押す所（::after 44px）が はみ出す */
      return { n: l.length, ji: x.textContent, soto: ji.filter((q) => q.left < r.left - .5 || q.right > r.right + .5 || q.top < r.top - .5 || q.bottom > r.bottom + .5).map((q) => [q.left, q.right, q.top, q.bottom].map(Math.round)), ok: ji.length > 0 && x.scrollWidth <= x.clientWidth + 1 && r.left >= 0 && r.right <= innerWidth }; });
    T('M9 ' + w + '×' + h + '：0と 打った 人の 札と 釦＝字の まま・見切れ0', m.fuda[2] === '確定済み：手取り ¥12,345,678（確定すると 0円に直します）' && !m.waku.length && m.haba <= 0 && b.n === 1 && b.ok && !b.soto.length && b.ji === 'この賞与を確定（年調・台帳に反映）・0円に直す 1名', { m, b }); await g.c.close();
  }
  for (const [w, h] of [[280, 653], [320, 568], [360, 740], [390, 844], [440, 956], [653, 280], [844, 390]]) {
    const na = w + '×' + h, g = await hiraku(w, h), m0 = await g.mita(); T('M9 ' + na + '：確かめています＝見切れ0', m0.atama === '確かめています' && !m0.waku.length && m0.haba <= 0, m0);
    await g.kotae(GYOU); const m = await g.mita(); T('M9 ' + na + '：札5つと 頭＝字の まま・見切れ0', ATAMA.test(m.atama) && m.fuda.join('|') === FUDA.join('|') && !m.waku.length && m.haba <= 0, m);
    await g.p.evaluate(() => { Store.savePayslip = () => new Promise(() => {}); document.querySelector('[data-confirm-bonus]').click(); }); await g.p.waitForTimeout(500); await g.kotae(GYOU);
    const t = await g.mita(); T('M9 ' + na + '：返事がまだ＋［もう一度］＝見切れ0', /保存の返事がまだ来ていません もう一度$/.test(t.atama) && t.mou === true && !t.waku.length && t.haba <= 0, t);
    await g.p.evaluate(() => document.querySelector('[data-bmieru-mou]').click()); await g.kotae(null); const n = await g.mita(); T('M9 ' + na + '：読み込めません＋［もう一度］＝見切れ0', n.atama === '確定済みか読み込めません もう一度' && n.fuda.join('') === '' && n.mou === true && !n.waku.length && n.haba <= 0, n);
    await g.c.close();
  }
  const g = await hiraku(390, 844);
  for (const [na, sel, ji] of [['支給日', '[data-bn="payDay"]', '2026-07-2'], ['賞与額', '[data-ba="e"]', '4567']]) {
    const m = await uchikake(g, sel, ji); T('M5 ' + na + 'の 打ちかけ中に 返事＝値・焦点・字の 位置が 残り、頭は 出る', m.onaji && m.v === ji && m.ichi === ji.length && ATAMA.test(m.atama), m);
  }
  await g.c.close();
}
await browser.close(); srv.close();
console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
