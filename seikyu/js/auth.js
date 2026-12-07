/* auth.js — 請求書のログイン（メール+パスワード / Supabase auth）
 * ==============================================================================
 * ★Exally・給与(Kyually)と同じ倉庫・同じアカウント★＝1回のログインで全部使える。
 * ログイン画面そのものは全アプリ共通の部品（js/rakunally-login.js）が一次情報。ここには書き写さない。
 *
 * ★中身(#app)は hidden のまま出発する★
 *   接続設定が読めない端末・JSが落ちた端末でも、データが露出したままにならない。
 *
 * ★利用権（課金）の関所はまだ付けない★
 *   請求書の課金は後（指示役の方針）。ここで中途半端に締めると、誤って締め出す side だけが増える。
 *   付ける時は js/auth.js の gateCheck と同じ形にする（exally_entitlements の app='invoice'）。
 */
(function (global) {
  'use strict';
  var hasSupa = !!(global.SUPA && global.SUPA.url && global.SUPA.key && global.supabase);

  function $(id) { return document.getElementById(id); }

  var LOGIN = null;
  function mountLogin(sbForLogin) {
    if (LOGIN) return LOGIN;
    LOGIN = global.RakunallyLogin.mount({
      app: '請求書',
      sb: sbForLogin,
      /* ★この配信に在る物だけ 名前を出す★（2026-08-26 本番で実測して見つけた）
         請求書の画面から 給与が在るかは見えない（別の画面）ので、
         ★どちらの配信でも 必ず在る「ホーム」だけ★ を言う。 */
      note: 'ホームも、同じメールとパスワードで入れます。',
      onLogin: function (user) { afterLogin((user && user.email) || ''); },
    });
    return LOGIN;
  }
  function show() { if (LOGIN) LOGIN.show(); var a = $('app'); if (a) a.hidden = true; }
  function hide() { if (LOGIN) LOGIN.hide(); var a = $('app'); if (a) a.hidden = false; }
  function fail(t) { if (LOGIN) LOGIN.error(t || ''); }

  var NG = function () { return Promise.resolve({ error: { message: '接続設定が読み込めませんでした' } }); };
  if (!hasSupa) {
    mountLogin({ auth: { signInWithPassword: NG, signUp: NG } });
    show();
    fail('この端末では接続設定が読み込めませんでした');
    return;
  }

  var sb = global.supabase.createClient(global.SUPA.url, global.SUPA.key, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    // ★どのアプリから 直したかを 倉庫の 直しの 記録（kyuyo.pay_rireki.app）に 残す 頭＝自己申告の 参考値（判定には 使わない・2026-11-20）
    global: { headers: { 'x-rk-app': 'seikyu' } },
  });
  mountLogin(sb);
  var curEmail = '';

  function header() {
    var w = $('who'); if (w) { w.textContent = curEmail || ''; w.title = curEmail || ''; }
    var o = $('b-logout');
    if (o) o.onclick = function () { sb.auth.signOut().then(function () { location.reload(); }); };
  }

  function afterLogin(email) {
    curEmail = email || curEmail;
    if (!(global.SeikyuApp && global.SeikyuApp.attach)) { hide(); header(); return; }
    global.SeikyuApp.attach(sb).then(function () {
      hide();
      header();
    }).catch(function (e) {
      // ★読めなかったのに画面だけ出さない。何が起きたかを言う。
      fail((global.RakunallyLogin ? global.RakunallyLogin.friendly(e) : (e && e.message)) || '読み込めませんでした');
    });
  }

  /* ★パスワードの再設定の最中は 中へ入れない★（2026-12-07 PWRESET・js/auth.js:113-135 と同じ形）
       メールのリンクは ★開いた瞬間に セッションを作る★ ので、getSession が「入っている」と答え、
       afterLogin → hide() で ★再設定の札ごと 隠していた★（12-07 試験の倉庫で実測＝欄は在るのに見えない）。 */
  function inRecovery() {
    try { return !!(LOGIN && LOGIN.isRecovery && LOGIN.isRecovery()); } catch (e) { return false; }
  }
  /* ★目印は在るのにセッションが無い＝このリンクではもう決められない★（2026-12-07 PWRESET・設計前の叩きの止め）
       履歴から ?pwreset=1# を開いた・1時間過ぎた・電波で読めなかった 等。再設定の札のままだと
       打っても通らず出られない＝★ログインの札へ戻して1文を出す★。判じは URL の字でなくセッションの有無。 */
  function noSessionInRecovery() { if (LOGIN && LOGIN.expired) LOGIN.expired(); else show(); }

  sb.auth.getSession().then(function (r) {
    var s = r && r.data && r.data.session;
    if (inRecovery() && !s) { noSessionInRecovery(); return; }
    if (inRecovery()) { show(); return; }            /* ★再設定が終わるまで 中へ入れない★ */
    if (s) afterLogin((s.user && s.user.email) || ''); else show();
  }).catch(function () { if (inRecovery()) noSessionInRecovery(); else show(); });
  sb.auth.onAuthStateChange(function (_e, s) {
    if (!s) { show(); return; }
    if (inRecovery()) show();                        /* 再設定の最中に 入られない様に */
  });
})(window);
