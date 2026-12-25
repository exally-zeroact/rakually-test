/* rakunally-login.js — Exally 共通のログイン画面
 * ==================================================================
 * 全アプリ（売上管理・代行請求・給料明細…）で同じ見た目・同じ言い方にするための部品。
 * 画面の作りも文言もここが一次情報＝各アプリに書き写さない。
 *
 * 使い方:
 *   <script src="rakunally-login.js"></script>
 *   var LOGIN = RakunallyLogin.mount({
 *     app: "売上管理",          // カードに出すアプリ名
 *     sb: SB,                   // supabase クライアント
 *     onLogin: function (user) {…}, // ログインできたら呼ばれる
 *   });
 *   LOGIN.show();  // ログイン画面を出す
 *   LOGIN.hide();  // 閉じる
 *
 * 出す要素のid（テストや他アプリからも触れるよう固定）:
 *   #loginOv / #loginEmail / #loginPass / #loginErr / #btnLogin / #btnSignup
 */
(function (root) {
  "use strict";

  var CSS_ID = "rakunally-login-css";
  var CSS = [
    ".login-ov{position:fixed;inset:0;background:#eef7f1;z-index:400;display:none;",
    "align-items:center;justify-content:center;overflow:auto;",
    "padding:24px 18px calc(24px + env(safe-area-inset-bottom));}",
    ".login-ov.open{display:flex;}",
    ".login-card{width:100%;max-width:380px;background:#ffffff;border:1px solid #d4eae0;",
    "border-radius:20px;box-shadow:0 6px 22px rgba(30,80,46,.10);padding:26px 20px 22px;",
    "text-align:center;box-sizing:border-box;}",
    ".login-logo{font-family:'DM Mono',ui-monospace,monospace;font-size:27px;letter-spacing:2px;",
    "color:#52b788;}",
    ".login-logo span{font-family:'Noto Sans JP',sans-serif;font-size:11px;letter-spacing:1px;",
    "color:#7aa08c;margin-left:6px;}",
    ".login-title{font-size:15px;font-weight:700;color:#2f5d45;margin:10px 0 2px;}",
    ".login-sub{font-size:12px;color:#7aa08c;margin-bottom:16px;}",
    ".login-inp{width:100%;box-sizing:border-box;font-size:16px;padding:13px 14px;",
    "border:1px solid #d4eae0;border-radius:12px;background:#ffffff;color:#24422f;",
    "margin-bottom:10px;font-family:inherit;outline:none;-webkit-appearance:none;}",
    ".login-inp:focus{border-color:#52b788;}",
    ".login-err{min-height:18px;font-size:12px;color:#c0392b;margin-bottom:6px;white-space:pre-wrap;}",
    /* ログインと新規登録の間の案内。近い方（新規登録）に付いて見えるよう上を空けて下は詰める */
    ".login-mid{font-size:11.5px;color:#7aa08c;line-height:1.9;margin:16px 0 7px;word-break:keep-all;}",
    ".login-note{font-size:11px;color:#7aa08c;line-height:1.7;margin-top:14px;}",
    ".login-btn{width:100%;box-sizing:border-box;font-family:inherit;font-size:14px;",
    "font-weight:700;padding:14px 16px;border-radius:14px;cursor:pointer;border:1px solid transparent;}",
    ".login-btn-main{background:#2f8f5b;color:#ffffff;}",
    ".login-btn-sub{background:#eef7f1;color:#2f8f5b;border-color:#d4eae0;}",
    ".login-btn:disabled{opacity:.55;}",
    /* 再設定の札の［ログイン画面へ戻る］は［これにする］とくっつけない（12-07 絵で見て直した・釦の間に余白） */
    "#btnResetBack{margin-top:10px;}",
    /* ★パスワードを忘れた人の逃げ道★（これが無いと、その人は二度と自分のデータに入れない）
       押せる物なので色を付ける。見た目は Rakunally の緑のまま＝他アプリから持ってこない。 */
    ".login-forgot{background:none;border:0;padding:8px 4px 0;margin-top:12px;font-family:inherit;",
    "font-size:12px;color:#2f8f5b;text-decoration:underline;cursor:pointer;}",
    ".login-forgot:disabled{opacity:.55;}",
    /* ★細いスマホ（〜340px）★ 280px で「パスワード（6文字以上）」の見本の字が欄から はみ出していた（12-08 MIKIRE-ALL）
       ＝麻雀で通った形と同じ：外の余白と札の余白だけ詰める（字は 16px のまま） */
    "@media (max-width:340px){.login-ov{padding-left:10px;padding-right:10px;}",
    ".login-card{padding-left:14px;padding-right:14px;}}",
  ].join("");

  function injectCss() {
    if (document.getElementById(CSS_ID)) return;
    var st = document.createElement("style");
    st.id = CSS_ID;
    st.textContent = CSS;
    document.head.appendChild(st);
  }

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // 出す言葉は全アプリ共通。生のエラー文をそのまま見せない。
  /* ★使えないリンクで来た人への1文★（2026-12-07 PWRESET）＝打っても通らない窓に閉じ込めない */
  var EXPIRED_MSG = "このリンクは使えません（期限切れか使用済み）。もう一度［パスワードを忘れた］から送ってください";
  /* ★再設定の札が言う3つ★（2026-12-25 PWRESET-HITO）㋐まだ送っていない ㋑このリンクでは出来ない ㋒送ったが返事が無い */
  var AMI_MSG = "つながりませんでした。電波の良い所で、このページを読み直してください。";
  var DAME_MSG = "このリンクでは変えられませんでした。下の「パスワードを忘れた」から、もう一度メールを送ってください。";
  var MACHI_MSG = "変わったか、まだ分かりません。新しいパスワードでログインできるか試してください。";
  /* ★網のせいか★＝待てば通る物だけ true（リンクが欠けている・券が無効 は false） */
  function net(e) {
    var n = e && e.name;
    if (n === "AuthRetryableFetchError") return true;
    return n === "AuthApiError" && (e.status === 429 || e.status >= 500);
  }
  function friendly(e) {
    var m = String((e && e.message) || e || "");
    if (/Auth session missing/i.test(m)) return EXPIRED_MSG;
    if (/should be different/i.test(m)) return "前と違うパスワードにしてください";
    if (/Invalid login credentials/i.test(m)) return "メールかパスワードが違います";
    if (/User already registered/i.test(m))
      return "そのメールはもう登録されています。ログインしてください";
    if (/Password should be at least/i.test(m)) return "パスワードは6文字以上にしてください";
    if (/Email not confirmed/i.test(m))
      return "メールの確認がまだです。届いたメールを開いてください";
    if (/Failed to fetch|NetworkError|fetch failed/i.test(m))
      return "つながりませんでした。電波を確かめてください";
    return m;
  }

  /* ★再設定の札を出すのは「リンクの人」が居るタブだけ★（2026-12-25 PWRESET-HITO）
       リンクの人＝メールのリンク（#access_token）の券に書いてある人。★今ログインしている人からは決めない★
       前は 目印の字と Supabase の合図でも出していた＝合図は全部のタブに届くので 関係ないタブにも札が出て、
       別のタブで入った B のパスワードが 残った札で変わった。
     ★この部品は createClient より前に読む★（Supabase が # を読んで消す前に見る・給与は store.js の上） */
  var RESET_MARK = "pwreset=1";
  var KEY_HITO = "rakunally-pw-hito";   /* リンクの人＋券の指紋（読み直しても残す・このタブだけ） */
  var KEY_SUMI = "rakunally-pw-sumi";   /* 使い終わった券の指紋（端末の「戻る」で札を出さない） */
  var hito = null;                      /* { s:人, f:指紋 }。sessionStorage が使えない端末は この画面の中だけ */
  var sumi = [];
  var kigen = false;                    /* 使えないリンクで開いた＝札に「期限切れ」を出す */
  function shimau(k, v) {
    try {
      if (v == null) root.sessionStorage.removeItem(k);
      else root.sessionStorage.setItem(k, JSON.stringify(v));
    } catch (e) { /* 使えない端末 */ }
  }
  function dasu(k) {
    try { return JSON.parse(root.sessionStorage.getItem(k)); } catch (e) { return null; }
  }
  function param(ji, k) {
    var m = new RegExp("(?:^|[#&?])" + k + "=([^&]*)").exec(String(ji || ""));
    return m ? m[1] : "";
  }
  function mark(ji) { return param(ji, "pwreset") === "1"; }
  /* 券の中の人（sub）。読めなければ "" */
  function subOf(token) {
    try {
      var b = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
      while (b.length % 4) b += "=";
      var v = JSON.parse(root.atob(b)).sub;
      return typeof v === "string" ? v : "";
    } catch (e) { return ""; }
  }
  /* 券の指紋（券そのものは しまわない） */
  function yubi(token) {
    var a = 5381, b = 52711;
    for (var i = 0; i < token.length; i++) {
      a = (Math.imul(a, 33) ^ token.charCodeAt(i)) >>> 0;
      b = (Math.imul(b, 31) + token.charCodeAt(i)) >>> 0;
    }
    return a.toString(36) + "-" + b.toString(36) + "-" + token.length;
  }
  function isRecovery() { return !!hito; }
  function hitoIre(v) { hito = v; shimau(KEY_HITO, v); }
  // 目印と 再設定の # を消す（再読み込みで また再設定画面が出るのを防ぐ）。他の ? と # は残す
  function cleanUrl() {
    try {
      var q = String(location.search || "").replace(/^\?/, "").split("&")
        .filter(function (x) { return x && x !== RESET_MARK; }).join("&");
      var h = String(location.hash || "");
      if (mark(h) || /[#&](access_token|type=recovery|error|error_code|error_description)(=|&|$)/.test(h)) h = "";
      history.replaceState(null, "", location.pathname + (q ? "?" + q : "") + h);
    } catch (e) { /* 消せなくても 動きは止めない */ }
  }
  /* ★再設定を終える唯一の口★＝人・目印・# を消し、券を使い終わりにする */
  function owari() {
    if (hito && hito.f && sumi.indexOf(hito.f) < 0) { sumi.push(hito.f); shimau(KEY_SUMI, sumi); }
    hitoIre(null);
    cleanUrl();
  }
  /* 使い終わりの券が URL に在れば消す（端末の「戻る」・同じリンクをもう1度） */
  function sumiNoKen() {
    var at = param(location.hash, "access_token");
    if (!at || sumi.indexOf(yubi(at)) < 0) return false;
    cleanUrl();
    return true;
  }
  /* 読んだ時に1回だけ：このタブは 誰の再設定か */
  function hajime() {
    var h = String(location.hash || ""), q = String(location.search || "");
    var m = mark(q) || mark(h), type = param(h, "type") || param(q, "type"), at = param(h, "access_token");
    var v = dasu(KEY_SUMI);
    if (Array.isArray(v)) sumi = v;
    /* Supabase が「使えない」と返した印（12-07 実測：?pwreset=1#error=access_denied&error_code=otp_expired&…） */
    if ((m || type === "recovery") && (param(h, "error") || param(h, "error_code") || param(q, "error") || param(q, "error_code"))) {
      kigen = true; hitoIre(null); cleanUrl(); return;
    }
    if (at && sumiNoKen()) { hitoIre(null); return; }
    if (at && (type === "recovery" || (m && !type))) {
      var s = subOf(at);
      if (!s) { hitoIre(null); cleanUrl(); return; }
      hitoIre({ s: s, f: yubi(at) });
      /* 目印は ? に足す（# は Supabase が空にする＝読み直しで拾えない） */
      if (!mark(q)) {
        try { history.replaceState(null, "", location.pathname + (q.length > 1 ? q + "&" : "?") + RESET_MARK + h); } catch (e) { /* 足せない端末は 読み直すと普通の起動 */ }
      }
      return;
    }
    if (m && !at) {                      /* 目印だけ＝読み直し */
      v = dasu(KEY_HITO);
      if (v && v.s) hito = v; else { kigen = true; cleanUrl(); }
      return;
    }
    hitoIre(null);                       /* ふつうの起動・別の入口へ移ったタブ */
  }
  try {
    if (root.location && root.document) {
      hajime();
      root.addEventListener("popstate", function () { try { sumiNoKen(); } catch (e) { /* 読めない */ } });
    }
  } catch (e) { /* 判じられない端末は ふつうのログイン */ }

  function mount(opt) {
    var o = opt || {};
    var sb = o.sb;
    injectCss();

    var ov = document.getElementById("loginOv");
    if (!ov) {
      ov = document.createElement("div");
      ov.className = "login-ov";
      ov.id = "loginOv";
      document.body.appendChild(ov);
    }
    /* ★登録の直後に袋小路にしない★（2026-08-21 実機で読んで見つけた）
       いままで：確認メールが要る設定だと session が無いのに そのままログインを試し、
       失敗して「登録できました。そのままログインしてください」と出していた。
       ＝★まだ入れないのに『入ってください』と言う★ので 何度でも失敗する。
       これから：session が無い＝確認メールを送った、と分かるので ★待ち画面を出す★。 */
    function cardHTML(){ return ''+
      '<div class="login-card">' +
      /* ★客が読む字はここだけ替える（2026-08-17 司さん「Rakually は別アプリ」）。
           ファイル名と中の仕組み(SMTP・確認メールの分岐)は据え置き＝1行だけ。 */
      '<div class="login-logo">Rakunally <span>ラクナリー</span></div>' +
      '<div class="login-title">' +
      esc(o.app || "") +
      "</div>" +
      '<div class="login-sub">メールでログイン</div>' +
      '<input class="login-inp" id="loginEmail" type="email" inputmode="email" ' +
      'autocomplete="email" placeholder="メールアドレス">' +
      '<input class="login-inp" id="loginPass" type="password" ' +
      'autocomplete="current-password" placeholder="パスワード（6文字以上）">' +
      '<div class="login-err" id="loginErr"></div>' +
      '<button class="login-btn login-btn-main" type="button" id="btnLogin">ログイン</button>' +
      /* ★出来ない物のボタンは見せない★＝倉庫がこの機能を持っている時だけ出す */
      (sb && sb.auth && sb.auth.resetPasswordForEmail
        ? '<div><button class="login-forgot" type="button" id="btnForgot">パスワードを忘れた</button></div>'
        : "") +
      // 折り返しの位置は自分で決める（機種任せだと語の途中で割れる）
      '<div class="login-mid">はじめての方は、メールとパスワードを<br>' +
      "入力してから新規登録ボタンを押して下さい</div>" +
      '<button class="login-btn login-btn-sub" type="button" id="btnSignup">新規登録</button>' +
      '<div class="login-note">' +
      esc(o.note || "一度ログインすれば、次からは自動で入れます。") +
      "</div>" +
      "</div>"; }

    function confirmHTML(email){ return ''
      + '<div class="login-card" id="loginConfirmSent">'
      + '<div class="login-logo">Rakunally <span>ラクナリー</span></div>'
      + '<div class="login-title">確認メールを送りました</div>'
      + '<div class="login-sub">' + esc(email) + '</div>'
      + '<div class="login-mid">このメールに届いた リンクを押すと 登録が終わります。<br>'
      + '押してから ここへ戻って ログインしてください。</div>'
      + '<button class="login-btn login-btn-sub" type="button" id="btnBackLogin">ログイン画面へ戻る</button>'
      + '<div class="login-note">メールが見つからない時は、迷惑メールの箱も見てください。</div>'
      + '</div>'; }

    /* ★パスワードを忘れた（2026-08-23）★
       メールが本当に届くようになったので、逃げ道を作る。
       ①送った … 送った事だけを言う（「その住所が登録されているか」は言わない＝当てられてしまう）
       ②戻ってきた … 新しいパスワードを決める画面。決めるまでログイン画面に戻さない。 */
    function sentHTML(email){ return ''
      + '<div class="login-card" id="loginResetSent">'
      + '<div class="login-logo">Rakunally <span>ラクナリー</span></div>'
      + '<div class="login-title">パスワードの再設定メールを送りました</div>'
      + '<div class="login-sub">' + esc(email) + '</div>'
      + '<div class="login-mid">このメールに届いた リンクを押すと<br>'
      + '新しいパスワードを決める画面が開きます。</div>'
      + '<button class="login-btn login-btn-sub" type="button" id="btnBackLogin">ログイン画面へ戻る</button>'
      + '<div class="login-note">メールが見つからない時は、迷惑メールの箱も見てください。</div>'
      + '</div>'; }

    function resetHTML(){ return ''
      + '<div class="login-card" id="loginReset">'
      + '<div class="login-logo">Rakunally <span>ラクナリー</span></div>'
      + '<div class="login-title">新しいパスワードを決める</div>'
      + '<div class="login-sub">6文字以上</div>'
      + '<input class="login-inp" id="loginNew" type="password" '
      + 'autocomplete="new-password" placeholder="新しいパスワード">'
      + '<div class="login-err" id="loginResetErr"></div>'
      + '<button class="login-btn login-btn-main" type="button" id="btnSetPass">これにする</button>'
      /* ★戻る道を必ず置く★（12-07 PWRESET）＝何が起きても この札に閉じ込めない */
      + '<button class="login-btn login-btn-sub" type="button" id="btnResetBack">ログイン画面へ戻る</button>'
      + '</div>'; }

    function showLoginForm(){ ov.innerHTML = cardHTML(); bindCard(); }
    function showConfirmSent(email){
      ov.innerHTML = confirmHTML(email);
      document.getElementById("btnBackLogin").onclick = showLoginForm;
    }
    function showResetSent(email){
      ov.innerHTML = sentHTML(email);
      document.getElementById("btnBackLogin").onclick = showLoginForm;
    }
    function showResetForm(){ ov.innerHTML = resetHTML(); bindReset(); show(); }

    var $ = function (id) {
      return document.getElementById(id);
    };
    /* ★札(カード)を差し替える作りなので、今 出ていない部品を触りに行かない★
       （再設定の札には loginErr も loginPass も無い＝素で触ると そこで止まる） */
    function err(msg) {
      var e = $("loginErr");
      if (e) e.textContent = msg || "";
    }
    function busy(on) {
      ["btnLogin", "btnSignup", "btnForgot"].forEach(function (id) {
        var b = $(id);
        if (b) b.disabled = on;
      });
    }
    function ok(user) {
      err("");
      var p = $("loginPass");
      if (p) p.value = "";
      hide();
      if (o.onLogin) o.onLogin(user);
    }
    function show() {
      ov.classList.add("open");
    }
    function hide() {
      ov.classList.remove("open");
    }

    async function login() {
      var email = $("loginEmail").value.trim();
      var pass = $("loginPass").value;
      if (!email || !pass) {
        err("メールとパスワードを入れてください");
        return;
      }
      err("");
      busy(true);
      var r = await sb.auth.signInWithPassword({ email: email, password: pass });
      busy(false);
      if (r.error) {
        err(friendly(r.error));
        return;
      }
      ok(r.data.user);
    }

    async function signup() {
      var email = $("loginEmail").value.trim();
      var pass = $("loginPass").value;
      if (!email || pass.length < 6) {
        err("メールと、6文字以上のパスワードを入れてください");
        return;
      }
      err("");
      busy(true);
      var r = await sb.auth.signUp({ email: email, password: pass });
      if (r.error) {
        busy(false);
        err(friendly(r.error));
        return;
      }
      // メール確認オフのときは、登録の直後にそのまま入れる
      if (r.data.session) {
        busy(false);
        ok(r.data.user);
        return;
      }
      /* ★ここで もう一度ログインを試さない★＝確認が済むまで必ず失敗する（袋小路） */
      busy(false);
      showConfirmSent(email);
    }

    async function forgot() {
      var email = $("loginEmail").value.trim();
      if (!email) {
        err("メールアドレスを入れてから押してください");
        return;
      }
      err("");
      busy(true);
      /* ★戻り先に自分で目印を付ける★＝Supabase の付け方（# か ? か type=recovery）が
         版で変わっても、こちらで拾えるようにする。
         ★このURLは倉庫の「戻ってよい一覧」に入っていないと弾かれる★（2026-08-23 に登録済） */
      var back = location.origin + location.pathname + "?" + RESET_MARK;
      var r = await sb.auth.resetPasswordForEmail(email, { redirectTo: back });
      busy(false);
      if (r && r.error) {
        err(friendly(r.error));
        return;
      }
      showResetSent(email);
    }

    /* ★決める★（2026-12-25 PWRESET-HITO）＝★今ログインしている人がリンクの人の時だけ 倉庫へ送る★
         ban＝この札の番号。札を替えた・諦めた 後に着いた返事は 何もしない（諦めた後に送らない） */
    var okuri = false, ban = 0;
    function fudaErr(msg) { var e = $("loginResetErr"); if (e) e.textContent = msg || ""; }
    function kagi(kimeru, modoru) {
      if ($("btnSetPass")) $("btnSetPass").disabled = !kimeru;
      if ($("btnResetBack")) $("btnResetBack").disabled = !modoru;
    }
    function modosu(msg) { okuri = false; kagi(true, true); fudaErr(msg); }
    async function setNewPass() {
      if (okuri || !isRecovery()) return;
      var pw = $("loginNew").value;
      if (!pw || pw.length < 6) {
        fudaErr("6文字以上で決めてください");
        return;
      }
      fudaErr("");
      okuri = true;
      kagi(false, false);
      var kono = ++ban, au = (sb && sb.auth) || {}, dare = "", e = null, r;
      var tokei = setTimeout(function () { if (kono === ban) { ban++; modosu(AMI_MSG); } }, 29000);
      try {
        if (au.initialize && au.getSession && au.updateUser) {
          r = await au.initialize();
          e = r && r.error;
          if (!e) {
            r = await au.getSession();
            e = r && r.error;
            var u = r && r.data && r.data.session && r.data.session.user;
            dare = (u && u.id) || "";
          }
        }
      } catch (x) { e = x || {}; }
      clearTimeout(tokei);
      if (kono !== ban) return;
      if (net(e)) { modosu(AMI_MSG); return; }
      if (e || !dare || dare !== hito.s) { expired(DAME_MSG); return; }
      /* ここから先は倉庫に届いているかもしれない＝30秒返事が無くても 2本目は送らせない */
      tokei = setTimeout(function () { if (kono === ban) { kagi(false, true); fudaErr(MACHI_MSG); } }, 30000);
      try { r = await au.updateUser({ password: pw }); } catch (x) { r = { error: x || {} }; }
      clearTimeout(tokei);
      if (kono !== ban) return;
      if (r && r.error) { modosu(friendly(r.error)); return; }
      okuri = false;
      owari();
      showLoginForm();                   /* 隠れた札を残さない＝後で札が出る時は ログインの札 */
      // 決め終わった時点で もう入れている＝ログイン画面に戻さない
      ok((r && r.data && r.data.user) || null);
    }

    function bindCard() {
      $("btnLogin").onclick = login;
      $("btnSignup").onclick = signup;
      if ($("btnForgot")) $("btnForgot").onclick = forgot;
      $("loginPass").onkeydown = function (ev) {
        if (ev.key === "Enter") login();
      };
    }
    /* ★再設定をやめてログインの札へ★（使えないリンク・セッションが無い・自分で戻る）
       ＝目印も # も消す＝再読み込みでまた再設定の札にならない。msg が在れば札に出す。 */
    function expired(msg) {
      ban++;
      okuri = false;
      owari();
      showLoginForm();
      show();
      if (msg) err(msg);
    }
    function bindReset() {
      $("btnSetPass").onclick = setNewPass;
      if ($("btnResetBack")) $("btnResetBack").onclick = function () { expired(""); };
      $("loginNew").onkeydown = function (ev) {
        if (ev.key === "Enter") setNewPass();
      };
    }

    if (kigen) expired(EXPIRED_MSG);
    else if (isRecovery()) showResetForm();
    else showLoginForm();
    /* ★券が無い と auth.js が言った時★＝網のせいなら 札も # も残す（読み直せば 同じリンクで決められる） */
    async function kenNashi() {
      show();
      if (isRecovery() && sb && sb.auth && sb.auth.initialize) {
        var kono = ban, e = null;
        try { var r = await sb.auth.initialize(); e = r && r.error; } catch (x) { e = x; }
        if (!isRecovery() || okuri || kono !== ban) return;   /* 待つ間に 決めた・戻った */
        if (net(e)) { fudaErr(AMI_MSG); return; }
      }
      expired(EXPIRED_MSG);
    }

    /* expired()＝auth.js が「目印は在るのにセッションが無い」と分かった時に呼ぶ（12-07 PWRESET） */
    return { show: show, hide: hide, error: err, el: ov, isRecovery: isRecovery,
             expired: function () { kenNashi(); } };
  }

  root.RakunallyLogin = { mount: mount, friendly: friendly };
})(typeof window !== "undefined" ? window : this);
