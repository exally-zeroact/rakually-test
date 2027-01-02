/* yomi-kara-2d1a.test.mjs — ★賞与の［確定］［Web公開］は 倉庫を 読み直し、画面に 最後に 描いた 額と 同じ 時だけ 進む★（2027-01-02 YOMI-KARA-2D-1a v4）
 * ★穴★ 開いた 後に 別の 端末で 前月の 給与や 前の 賞与が 直ると、古い 税・社保の まま 確定・公開が 出ていた。
 * ★通信なし★＝本物の app.js・store.js を jsdom で、倉庫だけ 偽物（組み立ては yomi-kara-2a と 同じ）。★期待値は 手計算の 数★（アプリの 率から 引かない）。
 * 手計算（東京・2026-07支給・甲・扶養0・介護なし 30歳・賞与20万）
 *   健保 20万×9.85%÷2＝9,850／支援金 20万×0.23%÷2＝230／厚年 20万×18.3%÷2＝18,300／雇用 20万×0.5%＝1,000 ＝ 29,380。源泉の 対象 170,620
 *   前月22万 4.084%＝6,968.1→6,968・手取り 163,652 ／ 前月30万 6.126%＝10,452.1→10,452・手取り 160,168
 *   年度の 累計 570万（573万まで 残り 3万）… 健保 3万×10.08%÷2＝1,512・社保 20,812・源泉 179,188×4.084%＝7,318・手取り 171,870
 *   賞与30万・前月22万 … 15,120＋27,450＋1,500＝44,070・源泉 255,930×4.084%＝10,452・手取り 245,478
 *   法定率が 替わり 健保 10.25% … 10,480＋18,300＋1,000＝29,780・源泉 170,220×4.084%＝6,951・手取り 163,269
 * 欄を 打って 焦点を 残した まま 押す 実機の 順は WebKit の 試験で 見る。
 * 使い方: node kyuyo/tests/yomi-kara-2d1a.test.mjs [--dake=^a] ／ --self-test（守りを 1つずつ 外して 赤に なるか） ／ どちらも --bu=1/3 で 分けて 回す */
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
  w.__YOMI_MACHI_MS__ = 50; w.__KIROKU_MACHI_MS__ = 400; w.__BK_MACHI_MS__ = 5; w.scrollTo = () => {}; w.Element.prototype.scrollIntoView = () => {}; w.fetch = () => Promise.reject(new Error('通信なし'));
  w.SUPA = { url: 'https://x.supabase.co', key: 'a' }; w.supabase = { createClient: () => k.client };
  for (const [s, c] of SRCS) { const e = d.createElement('script'); e.textContent = s.endsWith('js/app.js') ? src.a : s.endsWith('js/store.js') ? src.s : c; d.body.appendChild(e); }
  const A = w.__PAYSLIP_TEST, st = A.state;
  for (let i = 0; i < 200 && !(st._souko === 'ok' && st.employees.length); i++) await machi(10);
  if (st._souko !== 'ok') throw new Error('立ち上がらない（' + st._souko + '）');
  /* 外へ 出た 物。jun＝出た 順（hozon 賞与の 保存・web 公開・kumo 会社の 保存）／hako＝出た 拍の 競合の 窓の 印 */
  const deta = { hozon: [], getsuji: [], web: [], jun: [], hako: [] };
  w.Store.savePayslip = (ym, id, data, kind) => { if (kind === 'bonus') { deta.jun.push('hozon'); deta.hako.push(!!st._conflictHako); } (kind === 'bonus' ? deta.hozon : deta.getsuji).push({ ym, id, data: J(data) }); return Promise.resolve({ ok: true }); };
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
/* 2つの 出口。osu＝押して 門に 入る 所まで（公開は 確認窓の「はい」まで）／gaku＝画面に 出て いる 手取り／deta＝出た 人と 手取り */
const DE = {
  確定: { aku: (x) => x.nyuryoku(), osu: async (x) => x.osu('[data-confirm-bonus]'), gaku: (x, g) => x.gyou('差引支給額') === '¥' + g, kazu: (x) => x.deta.hozon.length, net: (x) => x.deta.hozon.map((h) => [h.id, h.data.net.toLocaleString('en-US')]), umu: (x) => { x.deta.hozon.length = 0; x.deta.web.length = 0; x.deta.jun.length = 0; } },
  公開: { aku: (x) => x.insatsu(), osu: async (x) => { x.osu('#b-webpub'); await x.matsu(() => /公開/.test(x.modal()), '公開の 確認窓'); x.hai(); await machi(0); }, gaku: (x, g) => x.kami().includes(g), kazu: (x) => x.deta.web.length, net: (x) => x.deta.web.map((i) => [i.employeeId, i.data.person.net.toLocaleString('en-US')]), umu: (x) => { x.deta.web.length = 0; x.deta.jun.length = 0; } },
};

async function zenbu(src, dake, bu) {
  const aka = []; let kazu = 0, ban = 0;
  const eq = (a, b, m) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((m || '') + ' 期待 ' + JSON.stringify(b) + ' 実際 ' + JSON.stringify(a)); };
  const ok = (a, m) => { if (!a) throw new Error(m); };
  const T = async (n, o, f) => { if (dake && !dake.test(n)) return; if (src.damaru && aka.length) return; if (bu && ban++ % bu[1] !== bu[0] - 1) return; kazu++; let t = null, x = null;
    try { await Promise.race([(async () => { x = await gamen(src, o); await f(x); })(), new Promise((_, ng) => { t = setTimeout(() => ng(new Error('20秒 待っても 終わらない')), 20000); })]); if (!src.damaru) console.log('  ✓ ' + n); }
    catch (e) { aka.push(n + ' … ' + e.message); if (!src.damaru) console.log('  ✗ ' + n + '\n      ' + String(e.message).slice(0, 900)); }
    finally { clearTimeout(t); if (x) { await machi(30); x.w.close(); } } };
  const O = (o = {}) => ({ emps: [hito('K')], month: '2026-07', bonus: { payYm: '2026-07', payDay: '2026-07-10', byEmp: { K: EN() } }, slips: [ps('2026-06', 'K', 220000)], ...o });
  const O2 = (o = {}) => O({ emps: [hito('K'), hito('L')], bonus: { payYm: '2026-07', payDay: '2026-07-10', byEmp: { K: EN(), L: EN() } }, slips: [ps('2026-06', 'K', 220000), ps('2026-06', 'L', 220000)], ...o });
  const aku = async (x, D, g = '163,652') => { D.aku(x); await x.matsu(() => x.A.byNakami().k === 'ok' && D.gaku(x, g), '画面の 手取り ' + g); D.umu(x); };
  /* 止まった＝窓の 字・出た物 0・覆いなし。閉じた 後に 競合の 印も 下りる */
  const tomatta = async (x, ji, m = '') => { await x.hazureta(); await x.matsu(() => x.modal().includes(ji), m + ' 止めの 字「' + ji + '」'); eq([x.deta.hozon.length, x.deta.web.length], [0, 0], m + ' 保存・公開'); eq(x.st._conflictHako, true, m + ' 窓の 間の 競合の 印'); await x.tojiru(); await machi(5); eq(!!x.st._conflictHako, false, m + ' 閉じた 後の 競合の 印'); };
  const deru = async (x, D, na, net) => { const n = D.kazu(x); await D.osu(x); await x.matsu(() => D.kazu(x) > n, na + 'が 出る'); await machi(20); eq(D.net(x), net, na + 'の 額'); eq(x.ooi(), false, '覆い'); eq(!!x.st._conflictHako, false, '競合の 印'); await x.tojiru(); };

  /* ── a 手計算・同じなら 1回で 出る ── */
  await T('a 確定＝社保29,380・源泉6,968・手取り163,652 の まま 保存・読みは 1本・覆いの 間は 何も 出ない', O(), async (x) => {
    const D = DE.確定; await aku(x, D); eq(['健康保険', '厚生年金', '雇用保険', '源泉所得税', '差引支給額'].map(x.gyou), ['¥10,080', '¥18,300', '¥1,000', '¥6,968', '¥163,652']);
    const y = x.k.yomi, h = x.nigiru(); x.q('[data-ba="K"]').focus(); await D.osu(x); await h.matsu(); eq(x.ji('.kt-ooi'), '確かめています'); ok(x.d.activeElement === x.d.body, '焦点が 残った'); eq([x.deta.jun.length, x.st._conflictHako], [0, true]); h.hanasu(); await x.hazureta();
    const s = x.deta.hozon[0].data; eq([x.deta.hozon.length, x.deta.hozon[0].ym, s.shikyuTotal, s.siTotal, s.si, s.tax, s.net, s.confirmed], [1, '2026-07', 200000, 29380, { health: 10080, kaigo: 0, pension: 18300, employ: 1000 }, 6968, 163652, true]);
    eq(x.k.yomi, y + 1, '読みの 本数'); await x.matsu(() => x.deta.web.length === 1, '確定の 後の 公開'); eq(x.deta.hako, [false, false], '出す 拍の 競合の 印'); eq(x.modal(), ''); eq(x.st._conflictHako, false); });
  await T('a 公開＝画面と 同じ 額が 1回で 出る・読みは 1本・「出した」の 印', O(), async (x) => { const D = DE.公開; await aku(x, D); ok(x.kami().includes('6,968'), '紙の 源泉'); const y = x.k.yomi, h = x.nigiru(); await D.osu(x); await h.matsu(); eq([x.ooi(), x.deta.web.length, !!x.st.onboardOutput], [true, 0, false]); h.hanasu(); await x.hazureta(); eq(D.net(x), [['K', '163,652']]); eq(x.deta.web[0].data.person.kojo.map((c) => c.value), [10080, 18300, 1000, 6968], '公開した 控除'); eq(x.deta.hako, [false]); eq([x.k.yomi, !!x.st.onboardOutput, x.modal()], [y + 1, true, '']); });

  /* ── b 倉庫の 行が 変わって いた・消えた ── */
  for (const [na, D] of Object.entries(DE)) {
    for (const [n, slips, g] of [['前月の 給与が 30万に', [ps('2026-06', 'K', 300000)], '160,168'], ['前の 賞与 570万が 足された', [ps('2026-06', 'K', 220000), psb('2026-05', 'K', 5700000)], '171,870']])
      if (na === '確定') await T('b 確定：' + n + '＝1押しで 新しい 額が 出る（BONUS-ICHIDO）', O(), async (x) => { await aku(x, D); x.k.slips = slips; await deru(x, D, na, [['K', g]]); ok(D.gaku(x, g), '新しい 額が 画面に 出て いない'); eq([x.A.byNakami().k, x.modal()], ['ok', '']); });
      else await T('b ' + na + '：' + n + '＝直っていたの 字→新しい 額→もう1回で 出る', O(), async (x) => { await aku(x, D); x.k.slips = slips; await D.osu(x); await tomatta(x, NAOTTA); ok(D.gaku(x, g), '新しい 額が 画面に 出て いない'); eq(x.A.byNakami().k, 'ok'); await deru(x, D, na, [['K', g]]); });
    await T('b ' + na + '：前月の 行が 消えた＝直っていたの 字→もう1回 押すと 未定の 字で 止まる', O(), async (x) => { await aku(x, D); x.k.slips = []; await D.osu(x); await tomatta(x, NAOTTA); x.nyuryoku(); await x.owatta(); eq(x.ji('#bonus-view .acc-net'), '源泉が 未定'); D.aku(x); await x.owatta(); const y = x.k.yomi; await D.osu(x); await machi(40);
      ok(x.modal().includes('まだ 決まっていない人が 1名 います'), x.modal()); ok(x.modal().includes(na === '公開' ? 'まだ公開していません。' : '確定しません'), x.modal()); eq([x.deta.hozon.length, x.deta.web.length, x.k.yomi, x.ooi()], [0, 0, y, false]); });
  }

  /* ── c 読みの 間に 変わる ── */
  for (const [na, D] of Object.entries(DE))
    await T('c ' + na + '：読みの 間に 支給月・支給日・額・口・取り込み・法定率が 変わる＝どれも 出ない', O({ slips: [ps('2026-06', 'K', 220000), ps('2026-11', 'K', 300000)] }), async (x) => {
      const b = x.st.bonus, moto = async () => { x.st.bonus.payYm = '2026-07'; x.st.bonus.payDay = '2026-07-10'; x.st.bonus.byEmp.K.amount = '200000'; await aku(x, D); };
      const ran = (s, v) => { const el = x.q(s); if (na === '確定') x.utsu(el, v); };
      for (const [n, kaeru, g] of [['支給月', async () => { ran('[data-bn="payYm"]', '2026-12'); x.st.bonus.payYm = '2026-12'; }, '160,168'], ['支給日', async () => { ran('[data-bn="payDay"]', '2026-07-20'); x.st.bonus.payDay = '2026-07-20'; }, '163,652'],
        ['額', async () => { ran('[data-ba="K"]', '300000'); x.st.bonus.byEmp.K.amount = '300000'; }, '245,478'], ['取り込み', async () => { await x.w.PayslipReloadCloud(); await x.owatta(); }, '163,652'], ['法定率', async () => { await x.rate(0.1025); }, '163,269']]) {
        await moto(); const h = x.nigiru(); await D.osu(x); await h.matsu(); await kaeru(); eq(x.ooi(), true, n + '：覆い'); h.hanasu(); await tomatta(x, KAWATTA, n); await x.matsu(() => x.A.byNakami().k === 'ok' && D.gaku(x, g), n + 'の 後の 額 ' + g); }
      await deru(x, D, na, [['K', '163,269']]); ok(b, ''); });
  await T('c 口だけが 替わった（読みは 成功・額も 同じ）＝出ない', O(), async (x) => { const D = DE.確定; await aku(x, D); let ake; const moto = x.w.Store.getPayslipsTashika; x.w.Store.getPayslipsTashika = () => new Promise((r) => { ake = r; }); await D.osu(x); await x.matsu(() => ake, '門の 読み'); x.w.Store.getPayslipsTashika = moto; x.w.Store.setKakuKuchi('V'); x.k.uid = 'V'; x.A.bonusEgaku(true); await x.owatta(); ok(D.gaku(x, '163,652'), '新しい 口の 額は 同じ'); ake([ps('2026-06', 'K', 220000)]); await tomatta(x, KAWATTA); });
  await T('c 公開：読みの 間に 紙が 月給に 替わる＝出ない', O(), async (x) => { const D = DE.公開; await aku(x, D); const h = x.nigiru(); await D.osu(x); await h.matsu(); x.st.printMode = 'monthly'; h.hanasu(); await tomatta(x, KAWATTA); });
  await T('c 公開の 確認窓の 間に 法定率が 届く＝「はい」で 出ない・新しい 額を 見て もう1回で 出る', O(), async (x) => { const D = DE.公開; await aku(x, D); x.osu('#b-webpub'); await x.matsu(() => x.modal(), '窓'); await x.rate(0.1025); ok(D.gaku(x, '163,269'), '窓の 後ろが 描き直って いない'); const y = x.k.yomi; x.hai(); await machi(30); ok(x.modal().includes(KAWATTA), x.modal()); eq([x.deta.web.length, x.k.yomi, !!x.st.onboardOutput], [0, y, false]); await x.tojiru(); await deru(x, D, '公開', [['K', '163,269']]); });
  await T('c 公開の 確認窓の 間に 倉庫を 読み直す＝「はい」で 出ない', O(), async (x) => { const D = DE.公開; await aku(x, D); x.osu('#b-webpub'); await x.matsu(() => x.modal(), '窓'); x.k.slips = [ps('2026-06', 'K', 300000)]; await x.w.PayslipReloadCloud(); await x.matsu(() => D.gaku(x, '160,168'), '描き直した 額'); x.hai(); await machi(30); ok(x.modal().includes(KAWATTA), x.modal()); eq(x.deta.web.length, 0); await x.tojiru(); await deru(x, D, '公開', [['K', '160,168']]); });

  /* ── d 焦点・2度押し・閉じる ── */
  await T('d 額の 欄に 焦点が 残った まま 確定（外れて change で 描き直る）＝1回目は 出ない・新しい 額を 見て 2回目で 出る', O(), async (x) => {
    const D = DE.確定; await aku(x, D); const el = x.q('[data-ba="K"]'); el.focus(); el.value = '300000'; el.dispatchEvent(new x.w.Event('input', { bubbles: true })); el.addEventListener('blur', () => el.dispatchEvent(new x.w.Event('change', { bubbles: true })));   /* jsdom は 外れても change を 出さない＝ブラウザの 代わりに 出す */
    ok(D.gaku(x, '163,652'), '打った だけで 描いた'); const y = x.k.yomi; await D.osu(x); await machi(40); ok(x.modal().includes(KAWATTA), '止まらない・' + x.modal()); eq([x.deta.hozon.length, x.k.yomi], [0, y]); ok(D.gaku(x, '245,478'), x.gyou('差引支給額')); await x.tojiru(); await deru(x, D, '確定', [['K', '245,478']]); });
  await T('d 確定を 続けて 2度 押す＝読みも 保存も 1回', O(), async (x) => { const D = DE.確定; await aku(x, D); const y = x.k.yomi, h = x.nigiru(); x.osu('[data-confirm-bonus]'); x.osu('[data-confirm-bonus]'); await h.matsu(); x.osu('[data-confirm-bonus]'); h.hanasu(); await x.hazureta(); await machi(30); eq([x.deta.hozon.length, x.deta.web.length, x.k.yomi], [1, 1, y + 1]); });
  await T('d 公開の 窓が 2つ 出て 両方「はい」＝読みも 公開も 1回・覆いが 残らない', O(), async (x) => { const D = DE.公開; await aku(x, D); const y = x.k.yomi, h = x.nigiru(); x.osu('#b-webpub'); x.osu('#b-webpub'); eq(x.d.querySelectorAll('.ui-modal-card').length, 2); x.hai(); await h.matsu(); x.hai(); await machi(20); h.hanasu(); await x.hazureta(); await machi(30); eq([x.deta.web.length, x.k.yomi, x.d.querySelectorAll('.kt-ooi,[inert]').length], [1, y + 1, 0]); });
  for (const [na, D] of Object.entries(DE))
    await T('d ' + na + '：読みの 間に 画面を 閉じる＝何も 書いて いない・打った 物は 端末の 写しに 残る', O(), async (x) => { await aku(x, D); const h = x.nigiru(); await D.osu(x); await h.matsu(); x.st.bonus.byEmp.K.amount = '234567'; x.A.persistSaveDebounced(); x.w.dispatchEvent(new x.w.Event('pagehide')); x.w.dispatchEvent(new x.w.Event('beforeunload')); await machi(60); eq(x.deta.jun, []); eq(x.ooi(), true); ok(Object.values({ ...x.w.localStorage }).some((v) => String(v).includes('234567')), '端末の 写しに 無い'); });

  /* ── e 読めない 5種 ── */
  for (const [na, D] of Object.entries(DE)) for (const [kumi, mei] of [[1, '圏外・返らない・訳の 無い 投げ'], [2, 'ログイン切れ・口違い・開き直し・読み落ち']])
    await T('e' + kumi + ' ' + na + '：' + mei + '＝その 字・画面は そのまま・出ない・直れば 1回で 出る', O(), async (x) => {
      await aku(x, D); const user = (e, id) => () => ({ data: { user: id ? { id } : null }, error: e ? { name: e, message: e } : null }), moto = x.w.Store.getPayslipsTashika;
      for (const [n, mae, ato, ji] of [
        ['圏外（ログインの 確かめが 届かない）', () => { x.k.user = user('AuthRetryableFetchError'); }, null, TSUSHIN],
        ['圏外（行の 読みが 届かない）', () => { x.k.slip = async () => { throw new TypeError('Failed to fetch'); }; }, null, TSUSHIN],
        ['倉庫の 失敗', () => { x.k.slip = async () => ERR(); }, null, TSUSHIN],
        ['返らない', () => { x.k.slip = () => new Promise(() => {}); }, null, TSUSHIN],
        ['naze の 無い 投げ', () => { x.w.Store.getPayslipsTashika = () => Promise.reject(new Error('訳なし')); }, null, TSUSHIN],
        ['空の 投げ', () => { x.w.Store.getPayslipsTashika = () => Promise.reject(); }, null, TSUSHIN],
        ['その場で 投げる', () => { x.w.Store.getPayslipsTashika = () => { throw new Error('その場'); }; }, null, TSUSHIN],
        ['ログイン切れ', () => { x.k.user = user('AuthSessionMissingError'); }, null, LOGIN], ['ログイン切れ（error なし）', () => { x.k.user = user(null); }, null, LOGIN],
        ['別の 人で ログイン', () => { x.k.user = user(null, 'V'); }, null, LOGIN],
        ['読みの 途中で 別の 人に', null, () => { x.k.user = user(null, 'V'); }, LOGIN],
        ['読みの 途中で 口ごと 替わる', null, () => { x.k.user = user(null, 'V'); x.w.Store.setKakuKuchi('V'); }, LOGIN],
        ['口が まだ 無い', null, () => { x.w.Store.setKakuKuchi(null); }, HIRAKI],
        ['読み落ち', null, async () => { x.k.kumo = async () => ERR(); await x.w.PayslipReloadCloud(); eq(x.st._souko, 'ng'); }, YOMI]].filter((c) => (c[3] === TSUSHIN) === (kumi === 1))) {
        if (mae) { mae(); await D.osu(x); } else { const h = x.nigiru(); await D.osu(x); await h.matsu(); await ato(); h.hanasu(); }
        await tomatta(x, MADA + '\n' + ji, n); if (!/読み落ち|口/.test(n)) ok(D.gaku(x, '163,652'), n + '：画面の 額が 変わった');
        x.k.user = x.k.slip = null; x.w.Store.getPayslipsTashika = moto; x.w.Store.setKakuKuchi('U'); if (n !== '読み落ち') await aku(x, D); }
      if (kumi === 2) { x.k.kumo = null; await x.w.PayslipReloadCloud(); await aku(x, D); } await deru(x, D, na, [['K', '163,652']]); });
  await T('e3 1問の 待ちは 15秒＝過ぎたら 通信の 字', O(), async (x) => { const D = DE.確定; await aku(x, D); delete x.w.__KIROKU_MACHI_MS__; const st = x.w.setTimeout, L = []; x.k.slip = () => new Promise(() => {}); x.w.setTimeout = (f, ms, ...a) => { if (ms === 15000) L.push(f); return st.call(x.w, f, ms, ...a); }; await D.osu(x); await x.matsu(() => L.length >= 3, '15秒の 時計（ログイン・会社・行）'); await machi(450); eq(x.ooi(), true); L.forEach((f) => f()); x.w.setTimeout = st; await tomatta(x, MADA + '\n' + TSUSHIN); });

  /* ── f 未定の 人・読みが 要らない ── */
  for (const [na, D] of Object.entries(DE)) {
    for (const [n, L] of [['賞与額', EN()], ['追加支給だけ', EN({ amount: '', addShikyu: [{ label: '特別', value: '100000', hikazei: false }] })]])
      await T('f ' + na + '：未定の 人が 1人（' + n + '）＝全員 止まる・読みに 行かない', O2({ slips: [ps('2026-06', 'K', 220000)], bonus: { payYm: '2026-07', payDay: '2026-07-10', byEmp: { K: EN(), L } } }), async (x) => { D.aku(x); await x.owatta(); D.umu(x); const y = x.k.yomi; await D.osu(x); await machi(60);
        const m = x.modal(); ok(m.startsWith(na === '公開' ? '公開できませんまだ公開していません。\n源泉所得税・社会保険が まだ 決まっていない人が 1名 います。' : '確定できません源泉所得税・社会保険が まだ 決まっていない人が 1名 います。'), m); eq(x.deta.jun, []); eq([x.k.yomi, x.ooi(), !!x.st.onboardOutput, x.d.querySelectorAll('.ui-modal-card').length], [y, false, false, 1]); });
    const IRANAI = () => O2({ emps: [hito('K'), hito('L', { employmentType: 'contractor' })], bonus: { payYm: '2026-07', payDay: '2026-07-10', byEmp: { K: EN({ prevAfter: '220000', ytd: '0' }), L: EN() } } });
    /* ★確定だけは 0人でも 必ず 読む★（SHOYO-ZERO-UE 決め4）＝0円に 直す 人の 前の 行が 要る */
    if (na === '確定') {
      await T('f 確定：読みが 要る 人が 0人（手入力・業務委託）でも 読んで 出る（読みは 1本・返るまで 1行も 出ない）', IRANAI(), async (x) => { await aku(x, D); const y = x.k.yomi, h = x.nigiru(); await D.osu(x); await h.matsu(); await machi(20); eq([x.deta.jun.length, x.ooi()], [0, true], '読みの 間'); h.hanasu(); await x.hazureta(); await x.matsu(() => D.kazu(x) >= 2, '確定'); await machi(20);
        eq([D.net(x), x.k.yomi - y, x.ooi(), !!x.st._conflictHako, x.modal()], [[['K', '163,652'], ['L', '200,000']], 1, false, false, '']); });
      await T('f 確定：読みが 要る 人が 0人でも 倉庫が 読めなければ 止まる（行0・公開0）→読めれば 1回で 出る', IRANAI(), async (x) => { await machi(20); x.k.slip = async () => ERR(); D.aku(x); await x.matsu(() => x.A.byNakami().k === 'ng' && D.gaku(x, '163,652'), '額'); D.umu(x); const y = x.k.yomi; await D.osu(x); await tomatta(x, MADA + '\n' + TSUSHIN); eq([x.k.yomi - y, x.deta.jun], [1, []]); ok(D.gaku(x, '163,652'), '画面の 額が 変わった');
        x.k.slip = null; await deru(x, D, na, [['K', '163,652'], ['L', '200,000']]); });
    } else await T('f ' + na + '：読みが 要る 人が 0人（手入力・業務委託）＝読まずに 出る（倉庫が 読めなくても）', IRANAI(), async (x) => { await machi(20); x.k.slip = async () => ERR(); D.aku(x); await x.matsu(() => x.A.byNakami().k === 'ng' && D.gaku(x, '163,652'), '額'); D.umu(x); const y = x.k.yomi; await D.osu(x); await machi(40); eq(x.k.yomi, y); eq([D.kazu(x), x.ooi(), !!x.st._conflictHako], [2, false, false], x.modal()); });
  }
  await T('f 読みが 要らない 時も 倉庫に つながらなければ 確定しない（前からの 歯止め）', O({ bonus: { payYm: '2026-07', payDay: '', byEmp: { K: EN({ prevAfter: '220000', ytd: '0' }) } } }), async (x) => { const D = DE.確定; await aku(x, D); x.k.kumo = async () => ERR(); await x.w.PayslipReloadCloud(); D.umu(x); await D.osu(x); await tomatta(x, MADA + '\n' + YOMI); eq([x.deta.hozon.length, x.deta.web.length, x.deta.jun], [0, 0, []]);
    /* 二重の 守り＝門の 読みが 成功と 言っても、倉庫に つながって いなければ 出す 所で 止まる */
    eq(x.st._souko, 'ng'); let yonda = 0; x.w.Store.getPayslipsTashika = async () => { yonda++; return []; }; await D.osu(x); await x.hazureta(); await machi(30); eq([yonda, x.deta.jun, x.modal()], [1, [], '']); ok(/まだ 確定していません/.test(x.fuda()), x.fuda()); });

  await T('f 画面が もう 読めて いない 時の 確定＝前からの 字・読みに 行かない', O(), async (x) => { x.k.slip = async () => ERR(); x.nyuryoku(); await x.matsu(() => x.A.byNakami().k === 'ng', '読めない'); x.k.slip = null; const D = DE.確定, y = x.k.yomi; D.umu(x); await D.osu(x); await machi(40); ok(x.modal().includes('を読めないので、賞与を計算できません。'), x.modal()); eq([x.deta.jun.length, x.k.yomi, x.ooi()], [0, y, false]); });

  /* ── g 見て いた 画面と 比べる ── */
  await T('g 1人選びの まま 公開：別の 人が 変わって いた＝全員に 戻して 見せる・もう1回で 全員 出る', O2(), async (x) => { const D = DE.公開; await aku(x, D); const s = x.q('#p-emp'); x.utsu(s, '0'); await machi(5); eq(x.st._printEmpId, 'K'); ok(!x.kami().includes('甲野L'), '1人の 紙に なって いない'); x.k.slips = [ps('2026-06', 'K', 220000), ps('2026-06', 'L', 300000)]; await D.osu(x); await tomatta(x, NAOTTA); eq([s.value, x.st._printEmpId], ['__all', null]); ok(D.gaku(x, '160,168') && x.kami().includes('甲野L'), '変わった 人が 紙に 出て いない'); await deru(x, D, '公開', [['K', '163,652'], ['L', '160,168']]); });
  await T('g 入力の 画面で 台帳の 取り込みの 返事（見えない 紙を 描く）＝描いた 額を 替えない・1回で 出る', O(), async (x) => { const D = DE.確定; await aku(x, DE.公開); await aku(x, D); eq(x.st.printMode, 'bonus'); x.w.Store.getLedger = async () => ({ rows: [], count: 0 }); await x.A.importLedgerForMonth(); await x.tojiru(); D.umu(x); await deru(x, D, '確定', [['K', '163,652']]); });
  await T('g 紙が 古い まま 見えない 入力の 画面だけ 描き直った＝公開は 出ない', O(), async (x) => { const D = DE.公開; await aku(x, DE.確定); await aku(x, D); x.utsu(x.q('[data-ba="K"]'), '300000'); ok(D.gaku(x, '163,652'), '紙まで 描き直った'); ok(DE.確定.gaku(x, '245,478'), '入力の 画面が 描き直って いない'); await D.osu(x); await machi(40); eq(x.deta.web.length, 0); ok(x.modal().includes(KAWATTA), x.modal()); await x.tojiru(); ok(D.gaku(x, '245,478'), '新しい 紙'); });

  /* ── h 覆い・溜めた 保存・競合の 印 ── */
  const kaeri = (p) => Promise.race([p.then((r) => (r && r.ok ? '届いた' : '落ちた')), machi(250).then(() => '返らない')]);
  for (const [na, D] of Object.entries(DE))
    await T('h ' + na + '：溜めた 保存は 出す 処理の 後に 出る・止めた 時も 出る', O(), async (x) => {
      await aku(x, D); let h = x.nigiru(); await D.osu(x); await h.matsu(); let p = x.A.persistSave(); await machi(10); eq(x.deta.jun, [], '覆いの 間に 出た'); h.hanasu(); eq(await kaeri(p), '届いた'); await machi(5);
      if (na === '公開') { eq(x.deta.jun.slice(0, 2), ['web', 'kumo']); eq(!!x.deta.snap.onboardOutput, true, '溜めた 保存が 出す 処理より 先（「出した」の 印が 入って いない）'); } else { eq(x.deta.jun[0], 'hozon'); eq(x.deta.jun.filter((j) => j === 'kumo').length, 2, '確定 自身の 保存と 溜めた 保存 ' + x.deta.jun); eq(x.deta.jun[x.deta.jun.length - 1], 'kumo'); }
      await aku(x, D); h = x.nigiru(); await D.osu(x); await h.matsu(); p = x.A.persistSave(); h.hanasu(ERR()); eq(await kaeri(p), '届いた', '止めた 時'); eq(x.deta.jun, ['kumo']); await tomatta(x, TSUSHIN); });
  await T('h 先に 立って いた 競合の 印は 出ても 止めても 残る', O(), async (x) => { const D = DE.公開; await aku(x, D); x.st._conflictHako = true; await D.osu(x); await x.matsu(() => x.deta.web.length === 1, '公開'); await machi(20); eq(x.st._conflictHako, true); x.k.slip = async () => ERR(); await D.osu(x); await x.matsu(() => x.modal().includes(MADA), '止めの 字'); await x.tojiru(); await machi(10); eq(x.st._conflictHako, true); });
  await T('h 出す 処理・比べ・覆い・描き直しが 途中で 投げる＝覆いも 印も 残らず、溜めた 保存は 出る', O(), async (x) => {
    const D = DE.公開, sumi = (m) => eq([x.ooi(), x.d.querySelectorAll('[inert]').length, !!x.st._conflictHako], [false, 0, false], m);
    await aku(x, D); const pub = x.w.Store.publishMeisai; x.w.Store.publishMeisai = () => { throw new Error('その場で 転ぶ'); }; let h = x.nigiru(); await D.osu(x); await h.matsu(); let p = x.A.persistSave(); h.hanasu(); eq(await kaeri(p), '届いた', '出す 処理が 転ぶ'); await machi(10); sumi('出す 処理'); x.w.Store.publishMeisai = pub; await x.tojiru();
    await aku(x, D); h = x.nigiru(); await D.osu(x); await h.matsu(); p = x.A.persistSave(); const SZ = x.w.eval('typeof ShoyoZei!=="undefined"?ShoyoZei:window.ShoyoZei'), si = SZ.calcBonusSI; SZ.calcBonusSI = () => { throw new Error('計算が 転ぶ'); }; h.hanasu(); await x.hazureta(); SZ.calcBonusSI = si; eq(await kaeri(p), '届いた', '計算が 転ぶ'); await tomatta(x, MADA + '\n' + HIRAKI, '計算'); sumi('計算');   /* 計算が 投げた 人は 印に なる＝額が 変わった 扱い → 描き直しも 転ぶ → 訳の 字 */
    await aku(x, D); h = x.nigiru(); await D.osu(x); await h.matsu(); p = x.A.persistSave(); { const b = x.st.bonus, v = b.payDay; let n = 0; Object.defineProperty(b, 'payDay', { configurable: true, enumerable: true, get() { Object.defineProperty(b, 'payDay', { value: v, writable: true, configurable: true, enumerable: true }); n++; throw new Error('比べが 転ぶ'); } }); h.hanasu(); eq(await kaeri(p), '届いた', '比べが 転ぶ'); eq(n, 1, '1回だけ 転んだ'); } await tomatta(x, MADA + '\n' + TSUSHIN, '比べ'); sumi('比べ');
    await aku(x, D); const ap = x.d.body.appendChild; x.d.body.appendChild = function (e) { if (e.className === 'kt-ooi') throw new Error('覆いが 転ぶ'); return ap.call(this, e); }; await D.osu(x); await machi(20); delete x.d.body.appendChild; await tomatta(x, MADA + '\n' + TSUSHIN, '覆い'); sumi('覆い');
    await aku(x, D); h = x.nigiru(); await D.osu(x); await h.matsu(); let mado = 0; x.d.body.appendChild = function (e) { if (/ui-modal/.test(e.className)) { mado++; throw new Error('窓が 転ぶ'); } return ap.call(this, e); }; h.hanasu(ERR()); await x.matsu(() => mado, '窓の 転び'); await machi(20); delete x.d.body.appendChild; sumi('窓');
    await aku(x, D); x.k.slips = [ps('2026-06', 'K', 300000)]; const R = x.w.eval('typeof Render!=="undefined"?Render:window.Render'), bu0 = R.build; h = x.nigiru(); await D.osu(x); await h.matsu(); p = x.A.persistSave(); R.build = () => { throw new Error('紙が 転ぶ'); }; h.hanasu(); eq(await kaeri(p), '届いた', '描き直しが 転ぶ'); await machi(20); R.build = bu0; await tomatta(x, MADA + '\n' + HIRAKI, '描き直し'); sumi('描き直し'); eq(x.deta.web.length, 0);
    await aku(x, D, '160,168'); await deru(x, D, '公開', [['K', '160,168']]); });

  /* ── i ページ分け・月次 ── */
  await T('i 1,120行（2ページ目の 最後の 行が 変わって いた）＝見つける・1押しで 出る', O({ emps: [hito('Z')], bonus: { payYm: '2026-07', payDay: '', byEmp: { Z: EN() } }, slips: [...Array.from({ length: 1119 }, (_, i) => ps('2026-06', 'A' + String(i).padStart(4, '0'), 100000)), ps('2026-06', 'Z', 220000)] }), async (x) => { const D = DE.確定; await aku(x, D); x.k.slips = x.k.slips.slice(0, 1119).concat(ps('2026-06', 'Z', 300000)); const L = []; x.k.slip = async (q) => { L.push(q.kara); }; await deru(x, D, '確定', [['Z', '160,168']]); eq(L.slice(0, 4), [0, 1000, 0, 1000]); ok(D.gaku(x, '160,168'), '額'); });
  await T('i 月次の 確定と 公開は 今まで通り（賞与の 読みを しない・読めなくても 出る）', O(), async (x) => { await aku(x, DE.公開); x.nyuryoku(); await x.owatta(); x.osu('.imode[data-imode="monthly"]'); await machi(10); x.k.slip = async () => ERR(); const y = x.k.yomi; x.deta.getsuji.length = 0; x.osu('#input-list .econf'); await x.matsu(() => x.deta.getsuji.some((h) => h.id === 'K' && h.data.confirmed === true), '月次の 確定'); await x.tojiru(); await machi(20); eq(x.k.yomi, y, '月次の 確定で 賞与を 読んだ');
    x.osu('.bn[data-scr="scr-print"]'); x.osu('.pmode[data-pmode="monthly"]'); await machi(10); eq(x.k.yomi, y + 1, '紙を 開いた 時の 読み'); x.deta.web.length = 0; x.osu('#b-webpub'); await x.matsu(() => x.modal(), '確認窓'); x.hai(); await x.matsu(() => x.deta.web.length === 1, '月次の 公開'); await machi(10); eq([x.deta.web[0].kind, x.k.yomi, x.ooi(), x.modal()], ['monthly', y + 1, false, '']); });
  return { aka, kazu };
}

const MOTO = { s: yomu('js/store.js'), a: yomu('js/app.js') };
const BU = (arg('bu').match(/^(\d+)\/(\d+)$/) || []).slice(1).map(Number), bu = BU.length ? BU : null;
if (arg('bu') && !(bu && bu[0] >= 1 && bu[0] <= bu[1])) { console.log('--bu=1/3 の 形で'); process.exit(1); }
if (!process.argv.includes('--self-test')) {
  const r = await zenbu(MOTO, arg('dake') ? new RegExp(arg('dake')) : null, bu); console.log('[yomi-kara-2d1a] ' + (r.aka.length ? '★赤 ' + r.aka.length + '★' : '緑') + '（' + r.kazu + '本' + (bu ? '・' + arg('bu') : '') + '）'); process.exit(r.aka.length || !r.kazu ? 1 : 0);
}
/* ★自己確認★＝守りを 1つずつ 外して 赤が 出るか（[名, どちら, 元, 替え, 回す 試験]） */
const WAZA = [
  /* 紙の「壊す＝」 */
  ['E を 焦点の 後に 取る', 'a', 'if(ae && ae!==document.body && ae.blur) ae.blur();\n    if(!bonusYomeru(gamen)) return;', 'if(ae && ae!==document.body && ae.blur) ae.blur(); E=_bmEgaita;\n    if(!bonusYomeru(gamen)) return;', /^d 額の 欄/],
  ['E を 窓の 後に 取る', 'a', "bonusTashikame(E, 'print', dasu); else", "bonusTashikame(_bmEgaita, 'print', dasu); else", /^c 公開の 確認窓の 間に 法定率/],
  ['画面の 名を 見ない', 'a', 'return !!E && E.gamen===gamen && ', 'return !!E && ', /^g 紙が 古い/],
  ['④を 確定だけに', 'a', 'if(mitei.length){   /* ★公開も', "if(mitei.length && gamen==='input'){   /* ★公開も", /^f 公開：未定の 人が 1人（賞与額/],
  ['④を 公開だけに', 'a', 'if(mitei.length){   /* ★公開も', "if(mitei.length && gamen==='print'){   /* ★公開も", /^f 確定：未定の 人が 1人（賞与額/],
  ['④で 追加支給だけの 人を 見ない', 'a', 'filter(function(e){ if(!(byKazei(e)>0)) return false; try', 'filter(function(e){ if(!(num(bonusEntry(e).amount)>0)) return false; try', /^f 公開：未定の 人が 1人（追加/],
  ['読めた 後の 比べを 常に 同じに', 'a', "naze=!bmMama(E, gamen)?'kawatta':((iru && bmKekka(hyou)!==E.ji)?'naotta':null);", 'naze=null;', /^b 確定：前月の 給与/],
  ['変わった 時に 読んだ 表を 捨てずに 入れる', 'a', "if(naze==='naotta') _by={", 'if(hyou) _by={', /^c 確定：/],
  ['全員に 戻さない', 'a', "if(gamen==='print'){ state._printEmpId=null;", "if(false){ state._printEmpId=null;", /^g 1人選び/],
  ['溜めた 保存を 出さない', 'a', 'finally{ _tameOkuru(ato); }   /* ★出す 処理より 後★ */', 'finally{ }', /^h 公開：/],
  ['確定の 釦に 門を 付けない', 'a', "bonusTashikame(_bmEgaita, 'input', function(gyou){", '(function(E, g, f){ f(); })(_bmEgaita, \'input\', function(gyou){', /^b 確定：前月の 給与/],
  ['公開の 釦に 門を 付けない', 'a', "if(bon) bonusTashikame(E, 'print', dasu); else dasu(); });", 'dasu(); });', /^b 公開：前月の 給与/],
  /* 決め1 */
  ['決め1 入力の 画面で 描いた 額を 控えない', 'a', "    bmEgaita('input');\n", '', /^a 確定/],
  ['決め1 印刷で 描いた 額を 控えない', 'a', "if(isBonus && byAiteru('scr-print')) bmEgaita('print');", '', /^a 公開/],
  ['決め1 見えない 紙でも 控える', 'a', "if(isBonus && byAiteru('scr-print')) bmEgaita('print');", "if(isBonus) bmEgaita('print');", /^g 入力の/],
  ['決め1 読み直した 前月を 計算に 使わない', 'a', 'prevMap=hyou?hyou.prev:', 'prevMap=false?hyou.prev:', /^b 確定：前月の 給与/],
  ['決め1 読み直した 累計を 計算に 使わない', 'a', 'ytdMap=hyou?hyou.ytd:', 'ytdMap=false?hyou.ytd:', /^b 確定：前の 賞与/],
  ['決め1 総支給だけ 比べる', 'a', 'return [e.id, c.totalGross, s.health, s.kaigo, s.pension, s.employ, c.taxAmt, c.net, !!c.noPrev, !!c.taxMitei, !!c.szMissing]; }', 'return [e.id, c.totalGross]; }', /^b 確定：前月の 給与/],
  ['決め1 印に 支給日を 入れない', 'a', "+'|'+((state.bonus||{}).payDay||'')+'|'+byBan(); }", "+'|'+byBan(); }", /^c 確定：/],
  ['決め1 印に 読みの 番号を 入れない', 'a', "+'|'+((state.bonus||{}).payDay||'')+'|'+byBan(); }", "+'|'+((state.bonus||{}).payDay||''); }", /^c 確定：/],
  ['決め1 印に 口・支給月・番号を 入れない', 'a', "return byKagi()+'|'+((state.bonus||{}).payDay||'')+'|'+byBan(); }", "return ((state.bonus||{}).payDay||''); }", /^c 口だけ/],
  /* 決め2・3 */
  ['決め2 覆いの 間の 2本目を 止めない', 'a', 'function bonusTashikame(E, gamen, dasu){\n    if(_ooi) return;', 'function bonusTashikame(E, gamen, dasu){', /^d 公開の 窓が 2つ/],
  ['決め2 焦点を 外さない', 'a', 'if(ae && ae!==document.body && ae.blur) ae.blur();\n    if(!bonusYomeru(gamen)) return;', 'if(!bonusYomeru(gamen)) return;', /^a 確定/],
  ['決め2 読む 前に 比べない', 'a', "if(!bmMama(E, gamen)){ bmTomeru('kawatta', gamen); return; }", '', /^d 額の 欄/],
  ['決め2 読めるかの 門を 外す', 'a', 'ae.blur();\n    if(!bonusYomeru(gamen)) return;', 'ae.blur();', /^f 画面が もう/],
  ['決め2 競合の 印を 立てない', 'a', 'if(cf) state._conflictHako=true;\n    try{ _ooiDasu();', 'try{ _ooiDasu();', /^a 確定/],
  ['決め2 先に 立って いた 印も 下ろす', 'a', 'cf=!state._conflictHako, hyou=null', 'cf=true, hyou=null', /^h 先に/],
  ['決め2 覆いを 出さない', 'a', 'try{ _ooiDasu(); p=Promise.resolve(bySouko(ym));', 'try{ p=Promise.resolve(bySouko(ym));', /^a 公開/],
  ['決め3 公開・振込も 0人で 読む', 'a', "if(!iru && gamen!=='input'){ dasu(); return; }", '', /^f 公開：読みが/],
  ['決め3 確定も 0人なら 読まない（SHOYO-ZERO-UE 決め4 を 戻す・読んで 出る）', 'a', "if(!iru && gamen!=='input'){ dasu(); return; }", 'if(!iru){ dasu(); return; }', /^f 確定：読みが 要る 人が 0人（/],
  ['決め3 確定も 0人なら 読まない（SHOYO-ZERO-UE 決め4 を 戻す・読めないと 止まる）', 'a', "if(!iru && gamen!=='input'){ dasu(); return; }", 'if(!iru){ dasu(); return; }', /^f 確定：読みが 要る 人が 0人でも/],
  ['決め3 その場の 投げを 受けない', 'a', 'try{ _ooiDasu(); p=Promise.resolve(bySouko(ym)); }catch(e){ p=Promise.reject(e); }', '_ooiDasu(); p=Promise.resolve(bySouko(ym));', /^e1 確定/],
  ['決め3 1問 15秒で 切らない', 's', "window.__KIROKU_MACHI_MS__ : 15000", "window.__KIROKU_MACHI_MS__ : 60000", /^e3 /],
  /* 決め4 */
  ['決め4 読めた 後に 今の 画面と 比べない', 'a', "naze=!bmMama(E, gamen)?'kawatta':((iru && bmKekka(hyou)", 'naze=false?0:((iru && bmKekka(hyou)', /^c 確定：/],
  ['決め4 紙が 月給に 替わったのを 見ない', 'a', "(gamen==='input'||state.printMode==='bonus') && ", '', /^c 公開：読みの 間に 紙/],
  ['決め4 読み直した 表と 比べない', 'a', "((iru && bmKekka(hyou)!==E.ji)?'naotta':null)", 'null', /^b 公開：前月の 給与/],
  ['決め4 競合の 印を 下ろす 前に 出す', 'a', 'if(!naze){ orosu(); if(', 'if(!naze){ if(', /^a 確定/],
  ['決め4 出す 中の 倉庫の 歯止めを 外す', 'a', "if(soukoMachi()||soukoNG()){ toast('クラウドに つながらないので、賞与は", "if(false){ toast('クラウドに つながらないので、賞与は", /^f 読みが 要らない/],
  /* 決め5 */
  ['決め5 新しい 表を 入れない', 'a', "if(naze==='naotta') _by={ k:'ok', kagi:byKagi(), ban:_by.ban+1, prev:hyou.prev, ytd:hyou.ytd }; else byMiru();", 'byMiru();', /^b 公開：前月の 給与/],
  ['決め5 止めた 時に 描き直さない', 'a', "sel.value='__all'; }\n    try{ bonusEgaku(true); }", "sel.value='__all'; }\n    try{ }", /^b 公開：前月の 給与/],
  ['決め5 読めない 訳を 見ない', 'a', "naze=(e&&e.naze)||'tsushin';", "naze='tsushin';", /^e2 確定/],
  ['決め5 空の 投げで 転ぶ', 'a', "naze=(e&&e.naze)||'tsushin';", "naze=e.naze||'tsushin';", /^e1 確定/],
  ['決め5 読み落ちの 訳', 's', "naze_(new Error('クラウドを 読み込めて いない'),'yomi')", "new Error('クラウドを 読み込めて いない')", /^e2 確定/],
  ['決め5 通信の 失敗を ログイン切れと 言う', 's', "(r&&r.error&&String(r.error.name||'')!=='AuthSessionMissingError')?'tsushin':'login'", "'login'", /^e1 確定/],
  ['決め5 ログイン切れを 通信と 言う', 's', "!=='AuthSessionMissingError')?'tsushin':'login'", "!=='AuthSessionMissingError')?'tsushin':'tsushin'", /^e2 確定/],
  ['決め5 口違いを 開き直しと 言う', 's', "naze_(_kuchiMadaErr('明細'), _kakuKuchi?'login':'hiraki')", "naze_(_kuchiMadaErr('明細'), 'hiraki')", /^e2 確定/],
  ['決め5 口が 無いのを ログイン切れと 言う', 's', "naze_(_kuchiMadaErr('明細'), _kakuKuchi?'login':'hiraki')", "naze_(_kuchiMadaErr('明細'), 'login')", /^e2 確定/],
  ['決め5 途中で 替わった 人の 訳', 's', "naze_(new Error('ログインが 替わった'), _kakuKuchi?'login':'hiraki')", "new Error('ログインが 替わった')", /^e2 確定/],
  ['決め5 描き直しが 転ぶと 黙って 止まる', 'a', "try{ bonusEgaku(true); }catch(e){ console.error('★止めた 後の 描き直しが 転びました★', e); return uiAlert('まだ出していません。\\n'+KAKUTEI_TOME_JI.hiraki); }", 'bonusEgaku(true);', /^h /],
  ['決め5 窓の 前に 競合の 印を 下ろす', 'a', 'if(naze) return bmTomeru(naze, gamen, hyou);', 'orosu(); if(naze) return bmTomeru(naze, gamen, hyou);', /^b 公開：前月の 給与/],
  ['決め5 転んだ 時に 競合の 印を 下ろさない', 'a', "      .catch(function(e){ console.error('★賞与を 出す 処理が 転びました★', e); })\n      .then(orosu);", "      .then(orosu).catch(function(e){ console.error('★賞与を 出す 処理が 転びました★', e); });", /^h 出す 処理/],
  /* 決め6 */
  ['決め6 止めた 時に 覆いを 外さない', 'a', "描き直しが 転びました★', e); }\n        finally{ ato=_ooiHazusu(); }", "描き直しが 転びました★', e); }\n        finally{ if(!naze) ato=_ooiHazusu(); }", /^b 公開：前月の 給与/],
  ['決め6 溜めた 保存を 出す 処理の 前に', 'a', 'try{ if(!naze){ orosu(); if(', 'try{ _tameOkuru(ato); ato=null; if(!naze){ orosu(); if(', /^h 公開：/],
  ['決め6 出す 処理が 転ぶと 溜めた 保存を 出さない', 'a', "dasu(gamen==='input'?gyou:undefined); } }\n        finally{ _tameOkuru(ato); }   /* ★出す 処理より 後★ */", "dasu(gamen==='input'?gyou:undefined); } _tameOkuru(ato); }\n        finally{ }", /^h 出す 処理/],
  /* 月次 */
  ['月次の 公開にも 賞与の 門', 'a', "if(bon) bonusTashikame(E, 'print', dasu); else dasu(); });", "bonusTashikame(E, 'print', dasu); });", /^i 月次/],
];
let dame = 0, kazuW = 0;
for (const [i, [n, d, a, b, re]] of WAZA.entries()) {
  if (bu && i % bu[1] !== bu[0] - 1) continue; kazuW++;
  const c = MOTO[d].split(a).length - 1;
  if (c !== 1) { console.log('  ✗ 壊す 所が 1つに 決まらない（' + c + '） … ' + n); dame++; continue; }
  const r = await zenbu({ damaru: true, ...MOTO, [d]: MOTO[d].replace(a, () => b) }, re);
  console.log((r.aka.length ? '  ✓ 赤 … ' : '  ✗ ★緑の まま（' + r.kazu + '本）★ … ') + n + (process.argv.includes('--naze') ? '\n      ' + String(r.aka[0]).slice(0, 260) : '')); if (!r.aka.length) dame++;
}
console.log('[yomi-kara-2d1a --self-test' + (bu ? ' ' + arg('bu') : '') + '] 壊し ' + kazuW + '・見逃し ' + dame); process.exit(dame || !kazuW ? 1 : 0);
