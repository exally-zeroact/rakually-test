/* kyuyo-hito.test.mjs — ★給与を 開いたまま 別の 人が 入ったら、前の 画面から 書かせない★（2026-12-25 件KYUYO-HITO）
 *  前は B の 給与の 画面が 残ったまま A が 入ると、B の Web明細が A の 口に 入り、B の 画面の 取り消しで A の 公開ずみの 明細が 消えた。
 *  本物の kyuyo/index.html・store.js・app.js・auth.js・suite-data.js・ログインの 札・supabase-js を、人ごとの 壁つきの 偽の 倉庫で 動かす（Excel と PDF の 借り物 3つだけ 読まない）。
 *  ★正解＝倉庫の 行の 持ち主（account_id）と 中身・画面の 字（手書き）★
 *   node tests/kyuyo-hito.test.mjs              … 今の 作りで 全部 緑
 *   node tests/kyuyo-hito.test.mjs --self-test  … 直しを 1つずつ 外すと 赤に なるか
 *   node tests/kyuyo-hito.test.mjs --dake=K3-1  … その 名の 物だけ（直す 途中・CI では 使わない） */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM, VirtualConsole } from 'jsdom';
import { nemuru, eq, ok, yaru, hashiru } from '../seikyu/tests/fixtures/nyukin-souko.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const HTML = fs.readFileSync(path.join(ROOT, 'kyuyo/index.html'), 'utf8');
const MAKU = '別の メールで ログイン されました。開き直すと 保存していない 字は 消えます。';
const TOCHUU = '送っている途中でした。前のメールで入り直して、確定と Web公開を見直してください。';
const ATARASHII = '画面が新しくなりました。もう一度押してください。';
const KEN = 'sb-nise-auth-token', BK = 'kyually-session-backup-nise', YM = '2026-11';
const KEIYAKU = 'exally_entitlements';   /* 利用権の 表（本番も 今は この 名前＝tests/furui-namae.test.mjs） */
const PKEY = 'payslip_state_v1', SMKEY = 'payslip_syncmeta_v1', HZKEY = 'payslip_hazushi_v1';
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const sub = (t) => { try { return JSON.parse(Buffer.from(t.split('.')[1], 'base64url')).sub; } catch { return null; } };
const matsu = async (f, ms = 4000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) return false; await nemuru(15); } return true; };

/* ═══ 偽の 倉庫（人は A・B・C。行は 持ち主しか 見えない・書けない） ═══ */
function kura(o = {}) {
  const S = { log: [], yobi: [], ch: new Set(), ls: new Map(), n: 0, delay: {}, ochi: {}, userOchi: false, mae: null, tomeRu: {} };
  const hito = (a, i) => ({ id: 'e' + a + i, name: a + 'の従業員' + i, payType: '月給', base: '250000', shikyu: [{ label: '基本給', value: '250000' }], pref: '東京都', nyushaYmd: '2020-04-01', birthYmd: '1990-01-01' });
  const nin = { A: 1, B: o.nin || 2 };
  const kaku = (a) => (o.kakutei ? { [YM]: Object.fromEntries(Array.from({ length: nin[a] }, (_, i) => ['e' + a + (i + 1), true])) } : {});
  S.T = { [KEIYAKU]: ['A', 'B'].map((a) => ({ account_id: a, app: 'payslip', plan: 'trial' })), pay_payslips: [], pay_meisai_pub: [], pay_meisai_docs: [], pay_nencho_decl: [], pay_emp_profile: [], pay_ledger: [], statutory: [] };
  S.T.pay_org = ['A', 'B'].map((a) => ({ account_id: a, data: { yago: a + '会社', addr: a + '県' } }));
  S.T.pay_companies = ['A', 'B'].map((a) => ({ account_id: a, updated_at: '2026-11-01T00:00:00.000Z', data: { company: { name: a + '会社', addr: a + '県' }, month: YM, onboardDone: true, confirmed: kaku(a) } }));
  S.T.pay_employees = ['A', 'B'].flatMap((a) => Array.from({ length: nin[a] }, (_, i) => ({ id: 'e' + a + (i + 1), account_id: a, sort: i, data: hito(a, i + 1) })));
  const meisai = (a, i, ym, c) => ({ id: 'ps_' + ym + '_e' + a + i, account_id: a, ym, employee_id: 'e' + a + i, updated_at: '2026-11-01T00:00:00.000Z', data: { name: a + 'の従業員' + i, kind: 'monthly', confirmed: c, kazei: 210000, shikyuTotal: 250000, kojoTotal: 40000, net: 210000, shikyu: [{ label: '基本給', value: '250000' }] } });
  for (const a of ['A', 'B']) for (let i = 1; i <= nin[a]; i++) { S.T.pay_payslips.push(meisai(a, i, '2026-10', true)); if (o.kakutei) S.T.pay_payslips.push(meisai(a, i, YM, true)); }
  /* A は 自分の 従業員へ もう 公開して いる。o.koukai＝B も */
  S.koukai = (a, i) => { S.T.pay_meisai_pub.push({ token: 'tok' + a + i, account_id: a, employee_id: 'e' + a + i, init_code: 'x', pw_hash: 'h' }); S.T.pay_meisai_docs.push({ id: `md_tok${a}${i}_${YM}_monthly`, token: 'tok' + a + i, account_id: a, ym: YM, kind: 'monthly', data: { person: { name: a + 'の従業員' + i } } }); };
  S.koukai('A', 1); if (o.koukai) for (let i = 1; i <= nin.B; i++) S.koukai('B', i);
  const user = (id) => ({ id, aud: 'authenticated', role: 'authenticated', email: id.toLowerCase() + '@x.jp', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' });
  S.ken = (id) => { const ima = Math.floor(Date.now() / 1000), n = ++S.n;
    return { access_token: b64({ alg: 'HS256', typ: 'JWT' }) + '.' + b64({ sub: id, exp: ima + 3600, iat: ima, n, role: 'authenticated' }) + '.c2ln', refresh_token: 'r' + id + n, token_type: 'bearer', expires_in: 3600, expires_at: ima + 3600, user: user(id) }; };
  const J = (x, s = 200, h = {}) => new Response(s === 204 ? null : JSON.stringify(x), { status: s, headers: { 'content-type': 'application/json', ...h } });
  const PK = { pay_companies: 'account_id', pay_org: 'account_id', pay_meisai_pub: 'token' };
  S.fetch = async (i, init) => {
    const u = new URL(String(i.url || i)), m = ((init && init.method) || 'GET').toUpperCase(), kaku = u.pathname.endsWith('/rpc/meisai_kaku'), h = new Headers((init && init.headers) || {});
    const dare = sub((h.get('authorization') || '').replace(/^Bearer /, '')), body0 = init && typeof init.body === 'string' ? JSON.parse(init.body) : null;
    /* 明細の 書きは 倉庫の 関数（supabase/meisai-kaku.sql・HAZURE-1）＝pay_payslips への 1行の upsert と 同じに 扱う。返りは 書いたか（true／false） */
    const body = kaku ? { id: body0.p_id, account_id: body0.p_account_id, ym: body0.p_ym, employee_id: body0.p_employee_id, data: body0.p_data, updated_at: body0.p_updated_at } : body0;
    if (u.pathname === '/auth/v1/user') { if (S.userOchi) throw new TypeError('Failed to fetch'); return dare ? J(user(dare)) : J({ message: 'no' }, 401); }
    if (u.pathname === '/auth/v1/token') return J(S.ken(body.email ? body.email[0].toUpperCase() : body.refresh_token[1]));
    if (u.pathname === '/auth/v1/logout') return J(null, 204);
    if (u.pathname.includes('/rpc/') && !kaku) return J(null);
    const t = kaku ? 'pay_payslips' : u.pathname.split('/').pop(), rows = S.T[t], k2 = m + ' ' + t;
    if (!rows) throw new Error('★知らない 表★ ' + u.pathname);
    if (S.delay[k2] || S.delay[t]) await nemuru(S.delay[k2] || S.delay[t]);
    if (S.tomeRu[k2]) await S.tomeRu[k2];
    S.yobi.push(k2); if (S.mae) S.mae(k2, dare);
    if (S.ochi[k2]) return J({ code: 'XX000', message: S.ochi[k2] }, 500);
    const ato = (r, k) => (k.startsWith('data->>') ? (r.data || {})[k.slice(7)] : r[k]);   /* data->>confirmed=eq.false の 絞り（明細の 消し）も 本物と 同じに */
    const flt = (r) => [...u.searchParams].every(([k, v]) => ['select', 'order', 'offset', 'limit', 'on_conflict', 'columns'].includes(k) || (v.startsWith('eq.') ? (k === 'updated_at' ? Date.parse(r[k]) === Date.parse(v.slice(3)) : String(ato(r, k)) === v.slice(3))
      : v.startsWith('gte.') ? String(r[k]) >= v.slice(4) : v.startsWith('lte.') ? String(r[k]) <= v.slice(4) : v.startsWith('in.') ? v.slice(4, -1).split(',').map((x) => x.replace(/"/g, '')).includes(String(r[k])) : v === 'is.null' ? r[k] == null : true));
    const mine = rows.filter((r) => (t === 'statutory' || r.account_id === dare) && flt(r)), one = /vnd\.pgrst\.object/.test(h.get('accept') || '');
    const kaesu = (a, s = 200) => (one ? (a[0] ? J(a[0], s) : J({ code: 'PGRST116', details: 'The result contains 0 rows', message: 'no' }, 406)) : J(a, s, { 'content-range': (a.length ? '0-' + (a.length - 1) : '*') + '/' + a.length }));
    const betsuna = [...(u.searchParams.get('select') || '').matchAll(/(\w+):data->>(\w+)/g)];   /* 別名つきの 読み（kakutei:data->>confirmed）＝無いと 下書きも 確定に 数わる */
    if (m === 'GET' || m === 'HEAD') return kaesu(betsuna.length ? mine.map((r) => ({ ...r, ...Object.fromEntries(betsuna.map(([, na, k]) => [na, (r.data || {})[k] == null ? null : String(r.data[k])])) })) : mine);
    if (m === 'PATCH') { mine.forEach((r) => Object.assign(r, body)); if (mine.length) S.log.push(dare + ' ' + k2); return kaesu(mine); }
    if (m === 'DELETE') { S.T[t] = rows.filter((r) => !mine.includes(r)); if (mine.length) S.log.push(dare + ' ' + k2); return kaesu(mine); }
    const k = PK[t] || 'id', out = [];
    for (const b of Array.isArray(body) ? body : [body]) {
      const r = { ...(t === 'pay_meisai_pub' && !b.token ? { token: 'tok' + ++S.n } : {}), account_id: dare, ...b }, ex = rows.find((x) => x[k] === r[k]);   /* 持ち主の 既定値＝auth.uid() */
      if (!dare || r.account_id !== dare || (ex && ex.account_id !== dare)) return J({ code: '42501', message: 'new row violates row-level security policy for table "' + t + '"' }, 403);
      if (kaku && body0.p_mamoru === true && ex && String(ex.data.confirmed) !== 'false' && S.T.pay_companies.some((c) => c.account_id === dare && ((c.data.confirmed || {})[b.ym] || {})[b.employee_id] === true)) return J(false);
      S.log.push(dare + ' ' + k2); if (ex) Object.assign(ex, b); else rows.push(r); out.push(r);
    }
    if (kaku) return J(true);
    return /return=representation/.test(h.get('prefer') || '') ? kaesu(out, 201) : J(null, 201);
  };
  /** 券だけ 替える（合図は 出さない） */
  S.oku = (id) => { const s = S.ken(id); S.ls.set(KEN, JSON.stringify(s)); return s; };
  S.aizu = (event, session) => { for (const c of S.ch) c.f.forEach((f) => f({ data: { event, session } })); };
  /** 別の タブで 入った・出た */
  S.kae = (id) => S.aizu('SIGNED_IN', S.oku(id));
  S.deru = () => { S.ls.delete(KEN); S.ls.delete(BK); S.aizu('SIGNED_OUT', null); };
  S.gyou = (id) => JSON.stringify(Object.entries(S.T).filter(([t]) => t !== KEIYAKU).map(([t, r]) => [t, r.filter((x) => x.account_id === id)]));
  S.ken_su = (id) => S.T[KEIYAKU].filter((r) => r.account_id === id).length;
  /** その口の 返事を 放すまで 待たせる */
  S.tomeru = (k) => { let f; S.tomeRu[k] = new Promise((r) => { f = r; }); return () => { delete S.tomeRu[k]; f(); }; };
  S.tanmatsu = () => JSON.stringify([...S.ls].filter(([k]) => /^payslip_/.test(k)).sort());
  return S;
}

const Bari = /"eB\d|Bの従業員|B会社/;   /* B の 物が 混ざった */
const AITE = [];   /* 開いた 窓＝1本 終わる ごとに 閉じる */
const yomu = new Map();
const moto = (p) => { if (!yomu.has(p)) yomu.set(p, fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n')); return yomu.get(p); };
/** 給与を 1枚 開く（本物の script を 全部・向き先だけ 偽） */
async function hiraku(S, kw, o = {}) {
  const vc = new VirtualConsole(), t = { yomi: 0, S };
  vc.on('jsdomError', (e) => { if (/navigation/.test(e.message)) t.yomi++; else if (!/Not implemented/.test(e.message)) t.ochi = e.message; });
  const w = t.w = new JSDOM(HTML.replace(/<script[\s\S]*?<\/script>/g, ''), { runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc, url: 'https://rk.invalid/kyuyo/' }).window;
  AITE.push({ close() { t.shimeta = true; w.close(); } });
  Object.assign(w, { fetch: (...a) => S.fetch(...a).then((r) => (t.shimeta ? new Promise(() => {}) : r)), Headers, Response, Request, scrollTo() {}, confirm: () => true, alert() {} });
  w.WebSocket = class { constructor() { throw new Error('使わない'); } };
  Object.defineProperty(w, 'localStorage', { configurable: true, value: { getItem: (k) => (S.ls.has(k) ? S.ls.get(k) : null), key: (i) => [...S.ls.keys()][i] ?? null, get length() { return S.ls.size; },
    setItem: (k, v) => { if (o.tanaOtosu && /^payslip_tana/.test(k)) throw new Error('QuotaExceededError'); S.ls.set(k, String(v)); }, removeItem: (k) => { S.ls.delete(k); } } });
  w.BroadcastChannel = class {
    constructor(n) { this.name = n; this.f = []; this.w = w; S.ch.add(this); }
    addEventListener(_, f) { this.f.push(f); }
    removeEventListener() {}
    postMessage(d) { const j = JSON.stringify(d); for (const c of S.ch) if (c !== this && c.name === this.name) setTimeout(() => S.ch.has(c) && c.f.forEach((f) => f({ data: JSON.parse(j) })), 0); }
    close() { S.ch.delete(this); }
  };
  for (const m of HTML.matchAll(/<script src="([^"]+)"[^>]*><\/script>/g)) {
    const p = path.posix.join('kyuyo', m[1].split('?')[0]);
    if (/env-badge|\/(xlsx\.full|jspdf-|html2canvas-)/.test(p)) continue;
    if (/supa-config\.js$/.test(p)) { w.SUPA = { url: 'https://nise.invalid', key: 'sb_publishable_nise' }; continue; }
    let ji = moto(p);
    (kw || []).flatMap((k) => k.naka || [k]).filter((k) => k.f === p).forEach((k) => {
      if (ji.split(k.from).length !== 2) throw new Error('★壊す 所が 1つで ない★：' + k.from.slice(0, 60));
      ji = ji.replace(k.from, () => k.to);
    });
    const el = w.document.createElement('script'); el.textContent = ji; w.document.body.appendChild(el);
    if (/rakunally-login\.js$/.test(p)) { const mt = w.RakunallyLogin.mount; w.RakunallyLogin.mount = (q) => { t.onLogin = q.onLogin; return mt(q); }; }   /* 札の onLogin を 控える（動きは 変えない） */
  }
  const $ = t.$ = (i) => w.document.getElementById(i), q = t.q = (s) => w.document.querySelector(s);
  t.st = () => w.__PAYSLIP_TEST.state;
  t.mieru = (e) => { for (let x = e; x && x !== w.document; x = x.parentElement) if (w.getComputedStyle(x).display === 'none') return false; return !!e; };
  t.fuda = () => $('loginOv').classList.contains('open') && t.mieru($('loginOv'));
  t.maku = () => !!$('hito-maku');
  t.toast = () => ($('app-toast') || {}).textContent || '';
  t.obi = () => [$('save-alert'), $('save-status')].map((e) => (e && !e.hidden ? e.textContent : '')).join();
  t.kesu = () => { if ($('app-toast')) $('app-toast').textContent = ''; };
  t.mado = () => [...w.document.querySelectorAll('.ui-modal-ov button')].filter((b) => b.textContent === 'OK').pop();
  t.ok = async (ms = 0) => { const b = t.mado(); if (!b) return false; b.click(); await nemuru(ms); return true; };
  t.hairu = async (id, ms = 700) => { $('loginEmail').value = id.toLowerCase() + '@x.jp'; $('loginPass').value = 'aikotoba'; $('btnLogin').click(); await nemuru(ms); };
  t.scr = async (s) => { q(`.bn[data-scr="${s}"]`).click(); await nemuru(60); };
  t.sawaru = async (ms = 900) => { w.document.body.click(); await nemuru(ms); };
  t.tojiru = () => { for (const c of [...S.ch]) if (c.w === w) S.ch.delete(c); t.shimeta = true; w.close(); };
  await nemuru(o.ms == null ? 600 : o.ms); ok(!t.ochi, '前提：画面が 落ちた ' + t.ochi);
  return t;
}
const hirakiB = async (S, kw) => { S.oku('B'); const t = await hiraku(S, kw); eq([t.fuda(), t.maku(), t.st().employees.every((e) => /^eB/.test(e.id)) && t.st().employees.length > 0].join(), 'false,false,true', '前提：B で 開く'); return t; };
const eqJ = (a, b, m) => eq(JSON.stringify(a), JSON.stringify(b), m);
/** 幕だけが 見える */
const makuDake = (t, doko) => {
  ok(t.maku(), '★幕が 無い★ ' + doko); eq(t.yomi, 0, '★勝手に 読み直した★ ' + doko); eq(t.fuda(), false, '★札が 見える★ ' + doko);
  const soto = [...t.w.document.body.children].filter((e) => e.id !== 'hito-maku' && !/^(SCRIPT|STYLE)$/.test(e.tagName));
  eq(soto.filter((e) => t.mieru(e)).length, 0, '★幕の 下が 見える★ ' + doko); eq(soto.filter((e) => e.id !== 'app-toast' && !e.hasAttribute('inert')).length, 0, '★幕の 下が 押せる★ ' + doko);
};

/* ═══ 6つの 操作 … mae＝画面を 開く（押す 前）／osu＝釦（mado:true は 窓が 開く） ═══ */
const SOUSA = {
  確定: { mado: true, kura: {}, mae: (t) => t.scr('scr-input'), osu: (t) => t.q('[data-confirm-month]').click() },
  取り消し: { mado: true, kura: { kakutei: true, koukai: true }, mae: (t) => t.scr('scr-input'), osu: (t) => t.q('[data-undo-month]').click() },
  公開: { mado: true, kura: { kakutei: true }, mae: (t) => t.scr('scr-print'), osu: (t) => t.$('b-webpub').click() },
  源泉票: { mado: true, kura: { kakutei: true }, mae: async (t) => { await t.scr('scr-list'); t.q('[data-view="nen"]').click(); ok(await matsu(() => t.q('[data-ngensenweb]') && (t.st()._nenEmps || []).length), '前提：源泉票の 釦'); }, osu: (t) => t.q('[data-ngensenweb]').click() },
  賞与: { kura: {}, mae: async (t) => { await t.scr('scr-input'); const A = t.w.__PAYSLIP_TEST; t.st().employees.forEach((e) => { A.bonusEntry(e).amount = '100000'; }); t.q('.imode[data-imode="bonus"]').click(); ok(await matsu(() => { const b = t.q('[data-confirm-bonus]'); return b && !b.disabled; }), '前提：賞与の 釦 ' + (t.q('[data-confirm-bonus]') || {}).textContent); }, osu: (t) => t.q('[data-confirm-bonus]').click() },
  '1人の確定': { kura: {}, mae: async (t) => { await t.scr('scr-input'); if (!t.q('.econf')) { const b = t.w.document.createElement('input'); b.type = 'checkbox'; b.className = 'econf'; b.dataset.econf = '0'; t.$('input-list').appendChild(b); } }, osu: (t) => t.q('.econf').click() },
};
/** 確定の 印・月の 明細・公開の 紙＝その 人の 数 */
const kazu = (S, a) => ({ 印: Object.keys(S.T.pay_companies.find((r) => r.account_id === a).data.confirmed[YM] || {}).length, 明細: S.T.pay_payslips.filter((r) => r.account_id === a && r.ym === YM && r.data.kind === 'monthly' && r.data.confirmed).length,
  賞与: S.T.pay_payslips.filter((r) => r.account_id === a && r.data.kind === 'bonus').length, 紙: S.T.pay_meisai_docs.filter((r) => r.account_id === a).map((r) => r.kind[0] + ':' + r.data.person.name).sort().join() });

async function k1(na, kw) {
  const s = SOUSA[na], dame = [];
  for (const aizu of [true, false]) for (const itsu of s.mado ? ['窓の 前', '窓の 後'] : ['押す 前']) {
    const doko = na + '・合図' + (aizu ? '有' : '無') + '・' + itsu, S = kura(s.kura), t = await hirakiB(S, kw);
    await s.mae(t); await nemuru(800); t.kesu();
    if (itsu === '窓の 後') { s.osu(t); await nemuru(40); if (!t.mado()) { dame.push(doko + '＝前提：窓が 無い'); continue; } }
    const a = S.gyou('A'), b = S.gyou('B'); if (aizu) S.kae('A'); else S.oku('A'); await nemuru(aizu ? 40 : 0);
    if (itsu !== '窓の 後') { s.osu(t); await nemuru(40); }
    await t.ok(); await nemuru(1100);
    if (S.gyou('A') !== a) dame.push(doko + '＝★A の 行が 変わった★ ' + S.log.filter((x) => x[0] === 'A').join('・'));
    if (S.gyou('B') !== b) dame.push(doko + '＝★B の 行が 変わった★');
    if (/しました/.test(t.toast())) dame.push(doko + '＝★成功の 字★ ' + t.toast());
    try { makuDake(t, doko); } catch (e) { dame.push(e.message); }
    t.tojiru();
  }
  eq(dame.join('／'), '', '★書けた・黙った★');
}
/** B が 使った 端末（写しが 残る・ログアウト済み） */
async function bNoTanmatsu(o, kw) { const S = kura(o), t = await hirakiB(S, kw); await t.sawaru(); t.tojiru(); ok(/Bの従業員/.test(S.ls.get(PKEY) || ''), '前提：B の 写し'); S.ls.delete(KEN); S.ls.delete(BK); return S; }

const SHIKEN_MOTO = [
  ...Object.keys(SOUSA).map((na, i) => [`K1-${i + 1} ${na}×合図 有／無×窓の 前／後＝A も B も 行が 不変・幕・成功の 字 0`, (kw) => k1(na, kw)]),
  ['K1-7 番号が 同じ 従業員でも 前の 画面から A の 行を 消さない・変えない（人の 削除・リンクの 再発行・公開の 口を 1つずつ）', async (kw) => {
    const dame = [];   /* 1つずつ 新しい 画面で＝前の 口が 出した 幕に 助けられない */
    for (const [na, f, chokugo] of [['明細を 消す', (o) => o.deletePayslipsOf('eB1')], ['明細を 消す・確かめの 直後に A', (o) => o.deletePayslipsOf('eB1'), true], ['リンクを 止める', (o) => o.unpublishMeisai('eB1')], ['初回コードの 再発行', (o) => o.reissueMeisaiInit('tokX')], ['鍵を 消す', (o) => o.deleteMeisaiPubOf('eB1')],
      ['公開', (o) => o.publishMeisai([{ employeeId: 'eB2', name: 'Bの従業員2', ym: YM, kind: 'monthly', data: { person: { name: 'Bの従業員2' } } }]).then(() => ({ ok: true }), () => ({ ok: false }))]]) {
      const S = kura({ kakutei: true }), t = await hirakiB(S, kw);
      /* ★A の 明細は 下書き（confirmed:false）★＝確定の 守り（DAICHO-KIE）が 先に 止めると、持ち主の 名指しを 試せない */
      S.T.pay_payslips.push({ id: 'ps_x', account_id: 'A', ym: YM, employee_id: 'eB1', data: { kind: 'monthly', confirmed: false } }); S.T.pay_meisai_pub.push({ token: 'tokX', account_id: 'A', employee_id: 'eB1', init_code: 'x', pw_hash: 'h' });
      const a = S.gyou('A');
      /* ★直後★＝2回目の 人の 確かめ（会社の 行の 読み）が B と 返った 後・消しが 出る 前に A が 入る＝守るのは 消しの 行の 持ち主だけ */
      let kai = 0; if (chokugo) S.T.pay_payslips.filter((x) => x.employee_id === 'eB1').forEach((x) => { x.data.confirmed = false; });   /* B の 分も 下書き＝確定の 守りに 止められない */
      if (chokugo) S.mae = (k) => { if (k === 'GET pay_companies' && ++kai === 2) S.oku('A'); }; else S.oku('A');
      const r = await f(t.w.Store).catch((e) => ({ nage: e.message }));
      if (r.ok) dame.push(na + '＝★ok と 言った★'); if (r.nage) dame.push(na + '＝★投げた★ ' + r.nage); if (S.gyou('A') !== a) dame.push(na + '＝★A の 行★'); if (!t.maku()) dame.push(na + '＝★幕が 無い★'); if (chokugo && !S.yobi.includes('DELETE pay_payslips')) dame.push(na + '＝★前提：消しまで 届いて いない★'); t.tojiru();
    }
    eq(dame.join('／'), '', '★消えた・黙った★');
  }],
  ['K1-8 送りの 途中で ログアウト → 数秒 → A が 入る＝幕・A の 行 不変・足した 字', async (kw) => {
    const S = kura({ nin: 12 }), t = await hirakiB(S, kw); await t.scr('scr-input'); await nemuru(800); const a = S.gyou('A'); S.delay = { 'POST pay_payslips': 150 };
    t.q('[data-confirm-month]').click(); await nemuru(40); await t.ok(170); S.deru(); await nemuru(1500); const m = kazu(S, 'B'); ok(m.明細 > 0 && m.明細 < 12, '前提：途中で 切れた 明細 ' + m.明細); eq(t.maku(), false, '★ログアウトで 幕★'); eq(t.fuda(), true, '前提：札');
    S.kae('A'); await nemuru(300); makuDake(t, '落ちた 後'); eq(S.gyou('A'), a, '★A の 行★'); ok(t.$('hito-maku').textContent.includes(TOCHUU), '★足した 字★ ' + t.$('hito-maku').textContent);
  }],
  ['K2-1 B の 写し → 札で A → 利用権の 返りの 前に 公開・源泉票・確定・取り消し＝0行', async (kw) => {
    const dame = [];
    for (const [na, k] of [['公開', { kakutei: true }], ['源泉票', { kakutei: true }], ['確定', {}], ['取り消し', { kakutei: true, koukai: true }]]) {
      const S = await bNoTanmatsu(k, kw), t = await hiraku(S, kw), s = SOUSA[na]; eq(t.fuda(), true, '前提：札'); ok(/^eB/.test((t.st().employees[0] || {}).id), '前提：B の 写しが 出て いる');
      if (na === '源泉票') { t.st()._nenEmps = t.st().employees.slice(); t.st()._nenRecs = []; const b = t.w.document.createElement('button'); b.setAttribute('data-ngensenweb', '1'); t.$('scr-list').appendChild(b); } else await s.mae(t);
      const a = S.gyou('A'), b = S.gyou('B'), a0 = JSON.stringify(kazu(S, 'A')); S.delay = { ['GET ' + KEIYAKU]: 900 }; await t.hairu('A', 250); t.kesu(); eq(t.fuda(), false, '前提：札が 閉じた');
      const f = na === '源泉票' ? [...t.w.document.querySelectorAll('[data-ngensenweb]')].pop() : null; if (f) f.dispatchEvent(new t.w.MouseEvent('click', { bubbles: true })); else s.osu(t);
      await nemuru(40); await t.ok(400); if (S.gyou('A') !== a) dame.push(na + '＝★A の 行★ ' + S.log.filter((x) => x[0] === 'A').join('・')); if (/しました/.test(t.toast())) dame.push(na + '＝★成功の 字★ ' + t.toast());
      await nemuru(1300); if (Bari.test(S.gyou('A')) || JSON.stringify(kazu(S, 'A')) !== a0) dame.push(na + '＝★後から A の 行★ ' + JSON.stringify(kazu(S, 'A'))); if (S.gyou('B') !== b) dame.push(na + '＝★B の 行★'); eq(t.maku(), false, '★初めての 札で 幕★ ' + na); eq(t.st().employees.map((e) => e.id).join(), 'eA1', '★A の 画面★ ' + na); t.tojiru();
    }
    eq(dame.join('／'), '', '★書けた★');
  }],
  ['K2-2 誰も 決まらない 間に 開いた 窓 → A が 入る → OK＝0行・「画面が新しくなりました」', async (kw) => {
    const dame = [];
    for (const [na, k] of [['確定', {}], ['取り消し', { kakutei: true, koukai: true }], ['1人の 取り消し', { kakutei: true }]]) {
      const S = await bNoTanmatsu(k, kw), t = await hiraku(S, kw); await t.scr('scr-input'); if (SOUSA[na]) SOUSA[na].osu(t); else t.q('.econf').click(); await nemuru(40); ok(t.mado(), '前提：窓 ' + na);
      const a = JSON.stringify(kazu(S, 'A')); await t.hairu('A', 900); eq(t.st().employees.map((e) => e.id).join(), 'eA1', '前提：A の 画面'); t.kesu(); await t.ok(1100);
      if (JSON.stringify(kazu(S, 'A')) !== a || Bari.test(S.gyou('A'))) dame.push(na + '＝★A の 行★ ' + JSON.stringify(kazu(S, 'A'))); if (t.toast() !== ATARASHII) dame.push(na + '＝★字★ ' + t.toast()); t.tojiru();
    }
    eq(dame.join('／'), '', '★書けた★');
  }],
  ['K2-3 揃うまで 公開の 釦は 灰色・字は 今の 物 → 揃えば 押せる', async (kw) => {
    const S = await bNoTanmatsu({ kakutei: true }, kw), t = await hiraku(S, kw); await t.scr('scr-print'); eq([t.$('b-webpub').disabled, t.$('b-webpub').textContent].join(), 'true,Web明細で公開（読み込み中です）', '★誰も いない 間★');
    S.yobi.length = 0; const nage = await t.w.Store.publishMeisai([{ employeeId: 'eB1', name: 'x', ym: YM, kind: 'monthly', data: {} }]).then(() => 0, () => 1); eq([nage, S.yobi.length].join(), '1,0', '★倉庫の 口も 送らずに 投げる★');
    await t.hairu('A', 900); eq([t.$('b-webpub').disabled, t.$('b-webpub').textContent].join(), 'false,Web明細で公開', '★揃った 後★');
  }],
  ['K3-1 幕の 後に B の 保存が 返る・押す・beforeunload・hidden＝A の 写し・印・控え・棚が 不変・容量の 字 0', async (kw) => {
    const S = kura({ kakutei: true, koukai: true }), t = await hirakiB(S, kw); await t.scr('scr-input'); await nemuru(800);
    const h1 = S.tomeru('PATCH pay_companies'), h2 = S.tomeru('POST pay_payslips'); t.q('[data-undo-month]').click(); await nemuru(40); await t.ok(300);   /* 会社の 保存も 明細も まだ 返らない */
    S.kae('A'); await nemuru(50); makuDake(t, '保存中'); const u = await hiraku(S, kw); await u.sawaru(); u.tojiru(); ok(/Aの従業員/.test(S.ls.get(PKEY) || ''), '前提：A の 写し');
    S.ls.set(HZKEY, JSON.stringify({ '2026-10|eA1': 'ochi' })); const l = S.tanmatsu();
    h1(); h2(); await nemuru(700); eq(S.tanmatsu(), l, '★保存が 返った 後★');
    const youryou = (doko) => ok(!/空き容量/.test(t.obi()), '★容量の 字★ ' + doko);
    await t.sawaru(0); youryou('押した'); await nemuru(900); eq(S.tanmatsu(), l, '★押した 後★'); t.w.dispatchEvent(new t.w.Event('beforeunload')); youryou('beforeunload'); eq(S.tanmatsu(), l, '★beforeunload★');
    t.w.__PAYSLIP_TEST.persistSaveDebounced(); Object.defineProperty(t.w.document, 'visibilityState', { configurable: true, value: 'hidden' }); t.w.document.dispatchEvent(new t.w.Event('visibilitychange')); t.w.dispatchEvent(new t.w.Event('pagehide')); await nemuru(700); eq(S.tanmatsu(), l, '★hidden★');
    await t.w.PayslipReloadCloud(); await nemuru(100); eq(S.tanmatsu(), l, '★読み直し★'); eq(t.st().employees[0].id, 'eB1', '★A の 中身が 入った★'); ok(!/空き容量/.test(t.obi()), '★容量の 字★');
  }],
  ['K3-2 棚に 書けない 端末で A が 入る＝今と 同じ（使える・B の 写しは 残る・幕 0）', async (kw) => {
    const S = await bNoTanmatsu({}, kw); S.oku('A'); const t = await hiraku(S, kw, { tanaOtosu: true }), l = S.ls.get(PKEY); eq(t.st().employees.map((e) => e.id).join(), 'eA1', '★A の 画面★');
    t.st().company.furiAccount = '7654321'; await t.sawaru(1100); eq(S.T.pay_companies[0].data.company.furiAccount, '7654321', '★A の 保存★'); eq(S.ls.get(PKEY), l, '★B の 写し★'); eq(t.maku(), false, '★幕★');
  }],
  ['K3-3 古い 版の B が 写しを 書き戻す → A が 打つ＝A に 戻る・容量の 字 0・幕 0', async (kw) => {
    const S = await bNoTanmatsu({}, kw), l = S.ls.get(PKEY); S.oku('A'); const t = await hiraku(S, kw); S.ls.set(PKEY, l); await t.sawaru(1100);
    ok(/Aの従業員/.test(S.ls.get(PKEY)) && !/Bの従業員/.test(S.ls.get(PKEY)), '★A に 戻らない★'); ok(!/空き容量/.test(t.obi()), '★容量の 字★'); eq(t.maku(), false, '★幕★');
  }],
  ['K4-0 B の まま＝6つとも 今と 同じ 行・字（持ち主は B・A は 不変）', async (kw) => {
    const SEI = {   /* 手書きの 正解 */
      確定: [{ 印: 2, 明細: 2, 賞与: 0, 紙: 'm:Bの従業員1,m:Bの従業員2' }, '今月を確定しました（従業員のWeb明細に公開）'],
      取り消し: [{ 印: 0, 明細: 0, 賞与: 0, 紙: '' }, 'この月の確定を取り消しました（Web明細から 2件 下げました）'],
      公開: [{ 印: 2, 明細: 2, 賞与: 0, 紙: 'm:Bの従業員1,m:Bの従業員2' }, '2名の給与明細をWeb公開しました'],
      源泉票: [{ 印: 2, 明細: 2, 賞与: 0, 紙: 'g:Bの従業員1,g:Bの従業員2' }, '2名の源泉徴収票をWeb交付しました'],
      賞与: [{ 印: 0, 明細: 0, 賞与: 2, 紙: 'b:Bの従業員1,b:Bの従業員2' }, '賞与を確定しました（年調・台帳に反映・従業員のWeb明細に公開）'],
      '1人の確定': [{ 印: 1, 明細: 1, 賞与: 0, 紙: '' }, ''],
    };
    for (const [na, s] of Object.entries(SOUSA)) {
      const S = kura(s.kura), t = await hirakiB(S, kw), a = S.gyou('A'); await s.mae(t); t.kesu(); s.osu(t); await nemuru(40); eq(await t.ok(), !!s.mado, '前提：窓 ' + na); await nemuru(1300);
      eqJ(kazu(S, 'B'), SEI[na][0], '★B の 行★ ' + na); eq(t.toast(), SEI[na][1], '★字★ ' + na); eq(S.gyou('A'), a, '★A の 行★ ' + na); eq(t.maku(), false, '★幕★ ' + na); t.tojiru();
    }
  }],
  ['K4-1 同じ 人の 入り直し・券の 更新＝幕 0・読み直し 0・その後の 公開が 通る', async (kw) => {
    const S = kura({ kakutei: true }), t = await hirakiB(S, kw); S.aizu('TOKEN_REFRESHED', S.oku('B')); await nemuru(50); eq([t.maku(), t.fuda()].join(), 'false,false', '★更新★');
    S.deru(); await nemuru(50); eq([t.maku(), t.fuda()].join(), 'false,true', '★ログアウト＝札★'); await t.hairu('B', 900); eq([t.maku(), t.fuda(), t.yomi].join(), 'false,false,0', '★入り直し★');
    await t.scr('scr-print'); t.$('b-webpub').click(); await nemuru(40); await t.ok(500); eq(kazu(S, 'B').紙, 'm:Bの従業員1,m:Bの従業員2', '★公開★');
  }],
  ['K4-2 getUser だけ 網落ち（開く 時・押す 時）＝幕 0・「別の メール」と 言わない・行 不変', async (kw) => {
    const S = kura({ kakutei: true, koukai: true }); S.oku('B'); S.userOchi = true; const t = await hiraku(S, kw, { ms: 900 }); eq([t.maku(), t.fuda()].join(), 'false,false', '★開く 時★'); await t.scr('scr-print'); ok(t.$('b-webpub').disabled, '★つながらない 間の 公開★');
    S.userOchi = false; const u = await hirakiB(S, kw); await u.scr('scr-input'); await nemuru(800); S.userOchi = true; const b = S.gyou('B'); u.q('.econf').click(); await nemuru(40); await u.ok(1200); eq(u.maku(), false, '★押す 時★'); eq(S.gyou('B'), b, '★行★');
  }],
  ['K4-3 公開の 無い 月の 取り消し＝今の 字', async (kw) => {
    const S = kura({ kakutei: true }), t = await hirakiB(S, kw); await t.scr('scr-input'); t.q('[data-undo-month]').click(); await nemuru(40); await t.ok(1300); eq(t.toast(), 'この月の確定を取り消しました（Web明細に この月は ありませんでした）', '★字★'); eq(t.maku(), false, '★幕★'); eq(kazu(S, 'B').明細, 0, '★明細★');
  }],
  ['K4-4 0行＋今の 人が 取れない＝失敗の 字・幕 0', async (kw) => {
    const S = kura({ kakutei: true }), t = await hirakiB(S, kw); await t.scr('scr-input'); await nemuru(800); S.delay = { 'DELETE pay_meisai_docs': 700 }; S.mae = (k) => { if (k === 'DELETE pay_meisai_docs') S.userOchi = true; };
    t.q('[data-undo-month]').click(); await nemuru(40); await t.ok(1600); ok(/^下書きに戻しました。Web明細からは 下げられていません（/.test(t.toast()), '★字★ ' + t.toast()); eq(t.maku(), false, '★幕★');
  }],
  ['K4-5 送り中に 幕（確定・取り消し・公開・源泉票）＝足した 字／送って いない 時は 足さない', async (kw) => {
    for (const [na, k] of [['確定', 'POST pay_payslips'], ['取り消し', 'DELETE pay_meisai_docs'], ['公開', 'POST pay_meisai_docs'], ['源泉票', 'POST pay_meisai_docs']]) {
      const s = SOUSA[na], S = kura(s.kura), t = await hirakiB(S, kw); await s.mae(t); S.delay = { [k]: 600 }; s.osu(t); await nemuru(40); await t.ok(250); S.kae('A'); await nemuru(50); makuDake(t, na); eq(t.$('hito-maku').textContent, MAKU + TOCHUU + '開き直す', '★字★ ' + na); await nemuru(900); ok(!/しました/.test(t.toast()), '★後から 成功の 字★ ' + na + t.toast()); t.tojiru();
    }
    const S = kura(), t = await hirakiB(S, kw); S.kae('A'); await nemuru(50); makuDake(t, '何も 送って いない'); const m = t.$('hito-maku'); eq(m.textContent, MAKU + '開き直す', '★幕の 字★'); ok(+m.style.zIndex > 9999, '★重なり★'); eq(m.style.position, 'fixed', '★覆い★'); t.$('hito-hiraku').click(); eq(t.yomi, 1, '★［開き直す］★');
  }],
  ['K4-6 リンクを 作る・読むが 倉庫で 落ちた＝倉庫の 訳を 今の 失敗の 字で・紙 0', async (kw) => {
    for (const k of ['POST pay_meisai_pub', 'GET pay_meisai_pub']) {
      const S = kura({ kakutei: true }), t = await hirakiB(S, kw); await t.scr('scr-print'); S.ochi = { [k]: 'くらの訳' }; t.$('b-webpub').click(); await nemuru(40); await t.ok(500);
      eq(t.toast(), 'Web明細を公開できませんでした（くらの訳）。もう一度 押してください。', '★字★ ' + k); eq([kazu(S, 'B').紙, S.T.pay_meisai_pub.length].join('|'), '|1', '★行★ ' + k); eq(t.maku(), false, '★幕★'); t.tojiru();
    }
  }],
  ['K4-7 合図が 届かず 利用権を 足す 所で 人違い＝足さない・幕・停止の 札 0', async (kw) => {
    const S = kura(); S.T[KEIYAKU] = []; S.delay = { ['GET ' + KEIYAKU]: 500 }; S.oku('B'); const t = await hiraku(S, kw, { ms: 350 }); eq(t.maku(), false, '前提：関所の 前'); S.oku('A'); await nemuru(1300);
    eq(S.T[KEIYAKU].length, 0, '★利用権★'); makuDake(t, '関所'); ok(!t.$('auth-lock-out'), '★停止の 札★');
  }],
  ['K4-8 会社の 設定の 読みが 幕の 後に 返る＝A の 会社名を 入れない', async (kw) => {
    const S = kura(), t = await hirakiB(S, kw); S.delay = { 'GET pay_org': 300 }; const s = S.oku('A'), p = t.w.PayslipSyncOrg(); await nemuru(100); S.aizu('SIGNED_IN', s); await p; makuDake(t, '会社'); eq(t.st().company.name + t.st().company.addr, 'B会社B県', '★会社名★');
  }],
  ['K4-9 合図が 届かず 読み直しで 人違い＝幕・A の 中身を 入れない・B の 写しを 棚へ 移さない・口は B の まま', async (kw) => {
    const S = kura(), t = await hirakiB(S, kw); await t.sawaru(); const l = S.tanmatsu(); S.oku('A'); await t.w.PayslipReloadCloud(); await nemuru(50); makuDake(t, '読み直し');
    eq(t.st().employees.map((e) => e.id).join(), 'eB1,eB2', '★中身★'); eq(S.tanmatsu(), l, '★端末★'); eq(t.w.Store.kakuKuchi(), 'B', '★口★');
  }],
  ['K5-1 幕の 後 B に 戻る・3人目・出る＝幕の まま・釦も 効かない', async (kw) => {
    const S = kura({ kakutei: true }), t = await hirakiB(S, kw); await t.scr('scr-print'); await nemuru(800); S.kae('A'); await nemuru(40); makuDake(t, 'A'); S.kae('B'); await nemuru(40); makuDake(t, 'B に 戻る');
    const b = S.gyou('B'); t.$('b-webpub').disabled = false; t.$('b-webpub').click(); await nemuru(40); await t.ok(500); eq(S.gyou('B'), b, '★幕の 下の 公開★'); S.kae('C'); await nemuru(40); makuDake(t, '3人目'); S.deru(); await nemuru(40); makuDake(t, '出る');
  }],
  ['K5-2 札から 別の 人・読めない 人＝読み直し 1回・前の 写しを 書かない／A で 開き直せば A だけ', async (kw) => {
    for (const na of ['別の 人', '読めない']) {
      const S = kura(), t = await hirakiB(S, kw); await t.sawaru(); S.deru(); await nemuru(50); eq(t.fuda(), true, '前提：札'); if (na === '別の 人') await t.hairu('A', 400); else { S.oku('A'); t.onLogin(null); await nemuru(300); } eq(t.yomi, 1, '★読み直し★ ' + na);
      S.ls.set(PKEY, '"A"'); const l = S.tanmatsu(); t.w.dispatchEvent(new t.w.Event('beforeunload')); await t.sawaru(); eq(S.tanmatsu(), l, '★端末★ ' + na); t.tojiru();
      S.ls.delete(PKEY); const a = await hiraku(S, kw); eq([a.maku(), a.fuda(), a.st().employees.map((e) => e.id).join(), a.st().company.name].join(), 'false,false,eA1,A会社', '★A で 開く★ ' + na); a.tojiru();
    }
  }],
];
/* 1本 終わる ごとに 窓を 閉じる（メモリ） */
const SHIKEN = SHIKEN_MOTO.map(([na, fn]) => [na, async (kw) => { try { await fn(kw); } finally { AITE.splice(0).forEach((w) => w.close()); } }]);

const st = 'kyuyo/js/store.js', ap = 'kyuyo/js/app.js', au = 'kyuyo/js/auth.js';
const KOWASHI = [
  { ate: 'K2-1', na: '1 利用権の 読みより 前に 決める', f: au, from: 'if(Store.hitoKimeru && !Store.hitoKimeru(id)) return;', to: '' },
  { ate: 'K4-9', na: '1 読み込みの 口でも 決める・違えば 幕', naka: [{ f: ap, from: '_yondaUid=u; if(Store.hitoKimeru) Store.hitoKimeru(u); }', to: '_yondaUid=u; }' }, { f: ap, from: 'if(window.Store&&Store.hitoKimeru && !Store.hitoKimeru(uid)) return;', to: '' }] },
  { ate: 'K2-1', na: '2 揃うまで 止める', f: ap, from: 'var h=Store.hito(); return makuNaka()', to: 'return false; var h=Store.hito(); return makuNaka()' },
  { ate: 'K2-3', na: '2 誰も 決まらない 間も 公開を 止める', f: ap, from: ': !!kibishii);', to: ': false);' },
  { ate: 'K2-2', na: '2 窓を 開いた 時の 口と 比べる', f: ap, from: 'if(kuchiIma()===mae) return false;', to: 'return false;' },
  { ate: 'K5-1', na: '3 合図で 幕', f: au, from: 'if(h && id && id!==h){ Store.hitoMaku(); return; }', to: '' },
  { ate: 'K5-1', na: '3 下を 隠す', f: ap, from: 'display:none!important', to: '' },
  { ate: 'K5-1', na: '3 下は inert', f: ap, from: "x.setAttribute('inert','');", to: '' },
  { ate: 'K5-1', na: '3 幕の 後は 揃わない 扱い', f: ap, from: 'return makuNaka() || (h ?', to: 'return (h ?', naka: [{ f: ap, from: 'return makuNaka() || (h ?', to: 'return (h ?' }, { f: st, from: '_kakuKuchi === _hito && !_hitoKawatta);', to: '_kakuKuchi === _hito);' }] },
  { ate: 'K4-5', na: '3 送り中なら 足す 字', f: ap, from: '(_okuriChu>0||_okuriOchita)', to: '(_okuriOchita)' },
  { ate: 'K1-8', na: '3 送りが 落ちた 後も 足す 字', f: ap, from: '(_okuriChu>0||_okuriOchita)', to: '(_okuriChu>0)' },
  { ate: 'K4-5', na: '3 幕の 後に 成功の 札を 出さない', f: ap, from: 'function toast(msg){ if(makuNaka()) return; ', to: 'function toast(msg){ ' },
  { ate: 'K3-1', na: '4 写しを 書かない', f: ap, from: 'if(makuNaka()) return null;   /* ★幕の 後は 端末に', to: '/* ★幕の 後は 端末に' },
  { ate: 'K3-1', na: '4 同期の 印を 書かない', f: ap, from: 'if(makuNaka()) return null;   /* ★幕の 後は 書かない', to: '/* ★幕の 後は 書かない' },
  { ate: 'K3-1', na: '4 取り消しの 控えを 書かない', f: ap, from: 'function _hazushiKaku(){ if(makuNaka()) return; ', to: 'function _hazushiKaku(){ ' },
  { ate: 'K3-1', na: '4 棚・中身を 入れ替えない', naka: [{ f: ap, from: 'if(makuNaka()) return true; ', to: '' }, { f: ap, from: 'if(window.Store&&Store.hitoKimeru && !Store.hitoKimeru(uid)) return;', to: '' }, { f: ap, from: 'if(makuNaka()) return false;   /* ★幕の 後は 棚', to: '/* ★幕の 後は 棚' }, { f: ap, from: 'function _tanaKaraModosu(uid){\n    if(makuNaka()) return;', to: 'function _tanaKaraModosu(uid){' }] },
  { ate: 'K3-1', na: '4 保存を 止めた 時 容量の 字を 出さない', f: ap, from: 'if(lsOk===false) setS(', to: 'if(!lsOk) setS(' },
  { ate: 'K3-1', na: '4 印を 止めた 時も 容量の 字を 出さない', f: ap, from: '_inKakenai=(_saveSyncMeta()===false);', to: '_inKakenai=!_saveSyncMeta();' },
  { ate: 'K5-2', na: '5 違う・読めない 人は 読み直す', f: au, from: 'if(h && id!==h){ Store.hitoTomeru(); location.reload(); return; }', to: '' },
  { ate: 'K5-2', na: '5 読み直す 前に 止めを 立てる', f: au, from: 'Store.hitoTomeru(); location.reload();', to: 'location.reload();' },
  { ate: 'K1-3', na: '6 公開の 行に 持ち主を 名指す', f: st, from: '_nushi = _kuchiKanri ? { account_id:_hito } : {}', to: '_nushi = {}' },
  { ate: 'K1-2', na: '6 取り消しは この 頁の 人の 行だけ', f: st, from: "_hitoDake(sb.from('pay_meisai_docs').delete().eq('ym', ym))", to: "(sb.from('pay_meisai_docs').delete().eq('ym', ym))" },
  { ate: 'K1-7', na: '6 明細の 消しも', f: st, from: "_hitoDake(sb.from('pay_payslips').delete().eq('employee_id', employeeId).eq('data->>confirmed','false'))", to: "(sb.from('pay_payslips').delete().eq('employee_id', employeeId).eq('data->>confirmed','false'))" },
  { ate: 'K1-7', na: '6 リンクの 止めも', f: st, from: "return _hitoDake(sb.from('pay_meisai_pub').update({ init_code:null", to: "return ((q)=>q)(sb.from('pay_meisai_pub').update({ init_code:null" },
  { ate: 'K1-7', na: '6 再発行も', f: st, from: "return _hitoDake(sb.from('pay_meisai_pub').update({ init_code:code", to: "return ((q)=>q)(sb.from('pay_meisai_pub').update({ init_code:code" },
  { ate: 'K1-7', na: '6 鍵の 消しも', f: st, from: "return _hitoDake(sb.from('pay_meisai_pub').delete()", to: "return ((q)=>q)(sb.from('pay_meisai_pub').delete()" },
  { ate: 'K4-4', na: '6 0行なら 今の 人を 引き直す', f: st, from: "return _n.n ? _n : _hitoKakunin().then(function(){ return _n; });   /* ★0行", to: 'return _n;   /* ★0行' },
  { ate: 'K1-7', na: '6 壁に 断られたら 引き直して 幕', f: st, from: "if(er.code !== '42501') throw e;", to: 'throw e;', },
  { ate: 'K1-6', na: '6 明細・会社の 保存で 人違いなら 幕', f: st, from: 'function _hitoMiru(uid){ if(_hito', to: 'function _hitoMiru(uid){ if(false && _hito' },
  { ate: 'K4-7', na: '6 人違いでは 利用権を 足さない', naka: [{ f: st, from: 'if(_hito && uid !== _hito){ Store.hitoMaku(); return { hito:true }; }', to: '' }] },
  { ate: 'K4-7', na: '6 停止の 札を 出さない', f: au, from: 'if((gate && gate.hito) || kawatta()) return;', to: '' },
  { ate: 'K2-3', na: '6 揃わない 時は 送らずに 投げる', f: st, from: 'if(!_soroi()) return Promise.reject(_soroeErr());', to: '' },
  { ate: 'K4-6', na: '7 リンクを 作る 失敗を 捨てない', f: st, from: "if(ir.error) return _ochi(ir.error, 'Web明細の リンクを 作れません');", to: '' },
  { ate: 'K4-6', na: '7 リンクの 読めないを 捨てない', f: st, from: "if(r.error) throw new Error(r.error.message||'Web明細の リンクを 読めません');", to: '' },
  { ate: 'K4-8', na: '8 幕の 後に 返った 会社を 入れない', f: ap, from: "if(makuNaka()) return { ok:false, reason:'別の 人に 替わった' };", to: '' },
];
/** --dake の 時は 壊しも その 名の 物だけ */
const dake = (process.argv.find((x) => x.startsWith('--dake=')) || '').slice(7);
if (dake && process.argv.includes('--self-test')) await yaru(SHIKEN, KOWASHI.filter((k) => k.ate === dake));
if (dake) { const aka = await hashiru(SHIKEN, null, dake); process.exit(aka.length ? 1 : 0); }
await yaru(SHIKEN, KOWASHI);
