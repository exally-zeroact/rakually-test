/* pw-reset.test.mjs — ★パスワードの再設定が 最後まで できるか★
 * ============================================================================
 * ★司さん 2026-08-31（実機・本番）★
 *   「パスワード入れても入れんけん 再設定でメール送ったら、
 *     開いた瞬間は 新しいパスワードを打つ画面になるけど、
 *     打とうとしたら この画面に入って パスワード設定できん」
 *
 * ★正体★
 *   メールの合図（recovery）は ★その場で セッションを作る★。
 *   だから js/auth.js の getSession() が「入っている」と答え、
 *   afterLogin → hide() で ★再設定の欄ごと 消していた★（打つ前に 消える）。
 *
 * ★ここで見る事★
 *   ① 再設定の入口（#type=recovery）では ★セッションが在っても 中へ入らない★
 *   ② その画面に ★新しいパスワードを打つ欄と 決めるボタン★が 出ている
 *   ③ 決めたら（updateUser が通ったら）★そこで 初めて 中へ入る★
 *   ④ ふつうの入口（合図なし・セッション在り）では 今まで通り 中へ入る
 *      ＝★直し過ぎて 誰も入れない★を 作らない
 *
 * 使い方: node tests/pw-reset.test.mjs [--self-test]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SELF = process.argv.includes('--self-test');

let pass = 0, fail = 0;
const T = (n, c, m) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + ' — ' + m); } };

let JSDOM;
try { ({ JSDOM } = await import('jsdom')); }
catch { console.log('★jsdomが入っていません。この検証は飛ばせません。npm install してください。'); process.exit(1); }

/* ★券（access_token）は 中の 人（sub）が 読める 物★（2026-12-25 PWRESET-HITO）＝札は 券の 人で 決まる。偽の 倉庫の 今の 人も 同じ id */
const KEN = 'h.' + Buffer.from(JSON.stringify({ sub: 'hito-a' })).toString('base64url') + '.s';
const LINK = '#access_token=' + KEN + '&type=recovery';
const HITO_A = { id: 'hito-a', email: 'a@example.com' };

/* ★偽の Supabase★＝メールから来た時と 同じ形（セッションが すでに在る） */
function fakeSb(opts) {
  const o = opts || {};
  const handlers = [];
  const session = o.session === undefined
    ? { user: HITO_A } : o.session;
  return {
    _fire(ev, s) { handlers.forEach((h) => h(ev, s)); },
    _updated: null,
    auth: {
      initialize() { return Promise.resolve({ error: null }); },
      getSession() { return Promise.resolve({ data: { session } }); },
      onAuthStateChange(fn) { handlers.push(fn); return { data: { subscription: { unsubscribe() {} } } }; },
      signInWithPassword() { return Promise.resolve({ data: {}, error: null }); },
      signUp() { return Promise.resolve({ data: {}, error: null }); },
      signOut() { return Promise.resolve({}); },
      resetPasswordForEmail() { return Promise.resolve({ data: {}, error: null }); },
      updateUser(p) { this._pw = p && p.password; return Promise.resolve({ data: { user: { email: 'a@example.com' } }, error: null }); },
    },
  };
}

async function boot(hash) {
  const file = path.join(ROOT, 'seikyu/index.html');
  const html = fs.readFileSync(file, 'utf8');
  const dom = new JSDOM(html.replace(/<script[\s\S]*?<\/script>/g, ''),
    { runScripts: 'dangerously', pretendToBeVisual: true,
      url: 'http://localhost/seikyu/index.html' + (hash || '') });
  const win = dom.window, doc = win.document;
  win.fetch = () => Promise.reject(new Error('no net'));
  win.scrollTo = () => {};
  /* ログインの部品だけ 読む（倉庫にも Hub にも つながない＝ここで見たいのは 入口の判断だけ） */
  for (const rel of ['js/rakunally-login.js']) {
    const el = doc.createElement('script');
    el.textContent = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    doc.body.appendChild(el);
  }
  return { win, doc };
}

console.log('\n[pw-reset] パスワードの再設定が 最後まで できるか');

/* ── ① 入口の判断（js/auth.js の中身を そのまま読む）───────────────── */
const authSrc = fs.readFileSync(path.join(ROOT, 'js/auth.js'), 'utf8');
T('★① 再設定の最中は 中へ入れない（入口の判断に 書いてある）',
  /inRecovery\(\)/.test(authSrc) && /if \(inRecovery\(\)\) \{ show\(\); return; \}/.test(authSrc),
  '★セッションが在るだけで 中へ入る作りのまま★');
T('★② 合図が あとから来ても 入られない（onAuthStateChange の側にも 蓋）',
  /onAuthStateChange\(function \([^)]*\) \{[\s\S]{0,200}inRecovery\(\)/.test(authSrc),
  '★あとから来た合図で 入ってしまう★');

/* ── ③ 画面：メールから来た形で 開くと 再設定の欄が 出る ───────────── */
{
  const { win, doc } = await boot(LINK);
  const login = win.RakunallyLogin.mount({ sb: fakeSb() });
  await new Promise((r) => setTimeout(r, 50));
  const el = (id) => doc.getElementById(id);
  T('★③ メールから来た形なら 再設定と 分かる', login.isRecovery(), '★recovery と 見ていない★');
  T('★④ 新しいパスワードを打つ欄が 出ている', !!el('loginNew'), '★打つ欄が 無い★');
  T('★⑤ 決めるボタンが 出ている', !!el('btnSetPass'), '★決めるボタンが 無い★');
  T('★⑥ ふつうの「入る」ボタンは 出していない（迷わせない）', !el('btnLogin'),
    '★入るボタンが 一緒に出ている★');
}

/* ── ④ 決めたら 中へ入る（ok が呼ばれる）───────────────────────── */
{
  const { win, doc } = await boot(LINK);
  const sb = fakeSb();
  let entered = 0;
  win.RakunallyLogin.mount({ sb: sb, onLogin: function () { entered++; } });
  await new Promise((r) => setTimeout(r, 50));
  doc.getElementById('loginNew').value = 'newpass123';
  doc.getElementById('btnSetPass').click();
  await new Promise((r) => setTimeout(r, 80));
  T('★⑦ 決めたら そこで 中へ入る', entered === 1, '入った回数 ' + entered);
  T('★⑧ 打った物が そのまま 渡っている', sb.auth._pw === 'newpass123', '渡った物: ' + sb.auth._pw);
}

/* ── ⑤ ふつうの入口は 今まで通り ───────────────────────────── */
{
  const { win, doc } = await boot('');
  const login = win.RakunallyLogin.mount({ sb: fakeSb() });
  await new Promise((r) => setTimeout(r, 50));
  T('★⑨ ふつうの入口では 再設定にしない', !login.isRecovery(), '★何でも再設定にしている★');
  T('★⑩ ふつうの入口には 入るボタンが 出ている', !!doc.getElementById('btnLogin'), '入るボタンが 無い');
}

/* ── ⑥ 3枚の入口（ホーム・請求書・給与）を ★本物の auth.js で 動かして★ 見る（2026-12-07 PWRESET）──
 *   12-07 試験の倉庫で実測：請求書・給与は 本物のリンクで ★再設定の欄が 隠れたまま★（ホームだけ 08-31 に直っていた）。
 *   使用済みのリンク（#error=access_denied&error_code=otp_expired）と 目印だけ残った ?pwreset=1#（セッション無し）は
 *   ★3枚とも 打っても通らない 再設定の札★だった。字ではなく 動かした姿で 見る。 */
const PAGES = { root: 'js/auth.js', seikyu: 'seikyu/js/auth.js', kyuyo: 'kyuyo/js/auth.js' };
const SRC0 = { login: fs.readFileSync(path.join(ROOT, 'js/rakunally-login.js'), 'utf8') };
for (const k of Object.keys(PAGES)) SRC0[k] = fs.readFileSync(path.join(ROOT, PAGES[k]), 'utf8');

async function bootPage(kind, url, session, SRC) {
  const dom = new JSDOM('<!doctype html><html><head></head><body><div id="app" hidden></div></body></html>',
    { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost' + url });
  const win = dom.window, doc = win.document;
  win.fetch = () => Promise.reject(new Error('no net'));
  const sb = fakeSb({ session });
  if (kind === 'kyuyo') {
    win.Store = { auth: {
      session: () => Promise.resolve(session),
      onChange: (cb) => sb.auth.onAuthStateChange((_e, s) => cb(s)),
      signIn: () => Promise.resolve({ data: {}, error: null }),
      signUp: () => Promise.resolve({ data: {}, error: null }),
      signOut: () => Promise.resolve({}),
      resetPassword: (e, o) => sb.auth.resetPasswordForEmail(e, o),
      updatePassword: (a) => sb.auth.updateUser(a),
      onEvent: (cb) => sb.auth.onAuthStateChange(cb),
      initialize: () => sb.auth.initialize(),
      getSession: () => sb.auth.getSession(),
    } };
  } else {
    win.SUPA = { url: 'https://x.supabase.co', key: 'k' };
    win.supabase = { createClient: () => sb };
  }
  for (const src of [SRC.login, SRC[kind]]) {
    const el = doc.createElement('script'); el.textContent = src; doc.body.appendChild(el);
  }
  await new Promise((r) => setTimeout(r, 60));
  const ov = doc.getElementById('loginOv');
  return {
    win, doc, sb,
    st: () => ({
      open: !!(ov && ov.classList.contains('open')),
      newPw: !!doc.getElementById('loginNew'),
      loginBtn: !!doc.getElementById('btnLogin'),
      forgot: !!doc.getElementById('btnForgot'),
      err: (doc.getElementById('loginErr') || {}).textContent || '',
      href: win.location.pathname + win.location.search + win.location.hash,
    }),
  };
}

const SESS = { user: HITO_A };
const EXP = 'このリンクは使えません';
async function pageCases(SRC, TT) {
  for (const kind of Object.keys(PAGES)) {
    const base = kind === 'root' ? '/' : '/' + kind + '/';
    { // 本物のリンク（セッションが その場で出来る）
      const p = await bootPage(kind, base + '?pwreset=1' + LINK, SESS, SRC);
      const s = p.st();
      TT(`★[${kind}] 本物のリンク＋セッション在り＝再設定の札が 見えている`, s.open && s.newPw, JSON.stringify(s));
      const inp = p.doc.getElementById('loginNew');
      if (inp) { inp.value = 'newpass123'; p.doc.getElementById('btnSetPass').click(); }
      await new Promise((r) => setTimeout(r, 80));
      const s2 = p.st();
      TT(`★[${kind}] 決めたら 打った物が渡り・札が閉じ・目印が消える`,
        p.sb.auth._pw === 'newpass123' && !s2.open && !/pwreset/.test(s2.href), JSON.stringify(s2) + ' pw=' + p.sb.auth._pw);
    }
    { // ふつうの入口（セッション在り）＝今まで通り 中へ
      const s = (await bootPage(kind, base, SESS, SRC)).st();
      TT(`★[${kind}] ふつうの入口＋セッション在り＝中へ入る（札を出さない）`, !s.open && !s.newPw, JSON.stringify(s));
    }
    { // 使用済みのリンク（セッション無し）
      const s = (await bootPage(kind, base + '?pwreset=1#error=access_denied&error_code=otp_expired&error_description=x', null, SRC)).st();
      TT(`★[${kind}] 使用済みのリンク＝ログインの札＋1文・再設定の欄なし・目印と#が消える`,
        s.open && s.loginBtn && !s.newPw && s.err.indexOf(EXP) >= 0 && !/pwreset|#/.test(s.href), JSON.stringify(s));
    }
    { // 使用済みのリンク＋この端末は 入ったまま＝そのまま中へ（締め出さない）
      const s = (await bootPage(kind, base + '?pwreset=1#error=access_denied&error_code=otp_expired', SESS, SRC)).st();
      TT(`★[${kind}] 使用済みのリンク＋入ったまま＝中へ入る・再設定の欄なし`, !s.open && !s.newPw, JSON.stringify(s));
    }
    { // 目印だけ残った（履歴の ?pwreset=1# ・期限切れのトークン）＋セッション無し
      const s = (await bootPage(kind, base + '?pwreset=1#', null, SRC)).st();
      TT(`★[${kind}] 目印あり・セッション無し・エラー印なし＝ログインの札＋1文`,
        s.open && s.loginBtn && !s.newPw && s.err.indexOf(EXP) >= 0, JSON.stringify(s));
    }
    { // リンクの 人は 読めるが セッションが 作れない（1時間過ぎた 等・網のせいで ない）＝auth.js の 蓋が ログインの札へ 戻す
      const s = (await bootPage(kind, base + '?pwreset=1' + LINK, null, SRC)).st();
      TT(`★[${kind}] 本物のリンク・セッション無し＝ログインの札＋1文・目印と#が消える`,
        s.open && s.loginBtn && !s.newPw && s.err.indexOf(EXP) >= 0 && !/pwreset|#/.test(s.href), JSON.stringify(s));
    }
    { // 再設定の札から 戻る道
      const p = await bootPage(kind, base + '?pwreset=1' + LINK, SESS, SRC);
      const b = p.doc.getElementById('btnResetBack');
      if (b) b.click();
      const s = p.st();
      TT(`★[${kind}] 再設定の札に［ログイン画面へ戻る］が在り・押すとログインの札・目印が消える`,
        !!b && s.loginBtn && !s.newPw && !/pwreset/.test(s.href), JSON.stringify(s));
    }
    { // ［パスワードを忘れた］が どの入口にも在る（給与は 12-07 まで無かった）
      const s = (await bootPage(kind, base, null, SRC)).st();
      TT(`★[${kind}] ログインの札に［パスワードを忘れた］が在る`, s.open && s.forgot, JSON.stringify(s));
    }
  }
}
await pageCases(SRC0, T);

if (SELF) {
  console.log('\n★自己確認★ 蓋を外した姿にすると 赤になるか');
  const broken = authSrc.replace(/if \(inRecovery\(\)\) \{ show\(\); return; \}/, '');
  const ok = !/if \(inRecovery\(\)\) \{ show\(\); return; \}/.test(broken);
  if (!ok) { console.log('  NG ★外しても 見つからない＝見張りが 効いていない★'); process.exit(1); }
  console.log('  ok  蓋の1行を 外すと ①が 赤になる形');
  /* ⑥ の見張りが 効いているか＝本物の auth.js／部品から 蓋を1つずつ外して 動かし、赤が出るかを数える */
  const MUT = [
    ['seikyu: 再設定中の蓋', 'seikyu', /    if \(inRecovery\(\)\) \{ show\(\); return; \}[^\n]*\n/],
    ['kyuyo: 再設定中の蓋', 'kyuyo', /    if\(inRecovery\(\)\)\{ show\(\); return; \}[^\n]*\n/],
    ['root: セッション無しの蓋', 'root', /    if \(inRecovery\(\) && !s\) \{ noSessionInRecovery\(\); return; \}\n/],
    ['seikyu: セッション無しの蓋', 'seikyu', /    if \(inRecovery\(\) && !s\) \{ noSessionInRecovery\(\); return; \}\n/],
    ['kyuyo: セッション無しの蓋', 'kyuyo', /    if\(inRecovery\(\) && !s\)\{[^\n]*\n/],
    ['部品: 使用済みリンクの判じ', 'login', /if \(kigen\) expired\(EXPIRED_MSG\);\n\s*else /],
    ['部品: 戻るボタン', 'login', /\n\s*\+ '<button[^\n]*btnResetBack[^\n]*/],
    ['給与: 忘れた口', 'kyuyo', /\n\s*resetPasswordForEmail: A\.resetPassword[^\n]*/],
  ];
  let dead = 0;
  for (const [name, key, re] of MUT) {
    if (!re.test(SRC0[key])) { console.log('  NG ' + name + '：外す所が 見つからない（見張りの形が古い）'); dead++; continue; }
    const S = Object.assign({}, SRC0, { [key]: SRC0[key].replace(re, '\n') });
    let red = 0;
    const quiet = console.log; console.log = () => {};
    try { await pageCases(S, (n, c) => { if (!c) red++; }); } finally { console.log = quiet; }
    if (red) console.log('  ok  ' + name + ' を外すと 赤 ' + red);
    else { console.log('  NG ' + name + ' を外しても 赤0＝見張りが 効いていない'); dead++; }
  }
  if (dead) process.exit(1);
}
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
