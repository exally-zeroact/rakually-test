/* pw-hito.test.mjs — ★残った 再設定の 札で、後から 入った 別の 人の パスワードを 変えない★（2026-12-25 PWRESET-HITO）
 * ============================================================================
 *  前は A の リンクを 開いた タブを 残した まま 別の タブで B が 入ると、残った 札で 決めた 時に ★B の パスワードが 変わった★（3入口とも）。
 *  本物＝3枚の index.html の <script src> 全部（repo が 配る supabase-js を 含む・Excel と PDF の 借り物 3つだけ 読まない＝重い・ログインに 関わらない）
 *  偽　＝倉庫（fetch・向き先は nise.invalid）／タブの 間（localStorage と BroadcastChannel）／読み直し（同じ URL・同じ sessionStorage で 開き直す）／20秒より 長い 時計
 *  ★正解は 手書き＝倉庫へ 届いた 決め直し（PUT）の 券の 人と、札の 字★
 *    node tests/pw-hito.test.mjs              … 全部 緑
 *    node tests/pw-hito.test.mjs --self-test  … 守りを 1つずつ 外すと 赤に なるか */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
let JSDOM, VirtualConsole;
try { ({ JSDOM, VirtualConsole } = await import('jsdom')); }
catch { console.log('★jsdomが入っていません。この検証は飛ばせません。npm install してください。'); process.exit(1); }

const nemuru = (ms) => new Promise((r) => setTimeout(r, ms));
const matsu = async (f, ms = 3000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) return false; await nemuru(15); } return true; };
const eq = (a, b, m) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(m + '：正解 ' + JSON.stringify(b) + ' 実際 ' + JSON.stringify(a)); };
const ok = (c, m) => { if (!c) throw new Error(m); };

const KURA = 'https://nise.invalid';
const PAGE = { ホーム: 'index.html', 給与: 'kyuyo/index.html', 請求書: 'seikyu/index.html' };
const MINNA = Object.keys(PAGE);
const JI = {
  ami: 'つながりませんでした。電波の良い所で、このページを読み直してください。',
  dame: 'このリンクでは変えられませんでした。下の「パスワードを忘れた」から、もう一度メールを送ってください。',
  machi: '変わったか、まだ分かりません。新しいパスワードでログインできるか試してください。',
  kigen: 'このリンクは使えません（期限切れか使用済み）。もう一度［パスワードを忘れた］から送ってください',
  onaji: '前と違うパスワードにしてください',
};
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const ima = () => Math.floor(Date.now() / 1000);
const subOf = (t) => { try { return JSON.parse(Buffer.from(t.split('.')[1], 'base64url')).sub; } catch { return '(人でない)'; } };

/** 倉庫と 端末 1台。S.kuse＝口ごとの 癖（'ochi'＝網落ち・数＝その 番号で 断る・約束＝返事を 待たせる） */
function sekai(kowasu) {
  const S = { put: [], kuse: {}, pw: { A: 'aaaaaa1', B: 'bbbbbb1' }, tabs: [], ch: new Set(), ls: new Map(), n: 0, kowasu: kowasu || [] };
  S.user = (id) => ({ id, aud: 'authenticated', role: 'authenticated', email: id.toLowerCase() + '@example.com', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' });
  S.ken = (id) => ({ access_token: b64({ alg: 'HS256', typ: 'JWT' }) + '.' + b64({ sub: id, exp: ima() + 3600, iat: ima(), n: ++S.n, role: 'authenticated' }) + '.c2ln', refresh_token: 'r' + id + S.n, token_type: 'bearer', expires_in: 3600, expires_at: ima() + 3600 });
  const J = (o, s = 200, x = {}) => new Response(s === 204 ? null : JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json', ...x } });
  const kuse = async (k) => {
    if (S.kuse[k] && S.kuse[k].then) await S.kuse[k];
    const v = S.kuse[k];
    if (v === 'ochi') throw new TypeError('Failed to fetch');
    if (v === 'onaji') return J({ code: 422, error_code: 'same_password', msg: 'New password should be different from the old password.' }, 422);
    return typeof v === 'number' ? J({ code: v, msg: 'no' }, v) : null;
  };
  S.fetch = async (input, init) => {
    const url = String(input && input.url ? input.url : input), m = ((init && init.method) || 'GET').toUpperCase();
    const h = new Headers((init && init.headers) || {}), hito = subOf((h.get('authorization') || '').replace(/^Bearer /, ''));
    if (!url.startsWith(KURA)) throw new TypeError('Failed to fetch');
    const p = url.slice(KURA.length), body = init && typeof init.body === 'string' ? JSON.parse(init.body) : null;
    if (p.startsWith('/auth/v1/user')) {
      if (m === 'PUT') { S.put.push(hito); const k = await kuse('put'); if (k) return k; S.pw[hito] = body.password; return J(S.user(hito)); }
      return (await kuse('user')) || (S.pw[hito] ? J(S.user(hito)) : J({ msg: 'no' }, 401));
    }
    if (p.startsWith('/auth/v1/token?grant_type=refresh_token')) { const id = body.refresh_token[1]; return (await kuse('refresh')) || J({ ...S.ken(id), user: S.user(id) }); }
    if (p.startsWith('/auth/v1/token?grant_type=password')) {
      const id = body.email[0].toUpperCase();
      return S.pw[id] === body.password ? J({ ...S.ken(id), user: S.user(id) }) : J({ error_code: 'invalid_credentials', msg: 'Invalid login credentials' }, 400);
    }
    if (p.startsWith('/auth/v1/logout')) return J(null, 204);
    const hitotsu = /vnd\.pgrst\.object/.test(h.get('accept') || '');
    return m === 'GET' ? (hitotsu ? J({ code: 'PGRST116', details: '0 rows', message: 'no rows' }, 406) : J([], 200, { 'content-range': '*/0' })) : J([], 201);
  };
  /** 待たせる 口。返り＝放す */
  S.tomeru = (k, ato) => { let f; S.kuse[k] = new Promise((r) => { f = r; }).then(() => { S.kuse[k] = ato; }); return () => f(); };
  S.hito = () => { const k = [...S.ls.keys()].find((x) => /auth-token$/.test(x)); return k ? JSON.parse(S.ls.get(k)).user.id : '無し'; };
  S.link = (id, o = {}) => { const k = S.ken(id); return (o.q === undefined ? '?pwreset=1' : o.q) + '#access_token=' + (o.at || k.access_token) + '&expires_at=' + k.expires_at + '&expires_in=3600' + (o.rNashi ? '' : '&refresh_token=' + k.refresh_token) + '&token_type=bearer' + (o.type === undefined ? '&type=recovery' : o.type); };
  S.shimeru = () => [...S.tabs].forEach((t) => t.tojiru());
  return S;
}
const yomu = new Map();
const moto = (p) => { if (!yomu.has(p)) yomu.set(p, fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n')); return yomu.get(p); };
function kowashita(S, rel) {
  let ji = moto(path.join(ROOT, rel));
  for (const k of S.kowasu) if (k.f === rel) { if (ji.split(k.from).length !== 2) throw new Error('★壊す 所が 1つで ない★：' + k.from.slice(0, 60)); ji = ji.replace(k.from, () => k.to); }
  return ji;
}
const mapStorage = (m) => ({ getItem: (k) => (m.has(String(k)) ? m.get(String(k)) : null), setItem: (k, v) => { m.set(String(k), String(v)); }, removeItem: (k) => { m.delete(String(k)); }, clear: () => m.clear(), key: (i) => [...m.keys()][i] ?? null, get length() { return m.size; } });

/** タブを 1枚 開く。o.ss＝その タブの sessionStorage（'fuka'＝使えない） */
async function hiraku(S, mei, tail = '', o = {}) {
  const rel = PAGE[mei], html = kowashita(S, rel), vc = new VirtualConsole(), ss = o.ss || new Map();
  const t = { mei, yomi: 0, ochi: [], zure: 0, tokei: new Map() };
  vc.on('jsdomError', (e) => { if (/navigation/.test(e.message)) t.yomi++; else if (!/Not implemented/.test(e.message)) t.ochi.push(e.message.slice(0, 160)); });
  const dom = new JSDOM(html.replace(/<script[\s\S]*?<\/script>/g, ''), { runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc, url: 'https://rk.invalid/' + rel.replace('index.html', '') + tail });
  const w = t.w = dom.window;
  Object.assign(w, { fetch: S.fetch, Headers, Response, Request, scrollTo() {}, confirm: () => true, alert() {} });
  w.WebSocket = class { constructor() { throw new Error('通信なし'); } };
  Object.defineProperty(w, 'localStorage', { value: mapStorage(S.ls), configurable: true });
  Object.defineProperty(w, 'sessionStorage', ss === 'fuka' ? { get() { throw new Error('使えない'); }, configurable: true } : { value: mapStorage(ss), configurable: true });
  w.BroadcastChannel = class { constructor(n) { this.name = n; this.f = []; this.t = t; S.ch.add(this); }
    addEventListener(_e, f) { this.f.push(f); } removeEventListener(_e, f) { this.f = this.f.filter((x) => x !== f); }
    postMessage(d) { const j = JSON.stringify(d); for (const c of S.ch) if (c !== this && c.name === this.name) setTimeout(() => { if (!S.ch.has(c)) return; c.f.forEach((f) => f({ data: JSON.parse(j) })); if (c.onmessage) c.onmessage({ data: JSON.parse(j) }); }, 0); }
    close() { S.ch.delete(this); } };
  /* 20秒より 長い 時計だけ 手で 進める（待たない） */
  const st = w.setTimeout.bind(w), ct = w.clearTimeout.bind(w), dn = w.Date.now.bind(w.Date); let ban = 9e8;
  w.Date.now = () => dn() + t.zure;
  w.setTimeout = (f, ms, ...a) => { if (!(ms >= 20000)) return st(f, ms, ...a); t.tokei.set(++ban, { itsu: w.Date.now() + ms, f: () => f(...a) }); return ban; };
  w.clearTimeout = (i) => { if (!t.tokei.delete(i)) ct(i); };
  t.susumu = async (ms) => { t.zure += ms; for (const [i, x] of [...t.tokei]) if (x.itsu <= w.Date.now() + 5 && t.tokei.delete(i)) x.f(); await nemuru(40); };
  for (const m of html.matchAll(/<script src="([^"]+)"[^>]*><\/script>/g)) {
    const p = path.posix.join(path.posix.dirname(rel), m[1].split('?')[0]);
    if (/supa-config\.js$/.test(p)) { w.SUPA = { url: KURA, key: 'sb_publishable_nise', env: 'test' }; continue; }
    if (/\/(xlsx\.full|jspdf-|html2canvas-)/.test(p)) continue;
    const el = w.document.createElement('script'); el.textContent = kowashita(S, p); w.document.body.appendChild(el);
    for (let i = 0; i < 4; i++) await new Promise((r) => setImmediate(r));   /* 本物の 読み込みと 同じに 1枚ずつ 間を 空ける＝部品の 並び順の 間違いが 出る */
  }
  t.$ = (i) => w.document.getElementById(i);
  t.fuda = () => { const v = t.$('loginOv'); return !(v && v.classList.contains('open')) ? '中' : t.$('loginReset') ? '決め直し' : t.$('btnLogin') ? 'ログイン' : '他'; };
  t.ji = () => (t.$('loginResetErr') || t.$('loginErr') || {}).textContent || '';
  t.url = () => w.location.search + w.location.hash;
  t.kagi = () => [t.$('btnSetPass'), t.$('btnResetBack')].map((b) => (b ? !b.disabled : null));
  t.tojiru = () => { S.tabs = S.tabs.filter((x) => x !== t); for (const c of [...S.ch]) if (c.t === t) S.ch.delete(c); w.close(); };
  t.utsuru = (mei2, tail2 = '') => { t.tojiru(); return hiraku(S, mei2, tail2, { ss }); };
  t.yominaosu = () => t.utsuru(mei, t.url());
  t.osu = (pw = 'newpass1') => { t.$('loginNew').value = pw; t.$('btnSetPass').click(); };
  t.enter = () => t.$('loginNew').dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  t.hairu = async (id) => { t.$('loginEmail').value = id.toLowerCase() + '@example.com'; t.$('loginPass').value = S.pw[id]; t.$('btnLogin').click(); ok(await matsu(() => t.fuda() === '中'), '前提：' + id + ' で 入れない ' + t.ji()); };
  t.deru = async () => { const b = () => t.$('auth-logout') || t.$('b-logout'); ok(await matsu(() => b() && b().onclick), '前提：ログアウトの 釦'); b().click(); ok(await matsu(() => t.yomi), '前提：ログアウトの 読み直し'); return t.yominaosu(); };
  S.tabs.push(t);
  for (let i = 0; i < 8; i++) await nemuru(20);   /* ★回数で 待つ★＝並べた 他の 画面の 重さで 合図が 遅れても 追い越さない */
  eq(t.ochi, [], '前提：画面が 落ちた');
  return t;
}
/** 別の タブで A が 出て（B が 入る） */
async function kaeru(S, mei, id) { let t = await hiraku(S, mei); t = await t.deru(); eq(S.hito(), '無し', '前提：出た'); if (id) await t.hairu(id); return t; }
const ketsu = async (S, t, put, fuda, ji) => {
  await matsu(() => t.fuda() === fuda && t.ji() === ji && S.put.length >= put.length); await nemuru(60);
  eq([S.put, t.fuda(), t.ji()], [put, fuda, ji], '★PUT の 券の 人・札・字★');
};
const kirei = (t, nokori = '') => eq(t.url(), nokori, '★URL の 残り★');
const link = async (S, mei, o) => { const t = await hiraku(S, mei, S.link('A', o)); eq(t.fuda(), '決め直し', '★リンクの 札★'); return t; };

/* ［名前, 入口, 中身］ */
const SHIKEN = [
  /* ── S1 ── */
  ['1 A だけ → A が 1回・中へ・目印も # も 消える', MINNA, async (S, mei) => { const t = await link(S, mei); t.osu(); await ketsu(S, t, ['A'], '中', ''); kirei(t); eq(S.pw, { A: 'newpass1', B: 'bbbbbb1' }, '★パスワード★'); }],
  ['2 リンクの タブ → 別の タブで B に 替わる → 決めても 0回', MINNA, async (S, mei) => { const t = await link(S, mei); await kaeru(S, mei, 'B'); eq(t.fuda(), '決め直し', '前提：札が 残る'); t.osu(); await ketsu(S, t, [], 'ログイン', JI.dame); kirei(t); eq(S.pw.B, 'bbbbbb1', '★B の パスワード★'); }],
  ['3 同じ・読み直してから 決めても 0回', MINNA, async (S, mei) => { let t = await link(S, mei); await kaeru(S, mei, 'B'); t = await t.yominaosu(); eq(t.fuda(), '決め直し', '前提：札'); t.osu(); await ketsu(S, t, [], 'ログイン', JI.dame); }],
  ['4 別の タブで ログアウト → 決めても 0回', MINNA, async (S, mei) => { const t = await link(S, mei); await kaeru(S, mei, null); t.osu(); await ketsu(S, t, [], 'ログイン', JI.dame); }],
  ['5 関係ない タブには 札を 出さない（A の 間も・決めた 後も・B が 入った 後も）', MINNA, async (S, mei) => {
    const m = await hiraku(S, mei); await m.hairu('A'); const t = await link(S, mei); await nemuru(80); eq(m.fuda(), '中', '★関係ない タブに 札★');
    t.osu(); await ketsu(S, t, ['A'], '中', ''); eq(m.fuda(), '中', '★決めた 後★'); const n = await kaeru(S, mei, null); await nemuru(80); ok(t.fuda() !== '決め直し', '★決め終えた タブで ログアウトした 後の 札★'); await n.hairu('B'); await nemuru(80); ok(m.fuda() !== '決め直し', '★B が 入った 後の 札★'); ok(t.fuda() !== '決め直し', '★決め終えた タブに また 札★'); }],
  /* ── S2 ── */
  ['6 読み直しても A が 1回', MINNA, async (S, mei) => { let t = await link(S, mei); t = await t.yominaosu(); eq(t.fuda(), '決め直し', '★読み直した 札★'); t.osu(); await ketsu(S, t, ['A'], '中', ''); kirei(t); }],
  ['7 Enter 2回・送信中は 釦も 効かない → 1回', MINNA, async (S, mei) => { const t = await link(S, mei), hanasu = S.tomeru('put'); t.$('loginNew').value = 'newpass1'; t.enter(); t.enter(); eq(t.kagi(), [false, false], '★送信中の 釦★'); await matsu(() => S.put.length); t.enter(); await nemuru(60); eq(S.put, ['A'], '★2本 送った★'); hanasu(); await ketsu(S, t, ['A'], '中', ''); }],
  ['8 送った 後 30秒 → ㋒の 字・［戻る］だけ 効く・Enter 0回 → 遅い 成功で 中へ', MINNA, async (S, mei) => { const t = await link(S, mei), hanasu = S.tomeru('put'); t.osu(); await matsu(() => S.put.length); await t.susumu(29500); eq(t.ji(), '', '★早い★'); await t.susumu(600); await ketsu(S, t, ['A'], '決め直し', JI.machi); eq(t.kagi(), [false, true], '★㋒の 釦★'); t.enter(); await nemuru(60); eq(S.put, ['A'], '★㋒の 後の Enter★'); hanasu(); await ketsu(S, t, ['A'], '中', ''); kirei(t); }],
  ['9 ㋒の 後の 遅い 断り → 今の 字・釦が 戻る', MINNA, async (S, mei) => { const t = await link(S, mei), hanasu = S.tomeru('put', 'onaji'); t.osu(); await matsu(() => S.put.length); await t.susumu(30100); eq(t.ji(), JI.machi, '前提：㋒'); hanasu(); await ketsu(S, t, ['A'], '決め直し', JI.onaji); eq(t.kagi(), [true, true], '★釦★'); }],
  ['10 ㋒ → ［戻る］ → 遅い 成功が 来ても ログインの 札の まま', MINNA, async (S, mei) => { const t = await link(S, mei), hanasu = S.tomeru('put'); t.osu(); await matsu(() => S.put.length); await t.susumu(30100); t.$('btnResetBack').click(); eq(t.fuda(), 'ログイン', '★戻る★'); kirei(t); hanasu(); await nemuru(120); eq([S.put, t.fuda()], [['A'], 'ログイン'], '★勝手に 入った★'); }],
  ['11 決めた 後に 端末の 戻る・同じ リンクを もう1度 → 札は 出ない', MINNA, async (S, mei) => { const L = S.link('A'); let t = await hiraku(S, mei, L); t.osu(); await ketsu(S, t, ['A'], '中', ''); t.w.history.back(); await nemuru(80); eq(t.fuda(), '中', '★戻るで 札★'); kirei(t); t = await t.yominaosu(); eq(t.fuda(), '中', '★読み直しで 札★'); t = await t.utsuru(mei, L); eq(t.fuda(), '中', '★使い終わりの リンクで 札★'); kirei(t); }],
  ...[['網落ち', 'ochi'], ['503', 503], ['500', 500], ['429', 429]].map(([n, v]) => ['12 誰も 居ない 端末＋券の 確かめが ' + n + ' → ㋐ → 読み直しで A が 1回', v === 'ochi' ? MINNA : ['ホーム'], async (S, mei) => { S.kuse.user = v; const L = S.link('A'); let t = await hiraku(S, mei, L); await ketsu(S, t, [], '決め直し', JI.ami); eq(t.url(), L, '★# を 消した★'); t.osu(); await ketsu(S, t, [], '決め直し', JI.ami); eq(t.kagi(), [true, true], '★釦★'); S.kuse.user = null; t = await t.yominaosu(); t.osu(); await ketsu(S, t, ['A'], '中', ''); }]),
  ['13 B が 入っている 端末＋券の 確かめが 網落ち → 決めても 0回・㋐', MINNA, async (S, mei) => { await (await hiraku(S, mei)).hairu('B'); S.kuse.user = 'ochi'; const t = await link(S, mei); t.osu(); await ketsu(S, t, [], '決め直し', JI.ami); eq(S.pw.B, 'bbbbbb1', '★B★'); }],
  ['14 今の 人を 読む 所が 網落ち → ㋐・0回・釦が 戻る', MINNA, async (S, mei) => { const t = await link(S, mei), k = [...S.ls.keys()].find((x) => /auth-token$/.test(x)); S.ls.set(k, JSON.stringify({ ...JSON.parse(S.ls.get(k)), expires_at: ima() - 60 })); S.kuse.refresh = 'ochi'; t.osu(); await nemuru(40); t.zure += 29500; /* 部品の 再送りだけ 諦めさせる（29秒の 時計は 鳴らさない） */ await ketsu(S, t, [], '決め直し', JI.ami); eq(t.kagi(), [true, true], '★釦★'); ok(/pwreset=1/.test(t.url()), '★目印を 消した★'); }],
  ['15 29秒までに 送れない → ㋐・後から 返事が 来ても 送らない', MINNA, async (S, mei) => { const hanasu = S.tomeru('user'), t = await link(S, mei); t.osu(); await nemuru(40); await t.susumu(28500); eq(t.ji(), '', '★早い★'); await t.susumu(600); await ketsu(S, t, [], '決め直し', JI.ami); eq(t.kagi(), [true, true], '★釦★'); hanasu(); await nemuru(150); eq(S.put, [], '★諦めた 後に 送った★'); }],
  ['16 リンクの 字が 欠けた（refresh_token 無し）＋A が 入っている → ㋑', MINNA, async (S, mei) => { await (await hiraku(S, mei)).hairu('A'); const t = await link(S, mei, { rNashi: true }); t.osu(); await ketsu(S, t, [], 'ログイン', JI.dame); kirei(t); }],
  ['17 同じ・誰も 居ない → 期限切れの 字（今と 同じ）', MINNA, async (S, mei) => { const t = await hiraku(S, mei, S.link('A', { rNashi: true })); await ketsu(S, t, [], 'ログイン', JI.kigen); kirei(t); }],
  ['18 ㋺ 使えない リンク（目印／type=recovery だけ）→ 期限切れ・目印も # も 消える', MINNA, async (S, mei) => { for (const x of ['?pwreset=1#error=access_denied&error_code=otp_expired&error_description=x', '#error=access_denied&error_code=otp_expired&type=recovery']) { const t = await hiraku(S, mei, x); await ketsu(S, t, [], 'ログイン', JI.kigen); kirei(t); } }],
  ['19 ㋩ 目印だけ・リンクの 人が 居ない → 期限切れ／B が 入っていれば 中へ', MINNA, async (S, mei) => { const t = await hiraku(S, mei, '?pwreset=1#'); await ketsu(S, t, [], 'ログイン', JI.kigen); kirei(t); await t.hairu('B'); const u = await hiraku(S, mei, '?pwreset=1'); eq(u.fuda(), '中', '★B の 端末に 札★'); kirei(u); }],
  ['20 ㋭ リンクの タブが 別の 入口へ 移る → 札なし・目印だけで 戻っても 札なし', MINNA, async (S, mei) => { let t = await link(S, mei); t = await t.utsuru(MINNA[(MINNA.indexOf(mei) + 1) % 3]); eq(t.fuda(), '中', '★移った 先に 札★'); t = await t.utsuru(mei, '?pwreset=1'); eq(t.fuda(), '中', '★人が 残っていた★'); }],
  ['21 券の 人が 読めない → 札なし・目印も # も 消える', MINNA, async (S, mei) => { for (const at of ['yomenai', 'a.' + b64({ n: 1 }) + '.c']) { const t = await hiraku(S, mei, S.link('A', { at })); await ketsu(S, t, [], 'ログイン', ''); kirei(t); } }],
  ['22 ㋓ 倉庫の 断り → 札の まま 今の 字・釦が 戻る → 打ち直して 通る', MINNA, async (S, mei) => { const t = await link(S, mei); S.kuse.put = 'onaji'; t.osu('aaaaaa1'); await ketsu(S, t, ['A'], '決め直し', JI.onaji); eq(t.kagi(), [true, true], '★釦★'); S.kuse.put = null; t.osu(); await ketsu(S, t, ['A', 'A'], '中', ''); }],
  ['23 type=recovery だけ（目印 無し）→ 読み直しても A が 1回', ['ホーム'], async (S, mei) => { let t = await link(S, mei, { q: '' }); t = await t.yominaosu(); eq(t.fuda(), '決め直し', '★目印を 足していない★'); t.osu(); await ketsu(S, t, ['A'], '中', ''); kirei(t); }],
  ['24 目印だけ・type 無しの 券 → A が 1回', ['ホーム'], async (S, mei) => { const t = await link(S, mei, { type: '' }); t.osu(); await ketsu(S, t, ['A'], '中', ''); }],
  ['25 登録の 確認の リンク（type=signup）は 触らない → そのまま 中へ', MINNA, async (S, mei) => { const t = await hiraku(S, mei, S.link('A', { q: '', type: '&type=signup' })); eq([t.fuda(), S.hito()], ['中', 'A'], '★登録の リンク★'); }],
  ['26 端末の 置き場（sessionStorage）が 使えない → 画面の 中だけで 持つ', ['ホーム'], async (S, mei) => { const t = await hiraku(S, mei, S.link('A'), { ss: 'fuka' }); eq(t.fuda(), '決め直し', '★札★'); t.osu(); await ketsu(S, t, ['A'], '中', ''); kirei(t); }],
  ['27 他の ? は 残す', ['ホーム'], async (S, mei) => { const t = await link(S, mei, { q: '?x=1&pwreset=1&y=2' }); t.osu(); await ketsu(S, t, ['A'], '中', ''); kirei(t, '?x=1&y=2'); }],
  ['28 確かめる 口が 無い 倉庫 → 送らず ㋑', ['ホーム'], async (S) => { for (const nai of ['initialize', 'getSession']) {
    const dom = new JSDOM('<!doctype html><body></body>', { runScripts: 'dangerously', url: 'https://rk.invalid/' + S.link('A') }), w = dom.window, el = w.document.createElement('script');
    el.textContent = kowashita(S, 'js/rakunally-login.js'); w.document.body.appendChild(el); let n = 0;
    const auth = { initialize: async () => ({ error: null }), getSession: async () => ({ data: { session: { user: { id: 'A' } } }, error: null }), updateUser: async () => { n++; return { data: {}, error: null }; } }; delete auth[nai];
    w.RakunallyLogin.mount({ sb: { auth } }); w.document.getElementById('loginNew').value = 'newpass1'; w.document.getElementById('btnSetPass').click(); await nemuru(40);
    eq([n, (w.document.getElementById('loginErr') || {}).textContent], [0, JI.dame], '★' + nai + ' が 無い★'); w.close(); } }],
];

/* 画面の 中で 受け手の 無い 例外＝落ちた 物。最後に 1本として 数える */
const OCHITA = [];
process.on('unhandledRejection', (e) => OCHITA.push(String((e && e.message) || e).slice(0, 160)));

/** 札を 並べて 走らせる（同時に 8枚） */
async function hashiru(kowasu, ate, iri) {
  const shigoto = [], kekka = [];
  for (const [na, doko, f] of SHIKEN) for (const mei of doko) if ((!ate || na.startsWith(ate + ' ')) && (!iri || iri === mei)) shigoto.push([na, mei, f, shigoto.length]);
  const yaru1 = async () => { for (let j; (j = shigoto.shift());) { const S = sekai(kowasu); let e = null; try { await j[2](S, j[1]); } catch (x) { e = x.message; } S.shimeru(); kekka[j[3]] = [j[0], j[1], e]; } };
  await Promise.all(Array.from({ length: 8 }, yaru1));
  return kekka;
}
const LO = 'js/rakunally-login.js';
const narabi = (() => { const h = moto(path.join(ROOT, PAGE.給与)), g = (re) => (h.match(re) || ['（無い）'])[0]; const L = g(/<script src="\.\.\/js\/rakunally-login\.js[^\n]*\n/), T = g(/<script src="js\/store\.js[^\n]*\n/); return { from: L + T, to: T + L }; })();
const KOWASHI = [
  { ate: '1', iri: '給与', na: '1 給与の 部品は createClient より 上', f: PAGE.給与, ...narabi },
  { ate: '23', na: '1㋑ 目印を 足す', f: LO, from: 'if (!mark(q)) {', to: 'if (false) {' },
  { ate: '21', na: '1㋑ 券の 人が 読めない', f: LO, from: 'if (!s) { hitoIre(null); cleanUrl(); return; }', to: '' },
  { ate: '18', na: '1㋺ 使えない リンク', f: LO, from: '((m || type === "recovery") && (param', to: '(false && (param' },
  { ate: '6', na: '1㋩ 読み直しても 人を 持つ', f: LO, from: 'if (v && v.s) hito = v; else', to: 'if (false) hito = v; else' },
  { ate: '19', na: '1㋩ 人が 居なければ 期限切れ', f: LO, from: 'else { kigen = true; cleanUrl(); }', to: 'else hito = { s: "x" };' },
  { ate: '11', na: '1㋥ 使い終わりの 券（開いた 時）', f: LO, from: 'if (at && sumiNoKen())', to: 'if (false)' },
  { ate: '11', na: '1㋥ 使い終わりの 券（端末の 戻る）', f: LO, from: 'root.addEventListener("popstate",', to: 'void ("popstate",' },
  { ate: '20', na: '1㋭ 別の 入口へ 移ったら 消す', f: LO, from: 'hitoIre(null);                       /* ふつう', to: '/* ふつう' },
  { ate: '26', na: '1 置き場が 使えなくても 画面で 持つ', f: LO, from: 'function isRecovery() { return !!hito; }', to: 'function isRecovery() { return !!dasu(KEY_HITO); }' },
  { ate: '5', na: '2 合図では 札を 出さない', f: LO, from: '    if (kigen) expired(EXPIRED_MSG);', to: '    sb.auth.onAuthStateChange(function (ev) { if (ev === "PASSWORD_RECOVERY") showResetForm(); });\n    if (kigen) expired(EXPIRED_MSG);' },
  { ate: '12', na: '3 網落ちの 見分け', f: LO, from: 'if (n === "AuthRetryableFetchError") return true;', to: '' },
  { ate: '12', na: '3 429 と 500 の 見分け', f: LO, from: '(e.status === 429 || e.status >= 500)', to: 'false' },
  { ate: '16', na: '3 他は 網で ない', f: LO, from: 'return n === "AuthApiError" && (', to: 'return !!e || (' },
  { ate: '2', na: '4 今の 人＝リンクの 人', f: LO, from: ' || dare !== hito.s)', to: ')' },
  { ate: '3', na: '4 同じ・読み直した 後', f: LO, from: ' || dare !== hito.s)', to: ')' },
  { ate: '28', na: '4 誰か 読めなければ 送らない', f: LO, from: 'if (e || !dare || dare !== hito.s)', to: 'if (e && e.name || dare && dare !== hito.s)' },
  { ate: '13', na: '4㋐ initialize の 失敗', f: LO, from: 'r = await au.initialize();\n          e = r && r.error;', to: 'r = await au.initialize();' },
  { ate: '14', na: '4㋐ getSession の 失敗', f: LO, from: 'r = await au.getSession();\n            e = r && r.error;', to: 'r = await au.getSession();' },
  { ate: '15', na: '4㋐ 29秒で 諦める', f: LO, from: 'if (kono === ban) { ban++; modosu(AMI_MSG); }', to: '' },
  { ate: '15', na: '4㋐ 諦めた 後に 送らない', f: LO, from: 'if (kono === ban) { ban++; modosu', to: 'if (kono === ban) { modosu' },
  { ate: '4', na: '4㋑ ログインの 札へ', f: LO, from: '{ expired(DAME_MSG); return; }', to: '{ modosu(DAME_MSG); return; }' },
  { ate: '8', na: '4㋒ 2本目を 送らせない', f: LO, from: 'kagi(false, true); fudaErr(MACHI_MSG);', to: 'modosu(MACHI_MSG);' },
  { ate: '10', na: '4㋒ 戻った 後の 返事', f: LO, from: '      ban++;\n      okuri = false;', to: '      okuri = false;' },
  { ate: '22', na: '4㋓ 断りは 札の まま', f: LO, from: 'modosu(friendly(r.error)); return;', to: 'expired(DAME_MSG); return;' },
  { ate: '7', na: '5 送信中の Enter', f: LO, from: 'if (okuri || !isRecovery()) return;', to: '' },
  { ate: '7', na: '5 送信中の ［戻る］', f: LO, from: 'kagi(false, false);', to: 'kagi(false, true);' },
  { ate: '12', na: '6 網の せいなら 札も # も 残す', f: LO, from: 'if (net(e)) { fudaErr(AMI_MSG); return; }', to: '' },
  { ate: '1', na: '7 終える 口', f: LO, from: '      owari();\n      showLoginForm();                   ', to: '      showLoginForm();                   ' },
  { ate: '5', na: '7 終えた 札を 残さない', f: LO, from: '      showLoginForm();                   ', to: '      ' },
  { ate: '27', na: '7 他の ? は 残す', f: LO, from: '(q ? "?" + q : "") + h', to: 'h' },
  { ate: '1', iri: '給与', na: '8 給与の 包みの 口', f: 'kyuyo/js/auth.js', from: 'initialize: A.initialize ?', to: 'initialize: false ?' },
  { ate: '1', iri: '給与', na: '8 給与の Store の 口', f: 'kyuyo/js/store.js', from: 'getSession:function(){ return sb.auth.getSession(); }', to: '' },
];

if (process.argv.includes('--self-test')) {
  let warui = 0; const machi = [...KOWASHI], de = [];
  const yaru2 = async () => { for (let k; (k = machi.shift());) {
    const aka = (await hashiru([k], k.ate, k.iri || 'ホーム')).filter((x) => x[2]);
    /* ★壊す 所が 見つからない・前提で 転んだ 赤は 効いた 事に しない★ */
    const kiita = aka.length > 0 && !aka.some((x) => /壊す 所が|^前提/.test(x[2])); if (!kiita) warui++;
    de[KOWASHI.indexOf(k)] = (kiita ? '  ok  赤に なった ' : '  NG ★赤に ならない★ ') + k.ate + ' ' + k.na + (aka[0] ? '　← ' + aka[0][2].slice(0, 110) : '');
  } };
  await Promise.all([yaru2(), yaru2(), yaru2(), yaru2()]);
  console.log(de.join('\n'));
  console.log(warui || !KOWASHI.length ? '★効いていない 試験 ' + warui + '★' : '自己確認 ' + KOWASHI.length + '通り 全部 赤に なる');
  process.exit(warui || !KOWASHI.length ? 1 : 0);
}
console.log('\n[pw-hito] 残った 再設定の 札で 別の 人の パスワードを 変えない');
const r = await hashiru(null); r.push(['画面の 中で 落ちた 物 0', '全部', OCHITA.length ? OCHITA.length + '件 ' + [...new Set(OCHITA)].join('｜') : null]);
const aka = r.filter((x) => x[2]);
for (const [na, mei, e] of r) console.log((e ? '  ✗ ' : '  ✓ ') + '[' + mei + '] ' + na + (e ? ' — ' + e : ''));
console.log('\n' + (r.length - aka.length) + ' passed, ' + aka.length + ' failed');
process.exit(aka.length ? 1 : 0);
