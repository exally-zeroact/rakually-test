/* yomi-kara-2d1b-furi.test.mjs — ★賞与の［全銀ファイル］［振込一覧Excel］は 倉庫を 読み直し、画面に 最後に 描いた 額と 同じ 時だけ 作る★（2027-01-02 YOMI-KARA-2D-1b）
 * ★穴★ 開いた 後に 別の 端末で 前月の 給与が 直ると、古い 手取りの まま 銀行の ファイルが 出ていた。
 * ★通信なし★＝組み立ては yomi-kara-2d1a と 同じ。★期待値は 手計算★（東京・2026-07支給・甲・扶養0・30歳・賞与20万・社保29,380・源泉の 対象 170,620）
 *   前月22万・24万 4.084%＝6,968・手取り 163,652 ／ 前月30万 6.126%＝10,452・手取り 160,168
 * 使い方: node kyuyo/tests/yomi-kara-2d1b-furi.test.mjs [--dake=^a] ／ --self-test（守りを 1つずつ 外して 赤に なるか） ／ どちらも --bu=1/3 で 分けて 回す */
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
  w.__YOMI_MACHI_MS__ = 50; w.__KIROKU_MACHI_MS__ = 400; w.scrollTo = () => {}; w.Element.prototype.scrollIntoView = () => {}; w.fetch = () => Promise.reject(new Error('通信なし'));
  w.SUPA = { url: 'https://x.supabase.co', key: 'a' }; w.supabase = { createClient: () => k.client };
  for (const [s, c] of SRCS) { const e = d.createElement('script'); e.textContent = s.endsWith('js/app.js') ? src.a : s.endsWith('js/store.js') ? src.s : c; d.body.appendChild(e); }
  const A = w.__PAYSLIP_TEST, st = A.state;
  for (let i = 0; i < 200 && !(st._souko === 'ok' && st.employees.length); i++) await machi(10);
  if (st._souko !== 'ok') throw new Error('立ち上がらない（' + st._souko + '）');
  /* 外へ 出た 物。jun＝出た 順（hozon 賞与の 保存・web 公開・kumo 会社の 保存）／hako＝出た 拍の 競合の 窓の 印 */
  const deta = { hozon: [], getsuji: [], web: [], jun: [], hako: [], file: [] };
  w.Store.savePayslip = (ym, id, data, kind) => { if (kind === 'bonus') { deta.jun.push('hozon'); deta.hako.push(!!st._conflictHako); } (kind === 'bonus' ? deta.hozon : deta.getsuji).push({ ym, id, data: J(data) }); return Promise.resolve({ ok: true }); };
  w.Store.publishMeisai = async (items) => { deta.jun.push('web'); deta.hako.push(!!st._conflictHako); deta.web.push(...J(items)); };
  w.Store.listMeisaiPub = async () => [];
  /* 銀行へ 出る 物＝全銀は 中の 字、Excel は セル */
  w.FileOut.deliver = (b, na) => { deta.file.push({ na, ji: Buffer.from(b).toString('latin1') }); return Promise.resolve({ how: 'download' }); };
  w.PayslipXlsx.downloadSheets = (s, o2) => { deta.file.push({ na: o2.filename, aoa: J(s[0].aoa) }); };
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
/* 2つの 口。gaku＝出た 物から 読んだ [[氏名か番号, 額]…] */
const DE = {
  全銀: { b: '#b-zengin', gaku: (f) => f.ji.split(/\r?\n/).filter((l) => l[0] === '2').map((l) => [l.slice(43, 50), Number(l.slice(80, 90))]) },
  Excel: { b: '#b-furixlsx', gaku: (f) => f.aoa.slice(1, -1).map((r) => [String(r[7]), Number(r[8])]) },
};

async function zenbu(src, dake, bu) {
  const aka = []; let kazu = 0, ban = 0;
  const eq = (a, b, m) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((m || '') + ' 期待 ' + JSON.stringify(b) + ' 実際 ' + JSON.stringify(a)); };
  const T = async (n, o, f) => { if (dake && !dake.test(n)) return; if (src.damaru && aka.length) return; if (bu && ban++ % bu[1] !== bu[0] - 1) return; kazu++; let t = null, x = null;
    try { await Promise.race([(async () => { x = await gamen(src, o); await f(x); })(), new Promise((_, ng) => { t = setTimeout(() => ng(new Error('20秒 待っても 終わらない')), 20000); })]); if (!src.damaru) console.log('  ✓ ' + n); }
    catch (e) { aka.push(n + ' … ' + e.message); if (!src.damaru) console.log('  ✗ ' + n + '\n      ' + String(e.message).slice(0, 900)); }
    finally { clearTimeout(t); if (x) { await machi(30); x.w.close(); } } };
  const O = (h = {}, o = {}) => ({ emps: [hito('K', h)], month: '2026-07', bonus: { payYm: '2026-07', payDay: '2026-07-10', byEmp: { K: EN() } }, slips: [ps('2026-06', 'K', 220000)], ...o });
  const TAI = { retired: true, retiredYmd: '2026-07-31', taishokuYmd: '2026-07-31' };
  const aku = async (x, g = '163,652') => { x.furikomi(); await x.matsu(() => x.A.byNakami().k === 'ok' && x.ji('#furi-box').includes(g), '振込の 画面の 額 ' + g); await machi(5); x.deta.file.length = 0; };
  const deru = async (x, D, gaku) => { x.osu(D.b); await x.matsu(() => x.deta.file.length > 0, 'ファイル'); await machi(20); eq(x.deta.file.length, 1, 'ファイルの 数'); eq(D.gaku(x.deta.file[0]), gaku, '中の 額'); eq([x.ooi(), !!x.st._conflictHako, x.modal()], [false, false, ''], '覆い・印・窓'); };
  const tomatta = async (x, ji) => { await x.hazureta(); await x.matsu(() => x.modal().includes(ji), '止めの 字「' + ji + '」'); eq(x.deta.file.length, 0, 'ファイルの 数'); eq([...x.d.querySelectorAll('.ui-modal-card')].length, 1, '窓の 数'); await x.tojiru(); await machi(10); eq(!!x.st._conflictHako, false, '競合の 印'); };

  for (const [na, D] of Object.entries(DE)) for (const [hn, h] of [['在籍', {}], ['退職（月末）', TAI]]) {
    await T('a ' + na + '・' + hn + '：変わって いない＝1回で 1個・読みは 1本', O(h), async (x) => { await aku(x); const y = x.k.yomi; await deru(x, D, [['1234567', 163652]]); eq(x.k.yomi, y + 1, '読み'); });
    await T('b ' + na + '・' + hn + '：前月が 30万に 直った＝1回目は 0個・2回目に 160,168', O(h), async (x) => { await aku(x); x.k.slips = [ps('2026-06', 'K', 300000)]; x.osu(D.b); await tomatta(x, NAOTTA); eq(x.ji('#furi-box').includes('160,168'), true, '描き直し'); await deru(x, D, [['1234567', 160168]]); });
    await T('c ' + na + '・' + hn + '：前月が 24万に（率の 段が 同じ）＝1回で 1個', O(h), async (x) => { await aku(x); x.k.slips = [ps('2026-06', 'K', 240000)]; await deru(x, D, [['1234567', 163652]]); });
    await T('d ' + na + '・' + hn + '：前月の 行が 消えた＝0個・釦は 灰色', O(h), async (x) => { await aku(x); x.k.slips = []; x.osu(D.b); await tomatta(x, NAOTTA); eq([x.q('#b-zengin').disabled, x.q('#b-furixlsx').disabled], [true, true]); eq(x.ji('#furi-box').includes('1名の源泉が未定'), true, '釦の 字'); x.osu(D.b); await x.matsu(() => x.modal(), '名指しの 窓'); eq(x.deta.file.length, 0); await x.tojiru(); });
  }
  for (const [na, D] of Object.entries(DE)) {
    await T('e ' + na + '：圏外・ログイン切れ・返事が 来ない＝0個と 訳', O(), async (x) => { await aku(x);
      x.k.slip = async () => ERR(); x.osu(D.b); await tomatta(x, MADA + '\n' + TSUSHIN);
      x.k.slip = null; x.k.user = () => ({ data: { user: null }, error: null }); x.osu(D.b); await tomatta(x, MADA + '\n' + LOGIN); x.k.user = null;
      x.k.slip = () => new Promise(() => {}); x.osu(D.b); await x.matsu(() => x.modal(), '時間切れの 窓'); await tomatta(x, MADA + '\n' + TSUSHIN); x.k.slip = null; await deru(x, D, [['1234567', 163652]]); });
    await T('f ' + na + '：読みの 間に もう1回 押しても 1個', O(), async (x) => { await aku(x); const y = x.k.yomi, g = x.nigiru(); x.osu(D.b); await g.matsu(); x.osu(D.b); eq([x.deta.file.length, x.ooi()], [0, true]); g.hanasu(); await x.matsu(() => x.deta.file.length, 'ファイル'); await machi(40); eq([x.deta.file.length, x.k.yomi, x.modal()], [1, y + 1, '']); });
    await T('g ' + na + '：読みの 間に 月次へ 替わった＝0個', O(), async (x) => { await aku(x); const g = x.nigiru(); x.osu(D.b); await g.matsu(); x.st.printMode = 'monthly'; g.hanasu(); await x.hazureta(); eq(x.deta.file.length, 0); eq(x.modal().includes(KAWATTA), true, '窓'); });
    await T('h ' + na + '：読みの 間に 口座が 直った＝新しい 口座で 作る', O(), async (x) => { await aku(x); const g = x.nigiru(); x.osu(D.b); await g.matsu(); x.st.employees[0].furiAccount = '7654321'; g.hanasu(); await x.matsu(() => x.deta.file.length, 'ファイル'); eq(D.gaku(x.deta.file[0]), [['7654321', 163652]]); });
    if (na === '全銀') await T('i ' + na + '：読みの 間に 口座が 空に なった＝0個', O(), async (x) => { await aku(x); const g = x.nigiru(); x.osu(D.b); await g.matsu(); x.st.employees[0].furiAccount = ''; g.hanasu(); await x.hazureta(); await x.matsu(() => x.modal(), '窓'); eq(x.deta.file.length, 0); });
    await T('j ' + na + '：業務委託だけ＝読まずに 押した 拍で 1個', O({ employmentType: 'contractor' }), async (x) => { await aku(x, '200,000'); const y = x.k.yomi; x.osu(D.b); eq([x.deta.file.length, x.k.yomi], [1, y]); eq(D.gaku(x.deta.file[0]), [['1234567', 200000]]); });
    await T('k ' + na + '：月次は 押した 拍で 1個・読まない', O(), async (x) => { x.osu('.bn[data-scr="scr-print"]'); x.osu('.pmode[data-pmode="monthly"]'); x.osu('.bn[data-scr="scr-furikomi"]'); await machi(20); const y = x.k.yomi; x.deta.file.length = 0; x.osu(D.b); eq([x.deta.file.length, x.k.yomi, x.modal()], [1, y, '']); });
  }
  return { aka, kazu };
}

const BU = (arg('bu').match(/^(\d+)\/(\d+)$/) || []).slice(1).map(Number), bu = BU.length ? BU : null;
if (arg('bu') && !(bu && bu[0] >= 1 && bu[0] <= bu[1])) { console.log('--bu=1/3 の 形で'); process.exit(1); }
const MOTO = { s: yomu('js/store.js'), a: yomu('js/app.js') };
if (!process.argv.includes('--self-test')) {
  const r = await zenbu(MOTO, arg('dake') ? new RegExp(arg('dake')) : null, bu); console.log('[yomi-kara-2d1b-furi] ' + (r.aka.length ? '★赤 ' + r.aka.length + '★' : '緑') + '（' + r.kazu + '本）'); process.exit(r.aka.length || !r.kazu ? 1 : 0);
}
/* ★自己確認★＝守りを 1つずつ 外して 赤が 出るか（[名, 元, 替え, 回す 試験]） */
const WAZA = [
  ['全銀に 門を 付けない', "(mode==='bonus' && !sumi)?", 'false?', /^b 全銀/],
  ['Excel に 門を 付けない', "(furiMode()==='bonus' && !sumi)?", 'false?', /^b Excel/],
  ['全銀 sumi で 門へ 戻る', "(mode==='bonus' && !sumi)?", "(mode==='bonus')?", /^a 全銀/],
  ['Excel sumi で 門へ 戻る', "(furiMode()==='bonus' && !sumi)?", "(furiMode()==='bonus')?", /^a Excel/],
  ['全銀 前の 人と 口座の まま 作る', "function(){ bonusTashikame(E,'furi',function(){ downloadZengin(true); }); }:dasu", "function(){ bonusTashikame(E,'furi',dasu); }:dasu", /^h 全銀/],
  ['Excel 前の 人と 口座の まま 作る', "function(){ bonusTashikame(E,'furi',function(){ downloadFuriExcel(true); }); }:dasu", "function(){ bonusTashikame(E,'furi',dasu); }:dasu", /^h Excel/],
  ['月次も 待たせる', "(mode==='bonus' && !sumi)?", '(!sumi)?', /^k 全銀/],
  ['描いた 額を 控えない', "if(bonusF && byAiteru('scr-furikomi')) bmEgaita('furi');", '', /^a 全銀/],
  ['月次へ 替わったのを 見ない', "(gamen==='input'||state.printMode==='bonus') && ", '', /^g /],
  ['退職の 人を 比べない', 'return JSON.stringify(byZaiseki().map(', 'return JSON.stringify(byZaiseki().filter(function(e){ return !e.retired; }).map(', /^b 全銀・退職/],
  ['読み直した 表と 比べない', "((iru && bmKekka(hyou)!==E.ji)?'naotta':null)", 'null', /^b /],
  /* ★守りは 二重★＝覆いが click を 先取りし、門も 2本目を 返す。1つだけ 外しても 2個に ならないので 両方 外す */
  ['2本目を 止めない（覆いと 門の 両方）', ['function bonusTashikame(E, gamen, dasu){\n    if(_ooi) return;', "['click','input','keydown'].forEach(function(n){ window.addEventListener(n, _ooiTomeru, true); });"], ['function bonusTashikame(E, gamen, dasu){', ''], /^f /],
];
let dame = 0, kazuW = 0;
for (const [i, [n, a, b, re]] of WAZA.entries()) {
  if (bu && i % bu[1] !== bu[0] - 1) continue; kazuW++;
  const A = [].concat(a), B = [].concat(b), c = Math.max(...A.map((s) => Math.abs(MOTO.a.split(s).length - 2))) + 1; if (c !== 1) { console.log('  ✗ 壊す 所が 1つに 決まらない（' + c + '） … ' + n); dame++; continue; }
  const r = await zenbu({ damaru: true, ...MOTO, a: A.reduce((t, s, j) => t.replace(s, () => B[j]), MOTO.a) }, re);
  console.log((r.aka.length ? '  ✓ 赤 … ' : '  ✗ ★緑の まま（' + r.kazu + '本）★ … ') + n + (process.argv.includes('--naze') ? '\n      ' + String(r.aka[0]).slice(0, 260) : '')); if (!r.aka.length) dame++;
}
console.log('[yomi-kara-2d1b-furi --self-test] 壊し ' + kazuW + '・見逃し ' + dame); process.exit(dame || !kazuW ? 1 : 0);
