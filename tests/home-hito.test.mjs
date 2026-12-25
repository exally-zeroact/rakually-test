/* home-hito.test.mjs — ★ホームを 開いたまま 別の 人が 入ったら、前の 画面から 書かせない★（2026-12-25 件HOME-HITO）
 *  前は 札の タブを 2枚 開いて 片方で B・もう片方で A に 入ると、B の ホームの［保存］で A の 会社情報が B の 字に なった（会社は 今の 人の id で 送る＝壁では 止まらない）。
 *  本物の index.html・auth.js・hub.js・suite-data.js・ログインの 札・supabase-js を、人ごとの 壁つきの 偽の 倉庫で 動かす。★正解＝表ごとの 行の 持ち主と 中身（手書き）★
 *   node tests/home-hito.test.mjs              … 今の 作りで 全部 緑
 *   node tests/home-hito.test.mjs --self-test  … 直しを 1つずつ 外すと 赤に なるか */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM, VirtualConsole } from 'jsdom';
import { nemuru, eq, ok, yaru } from '../seikyu/tests/fixtures/nyukin-souko.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const HTML = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const MAKU = '別の メールで ログイン されました。開き直すと 保存していない 字は 消えます。';
const YOMENAI = 'ログインの情報を読めませんでした。もう一度ログインしてください。';
const KEN = 'sb-nise-auth-token';
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const sub = (t) => { try { return JSON.parse(Buffer.from(t.split('.')[1], 'base64url')).sub; } catch { return null; } };

/* ═══ 偽の 倉庫（人は A・B・C・利用権の 行は 初めは B だけ） ═══ */
function kura() {
  const S = { log: [], ch: new Set(), ls: new Map(), n: 0, delay: {}, bc: true, userOchi: false, idNashi: false };
  const kaisha = (id, na) => ({ account_id: id, data: { yago: na + '会社', addr: na + '県', tel: '0' + na, businesses: [na + '業'], bank: na + '銀行' } });
  S.T = {
    pay_org: [kaisha('A', 'エー'), kaisha('B', 'ビー')],
    pay_partners: [{ id: 'pA', account_id: 'A', sort: 0, data: { name: 'エー客' }, deleted_at: null }, { id: 'pB', account_id: 'B', sort: 0, data: { name: 'ビー客' }, deleted_at: null }],
    pay_employees: [{ id: 'eA', account_id: 'A', sort: 0, data: { name: 'エー人' } }, { id: 'eB', account_id: 'B', sort: 0, data: { name: 'ビー人' } }],
    pay_companies: [], exally_entitlements: [{ account_id: 'B', app: 'suite', plan: 'trial' }],
  };
  const user = (id) => (S.idNashi ? { email: 'dare@x.jp' } : { id, aud: 'authenticated', role: 'authenticated', email: id.toLowerCase() + '@x.jp', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' });
  S.ken = (id) => {
    const ima = Math.floor(Date.now() / 1000), n = ++S.n;
    return { access_token: b64({ alg: 'HS256', typ: 'JWT' }) + '.' + b64({ sub: id, exp: ima + 3600, iat: ima, n, role: 'authenticated' }) + '.c2ln',
      refresh_token: 'r' + id + n, token_type: 'bearer', expires_in: 3600, expires_at: ima + 3600, user: user(id) };
  };
  const J = (o, s = 200, h = {}) => new Response(s === 204 ? null : JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json', ...h } });
  S.fetch = async (i, init) => {
    const u = new URL(String(i.url || i)), m = ((init && init.method) || 'GET').toUpperCase(), h = new Headers((init && init.headers) || {});
    const dare = sub((h.get('authorization') || '').replace(/^Bearer /, '')), body = init && typeof init.body === 'string' ? JSON.parse(init.body) : null;
    if (u.pathname === '/auth/v1/user') { if (S.userOchi) throw new TypeError('Failed to fetch'); return dare ? J(user(dare)) : J({ message: 'no' }, 401); }
    if (u.pathname === '/auth/v1/token') return J(S.ken(body.email ? body.email[0].toUpperCase() : body.refresh_token[1]));
    if (u.pathname === '/auth/v1/logout') return J(null, 204);
    const t = u.pathname.split('/').pop(), rows = S.T[t];
    if (!rows) throw new Error('★知らない 表★ ' + u.pathname);
    if (S.delay[t]) await nemuru(S.delay[t]);
    const flt = (r) => [...u.searchParams].every(([k, v]) => ['select', 'order', 'offset', 'limit', 'on_conflict', 'columns'].includes(k) || (v === 'is.null' ? r[k] == null : v.startsWith('eq.') ? String(r[k]) === v.slice(3) : true));
    const mine = rows.filter((r) => r.account_id === dare && flt(r));
    if (m === 'GET') {
      if (/vnd\.pgrst\.object/.test(h.get('accept') || '')) return mine[0] ? J(mine[0]) : J({ code: 'PGRST116', details: 'The result contains 0 rows', message: 'no' }, 406);
      return J(mine, 200, { 'content-range': `0-${mine.length}/${mine.length}` });
    }
    if (m === 'PATCH') { mine.forEach((r) => Object.assign(r, body)); if (mine.length) S.log.push(dare + ' PATCH ' + t); return J(mine); }
    const b = Array.isArray(body) ? body[0] : body;
    const ex = rows.find((r) => (t === 'pay_org' ? r.account_id === b.account_id : b.id != null && r.id === b.id));
    if (b.account_id !== dare || (ex && ex.account_id !== dare)) return J({ code: '42501', message: 'new row violates row-level security policy for table "' + t + '"' }, 403);
    S.log.push(dare + ' POST ' + t); if (ex) Object.assign(ex, b); else rows.push(b);
    return J([], 201);
  };
  /** 券だけ 替える（合図は 出さない） */
  S.oku = (id) => { const s = S.ken(id); S.ls.set(KEN, JSON.stringify(s)); return s; };
  S.aizu = (event, session) => { for (const c of S.ch) c.f.forEach((f) => f({ data: { event, session } })); };
  /** 別の タブで 入った・出た */
  S.kae = (id) => S.aizu('SIGNED_IN', S.oku(id));
  S.deru = () => { S.ls.delete(KEN); S.aizu('SIGNED_OUT', null); };
  /** その 人の 行の 全部（利用権の ほか） */
  S.gyou = (id) => JSON.stringify(Object.entries(S.T).filter(([t]) => t !== 'exally_entitlements').map(([t, r]) => [t, r.filter((x) => x.account_id === id)]));
  S.ken_su = (id) => S.T.exally_entitlements.filter((r) => r.account_id === id).length;
  S.tomeru = (id) => { S.T.exally_entitlements = [{ account_id: id, app: 'suite', plan: 'stopped' }]; };
  return S;
}

const AITE = [];   /* 開いた 窓＝1本 終わる ごとに 閉じる */
/** ホームを 1枚 開く（本物の script を 全部・向き先だけ 偽） */
async function hiraku(S, kw, o = {}) {
  const vc = new VirtualConsole(), t = { yomi: 0, S };
  vc.on('jsdomError', (e) => { if (/navigation/.test(e.message)) t.yomi++; else if (!/Not implemented/.test(e.message)) t.ochi = e.message; });
  const w = t.w = new JSDOM(HTML.replace(/<script[\s\S]*?<\/script>/g, ''), { runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc, url: 'https://rk.invalid/' + (o.url || '') }).window;
  AITE.push(w);
  Object.assign(w, { fetch: S.fetch, Headers, Response, Request, scrollTo() {}, confirm: () => true });
  w.WebSocket = class { constructor() { throw new Error('使わない'); } };
  Object.defineProperty(w, 'localStorage', { configurable: true, value: { getItem: (k) => (S.ls.has(k) ? S.ls.get(k) : null), key: (i) => [...S.ls.keys()][i] ?? null, get length() { return S.ls.size; },
    setItem: (k, v) => { S.ls.set(k, String(v)); }, removeItem: (k) => { S.ls.delete(k); } } });
  w.BroadcastChannel = class {
    constructor(n) { this.name = n; this.f = []; S.ch.add(this); }
    addEventListener(_, f) { this.f.push(f); }
    removeEventListener() {}
    postMessage(d) { if (!S.bc) return; const j = JSON.stringify(d); for (const c of S.ch) if (c !== this && c.name === this.name) setTimeout(() => c.f.forEach((f) => f({ data: JSON.parse(j) })), 0); }
    close() { S.ch.delete(this); }
  };
  for (const m of HTML.matchAll(/<script src="([^"]+)"[^>]*><\/script>/g)) {
    const src = m[1].split('?')[0];
    if (/env-badge\.js$/.test(src)) continue;
    if (/supa-config\.js$/.test(src)) { w.SUPA = { url: 'https://nise.invalid', key: 'sb_publishable_nise' }; continue; }
    let ji = fs.readFileSync(path.join(ROOT, src), 'utf8').replace(/\r\n/g, '\n');
    (kw || []).filter((k) => k.f === src).forEach((k) => {
      if (ji.split(k.from).length !== 2) throw new Error('★壊す 所が 1つで ない★：' + k.from.slice(0, 60));
      ji = ji.replace(k.from, () => k.to);
    });
    const el = w.document.createElement('script'); el.textContent = ji; w.document.body.appendChild(el);
    /* 札の onLogin を 控える（人を 渡さない 道を 試す 為・動きは 変えない） */
    if (/rakunally-login\.js$/.test(src)) { const moto = w.RakunallyLogin.mount; w.RakunallyLogin.mount = (p) => { t.onLogin = p.onLogin; return moto(p); }; }
  }
  const $ = t.$ = (i) => w.document.getElementById(i);
  t.fuda = () => $('loginOv').classList.contains('open');
  t.naka = () => !$('app').hidden;
  t.maku = () => !!$('hito-maku');
  t.hairu = async (id) => { $('loginEmail').value = id.toLowerCase() + '@x.jp'; $('loginPass').value = 'aikotoba'; $('btnLogin').click(); await nemuru(350); };
  t.osu = async (id, ms = 90) => { $(id).click(); await nemuru(ms); };
  t.ji = () => [w.document.body.textContent, ...[...w.document.querySelectorAll('input,select')].map((e) => e.value)].join('\n');
  await nemuru(o.ms == null ? 350 : o.ms); ok(!t.ochi, '前提：画面が 落ちた ' + t.ochi);
  return t;
}
/** 読み直した 後＝前の 窓を 閉じて 同じ 倉庫・同じ 券で もう1枚 */
const hirakinaosu = (t, kw) => { t.S.ch.clear(); return hiraku(t.S, kw); };
const makuDake = (t, doko) => {
  ok(t.maku(), '★幕が 無い★ ' + doko); eq(t.naka(), false, '★中身が 見える★ ' + doko); eq(t.fuda(), false, '★札が 見える★ ' + doko); eq(t.yomi, 0, '★勝手に 読み直した★ ' + doko);
};
/* メールの 再設定の リンク（券つき）。★PWRESET-HITO から 札は この 券で 開いた タブだけに 出る★＝?pwreset=1 だけでは 出ない */
const rinku = (k) => `?pwreset=1#access_token=${k.access_token}&expires_in=3600&expires_at=${k.expires_at}&refresh_token=${k.refresh_token}&token_type=bearer&type=recovery`;
const hiraita = (t, doko) => { eq(t.naka(), true, doko + '：中身'); eq(t.fuda(), false, doko + '：札'); eq(t.maku(), false, doko + '：幕'); };

/** 会社・事業・人・取引先の 保存／足す／削除を 全部 押す＝どちらの 行も 変わらない */
async function zenbuOsu(t, mae) {
  const { $, w, S } = t, dame = [];   /* 1つ目で 止めず 全部 押して まとめて 言う */
  const onaji = (na) => {
    const i = ima(S); if (i.A !== mae.A) dame.push(na + '＝A の 行が 変わった'); if (i.B !== mae.B) dame.push(na + '＝B の 行が 変わった'); mae = i;
    if (['org-msg', 'org-biz-msg', 'emp-edit-msg', 'pt-edit-msg', 'toast'].some((x) => $(x).textContent.includes('保存しました'))) dame.push(na + '＝「保存しました」');
    ['org-msg', 'org-biz-msg', 'emp-edit-msg', 'pt-edit-msg', 'toast'].forEach((x) => { $(x).textContent = ''; });
  };
  $('org-yago').value = 'ビーの字'; await t.osu('org-save'); onaji('会社の 保存');
  $('org-biz-new').value = 'ビー新業'; await t.osu('org-biz-add'); onaji('事業を 足す');
  w.document.querySelector('[data-biz-del="0"]').click(); await nemuru(90); onaji('事業の 削除');
  w.document.querySelector('[data-emp="eB"]').click(); $('emp-type').value = '業務委託'; await t.osu('emp-save'); onaji('人の 保存');
  w.document.querySelector('[data-pt="pB"]').click(); $('pt-name').value = 'ビーの字'; await t.osu('pt-save'); onaji('取引先の 保存');
  w.document.querySelector('[data-pt="pB"]').click(); await t.osu('pt-del'); onaji('取引先の 削除');
  await t.osu('pt-add', 0); $('pt-name').value = 'ビー新客'; await t.osu('pt-save'); onaji('取引先を 足す');
  eq(dame.join('／'), '', '★書けた★');
}
const ima = (S) => ({ A: S.gyou('A'), B: S.gyou('B') });
/** A で 開いて 取引先を 打ちかけ → 別の タブで ログアウト → 札 */
async function aNoFuda(kw) {
  const S = kura(); S.oku('A'); const t = await hiraku(S, kw); hiraita(t, '前提：A');
  await t.osu('pt-add', 0); t.$('pt-name').value = '打ちかけ商店'; S.deru(); await nemuru(50);
  eq(t.fuda(), true, '前提：札'); eq(t.naka(), false, '前提：中身'); return t;
}

const SHIKEN_MOTO = [
  ['H1-1 札の タブ2枚で B・A → B の 画面から 書けない・幕の 字', async (kw) => {
    const S = kura(), t = await hiraku(S, kw), u = await hiraku(S, kw); eq(t.fuda() && u.fuda(), true, '前提：札2枚');
    await t.hairu('B'); hiraita(t, '前提：B'); await u.hairu('A'); hiraita(u, '前提：A'); eq(t.$('org-yago').value, 'ビー会社', '前提：B の 字');
    await zenbuOsu(t, ima(S)); makuDake(t, '2枚'); eq(S.ken_su('A'), 1, '★A の 利用権★'); eq(S.ken_su('B'), 1, '★B の 利用権★');
    const m = t.$('hito-maku'); eq(m.textContent, MAKU + '開き直す', '★幕の 字★'); eq(m.style.zIndex, '2000', '★重なり★'); eq(m.style.position, 'fixed', '★覆い★');
    t.$('hito-hiraku').click(); eq(t.yomi, 1, '★［開き直す］★');
  }],
  ['H1-2 別の タブで A の 再設定の リンク → B の 画面から 書けない・幕（再設定の 札も 出さない）', async (kw) => {
    const S = kura(); S.oku('B'); const t = await hiraku(S, kw); hiraita(t, '前提：B');
    const k = S.ken('A'), u = await hiraku(S, kw, { url: rinku(k) });
    ok(u.$('loginReset') && u.fuda(), '前提：再設定の 札'); eq(sub(JSON.parse(S.ls.get(KEN)).access_token), 'A', '前提：券は A');
    await zenbuOsu(t, ima(S)); makuDake(t, 'リンク'); eq(S.ken_su('A'), 0, '★A の 利用権★');
  }],
  ['H1-3 合図が 届かない 端末でも B の 画面から 書けない', async (kw) => {
    const S = kura(); S.oku('B'); const t = await hiraku(S, kw); hiraita(t, '前提：B'); S.oku('A');
    await zenbuOsu(t, ima(S)); eq(S.ken_su('A'), 0, '★A の 利用権★');
  }],
  ['H2-1 読み終わる 前に A → B に 戻る → 3人目 → 出る：幕の まま', async (kw) => {
    const S = kura(); S.delay = { pay_partners: 250 }; S.oku('B'); const t = await hiraku(S, kw, { ms: 120 }); eq(t.naka(), false, '前提：読み中');
    S.kae('A'); await nemuru(30); S.kae('B'); await nemuru(600); makuDake(t, '読み中に 往復'); eq(S.ken_su('A'), 0, '★A の 利用権★');
    S.kae('C'); await nemuru(30); makuDake(t, '3人目'); S.kae('B'); await nemuru(30); makuDake(t, '戻る'); S.deru(); await nemuru(30); makuDake(t, 'ログアウト'); eq(S.log.length, 0, '★書いた★');
  }],
  ['H2-2 関所の 前（B は 停止中）に A → B に 戻る：幕の まま・停止の 札も 出ない', async (kw) => {
    const S = kura(); S.tomeru('B'); S.delay = { exally_entitlements: 250 }; S.oku('B'); const t = await hiraku(S, kw, { ms: 170 }); eq(t.fuda() || t.naka(), false, '前提：関所の 前');
    S.kae('A'); await nemuru(30); S.kae('B'); await nemuru(700); makuDake(t, '関所の 前'); eq(S.ken_su('A'), 0, '★A の 利用権★');
  }],
  ['H2-3 取引先の 保存が 返る 前に A → B に 戻る：幕の まま・A の 行は 変わらない', async (kw) => {
    const S = kura(); S.oku('B'); const t = await hiraku(S, kw); hiraita(t, '前提：B'); const a = S.gyou('A');
    S.delay = { pay_partners: 200 }; await t.osu('pt-add', 0); t.$('pt-name').value = 'ビー新客'; await t.osu('pt-save', 60);
    S.kae('A'); await nemuru(30); S.kae('B'); await nemuru(700); makuDake(t, '返る 前'); eq(S.gyou('A'), a, '★A の 行★'); eq(S.ken_su('A'), 0, '★A の 利用権★');
  }],
  ['H2-4 ［開き直す］の 後＝今の 人の 中身だけ・停止の B は 停止の 札', async (kw) => {
    const S = kura(); S.oku('B'); const t = await hiraku(S, kw); S.kae('A'); await nemuru(30); makuDake(t, '前提'); t.$('hito-hiraku').click(); eq(t.yomi, 1, '★［開き直す］★');
    const a = await hirakinaosu(t, kw); hiraita(a, '★A で 開く★'); eq(a.$('org-yago').value, 'エー会社', '★A の 会社★'); ok(a.ji().includes('エー客') && a.ji().includes('エー人'), '★A の 物★'); ok(!a.ji().includes('ビー'), '★B の 字が 残った★');
    S.tomeru('B'); S.kae('B'); await nemuru(30); makuDake(a, '前提：B へ'); const b = await hirakinaosu(a, kw);
    ok(b.fuda() && b.$('auth-lock-out'), '★停止の 札★'); eq(b.naka(), false, '★停止なのに 中身★'); eq(b.maku(), false, '★停止に 幕★');
  }],
  ['H3-1 別の タブで ログアウト → 札 → 別の タブで A＝幕', async (kw) => {
    const S = kura(); S.oku('B'); const t = await hiraku(S, kw); S.deru(); await nemuru(50); eq(t.fuda(), true, '前提：札'); eq(t.maku(), false, '★ログアウトで 幕★');
    S.kae('A'); await nemuru(50); makuDake(t, '札から');
  }],
  ['H3-2 札から 同じ 人＝読み直さない・取引先の 打ちかけが 残り 保存は 1つ・その 人の 行', async (kw) => {
    const t = await aNoFuda(kw), S = t.S, b = S.gyou('B'); await t.hairu('A'); eq(t.yomi, 0, '★読み直した★'); hiraita(t, '★入り直し★');
    eq(t.$('pt-name').value, '打ちかけ商店', '★打ちかけ★'); eq(t.$('pt-edit').style.display, '', '★枠★'); S.log.length = 0; await t.osu('pt-save');
    eq(S.log.join(), 'A POST pay_partners', '★保存★'); const n = S.T.pay_partners.filter((r) => r.data.name === '打ちかけ商店'); eq(n.length, 1, '★行★'); eq(n[0].account_id, 'A', '★持ち主★'); eq(S.gyou('B'), b, '★B の 行★');
  }],
  ['H3-3 札から 別の 人＝読み直し 1回だけ・前の 人の 字が 残らない', async (kw) => {
    const t = await aNoFuda(kw); await t.hairu('B'); eq(t.yomi, 1, '★読み直し★'); eq(t.naka(), false, '★読み直す 前に 中身★');
    const b = await hirakinaosu(t, kw); await nemuru(100); eq(b.yomi, 0, '★回り続ける★'); hiraita(b, '★B で 開く★'); eq(b.$('org-yago').value, 'ビー会社', '★B の 会社★'); ok(!/エー|打ちかけ/.test(b.ji()), '★A の 字が 残った★');
  }],
  ['H3-4 券の 更新＝幕 0・保存 1', async (kw) => {
    const S = kura(); S.oku('B'); const t = await hiraku(S, kw); S.log.length = 0; S.aizu('TOKEN_REFRESHED', S.oku('B')); await nemuru(50); hiraita(t, '★更新★'); eq(t.yomi, 0, '★読み直した★');
    t.$('org-yago').value = 'ビー改'; await t.osu('org-save'); eq(t.$('org-msg').textContent, '保存しました', '★保存★'); eq(S.log.join(), 'B POST pay_org', '★書いた 数★'); eq(S.T.pay_org[1].data.yago, 'ビー改', '★B の 会社★'); eq(S.T.pay_org[0].data.yago, 'エー会社', '★A の 会社★');
  }],
  ['H3-5 別の タブで 同じ 人が 入り直した＝札の まま（今と 同じ）', async (kw) => {
    const t = await aNoFuda(kw); t.S.kae('A'); await nemuru(400); eq(t.fuda(), true, '★札★'); eq(t.naka(), false, '★中身★'); eq(t.maku(), false, '★幕★'); eq(t.yomi, 0, '★読み直した★');
  }],
  ['H4-1 同じ 人で /auth/v1/user だけ 網落ち＝中身が 出る・停止の 札 0・利用権 0行増', async (kw) => {
    const S = kura(); S.oku('A'); S.userOchi = true; const t = await hiraku(S, kw, { ms: 800 }); hiraita(t, '★網落ち★'); eq(!!t.$('auth-lock-out'), false, '★停止の 札★'); eq(S.ken_su('A'), 0, '★利用権★'); eq(t.$('org-yago').value, 'エー会社', '★中身★');
  }],
  ['H4-2 合図が 届かず 関所で 人違い＝幕・今の 人は ログアウトされない・利用権 0行増', async (kw) => {
    const S = kura(); S.T.exally_entitlements = []; S.delay = { pay_partners: 250 }; S.oku('B'); const t = await hiraku(S, kw, { ms: 120 }); eq(t.naka(), false, '前提：関所の 前'); S.oku('A'); await nemuru(600);
    makuDake(t, '関所'); eq(S.T.exally_entitlements.length, 0, '★利用権★'); ok(!t.$('auth-lock-out'), '★停止の 札★'); eq(sub(JSON.parse(S.ls.get(KEN)).access_token), 'A', '★A が 出された★');
  }],
  ['H4-3 誰か 読めない＝札と 字（開いた 時・札から）／入った 後なら 読み直す', async (kw) => {
    const S = kura(); S.idNashi = true; S.oku('A'); const t = await hiraku(S, kw), kiku = (x, na) => { eq(x.naka(), false, '★中身★ ' + na); eq(x.fuda(), true, '★札★ ' + na); eq(x.$('loginErr').textContent, YOMENAI, '★字★ ' + na); eq(x.yomi, 0, '★読み直した★ ' + na); };
    kiku(t, '開いた 時'); await t.hairu('A'); kiku(t, '札から'); S.idNashi = false; await t.hairu('A'); hiraita(t, '★読めたら 入れる★');
    const u = await aNoFuda(kw); u.S.idNashi = true; await u.hairu('A'); eq(u.yomi, 1, '★入った 後★'); eq(u.naka(), false, '★中身★');
  }],
  ['H4-4 札が 人を 渡さない＝倉庫の 券で 引く・後から 人が 替われば 幕', async (kw) => {
    const S = kura(), t = await hiraku(S, kw); eq(t.fuda(), true, '前提：札'); S.oku('A'); t.w.RakunallyLogin && t.$('loginOv').classList.remove('open'); t.onLogin(null); await nemuru(350); hiraita(t, '★入れない★'); eq(t.$('org-yago').value, 'エー会社', '★中身★');
    S.kae('B'); await nemuru(50); makuDake(t, '替わった');
  }],
  ['H4-5 停止の 札・初めての 札・再設定の 札だけの タブ＝今と 同じ', async (kw) => {
    const S = kura(); S.tomeru('B'); S.oku('B'); const t = await hiraku(S, kw); ok(t.fuda() && t.$('auth-lock-out'), '★停止の 札★'); eq(t.naka(), false, '★停止なのに 中身★'); eq(t.maku(), false, '★停止に 幕★');
    const S2 = kura(), u = await hiraku(S2, kw); eq(u.fuda(), true, '前提：初めての 札'); await u.hairu('A'); hiraita(u, '★初めての 札★'); eq(u.yomi, 0, '★初めてで 読み直した★'); eq(S2.ken_su('A'), 1, '★お試しの 行★');
    const S3 = kura(); const r = await hiraku(S3, kw, { url: rinku(S3.ken('A')) }); ok(r.$('loginReset') && r.fuda(), '前提：再設定の 札'); S3.kae('B'); await nemuru(50); eq(r.maku(), false, '★再設定の 札だけに 幕★'); eq(r.fuda(), true, '★札★');
    S3.kae('A'); r.$('loginNew').value = 'atarashii'; r.$('btnSetPass').click(); await nemuru(400); hiraita(r, '★決めた 後★'); eq(r.yomi, 0, '★決めて 読み直した★');
  }],
];
/* 1本 終わる ごとに 窓を 閉じる（メモリ） */
const SHIKEN = SHIKEN_MOTO.map(([na, fn]) => [na, async (kw) => { try { await fn(kw); } finally { AITE.splice(0).forEach((w) => w.close()); } }]);

const au = 'js/auth.js', hu = 'js/hub.js', su = 'js/suite-data.js';
const KOWASHI = [
  { ate: 'H3-3', na: '1 開いた 人を 決める', f: au, from: 'HITO = id; afterLogin(email);', to: 'afterLogin(email);' },
  { ate: 'H4-3', na: '1 読めない 時は 札と 字', f: au, from: "if (!id) { if (LOGIN) LOGIN.show(); msg(YOMENAI, true); return; }", to: '' },
  { ate: 'H4-4', na: '1 渡されない 時は 券で 引く', f: au, from: 'if (idOf(user)) { hairu(user); return; }', to: 'hairu(user); return;' },
  { ate: 'H1-3', na: '2 ホームが 人を 渡す', f: hu, from: 'client: client, hito: hito || null', to: 'client: client' },
  { ate: 'H4-2', na: '2 人違いでは 利用権を 足さない', f: su, from: 'if (opts.hito && user.id !== opts.hito) return { hito: true };', to: '' },
  { ate: 'H4-2', na: '2 関所は 印を 見て 幕', f: au, from: 'if (gate && gate.hito) { maku(); return; }', to: '' },
  { ate: 'H4-1', na: '2 今の 人が 取れない 時は 通す', f: su, from: 'if (!user) return null;\n            /* ★', to: 'if (!user) return { hito: true };\n            /* ★' },
  { ate: 'H1-1', na: '3 替わったら 幕', f: au, from: 'if (KAWATTA || (HITO && id && id !== HITO)) { maku(); return; }', to: '' },
  { ate: 'H2-1', na: '3 一度 出た 幕は 外さない', f: au, from: 'KAWATTA = true;', to: '' },
  { ate: 'H2-1', na: '4 幕の 間は 中身を 出さない', f: au, from: 'function hide() { if (KAWATTA) return; ', to: 'function hide() { ' },
  { ate: 'H2-2', na: '4 幕の 間は 札を 出さない', f: au, from: 'function show() { if (KAWATTA) return; ', to: 'function show() { ' },
  { ate: 'H3-1', na: '4 幕を 出す 時 札を 隠す', f: au, from: 'if (a) a.hidden = true; if (LOGIN) LOGIN.hide();', to: 'if (a) a.hidden = true;' },
  { ate: 'H3-3', na: '5 別の 人なら 読み直す', f: au, from: 'if (id !== HITO) { location.reload(); return; }', to: '' },
  { ate: 'H3-3', na: '5 読み直しを 幕で 塞がない', f: au, from: 'if (id !== HITO) { location', to: 'if (id !== HITO && !KAWATTA) { location' },
  { ate: 'H3-2', na: '5 同じ 人は 読み直さない', f: au, from: 'if (id !== HITO) { location', to: 'if (true) { location' },
];
await yaru(SHIKEN, KOWASHI);
