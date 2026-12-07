/* auth.js — ログイン(メール+パスワード/Supabase auth) ＋ 利用権ゲート。hub.js の後に読み込む。
 * Kyually(payslip-app/js/auth.js)と同じ流儀・同じ倉庫・★同じアカウント★＝1ログインで両方使える。
 * Supabase未設定(window.SUPA や supabase-js が無い)なら、ログイン画面を出したまま何もしない
 *   ＝中身を1バイトも出さない(未ログインでデータ画面を見せない)。
 */
(function (global) {
  'use strict';
  var hasSupa = !!(global.SUPA && global.SUPA.url && global.SUPA.key && global.supabase);

  // ログイン画面は全アプリ共通の部品(js/rakunally-login.js)。見た目も文言もそこが一次情報。
  var LOGIN = null;
  var ov = null;
  /* ★別の画面へ行くタイルの名前★（a.tile だけ＝共有データは同じ画面の中なので button）。
     ここに名前を書かない事で、★配信に無い物の名前が 客の字に混ざらない★。 */
  function appNames() {
    var t = document.querySelectorAll('a.tile .tile-t');
    var out = [];
    for (var i = 0; i < t.length; i++) {
      var s = (t[i].textContent || '').trim();
      if (s) out.push(s);
    }
    return out;
  }
  function mountLogin(sbForLogin) {
    if (LOGIN) return LOGIN;
    LOGIN = global.RakunallyLogin.mount({
      app: 'ホーム',
      sb: sbForLogin,
      /* ★この配信に在る物だけ 名前を出す★（2026-08-26 本番で実測して見つけた）
         本番(rakually)は 請求書だけ＝ここに他の画面の名前を書くと ★無い物の名前★になる。
         ⇒ ★名前を ここに書かない★。入口に出ているタイルの字を そのまま使う。
            （if で切り替えるだけだと ★使わない方の名前が この中に残る★＝見張りが赤にする） */
      note: appNames().join('・') + 'も、同じメールとパスワードで入れます。',
      onLogin: function (user) { afterLogin((user && user.email) || ''); }
    });
    ov = LOGIN.el;
    return LOGIN;
  }

  function $(id) { return document.getElementById(id); }
  // ★中身(.app)はログインが済むまで hidden のまま＝未ログインで画面を見せない
  function show() { if (LOGIN) LOGIN.show(); var a = $('app'); if (a) a.hidden = true; }
  function hide() { if (LOGIN) LOGIN.hide(); var a = $('app'); if (a) a.hidden = false; }
  function msg(t, err) { if (err && LOGIN) LOGIN.error(t || ''); }
  function jpErr(s) {
    if (global.RakunallyLogin) return global.RakunallyLogin.friendly({ message: s });
    s = String(s || '');
    if (/Invalid login/i.test(s)) return 'メールかパスワードが違います';
    if (/already registered|User already/i.test(s)) return 'このメールは登録済みです。ログインしてください';
    if (/at least 6/i.test(s)) return 'パスワードは6文字以上にしてください';
    if (/valid email/i.test(s)) return 'メールアドレスの形式が正しくありません';
    if (/Failed to fetch|NetworkError/i.test(s)) return 'ネットに繋がりませんでした';
    return s;
  }

  var NG = function () {
    return Promise.resolve({ error: { message: '接続設定が読み込めませんでした' } });
  };
  if (!hasSupa) {
    mountLogin({ auth: { signInWithPassword: NG, signUp: NG } });
    show();
    msg('この端末では接続設定が読み込めませんでした', true);
    return;
  }

  // ★どのアプリから 直したかを 倉庫の 直しの 記録（kyuyo.pay_rireki.app）に 残す 頭＝自己申告の 参考値（判定には 使わない・2026-11-20）
  var sb = global.supabase.createClient(global.SUPA.url, global.SUPA.key, { global: { headers: { 'x-rk-app': 'hub' } } });
  mountLogin(sb);
  var APP = 'suite';
  var curEmail = '';

  // 利用権ゲート: 停止なら使わせない。取れなかった時は"締めない"(誤ロックで締め出さない)
  function gateCheck(sd) {
    if (!(sd && global.Access)) return Promise.resolve({ ok: true, reason: 'nogate' });
    return sd.entitlements.get(APP).then(function (acc) {
      if (!acc) return sd.entitlements.ensure(APP).then(function () { return { ok: true, reason: 'new' }; });
      return global.Access.accessState(acc);
    }).catch(function () { return { ok: true, reason: 'error' }; });
  }

  function showLock() {
    var m = (global.Access && global.Access.lockMessage) ? global.Access.lockMessage() : { title: 'このアカウントは現在ご利用いただけません', body: '' };
    /* ★客が読む字＝Rakunally（2026-08-17）。ここはログイン画面の共通部品を通らない道（停止のお知らせ）★ */
    ov.innerHTML = '<div class="login-card"><div class="login-logo">Rakunally <span>ラクナリー</span></div>'
      + '<div class="login-mid" style="color:#92500A;font-weight:700">' + m.title + '</div>'
      + (m.body ? '<div class="login-note">' + m.body + '</div>' : '')
      + '<button class="login-btn login-btn-sub" style="margin-top:14px" id="auth-lock-out" type="button">別のアカウントでログイン</button></div>';
    show();
    var lo = $('auth-lock-out'); if (lo) lo.onclick = function () { sb.auth.signOut().then(function () { location.reload(); }); };
  }

  function showHeader() {
    var h = $('hd-user'); if (!h) return;
    // メールは1行で省略表示(誰で入っているか分かればよい)＋ログアウトは常に見える位置に
    h.innerHTML = '<span class="hd-mail" title="' + (curEmail || '') + '">' + (curEmail || '') + '</span>'
      + '<span class="hd-out" id="auth-logout">ログアウト</span>';
    var lo = $('auth-logout');
    if (lo) lo.onclick = function () { sb.auth.signOut().then(function () { location.reload(); }); };
  }

  function afterLogin(email) {
    curEmail = email || curEmail;
    if (!(global.Hub && global.Hub.attach)) { hide(); return; }
    global.Hub.attach(sb).then(function (sd) {
      return gateCheck(sd).then(function (gate) {
        if (gate && !gate.ok) { showLock(); return; }   // 停止アカウント=中身を触らせない
        hide();
        showHeader();
      });
    }).catch(function (e) { msg(jpErr(e && e.message), true); });
  }

  /* ★パスワードの再設定の最中は 中へ入れない★（司さん 2026-08-31
       「再設定でメール送ったら 開いた瞬間は 新しいパスワードを打つ画面になるけど
         打とうとしたら この画面に入って パスワード設定できん」）
     ★なぜ そうなっていたか★
       メールの合図（recovery）は ★その場で セッションを作る★。
       だから getSession() が「入っている」と答え、afterLogin → hide() で
       ★再設定の画面ごと 消していた★（打つ前に 消える）。
     ⇒ ★再設定の最中は セッションが在っても ログインの画面（＝再設定の欄）を 出したまま★。
       決め終われば login 側が ok() を呼ぶので、そこで 中へ入る。 */
  function inRecovery() {
    try { return !!(LOGIN && LOGIN.isRecovery && LOGIN.isRecovery()); } catch (e) { return false; }
  }

  // 起動時: セッションがあればそのまま、無ければログイン画面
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
