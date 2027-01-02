/* shoyo-okuri-kazu.test.mjs — ★賞与の 送りの 便（確定・公開・取り消し）を store の 1か所で 正しく 数える★（2027-01-02 SHOYO-OKURI-KAZU）
 * ★穴★ 便が まだ 飛んで いるかを どこも 数えて いない＝取り消しを 足すと、後から 着いた 便で 取り消した 明細が また 見える。
 * ★数は 試験の 側で 便を 握って 放して 数える★・通信なし（組み立ては yomi-kara-2d1b-furi と 同じ）。
 * 使い方: node kyuyo/tests/shoyo-okuri-kazu.test.mjs [--dake=^a] ／ --self-test（守りを 1つずつ 外して 赤に なるか） */
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url'; import { createRequire } from 'node:module';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const { JSDOM, VirtualConsole } = createRequire(import.meta.url)('jsdom');
const arg = (n) => (process.argv.find((a) => a.startsWith('--' + n + '=')) || '').slice(n.length + 3);
const yomu = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');
const machi = (ms) => new Promise((r) => setTimeout(r, ms));
const HTML = yomu('index.html');
const SRCS = [...HTML.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1].replace(/\?.*$/, '')).filter((s) => !/^https?:|supabase|supa-config|auth/.test(s)).map((s) => [s, yomu(s)]);
const J = (x) => JSON.parse(JSON.stringify(x));
const ERR = () => ({ data: null, error: { message: '倉庫の 失敗' }, count: null });
const KAWATTA = '画面が変わりました。額を見て、もう一度押してください', NAOTTA = '前月の給与か今年度の賞与が変わっていたので、計算し直しました。額を見て、もう一度押してください';
const MADA = 'まだ出していません。', TSUSHIN = '通信を確かめて、もう一度押してください', LOGIN = 'ログインし直してください', YOMI = '「もう一度 読み込む」を押してください', HIRAKI = '画面を開き直してください';
const T0 = '2026-01-01T00:00:00.000Z';
const hito = (id, o = {}) => ({ id, name: '甲野' + id, pref: '東京都', birthYmd: '1996-01-01', joinYmd: '2018-04-01', payType: '月給', base: '300000', fuyou: '0', taxClass: 'ko', furiBankNo: '0001', furiBranchNo: '001', furiAccount: '1234567', furiKana: 'ﾀﾒｼ', ...o });
const ps = (ym, id, kazei) => ({ id: 'ps_' + ym + '_' + id, ym, employee_id: id, data: { kind: 'monthly', confirmed: true, kazei, net: 1 } });
const psb = (ym, id, hyojun) => ({ id: 'psb_' + ym + '_' + id, ym, employee_id: id, data: { kind: 'bonus', confirmed: true, hyojun, net: 1, kazei: 999999 } });
const EN = (o = {}) => ({ amount: '200000', prevAfter: '', ytd: '', ...o });
const COMPANY = { name: '試しの会社', shiharaiBi: '25', furiCode: '0000000001', furiName: 'ﾀﾒｼ', furiBankNo: '0001', furiBranchNo: '001', furiAccount: '1234567' };

/* ── 偽の 倉庫 ──  k.slip(q)＝前月・年度の 読みを 握る（undefined＝本当の 行）／k.user＝ログインの 返事 */
function kura(o) {
  const k = { uid: 'U', emps: o.emps, slips: o.slips || [], slip: null, cap: 1000, kumo: null, user: null, yomi: 0, co: { company: COMPANY, month: o.month, bonus: J(o.bonus), confirmed: {} }, ua: T0 };
  const from = (t) => {
    const f = []; let cols = '', hitotsu = false, count = false, kara = 0, made = 1e9, kaku = false; const jun = [];
    const q = { select(c, x) { cols = c || ''; count = !!(x && x.count); return q; }, in() { return q; }, is() { return q; },
      eq(c, v) { if (c === 'ym') f.push((r) => r.ym === v); return q; }, gte(c, v) { f.push((r) => r[c] >= v); q.g = v; return q; }, lte(c, v) { f.push((r) => r[c] <= v); q.l = v; return q; },
      order(c) { jun.push(c); return q; }, limit() { return q; }, range(a, b) { kara = a; made = b; return q; }, maybeSingle() { hitotsu = true; return q; }, single() { hitotsu = true; return q; },
      upsert(v) { kaku = true; q.v = v; return q; }, update() { kaku = true; return q; }, insert() { kaku = true; return q; }, delete() { kaku = true; return q; }, then(a, b) { return hashiru().then(a, b); } };
    const hashiru = async () => {
      if (k.bin) { const r = await k.bin(t, kaku, q); if (r !== undefined) return r; }   /* ★便を 1本ずつ 握る★ */
      if (t === 'pay_companies') {
        if (kaku) return { data: hitotsu ? { updated_at: k.ua } : [{ updated_at: k.ua }], error: null };
        if (cols === 'account_id') return { data: { account_id: k.uid }, error: null };
        if (k.kumo) { const r = await k.kumo(); if (r !== undefined) return r; }
        return { data: { account_id: k.uid, data: J(k.co), updated_at: k.ua }, error: null };
      }
      if (t === 'pay_employees') return { data: k.emps.map((d, i) => ({ id: d.id, data: J(d), sort: i })), count: k.emps.length, error: null };
      if (t !== 'pay_payslips' || kaku) return hitotsu ? { data: null, error: null } : { data: [], count: 0, error: null };
      const zen = k.slips.filter((r) => f.every((g) => g(r))); jun.slice().reverse().forEach((c) => zen.sort((a, b) => (a[c] < b[c] ? -1 : a[c] > b[c] ? 1 : 0)));
      if (q.l != null && /^id,ym,/.test(cols)) {   /* 範囲の 読み */
        if (kara === 0) k.yomi++;
        await machi(1); if (k.slip) { const r = await k.slip({ kara, g: q.g, l: q.l }); if (r !== undefined) return r; }
      }
      return { data: J(zen.slice(kara, Math.min(made + 1, kara + k.cap))), count: count ? zen.length : null, error: null };
    };
    return q;
  };
  k.client = { from, rpc: (na, v) => { const q = from('rpc'); q.v = v; return q; }, removeChannel() {}, channel: () => ({ on() { return this; }, subscribe() { return this; } }),
    auth: { getUser: async () => (k.user ? k.user() : { data: { user: { id: k.uid } }, error: null }), getSession: async () => ({ data: { session: null } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) } };
  return k;
}
async function gamen(src, o) {
  const k = kura(o);
  const w = new JSDOM(HTML.replace(/<script[\s\S]*?<\/script>/g, ''), { runScripts: 'dangerously', url: 'http://localhost/', pretendToBeVisual: true, virtualConsole: new VirtualConsole() }).window, d = w.document;
  w.__YOMI_MACHI_MS__ = 50; w.__KIROKU_MACHI_MS__ = 400; w.scrollTo = () => {}; w.Element.prototype.scrollIntoView = () => {}; w.fetch = () => Promise.reject(new Error('通信なし'));
  w.SUPA = { url: 'https://x.supabase.co', key: 'a' }; w.supabase = { createClient: () => k.client };
  for (const [s, c] of SRCS) { const e = d.createElement('script'); e.textContent = s.endsWith('js/app.js') ? src.a : s.endsWith('js/store.js') ? src.s : c; d.body.appendChild(e); }
  const A = w.__PAYSLIP_TEST, st = A.state;
  for (let i = 0; i < 200 && !(st._souko === 'ok' && st.employees.length); i++) await machi(10);
  if (st._souko !== 'ok') throw new Error('立ち上がらない（' + st._souko + '）');
  /* 外へ 出た 物。jun＝出た 順（hozon 賞与の 保存・web 公開・kumo 会社の 保存）／hako＝出た 拍の 競合の 窓の 印 */
  const deta = { hozon: [], getsuji: [], web: [], jun: [], hako: [], file: [] };
  const honto = { save: w.Store.savePayslip, koukai: w.Store.publishMeisai };   /* 本物の 送り口 */
  w.Store.savePayslip = (ym, id, data, kind) => { if (kind === 'bonus') { deta.jun.push('hozon'); deta.hako.push(!!st._conflictHako); } (kind === 'bonus' ? deta.hozon : deta.getsuji).push({ ym, id, data: J(data) }); return Promise.resolve({ ok: true }); };
  w.Store.publishMeisai = async (items) => { deta.jun.push('web'); deta.hako.push(!!st._conflictHako); deta.web.push(...J(items)); };
  w.Store.listMeisaiPub = async () => [];
  /* 銀行へ 出る 物＝全銀は 中の 字、Excel は セル */
  w.FileOut.deliver = (b, na) => { deta.file.push({ na, ji: Buffer.from(b).toString('latin1') }); return Promise.resolve({ how: 'download' }); };
  w.PayslipXlsx.downloadSheets = (s, o2) => { deta.file.push({ na: o2.filename, aoa: J(s[0].aoa) }); };
  w.Store.cloudSaveState = async (snap) => { deta.jun.push('kumo'); deta.snap = J(snap); return { ok: true }; };
  const q = (s) => d.querySelector(s);
  const x = { honto, w, d, A, st, k, deta, q,
    osu: (s) => { const b = q(s); if (!b) throw new Error('釦が 無い ' + s); b.disabled = false; b.click(); },   /* 灰色でも 押す＝門 その物を 見る */
    ji: (s) => (q(s) || {}).textContent || '', fuda: () => x.ji('#app-toast'),
    modal: () => [...d.querySelectorAll('.ui-modal-card')].map((c) => c.textContent).join('|'),
    hai: () => { const b = [...d.querySelectorAll('.ui-modal-btn')]; (b.find((y) => y.classList.contains('primary')) || b[0]).click(); },
    tojiru: async () => { for (let i = 0; i < 5 && q('.ui-modal-card'); i++) { x.hai(); await machi(5); } },
    matsu: async (f, n) => { for (let i = 0; i < 150; i++) { if (f()) return; await machi(10); } throw new Error('待っても 来ない：' + n + '・窓「' + x.modal() + '」札「' + x.fuda() + '」'); },
    nyuryoku: () => { x.osu('.bn[data-scr="scr-input"]'); x.osu('.imode[data-imode="bonus"]'); },
    furikomi: () => { x.insatsu(); x.osu('.bn[data-scr="scr-furikomi"]'); },
    insatsu: () => { x.osu('.bn[data-scr="scr-print"]'); x.osu('.pmode[data-pmode="bonus"]'); },
    gyou: (ji) => { const l = [...d.querySelectorAll('#bonus-view .calc-line')].find((e) => e.firstElementChild.textContent.startsWith(ji)); return l ? l.querySelector('.v').textContent : '（無い）'; },
    utsu: (el, v) => { el.value = v; el.dispatchEvent(new w.Event('input', { bubbles: true })); el.dispatchEvent(new w.Event('change', { bubbles: true })); },
    ooi: () => !!q('.kt-ooi'), kami: () => q('#frame').srcdoc || '' };
  x.owatta = async () => { await machi(20); await x.matsu(() => /^(ok|ng)$/.test(A.byNakami().k), '読みの 終わり'); await machi(5); };
  /* 門の 読みを 握る（初めの 1本だけ・後の 読みは 通す）。返り＝放す */
  x.nigiru = () => { let hanasu, kita = false; const p = new Promise((r) => { hanasu = r; }); k.slip = async () => { k.slip = null; kita = true; return p; }; return { hanasu: (v) => hanasu(v), matsu: () => x.matsu(() => kita, '門の 読み') }; };
  x.hazureta = async () => { await machi(5); await x.matsu(() => !x.ooi(), '覆いが 外れる'); await machi(15); };
  x.rate = (r) => { const kt = {}; Object.assign(kt, w.eval('SHAKAIHOKEN_HYO').KENKO_2026); kt['東京都'] = r; w.Store.getStatutory = async () => [{ kind: 'shakaihoken', year: 2026, data: { kenko_total: kt } }]; return w.PayslipHydrateStatutory(); };
  return x;
}

const TOMERU = '取り消しの 送信が 終わっていません。少し 待って もう一度 押してください';
const OKURI = '前の確定の送信が 終わっていません。少し 待って もう一度 押してください。終わらない時は 画面を 開き直してください';
async function zenbu(src, dake) {
  const aka = []; let kazu = 0;
  const T = async (na, o, f) => { if (dake && !dake.test(na)) return; kazu++; let x = null;
    try { x = await gamen(src, o); await f(x); if (!src.damaru) console.log('  ✓ ' + na); } catch (e) { aka.push(na + ' … ' + (e && e.message)); if (!src.damaru) console.log('  ✗ ' + na + ' … ' + (e && e.message)); } finally { if (x) x.w.close(); } };
  const eq = (a, b, n) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((n || '') + ' 期待 ' + JSON.stringify(b) + ' 実際 ' + JSON.stringify(a)); };
  const O = (n = 1) => ({ emps: Array.from({ length: n }, (_, i) => hito('e' + (i + 1))), month: '2026-07', slips: [ps('2026-06', 'e1', 220000)], bonus: { payYm: '2026-07', payDay: '2026-07-10', byEmp: { e1: EN() } } });
  const aku = async (x, f) => { f(); await x.owatta(); x.deta.web.length = 0; x.deta.jun.length = 0; x.deta.file.length = 0; };
  const kami = (n, kind) => Array.from({ length: n }, (_, i) => ({ employeeId: 'e' + (i + 1), name: '甲野' + (i + 1), ym: '2026-07', kind: kind || 'bonus', data: {} }));
  const kz = (x) => x.w.Store.shoyoOkuri();
  /* 紙の 便を 握る。返り＝人の 番号 → 放す 口 */
  const nigiruKami = (x) => { const te = {}; x.k.bin = async (t, kaku, q) => {
    if (t === 'pay_meisai_pub') return { data: [{ token: 'tk' }], error: null };
    if (t === 'pay_meisai_docs' && kaku) { const n = Object.keys(te).length; return new Promise((r) => { te[n] = r; }); } }; return te; };
  const OK = { data: [], error: null };
  const mite = (p) => { const m = { k: 'mada' }; p.then((v) => { m.k = 'ok'; m.v = v; }, (e) => { m.k = 'ng'; m.v = e.message; }); return m; };

  await T('a 3人の 公開で 2人目が 失敗・3人目を 握る＝失敗は すぐ 出る・数は 1の まま→放すと 0', O(), async (x) => {
    const te = nigiruKami(x), m = mite(x.honto.koukai(kami(3))); eq(kz(x), { okuri: 1, tori: 0 }, '押した 拍');
    await x.matsu(() => Object.keys(te).length === 3, '3本'); te[0](OK); te[1](ERR()); await machi(10);
    eq([m.k, m.v, kz(x).okuri], ['ng', '倉庫の 失敗', 1]); te[2](OK); await machi(10); eq(kz(x).okuri, 0, '放した 後'); });
  await T('b 全員 通る＝返りは 今と 同じ 形・数は 0', O(), async (x) => {
    const te = nigiruKami(x), m = mite(x.honto.koukai(kami(2))); await x.matsu(() => Object.keys(te).length === 2, '2本'); te[0](OK); await machi(5); eq([m.k, kz(x).okuri], ['mada', 1]); te[1](OK); await machi(10);
    eq([m.k, J(m.v), kz(x).okuri], ['ok', [{ employeeId: 'e1', name: '甲野1', token: 'tk', link: 'meisai.html?t=tk' }, { employeeId: 'e2', name: '甲野2', token: 'tk', link: 'meisai.html?t=tk' }], 0]); });
  await T('c 全員 失敗＝0に 戻る', O(), async (x) => { const te = nigiruKami(x), m = mite(x.honto.koukai(kami(3))); await x.matsu(() => Object.keys(te).length === 3, '3本'); [0, 1, 2].forEach((i) => te[i](ERR())); await machi(10); eq([m.k, kz(x).okuri], ['ng', 0]); });
  await T('d 月給だけの 公開＝失敗の 字は すぐ 出る・数は 動かない', O(), async (x) => { const te = nigiruKami(x), m = mite(x.honto.koukai(kami(3, 'monthly'))); eq(kz(x).okuri, 0); await x.matsu(() => Object.keys(te).length === 3, '3本'); te[0](OK); te[1](ERR()); await machi(10); eq([m.k, m.v, kz(x).okuri], ['ng', '倉庫の 失敗', 0]); te[2](OK); });
  await T('e 月給と 賞与の 混ざり・kind の 無い紙', O(), async (x) => { const te = nigiruKami(x); x.honto.koukai([kami(1, 'monthly')[0], kami(2)[1]]); eq(kz(x).okuri, 1, '混ざり'); const ki = kami(1)[0]; delete ki.kind; x.honto.koukai([ki]); eq(kz(x).okuri, 1, 'kind なし'); await x.matsu(() => Object.keys(te).length === 3, '3本'); [0, 1, 2].forEach((i) => te[i](OK)); await machi(10); eq(kz(x).okuri, 0); });
  await T('f 0人の 公開＝0・返りは 空', O(), async (x) => { eq(J(await x.honto.koukai([])), []); eq(kz(x), { okuri: 0, tori: 0 }); });
  await T('g 2人目が その場で 投げる＝今と 同じく 投げる・1人目が 着いたら 0', O(), async (x) => { const te = nigiruKami(x), L = kami(2); Object.defineProperty(L[1], 'employeeId', { get() { throw new Error('その場'); } }); let e = ''; try { x.honto.koukai(L); } catch (y) { e = y.message; }
    eq([e, kz(x).okuri], ['その場', 1]); await x.matsu(() => Object.keys(te).length === 1, '1本'); te[0](OK); await machi(10); eq(kz(x).okuri, 0); });
  await T('s 1人目が その場で 投げる（便は 0本）＝0', O(), async (x) => { nigiruKami(x); const L = kami(1); Object.defineProperty(L[0], 'employeeId', { get() { throw new Error('その場'); } }); let e = ''; try { x.honto.koukai(L); } catch (y) { e = y.message; } eq([e, kz(x).okuri], ['その場', 0]); });
  await T('h 1,120人の 公開＝最後の 1人まで 1', O(), async (x) => { const te = nigiruKami(x); x.honto.koukai(kami(1120)); await x.matsu(() => Object.keys(te).length === 1120, '1120本'); for (let i = 0; i < 1119; i++) te[i](OK); await machi(20); eq(kz(x).okuri, 1); te[1119](OK); await machi(10); eq(kz(x).okuri, 0); });
  /* 確定の 保存＝倉庫へ 書く 便を 握る */
  const nigiruHozon = (x) => { const te = []; x.k.bin = async (t, kaku) => { if (t === 'rpc' || (t === 'pay_payslips' && kaku)) return new Promise((r) => te.push(r)); }; return te; };
  await T('i 確定の 保存を 握る＝1→通って 0', O(), async (x) => { const te = nigiruHozon(x), m = mite(x.honto.save('2026-07', 'e1', { net: 1 }, 'bonus')); eq(kz(x), { okuri: 1, tori: 0 }); await x.matsu(() => te.length === 1, '便'); eq(m.k, 'mada'); te[0](OK); await x.matsu(() => m.k !== 'mada', '決着'); await machi(5); eq(kz(x).okuri, 0); });
  await T('j 確定の 保存が 失敗＝投げる・0', O(), async (x) => { const te = nigiruHozon(x), m = mite(x.honto.save('2026-07', 'e1', { net: 1 }, 'bonus')); await x.matsu(() => te.length === 1, '便'); te[0](ERR()); await x.matsu(() => m.k !== 'mada', '決着'); await machi(5); eq([m.k, kz(x).okuri], ['ng', 0]); });
  await T('k 月給の 保存＝数は 動かない', O(), async (x) => { const te = nigiruHozon(x), m = mite(x.honto.save('2026-07', 'e1', { net: 1 }, 'monthly')); eq(kz(x).okuri, 0); await x.matsu(() => te.length === 1, '便'); eq(kz(x).okuri, 0); te[0](OK); await x.matsu(() => m.k !== 'mada', '決着'); });
  await T('l 確定の 保存が その場で 投げる＝投げて 0', O(), async (x) => { let e = ''; const d = {}; Object.defineProperty(d, 'kind', { set() { throw new Error('その場'); } }); try { x.honto.save('2026-07', 'e1', d, 'bonus'); } catch (y) { e = y.message; } eq([e, kz(x).okuri], ['その場', 0]); });
  await T('m 渡した 数を 外から 書き替えても 本物は 動かない', O(), async (x) => { kz(x).okuri = 9; eq(kz(x), { okuri: 0, tori: 0 }); });

  /* 画面＝tori が 1の 間 */
  const tori = (x, n) => { x.w.Store.shoyoOkuri = () => ({ okuri: x.okuriKazu || 0, tori: n }); };
  await T('n 取り消しが 飛んで いる＝確定しない・読まない・字が 出る→0に なれば 確定できる', O(), async (x) => { await aku(x, x.nyuryoku); tori(x, 1); const y = x.k.yomi; x.osu('[data-confirm-bonus]'); await machi(30);
    eq([x.deta.jun.length, x.k.yomi - y, x.modal().includes(TOMERU)], [0, 0, true]); await x.tojiru(); tori(x, 0); x.osu('[data-confirm-bonus]'); await x.matsu(() => x.deta.hozon.length === 1, '確定'); });
  await T('o 読みの 間に 取り消しが 飛んだ＝出す 直前で 止まる', O(), async (x) => { await aku(x, x.nyuryoku); const g = x.nigiru(); x.osu('[data-confirm-bonus]'); await g.matsu(); tori(x, 1); g.hanasu(undefined); await x.hazureta(); eq([x.deta.jun.filter((n) => n !== 'kumo').length, x.modal().includes(TOMERU)], [0, true]); });
  await T('p 送りが 飛んで いる（okuri）＝確定を 始めない・読まない・窓の 字・書いた行0→0に なれば 確定できる', O(), async (x) => { await aku(x, x.nyuryoku); x.okuriKazu = 3; tori(x, 0); const y = x.k.yomi; x.osu('[data-confirm-bonus]'); await machi(30);
    eq([x.deta.hozon.length, x.deta.web.length, x.deta.jun.length, x.k.yomi - y, x.modal().includes(OKURI)], [0, 0, 0, 0, true]); await x.tojiru(); x.okuriKazu = 0; x.osu('[data-confirm-bonus]'); await x.matsu(() => x.deta.hozon.length === 1, '確定'); });
  await T('p2 読みの 間に 送りが 飛んだ＝出す 直前で 止まる・書いた行0', O(), async (x) => { await aku(x, x.nyuryoku); const g = x.nigiru(); x.osu('[data-confirm-bonus]'); await g.matsu(); x.okuriKazu = 1; tori(x, 0); g.hanasu(undefined); await x.hazureta(); eq([x.deta.jun.filter((n) => n !== 'kumo').length, x.modal().includes(OKURI)], [0, true]); });
  await T('p3 Web公開は 送りが 飛んで いても（okuri）今の まま 1件 出る', O(), async (x) => { await aku(x, x.insatsu); x.okuriKazu = 3; tori(x, 0); x.osu('#b-webpub'); await x.matsu(() => /公開/.test(x.modal()), '問い'); x.hai(); await x.matsu(() => x.deta.web.length === 1, '公開'); await machi(20); eq([x.deta.web.length, x.modal()], [1, '']); });
  await T('q Web公開＝「はい」の 後で 止まる・読まない→0に なれば 出る', O(), async (x) => { await aku(x, x.insatsu); tori(x, 1); const y = x.k.yomi; x.osu('#b-webpub'); await x.matsu(() => /公開/.test(x.modal()), '問い'); x.hai(); await machi(30);
    eq([x.deta.web.length, x.k.yomi - y, x.modal().includes(TOMERU)], [0, 0, true]); await x.tojiru(); tori(x, 0); x.osu('#b-webpub'); await x.matsu(() => /公開/.test(x.modal()), '問い'); x.hai(); await x.matsu(() => x.deta.web.length === 1, '公開'); });
  for (const b of ['#b-zengin', '#b-furixlsx']) await T('r 振込 ' + b + '＝取り消し中でも 1個 出る', O(), async (x) => { await aku(x, x.furikomi); tori(x, 1); x.osu(b); await x.matsu(() => x.deta.file.length === 1, 'ファイル'); });
  return { aka, kazu };
}
const MOTO = { s: yomu('js/store.js'), a: yomu('js/app.js') };
if (!process.argv.includes('--self-test')) {
  const r = await zenbu(MOTO, arg('dake') ? new RegExp(arg('dake')) : null); console.log('[shoyo-okuri-kazu] ' + (r.aka.length ? '★赤 ' + r.aka.length + '★' : '緑') + '（' + r.kazu + '本）'); process.exit(r.aka.length || !r.kazu ? 1 : 0);
}
/* ★自己確認★＝[名, 場所, 元, 替え, 回す 試験] */
const WAZA = [
  ['公開を 数えない', 's', "return it && it.kind==='bonus'; }) ? _shoyoHajime('okuri') : null", "return false; }) ? _shoyoHajime('okuri') : null", /^[ab] /],
  ['月給も 数える', 's', "return it && it.kind==='bonus'; })", 'return true; })', /^d /],
  ['最初の 失敗で 引く（全員を 待たない）', 's', 'finally{ if(_owari) _minnaKetchaku(_bin, _owari); }', 'finally{ if(_owari) _minnaKetchaku([Promise.all(_bin)], _owari); }', /^a /],
  ['失敗した 便を 数え落とす', 's', 'Promise.resolve(p).then(hitotsu, hitotsu)', 'Promise.resolve(p).then(hitotsu, function(){})', /^[cj] /],
  ['0人で 引かない', 's', 'if(!nokori){ owari(); return; }', 'if(!nokori) return;', /^s /],
  ['確定を 数えない', 's', "if(kind!=='bonus') return _savePayslip(", 'if(true) return _savePayslip(', /^i /],
  ['月給の 確定も 数える', 's', "if(kind!=='bonus') return _savePayslip(", 'if(false) return _savePayslip(', /^k /],
  ['その場の 例外で 引かない', 's', 'catch(e){ owari(); throw e; }', 'catch(e){ throw e; }', /^l /],
  ['その場で 投げた 公開を 置き去りに する', 's', 'finally{ if(_owari) _minnaKetchaku(_bin, _owari); }', 'catch(_eO){ throw _eO; } if(_owari) _minnaKetchaku(_bin, _owari);', /^g /],
  ['中の 数を そのまま 渡す', 's', 'return { okuri:_shoyoOkuri.okuri, tori:_shoyoOkuri.tori };', 'return _shoyoOkuri;', /^m /],
  ['入口で 見ない', 'a', 'if(bmToriMachi(gamen) || bmOkuriMachi(gamen)) return;', 'if(bmOkuriMachi(gamen)) return;', /^n /],
  ['出す 直前で 見ない', 'a', ' && !bmToriMachi(gamen) && !bmOkuriMachi(gamen)) dasu(', ' && !bmOkuriMachi(gamen)) dasu(', /^o /],
  ['振込も 止める', 'a', "if(gamen==='furi' || !(window.Store", 'if(!(window.Store', /^r /],
  ['送りの 数でも 公開を 止める（取り消しの 門で）', 'a', 'Store.shoyoOkuri().tori>0', '(Store.shoyoOkuri().tori+Store.shoyoOkuri().okuri)>0', /^p3 /],
  ['送信中の 門を 入口で 見ない', 'a', 'if(bmToriMachi(gamen) || bmOkuriMachi(gamen)) return;', 'if(bmToriMachi(gamen)) return;', /^p /],
  ['送信中の 門を 出す 直前で 見ない', 'a', ' && !bmToriMachi(gamen) && !bmOkuriMachi(gamen)) dasu(', ' && !bmToriMachi(gamen)) dasu(', /^p2 /],
  ['送信中の 門で 公開も 止める', 'a', "if(gamen!=='input' || !(window.Store", "if(gamen==='furi' || !(window.Store", /^p3 /],
  ['公開を 止めない', 'a', "if(gamen==='furi' || !(window.Store", "if(gamen!=='input' || !(window.Store", /^q /],
];
let dame = 0;
for (const [n, f, a, b, re] of WAZA) {
  const c = MOTO[f].split(a).length - 1; if (c !== 1) { console.log('  ✗ 壊す 所が 1つに 決まらない（' + c + '） … ' + n); dame++; continue; }
  const r = await zenbu({ damaru: true, ...MOTO, [f]: MOTO[f].replace(a, () => b) }, re);
  console.log((r.aka.length ? '  ✓ 赤 … ' : '  ✗ ★緑の まま（' + r.kazu + '本）★ … ') + n + (process.argv.includes('--naze') ? '\n      ' + String(r.aka[0]).slice(0, 220) : '')); if (!r.aka.length) dame++;
}
console.log('[shoyo-okuri-kazu --self-test] 壊し ' + WAZA.length + '・見逃し ' + dame); process.exit(dame ? 1 : 0);
