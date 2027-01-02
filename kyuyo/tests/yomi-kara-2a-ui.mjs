/* yomi-kara-2a-ui.mjs — ★賞与の 読みが 終わる 瞬間に、打っている字・押しかけの指・作り途中の 下絵が どうなるか★を 実ブラウザで 見る（2027-01-02 YOMI-KARA-2A の i・i2・k・l）
 *  本物の kyuyo/index.html を 配り、倉庫の 口は 空（端末だけ）＝★外への 通信は 全部 切る★。前月・年度の 読みの 返事と、外へ 出た物の 数だけ 試験が 握る。
 *  見る 事（1回で タッチと マウスの 両方＝chromium と webkit で 4通り）
 *    i  読み終わりに 支給日・追加項目名・委託者の 欄を 打って いる／変換中＝字と 欄が 残り、押せるのは［額を出す］だけ。押せない 確定・全銀を 1回 タップ＝出ない／［額を出す］→ 次の 1回で 出る
 *    i2 押し始めてから 離すまでに 読みが 終わる＝その 1回では 出ない・次の 1回で 出る（確定・全銀 × 未定の人／委託だけ＝初めから 押せる釦）
 *    key 古い 押し始めが 残って いても Enter・Space で 確定・全銀が 出る
 *    k  本物の iframe（srcdoc）＝下絵と PDF の 頁に 額・作り途中に 押したら 焼かない・出来たら 押せる・在っては いけない 字が 3画面に 0・押せない 釦の 時は 訳の 字が 必ず 在る
 *    l  280〜440幅と 横向き × 3画面 × 読み中・読めない・［額を出す］＝見切れ0
 *  手計算（東京・2026-12・介護なし・扶養0・賞与50万・前月20万）… 社保 73,450／源泉 426,550×4.084%＝17,420 ⇒ 手取り 409,130
 *  ★WebKit の タッチは「離す前」を 止める 口が 無い★＝押し始め（pointerdown）の 中で 返事を 返す。変換中も WebKit は 合図（compositionstart）だけ＝本物の 変換は chromium で 見る。
 *  使い方: node kyuyo/tests/yomi-kara-2a-ui.mjs [webkit|chromium] [--waza]  （★数えるのは webkit.yml★・--waza＝守りを 1つずつ 外して 見分けるか）
 */
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { borrow, launch } from '../../scripts/_borrow-playwright.mjs';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const ENG = process.argv.includes('chromium') ? 'chromium' : 'webkit', WAZA = process.argv.includes('--waza');
const KOWASHI = {   /* 配る 時だけ 壊す（repo の 字は 変えない） */
  kaku: ['if(!muri && byUtteru()){', 'if(false){'],                                   /* 打って いても 描き直す */
  oshi: ['|| !!(_oshiIma && _oshiIma[doko]!==ima)', ''],                              /* 押し始めの 番号を 見ない */
  kagi: ["window.addEventListener('keydown',function(){ _oshi=null; },true);", ''],   /* 鍵盤でも 古い 押し始めと 比べる */
  shitae: ["if(!n || n.content!==String(state._shitae.no) || d.readyState==='loading'){", 'if(false){'],   /* 下絵の 番号を 見ない */
  gaku: ["gk=function(v){ return c.yomiMae?YM:yen(v); }", 'gk=function(v){ return yen(v); }'],   /* 未定の 人にも 額を 出す */
  oru: ["' class=\"cr-warn\" style=\"margin:8px 0\"'", "' class=\"cr-warn\" style=\"margin:8px 0;white-space:nowrap\"'"] };
const APPSRC = fs.readFileSync(path.join(ROOT, 'kyuyo/js/app.js'), 'utf8');
for (const [a] of Object.values(KOWASHI)) if (APPSRC.split(a).length !== 2) { console.log('✗ 壊す 所が 1か所で ない：' + a); process.exit(1); }
const kind = await borrow('yomi-kara-2a-ui', ENG);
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
const O = 'http://127.0.0.1:' + srv.address().port, browser = await launch('yomi-kara-2a-ui', kind, undefined, ENG);
let pass = 0, fail = 0;
const T = (n, ok, m) => { if (ok) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + ' — ' + JSON.stringify(m)); } };
/* 1場面が 転んでも 後ろを 見る（転んだ 場面は 赤） */
const B = async (n, f) => { const g = []; try { await f(async (...a) => { const x = await hiraku(...a); g.push(x); return x; }); } catch (e) { T(n + '：場面が 最後まで 走る', false, String((e && e.message) || e).slice(0, 300)); } finally { for (const x of g) await x.c.close(); } };

const YOMI = '前月の給与と今年度の賞与を読み込んでいます', NG = '前月の給与か今年度の賞与を読めないので、賞与を計算できません。';
const KINSHI = /NaN|undefined|¥0(?![\d,])|月額表|見直して|対象者なし|計算できなかった|未取得です/;   /* 未定の 人の 画面に 在っては いけない 字 */
const GYOU = [{ id: 'ps_2026-11_K', ym: '2026-11', employee_id: 'K', data: { kind: 'monthly', confirmed: true, kazei: 200000, net: 1 } }];
const NET = '409,130', KAKU = '[data-confirm-bonus]', ZEN = '#b-zengin', DASU = '.screen.active [data-gaku-dasu]', MOU = '.screen.active [data-yomi-mou]';

async function hiraku(te, o = {}) {   /* te＝'タッチ' か 'マウス' */
  const ta = te === 'タッチ', c = await browser.newContext({ viewport: { width: o.w || 390, height: o.h || 844 }, hasTouch: ta, isMobile: ta });
  await c.route('**/*', (r) => r.request().url().startsWith(O) ? r.continue() : r.abort());
  const p = await c.newPage(); p.setDefaultTimeout(15000);
  await p.addInitScript((itaku) => {
    if (localStorage.getItem('payslip_state_v1')) return;
    const furi = { furiBankNo: '0001', furiBankName: 'ﾐｽﾞﾎ', furiBranchNo: '001', furiBranchName: 'ﾎﾝﾃﾝ', furiYokin: '普通', furiAccount: '1234567', furiKana: 'ｺｳﾉ' };
    localStorage.setItem('payslip_state_v1', JSON.stringify({ v: 1, month: '2026-12', confirmed: {}, onboardDone: true,
      company: { name: '試しの会社', furiCode: '0000000001', furiName: 'ﾀﾒｼ', furiBankName: 'ﾐｽﾞﾎ', furiBankNo: '0001', furiBranchName: 'ﾎﾝﾃﾝ', furiBranchNo: '001', furiYokin: '普通', furiAccount: '7654321' },
      bonus: { payYm: '2026-12', payDay: '2026-12-10', byEmp: { K: { amount: itaku ? '409130' : '500000', prevAfter: '', ytd: '' } } },
      employees: [Object.assign({ id: 'K', name: '甲野', pref: '東京都', birthYmd: '1990-01-01', joinYmd: '2015-04-01', payType: '月給', base: '300000', fuyou: '0', taxClass: 'ko' }, furi, itaku ? { employmentType: 'contractor' } : {})] }));
  }, !!o.itaku);
  await p.goto(O + '/_' + (o.kowasu || '') + '/kyuyo/index.html', { waitUntil: 'load' });
  await p.waitForFunction(() => window.Store && window.FileOut && window.Zengin && document.querySelector('.bn[data-scr="scr-input"]'));
  await p.evaluate(() => {
    const d = window.__deta = { kaku: [], zen: [], pdf: [] }; window.__yomi = []; 
    Store.kakuKuchi = () => 'u1'; Store.bonusKakuteiOf = async () => ({ uid: 'u1', rows: [] });
    /* ★出す 前の 確かめの 読み（覆いが 出て いる 間・YOMI-KARA-2D-1a）は 直ぐ 同じ 行を 返す★＝握るのは 画面の 読みだけ。門まで 進んだ 押しは 必ず 数に 出る */
    Store.getPayslipsTashika = () => (document.querySelector('.kt-ooi') && window.__saigo) ? Promise.resolve(JSON.parse(JSON.stringify(window.__saigo))) : new Promise((ok, ng) => { window.__yomi.push({ ok, ng }); });
    Store.savePayslip = async (ym, id, data, kind) => { if (kind === 'bonus') d.kaku.push(data.net); return { ok: true }; };
    Store.publishMeisai = async () => {}; Store.listMeisaiPub = async () => [];
    window.FileOut = { deliver: async (b) => { d.zen.push(String.fromCharCode(...new Uint8Array(b))); }, sharePdf: async () => ({}) };
    window.html2canvas = async (el) => { d.pdf.push(el.textContent); return { width: 794, height: 600, toDataURL: () => 'data:image/jpeg;base64,xx' }; };
    window.jspdf = { jsPDF: function () { this.addPage = this.addImage = this.save = () => {}; this.output = () => new Blob(['x']); } };
    window.__kaesu = (rows) => { const y = window.__yomi[window.__yomi.length - 1]; if (!y) throw new Error('読みが 始まって いない'); window.__saigo = rows || null; if (rows) y.ok(rows); else y.ng(new Error('わざと')); };
    /* ★app.js の 後に 繋ぐ★＝押し始めの 番号を 控えた 直後に 返事が 着く 形（WebKit の タッチ用） */
    window.addEventListener('pointerdown', () => { const f = window.__oshiDe; window.__oshiDe = null; if (!f) return; window.__owari = false; window.__clickMae = null; window.__kaesu(f); (async () => { for (let i = 0; i < 12; i++) await null; window.__owari = true; })(); }, true);
    window.addEventListener('click', () => { if (window.__clickMae === null) window.__clickMae = window.__owari; }, true);   /* click の 時に 描き直しが 済んで いたか */
  });
  const machi = (ms) => p.waitForTimeout(ms);
  const g = { c, p, ta, machi,
    nyuryoku: async () => { await p.click('.bn[data-scr="scr-input"]'); await p.click('.imode[data-imode="bonus"]'); await p.waitForSelector('#bonus-view ' + KAKU); },
    insatsu: async () => { await p.click('.bn[data-scr="scr-print"]'); await p.click('.pmode[data-pmode="bonus"]'); await p.waitForSelector('#b-print'); },
    furikomi: async () => { await g.insatsu(); await p.click('.bn[data-scr="scr-furikomi"]'); await p.waitForSelector(ZEN); },
    kaesu: async (rows) => { await p.evaluate((r) => window.__kaesu(r), rows); await machi(60); },
    /* 押す 点＝物の 真ん中。上に 別の物が 在れば 転ばせる（届いて いない 押しを「出ない」と 数えない）。押し始めが 画面に 届いたかも 後で 見る */
    ten: async (s) => { const t = await p.evaluate((q) => { const e = document.querySelector(q); if (!e) return { ue: '無い' }; e.scrollIntoView({ block: 'center', behavior: 'instant' });
      const r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, f = document.elementFromPoint(x, y); return { x, y, ue: e === f || e.contains(f) ? '' : f ? f.outerHTML.slice(0, 80) : 'null' }; }, s);
      if (t.ue) throw new Error('押す 所に 届かない ' + s + '：' + t.ue); return t; },
    osu: async (s) => { const t = await g.ten(s); if (ta) await p.touchscreen.tap(t.x, t.y); else await p.mouse.click(t.x, t.y); await machi(120); },
    /* 押し始め → 返事 → 離す。返り＝離す前に 返事が 着いたか */
    osuAida: async (s, rows) => {
      const t = await g.ten(s), n = await p.evaluate(() => window.__yomi.length); let tsuita = true;
      if (!ta) { await p.mouse.move(t.x, t.y); await p.mouse.down(); await g.kaesu(rows); await p.mouse.up(); }
      else if (ENG === 'chromium') { const d = await c.newCDPSession(p); await d.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: t.x, y: t.y }] }); await g.kaesu(rows); await d.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); }
      else { await p.evaluate((r) => { window.__oshiDe = r; }, rows); await p.touchscreen.tap(t.x, t.y); await machi(60); tsuita = await p.evaluate(() => { const nokori = !!window.__oshiDe; window.__oshiDe = null; return !nokori && window.__clickMae !== false; }); if (!tsuita) await g.kaesu(rows); }   /* 2度目の 返事は 無害（約束は 1回しか 決まらない） */
      await machi(150); return { tsuita, n }; },
    deta: () => p.evaluate(() => { const d = window.__deta; return { kaku: d.kaku, zen: d.zen.map((s) => (s.match(/0000409130/g) || []).length), pdf: d.pdf.map((s) => s.includes('409,130')) }; }),
    kazu: async (s) => { const d = await g.deta(); return s === KAKU ? d.kaku.length : d.zen.length; },
    /* 出た 1つの 額が 手計算と 同じ */
    seikai: async (s) => { const d = await g.deta(); return s === KAKU ? d.kaku.every((x) => x === 409130) : d.zen.every((x) => x > 0); },
    oseru: (s) => p.evaluate((q) => { const e = document.querySelector(q); return !!e && !e.disabled; }, s),
    ji: (s) => p.evaluate((q) => (document.querySelector(q) || {}).textContent || '', s) };
  return g;
}

/* ── i 打って いる 間に 読み終わる ── */
const RAN = [
  { na: '支給日', sel: '[data-bn="payDay"]', ji: '2026-12-2', kaku: KAKU, aku: 'nyuryoku' },
  { na: '追加項目名', sel: '[data-bsaddl="K"]', ji: '特別賞与', kaku: KAKU, aku: 'nyuryoku' },
  { na: '委託者名', sel: '#furi-box [data-fc="furiName"]', ji: 'ﾃｽﾄ', kaku: ZEN, aku: 'furikomi' } ];
async function utsu(g, r, henkan) {   /* 欄を 本当に 押して 全部 選び、打つ */
  await g.osu(r.sel); await g.p.evaluate((s) => { const e = document.querySelector(s); window.__e = e; e.focus(); e.setSelectionRange(0, e.value.length); }, r.sel);
  if (!henkan) await g.p.keyboard.type(r.ji);
  else if (ENG === 'chromium') { g.cdp = await g.c.newCDPSession(g.p); await g.cdp.send('Input.imeSetComposition', { text: r.ji, selectionStart: r.ji.length, selectionEnd: r.ji.length }); }
  else await g.p.evaluate((v) => { const e = window.__e; e.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true })); e.value = v; e.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true })); }, r.ji);
  await g.machi(30);
}
const nokori = (g, r) => g.p.evaluate(([s, t, d]) => { const e = document.querySelector(s), b = (q) => { const x = document.querySelector(q); return !!x && !x.disabled; };
  return { onaji: e === window.__e && document.activeElement === e, v: e && e.value, dasu: document.querySelectorAll(d).length, oseru: [t, '.screen.active #b-furixlsx', '.screen.active [data-yomi-mou]'].filter(b) }; }, [r.sel, r.kaku, DASU]);
const nokotta = (m, r) => m.onaji && m.v === r.ji && m.dasu === 1 && !m.oseru.length;
async function i(te, r, henkan, michi) {
  const na = 'i ' + ENG + ' ' + te + '・' + r.na + (henkan ? '・変換中' : '') + '・' + (michi === 'dasu' ? '［額を出す］から' : '押せない釦から');
  await B(na, async (aku) => {
    const g = await aku(te); await g[r.aku](); await utsu(g, r, henkan); await g.kaesu(GYOU);
    const m = await nokori(g, r); T(na + '：字と 欄が 残り、押せるのは［額を出す］だけ', nokotta(m, r), m);
    if (henkan && michi === 'dasu') {   /* 変換を 決める */
      if (ENG === 'chromium') await g.cdp.send('Input.insertText', { text: r.ji }); else await g.p.evaluate(() => window.__e.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true })));
      await g.machi(60); const k = await nokori(g, r); T(na + '：変換を 決めても 残る', nokotta(k, r), k); }
    if (michi !== 'dasu') { await g.osu(r.kaku); T(na + '：1回目の タップでは 出ない', (await g.kazu(r.kaku)) === 0, await g.deta()); }
    if (await g.p.$(DASU)) await g.osu(DASU);   /* 支給日は 欄を 離れた 所で 描き直る＝もう 無い 事が 在る */
    const s = { oseru: await g.oseru(r.kaku), ji: await g.ji(r.kaku === ZEN ? ZEN : '#bonus-view'), v: await g.p.$eval(r.sel, (e) => e.value), dasu: !!(await g.p.$(DASU)), deta: await g.kazu(r.kaku) };
    T(na + '：額と 釦が 出て、打った 字も 残る', s.oseru && s.ji.includes('¥' + NET) && s.v === r.ji && !s.dasu && s.deta === 0, { ...s, ji: s.ji.slice(-200) });
    await g.osu(r.kaku); T(na + '：次の 1回で 出る（手取り 409,130）', (await g.kazu(r.kaku)) === 1 && await g.seikai(r.kaku), await g.deta()); });
}
/* ── i2 押し始めと 離すの 間に 読み終わる ── */
async function i2(te, kaku, itaku, kowasu) {
  const na = 'i2 ' + ENG + ' ' + te + '・' + (kaku === KAKU ? '確定' : '全銀') + '・' + (itaku ? '委託だけ（初めから 押せる釦）' : '未定の人（押せない釦）'); let r = null;
  await B(na, async (aku) => {
    const g = await aku(te, { itaku, kowasu }); await g[kaku === KAKU ? 'nyuryoku' : 'furikomi'](); const mae = await g.oseru(kaku), a = await g.osuAida(kaku, GYOU); r = { mae, ...a, deta: await g.kazu(kaku), fuda: await g.ji('#app-toast') };
    if (kowasu) return;
    /* 押せない 釦は 押し始めを 画面に 伝えない エンジンが 在る＝その 時は 離した 後に 返す（字で 出す）。押せる 釦で 届かなければ 測れて いない＝赤 */
    if (!a.tsuita) console.log('    （' + na + '：押し始めが 画面に 届かない＝返事は 離した 後）');
    T(na + '：その 1回では 出ない', mae === itaku && (a.tsuita || !itaku) && r.deta === 0, r);
    await g.osu(kaku); T(na + '：次の 1回で 出る', (await g.kazu(kaku)) === 1 && await g.seikai(kaku), await g.deta()); });
  return r;
}
/* ── Enter・Space ── */
async function key(te, kaku, kowasu) {
  const na = 'key ' + ENG + ' ' + te + '・' + (kaku === KAKU ? '確定' : '全銀'); let r = null;
  await B(na, async (aku) => {
    const g = await aku(te, { kowasu }); await g[kaku === KAKU ? 'nyuryoku' : 'furikomi'](); const osu = async (k) => { await g.p.evaluate((s) => document.querySelector(s).focus(), kaku); await g.p.keyboard.press(k); await g.machi(120); return g.kazu(kaku); };
    const mi = await osu('Enter');   /* 読み中＝押せない */
    await g.p.evaluate(() => document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, isPrimary: true })));   /* click に ならなかった 押し始めが 残る */
    await g.kaesu(GYOU); const en = await osu('Enter'), sp = await osu('Space'); r = { mi, en, sp, fuda: await g.ji('#app-toast') };
    if (!kowasu) T(na + '：読み中の Enter は 出ない・読めた 後は Enter で 1つ・Space で もう1つ', mi === 0 && en === 1 && sp === 2 && await g.seikai(kaku), r); });
  return r;
}
/* ── k 本物の iframe ── */
const shitae = (g) => g.p.evaluate(() => { const d = document.querySelector('#frame').contentDocument, m = d && d.querySelector('meta[name="shitae-no"]'); return { no: m && m.content, ji: d && d.body ? d.body.textContent : '' }; });
const matsuPrint = (g) => g.p.waitForFunction((n) => { const b = document.querySelector('#b-print'), d = document.querySelector('#frame').contentDocument; return !b.disabled && d && d.body && d.body.textContent.includes(n); }, NET);
/* 画面に 見えて いる 字（印刷は 下絵の 中も） */
const gamenJi = async (g, na) => na === '印刷' ? (await shitae(g)).ji + '／' + await g.ji('#p-stale') + '／' + await g.ji('#b-print') : g.ji(na === '振込' ? '#furi-box' : '#bonus-view');
const GAMEN = [['入力', 'nyuryoku', KAKU], ['印刷', 'insatsu', '#b-print'], ['振込', 'furikomi', ZEN]];
async function tochuu(g) {   /* ★人を 選び直した その場で 押す★＝新しい 下絵は まだ 読み込まれて いない（同じ 拍の 中なので 速い 機械でも 必ず 作り途中） */
  await matsuPrint(g); await g.p.evaluate(() => { const s = document.querySelector('#p-emp'), b = document.querySelector('#b-print'); s.value = '0'; s.dispatchEvent(new Event('change', { bubbles: true })); b.disabled = false; b.click(); });
  await g.machi(20); const r = { pdf: (await g.deta()).pdf.length, fuda: await g.ji('#app-toast') }; await g.machi(200); r.ato = (await g.deta()).pdf.length; return r; }
async function k(te) {
  const a = 'k ' + ENG + ' ' + te;
  await B(a + '・印刷', async (aku) => {
    const g = await aku(te); await g.insatsu(); await g.machi(200); const m = await shitae(g), b = await g.ji('#b-print');
    T(a + '・印刷を 直接 開く＝下絵は「—」・押せない・読み中の 字', (m.ji.match(/—/g) || []).length >= 6 && !m.ji.includes(NET) && !(await g.oseru('#b-print')) && b === '印刷 / PDF保存（読み込み中です）' && (await g.ji('#p-stale')).includes(YOMI), { b, ji: m.ji.slice(0, 200) });
    await g.kaesu(null); await g.osu(MOU); await g.kaesu(GYOU); await matsuPrint(g); const ato = await shitae(g);
    T(a + '・読めない →［もう一度］→ 読み終わり＝下絵に 額・新しい 番号', ato.ji.includes('¥' + NET) && !KINSHI.test(ato.ji) && Number(ato.no) > Number(m.no), { mae: m.no, no: ato.no, ji: ato.ji.slice(0, 200) });
    await g.osu('#b-print'); await g.machi(200); const d = (await g.deta()).pdf; T(a + '・PDF の 頁に 額（1枚）', d.length === 1 && d[0], d); });
  await B(a + '・作り途中', async (aku) => {
    const g = await aku(te); await g.insatsu(); await g.kaesu(GYOU); const r = await tochuu(g);
    T(a + '・下絵が 作り途中で 押す＝焼かない', r.pdf === 0 && r.ato === 0 && r.fuda === '明細の紙を作っています。少し待ってからもう一度押してください', r);
    await matsuPrint(g); await g.osu('#b-print'); await g.machi(200); const d = (await g.deta()).pdf; T(a + '・出来たら 押せる', d.length === 1 && d[0], d); });
  await B(a + '・振込', async (aku) => {
    const g = await aku(te); await g.furikomi(); const m = await g.ji(ZEN); await g.kaesu(GYOU); const s = await g.ji(ZEN);
    T(a + '・振込を 開く → 読み終わり＝額と 釦', m === '全銀ファイル（読み込み中です）' && s === '全銀ファイル（1件 ¥' + NET + '）' && await g.oseru(ZEN), { m, s }); });
  for (const [na, f, b] of GAMEN) await B(a + '・字 ' + na, async (aku) => {
    const g = await aku(te); await g[f](); await g.machi(200);
    for (const [jo, ji, mou] of [['読み中', YOMI, 0], ['読めない', NG, 1]]) {
      if (mou) { await g.kaesu(null); await g.machi(150); }
      const z = await gamenJi(g, na), m = { kinshi: z.match(KINSHI), akai: await g.p.$$eval('#bonus-view .icard .cr-warn', (x) => x.length), oseru: await g.oseru(b), kai: z.split(ji).length - 1, mou: await g.p.$$eval(MOU, (x) => x.length) };
      T(a + '・' + na + '・' + jo + '＝在っては いけない 字 0・赤い箱 0・押せない 訳の 字が 1つ', !m.kinshi && m.akai === 0 && !m.oseru && m.kai === 1 && m.mou === mou, m); } });
}
/* ── l 見切れ ── */
const mita = (g) => g.p.evaluate(() => {
  const W = document.documentElement.clientWidth, kire = [], S = '.screen.active ', els = [...document.querySelectorAll(S + '[data-yomiji],' + S + '[data-yomiji] button,' + S + '[data-confirm-bonus],' + S + '#b-zengin,' + S + '#b-furixlsx,' + S + '#b-print')].filter((e) => e.textContent && e.getClientRects().length);
  for (const e of els) {
    const n = e.textContent.slice(0, 24), h = e.getBoundingClientRect(), oya = e.parentElement.getBoundingClientRect(), r = document.createRange(); r.selectNodeContents(e);
    for (const x of r.getClientRects()) if (x.width && (x.left < Math.max(0, h.left) - 0.5 || x.right > Math.min(W, h.right) + 0.5)) kire.push([n, '字', Math.round(x.left), Math.round(x.right), Math.round(h.right)]);
    if (h.left < Math.max(0, oya.left) - 0.5 || h.right > Math.min(W, oya.right) + 0.5) kire.push([n, '箱', Math.round(h.left), Math.round(h.right), Math.round(oya.right)]);
    if (e.scrollWidth > e.clientWidth + 1) kire.push([n, 'scroll', e.scrollWidth, e.clientWidth]);
    if (e.tagName === 'BUTTON' && !e.disabled) { e.scrollIntoView({ block: 'center', behavior: 'instant' }); const q = e.getBoundingClientRect(), f = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2); if (f !== e && !e.contains(f)) kire.push([n, '被る', f && f.id]); }
  }
  return { kire, kazu: els.length, yomiji: (document.querySelector(S + '[data-yomiji]') || {}).textContent || '', haba: document.documentElement.scrollWidth, W };
});
async function l(te, w, h) {
  for (const [na, f] of GAMEN) { const a = 'l ' + ENG + ' ' + w + '×' + h + '・' + na; await B(a, async (aku) => {
    const g = await aku(te, { w, h }), r = {}; await g[f](); await g.machi(150); r['読み中'] = await mita(g); await g.kaesu(null); await g.machi(150); r['読めない'] = await mita(g);
    if (na !== '印刷') { await g.osu(MOU); await g.p.focus(na === '入力' ? '[data-bn="payDay"]' : '#furi-box [data-fc="furiCode"]'); await g.kaesu(GYOU); r['額を出す'] = await mita(g); await g.osu(DASU); } else { await g.osu(MOU); await g.kaesu(GYOU); await matsuPrint(g); }
    const ok = await mita(g), ji = { 読み中: YOMI, 読めない: NG + ' もう一度', 額を出す: '額を出す' };   /* 横幅は 読めた 後と 比べる（元から 在る 欄の 幅は 別の 網が 見る） */
    for (const [jo, m] of Object.entries(r)) T(a + '・' + jo + '＝見切れ0', m.yomiji === ji[jo] && m.kazu >= 2 && !m.kire.length && m.haba <= Math.max(ok.haba, m.W), { ...m, okHaba: ok.haba });
    T(a + '・読めた＝見切れ0', ok.yomiji === '' && ok.kazu >= 1 && !ok.kire.length, ok); }); }
}

const TE = ['タッチ', 'マウス'];
if (WAZA) {
  const W = (n, f) => B('--waza ' + n, f);
  await W('kaku', async (aku) => { const g = await aku('タッチ', { kowasu: 'kaku' }); await g.nyuryoku(); await utsu(g, RAN[1], false); await g.kaesu(GYOU); const m = await nokori(g, RAN[1]); T('--waza 打って いても 描き直すと 欄が 残らない', !nokotta(m, RAN[1]) && !m.onaji, m); });
  for (const s of [KAKU, ZEN]) { const r = await key('マウス', s, 'kagi'); T('--waza 鍵盤で 古い 押し始めと 比べると Enter が 1回 無駄に なる（' + s + '）', !!r && r.en === 0, r); }
  /* 押し始めの 番号は タッチの chromium だけが 見分ける（指を 離した 所で 物を 当て直す＝描き直した 後の 釦に click が 乗る。他は ブラウザが click を 出さない） */
  if (ENG === 'chromium') for (const s of [KAKU, ZEN]) { const r = await i2('タッチ', s, true, 'oshi'); T('--waza 押し始めの 番号を 見ないと その 1回で 出る（' + s + '）', !!r && r.deta === 1, r); }
  await W('shitae', async (aku) => { const g = await aku('タッチ', { kowasu: 'shitae' }); await g.insatsu(); await g.kaesu(GYOU); const r = await tochuu(g); T('--waza 下絵の 番号を 見ないと 作り途中で 焼く', r.ato > 0, r); });
  await W('gaku', async (aku) => { const g = await aku('タッチ', { kowasu: 'gaku' }); await g.nyuryoku(); const z = await gamenJi(g, '入力'); T('--waza 未定の 人にも 額を 出すと 禁止の 字が 出る', KINSHI.test(z), z.slice(0, 400)); });
  await W('oru', async (aku) => { const g = await aku('タッチ', { w: 280, h: 653, kowasu: 'oru' }); await g.nyuryoku(); await g.kaesu(null); const m = await mita(g); T('--waza 字が 折れないと 280幅で 見切れる', m.kire.length > 0, m); });
} else {
  for (const te of TE) {
    for (const r of RAN) for (const henkan of [false, true]) for (const michi of ['dasu', 'osenai']) await i(te, r, henkan, michi);
    for (const s of [KAKU, ZEN]) { for (const itaku of [false, true]) await i2(te, s, itaku); await key(te, s); }
    await k(te);
  }
  for (const [w, h] of [[280, 653], [320, 568], [360, 740], [390, 844], [440, 956], [653, 280], [844, 390]]) await l('タッチ', w, h);
}
await browser.close(); srv.close();
console.log('\n[yomi-kara-2a-ui ' + ENG + '] ' + pass + ' passed, ' + fail + ' failed'); process.exit(fail || !pass ? 1 : 0);
