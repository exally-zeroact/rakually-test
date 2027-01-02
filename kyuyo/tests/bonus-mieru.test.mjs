/* bonus-mieru.test.mjs — ★賞与の 画面の「確定済み／未確定」は 倉庫の 行から 出す★（2027-01-01 BONUS-MIERU v6）
 * ============================================================================
 * ★本物の app.js＋store.js を jsdom で 動かし、偽の 倉庫で 返事を 握る★（遅らせる・落とす・返さない）。本物の 倉庫には 触らない。
 * 期待の 額は ★手で 置いた 額★：人は 業務委託＝控除が 無い ⇒ 手取り＝賞与額（300,000 なら 300,000）。倉庫の 行の net も 手で 置く。
 * 30秒と 15秒の 呼び出しは 時計で 待たず 台本が 鳴らす（遅い CI でも 結果が 変わらない）。
 * 支給月（payYm）は 空の まま＝賞与の 月は 対象月。M4 だけ 支給月の 欄も 使う。
 * 打ちかけの 欄の 焦点（M5）と 見切れ（M9）は 実ブラウザの bonus-mieru-ui.mjs が 見る。
 * 使い方: node kyuyo/tests/bonus-mieru.test.mjs [--dake=M13]  ／  --waza（1つずつ 壊して 赤に なるか）
 */
import fs from 'node:fs'; import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url'; import { createRequire } from 'node:module';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
let JSDOM, VirtualConsole;
try { ({ JSDOM, VirtualConsole } = createRequire(pathToFileURL(path.join(ROOT, 'package.json')))('jsdom')); }
catch { console.log('★jsdom が要ります（npm install）。飛ばせません（SKIPを緑と呼ばない）。'); process.exit(1); }
/* jsdom に 無い 物（canvas 等）の 知らせだけ 黙らせる＝画面の 中の 例外は 出す */
const vc = new VirtualConsole(); vc.on('jsdomError', (e) => { if (!/Not implemented/.test(e.message)) console.log('  ★画面の 中の 例外★ ' + e.message); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const KYUYO = path.join(ROOT, 'kyuyo'), html = fs.readFileSync(path.join(KYUYO, 'index.html'), 'utf8');
const SRCS = [];
for (const m of html.matchAll(/<script src="([^"]+)"><\/script>/g)) {
  const s = m[1].replace(/\?.*$/, '');
  if (/^https?:|supabase-js|supa-config|auth\.js|env-badge|rakunally-login/.test(s)) continue;
  SRCS.push([s, fs.readFileSync(path.join(KYUYO, s), 'utf8')]);
}
const Y7 = '2026-07', Y6 = '2026-06', T0 = '2026-07-01T00:00:00.000Z';
const MACHI = '確かめています', NG = '確定済みか読み込めません もう一度', MADA = '未確定', KITENAI = '保存の返事がまだ来ていません もう一度';
const sumi = (g) => '確定済み：手取り ¥' + g, CHIGAU = '（今の欄の額と違います）', KARA = '（今の欄は空です。0円に直す時は 0 と入れて確定）', ZERO = '（確定すると 0円に直します）';
const OKURI = '前の確定の送信が 終わっていません。少し 待って もう一度 押してください。終わらない時は 画面を 開き直してください';
const J = (x) => JSON.parse(JSON.stringify(x)), S = (x) => JSON.stringify(x);

/* ── 偽の 倉庫 ── */
const gyou = (id, net, o = {}) => ({ id: (o.kind === 'monthly' ? 'ps_' : 'psb_') + (o.ym || Y7) + '_' + id, ym: o.ym || Y7, employee_id: id, data: { kind: o.kind || 'bonus', net, confirmed: true, ...(o.data || {}) } });
function makeKuchi(emps, gaku, slips, o = {}) {
  const co = { v: 1, company: KUBARI ? KUBARI.defCompany() : {}, month: Y7, confirmed: {}, bonus: { payYm: '', payDay: o.payDay == null ? '2026-07-10' : o.payDay, byEmp: Object.fromEntries(Object.entries(gaku).map(([id, a]) => [id, { amount: String(a), prevAfter: '', ytd: '' }])) } };
  const c = { uid: 'u1', getUser: null, co: { data: co, updated_at: T0 }, emps: emps.map((e, i) => ({ id: e.id, sort: i, data: e })), slips: slips || [], coMatsu: null,
    yomi: null,      /* 賞与の 読み 1本の 返し方（null＝そのまま） */
    mae: false,      /* true＝前月・年度の 読みは 返らない（その 返事の 描き直しに 助けられない 形） */
    tome: null,      /* 配列なら 読みを 溜める：{ ym, ok(), ng() } */
    hozon: null,     /* 保存 1本の 返し方：(id, kaku) => 約束 */
    yomiKai: 0, kakiKai: 0 };
  async function kotae(t, ops) {
    const op = ops.find((x) => ['update', 'upsert', 'delete', 'insert'].includes(x.m)) || { m: 'select', a: [] };
    const sel = String((ops.find((x) => x.m === 'select') || { a: [''] }).a[0]), ichi = ops.some((x) => /ingle$/.test(x.m)), eq = {};
    ops.filter((x) => x.m === 'eq').forEach((x) => { eq[x.a[0]] = x.a[1]; });
    if (op.m !== 'select') c.kakiKai++;
    if (t === 'pay_companies') {
      if (op.m === 'select') { if (/data/.test(sel) && c.coMatsu) await c.coMatsu; return { data: c.co ? J(c.co) : null, error: null }; }
      c.co = J({ data: op.a[0].data, updated_at: op.a[0].updated_at }); const ua = c.co.updated_at;
      return { data: op.m === 'update' ? [{ updated_at: ua }] : { updated_at: ua }, error: null };
    }
    if (t === 'pay_employees') return op.m === 'select' ? { data: J(c.emps), count: c.emps.length, error: null } : { data: [], error: null };
    if (t === 'pay_payslips' && op.m === 'select') {
      const f = (k, n) => (ops.find((x) => x.m === k) || { a: [0, n] }).a[1];
      let r = c.slips.filter((x) => (eq.ym == null || x.ym === eq.ym) && (eq['data->>kind'] == null || x.data.kind === eq['data->>kind']) && x.ym >= f('gte', '') && x.ym <= f('lte', '9'));
      r = J(r.sort((a, b) => (a.id < b.id ? -1 : 1))); const n = r.length, hani = ops.find((x) => x.m === 'range'); if (hani) r = r.slice(hani.a[0], hani.a[1] + 1);
      const moto = { data: r, count: n, error: null };
      if (sel !== 'employee_id,data') return c.mae ? new Promise(() => {}) : moto;
      c.yomiKai++;
      if (c.tome) return new Promise((ok) => c.tome.push({ ym: eq.ym, ok: () => ok(moto), ng: () => ok({ data: null, error: { message: '落ちた' } }) }));
      return c.yomi ? c.yomi(moto, hani) : moto;
    }
    if (t === 'pay_meisai_pub') return { data: op.m === 'select' ? [{ token: 'tk_' + (eq.employee_id || '') }] : (ichi ? { token: 'tk' } : []), error: null };
    return { data: ichi ? null : [], count: 0, error: null };
  }
  const from = (t) => { const ops = []; const ch = new Proxy({}, { get(_o, n) {
    if (n === 'then') return (f, r) => kotae(t, ops).then(f, r);
    if (n === 'catch') return (r) => kotae(t, ops).catch(r);
    return (...a) => { ops.push({ m: n, a }); return ch; }; } }); return ch; };
  const rpc = async (n, a) => {
    if (n !== 'meisai_kaku') return { data: null, error: null };
    c.kakiKai++;
    const kaku = () => { c.slips = c.slips.filter((x) => x.id !== a.p_id).concat([{ id: a.p_id, ym: a.p_ym, employee_id: a.p_employee_id, data: J(a.p_data) }]); return { data: true, error: null }; };
    return (/^psb_/.test(a.p_id) && c.hozon) ? c.hozon(a.p_employee_id, kaku) : kaku();
  };
  const auth = new Proxy({ getUser: () => c.getUser ? c.getUser() : Promise.resolve({ data: { user: { id: c.uid } }, error: null }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
    { get(o2, n) { return o2[n] || (() => Promise.resolve({ data: {}, error: null })); } });
  c.client = { from, rpc, auth, schema: () => ({ from, rpc }) };
  return c;
}
const OCHI = { data: null, error: { message: '落ちた' } };
/* 止め金＝開けるまで 返らない 約束 */
const tome = () => { let ok; const p = new Promise((r) => { ok = r; }); p.ake = ok; return p; };

/* 30秒・15秒の 呼び出しは 溜めて 台本が 鳴らす */
function tokei(win) {
  const st = win.setTimeout.bind(win), ct = win.clearTimeout.bind(win), tana = new Map(); let n = 1e9;
  win.setTimeout = (f, ms, ...a) => { if (ms !== 30000 && ms !== 15000) return st(f, ms, ...a); tana.set(++n, { f, ms }); return n; };
  win.clearTimeout = (id) => { if (!tana.delete(id)) ct(id); };
  return { kazu: (ms) => [...tana.values()].filter((x) => x.ms === ms).length, narasu: (ms) => { const L = [...tana].filter(([, x]) => x.ms === ms); L.forEach(([id, x]) => { tana.delete(id); x.f(); }); return L.length; } };
}
function yomikomu(win, mono) {
  for (const [s, src] of SRCS) {
    if (mono && s !== mono) continue;
    let js = src; if (KOWASU && s === KOWASU.f) { if (js.split(KOWASU.a).length !== 2) throw new Error('壊す 所が 1か所で ない：' + KOWASU.a); js = js.replace(KOWASU.a, () => KOWASU.b); }
    const el = win.document.createElement('script'); el.textContent = js; win.document.body.appendChild(el);
  }
}
async function hiraku(c, o = {}) {
  const win = new JSDOM(html.replace(/<script[\s\S]*?<\/script>/g, ''), { runScripts: 'dangerously', url: 'http://localhost/kyuyo/index.html', pretendToBeVisual: true, virtualConsole: vc }).window;
  win.fetch = () => Promise.reject(new Error('no net')); win.scrollTo = () => {}; win.Element.prototype.scrollIntoView = () => {}; win.console.error = () => {};
  const tk = tokei(win);
  if (c) { win.SUPA = { url: 'https://x.invalid', key: 'k' }; win.supabase = { createClient: () => c.client }; }
  yomikomu(win);
  const A = win.__PAYSLIP_TEST, st = A.state, q = (s) => win.document.querySelector(s), g = { c, win, A, st, q, tk, kiroku: [] };
  if (!o.matanai) for (let i = 0; i < 300 && st._souko === 'machi'; i++) await sleep(10);
  g.osu = (s) => { const e = q(s); if (!e) throw new Error('押す 物が 無い：' + s); e.click(); };
  g.atama = () => (q('[data-bmieru-atama]') || { textContent: '（無い）' }).textContent;
  g.ji = () => g.atama().replace(/（\d\d:\d\d 確認）/, '（時刻）');
  g.fuda = (id) => { const e = q('[data-bmieru="' + id + '"]'); return e ? e.textContent : '（無い）'; };
  g.fudaZen = () => [...win.document.querySelectorAll('[data-bmieru]')].map((e) => e.textContent).join('|');
  g.mou = () => g.osu('[data-bmieru-mou]');
  /* ★確定は 倉庫を 読んでから 送る★（SHOYO-ZERO-UE）＝覆いが 外れた 拍に もう 送り始めて いる（外す のと 送るのは 同じ 拍）。送りが 始まるまで 待って 返る。門で 止まった 時は 覆いが 出ない＝すぐ 返る */
  g.kaku = async () => { const b = q('[data-confirm-bonus]'); if (!b || b.disabled) throw new Error('確定が 押せない'); b.click(); if (!await g.matsu(() => !q('.kt-ooi'))) throw new Error('確定の 前の 読みが 終わらない'); };
  g.mado = () => [...win.document.querySelectorAll('.ui-modal-card')].map((e) => e.textContent).join('|');
  g.tojiru = async () => { for (let i = 0; i < 5 && q('.ui-modal-card'); i++) { q('.ui-modal-btn').click(); await sleep(5); } };
  /* ★2本目の 門（送信中は 確定を 始めない）を 素通り させる★＝門が 無くても 便の 数と 30秒の 呼び出しが 正しいか（二重の 守り）を 見る 時だけ */
  g.monNashi = () => { win.Store.shoyoOkuri = () => ({ okuri: 0, tori: 0 }); };
  g.osero = () => { const b = q('[data-confirm-bonus]'); return !!b && !b.disabled; };
  g.utsu = (s, v) => { const e = q(s); e.value = v; for (const n of ['input', 'change']) e.dispatchEvent(new win.Event(n, { bubbles: true })); };
  g.gaku = (id, v) => g.utsu('[data-ba="' + id + '"]', v);
  g.tsuki = (ym) => { const e = q('#appbar-month .scr-month'); e.value = ym; e.dispatchEvent(new win.Event('change', { bubbles: true })); };
  g.gamen = (id) => g.osu('.bn[data-scr="' + id + '"]');
  g.bonus = () => { g.gamen('scr-input'); g.osu('.imode[data-imode="bonus"]'); };
  g.matsu = async (f, ms = 3000) => { const t = Date.now(); while (Date.now() - t < ms) { if (f()) return true; await sleep(5); } return !!f(); };
  g.sumu = () => g.matsu(() => g.atama() !== MACHI);
  /* ★出た 字を 全部 控える★（一瞬でも「未確定」と 言ったら 分かる） */
  new win.MutationObserver(() => g.kiroku.push({ ym: st.bonus.payYm || st.month, ji: g.atama(), fuda: g.fudaZen() })).observe(q('#bonus-view'), { childList: true, subtree: true });
  g.madaKai = (ym) => g.kiroku.filter((x) => (!ym || x.ym === ym) && /(^|\|)未確定/.test(x.fuda)).length;
  /* 振込の 画面へ 行き、［賞与の 支給日を 入れる］で 戻る 道（支給日が 空の 時だけ 出る） */
  g.furi = () => { g.osu('.pmode[data-pmode="bonus"]'); g.gamen('scr-furikomi'); };
  g.modoru = () => g.osu('[data-fix-bonus-payday]');
  if (!o.hirakanai) { g.bonus(); if (!(c && c.tome) && !o.matanai) { await sleep(20); await g.sumu(); } }
  return g;
}
const shimeru = (g) => { setTimeout(() => g.win.close(), 3000).unref(); };
let KOWASU = null, KUBARI = null;
{ const boot = await hiraku(null, { hirakanai: true }); KUBARI = boot.A; }
const hito = (id, o = {}) => Object.assign(KUBARI.defEmp('人' + id), { id, name: '人' + id, pref: '東京', payType: '月給', base: '250000', employmentType: 'contractor' }, o);
const nin = (...ids) => ids.map((id) => hito(id));

let R = [];
const T = (n, c, m) => { R.push([n, !!c, m]); if (KOWASU && !c) throw new Error('AKA');   /* 壊した 回は 1つ 赤に なれば 足りる */ if (!KOWASU) console.log((c ? '  ✓ ' : '  ✗ ') + n + (c ? '' : ' — ' + S(m))); };
const atama = (ym, a, b) => Number(ym.slice(0, 4)) + '年' + Number(ym.slice(5)) + '月支給：確定済み ' + a + '名・未確定 ' + b + '名（時刻）';

const B = {
  async M1() {
    const g = await hiraku(makeKuchi(nin('p1', 'p2', 'p3'), { p1: 300000, p2: 200000, p3: 150000 }, [gyou('p1', 300000), gyou('p2', 200000)])), kaki = g.c.kakiKai;
    T('M1 3人中2人の行＝額・未確定・頭', g.fuda('p1') === sumi('300,000') && g.fuda('p2') === sumi('200,000') && g.fuda('p3') === MADA && g.ji() === atama(Y7, 2, 1) && /（\d\d:\d\d 確認）$/.test(g.atama()), [g.fudaZen(), g.atama()]);
    await g.win.Store.bonusKakuteiOf(Y7); T('M1 読むだけ＝倉庫へ 何も 書かない', g.c.kakiKai === kaki, [kaki, g.c.kakiKai]); shimeru(g);
  },
  async M2() {
    const emps = [...nin('a', 'b', 'c', 'd', 'f', 'g', 'h', 'i', 'k'), hito('e', { employmentType: 'employee' })];
    const gaku = { a: 300000, b: 300000, d: 300000, e: 300000, f: 300000, g: 300000, i: 0, k: 300000, h: 0 };
    const g = await hiraku(makeKuchi(emps, gaku, [gyou('a', 300000), gyou('b', 250000), gyou('c', 120000), gyou('d', '30万'), gyou('e', 245000), gyou('f', 300000, { data: { confirmed: false } }),
      gyou('g', 300000, { data: { confirmed: 'false' } }), gyou('h', 90000), (() => { const x = gyou('k', 300000); delete x.data.confirmed; return x; })(), gyou('x1', 500000), gyou('x2', 500000)]));
    const H = { a: sumi('300,000'), b: sumi('250,000') + CHIGAU, c: sumi('120,000') + KARA, h: sumi('90,000') + ZERO, d: '確定済み：額が読めません', e: sumi('245,000'), f: MADA, g: MADA, i: '', k: sumi('300,000') };
    const na = { a: '同じ額', b: '違う額', c: '欄が空', h: '欄が 0', d: 'net が 数でない', e: '源泉が 未定', f: 'confirmed:false の 行は 未確定', g: "confirmed:'false' の 行も", i: '行なし・額0＝無し', k: 'confirmed の 欄が 無い 古い 行＝確定' };
    for (const id of Object.keys(H)) T('M2 ' + na[id], g.fuda(id) === H[id], g.fuda(id));
    T('M2 源泉が 未定の 人が 本当に 居る（空振り止め）', /源泉が 未定/.test(g.q('#bonus-view').textContent));
    T('M2 頭＝確定済み7・未確定2・在籍の外2', g.ji() === atama(Y7, 7, 2) + 'ほかに確定済み 2名（この月の在籍の外）', g.ji()); shimeru(g);
    const k = await hiraku(makeKuchi(nin('a'), {}, [])); T('M2 全部0＝頭も 札も 無し', k.atama() === '' && k.fuda('a') === '', [k.atama(), k.fuda('a')]); shimeru(k);
    const z = await hiraku(makeKuchi([], {}, [])); T('M2 0人＝頭 無し（転ばない）', z.atama() === '', z.atama()); shimeru(z);
    const ids = Array.from({ length: 120 }, (_, i) => 'n' + i), tk = await hiraku(makeKuchi(nin(...ids), Object.fromEntries(ids.map((i) => [i, 100000])), ids.map((i) => gyou(i, 100000)).concat(Array.from({ length: 1000 }, (_, i) => gyou('s' + i, 1)))));
    T('M2 120人・1,120行（頁送り）＝全部 読む', tk.ji() === atama(Y7, 120, 0) + 'ほかに確定済み 1000名（この月の在籍の外）', tk.ji()); shimeru(tk);
  },
  async M3() {
    const kumi = () => makeKuchi(nin('p1', 'p2'), { p1: 300000, p2: 200000 }, [gyou('p1', 300000), gyou('p2', 200000)]);
    for (const [na, f] of [
      ['error', (c) => { c.yomi = () => OCHI; }], ['件数が 足りない', (c) => { c.yomi = (m, h) => ({ data: h.a[0] ? [] : m.data.slice(0, 1), count: 2, error: null }); }],
      ['reject', (c) => { c.yomi = () => Promise.reject(new Error('x')); }],
      ['使用中の ログイン切れ（0件・error 無し）', (c) => { c.yomi = () => { c.getUser = () => Promise.resolve({ data: { user: null }, error: null }); return { data: [], count: 0, error: null }; }; }],
      ['会社の 行が 返らない', (c) => { c.yomi = () => { c.co = null; return { data: [], count: 0, error: null }; }; }]]) {
      const c = kumi(); f(c); const g = await hiraku(c);
      T('M3 ' + na + '＝「読み込めません」・「未確定」は 0回', g.atama() === NG && g.fudaZen() === '|' && g.madaKai() === 0, [g.atama(), g.fudaZen(), g.madaKai()]); shimeru(g);
    }
    { const c = kumi(); c.tome = []; const g = await hiraku(c); await g.matsu(() => c.tome.length === 1); const mae = g.atama(); const n = g.tk.narasu(15000); await g.sumu(); const ji = g.atama(); c.tome[0].ok(); await sleep(40);
      T('M3 15秒 返事なし＝「確かめています」→「読み込めません」・後の 返事は 出さない・「未確定」0回', mae === MACHI && n === 1 && ji === NG && g.atama() === NG && g.madaKai() === 0, [mae, n, ji, g.atama()]);
      c.tome = null; g.mou(); const t = g.atama(); await g.sumu(); T('M3 ［もう一度］＝読み直して 出る', t === MACHI && g.ji() === atama(Y7, 2, 0), [t, g.ji()]); shimeru(g); }
    { /* 読んで いる 間に 別の 人に 替わる＝store だけで 見る（画面が 居る 時は 口の 門も 止める） */
      const c = kumi(), win = new JSDOM('<body></body>', { runScripts: 'dangerously', url: 'http://localhost/' }).window; win.SUPA = { url: 'https://x.invalid', key: 'k' }; win.supabase = { createClient: () => c.client }; win.console.error = () => {};
      yomikomu(win, SRCS.map((x) => x[0]).find((x) => /store\.js$/.test(x)));
      const r0 = await win.Store.bonusKakuteiOf(Y7); c.yomi = (m) => { c.uid = 'u2'; return m; }; let nage = ''; await win.Store.bonusKakuteiOf(Y7).catch((e) => { nage = e.message; });
      T('M3 読みの 途中で 口が 替わった＝投げる', r0.uid === 'u1' && r0.rows.length === 2 && /替わった/.test(nage), [r0.uid, nage]); win.close(); }
  },
  async M4() {
    const c = makeKuchi(nin('p1'), { p1: 300000 }, [gyou('p1', 300000), gyou('p1', 111000, { ym: Y6 })]); c.tome = [];
    const g = await hiraku(c); await g.matsu(() => c.tome.length === 1); g.tsuki(Y6); await g.matsu(() => c.tome.length === 2);
    c.tome[1]?.ok(); await g.sumu(); const a = g.fuda('p1'); c.tome[0]?.ok(); await sleep(40);
    T('M4 月替え（対象月）の 後に 前の 返事＝混ざらない', c.tome.map((x) => x.ym).join() === Y7 + ',' + Y6 && a === sumi('111,000') + CHIGAU && g.fuda('p1') === a && g.ji() === atama(Y6, 1, 0), [c.tome.map((x) => x.ym), a, g.fuda('p1'), g.ji()]);
    g.utsu('[data-bn="payYm"]', Y7); await g.matsu(() => c.tome.length === 3); const m = g.atama(), f = g.fuda('p1'); c.tome[2]?.ok(); await g.sumu();
    T('M4 支給月の 欄で 替える＝前の 月の 字を 消して 読み直す', m === MACHI && f === '' && g.fuda('p1') === sumi('300,000') && g.ji() === atama(Y7, 1, 0), [m, f, g.fuda('p1'), g.ji()]); shimeru(g);
    for (const kaeru of ['返事の 前', '返事の 後']) {
      const d = makeKuchi(nin('p1'), { p1: 300000 }, [gyou('p1', 300000)]); d.tome = []; const h = await hiraku(d); await h.matsu(() => d.tome.length === 1);
      if (kaeru === '返事の 後') { d.tome[0]?.ok(); await h.sumu(); }
      d.uid = 'u2'; d.slips = []; h.win.Store.setKakuKuchi('u2'); if (kaeru === '返事の 前') d.tome[0]?.ok(); await sleep(40); h.gaku('p1', '300000'); await h.matsu(() => d.tome.length === 2);
      const ji = h.atama(), fu = h.fuda('p1'); d.tome[1]?.ok(); await h.sumu();
      T('M4 口替え（' + kaeru + '）＝前の 口の 行を 出さない', ji === MACHI && fu === '' && h.fuda('p1') === MADA && h.ji() === atama(Y7, 0, 1), [ji, fu, h.fuda('p1'), h.ji()]); shimeru(h);
    }
  },
  async M6() {
    const c = makeKuchi(nin('p1', 'p2', 'p3'), { p1: 300000, p2: 200000, p3: 150000 }, []); c.hozon = async (id, kaku) => (id === 'p2' ? OCHI : kaku()); const g = await hiraku(c); await g.kaku(); await sleep(20); await g.sumu();
    T('M6 1人だけ 保存が 落ちる＝その人だけ 未確定', g.fuda('p1') === sumi('300,000') && g.fuda('p2') === MADA && g.fuda('p3') === sumi('150,000') && g.ji() === atama(Y7, 2, 1) && g.tk.kazu(30000) === 0, [g.fudaZen(), g.ji(), g.tk.kazu(30000)]);
    const fd = () => (g.q('#app-toast') || { textContent: '' }).textContent; await g.matsu(() => /できませんでした/.test(fd())); T('M6 今までの「1名分を保存できませんでした」も 出る', /^1名分を保存できませんでした/.test(fd()), fd()); shimeru(g);
    /* ★数は 早い return・例外でも 必ず 戻る★ */
    for (const [na, f] of [['源泉が 未定で 止まる（早い return）', (x) => { x.st.employees[0].employmentType = 'employee'; }], ['保存の 口が 無い', (x) => { x.win.Store.savePayslip = null; }], ['保存が その場で 投げる', (x) => { x.win.Store.savePayslip = () => { throw new Error('x'); }; }]]) {
      const x = await hiraku(makeKuchi(nin('p1'), { p1: 300000 }, [])); f(x); await x.kaku(); await sleep(20); await x.sumu();
      T('M6 ' + na + '＝直ぐ 決着して「未確定」・30秒は 残らない', x.fuda('p1') === MADA && x.ji() === atama(Y7, 0, 1) && x.tk.kazu(30000) === 0 && !x.c.slips.some((s) => /^psb_/.test(s.id)), [x.fuda('p1'), x.ji(), x.tk.kazu(30000), x.c.slips.map((s) => s.id)]); shimeru(x);
    }
  },
  async M7() {
    const g = await hiraku(makeKuchi(nin('p1'), { p1: 300000 }, [gyou('p1', 250000, { kind: 'monthly' })]));
    T('M7 月給の 行だけ＝未確定', g.fuda('p1') === MADA && g.ji() === atama(Y7, 0, 1), [g.fuda('p1'), g.ji()]); shimeru(g);
  },
  async M8() {
    const c = makeKuchi(nin('p1'), { p1: 300000 }, [gyou('p1', 300000)]); c.coMatsu = tome(); c.mae = true; const g = await hiraku(c, { matanai: true }); await sleep(30);
    const a = g.atama(), n = c.yomiKai; c.coMatsu.ake(); await g.matsu(() => g.st._souko === 'ok'); await g.sumu();
    T('M8 読み込み中に 開く＝「確かめています」→ ok で 字が 出て 確定も 押せる', a === MACHI && n === 0 && g.ji() === atama(Y7, 1, 0) && g.fuda('p1') === sumi('300,000') && g.osero(), [a, n, g.ji(), g.osero()]); shimeru(g);
  },
  async M10() {
    const c = makeKuchi(nin('p1'), { p1: 300000 }, [gyou('p1', 300000)]), g = await hiraku(c); c.mae = true; c.getUser = () => Promise.reject(new Error('通信断')); g.win.PayslipReloadCloud(); await g.matsu(() => g.st._souko === 'ng');
    const a = g.atama(), f = g.fuda('p1'), o = g.osero(); c.getUser = null; g.mou(); const t = g.atama(); await g.matsu(() => g.st._souko === 'ok'); await g.sumu();
    T('M10 NG→通信が 戻る→［もう一度］＝字が 出て 確定ボタンも 押せる', a === NG && f === '' && !o && t === MACHI && g.ji() === atama(Y7, 1, 0) && g.osero(), [a, f, o, t, g.ji(), g.osero()]); shimeru(g);
  },
  async M11() {
    const c = makeKuchi(nin('p1'), { p1: 300000 }, []); c.getUser = () => Promise.resolve({ data: { user: null }, error: { name: 'AuthRetryableFetchError', message: 'x' } }); const g = await hiraku(c);
    T('M11 起動時の getUser 通信断＝「読み込めません」（無言で ない）', g.win.Store.kakuKuchi() === null && g.atama() === NG, [g.win.Store.kakuKuchi(), g.st._souko, g.atama()]); shimeru(g);
    const d = makeKuchi(nin('p1'), {}, []); d.getUser = () => Promise.resolve({ data: { user: null }, error: null }); const h = await hiraku(d); T('M11 未ログイン＝無し', h.atama() === '' && d.yomiKai === 0, [h.atama(), d.yomiKai]); shimeru(h);
    const l = await hiraku(null); l.st.employees = nin('p1'); l.gamen('scr-input'); l.gaku('p1', '300000'); T('M11 端末だけ＝無し（転ばない）', l.atama() === '' && l.fuda('p1') === '', [l.atama(), l.fuda('p1')]); shimeru(l);
  },
  async M12() {
    const c = makeKuchi(nin('p1'), { p1: 300000 }, []); c.tome = []; const g = await hiraku(c); await g.matsu(() => c.tome.length === 1); const t = tome(); c.hozon = async (id, kaku) => { await t; return kaku(); };
    await g.kaku(); await sleep(20); c.tome[0].ok(); await sleep(40); const a = g.atama(); g.tsuki(Y6); await g.matsu(() => c.tome.length === 2); g.tsuki(Y7); await sleep(20); const b = g.atama();
    c.tome[1].ok(); await sleep(20); t.ake(); await g.matsu(() => c.tome.length === 3); c.tome[2].ok(); await g.sumu();
    T('M12 押す前の 読みが 押した後に 返る・保存中に 月を 往復＝「未確定」0回', a === MACHI && b === MACHI && g.madaKai(Y7) === 0 && g.fuda('p1') === sumi('300,000') && g.ji() === atama(Y7, 1, 0), [a, b, g.madaKai(Y7), g.fuda('p1'), g.ji()]); shimeru(g);
    /* 2回 押した 時＝先の 1本が 落ちても、後の 1本が 飛んでいる 間は 言わない */
    const futatsu = async (mon) => { const d = makeKuchi(nin('p1'), { p1: 300000 }, []), t1 = tome(), t2 = tome(), L = [t1, t2]; let kai = 0; d.hozon = async (id, kaku) => { kai++; const x = L.shift(); await x; return x === t1 ? OCHI : kaku(); }; const h = await hiraku(d); if (!mon) h.monNashi(); await h.kaku(); await sleep(10); await h.kaku(); await sleep(10); return { h, t1, t2, kai: () => kai }; };
    { const { h, t1, t2, kai } = await futatsu(true), k0 = h.madaKai(), m = h.atama(), w = h.mado(), n = kai(); await sleep(60);
      T('M12 2回 押し：1本目が 飛んでいる 間の 2回目＝始めない（窓の 字・便は 1本）・「未確定」と 言わない', m === MACHI && h.atama() === MACHI && h.fuda('p1') === '' && h.madaKai() === k0 && w.includes(OKURI) && n === 1, [m, h.atama(), h.fuda('p1'), k0, h.madaKai(), w, n]);
      await h.tojiru(); t1.ake(); await h.matsu(() => h.atama() !== MACHI); const o = h.fuda('p1'), k1 = h.madaKai(); await h.kaku(); await sleep(60); const m2 = h.atama(), k2 = h.madaKai(), w2 = h.mado(); t2.ake(); await sleep(10); await h.sumu();
      T('M12 1本目が 落ちて 決着＝「未確定」→押し直す＝始まり、飛んでいる 間は「未確定」と 言わず、着いたら「確定済み」', o === MADA && m2 === MACHI && k2 === k1 && h.madaKai() === k1 && w2 === '' && kai() === 2 && h.fuda('p1') === sumi('300,000'), [o, m2, k1, k2, h.madaKai(), w2, kai(), h.fuda('p1')]); shimeru(h); }
    { const { h, t1, t2, kai } = await futatsu(false), k0 = h.madaKai(); t1.ake(); await sleep(60); const m = h.atama(); t2.ake(); await sleep(10); await h.sumu();
      T('M12 二重の 守り（門を 素通り＝2本 飛ぶ）：1本目が 落ち 2本目は 飛んでいる＝「未確定」と 言わない', kai() === 2 && m === MACHI && h.madaKai() === k0 && h.fuda('p1') === sumi('300,000'), [kai(), m, k0, h.madaKai(), h.fuda('p1')]); shimeru(h); }
  },
  async M13() {
    const c = makeKuchi(nin('A', 'B', 'C', 'D'), { A: 300000, B: 200000, C: 150000 }, []), g = await hiraku(c), t = tome(); const mae = [g.fuda('A'), g.fuda('B'), g.fuda('C'), g.fuda('D')].join();
    c.hozon = async (id, kaku) => { if (id === 'A') { await t; return kaku(); } return id === 'B' ? OCHI : kaku(); };
    await g.kaku(); const sugu = [g.atama(), g.fudaZen()]; await sleep(60); const mada = [g.atama(), g.fudaZen()];
    T('M13 「未確定」の 所で 3人を 確定＝送りが 始まった 直後は 札が 全部 空', mae === '未確定,未確定,未確定,' && sugu.join() === MACHI + ',|||' && mada.join() === MACHI + ',|||', [mae, sugu, mada]);
    const n = g.tk.narasu(30000); await sleep(10); await g.sumu();
    T('M13 30秒＝A・B 未確定／C 確定済み・頭に「返事がまだ来ていません」', n === 1 && g.fuda('A') === MADA && g.fuda('B') === MADA && g.fuda('C') === sumi('150,000') && g.fuda('D') === '' && g.ji() === atama(Y7, 1, 2) + KITENAI, [n, g.fudaZen(), g.ji()]);
    g.gaku('D', '90000'); await sleep(10); T('M13 30秒後に 額を 打った D＝未確定', g.fuda('D') === MADA && g.ji() === atama(Y7, 1, 3) + KITENAI, [g.fuda('D'), g.ji()]);
    const y = c.yomiKai; g.mou(); await sleep(10); await g.sumu(); T('M13 頭の［もう一度］＝読み直す・字は 残る', c.yomiKai === y + 1 && g.ji() === atama(Y7, 1, 3) + KITENAI, [c.yomiKai - y, g.ji()]);
    t.ake(); await g.matsu(() => g.fuda('A') !== MADA && g.atama() !== MACHI); T('M13 後で A が 入る＝「確定済み」・頭の 字が 消える', g.fuda('A') === sumi('300,000') && g.ji() === atama(Y7, 2, 2), [g.fuda('A'), g.ji()]); shimeru(g);
    const d = makeKuchi(nin('A'), { A: 300000 }, []), h = await hiraku(d); d.hozon = () => new Promise(() => {}); await h.kaku(); h.tk.narasu(30000); await sleep(10); await h.sumu(); h.gaku('A', ''); await sleep(10);
    T('M13 全部0でも 返事待ちの 字は 出す', h.ji() === atama(Y7, 0, 0) + KITENAI, h.ji()); shimeru(h);
  },
  async M14() {
    const c = makeKuchi(nin('p1', 'p2'), { p1: 300000, p2: 200000 }, [gyou('p1', 300000)]), g = await hiraku(c), a = g.fudaZen(); c.yomi = () => OCHI; g.gamen('scr-input'); const b = g.fudaZen(); await g.sumu();
    T('M14 読めた後に 失敗＝古い 札が 残らない', a === sumi('300,000') + '|' + MADA && b === '|' && g.fudaZen() === '|' && g.atama() === NG, [a, b, g.fudaZen(), g.atama()]);
    /* 下の 入力タブ・賞与の 切替で 開く たびに 読み直す */
    c.yomi = null; const n = c.yomiKai; g.osu('.imode[data-imode="monthly"]'); g.osu('.imode[data-imode="bonus"]'); await sleep(10); await g.sumu(); const n1 = c.yomiKai; g.gamen('scr-list'); g.gamen('scr-input'); await sleep(10); await g.sumu();
    T('M14 切替・入力タブで 開く＝1回ずつ 読み直して 出る', n1 === n + 1 && c.yomiKai === n + 2 && g.ji() === atama(Y7, 1, 1), [n1 - n, c.yomiKai - n, g.ji()]); shimeru(g);
  },
  async M15() {
    const c = makeKuchi(nin('p1'), { p1: 300000 }, [], { payDay: '' }), g = await hiraku(c), t = tome(); c.hozon = async (id, kaku) => { await t; return kaku(); };
    await g.kaku(); g.furi(); await sleep(20); const y = c.yomiKai; t.ake(); await sleep(40); const y2 = c.yomiKai; g.modoru(); await sleep(10); await g.sumu();
    T('M15 確定→振込の 画面→決着→［支給日を 入れる］で 戻る＝字が 出る（出ていない 間は 読まない）', y === y2 && g.fuda('p1') === sumi('300,000') && g.ji() === atama(Y7, 1, 0), [y, y2, g.fuda('p1'), g.ji()]); shimeru(g);
  },
  async M16() {
    for (const jun of ['先から', '後から']) {
      const c = makeKuchi(nin('p1'), { p1: 300000 }, [gyou('p1', 111000, { ym: Y6 })]), g = await hiraku(c), y0 = g.st.bonus.payYm; c.tome = []; const t = tome(); c.hozon = async (id, kaku) => { await t; return kaku(); };
      await g.kaku(); await sleep(10); for (const ym of [Y6, Y7, Y6]) { g.tsuki(ym); await sleep(15); } t.ake(); await sleep(20);
      for (let i = 0; i < 20 && c.tome.length; i++) { const x = jun === '先から' ? c.tome.shift() : c.tome.pop(); x.ok(); await sleep(15); }
      const a = [g.fuda('p1'), g.ji()]; g.tsuki(Y7); await sleep(15); for (let i = 0; i < 20 && c.tome.length; i++) { c.tome.shift().ok(); await sleep(15); }
      T('M16 7月を 確定→6→7→6月（返事は ' + jun + '）＝最後に 字が 出る', y0 === '' && g.st.bonus.payYm === '' && a[0] === sumi('111,000') + CHIGAU && a[1] === atama(Y6, 1, 0) && g.fuda('p1') === sumi('300,000') && g.ji() === atama(Y7, 1, 0), [y0, a, g.fuda('p1'), g.ji()]); shimeru(g);
    }
    for (const kotae of ['ok', 'ng']) {
      const c = makeKuchi(nin('p1'), { p1: 300000 }, [gyou('p1', 300000)], { payDay: '' }); c.tome = []; const g = await hiraku(c); await g.matsu(() => c.tome.length === 1);
      g.furi(); g.tsuki(Y6); c.tome[0][kotae](); await sleep(30); g.tsuki(Y7); g.modoru(); const m = g.atama(); await g.matsu(() => c.tome.length === 2); const n = c.tome.length; if (c.tome[1]) c.tome[1].ok(); await g.matsu(() => g.atama() !== MACHI, 500);
      T('M16 読み途中に 振込で 7→6月（' + (kotae === 'ok' ? '返事' : '失敗') + '）→7月→［支給日を 入れる］＝読み直して 出る', g.st.bonus.payYm === '' && m === MACHI && n === 2 && g.fuda('p1') === sumi('300,000') && g.ji() === atama(Y7, 1, 0), [m, n, g.fuda('p1'), g.ji()]); shimeru(g);
    }
    { const c = makeKuchi(nin('p1'), { p1: 300000 }, [gyou('p1', 300000, { ym: Y6 })]); const g = await hiraku(c); c.tome = []; g.tsuki(Y6); await g.matsu(() => c.tome.length === 1); g.tsuki(Y7); await g.matsu(() => c.tome.length === 2); g.tsuki(Y6); await g.matsu(() => c.tome.length === 3);
      c.tome[2].ok(); await g.sumu(); const a = g.fuda('p1'); c.tome[0].ng(); await sleep(40);
      T('M16 6→7→6月で 1本目の 失敗が 2本目の 行の 後に 着く＝「確定済み」の まま', g.st.bonus.payYm === '' && a === sumi('300,000') && g.fuda('p1') === a && g.ji() === atama(Y6, 1, 0), [a, g.fuda('p1'), g.ji()]); shimeru(g); }
  },
  async M17() {
    const c = makeKuchi(nin('p1'), { p1: 300000 }, []); c.yomi = () => OCHI; const g = await hiraku(c), n = c.yomiKai; g.gaku('p1', '310000'); await sleep(30); g.gaku('p1', '320000'); await sleep(30);
    T('M17 読みの 失敗の 後に 額を 打つ＝読み直さず 失敗の 字の まま', n === 1 && c.yomiKai === 1 && g.atama() === NG && g.fuda('p1') === '', [n, c.yomiKai, g.atama()]); shimeru(g);
  },
  async M18() {
    const c = makeKuchi(nin('p1'), { p1: 300000 }, [gyou('p1', 300000)]), g = await hiraku(c); c.hozon = () => new Promise(() => {}); g.gaku('p1', '350000'); const a = g.fuda('p1'); await g.kaku(); const b = g.fuda('p1'); g.tk.narasu(30000); await sleep(10); await g.sumu();
    T('M18 確定済みの 額を 直して 押し直し・返事なし＝「確定済み ¥旧（違います）」＋頭の 字', a === sumi('300,000') + CHIGAU && b === '' && g.fuda('p1') === sumi('300,000') + CHIGAU && g.ji() === atama(Y7, 1, 0) + KITENAI, [a, b, g.fuda('p1'), g.ji()]); shimeru(g);
  },
  async M19() {
    for (const [na, f] of [['止める', (x) => x], ['戻す', (x) => x - 3600e3]]) {
      const c = makeKuchi(nin('p1'), { p1: 300000 }, []), g = await hiraku(c); c.hozon = () => new Promise(() => {}); const ima = Date.now(); g.win.Date.now = () => ima; await g.kaku(); g.win.Date.now = () => f(ima); await sleep(20); const a = g.atama(); g.tk.narasu(30000); await sleep(10); await g.sumu();
      T('M19 返事なし・時計を ' + na + '＝30秒の 呼び出しで 抜け、字と［もう一度］', a === MACHI && g.fuda('p1') === MADA && g.ji() === atama(Y7, 0, 1) + KITENAI && !!g.q('[data-bmieru-mou]'), [a, g.fuda('p1'), g.ji()]); shimeru(g);
    }
    { const c = makeKuchi(nin('p1'), { p1: 300000 }, []), g = await hiraku(c); let kai = 0; c.hozon = () => { kai++; return new Promise(() => {}); }; await g.kaku(); const n1 = g.tk.kazu(30000); await g.kaku(); const n2 = g.tk.kazu(30000), w1 = g.mado(); await g.tojiru(); g.tk.narasu(30000); await sleep(10); await g.sumu(); const a = g.ji(); await g.kaku(); await sleep(20);
      T('M19 返事なしの まま 押し直す（30秒の 前も 後も）＝始めない・窓の 字・呼び出しは 増えず、30秒の 後の 字は 残る', n1 === 1 && n2 === 1 && g.tk.kazu(30000) === 0 && kai === 1 && w1.includes(OKURI) && g.mado().includes(OKURI) && a === atama(Y7, 0, 1) + KITENAI && g.ji() === a, [n1, n2, g.tk.kazu(30000), kai, w1, g.mado(), a, g.ji()]); shimeru(g); }
    /* 二重の 守り＝門を 素通り しても 30秒の 呼び出しは 1つ */
    const c = makeKuchi(nin('p1'), { p1: 300000 }, []), g = await hiraku(c); g.monNashi(); c.hozon = () => new Promise(() => {}); await g.kaku(); const n1 = g.tk.kazu(30000); await g.kaku(); const n2 = g.tk.kazu(30000); g.tk.narasu(30000); await sleep(10); await g.sumu(); const a = g.ji();
    T('M19 30秒の 前に 押し直す＝新しい 30秒だけ（呼び出しは 1つ）', n1 === 1 && n2 === 1 && a === atama(Y7, 0, 1) + KITENAI, [n1, n2, a]);
    await g.kaku(); await sleep(60); const b = g.atama(); T('M19 30秒の 後に 押し直す＝旗を 下ろして また「確かめています」', b === MACHI && g.fuda('p1') === '' && g.tk.kazu(30000) === 1, [b, g.fuda('p1'), g.tk.kazu(30000)]); shimeru(g);
  },
  async M20() {   /* ITAKU-RITSU：業務委託は 税額表を 引かない＝率が 無い */
    const g = await hiraku(makeKuchi([hito('p1'), hito('e', { employmentType: 'employee' })], { p1: 300000, e: 200000 }, [gyou('e', 220000, { kind: 'monthly', ym: Y6, data: { kazei: 220000 } })]));
    const gyo = [...g.win.document.querySelectorAll('.calc-line')].map((x) => x.textContent.trim()).filter((x) => x.startsWith('源泉所得税'));
    T('M20 業務委託＝率を 書かず ¥0・従業員＝率の 数が 出る', gyo.length === 2 && gyo.filter((x) => x === '源泉所得税¥0').length === 1 && gyo.filter((x) => /^源泉所得税（率 [\d.]+%）¥[\d,]+$/.test(x)).length === 1 && !/undefined|NaN/.test([...g.win.document.querySelectorAll('.calc-line')].map((x) => x.textContent).join()), gyo); shimeru(g);
  },
};

const APP = 'js/app.js', STO = SRCS.map((x) => x[0]).find((x) => /store\.js$/.test(x)), KOWASHI = [
  ['読み1本ごとの 物の 照らしを 番号の 一致に', 'M16', { f: APP, a: 'if(_bmKekka!==mono) return;', b: 'if(!bmOnaji(_bmKekka)) return; mono=_bmKekka;' }],
  ['捨てた 時に「無し」へ 戻さない', 'M16', { f: APP, a: 'else _bmKekka=null;', b: '' }],
  ['旗を 見ない', 'M13', { f: APP, a: ' && !okuri.kire) ji=MACHI;', b: ') ji=MACHI;' }],
  ['旗を 下ろさない', 'M19', { f: APP, a: 'o.kazu++; o.kire=false;', b: 'o.kazu++;' }],
  ['押した 拍の 番号と 出し直し', 'M13', { f: APP, a: "保存が その場で 転びました★', e); }\n    bmSusumu();", b: "保存が その場で 転びました★', e); }" }],
  ['飛んでいる 数（1本の 決着で 0に）', 'M12', { f: APP, a: 'o.kazu--;', b: 'o.kazu=0;' }],
  ['数を 引かない', 'M6', { f: APP, a: 'o.kazu--;', b: '' }],
  ['前の 30秒を 消さない', 'M19', { f: APP, a: 'o.kire=false; clearTimeout(o.tm);', b: 'o.kire=false;' }],
  ['③の reloadCloud', 'M10', { f: APP, a: 'if(soukoNG()) reloadCloud(); bmSusumu();', b: 'bmSusumu();' }],
  ["'ok' の 後の 描き直し", 'M8', { f: APP, a: 'byOwari();                            /* applyCloudState', b: '/* applyCloudState' }],
  ['後の 口の 確かめ', 'M3', { f: STO, a: 'return kaisha().then(function(uid2){\n          if(uid2!==uid)', b: 'return Promise.resolve(uid).then(function(uid2){\n          if(uid2!==uid)' }],
  ['uid の 比べ', 'M3', { f: STO, a: "if(uid2!==uid) throw new Error('ログインが 替わった');\n          return { uid:uid, rows", b: 'return { uid:uid, rows' }],
  ['倉庫の ym', 'M4', { f: STO, a: ".eq('ym',ym).eq('data->>kind','bonus')", b: ".eq('data->>kind','bonus')" }],
  ['画面の ym', 'M4', { f: APP, a: ' && o.ym===bonusYmOf(); }', b: '; }' }],
  ['画面の 口', 'M4', { f: APP, a: 'o.kuchi===bmKuchi() && ', b: '' }],
  ['番号', 'M13', { f: APP, a: 'o.ban===_bmBan && ', b: '' }],
  ['kind', 'M7', { f: STO, a: ".eq('ym',ym).eq('data->>kind','bonus')", b: ".eq('ym',ym)" }],
  ['件数', 'M3', { f: STO, a: "if(r.count!==r.data.length) throw new Error('賞与の 行の 件数が 合わない');", b: '' }],
  ['失敗の 字', 'M3', { f: APP, a: "else if(_bmKekka.k==='ng') ji=NG;", b: "else if(_bmKekka.k==='ng') ji='';" }],
  ['率が 無い人にも 率を 書く', 'M20', { f: APP, a: "(c.tax.rate==null?'':'（率 '", b: "(false?'':'（率 '" }],
  ['confirmed:false の 行を 除かない', 'M2', { f: STO, a: "rows:r.data.filter(function(x){ return String(x.data&&x.data.confirmed)!=='false'; })", b: 'rows:r.data' }],
];
if (process.argv.includes('--waza')) {
  let aka = 0;
  for (const [na, b, w] of KOWASHI) {
    KOWASU = w; R = []; let nage = ''; try { await B[b](); } catch (e) { nage = e && e.message === 'AKA' ? '' : String(e && e.message); }
    const x = R.filter((r) => !r[1]), yoi = x.length > 0 && !nage; if (yoi) aka++;
    console.log((yoi ? '  ✓ ' : '  ✗ ') + na + ' → ' + b + ' の ' + R.length + '本目で 赤 ' + x.length + (x[0] ? '（' + x[0][0].slice(0, 70) + '）' : '') + (nage ? ' ★台本が 転んだ：' + nage : ''));
  }
  console.log('\n壊し ' + KOWASHI.length + '／赤に なった ' + aka); process.exit(aka === KOWASHI.length ? 0 : 1);
}
const dake = (process.argv.find((a) => a.startsWith('--dake=')) || '').slice(7);
for (const b of Object.keys(B)) if (!dake || dake === b) { console.log('\n[' + b + ']'); await B[b](); }
const ng = R.filter((r) => !r[1]).length; console.log('\n' + (R.length - ng) + ' passed, ' + ng + ' failed'); process.exit(ng ? 1 : 0);
