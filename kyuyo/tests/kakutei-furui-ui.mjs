/* kakutei-furui-ui.mjs — ★確定の 前の 確かめの 間の 覆い を 実ブラウザで 見る★（KAKUTEI-FURUI 決め3・K4）
 *  本物の kyuyo/index.html を 配り、倉庫の 口は 空（端末だけ）＝★外への 通信は 全部 切る★。確かめの 返事だけ 試験が 握る。
 *  見る 事＝①板が 画面の 全部を 覆う・窓より 下・字 ②覆いの 間は 打てない・押せない（inert が 効かない 古い iPhone の 形でも）
 *    ③窓の OK は 押せる ④返事・例外・10秒の どの 終わり方でも 覆いが 外れる ⑤今月の 確定の 道も 同じ
 *  額と 倉庫の 行は kakutei-furui.test.mjs（jsdom）が 見る。
 *  使い方: node kyuyo/tests/kakutei-furui-ui.mjs [webkit|chromium] [--waza]  （★WebKit は webkit.yml で 数える★）
 */
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { borrow, launch } from '../../scripts/_borrow-playwright.mjs';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const ENG = process.argv.includes('chromium') ? 'chromium' : 'webkit', WAZA = process.argv.includes('--waza');
const kind = await borrow('kakutei-furui-ui', ENG);
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };
const KOWASHI = {   /* 配る 時だけ 壊す（repo の 字は 変えない） */
  ita: ['document.body.appendChild(el);\n  }\n  /* ★覆いを 外す★', '}\n  /* ★覆いを 外す★'],
  sakidori: ['window.addEventListener(n, _ooiTomeru, true);', ''],
  hazusu: ['if(o.el.parentNode) o.el.parentNode.removeChild(o.el);', ''] };
const srv = http.createServer((q, s) => {
  const m = /^\/(_\w*)(\/.*)$/.exec(new URL(q.url, 'http://x').pathname), u = m ? decodeURIComponent(m[2]) : '/nai', p = path.join(ROOT, u);
  if (/supa-config|supabase-js/.test(u)) { s.writeHead(200, { 'content-type': 'text/javascript' }); return s.end(''); }
  if (!fs.existsSync(p) || fs.statSync(p).isDirectory()) { s.writeHead(404); return s.end(); }
  let b = fs.readFileSync(p); const w = KOWASHI[m[1].slice(1)];
  if (w && /kyuyo\/js\/app\.js$/.test(u)) { const j = String(b); if (j.split(w[0]).length !== 2) { console.log('✗ 壊す 所が 1か所で ない：' + w[0]); process.exit(1); } b = j.replace(w[0], () => w[1]); }
  s.writeHead(200, { 'content-type': MIME[path.extname(p)] || 'application/octet-stream' }); s.end(b);
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const O = 'http://127.0.0.1:' + srv.address().port, browser = await launch('kakutei-furui-ui', kind, undefined, ENG);
let pass = 0, fail = 0;
const T = (n, ok, m) => { if (ok) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + ' — ' + JSON.stringify(m)); } };

async function hiraku(w, h, { kowasu = '', furuiIphone = false } = {}) {
  const c = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: true });
  await c.route('**/*', (r) => r.request().url().startsWith(O) ? r.continue() : r.abort());
  const p = await c.newPage();
  await p.addInitScript((furui) => {
    if (!localStorage.getItem('payslip_state_v1')) localStorage.setItem('payslip_state_v1', JSON.stringify({ v: 1, company: {}, month: '2026-04', confirmed: {}, onboardDone: true,
      employees: ['p1', 'p2'].map((id) => ({ id, name: '人' + id, payType: '月給', base: '250000', pref: '東京' })) }));
    /* inert を 知らない 古い iPhone の 形＝付けても 何も 起きない */
    if (furui) { const s = Element.prototype.setAttribute; Element.prototype.setAttribute = function (n, v) { return n === 'inert' ? undefined : s.call(this, n, v); }; }
  }, furuiIphone);
  await p.goto(O + '/_' + kowasu + '/kyuyo/index.html', { waitUntil: 'domcontentloaded' });
  await p.click('.bn[data-scr="scr-input"]'); await p.waitForSelector('#input-list .econf');
  await p.evaluate(() => {
    window.__gyou = []; window.__yobi = 0;
    Store.saishinKa = () => { window.__yobi++; return new Promise((ok, ng) => { window.__kotae = ok; window.__nage = ng; }); };
    const moto = Store.savePayslip.bind(Store); Store.savePayslip = (ym, id, d, k, m) => { if (d.confirmed) window.__gyou.push(id + ':' + d.shikyuTotal); return moto(ym, id, d, k, m); };
  });
  const mita = () => p.evaluate(() => {
    const o = document.querySelector('.kt-ooi'), W = innerWidth, H = innerHeight, ji = document.querySelector('.kt-ooi-ji');
    const r = ji && ji.getBoundingClientRect();
    return { ooi: !!o, zen: !!o && [[2, 2], [W - 3, 2], [2, H - 3], [W - 3, H - 3], [W / 2, H / 2], [W / 2, 20], [W / 2, H - 20]].every(([x, y]) => { const e = document.elementFromPoint(x, y); return e && o.contains(e); }),
      ji: ji ? ji.textContent : '', jiNaka: !!r && r.left >= 0 && r.right <= W && r.top >= 0 && r.bottom <= H, inert: document.querySelectorAll('[inert]').length, main: !!document.querySelector('main.main[inert]'),
      hako: [...document.querySelectorAll('#input-list .econf')].map((x) => x.checked), ran: (document.querySelector('#input-list .icard input.ic-in') || {}).value, mado: [...document.querySelectorAll('.ui-modal-b')].map((x) => x.textContent), gyou: window.__gyou, yobi: window.__yobi, haba: document.documentElement.scrollWidth };
  });
  return { c, p, mita, hako: () => p.click('#input-list .econf'), nokori: (m) => m.ooi || m.inert > 0,
    /* 覆いの 間に 打つ・押す（マウスは 板の 上から＝座標で 押す） */
    ijiru: async () => {
      const z = await p.evaluate(() => { const e = document.querySelector('#input-list .icard input.ic-in'), b = document.querySelectorAll('#input-list .econf')[1]; if (!e || !e.offsetParent) return null; e.focus(); const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
      if (!z) throw new Error('打つ欄が 見えて いない＝測れない');
      await p.keyboard.type('7'); await p.keyboard.press('Tab'); await p.keyboard.type('8'); await p.mouse.click(z.x, z.y);
    } };
}
const matsu = (p) => p.waitForFunction(() => !document.querySelector('.kt-ooi'), null, { timeout: 13000 });

if (WAZA) {
  { const g = await hiraku(390, 844, { kowasu: 'ita' }); await g.hako(); const m = await g.mita(); T('--waza 板を 出さないと「全部 覆う」が 赤に なる', !m.zen, m); await g.c.close(); }
  { const g = await hiraku(390, 844, { kowasu: 'sakidori', furuiIphone: true }); await g.hako(); const a = (await g.mita()).ran; await g.ijiru(); const b = (await g.mita()).ran; T('--waza 先取りを 外すと 古い iPhone の 形で 打ててしまう', a !== b, { a, b }); await g.c.close(); }
  { const g = await hiraku(390, 844, { kowasu: 'hazusu' }); await g.hako(); await g.p.evaluate(() => window.__kotae({ k: 'saishin' })); await g.p.waitForTimeout(400); const m = await g.mita(); T('--waza 外し忘れると 覆いが 残る', m.ooi, m); await g.c.close(); }
} else {
  for (const [w, h] of [[280, 653], [390, 844], [820, 1180], [1280, 800]]) for (const furuiIphone of [false, true]) {
    const na = w + '幅' + (furuiIphone ? '・inert の 無い 形' : ''), g = await hiraku(w, h, { furuiIphone }), m0 = await g.mita();
    await g.hako(); const m = await g.mita();
    T(na + '：板が 全部を 覆う・字「確かめています」が 画面の 中・箱は まだ 付かない・幅が 増えない', m.zen && m.ji === '確かめています' && m.jiNaka && !m.hako[0] && m.haba <= m0.haba && (furuiIphone || m.main), m);
    await g.ijiru(); const k = await g.mita();
    T(na + '：覆いの 間は 打てない・押せない・確かめは 1回', k.ran === m0.ran && !k.hako[0] && !k.hako[1] && k.yobi === 1 && k.gyou.length === 0 && k.mado.length === 0, k);
    await g.p.evaluate(() => window.__kotae({ k: 'saishin' })); await matsu(g.p); await g.p.waitForTimeout(300); const e = await g.mita();
    T(na + '：最新の 返事で 外れて その 人だけ 確定（250,000）', !g.nokori(e) && e.gyou.join() === 'p1:250000' && e.hako.filter(Boolean).length === 1, e);
    await g.c.close();
  }
  { const g = await hiraku(390, 844); await g.p.click('[data-confirm-month]'); await g.p.click('.ui-modal-btn.primary'); await g.p.waitForSelector('.kt-ooi', { state: 'attached' }); const m = await g.mita(); await g.ijiru();
    await g.p.evaluate(() => window.__kotae({ k: 'saishin' })); await matsu(g.p); await g.p.waitForTimeout(600); const e = await g.mita();
    T('今月を 確定：覆い→2人とも 250,000', m.zen && m.gyou.length === 0 && !g.nokori(e) && [...new Set(e.gyou)].sort().join() === 'p1:250000,p2:250000', { m, e }); await g.c.close(); }
  { /* 覆いの 間に 別の 返事で 窓が 出た 形（台帳の 取り込み 等と 同じ 部品の 形） */
    const g = await hiraku(390, 844); await g.hako();
    await g.p.evaluate(() => { const o = document.createElement('div'); o.className = 'ui-modal-ov'; o.innerHTML = '<div class="ui-modal-card"><div class="ui-modal-btns"><button class="ui-modal-btn primary">OK</button></div></div>'; o.querySelector('button').addEventListener('click', () => { window.__oshita = true; o.remove(); }); document.body.appendChild(o); });
    await g.p.waitForTimeout(250); await g.p.click('.ui-modal-btn.primary', { timeout: 4000 }).catch(() => null); const ok = await g.p.evaluate(() => window.__oshita === true);
    T('覆いの 間に 出た 窓の OK は 押せる（板より 上）', ok && (await g.mita()).ooi, ok); await g.c.close(); }
  for (const [na, f, ji] of [['違う', () => window.__kotae({ k: 'chigau' }), /^まだ確定していません。\n別の画面か端末で変更されています。/], ['例外', () => window.__nage(new Error('x')), /^まだ確定していません。\n通信を確かめて/], ['10秒', () => {}, /^まだ確定していません。\n通信を確かめて/]]) {
    const g = await hiraku(390, 844); await g.hako(); await g.p.evaluate(f); await matsu(g.p); await g.p.waitForSelector('.ui-modal-b'); const e = await g.mita();
    T(na + '：覆いが 外れ 窓1枚・確定0・箱なし', !g.nokori(e) && e.mado.length === 1 && ji.test(e.mado[0]) && e.gyou.length === 0 && !e.hako[0], e);
    await g.p.click('.ui-modal-btn.primary'); await g.ijiru(); const u = await g.mita(); T(na + '：窓を 閉じたら また 打てる', u.ran !== e.ran, { a: e.ran, b: u.ran }); await g.c.close();
  }
}
await browser.close(); srv.close();
console.log('\n' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
