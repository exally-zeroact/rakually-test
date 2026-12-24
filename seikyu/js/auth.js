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
  /* ★この 画面を 最初に 開いた 人★（画面の 中だけ・読み直すと 空） */
  var HITO = null;
  function idOf(u) { return String((u && u.id) || ''); }
  function mountLogin(sbForLogin) {
    if (LOGIN) return LOGIN;
    LOGIN = global.RakunallyLogin.mount({
      app: '請求書',
      sb: sbForLogin,
      /* ★この配信に在る物だけ 名前を出す★（2026-08-26 本番で実測して見つけた）
         請求書の画面から 給与が在るかは見えない（別の画面）ので、
         ★どちらの配信でも 必ず在る「ホーム」だけ★ を言う。 */
      note: 'ホームも、同じメールとパスワードで入れます。',
      onLogin: function (user) {
        /* ★別の 人なら 画面を 丸ごと 読み直す★（2026-12-25 件HITO）＝前の 人の 打ちかけ・角印・口座・返事待ちの 発行を 1つも 残さない。
           誰か 読めない 時も 読み直す側へ（読み直した 後は HITO が 空＝その人として 開く・回り続けない） */
        var id = idOf(user);
        if (HITO && id !== HITO) { LOGIN.show(); location.reload(); return; }
        if (id) HITO = id;
        afterLogin((user && user.email) || '');
      },
    });
    return LOGIN;
  }
  function show() { if (LOGIN) LOGIN.show(); var a = $('app'); if (a) a.hidden = true; }
  function hide() { if (LOGIN) LOGIN.hide(); var a = $('app'); if (a) a.hidden = false; }
  function fudaDeteru() { return !!(LOGIN && LOGIN.el && LOGIN.el.classList.contains('open')); }

  /* ═══ ★黙って 消さない★（件HITO）═══ 中身・相手の 名前は 言わない（次の 人が 見る 札） */
  var DERU = false;                 /* ［ログアウト］を 自分で 押した 時は 今まで通り */
  function mada() { try { return !!(global.SeikyuApp && global.SeikyuApp.uchikake && global.SeikyuApp.uchikake()); } catch (e) { return true; } }
  /* 札の 字の 欄とは 別の 1行（パスワード違いの 字で 消えない）。札は 描き直される ので 見張って 付け直す */
  function madaNoFuda() {
    var el = LOGIN && LOGIN.el; if (!el) return;
    var ima = $('hito-mada'), er = $('loginErr');
    if (!(HITO && !DERU && fudaDeteru() && er && mada())) { if (ima) ima.parentNode.removeChild(ima); return; }
    if (ima) return;
    var d = document.createElement('div');
    d.id = 'hito-mada'; d.style.cssText = 'font-size:14px;line-height:1.6;text-align:left;margin:8px 0;';
    d.textContent = 'まだ 保存していない 請求書が 在ります。前と 同じ メールで 入ると 続きから 打てます。別の メールで 入ると 消えます。';
    er.parentNode.insertBefore(d, er);
  }

  /* ═══ ★別の タブで 別の 人に 替わった★ ═══ 読み直しは 人が 押す（打ちかけを 勝手に 消さない）。重なりは 一番上（送る帯 1000・札 400） */
  function makuKesu() { var m = $('hito-maku'); if (m) m.parentNode.removeChild(m); return !!m; }
  function makuDasu() {
    var a = $('app'); if (a) a.hidden = true;
    if ($('hito-maku')) return;
    try { if (document.activeElement) document.activeElement.blur(); } catch (e) { /* 焦点が 無い */ }
    var m = document.createElement('div');
    m.id = 'hito-maku'; m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true');
    m.style.cssText = 'position:fixed;top:0;left:0;right:0;bottom:0;z-index:2000;background:#fff;overflow:auto;padding:24px 16px;box-sizing:border-box;text-align:center;';
    var d = document.createElement('div'); d.style.cssText = 'max-width:420px;margin:15vh auto 16px;font-size:16px;line-height:1.7;text-align:left;';
    d.textContent = '別の メールで ログイン されました。'
      + (mada() ? '開き直すと まだ 保存していない 請求書は 消えます。前の メールで 入り直すと 続きから 打てます。' : '');
    var b = document.createElement('button'); b.type = 'button'; b.id = 'hito-hiraku'; b.className = 'btn'; b.textContent = '開き直す';
    b.onclick = function () { location.reload(); };
    m.appendChild(d); m.appendChild(b); document.body.appendChild(m);
    b.focus();
  }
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
  try { new MutationObserver(madaNoFuda).observe(LOGIN.el, { childList: true }); } catch (e) { /* 見張れない 端末は 出た 時の 1回だけ */ }
  var curEmail = '';

  function header() {
    var w = $('who'); if (w) { w.textContent = curEmail || ''; w.title = curEmail || ''; }
    var o = $('b-logout');
    if (o) o.onclick = function () { DERU = true; sb.auth.signOut().then(function () { location.reload(); }); };
  }

  function afterLogin(email) {
    curEmail = email || curEmail;
    if (!(global.SeikyuApp && global.SeikyuApp.attach)) { hide(); header(); return; }
    global.SeikyuApp.attach(sb, HITO).then(function () {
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
    if (s) { HITO = HITO || idOf(s.user) || null; afterLogin((s.user && s.user.email) || ''); } else show();
  }).catch(function () { if (inRecovery()) noSessionInRecovery(); else show(); });
  sb.auth.onAuthStateChange(function (_e, s) {
    if (!s) { makuKesu(); show(); madaNoFuda(); return; }
    if (inRecovery()) { show(); return; }            /* 再設定の最中に 入られない様に */
    var id = idOf(s.user);
    if (!HITO || !id) return;
    if (id !== HITO) { makuDasu(); return; }
    /* 同じ 人に 戻った＝幕を 外して 続きから。トークンの 更新だけの 時は 何も 起きない */
    if (makuKesu() && !fudaDeteru()) { var a = $('app'); if (a) a.hidden = false; }
    /* 札が 出た ままなら（別の タブで 入り直した）入れる。この タブで 押した 時は 札の 方（onLogin）が 先に 閉じる */
    if (fudaDeteru()) setTimeout(function () {
      var b = $('btnLogin');
      if (!fudaDeteru() || $('hito-maku') || inRecovery() || (b && b.disabled)) return;
      sb.auth.getSession().then(function (r) {
        var x = r && r.data && r.data.session;
        if (x && idOf(x.user) === HITO && fudaDeteru()) { LOGIN.hide(); afterLogin((x.user && x.user.email) || ''); }
      }).catch(function () { /* 札の まま＝手で 入れる */ });
    }, 300);
  });
})(window);
