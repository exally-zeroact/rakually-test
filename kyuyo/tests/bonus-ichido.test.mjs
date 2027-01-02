/* bonus-ichido.test.mjs — ★賞与の［確定］は 前月の 給与か 今年度の 賞与が 変わって いても 1押しで 新しい 額まで 通す★（2027-01-03 BONUS-ICHIDO hon v5＋obi v10）
 * 読みが 2回 続けて 同じに なるまで 待つ（3秒おき・読み直し 3回・30秒まで）。落ち着かない・決め切れない 時は 今まで 通り 止めて 見せる。
 * 額が 変わった 人は、保存が 着いた 後に 帯で「◯人の額を計算し直しました」＋名前。
 * ★通信なし★＝本物の app.js・store.js を jsdom で、倉庫だけ 偽物（組み立ては yomi-kara-2d1a と 同じ）。★期待値は yomi-kara-2d1a の 頭の 手計算★
 *   前月22万 163,652 ／ 前月30万 160,168 ／ 前月3万 源泉0 170,620 ／ 前の 賞与570万 171,870
 * 使い方: node kyuyo/tests/bonus-ichido.test.mjs [--dake=^a] ／ --self-test [--naze]（守りを 1つずつ 外して 赤に なるか） */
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
const hito = (id, o = {}) => ({ id, name: '甲野' + id, pref: '東京都', birthYmd: '1996-01-01', joinYmd: '2018-04-01', payType: '月給', base: '300000', fuyou: '0', taxClass: 'ko', ...o });
const ps = (ym, id, kazei) => ({ id: 'ps_' + ym + '_' + id, ym, employee_id: id, data: { kind: 'monthly', confirmed: true, kazei, net: 1 } });
const psb = (ym, id, hyojun) => ({ id: 'psb_' + ym + '_' + id, ym, employee_id: id, data: { kind: 'bonus', confirmed: true, hyojun, net: 1, kazei: 999999 } });
const EN = (o = {}) => ({ amount: '200000', prevAfter: '', ytd: '', ...o });
const COMPANY = { name: '試しの会社' };

/* ── 偽の 倉庫 ──  k.slip(q)＝前月・年度の 読みを 握る（undefined＝本当の 行）／k.user＝ログインの 返事 */
function kura(o) {
  const k = { uid: 'U', emps: o.emps, slips: o.slips || [], slip: null, cap: 1000, kumo: null, user: null, yomi: 0, co: { company: COMPANY, month: o.month, bonus: J(o.bonus), confirmed: {} }, ua: T0 };
  const from = (t) => {
    const f = []; let cols = '', hitotsu = false, count = false, kara = 0, made = 1e9, kaku = false; const jun = [];
    const q = { select(c, x) { cols = c || ''; count = !!(x && x.count); return q; }, in() { return q; }, is() { return q; },
      eq(c, v) { if (c === 'ym') f.push((r) => r.ym === v); return q; }, gte(c, v) { f.push((r) => r[c] >= v); q.g = v; return q; }, lte(c, v) { f.push((r) => r[c] <= v); q.l = v; return q; },
      order(c) { jun.push(c); return q; }, range(a, b) { kara = a; made = b; return q; }, maybeSingle() { hitotsu = true; return q; }, single() { hitotsu = true; return q; },
      upsert() { kaku = true; return q; }, update() { kaku = true; return q; }, insert() { kaku = true; return q; }, delete() { kaku = true; return q; }, then(a, b) { return hashiru().then(a, b); } };
    const hashiru = async () => {
      if (t === 'pay_companies') {
        if (kaku) return { data: hitotsu ? { updated_at: k.ua } : [{ updated_at: k.ua }], error: null };
        if (cols === 'account_id') return { data: { account_id: k.uid }, error: null };
        if (k.kumo) { const r = await k.kumo(); if (r !== undefined) return r; }
        return { data: { account_id: k.uid, data: J(k.co), updated_at: k.ua }, error: null };
      }
      if (t === 'pay_employees') return { data: k.emps.map((d, i) => ({ id: d.id, data: J(d), sort: i })), count: k.emps.length, error: null };
      if (t !== 'pay_payslips' || kaku) return hitotsu ? { data: null, error: null } : { data: [], count: 0, error: null };
      if (q.l != null && /^id,ym,/.test(cols) && kara === 0 && k.tsugi && k.tsugi.length) k.slips = k.tsugi.shift();
      const zen = k.slips.filter((r) => f.every((g) => g(r))); jun.slice().reverse().forEach((c) => zen.sort((a, b) => (a[c] < b[c] ? -1 : a[c] > b[c] ? 1 : 0)));
      if (q.l != null && /^id,ym,/.test(cols)) {   /* 範囲の 読み */
        if (kara === 0) k.yomi++;
        await machi(1); if (k.slip) { const r = await k.slip({ kara, g: q.g, l: q.l }); if (r !== undefined) return r; }
      }
      return { data: J(zen.slice(kara, Math.min(made + 1, kara + k.cap))), count: count ? zen.length : null, error: null };
    };
    return q;
  };
  k.client = { from, rpc: () => from('rpc'), removeChannel() {}, channel: () => ({ on() { return this; }, subscribe() { return this; } }),
    auth: { getUser: async () => (k.user ? k.user() : { data: { user: { id: k.uid } }, error: null }), getSession: async () => ({ data: { session: null } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) } };
  return k;
}
async function gamen(src, o) {
  const k = kura(o);
  const w = new JSDOM(HTML.replace(/<script[\s\S]*?<\/script>/g, ''), { runScripts: 'dangerously', url: 'http://localhost/', pretendToBeVisual: true, virtualConsole: new VirtualConsole() }).window, d = w.document;
  w.__YOMI_MACHI_MS__ = 50; w.__KIROKU_MACHI_MS__ = 8000; w.__BK_MACHI_MS__ = 5; w.scrollTo = () => {}; w.Element.prototype.scrollIntoView = () => {}; w.fetch = () => Promise.reject(new Error('通信なし'));
  w.SUPA = { url: 'https://x.supabase.co', key: 'a' }; w.supabase = { createClient: () => k.client };
  for (const [s, c] of SRCS) { const e = d.createElement('script'); e.textContent = s.endsWith('js/app.js') ? src.a : s.endsWith('js/store.js') ? src.s : c; d.body.appendChild(e); }
  const A = w.__PAYSLIP_TEST, st = A.state;
  for (let i = 0; i < 200 && !(st._souko === 'ok' && st.employees.length); i++) await machi(10);
  if (st._souko !== 'ok') throw new Error('立ち上がらない（' + st._souko + '）');
  /* 外へ 出た 物。jun＝出た 順（hozon 賞与の 保存・web 公開・kumo 会社の 保存）／hako＝出た 拍の 競合の 窓の 印 */
  const deta = { hozon: [], getsuji: [], web: [], jun: [], hako: [] };
  w.Store.savePayslip = (ym, id, data, kind) => { if (kind === 'bonus') { deta.jun.push('hozon'); deta.hako.push(!!st._conflictHako); } (kind === 'bonus' ? deta.hozon : deta.getsuji).push({ ym, id, data: J(data) }); return k.hozon ? k.hozon(id, kind) : Promise.resolve({ data: true, error: null }); };
  w.Store.publishMeisai = async (items) => { deta.jun.push('web'); deta.hako.push(!!st._conflictHako); deta.web.push(...J(items)); };
  w.Store.listMeisaiPub = async () => [];
  w.Store.cloudSaveState = async (snap) => { deta.jun.push('kumo'); deta.snap = J(snap); return { ok: true }; };
  const q = (s) => d.querySelector(s);
  const x = { w, d, A, st, k, deta, q,
    osu: (s) => { const b = q(s); if (!b) throw new Error('釦が 無い ' + s); b.disabled = false; b.click(); },   /* 灰色でも 押す＝門 その物を 見る */
    ji: (s) => (q(s) || {}).textContent || '', fuda: () => x.ji('#app-toast'),
    modal: () => [...d.querySelectorAll('.ui-modal-card')].map((c) => c.textContent).join('|'),
    hai: () => { const b = [...d.querySelectorAll('.ui-modal-btn')]; (b.find((y) => y.classList.contains('primary')) || b[0]).click(); },
    tojiru: async () => { for (let i = 0; i < 5 && q('.ui-modal-card'); i++) { x.hai(); await machi(5); } },
    matsu: async (f, n) => { for (let i = 0; i < 150; i++) { if (f()) return; await machi(10); } throw new Error('待っても 来ない：' + n + '・窓「' + x.modal() + '」札「' + x.fuda() + '」'); },
    nyuryoku: () => { x.osu('.bn[data-scr="scr-input"]'); x.osu('.imode[data-imode="bonus"]'); },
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
const KAKU = '[data-confirm-bonus]', P = (n, id = 'K') => ps('2026-06', id, n), SHITA = (r) => ({ ...r, data: { ...r.data, confirmed: false } });
const B57 = psb('2026-05', 'K', 5700000), JI = '前月の給与か賞与が変わりました。確かめています';
const sorou = (a, b, m) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((m || '') + ' 期待 ' + JSON.stringify(b) + ' 実際 ' + JSON.stringify(a)); };
const ok = (a, m) => { if (!a) throw new Error(m); };
const O = (o = {}) => ({ emps: [hito('K')], month: '2026-07', bonus: { payYm: '2026-07', payDay: '2026-07-10', byEmp: { K: EN() } }, slips: [P(220000)], ...o });
const O2 = (o = {}) => O({ emps: [hito('K'), hito('L')], bonus: { payYm: '2026-07', payDay: '2026-07-10', byEmp: { K: EN(), L: EN() } }, slips: [P(220000), P(220000, 'L')], ...o });
const net = (x) => x.deta.hozon.map((h) => h.id + ':' + h.data.net.toLocaleString('en-US'));
const obi = (x) => { const e = x.q('#bk-obi'); if (e.hidden) return null; return { ji: e.querySelector('.bk-naka').firstElementChild.textContent, na: e.querySelector('.bk-na').textContent }; };
const H = (...l) => ({ ji: l.length + '人の額を計算し直しました', na: l.map((i) => '甲野' + i + 'さん').join('、') });
/* 開いて 画面の 額を 見る 所まで */
const aku = async (x, g = '163,652') => { x.nyuryoku(); await x.matsu(() => x.A.byNakami().k === 'ok' && x.gyou('差引支給額') === '¥' + g, '画面の 手取り ' + g); await x.matsu(() => !/確かめています/.test(x.ji('[data-bmieru-atama]')), '札'); x.deta.hozon.length = x.deta.web.length = x.deta.jun.length = 0; x.y0 = x.k.yomi; };
const osu = (x) => { x.q(KAKU).dispatchEvent(new x.w.Event('pointerdown', { bubbles: true })); x.osu(KAKU); };   /* 指で 押す 順 */
const owari = async (x) => { await x.matsu(() => !x.ooi(), '覆いが 外れる'); await machi(25); };
/* 倉庫の 中身が 読むたびに l の 順に 替わる（最後の 物が 残る） */
const oshite = async (x, l, f = osu) => { x.k.tsugi = l.slice(); f(x); await owari(x); };
const deta = (x, n, yomi, m = '') => { sorou(net(x), n, m + ' 保存'); sorou(x.deta.web.length, n.length, m + ' 公開'); sorou([x.modal(), x.fuda().includes('読み直しました'), x.ooi(), !!x.st._conflictHako], ['', false, false, false], m + ' 窓・札・覆い・競合の 印'); if (yomi != null) sorou(x.k.yomi - x.y0, yomi, m + ' 読みの 数'); };
const tomatta = async (x, ji, yomi) => { sorou([x.deta.hozon.length, x.deta.web.length, x.ooi()], [0, 0, false], '保存・公開・覆い'); ok(x.modal().includes(ji), '止めの 字「' + ji + '」が 無い：' + x.modal()); if (yomi != null) sorou(x.k.yomi - x.y0, yomi, '読みの 数'); await x.tojiru(); await machi(10); sorou(!!x.st._conflictHako, false, '閉じた 後の 競合の 印'); sorou(obi(x), null, '帯'); };
const nigiruHozon = (x) => { const l = []; x.k.hozon = (id) => new Promise((ok2, ng) => l.push({ id, ok: (v = { data: true, error: null }) => ok2(v), ng: () => ng(new Error('保存の 失敗')) })); return l; };

const SHIKEN = [
  /* ── a 1押しで 新しい 額 ── */
  ['a 30万・30万＝160,168 を 1回だけ 保存・公開（指で 押す）', O(), async (x) => { await aku(x); await oshite(x, [[P(300000)], [P(300000)]]); deta(x, ['K:160,168'], 2); sorou(x.gyou('差引支給額'), '¥160,168'); sorou(obi(x), H('K')); }],
  ['a Enter で 押しても 同じ', O(), async (x) => { await aku(x); await oshite(x, [[P(300000)], [P(300000)]], (y) => { y.q(KAKU).dispatchEvent(new y.w.Event('keydown', { bubbles: true })); y.osu(KAKU); }); deta(x, ['K:160,168'], 2); }],
  ['a 変わって いない＝読みは 1本・帯なし', O(), async (x) => { await aku(x); await oshite(x, [[P(220000)]]); deta(x, ['K:163,652'], 1); sorou(obi(x), null); }],
  ['a 画面30万・3万・3万（紙の 限り）＝170,620', O({ slips: [P(300000)] }), async (x) => { await aku(x, '160,168'); await oshite(x, [[P(30000)], [P(30000)]]); deta(x, ['K:170,620'], 2); }],
  ['a 30万・3万・30万・30万＝160,168（3万の 額は 出ない）', O(), async (x) => { await aku(x); await oshite(x, [[P(300000)], [P(30000)], [P(300000)], [P(300000)]]); deta(x, ['K:160,168'], 4); }],
  ['a 30万・3万・3万＝最後に 読んだ 額（初めの 読みを 使わない）', O(), async (x) => { await aku(x); await oshite(x, [[P(300000)], [P(30000)], [P(30000)]]); deta(x, ['K:170,620'], 3); }],
  ['a 30万・22万・22万＝163,652・帯なし', O(), async (x) => { await aku(x); await oshite(x, [[P(300000)], [P(220000)], [P(220000)]]); deta(x, ['K:163,652'], 3); sorou(obi(x), null); }],
  ['a 前の 賞与570万が 足された＝171,870・帯1人', O(), async (x) => { await aku(x); await oshite(x, [[P(220000), B57]]); deta(x, ['K:171,870'], 2); sorou(obi(x), H('K')); }],
  ['a 額が 変わらない 人の 前月が 確定前でも 通る', O2(), async (x) => { await aku(x); await oshite(x, [[P(300000), SHITA(P(220000, 'L'))]]); deta(x, ['K:160,168', 'L:163,652'], 2); sorou(obi(x), H('K')); }],
  ['a 待つ 間の 字・覆い・何も 出ない', O(), async (x) => { await aku(x); x.w.__BK_MACHI_MS__ = 80; x.k.tsugi = [[P(300000)]]; osu(x); await x.matsu(() => x.ji('.kt-ooi') === JI, '待つ 字'); sorou([x.ooi(), x.deta.jun.length, x.st._conflictHako], [true, 0, true]); await owari(x); deta(x, ['K:160,168'], 2); }],
  ['a 読みの 間は 3秒', O(), async (x) => { await aku(x); delete x.w.__BK_MACHI_MS__; const st = x.w.setTimeout, l = []; x.w.setTimeout = (f, ms, ...a) => { l.push(ms); return st(f, ms === 3000 ? 5 : ms, ...a); }; await oshite(x, [[P(300000)]]); deta(x, ['K:160,168'], 2); sorou(l.filter((m) => m === 3000).length, 1, '3秒の 待ち'); ok(l.some((m) => m > 25000 && m <= 30020), '30秒の 上限が 無い'); }],
  /* ── b 止める ── */
  ['b 読むたびに 違う＝4本で 止まる', O(), async (x) => { await aku(x); await oshite(x, [[P(300000)], [P(310000)], [P(320000)], [P(330000)], [P(330000)]]); await tomatta(x, NAOTTA, 4); }],
  ['b 1本目が 確定前', O(), async (x) => { await aku(x); await oshite(x, [[SHITA(P(300000))]]); await tomatta(x, NAOTTA, 1); sorou(x.gyou('差引支給額'), '¥160,168'); }],
  ['b 2本目が 確定前', O(), async (x) => { await aku(x); await oshite(x, [[P(300000)], [SHITA(P(300000))]]); await tomatta(x, NAOTTA, 2); }],
  ['b 前の 賞与が 確定前', O(), async (x) => { await aku(x); await oshite(x, [[P(220000), SHITA(B57)]]); await tomatta(x, NAOTTA, 1); }],
  ['b 前月の 行が 消えた（税の 出し方が 変わる）', O(), async (x) => { await aku(x); await oshite(x, [[]]); await tomatta(x, NAOTTA, 1); }],
  ['b 新しい 表で 手取りが 0 以下', O({ bonus: { payYm: '2026-07', payDay: '2026-07-10', byEmp: { K: EN({ kojo: 1 }) } } }), async (x) => { const en = x.st.bonus.byEmp.K; en.addKojo = [{ id: 'z', label: '前借り', value: '162000' }]; await aku(x, '1,652'); await oshite(x, [[P(300000)]]); await tomatta(x, NAOTTA, 1); }],
  ['b 2本目が 読めない', O(), async (x) => { await aku(x); let n = 0; x.k.slip = async () => (n++ ? ERR() : undefined); await oshite(x, [[P(300000)]]); ok(!x.modal().includes(NAOTTA), x.modal()); await tomatta(x, MADA); }],
  ['b 待つ 間に 法定率が 替わった＝画面が 変わりました', O(), async (x) => { await aku(x); x.w.__BK_MACHI_MS__ = 120; x.k.tsugi = [[P(300000)]]; osu(x); await x.matsu(() => x.ji('.kt-ooi') === JI, '待つ 字'); await x.rate(0.1025); await owari(x); await tomatta(x, KAWATTA); }],
  ['b 0と 打った 人の 前の 行が 変わって いた＋直っていた＝止めて 札を 読み直す', O2({ bonus: { payYm: '2026-07', payDay: '2026-07-10', byEmp: { K: EN(), L: EN({ amount: '0' }) } }, slips: [P(220000), { ...psb('2026-07', 'L', 1), data: { kind: 'bonus', confirmed: true, hyojun: 1, net: 100 } }] }), async (x) => { await aku(x); let n = 0; const b = x.w.Store.bonusKakuteiOf; x.w.Store.bonusKakuteiOf = (ym) => { n++; return b(ym); }; await oshite(x, [[P(300000), { ...psb('2026-07', 'L', 1), data: { kind: 'bonus', confirmed: true, hyojun: 1, net: 200 } }]]); ok(n >= 1, '札を 読み直して いない'); await tomatta(x, NAOTTA, 1); }],
  ['b 時計が 1時間 飛んだ', O(), async (x) => { await aku(x); x.w.__BK_MACHI_MS__ = 60; x.k.tsugi = [[P(300000)]]; osu(x); await x.matsu(() => x.ji('.kt-ooi') === JI, '待つ 字'); const n = x.w.Date.now.bind(x.w.Date); x.w.Date.now = () => n() + 3600000; await owari(x); await tomatta(x, NAOTTA); }],
  ['b 読みが 返らない＝上限で 止まり、後から 着いた 返事は 何も しない', O(), async (x) => { await aku(x); x.w.__KIROKU_MACHI_MS__ = 15000; const st = x.w.setTimeout; let n = 0, hanasu = null, kire = null; x.w.setTimeout = (f, ms, ...a) => { if (ms > 20000 && ms <= 30020) { kire = f; return 0; } return st(f, ms, ...a); }; x.k.slip = () => (n++ === 1 ? new Promise((r) => { hanasu = r; }) : undefined); x.k.tsugi = [[P(300000)]]; osu(x); await x.matsu(() => hanasu && kire, '2本目の 読み'); sorou(x.ooi(), true); kire(); await owari(x); await tomatta(x, NAOTTA); hanasu({ data: [P(300000)], count: 1, error: null }); await machi(40); sorou([x.deta.hozon.length, x.modal(), x.ooi()], [0, '', false]); }],
  ['b 替えた 後に 前の 送信が 残って いる＝保存0・次の 1押しで 帯', O(), async (x) => { await aku(x); const s = x.w.Store.shoyoOkuri; let n = 0; x.w.Store.shoyoOkuri = () => (n++ < 2 ? s() : { okuri: 1, tori: 0 }); await oshite(x, [[P(300000)]]); ok(n >= 3, '替えた 後に 見て いない'); ok(x.modal().includes('前の確定の送信が'), x.modal()); sorou(net(x), []); await x.tojiru(); sorou(obi(x), null); x.w.Store.shoyoOkuri = s; x.y0 = x.k.yomi; await oshite(x, [[P(300000)]]); deta(x, ['K:160,168'], 1); sorou(obi(x), H('K')); }],
  ['b 描き直しが 転ぶ＝開き直しの 字・保存0', O(), async (x) => { await aku(x); x.w.__BK_MACHI_MS__ = 60; x.k.tsugi = [[P(300000)]]; osu(x); await x.matsu(() => x.ji('.kt-ooi') === JI, '待つ 字'); const v = x.q('#bonus-view'); Object.defineProperty(v, 'innerHTML', { configurable: true, set() { throw new Error('描けない'); }, get() { return ''; } }); await owari(x); ok(x.modal().includes(HIRAKI), x.modal()); sorou([net(x), x.ooi()], [[], false]); }],
  /* ── c 帯に 出る 人 ── */
  ['c K は 着いた・L は 落ちた＝K だけ。もう一度＝L だけ', O2(), async (x) => { await aku(x); x.k.hozon = (id) => (id === 'L' ? Promise.reject(new Error('保存の 失敗')) : Promise.resolve({ data: true, error: null })); const s = [[P(300000), P(300000, 'L')]]; await oshite(x, s); sorou(obi(x), H('K')); x.k.hozon = null; await oshite(x, []); sorou(obi(x), H('L')); await oshite(x, []); sorou(obi(x), null, '3回目'); }],
  ['c ok:false の 返事は 着いて いない', O(), async (x) => { await aku(x); x.k.hozon = async () => ({ ok: false, reason: 'x' }); await oshite(x, [[P(300000)]]); sorou(obi(x), null); x.k.hozon = null; await oshite(x, []); sorou(obi(x), H('K')); }],
  ['c 1人の 保存が その場で 投げる＝名前なし・保存できませんの 札', O2(), async (x) => { await aku(x); x.k.hozon = (id) => { if (id === 'L') throw new Error('その場'); return Promise.resolve({ id }); }; await oshite(x, [[P(300000), P(300000, 'L')]]); sorou(obi(x), H('K')); await x.matsu(() => x.fuda().includes('1名分を保存できませんでした'), '保存できませんの 札'); }],
  ['c 前月も 累計も 手で 打った 人・業務委託は 出ない', O({ emps: [hito('K'), hito('L'), hito('M', { employmentType: 'contractor' })], bonus: { payYm: '2026-07', payDay: '2026-07-10', byEmp: { K: EN(), L: EN({ prevAfter: '220000', ytd: '0' }), M: EN() } }, slips: [P(220000), P(220000, 'L'), P(220000, 'M')] }), async (x) => { await aku(x); await oshite(x, [[P(300000), P(300000, 'L'), P(300000, 'M')]]); sorou(net(x).slice(0, 2), ['K:160,168', 'L:163,652']); sorou(obi(x), H('K')); }],
  ['c 替えた 後に 手で 打ち直した 人は 出ない', O(), async (x) => { await aku(x); x.k.hozon = () => Promise.reject(new Error('失敗')); await oshite(x, [[P(300000)]]); x.k.hozon = null; x.utsu(x.q('[data-bp="K"]'), '220000'); x.utsu(x.q('[data-by="K"]'), '0'); await machi(10); await oshite(x, []); sorou(net(x).slice(-1), ['K:163,652']); sorou(obi(x), null); }],
  ['c 名前の 記号は 字の まま', O({ emps: [hito('K', { name: '<b>甲</b>' })] }), async (x) => { await aku(x); await oshite(x, [[P(300000)]]); sorou([obi(x).na, x.d.querySelectorAll('#bk-obi b').length], ['<b>甲</b>さん', 0]); await machi(460); ok(!x.fuda().includes('保存できません'), '着いたのに 保存の 失敗の 札：' + x.fuda()); }],
  ['c 30人＝30人・名前30', (() => { const I = Array.from({ length: 30 }, (_, i) => 'N' + String(i).padStart(2, '0')); return O({ emps: I.map((i) => hito(i)), bonus: { payYm: '2026-07', payDay: '', byEmp: Object.fromEntries(I.map((i) => [i, EN()])) }, slips: I.map((i) => P(220000, i)) }); })(), async (x) => { await aku(x); const I = x.st.employees.map((e) => e.id); await oshite(x, [I.map((i) => P(300000, i))]); sorou(obi(x), H(...I)); }],
  /* ── d 帯が 出る 時・消える 時 ── */
  ['d 全部の 返事が 着いてから 出る・待つ 間の 2度目の 押しは 止まっても 出る', O2(), async (x) => { await aku(x); const l = nigiruHozon(x), s = x.w.Store.shoyoOkuri; x.w.Store.shoyoOkuri = () => ({ okuri: l.length, tori: 0 }); let n = 0; x.w.Store.shoyoOkuri = () => (n ? { okuri: 1, tori: 0 } : s()); await oshite(x, [[P(300000), P(300000, 'L')]]); l[1].ok(); await machi(10); sorou(obi(x), null, '1人だけ 着いた'); n = 1; osu(x); await machi(10); ok(x.modal().includes('前の確定の送信が'), x.modal()); await x.tojiru(); l[0].ok(); await machi(10); sorou(obi(x), H('K', 'L')); }],
  ['d 最後の 返事の 時に ほかの 画面＝出ない・戻っても 出ない', O(), async (x) => { await aku(x); const l = nigiruHozon(x); await oshite(x, [[P(300000)]]); x.osu('.bn[data-scr="scr-print"]'); l[0].ok(); await machi(10); x.nyuryoku(); await machi(10); sorou(obi(x), null); }],
  ['d 最後の 返事の 時に 月給の 入力＝出ない', O(), async (x) => { await aku(x); const l = nigiruHozon(x); await oshite(x, [[P(300000)]]); x.osu('.imode[data-imode="monthly"]'); l[0].ok(); await machi(10); sorou(obi(x), null); }],
  ['d 最後の 返事の 時に ほかの 支給月＝出ない', O(), async (x) => { await aku(x); const l = nigiruHozon(x); await oshite(x, [[P(300000)]]); x.utsu(x.q('[data-bn="payYm"]'), '2026-08'); await x.owatta(); l[0].ok(); await machi(10); sorou(obi(x), null); }],
  ['d 離れて 戻ってから 着いた＝出る', O(), async (x) => { await aku(x); const l = nigiruHozon(x); await oshite(x, [[P(300000)]]); x.osu('.bn[data-scr="scr-print"]'); x.nyuryoku(); await x.owatta(); l[0].ok(); await machi(10); sorou(obi(x), H('K')); }],
  ['d 最後の 返事が 30秒の 後でも、同じ 画面なら 出る', O(), async (x) => { await aku(x); const l = nigiruHozon(x), st = x.w.setTimeout, t = []; x.w.setTimeout = (f, ms, ...a) => { if (ms === 30000) { t.push(f); return 0; } return st(f, ms, ...a); }; await oshite(x, [[P(300000)]]); sorou([x.deta.hozon.length, t.length > 0, obi(x)], [1, true, null]); t[t.length - 1](); await machi(10); sorou(obi(x), null); l[0].ok(); await machi(10); sorou(obi(x), H('K')); }],
  ['d 前の 送りの 返事は 後の 送りの 後には 出ない', O2(), async (x) => { await aku(x); const s = x.w.Store.shoyoOkuri; x.w.Store.shoyoOkuri = () => ({ okuri: 0, tori: 0 }); const l = nigiruHozon(x); await oshite(x, [[P(300000), P(300000, 'L')]]); await oshite(x, []); l[0].ok(); l[1].ok(); await machi(10); sorou(obi(x), null, '前の 送り'); l[2].ok(); l[3].ok(); await machi(10); x.w.Store.shoyoOkuri = s; }],
  ...[['×', (x) => x.osu('.bk-x')], ['ほかの 画面', (x) => x.osu('.bn[data-scr="scr-print"]')], ['月給の 入力', (x) => x.osu('.imode[data-imode="monthly"]')], ['支給月', (x) => x.utsu(x.q('[data-bn="payYm"]'), '2026-08')], ['読み直し', (x) => { x.w.PayslipReloadCloud(); }], ['もう一度 確定', (x) => { x.k.slip = () => new Promise(() => {}); osu(x); }]]
    .map(([n, f]) => ['d 消える：' + n, O(), async (x) => { await aku(x); await oshite(x, [[P(300000)]]); sorou(obi(x), H('K')); ok(x.d.documentElement.classList.contains('bk-deteru'), '余白の 印'); f(x); sorou([obi(x), x.d.documentElement.classList.contains('bk-deteru'), x.d.documentElement.style.getPropertyValue('--bk-h')], [null, false, '0px']); }]),
  ['d 消えない：同じ 画面の 描き直し（法定率の 返事・欄を 打つ）・出る 時に 焦点を 取らない', O(), async (x) => { await aku(x); const l = nigiruHozon(x); await oshite(x, [[P(300000)]]); const e = x.q('[data-ba="K"]'); e.focus(); l[0].ok(); await machi(10); sorou(obi(x), H('K')); ok(x.d.activeElement === e && e.isConnected, '焦点'); await x.rate(0.1025); sorou(obi(x), H('K'), '法定率の 後'); x.utsu(x.q('[data-ba="K"]'), '300000'); await machi(10); sorou(obi(x), H('K')); }],
  ['d 上の 月を 替える：支給月が 空なら 消える', O({ bonus: { payYm: '', payDay: '', byEmp: { K: EN() } } }), async (x) => { await aku(x); await oshite(x, [[P(300000)]]); sorou(obi(x), H('K')); x.utsu(x.q('.scr-month'), '2026-08'); await machi(10); sorou(obi(x), null); }],
  ['d 上の 月を 替える：支給月が 在れば 残る', O(), async (x) => { await aku(x); await oshite(x, [[P(300000)]]); x.utsu(x.q('.scr-month'), '2026-08'); await machi(10); sorou(obi(x), H('K')); }],
];
const bu = arg('bu') ? arg('bu').split('/').map(Number) : null, WAKE = (l) => l.filter((_, i) => !bu || i % bu[1] === bu[0] - 1);
async function zenbu(src, dake) {
  const aka = []; let kazu = 0; const e = SHIKEN.filter(([n]) => !dake || dake.test(n)), l = src.damaru ? e : WAKE(e); let i = 0;
  const hitori = async () => { while (i < l.length) { if (src.damaru && aka.length) return; const [n, o, f] = l[i++]; kazu++; let t = null, x = null;
    try { await Promise.race([(async () => { x = await gamen(src, J(o)); x.w.__BK_MACHI_MS__ = 5; await f(x); })(), new Promise((_, ng) => { t = setTimeout(() => ng(new Error('20秒 待っても 終わらない')), 20000); })]); if (!src.damaru) console.log('  ✓ ' + n); }
    catch (e) { aka.push(n + ' … ' + e.message); if (!src.damaru) console.log('  ✗ ' + n + '\n      ' + String(e.message).slice(0, 600)); }
    finally { clearTimeout(t); if (x) { await machi(20); x.w.close(); } } } };
  await Promise.all(Array.from({ length: src.damaru ? 1 : 4 }, hitori));
  return { aka, kazu };
}
console.error = () => {};
const MOTO = { a: yomu('js/app.js'), s: yomu('js/store.js') };
if (!process.argv.includes('--self-test')) {
  const r = await zenbu(MOTO, arg('dake') ? new RegExp(arg('dake')) : null);
  console.log('\n[bonus-ichido] ' + (r.aka.length ? '★赤 ' + r.aka.length + '★' : '緑') + '（' + r.kazu + '本）'); process.exit(r.aka.length || !r.kazu ? 1 : 0);
}
const WAZA = [
  ['A 今の 画面と 比べない', "if(!bmMama(E, 'input')) return 'kawatta';", '', /^b 待つ 間に/],
  ['B 確定前の 行を 見ない', "if(bkTsukau(e, rows, ym).some(function(r){ return String(r.data.confirmed)==='false'; })) return true;", '', /^b (1本目|前の 賞与)/],
  ['B 額が 変わらない 人まで 見る', 'if(mae[e.id]===ima[e.id]) return false;', '', /^a 額が 変わらない/],
  ['B 消えた 行を 見ない（未定の 守りも 一緒に 外す＝二重の 守り）', 'return byKara(bonusEntry(e).prevAfter) && _by.prev[e.id]!=null && hyou.prev[e.id]==null; })', 'return false; })', /^b 前月の 行が/, 'return !!c.taxMitei || !(c.net>0); }', 'return false; }'],
  ['C 手取り 0 以下を 見ない', 'return !!c.taxMitei || !(c.net>0); }', 'return !!c.taxMitei; }', /^b 新しい 表で/],
  ['D 0円に 直す 人の 札を 見ない', "if(!zeroOnaji(miseta, gyou)){ _bmBan++; return 'naotta'; }", '', /^b 0と/],
  ['D 札を 読み直さない', "{ _bmBan++; return 'naotta'; }", "{ return 'naotta'; }", /^b 0と/],
  ['待たない', 'tm=setTimeout(yomu, bkMachiMs());', 'yomu();', /^a 読みの 間は/],
  ['1本で 出す', "if(mae!==null && ji===mae) return", 'if(true) return', /^a 30万・3万/],
  ['初めに 読んだ 表を 使う', 'hyou=byHyou(rows, ym); gyou=zeroGyou(rows, ym);\n      var dame', 'hyou=hyou||byHyou(rows, ym); gyou=zeroGyou(rows, ym);\n      var dame', /^a 30万・3万・3万/],
  ['読み直しの 数を 切らない', "if(kai>=BK_KAI) return sumu('naotta');", '', /^b 読むたびに/],
  ['時計の 上限を 見ない', 'var kireta=function(){ return Date.now()-t0>=bkKagiriMs(); };', 'var kireta=function(){ return false; };', /^b 時計が/],
  ['返らない 読みを 切らない', "kagiri=setTimeout(function(){ sumu('naotta'); }", 'kagiri=setTimeout(function(){ }', /^b 読みが 返らない/],
  ['後から 着いた 返事を 受ける', 'return function(a){ if(sunda) return; try{', 'return function(a){ try{', /^b 読みが 返らない/, 'if(sunda) return; sunda=true;', 'sunda=true;'],
  ['待つ 間 覆いを 外す', 'mamoru(function(){ if(_ooi) _ooi.el.firstChild.textContent=BK_JI; })();', '_ooiHazusu();', /^a 待つ 間の/],
  ['待つ 字を 出さない', '_ooi.el.firstChild.textContent=BK_JI;', '{}', /^a 待つ 間の/],
  ['押した 番号を 合わせない', '    if(_oshiIma) _oshiIma.input=byBan();', '', /^a 30万・30万/],
  ['Enter で 押した 番号が 無いのを 見ない', 'if(_oshiIma) _oshiIma.input=byBan();', '_oshiIma.input=byBan();', /^a Enter/],
  ['新しい 表に 替えない', 'if(kae) bkKaeru(hyou);', '', /^a 30万・30万/],
  ['描き直しが 転んでも 出す', "naze='hiraki'; console.error(", 'console.error(', /^b 描き直しが/],
  ['替えた 後の 送信の 門を 外す', "if(bonusYomeru(gamen) && !bmToriMachi(gamen) && !bmOkuriMachi(gamen)) dasu(", 'if(bonusYomeru(gamen)) dasu(', /^b 替えた 後に/],
  ['6.1 替えた 後に 前の 表を 控える', 'if(gaku(e, furui)!==gaku(e, hyou)) k[e.id]=true;', 'if(gaku(e, hyou)!==gaku(e, hyou)) k[e.id]=true;', /^a 30万・30万/],
  ['6.1・6.2 倉庫に 依らない 人も 入れる', 'byZaiseki().filter(byIru).forEach(function(e){ if(gaku(e, furui)!==gaku(e, hyou))', 'byZaiseki().forEach(function(e){ if(true)', /^c 前月も/, 'if(k && k[e.id] && !zero && byIru(e))', 'if(k && k[e.id] && !zero)'],
  ['6.2 送る 時に 倉庫に 依るかを 見ない', 'if(k && k[e.id] && !zero && byIru(e))', 'if(k && k[e.id] && !zero)', /^c 替えた 後に/],
  ['6.3 ok:false を 着いたと 見る', 'if(k && !(r && r.ok===false))', 'if(k)', /^c ok:false/],
  ['6.3 ok:true だけ 着いたと 見る', 'if(k && !(r && r.ok===false))', 'if(k && r && r.ok===true)', /^a 30万・30万/],
  ['6.3 着いた 後も 控えを 残す', 'delete k[e.id]; if(koho)', 'if(koho)', /^c K は/],
  ['6.3 落ちた 人も 着いたと 見る', 'koho={ namae:e.name||\'\', tsuita:false }', 'koho={ namae:e.name||\'\', tsuita:true }', /^c K は/],
  ['6.3 送る 時に 控えを 捨てる', "bk.hito.push(koho); } }", "bk.hito.push(koho); delete k[e.id]; } }", /^c K は/],
  ['6.4 その場の 投げを 黙る', "console.error('★賞与の 保存が その場で 転びました★', _e); saveFailed(_e);", '', /^c 1人の/],
  ['6.4 帯の 控えの 転びを 保存の 失敗に する', "try{ if(k && !(r && r.ok===false)){ delete k[e.id]; if(koho) koho.tsuita=true; } }\n      catch(x){ console.error('★帯の 控えが 転びました★', x); }", 'if(k && !(r && r.ok===false)){ delete k[e.id]; if(koho) koho.tsuita=true; } throw new Error("控え");', /^c 名前の/],
  ['7.1 返事が 揃う 前に 出す', 'return Promise.all(yaku);', 'return Promise.race(yaku);', /^d 全部の/],
  ['7.1 口・支給月を 見ない', '|| !bonusDeteru() || bmKagi()!==bk.kagi) return;', '|| !bonusDeteru()) return;', /^d 最後の 返事の 時に ほかの 支給月/],
  ['7.1 画面を 見ない', '|| !bonusDeteru() || bmKagi()!==bk.kagi) return;', '|| bmKagi()!==bk.kagi) return;', /^d 最後の 返事の 時に (月給|ほかの 画面)/],
  ['7.1 30秒を 過ぎた 返事では 出さない', 'bmSusumu(); try{ bkDasu(bk); }', 'bmSusumu(); try{ if(!o.kire) bkDasu(bk); }', /^d 最後の 返事が 30秒/],
  ['7.1 前の 送りも 出す', '|| bk.no!==_bkNo ', '', /^d 前の 送り/],
  ['7.2 画面を 替えた 時に 見ない', 'renderFuri(); bkMiru();', 'renderFuri();', /^d 消える：ほかの 画面/],
  ['7.2 入力の 切り替えで 見ない', 'else renderInput();\n    bkMiru();', 'else renderInput();', /^d 消える：月給/],
  ['7.2 賞与を 描いた 時に 見ない', "bmEgaita('input');\n    bkMiru();", "bmEgaita('input');", /^d 消える：支給月/],
  ['7.2 いつも 消す', 'if(_bkDeteru!==null && (!bonusDeteru() || bmKagi()!==_bkDeteru)) bkKesu();', 'bkKesu();', /^d 消えない/],
  ['7.3 × で 消さない', "el.querySelector('.bk-x').addEventListener('click', bkKesu);", '', /^d 消える：×/],
  ['7.3 確定で 消さない', "{ bkKesu(); bonusTashikame(", '{ bonusTashikame(', /^d 消える：もう一度/],
  ['7.3 読み直しで 消さない', 'function reloadCloud(){\n    bkKesu();', 'function reloadCloud(){', /^d 消える：読み直し/],
  ['7.3 消す 時に 待って いる 送りも 捨てる', '    _bkDeteru=null; var el=', '    _bkDeteru=null; _bkNo++; var el=', /^d 全部の/],
  ['7.4 名前の 記号を 逃がさない', 'esc(h.namae)', 'h.namae', /^c 名前の/],
];
const MAWASU = WAKE(WAZA); let dame = 0, i = 0;
const hitotsu = async () => { while (i < MAWASU.length) { const [n, a, b, re, a2, b2] = MAWASU[i++]; let s = MOTO.a, c = s.split(a).length - 1; s = s.replace(a, () => b);
  if (a2) { c = c === 1 ? s.split(a2).length - 1 : c; s = s.replace(a2, () => b2); }
  if (c !== 1) { console.log('  ✗ 壊す 所が 1つに 決まらない（' + c + '） … ' + n); dame++; continue; }
  const r = await zenbu({ damaru: true, ...MOTO, a: s }, re);
  console.log((r.aka.length ? '  ✓ 赤 … ' : '  ✗ ★緑の まま（' + r.kazu + '本）★ … ') + n + (process.argv.includes('--naze') ? '\n      ' + String(r.aka[0]).slice(0, 240) : '')); if (!r.aka.length) dame++; } };
await Promise.all(Array.from({ length: 4 }, hitotsu));
console.log('[bonus-ichido --self-test] 壊し ' + MAWASU.length + '・見逃し ' + dame); process.exit(dame || !MAWASU.length ? 1 : 0);
