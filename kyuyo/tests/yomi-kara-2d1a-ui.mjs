/* yomi-kara-2d1a-ui.mjs — ★賞与の［確定］［Web公開］＝倉庫を 読み直し、最後に 画面に 描いた 額と 同じ 時だけ 進む★を 実ブラウザで 見る（2027-01-02 YOMI-KARA-2D-1a v4）
 *  本物の kyuyo/index.html を 配り、倉庫の 口は 空（端末だけ）＝★外への 通信は 全部 切る★。読み直しの 返事と、保存・公開に 渡った 物だけ 試験が 握る。
 *  見る 事（額の 組み合わせ・番号・歯止めは yomi-kara-2d1a.test.mjs が 見る。ここは 本物の 指・焦点・覆い・窓の 字だけ）
 *    1 賞与額を 打ち、焦点を 残したまま［確定］を タップ＝保存0・「画面が変わりました…」→ もう一度で 新しい 額
 *    2 読み直しの 間＝覆いが 全部を 塞ぐ・他の 釦も 欄も 効かない・続けて 2度 タップしても 読みも 保存も 1回
 *    3 前月の 行が 変わって いた＝「…計算し直しました…」が 見切れず、後ろの 額も 新しい → もう一度で 確定
 *    4 Web公開：1人を 選んだまま → 確認の 窓 → 別の 人が 変わって いた＝全員に 戻る → もう一度で 公開
 *    5 圏外＝「まだ出していません。」・保存0・公開0    6 窓の 字と 釦が 280・375・440幅と 横向きで 見切れ0
 *  手計算（東京・2026-07支給・甲・扶養0・介護なし 30歳）… 社保＝健保 4.925%・支援金 0.115%・厚年 9.15%・雇用 0.5%
 *    賞与20万・前月22万：社保 9,850+230+18,300+1,000＝29,380／170,620×4.084%＝6,968 ⇒ 手取り 163,652
 *    賞与20万・前月29万：社保 29,380／170,620×6.126%＝10,452 ⇒ 手取り 160,168
 *    賞与40万・前月22万：社保 19,700+460+36,600+2,000＝58,760／341,240×4.084%＝13,936 ⇒ 手取り 327,304
 *  使い方: node kyuyo/tests/yomi-kara-2d1a-ui.mjs [webkit|chromium] [--waza] [--e=絵の置き場]  （★数えるのは webkit.yml★・--waza＝守りを 1つずつ 外して 見分けるか）
 */
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { borrow, launch } from '../../scripts/_borrow-playwright.mjs';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const ENG = process.argv.includes('chromium') ? 'chromium' : 'webkit', WAZA = process.argv.includes('--waza');
const EDIR = (process.argv.find((x) => x.startsWith('--e=')) || '').slice(4);
const KOWASHI = {   /* 配る 時だけ 壊す（repo の 字は 変えない） */
  ato: ['function bonusTashikame(E, gamen, dasu){\n    if(_ooi) return;\n    var ae=document.activeElement; if(ae && ae!==document.body && ae.blur) ae.blur();',
    'function bonusTashikame(E, gamen, dasu){\n    if(_ooi) return;\n    var ae=document.activeElement; if(ae && ae!==document.body && ae.blur) ae.blur(); E=_bmEgaita;'],   /* 焦点を 外した 後の 額と 比べる */
  ooi: ['_ooiDasu(); p=Promise.resolve(bySouko(ym));', 'p=Promise.resolve(bySouko(ym));'],   /* 覆いを 出さない */
  onaji: ["(bmKekka(hyou)!==E.ji?'naotta':null)", 'null'],   /* 読み直した 額と 比べない */
  zenin: ["state._printEmpId=null; var sel=$('#p-emp'); if(sel) sel.value='__all';", ''],   /* 全員に 戻さない */
  oru: ["b.className='ui-modal-b'; b.textContent=opts.msg;", "b.className='ui-modal-b'; b.textContent=opts.msg; b.style.whiteSpace='nowrap';"] };
const APPSRC = fs.readFileSync(path.join(ROOT, 'kyuyo/js/app.js'), 'utf8');
for (const [a] of Object.values(KOWASHI)) if (APPSRC.split(a).length !== 2) { console.log('✗ 壊す 所が 1か所で ない：' + a); process.exit(1); }
const kind = await borrow('yomi-kara-2d1a-ui', ENG);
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
const O = 'http://127.0.0.1:' + srv.address().port, browser = await launch('yomi-kara-2d1a-ui', kind, undefined, ENG);
let pass = 0, fail = 0;
const T = (n, ok, m) => { if (ok) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + ' — ' + JSON.stringify(m)); } };
/* 1場面が 転んでも 後ろを 見る（転んだ 場面は 赤） */
const B = async (n, f) => { const g = []; try { await f(async (...a) => { const x = await hiraku(...a); g.push(x); return x; }); } catch (e) { T(n + '：場面が 最後まで 走る', false, String((e && e.message) || e).slice(0, 300)); } finally { for (const x of g) await x.c.close(); } };

const KAWATTA = '画面が変わりました。額を見て、もう一度押してください', NAOTTA = '前月の給与か今年度の賞与が変わっていたので、計算し直しました。額を見て、もう一度押してください';
const KENGAI = 'まだ出していません。\n通信を確かめて、もう一度押してください', KOUKAI = /^この月の明細を、従業員のWeb明細に公開します。/;
const gyou = (k, o) => [['K', k], ['O', o]].map(([id, kazei]) => ({ id: 'ps_2026-06_' + id, ym: '2026-06', employee_id: id, data: { kind: 'monthly', confirmed: true, kazei, net: 1 } }));
const MAE = gyou(220000, 220000), K29 = gyou(290000, 220000), O29 = gyou(220000, 290000);
const KAKU = '[data-confirm-bonus]', PUB = '#b-webpub', BA = '[data-ba="K"]', OK = '.ui-modal-btn.primary';

async function hiraku(te, o = {}) {   /* te＝'タッチ' か 'マウス'。初めの 読みは すぐ 返し、★押した 後の 読み直しだけ★ 握る */
  const ta = te === 'タッチ', c = await browser.newContext({ viewport: { width: o.w || 390, height: o.h || 844 }, hasTouch: ta, isMobile: ta });
  await c.route('**/*', (r) => r.request().url().startsWith(O) ? r.continue() : r.abort());
  const p = await c.newPage(); p.setDefaultTimeout(15000);
  await p.addInitScript(() => {
    if (localStorage.getItem('payslip_state_v1')) return;
    const hito = (id, name) => ({ id, name, pref: '東京都', birthYmd: '1996-01-01', joinYmd: '2015-04-01', payType: '月給', base: '300000', fuyou: '0', taxClass: 'ko' });
    localStorage.setItem('payslip_state_v1', JSON.stringify({ v: 1, month: '2026-07', confirmed: {}, onboardDone: true, company: { name: '試しの会社' },
      bonus: { payYm: '2026-07', payDay: '2026-07-10', byEmp: { K: { amount: '200000', prevAfter: '', ytd: '' }, O: { amount: '200000', prevAfter: '', ytd: '' } } }, employees: [hito('K', '甲野'), hito('O', '乙野')] }));
  });
  await p.goto(O + '/_' + (o.kowasu || '') + '/kyuyo/index.html', { waitUntil: 'load' });
  await p.waitForFunction(() => window.Store && document.querySelector('.bn[data-scr="scr-input"]'));
  await p.evaluate((mae) => {
    const d = window.__deta = { kaku: [], pub: [] }; window.__yomi = []; window.__mae = mae;
    Store.kakuKuchi = () => 'u1'; Store.bonusKakuteiOf = async () => ({ uid: 'u1', rows: [] });
    Store.getPayslipsTashika = () => window.__mae ? Promise.resolve(window.__mae) : new Promise((ok, ng) => { window.__yomi.push({ ok, ng }); });
    Store.savePayslip = async (ym, id, data, kind) => { if (kind === 'bonus') d.kaku.push(id + ':' + data.net); return { ok: true }; };
    Store.publishMeisai = async (items) => { d.pub.push(items.map((x) => x.employeeId + ':' + x.data.person.net).join()); }; Store.listMeisaiPub = async () => [];
  }, MAE);
  const machi = (ms) => p.waitForTimeout(ms);
  const g = { c, p, ta, machi,
    nigiru: () => p.evaluate(() => { window.__mae = null; }),
    nyuryoku: async () => { await p.click('.bn[data-scr="scr-input"]'); await p.click('.imode[data-imode="bonus"]'); await p.waitForFunction((s) => { const b = document.querySelector('#bonus-view ' + s); return b && !b.disabled; }, KAKU); await g.nigiru(); },
    insatsu: async () => { await p.click('.bn[data-scr="scr-print"]'); await p.click('.pmode[data-pmode="bonus"]'); await g.shitaeMatsu(['甲野', '乙野', '163,652'], []); await g.nigiru(); },
    shitae: () => p.evaluate(() => { const d = document.querySelector('#frame').contentDocument; return d && d.body ? d.body.textContent : ''; }),
    shitaeMatsu: (aru, nai) => p.waitForFunction(([a, n]) => { const d = document.querySelector('#frame').contentDocument, t = d && d.readyState !== 'loading' && d.body ? d.body.textContent : ''; return a.every((x) => t.includes(x)) && !n.some((x) => t.includes(x)); }, [aru, nai]),
    /* 押す 点＝物の 真ん中。上に 別の物が 在れば 転ばせる（届いて いない 押しを「出ない」と 数えない） */
    ten: async (s) => { const t = await p.evaluate((q) => { const e = document.querySelector(q); if (!e) return { ue: '無い' }; if (!e.closest('.ui-modal-ov')) e.scrollIntoView({ block: 'center', behavior: 'instant' });
      const r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, f = document.elementFromPoint(x, y); return { x, y, ue: e === f || e.contains(f) ? '' : f ? f.outerHTML.slice(0, 80) : 'null' }; }, s);
      if (t.ue) throw new Error('押す 所に 届かない ' + s + '：' + t.ue); return t; },
    utsu: (t) => ta ? p.touchscreen.tap(t.x, t.y) : p.mouse.click(t.x, t.y),
    osu: async (s) => { await g.utsu(await g.ten(s)); await machi(120); },
    kaesu: async (rows) => { await p.evaluate((r) => { const y = window.__yomi[window.__yomi.length - 1]; if (!y) throw new Error('読み直しが 始まって いない'); if (r) y.ok(r); else y.ng(new TypeError('Failed to fetch')); }, rows); await machi(120); },
    /* ★iPhone の 形★＝釦を 押しても 焦点が 欄から 動かない（Safari の 釦は 焦点を 取らない）。click は 焦点が 残った まま 届く */
    iphone: () => p.evaluate(() => window.addEventListener('mousedown', (e) => { if (e.target.closest('button')) e.preventDefault(); }, true)),
    /* 欄を 本当に 押して 全部 選び、打つ。焦点は 残す */
    gakuUtsu: async (v) => { await g.osu(BA); await p.evaluate((s) => { const e = document.querySelector(s); e.focus(); e.setSelectionRange(0, e.value.length); }, BA); await p.keyboard.type(v); },
    mita: () => p.evaluate(() => { const q = (s) => document.querySelector(s); return { mado: [...document.querySelectorAll('.ui-modal-b')].map((x) => x.textContent), ooi: document.querySelectorAll('.kt-ooi').length, inert: document.querySelectorAll('[inert]').length,
      yomi: window.__yomi.length, kaku: window.__deta.kaku, pub: window.__deta.pub, fuda: (q('#app-toast') || {}).textContent || '', net: [...document.querySelectorAll('#bonus-view .acc-net')].map((x) => x.textContent), ran: (q('[data-ba="K"]') || {}).value, gamen: (q('.screen.active') || {}).id, hito: q('#p-emp').value }; }),
    e: async (na) => { if (EDIR) { fs.mkdirSync(EDIR, { recursive: true }); await p.screenshot({ path: path.join(EDIR, ENG + '_' + na + '.png') }); } } };
  return g;
}
const hako = (m, ji) => m.mado.length === 1 && (ji instanceof RegExp ? ji.test(m.mado[0]) : m.mado[0] === ji);
const mada = (m) => !m.kaku.length && !m.pub.length;
const hazureta = (m) => !m.ooi && !m.inert;

/* ── 1 打った まま 確定 ── */
async function s1(te, iphone, kowasu) {
  const na = '1 ' + ENG + ' ' + te + (iphone ? '・焦点が 動かない 形（iPhone）' : ''); let r = null;
  await B(na, async (aku) => {
    const g = await aku(te, { kowasu }); await g.nyuryoku(); if (iphone) await g.iphone(); await g.gakuUtsu('400000');
    const mae = await g.p.evaluate((s) => ({ shoten: document.activeElement === document.querySelector(s), net: document.querySelector('#bonus-view .acc-net').textContent }), BA);
    await g.osu(KAKU); const m = await g.mita(); if (!kowasu) await g.e('1_' + te + (iphone ? '_iphone' : '')); r = m; if (kowasu) return;
    T(na + '：押す 前は 焦点が 欄に 在り、額は 古いまま（手取り 163,652）', mae.shoten && mae.net === '¥163,652', mae);
    /* ★普通の 押し方は click が 来ない事が 在る★＝押し始めで 欄の 焦点が 外れ、change が 釦ごと 描き直す（2D-1a より 前から・別件 KAKUTEI-MUGON）。
       ここで 守るのは「見て いない 額で 保存しない」＝窓は 出るなら この字だけ。焦点が 動かない 形では 必ず 窓が 出る。 */
    T(na + '：打った まま 確定＝保存0・公開0・読み直しも しない・' + (iphone ? '「画面が変わりました」' : '窓は 出るなら「画面が変わりました」だけ'), mada(m) && m.yomi === 0 && (hako(m, KAWATTA) || (!iphone && !m.mado.length)) && hazureta(m), m);
    T(na + '：後ろの 額は 新しい（手取り 327,304）', m.net.join() === '¥327,304,¥163,652' && m.ran === '400000', m);
    if (m.mado.length) await g.osu(OK);
    await g.osu(KAKU); await g.kaesu(MAE); const k = await g.mita();
    T(na + '：もう一度＝新しい 額で 1回 保存', k.kaku.join() === 'K:327304,O:163652' && k.yomi === 1 && !k.mado.length && hazureta(k), k); });
  return r;
}
/* ── 2 読み直しの 間の 覆い・2度 タップ ── */
async function s2(te, kowasu) {
  const na = '2 ' + ENG + ' ' + te; let r = null;
  await B(na, async (aku) => {
    const g = await aku(te, { kowasu }); await g.nyuryoku(); const t = await g.ten(KAKU);
    await g.utsu(t); await g.utsu(t); await g.machi(120);   /* 続けて 2度 */
    const a = await g.mita(), zen = await g.p.evaluate(() => { const o = document.querySelector('.kt-ooi'), W = innerWidth, H = innerHeight, x = [2, W * .25, W / 2, W * .75, W - 3], y = [2, H * .2, H * .4, H * .6, H * .8, H - 3]; return !!o && x.every((i) => y.every((j) => o.contains(document.elementFromPoint(i, j)))); });
    if (!kowasu) await g.e('2_' + te);
    /* 覆いの 上から 他の 釦と 欄の 所を 押し、打つ */
    for (const s of ['.bn[data-scr="scr-print"]', '.imode[data-imode="monthly"]', BA]) { const z = await g.p.evaluate((q) => { const e = document.querySelector(q); if (!e || !e.getClientRects().length) return null; e.scrollIntoView({ block: 'center', behavior: 'instant' }); const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, s); if (z) await g.utsu(z); else if (!kowasu) throw new Error('押す 所が 無い ' + s); await g.machi(40); }
    await g.p.keyboard.type('9'); await g.p.keyboard.press('Enter'); await g.machi(60);
    const b = await g.mita(); r = { zen, a, b }; if (kowasu) return;
    T(na + '：覆い 1枚が 画面の 全部を 塞ぐ・読み直しは 1回・まだ 保存0', zen && a.ooi === 1 && a.yomi === 1 && mada(a) && !a.mado.length, { zen, a });
    T(na + '：覆いの 間は 他の 釦も 欄も 効かない', b.gamen === 'scr-input' && b.ran === '200000' && b.net.length === 2 && b.yomi === 1 && mada(b) && !b.mado.length, b);
    await g.kaesu(MAE); const k = await g.mita();
    T(na + '：返事で 覆いが 外れ、保存は 1人 1回だけ', k.kaku.join() === 'K:163652,O:163652' && hazureta(k) && !k.mado.length, k);
    T(na + '：確定の 中の 公開も 1回だけ・同じ 額', k.pub.join('／') === 'K:163652,O:163652', k); });
  return r;
}
/* ── 窓の 見切れ（字・釦・窓の 枠） ── */
const kireru = (g) => g.p.evaluate(() => {
  const W = innerWidth, H = innerHeight, kire = [], card = document.querySelector('.ui-modal-card,.kt-ooi-ji'); if (!card) return { kire: ['窓が 無い'] };
  const q = card.getBoundingClientRect(), soto = (r, o) => r.left < o.left - .5 || r.right > o.right + .5 || r.top < o.top - .5 || r.bottom > o.bottom + .5, me = { left: 0, top: 0, right: W, bottom: H };
  if (soto(q, me)) kire.push(['枠が 画面の 外', Math.round(q.left), Math.round(q.top), Math.round(q.right), Math.round(q.bottom)]);
  for (const e of [card, ...card.querySelectorAll('.ui-modal-t,.ui-modal-b,.ui-modal-btn')]) {
    const n = e.textContent.slice(0, 16), h = e.getBoundingClientRect(), r = document.createRange(); r.selectNodeContents(e);
    for (const x of r.getClientRects()) if (x.width && (soto(x, h) || soto(x, me))) kire.push([n, '字', Math.round(x.left), Math.round(x.right), Math.round(h.right)]);
    if (e.scrollWidth > e.clientWidth + 1 || (e.tagName !== 'BUTTON' && e.scrollHeight > e.clientHeight + 1)) kire.push([n, 'scroll', e.scrollWidth, e.clientWidth, e.scrollHeight, e.clientHeight]);   /* 釦の 高さは 見えない 押す所（::after 44px）が はみ出す＝字の 矩形で 見る */
    if (e.tagName === 'BUTTON') { const f = document.elementFromPoint(h.left + h.width / 2, h.top + h.height / 2); if (f !== e) kire.push([n, '被る']); } }
  return { kire, W, H };
});
/* ── 3 前月の 行が 変わって いた ── */
async function s3(te) {
  const na = '3 ' + ENG + ' ' + te;
  await B(na, async (aku) => {
    const g = await aku(te); await g.nyuryoku(); await g.osu(KAKU); await g.kaesu(K29); const m = await g.mita(), k = await kireru(g); await g.e('3_' + te);
    T(na + '：保存0・「…計算し直しました…」が 見切れず 出る', mada(m) && hako(m, NAOTTA) && !k.kire.length && hazureta(m), { m, k });
    T(na + '：後ろの 額も 新しい（手取り 160,168・もう1人は 163,652）', m.net.join() === '¥160,168,¥163,652', m);
    await g.osu(OK); await g.osu(KAKU); await g.kaesu(K29); const n = await g.mita();
    T(na + '：もう一度＝画面の 額で 確定', n.kaku.join() === 'K:160168,O:163652' && !n.mado.length && hazureta(n), n); });
}
/* ── 4 Web公開・1人を 選んだまま 別の 人が 変わって いた ── */
async function s4(te, kowasu) {
  const na = '4 ' + ENG + ' ' + te; let r = null;
  await B(na, async (aku) => {
    const g = await aku(te, { kowasu }); await g.insatsu(); await g.p.selectOption('#p-emp', '0'); await g.shitaeMatsu(['甲野', '163,652'], ['乙野']);
    await g.osu(PUB); const a = await g.mita(); await g.osu(OK); const b = await g.mita(); await g.kaesu(O29); await g.machi(200); const m = await g.mita(), k = await kireru(g); r = { m, ji: await g.shitae() }; if (kowasu) return; await g.e('4_' + te);
    T(na + '：確認の 窓 → はい → 覆い・読み直し 1回・まだ 公開0', hako(a, KOUKAI) && a.yomi === 0 && a.hito === '0' && b.ooi === 1 && b.yomi === 1 && !b.mado.length && mada(b), { a, b });
    T(na + '：別の 人が 変わって いた＝公開0・「…計算し直しました…」・全員の 表示に 戻る', mada(m) && hako(m, NAOTTA) && !k.kire.length && m.hito === '__all' && hazureta(m), { m, k });
    await g.shitaeMatsu(['甲野', '163,652', '乙野', '160,168'], []); T(na + '：下絵に 2人の 新しい 額', true);
    await g.osu(OK); await g.osu(PUB); await g.osu(OK); await g.kaesu(O29); const n = await g.mita();
    T(na + '：もう一度＝画面の 額で 1回 公開', n.pub.join('／') === 'K:163652,O:160168' && !n.kaku.length && !n.mado.length && hazureta(n) && n.fuda.startsWith('2名の賞与明細をWeb公開しました'), n); });
  return r;
}
/* ── 5 圏外 ── */
async function s5(te) {
  const na = '5 ' + ENG + ' ' + te;
  await B(na, async (aku) => {
    const g = await aku(te); await g.nyuryoku(); await g.osu(KAKU); await g.kaesu(null); const m = await g.mita(); await g.e('5_kakutei_' + te);
    T(na + '：確定＝保存0・公開0・「まだ出していません。」・額は そのまま', mada(m) && hako(m, KENGAI) && hazureta(m) && m.net.join() === '¥163,652,¥163,652', m);
    await g.osu(OK); await g.osu(KAKU); await g.kaesu(MAE); const n = await g.mita(); T(na + '：電波が 戻って もう一度＝確定', n.kaku.join() === 'K:163652,O:163652' && !n.mado.length, n); });
  await B(na + '・公開', async (aku) => {
    const g = await aku(te); await g.insatsu(); await g.osu(PUB); await g.osu(OK); await g.kaesu(null); const m = await g.mita(); await g.e('5_koukai_' + te);
    T(na + '：Web公開＝公開0・「まだ出していません。」', mada(m) && hako(m, KENGAI) && hazureta(m), m); });
}
/* ── 6 見切れ ── */
async function s6(w, h) {
  const na = '6 ' + ENG + ' ' + w + '×' + h;
  await B(na, async (aku) => {
    const g = await aku('タッチ', { w, h }), miru = async (jo, ji) => { const m = await g.mita(), k = await kireru(g); await g.e('6_' + w + 'x' + h + '_' + jo); T(na + '・' + jo + '＝見切れ0', !k.kire.length && (ji ? hako(m, ji) : m.ooi === 1), { k, mado: m.mado }); };
    await g.nyuryoku(); await g.osu(KAKU); await miru('覆い'); await g.kaesu(null); await miru('圏外', KENGAI); await g.osu(OK);
    await g.osu(KAKU); await g.kaesu(K29); await miru('直っていた', NAOTTA); await g.osu(OK);
    await g.iphone(); await g.gakuUtsu('400000'); await g.osu(KAKU); await miru('変わった', KAWATTA); await g.osu(OK);
    await g.p.click('.bn[data-scr="scr-print"]'); await g.p.click('.pmode[data-pmode="bonus"]'); await g.machi(100); if (await g.p.evaluate(() => window.__yomi.length > 2)) await g.kaesu(K29);
    await g.shitaeMatsu(['甲野', '乙野'], []); await g.osu(PUB); await miru('公開の 確認', KOUKAI); });
}

if (WAZA) {
  const a = await s1('タッチ', true, 'ato'); T('--waza 1 焦点を 外した 後の 額と 比べると、打った まま 確定でも 止まらず 読み直しへ 進む', !!a && !a.mado.length && a.yomi === 1, a);
  const b = await s2('タッチ', 'ooi'); T('--waza 2 覆いを 出さないと 塞がらず、2度 タップで 読み直しが 2回・他の 釦も 効く', !!b && !b.zen && b.a.yomi >= 2 && b.b.gamen !== 'scr-input', b);
  const c = await s4('タッチ', 'onaji'); T('--waza 4 読み直した 額と 比べないと 古い 額の まま 公開される', !!c && c.m.pub.join() === 'K:163652,O:163652', c && c.m);
  const d = await s4('タッチ', 'zenin'); T('--waza 4 全員に 戻さないと、変わった 人が 画面に 出ない', !!d && d.m.hito === '0' && !d.ji.includes('乙野'), d && d.m);
  await B('--waza 6', async (aku) => { const g = await aku('タッチ', { w: 280, h: 653, kowasu: 'oru' }); await g.nyuryoku(); await g.osu(KAKU); await g.kaesu(K29); const k = await kireru(g); T('--waza 6 窓の 字が 折れないと 280幅で 見切れる', k.kire.length > 0, k); });
} else {
  for (const te of ['タッチ', 'マウス']) { await s1(te); await s1(te, true); await s2(te); await s3(te); await s4(te); await s5(te); }
  for (const [w, h] of [[280, 653], [375, 667], [440, 956], [653, 280], [844, 390]]) await s6(w, h);
}
await browser.close(); srv.close();
console.log('\n[yomi-kara-2d1a-ui ' + ENG + '] ' + pass + ' passed, ' + fail + ' failed'); process.exit(fail || !pass ? 1 : 0);
