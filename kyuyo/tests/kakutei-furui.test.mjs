/* kakutei-furui.test.mjs — ★古い 画面の まま 月給を 確定させない★（2027-01-01 KAKUTEI-FURUI v9）
 * ============================================================================
 * ★本物の app.js＋store.js を jsdom で 動かし、偽の 倉庫 1つを 2画面で 分け合う★（本物の 倉庫には 触らない）。
 * 見る 事＝倉庫の 明細の 行（confirmed と 額）・公開の 数・画面の 確定の 印・窓の 字・覆い。
 * 期待の 額は ★手計算★：時給1,000×160h＝160,000＋残業10h×1,000×1.25＝12,500 → 172,500（A が 割増率を 150% に → 160,000＋15,000＝175,000）／
 *   月給 250,000（A が 280,000 に）／台帳の 非課税支給 3,000 → 253,000／住民税 10,000（12,000 に）。
 * ★今も 在る 別の 穴（ここでは 見ない）★＝「今月を 確定」の 窓を 出してから 0.5〜0.7秒で OK を 押すと、窓の 間に 走り出した
 *   自動保存の 下書き（守り無し）が 確定の 行を 後から 倒す 事が 在る（直す 前の 木でも 同じ）。⇒ K5 の OK は 20ms と 2秒 だけ。
 * 覆いの 見た目・inert の 効き・打鍵は 実ブラウザの kakutei-furui-ui.mjs が 見る。
 * 使い方: node kyuyo/tests/kakutei-furui.test.mjs   ／   --waza（壊して 赤に なるか）
 */
import fs from 'node:fs'; import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url'; import { createRequire } from 'node:module';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
let JSDOM;
try { ({ JSDOM } = createRequire(pathToFileURL(path.join(ROOT, 'package.json')))('jsdom')); }
catch { console.log('★jsdom が要ります（npm install）。飛ばせません（SKIPを緑と呼ばない）。'); process.exit(1); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const KYUYO = path.join(ROOT, 'kyuyo'), html = fs.readFileSync(path.join(KYUYO, 'index.html'), 'utf8');
const SRCS = [];
for (const m of html.matchAll(/<script src="([^"]+)"><\/script>/g)) {
  const s = m[1].replace(/\?.*$/, '');
  if (/^https?:|supabase-js|supa-config|auth\.js|env-badge|rakunally-login/.test(s)) continue;
  SRCS.push([s, fs.readFileSync(path.join(KYUYO, s), 'utf8')]);
}
const YM = '2026-04', T0 = '2026-04-20T00:00:00.000Z', T9 = '2026-04-20T09:00:00.000Z';
const ATAMA = 'まだ確定していません。\n';
const JI = {
  chigau: ATAMA + '別の画面か端末で変更されています。画面を読み込み直してから、もう一度確定してください。まだ保存できていない入力と、台帳から取り込んだ内容は消えるので、入れ直してください',
  login: ATAMA + 'ログインし直してください', yomi: ATAMA + '「もう一度 読み込む」を押してください', hiraki: ATAMA + '画面を開き直してください',
  tsushin: ATAMA + '通信を確かめて、もう一度押してください', kawatta: ATAMA + '画面が変わりました。額を見て、もう一度押してください' };

/* ── 偽の 倉庫（2画面で 1つ）── */
function makeKura(emps, coData, coUA) { return { co: coUA === null ? null : { data: coData, updated_at: coUA || T0 }, emps: emps.map((e, i) => ({ id: e.id, sort: i, data: e })), slips: {}, kokai: 0, coKaki: 0, okuri: [], daicho: [] }; }
/* ── 1画面の 口。c.* で 返事を 遅らせる・落とす ── */
function makeKuchi(k) {
  const c = { uid: 'u1', getUser: null, kaku: 5, tashi: null, slipMs: () => 5, slipOtosu: false, coMs: 5, daichoMs: 5, win: null, tashiKai: 0 };
  const J = (x) => JSON.parse(JSON.stringify(x));
  async function kotae(t, ops) {
    const op = (ops.find((o) => ['update', 'upsert', 'delete', 'insert'].includes(o.m)) || { m: 'select', a: [] }), eq = {};
    ops.filter((o) => o.m === 'eq').forEach((o) => { eq[o.a[0]] = o.a[1]; });
    const sel = String((ops.find((o) => o.m === 'select') || { a: [''] }).a[0]), ichi = ops.some((o) => /ingle$/.test(o.m));
    if (t === 'pay_companies') {
      if (op.m === 'select') {
        if (sel === 'updated_at' && c.win && c.win.document.querySelector('.kt-ooi')) { c.tashiKai++; if (c.tashi) return c.tashi(k); await sleep(c.kaku); }
        return { data: k.co ? J(k.co) : null, error: null };
      }
      await sleep(c.coMs / 2);
      if (op.m === 'update' && (!k.co || eq.updated_at !== k.co.updated_at)) { await sleep(c.coMs / 2); return { data: [], error: null }; }
      k.co = J({ data: op.a[0].data, updated_at: op.a[0].updated_at }); k.coKaki++; const ua = k.co.updated_at;
      await sleep(c.coMs / 2); return { data: op.m === 'update' ? [{ updated_at: ua }] : { updated_at: ua }, error: null };
    }
    if (t === 'pay_employees') {
      if (op.m === 'select') return { data: J(k.emps), count: k.emps.length, error: null };
      if (op.m === 'upsert') { for (const r of J(op.a[0])) { const i = k.emps.findIndex((x) => x.id === r.id); if (i < 0) k.emps.push(r); else k.emps[i] = r; } return { data: null, error: null }; }
      const ids = (ops.find((o) => o.m === 'in') || { a: [0, []] }).a[1]; k.emps = k.emps.filter((r) => !ids.includes(r.id)); return { data: ids.map((id) => ({ id })), error: null };
    }
    if (t === 'pay_ledger') { const r = J(k.daicho); await sleep(c.daichoMs); return { data: r, count: r.length, error: null }; }
    if (t === 'pay_meisai_docs') { if (op.m === 'upsert') k.kokai += [].concat(op.a[0]).length; return { data: [], error: null }; }
    if (t === 'pay_meisai_pub') return { data: op.m === 'select' ? [{ token: 'tk_' + (eq.employee_id || '') }] : (ichi ? { token: 'tk' } : []), error: null };
    return { data: ichi ? null : [], count: 0, error: null };
  }
  const from = (t) => { const ops = []; const ch = new Proxy({}, { get(_o, n) {
    if (n === 'then') return (f, r) => kotae(t, ops).then(f, r);
    if (n === 'catch') return (r) => kotae(t, ops).catch(r);
    return (...a) => { ops.push({ m: n, a }); return ch; }; } }); return ch; };
  const rpc = async (n, a) => {
    if (n !== 'meisai_kaku') return { data: null, error: null };
    if (c.slipOtosu) return { data: null, error: { message: '落ちた' } };
    const d = J(a.p_data), ms = c.slipMs(d, a.p_employee_id); k.okuri.push({ id: a.p_employee_id, k: d.confirmed, mam: a.p_mamoru, ooi: !!(c.win && c.win.document.querySelector('.kt-ooi')) });
    await sleep(ms / 2);
    const mae = k.slips[a.p_id]; if (a.p_mamoru && mae && mae.confirmed !== false) { await sleep(ms / 2); return { data: false, error: null }; }
    k.slips[a.p_id] = d; await sleep(ms / 2); return { data: true, error: null };
  };
  const auth = new Proxy({ getUser: () => c.getUser ? c.getUser() : Promise.resolve({ data: { user: { id: c.uid } }, error: null }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
    { get(o, n) { return o[n] || (() => Promise.resolve({ data: {}, error: null })); } });
  c.client = { from, rpc, auth, schema: () => ({ from, rpc }) };
  return c;
}
async function hiraku(k, o = {}) {
  const c = makeKuchi(k); if (o.mae) o.mae(c);
  const win = new JSDOM(html.replace(/<script[\s\S]*?<\/script>/g, ''), { runScripts: 'dangerously', url: 'http://localhost/kyuyo/index.html', pretendToBeVisual: true }).window; c.win = win;
  win.fetch = () => Promise.reject(new Error('no net')); win.scrollTo = () => {}; win.console.error = () => {};
  for (const [a, b] of Object.entries(o.ls || {})) win.localStorage.setItem(a, b);
  if (!o.local) { win.SUPA = { url: 'https://x.invalid', key: 'k' }; win.supabase = { createClient: () => c.client }; }
  for (const [s, src] of SRCS) {
    let js = src; if (KOWASU && s === KOWASU.f) { if (js.split(KOWASU.a).length !== 2) throw new Error('壊す 所が 1か所で ない：' + KOWASU.a); js = js.replace(KOWASU.a, () => KOWASU.b); }
    const el = win.document.createElement('script'); el.textContent = js; win.document.body.appendChild(el);
  }
  const A = win.__PAYSLIP_TEST, st = A.state;
  for (let i = 0; i < 200 && st._souko === 'machi'; i++) await sleep(10);
  if (o.local) { st.employees = o.local; st.month = YM; st.confirmed = {}; }
  const q = (s) => win.document.querySelector(s), g = { k, c, win, A, st, q };
  A.renderInput();   /* 下の ナビは 押さない＝押すと この 画面の 自動保存が 走り、どちらが 古いかが 変わる */
  g.hako = (id) => q('#input-list .econf[data-econf="' + st.employees.findIndex((e) => e.id === id) + '"]');
  g.ran = (id, w) => [...win.document.querySelectorAll('#input-list .acc,#input-list .trow')].find((x) => +x.dataset.i === st.employees.findIndex((e) => e.id === id)).querySelector(w);
  g.utsu = (el, v, n = 'input') => { el.value = v; el.dispatchEvent(new win.Event(n, { bubbles: true, cancelable: true })); };
  g.mado = () => { const b = [...win.document.querySelectorAll('.ui-modal-b')].pop(); return b ? b.textContent : ''; };
  g.ok = () => { const b = [...win.document.querySelectorAll('.ui-modal-btn')].filter((x) => x.textContent === 'OK').pop(); if (b) b.click(); return !!b; };
  g.tojiru = () => { for (let i = 0; i < 5 && g.ok(); i++); };
  g.tsuki = async (ms = 20) => { q('[data-confirm-month]').click(); await sleep(ms); g.ok(); };
  g.ooi = () => !!q('.kt-ooi'); g.nokori = () => g.ooi() || win.document.querySelectorAll('[inert]').length > 0;
  g.owaru = async (ms = 400) => { await sleep(5); for (let i = 0; i < 1300 && g.ooi(); i++) await sleep(10); await sleep(ms); };
  g.kaku = () => Object.values(k.slips).filter((s) => s.confirmed === true).length;
  g.gyou = (id) => k.slips['ps_' + YM + '_' + id] || {};
  g.shirushi = () => Object.keys(st.confirmed[YM] || {}).sort().join();
  g.hanare = async () => { for (const v of ['hidden', 'visible']) { Object.defineProperty(win.document, 'visibilityState', { value: v, configurable: true }); win.document.dispatchEvent(new win.Event('visibilitychange')); await sleep(60); } };
  return g;
}
/* 後から 走る 保存が 終わってから 閉じる（閉じた 窓の 中で 約束が 返ると 台本ごと 転ぶ） */
const shimeru = (g) => { setTimeout(() => g.win.close(), 6000).unref(); };
let KOWASU = null, KUBARI = null;
{ const boot = await hiraku(makeKura([], {}, null)); KUBARI = boot.A; }
const hito = (id, o = {}) => Object.assign(KUBARI.defEmp('人' + id), { id, name: '人' + id, pref: '東京', payType: '月給', base: '250000', residentTax: '10000' }, o);
const jikyu = (id) => { const e = hito(id, { payType: '時給', base: '', hourly: '1000', workedH: '160', workedM: '0' }); e.warimashi = { ...e.warimashi, otH: '10' }; return JSON.parse(JSON.stringify(e)); };
const kaisha = () => ({ v: 1, company: KUBARI.defCompany(), month: YM, confirmed: {} });
const kura = (...e) => makeKura(e.length ? e : [hito('p1'), hito('p2')], kaisha());

let R = [];
const T = (n, c, m) => { R.push([n, !!c, m]); if (KOWASU && !c) throw new Error('AKA');   /* 壊した 回は 1つ 赤に なれば 足りる */ if (!KOWASU) console.log((c ? '  ✓ ' : '  ✗ ') + n + (c ? '' : ' — ' + m)); };
const S = (x) => JSON.stringify(x);

const B = {
  async K1() {
    for (const michi of ['箱', '月']) for (const nani of ['額', '率']) {
      const k = kura(nani === '額' ? hito('p1') : jikyu('p1')), a = await hiraku(k), b = await hiraku(k), mae = nani === '額' ? 250000 : 172500, ato = nani === '額' ? 280000 : 175000;
      if (nani === '額') a.st.employees[0].base = '280000'; else a.st.company.rateOt = '150';
      a.A.persistSaveDebounced(); await sleep(900);
      const b0 = b.A.compute(b.st.employees[0]).shikyuTotal;
      if (michi === '箱') b.hako('p1').click(); else await b.tsuki();
      await b.owaru(900);
      T('K1 ' + michi + '・' + nani + '：古い画面は 確定の行0・公開0・印なし・窓1枚（違う）', k.coKaki > 0 && b0 === mae && b.kaku() === 0 && k.kokai === 0 && b.shirushi() === '' && b.mado() === JI.chigau && b.win.document.querySelectorAll('.ui-modal-ov').length === 1 && !b.nokori(), S([b0, b.kaku(), k.kokai, b.shirushi(), b.mado()]));
      if (michi === '箱') T('K1 ' + nani + '：箱は 付いていない', b.hako('p1').checked === false);
      const b2 = await hiraku(k); if (michi === '箱') b2.hako('p1').click(); else await b2.tsuki();
      await b2.owaru(700);
      T('K1 ' + michi + '・' + nani + '：読み直した後は 新しい額で 確定', b2.gyou('p1').confirmed === true && b2.gyou('p1').shikyuTotal === ato && b2.shirushi() === 'p1' && b2.mado() === '', S([b2.gyou('p1').confirmed, b2.gyou('p1').shikyuTotal, b2.mado()]));
      [a, b, b2].forEach((x) => shimeru(x));
    }
  },
  async K2() {
    for (const [na, w, machi, ms] of [['打った直後', 0, 5, 5], ['自分の保存が走行中', 620, 5, 900], ['遅い返事3秒', 0, 3000, 5]]) {
      const g = await hiraku(kura()); g.c.kaku = machi; g.c.coMs = ms;
      g.utsu(g.ran('p1', '[data-g="kintai"][data-ri="0"]'), '20'); const el = g.ran('p1', '[data-g="shikyu"][data-f="value"]'); g.st.employees[0].base = '251000'; g.A.persistSaveDebounced(); await sleep(w || 1);
      const kakiMae = g.k.coKaki; el.focus(); g.hako('p1').click(); const sugu = g.hako('p1').checked; const ooi = g.ooi(); await g.owaru(ms > 100 ? 4000 : 1500);
      T('K2 ' + na + '：確定でき 行の額は 251,000・住民税 10,000', ooi && !sugu && g.gyou('p1').confirmed === true && g.gyou('p1').shikyuTotal === 251000 && g.gyou('p1').jumin === 10000 && g.hako('p1').checked && g.mado() === '' && !g.nokori(), S([ooi, sugu, g.gyou('p1').confirmed, g.gyou('p1').shikyuTotal, g.mado(), kakiMae]));
      T('K2 ' + na + '：後の 保存で 倉庫の 会社にも 印が 届く・未送信 無し', !!((g.k.co.data.confirmed || {})[YM] || {}).p1 && g.win.PayslipSyncMeta().dirty === false, S([g.k.co.data.confirmed, g.win.PayslipSyncMeta().dirty]));
      shimeru(g);
    }
    const g = await hiraku(kura()); await g.tsuki(); await g.owaru(700);
    T('K2 今月の確定：2人とも 250,000 で 確定・公開2', g.kaku() === 2 && g.gyou('p2').shikyuTotal === 250000 && g.k.kokai === 2 && g.shirushi() === 'p1,p2', S([g.kaku(), g.k.kokai])); shimeru(g);
    /* 欄に 入ったまま 押す（iPhone は 箱を 押しても 欄から 抜けない）＝先に 欄を 確定してから 額を 控える */
    const h = await hiraku(kura()), e2 = h.ran('p1', '[data-g="kintai"][data-ri="0"]'); e2.focus(); e2.addEventListener('blur', () => { h.st.employees[0].base = '252000'; }, { once: true });
    h.hako('p1').click(); await h.owaru(); T('K2 欄の 中から 押す：抜けた後の 額 252,000 で 確定', h.gyou('p1').shikyuTotal === 252000 && h.gyou('p1').confirmed === true, S([h.gyou('p1').shikyuTotal, h.mado()])); shimeru(h);
    const r = await hiraku(makeKura([]), { local: [hito('p1')] }); r.hako('p1').click(); await r.owaru(); T('K2 端末だけ（local）：今まで通り 確定', r.shirushi() === 'p1' && r.mado() === '', r.mado()); shimeru(r);
  },
  async K3() {
    const iru = (o) => () => Promise.resolve({ data: { user: null }, error: o || null }), missing = { name: 'AuthSessionMissingError', message: 'x' };
    const H = [
      ['通信の error', 'tsushin', (g) => { g.c.tashi = async () => ({ data: null, error: { message: 'x' } }); }],
      ['投げた', 'tsushin', (g) => { g.c.tashi = async () => { throw new Error('x'); }; }],
      ['口の 確かめが その場で 投げた', 'tsushin', (g) => { g.win.Store.saishinKa = () => { throw new Error('x'); }; }],
      ['getUser の error', 'tsushin', (g) => { g.c.getUser = iru({ name: 'AuthRetryableFetchError', message: 'x' }); }],
      ['同期した後に 未ログイン（error 無し）', 'login', (g) => { g.c.getUser = iru(); }],
      ['同期した後に 未ログイン（Missing）', 'login', (g) => { g.c.getUser = iru(missing); }],
      ['今の口が 画面の口と 違う', 'login', (g) => { g.win.Store.setKakuKuchi('u2'); }],
      ['口が 未定', 'hiraki', (g) => { g.win.Store.setKakuKuchi(null); }],
      ['確かめの口が 無い', 'hiraki', (g) => { delete g.win.Store.saishinKa; }],
      ['読み込みが 落ちたまま（門）', 'yomi', (g) => { g.st._souko = 'ng'; }],
      ['読み込みが 落ちたまま（口）', 'yomi', async (g) => { const f = g.c.client.auth.getUser; g.c.getUser = () => Promise.reject(new Error('x')); await g.win.Store.cloudLoadState().catch(() => {}); g.c.getUser = null; void f; }],
      ['別の 値', 'chigau', (g) => { g.k.co.updated_at = T9; }],
      ['控えが 在るのに 会社が 無い', 'chigau', (g) => { g.k.co = null; }],
      ['控えが 無いのに 会社が 在る', 'chigau', (g) => { g.k.co = { data: kaisha(), updated_at: T9 }; }, true],
    ];
    for (const [na, ji, f, nashi] of H) for (const michi of (ji === 'chigau' || na === '投げた' ? ['箱', '月'] : ['箱'])) {
      const k = nashi ? makeKura([hito('p1')], null, null) : kura(), g = await hiraku(k); g.st.month = YM; g.A.renderInput(); await f(g);
      if (michi === '箱') g.hako('p1').click(); else await g.tsuki(); await g.owaru(150);
      T('K3 ' + na + '（' + michi + '）：確定の行0・印なし・窓の字・覆いが 残らない', g.kaku() === 0 && k.kokai === 0 && g.shirushi() === '' && g.mado() === JI[ji] && !g.nokori(), S([g.kaku(), g.shirushi(), g.mado(), g.nokori()])); shimeru(g);
    }
    { const k = makeKura([hito('p1')], null, null), g = await hiraku(k); g.st.month = YM; g.A.renderInput(); k.co = null; g.hako('p1').click(); await g.owaru();
      T('K3 倉庫に 会社が 無く 控えも 無い＝最新', g.gyou('p1').confirmed === true && g.mado() === '', S([g.gyou('p1').confirmed, g.mado()])); shimeru(g); }
    { const g = await hiraku(kura(), { mae: (c) => { c.getUser = iru(missing); } }); g.st.employees = [hito('p1')]; g.st.month = YM; g.A.renderInput(); g.hako('p1').click(); await g.owaru();
      T('K3 本当に 未ログインで 一度も 同期なし＝最新（印は 立つ）', g.shirushi() === 'p1' && g.mado() === '', S([g.shirushi(), g.mado()])); shimeru(g); }
    { const g = await hiraku(kura()); let n = 0; g.c.tashi = (k) => new Promise((r) => setTimeout(() => { n++; r({ data: { updated_at: k.co.updated_at }, error: null }); }, 11500));
      const t = Date.now(); g.hako('p1').click(); await sleep(9300); const mada = g.ooi(); await g.owaru(0); const ms = Date.now() - t; const ji = g.mado(); await sleep(2600);
      T('K3 10秒で 切れる・遅れて 届いた「最新」は 捨てる', mada && ms >= 9900 && ms < 11400 && ji === JI.tsushin && n === 1 && g.kaku() === 0 && g.shirushi() === '' && !g.nokori(), S([mada, ms, ji, n, g.kaku(), g.shirushi()])); shimeru(g); }
    { const g = await hiraku(kura()), Sx = g.win.Store; g.c.getUser = () => new Promise(() => {}); void Sx.cloudLoadState(); const p = Sx.saishinKa(null); let kita = false; p.then(() => { kita = true; }); await sleep(300);
      T('K3 読み込みの 途中（保留）は 確かめも 待つ', !kita); shimeru(g); }
    { const g = await hiraku(kura()), mae = S(g.k), ua = S(g.win.Store.okuttaNoKazu()); await g.win.Store.saishinKa(null); T('K3 確かめは 何も 書かない', S(g.k) === mae && S(g.win.Store.okuttaNoKazu()) === ua, ''); shimeru(g); }
  },
  async K4() {
    const k = kura(); k.co.data.confirmed = { [YM]: { p2: true } }; const g = await hiraku(k); g.c.kaku = 900;
    const el = g.ran('p1', '[data-g="kintai"][data-ri="0"]'), h2 = g.hako('p2'), umb = g.q('[data-undo-month]'), cmb = g.q('[data-confirm-month]');
    g.hako('p1').click(); await sleep(50); const s0 = S([g.st.employees, g.st.confirmed, g.st.month]);
    g.utsu(el, '3'); h2.click(); g.hako('p1').click(); if (umb) umb.click(); if (cmb) cmb.click();
    const kd = new g.win.KeyboardEvent('keydown', { key: '5', bubbles: true, cancelable: true }); el.dispatchEvent(kd); await sleep(50);
    T('K4 待つ間の 打つ・外す・2度押し・取り消す＝何も 変わらない・窓も 出ない', s0 === S([g.st.employees, g.st.confirmed, g.st.month]) && kd.defaultPrevented && !g.mado() && h2.checked, S([s0 === S([g.st.employees, g.st.confirmed, g.st.month]), kd.defaultPrevented, g.mado(), h2.checked]));
    await g.owaru(); T('K4 返事の後：押した人だけ 付く・確かめは 1回', g.shirushi() === 'p1,p2' && g.gyou('p1').confirmed === true && g.gyou('p1').shikyuTotal === 250000 && g.c.tashiKai === 1, S([g.shirushi(), g.gyou('p1').shikyuTotal, g.c.tashiKai])); shimeru(g);
    for (const [na, f] of [['月', (x) => { x.st.month = '2026-05'; }], ['人が 消えた', (x) => { x.st.employees = x.st.employees.filter((e) => e.id !== 'p1'); }], ['退職', (x) => { x.st.employees[0].taishokuYmd = '2026-01-31'; x.st.employees[0].retireYmd = '2026-01-31'; }], ['県が 空', (x) => { x.st.employees[0].pref = ''; }], ['控除だけ', (x) => { x.st.employees[0].residentTax = '12000'; }], ['読めない 金額', (x) => { x.st.employees[0].shikyu.push({ label: '手当', value: 'ー５０００' }); }]]) for (const michi of ['箱', '月']) {
      const x = await hiraku(kura()); x.c.kaku = 200; if (michi === '箱') x.hako('p1').click(); else await x.tsuki(); await sleep(40); const ooi = x.ooi(); f(x); await x.owaru(200);
      if (na === '退職' && x.A.printGate === undefined) throw new Error('口が 無い');
      T('K4 待つ間に 動いた（' + na + '・' + michi + '）：確定しない・窓の字', ooi && x.kaku() === 0 && x.k.kokai === 0 && x.shirushi() === '' && x.mado() === JI.kawatta, S([ooi, x.kaku(), x.shirushi(), x.mado()])); shimeru(x);
    }
    { const x = await hiraku(kura()); x.c.kaku = 2000; const p0 = x.k.coKaki; x.hako('p1').click(); await sleep(20); let r = null; x.A.persistSave().then((v) => { r = v; }); await sleep(150); const mada = r, n = x.k.coKaki - p0 + x.k.okuri.length, dirty = x.win.PayslipSyncMeta().dirty; await x.owaru(500); for (let i = 0; i < 300 && r === null; i++) await sleep(10);
      T('決め4：覆いの間の 保存は 倉庫へ 0・印は 立つ・返りは 覆いの後に 送った 結果', mada === null && n === 0 && dirty === true && r && r.ok === true && !!r.coUA, S([mada, n, dirty, r])); shimeru(x); }
    { const x = await hiraku(kura()); x.c.kaku = 700; x.hako('p1').click(); await sleep(620); const ls = Object.fromEntries(Object.keys(x.win.localStorage).map((a) => [a, x.win.localStorage.getItem(a)])); T('決め4：覆いの間に 閉じても 端末に 未送信の印が 残る', x.ooi() && Object.values(ls).some((v) => /"dirty":true/.test(v)), S(Object.keys(ls))); shimeru(x); }
  },
  K5hako() { return B.taosu([['箱', 1, 4, 0]]); },
  K5tsuki() { return B.taosu([['月', 30, 2, 20], ['月', 30, 2, 2000]]); },
  async taosu(hyou) {
    for (const [michi, nin, kai, okMs] of hyou) for (const hanareru of [false, true]) {
      let warui = 0, tomari = 0;
      for (let i = 0; i < kai; i++) {
        const ids = Array.from({ length: nin }, (_, j) => 'q' + j), k = kura(...ids.map((id) => hito(id))); k.co.data.confirmed = { [YM]: Object.fromEntries(ids.map((id) => [id, true])) };
        ids.forEach((id) => { k.slips['ps_' + YM + '_' + id] = { confirmed: true, shikyuTotal: 250000 }; });
        const g = await hiraku(k); g.c.kaku = 800; g.c.slipMs = (d, id) => (d.confirmed === false && +id.slice(1) % 10 === 0 ? 600 : 30);
        g.c.slipOtosu = true; ids.forEach((id) => g.A.setConfirm(id, false)); g.A.persistSave(); await sleep(200); g.c.slipOtosu = false; g.A.renderInput();   /* 落ちた 取り消しの 控えが 残る */
        if (michi === '箱') g.hako('q0').click(); else await g.tsuki(okMs);
        if (hanareru) { await sleep(100); await g.hanare(); }
        await g.owaru(1800); warui += nin - g.kaku(); if (g.mado()) tomari++; shimeru(g);
      }
      T('K5 落ちた取り消し ' + nin + '人・' + michi + (michi === '月' ? '・OK まで ' + okMs + 'ms' : '') + (hanareru ? '・覆いの間に 離れる' : '') + '：下書きに 倒れた人 0/' + nin * kai, warui === 0 && tomari === 0, S([warui, tomari]));
    }
  },
  async K5daicho() {
    for (const michi of ['箱', '月']) {
      const k = kura(); k.daicho = [{ employee_id: 'p1', ymd: '2026-04-10', data: { amount: 3000, hikazei: true } }]; const g = await hiraku(k); g.c.kaku = 500; g.c.daichoMs = 250;
      await sleep(150); delete g.st._ledgerLock; g.A.renderInput();   /* 台帳の 数を 数え終わってから 描き直す＝取り込みの ボタンが 出る */
      g.q('#input-list [data-ledger-import]').click(); if (michi === '箱') g.hako('p1').click(); else await g.tsuki(); await g.owaru(700);
      const ima = g.A.compute(g.st.employees[0]).shikyuTotal;
      T('K5 覆いの間に 台帳の 返事（' + michi + '）：確定しない・窓・画面は 253,000', ima === 253000 && g.kaku() === 0 && k.kokai === 0 && g.mado() === JI.kawatta, S([ima, g.kaku(), g.mado()]));
      g.tojiru(); if (michi === '箱') g.hako('p1').click(); else await g.tsuki(); await g.owaru(500);
      T('K5 もう一度 押すと 253,000 で 確定（' + michi + '）', g.gyou('p1').confirmed === true && g.gyou('p1').shikyuTotal === 253000, S([g.gyou('p1').confirmed, g.gyou('p1').shikyuTotal, g.mado()])); shimeru(g);
    }
    { const g = await hiraku(kura()); g.c.kaku = 300; g.c.coMs = 400; g.st.employees[0].name = '人p1あ'; g.A.persistSaveDebounced(); await sleep(520); g.hako('p1').click(); await sleep(320); let d = null; for (let i = 0; i < 30 && !g.shirushi(); i++) await sleep(5); d = g.win.PayslipSyncMeta().dirty;
      T('K5 前の 保存の ok が 印を 下ろさない（確定の 直後も 未送信）', g.shirushi() === 'p1' && d === true, S([g.shirushi(), d])); shimeru(g); }
  },
};

const APP = 'js/app.js', KOWASHI = [
  ['確かめを 外す', 'K1', { f: APP, a: 'tashi=Promise.resolve(_kakuteiSaishin());', b: "tashi=Promise.resolve({ k:'saishin' });" }],
  ['覆いの 先取りを 外す', 'K4', { f: APP, a: 'window.addEventListener(n, _ooiTomeru, true);', b: '' }],
  ['決め4の 門を 外す', 'K4', { f: APP, a: 'if(_ooi) return _ooiNoMaHozon();', b: '' }],
  ['決め4の 門を 外す（覆いの間に 離れる）', 'K5hako', { f: APP, a: 'if(_ooi) return _ooiNoMaHozon();', b: '' }],
  ['決め5の 見直しを 外す', 'K4', { f: APP, a: "(_kakuteiOnaji(ym, hitoriId, hikae) ? null : 'kawatta')", b: 'null' }],
  ['額の 比べを 合計だけに', 'K4', { f: APP, a: 'return [e.id, r]; }));', b: 'return [e.id, r.shikyuTotal]; }));' }],
  ...['K5hako', 'K5tsuki'].map((b) => ['★順を 逆に（溜めた 保存が 先）★', b, { f: APP, a: 'try{ if(!naze){ _misoushinTateru(); hon(); } }', b: 'try{ if(!naze){ _misoushinTateru(); _tameOkuru(ato); ato=null; hon(); } }' }]),
  ['決め5の 見直しを 外す（台帳の 返事）', 'K5daicho', { f: APP, a: "(_kakuteiOnaji(ym, hitoriId, hikae) ? null : 'kawatta')", b: "null" }],
  ['覆いを 外し忘れる', 'K3', { f: APP, a: 'if(o.el.parentNode) o.el.parentNode.removeChild(o.el);', b: '' }],
  ['倉庫の 確かめを いつも 最新に', 'K3', { f: 'js/store.js', a: "return _jibunGaOkuttaKa(ua) ? { k:'saishin' } : { k:'chigau' };", b: "return { k:'saishin' };" }],
];
if (process.argv.includes('--waza')) {
  let aka = 0;
  for (const [na, b, w] of KOWASHI) {
    KOWASU = w; R = []; let nage = ''; try { await B[b](); } catch (e) { nage = e && e.message === 'AKA' ? '' : String(e && e.message); }
    const x = R.filter((r) => !r[1]); const yoi = x.length > 0 && !nage; if (yoi) aka++;
    console.log((yoi ? '  ✓ ' : '  ✗ ') + na + ' → ' + b + ' の ' + R.length + '本目で 赤 ' + x.length + (x[0] ? '（' + x[0][0].slice(0, 70) + '）' : '') + (nage ? ' ★台本が 転んだ：' + nage : ''));
  }
  console.log('\n壊し ' + KOWASHI.length + '／赤に なった ' + aka); process.exit(aka === KOWASHI.length ? 0 : 1);
}
const dake = (process.argv.find((a) => a.startsWith('--dake=')) || '').slice(7);
for (const b of Object.keys(B)) if (b !== 'taosu') if (!dake || dake === b) { console.log('\n[' + b + ']'); await B[b](); }
const ng = R.filter((r) => !r[1]).length; console.log('\n' + (R.length - ng) + ' passed, ' + ng + ' failed'); process.exit(ng ? 1 : 0);
