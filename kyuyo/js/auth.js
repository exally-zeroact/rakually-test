/* auth.js — ログイン(メール+パスワード/Supabase auth)。app.js/store.jsの後に読み込む。
 * Supabase未設定(window.Store.auth無し)なら何もしない＝localStorageのみで動作。
 * ログイン後: クラウドに既存データがあれば読込、無ければ今のローカル状態をクラウドへ初回保存(移行)。
 */
(function(){
  'use strict';
  if(!(window.Store && Store.auth)) return; // クラウド未設定→ログイン不要
  var A=Store.auth;

  // ログイン画面は全アプリ共通の部品(js/rakunally-login.js)。見た目も文言もそこが一次情報。
  var LOGIN = window.RakunallyLogin.mount({
    app: '給与',
    // Store.auth を supabase と同じ形にして渡す
    sb: { auth: {
      signInWithPassword: function(c){ return A.signIn(c.email, c.password); },
      signUp: function(c){ return A.signUp(c.email, c.password); },
      /* ★パスワードの再設定（2026-12-07 PWRESET）★＝これが無いと［パスワードを忘れた］が出ず、
         メールのリンクで戻っても 新しいパスワードを決められない（updateUser が無い）。 */
      resetPasswordForEmail: A.resetPassword ? function(email,opt){ return A.resetPassword(email,opt); } : undefined,
      updateUser: A.updatePassword ? function(attrs){ return A.updatePassword(attrs); } : undefined,
      onAuthStateChange: A.onEvent ? function(cb){ return A.onEvent(cb); } : undefined,
      /* ★決める前に「今の人」を確かめる口★（2026-12-25 PWRESET-HITO）＝無ければ 部品は送らない */
      initialize: A.initialize ? function(){ return A.initialize(); } : undefined,
      getSession: A.getSession ? function(){ return A.getSession(); } : undefined
    } },
    note: 'ログインすると、どの端末でも同じ内容で使えます。',
    onLogin: function(user){ fudaKara(user); }
  });
  var ov = LOGIN.el;

  function $(id){ return document.getElementById(id); }
  /* ★この 頁の 人は store.js が 1つだけ 持つ★（2026-12-25 件KYUYO-HITO）。幕の 間は 札を 出さない */
  function kawatta(){ return !!(Store.hitoKawatta && Store.hitoKawatta()); }
  function show(){ if(kawatta()) return; LOGIN.show(); }
  function hide(){ LOGIN.hide(); }
  function msg(t,err){ if(err) LOGIN.error(t||''); }
  function jpErr(s){ if(window.RakunallyLogin) return RakunallyLogin.friendly({message:s});
    /* eslint-disable-next-line no-unreachable */ s=String(s||''); if(/Invalid login/i.test(s))return 'メールかパスワードが違います'; if(/already registered|User already/i.test(s))return 'このメールは登録済みです。ログインしてください'; if(/at least 6/i.test(s))return 'パスワードは6文字以上にしてください'; if(/valid email/i.test(s))return 'メールアドレスの形式が正しくありません'; return s; }

  var curEmail='';
  // プラン状態ゲート: 停止/期限切れなら利用させない。取得失敗やAccess未読込時は"締めない"(誤ロック回避)。
  function gateCheck(){
    if(!(Store.getAccount && window.Access)) return Promise.resolve({ ok:true, reason:'nogate' });
    return Store.getAccount().then(function(acc){
      if(!acc){ // 行が無い=初回=trialを自動作成してopen
        return (Store.ensureAccount?Store.ensureAccount():Promise.resolve()).then(function(r){ return (r && r.hito) ? { ok:false, hito:true } : { ok:true, reason:'new' }; });   // hito＝関所の間に別の人に替わった
      }
      return Access.accessState(acc);
    }).catch(function(){ return { ok:true, reason:'error' }; });
  }
  /* 札から：まだ 誰も いない＝今の 道／同じ 人＝続き／違う・読めない＝幕と 同じ 止めを 立てて 読み直す（幕が 出て いても） */
  function fudaKara(user){
    var id=String((user && user.id) || ''), h=Store.hito ? Store.hito() : null;
    if(h && id!==h){ Store.hitoTomeru(); location.reload(); return; }
    afterLogin((user && user.email) || '', id);
  }
  function afterLogin(email, id){
    if(Store.hitoKimeru && !Store.hitoKimeru(id)) return;   /* ★利用権の 読みより 前に この 頁の 人を 決める★ */
    curEmail=email||curEmail;
    gateCheck().then(function(gate){
      if((gate && gate.hito) || kawatta()) return;   // 幕が出ている＝停止の札は出さない（今の人は停止ではない）
      if(gate && !gate.ok){ showLock(); return; } // 停止アカウント=アプリを触らせない
      hide();
      /* ★★順番を 決める（2026-09-14 実測で 直した）★★
         ★前は 2つを 同時に 走らせていた★＝
           ①PayslipReloadCloud() … 倉庫から state を まるごと 読み直す（非同期）
           ②PayslipSyncOrg()     … 会社の設定から 会社名・住所を 取って state に 入れ、保存する
         ★①を 待たずに ②を 走らせていた★ので、★後から 着いた ①が ②の 入れた 住所を 消していた★。
         ⇒ 画面は ずっと「（入っていません・任意）」のまま／倉庫の 写しも 空で 保存される。
         ⇒ ★害★＝電子申請の 届出は 事業所所在地が 必須なので ★1枚も 出せない★
           （会社の設定には ちゃんと 入っているのに）。
         ★実測（2026-09-14）★
           ・生きた画面で 16秒 見張って 1/3/6/10/16秒 とも「（入っていません・任意）」
           ・手で PayslipSyncOrg() を 呼ぶと {ok:true,found:true,changed:true} で 住所が 出た
             ＝★仕掛けは 動く／自動が 効いていない★
           ・倉庫を 読んだら ★本番 5口とも 写しが 空★（うち 4口は 会社の設定に 住所が 在る）
         ⇒ ★①が 終わってから ②★＝順番を 1本に する。
           ★①が 転んでも ②は やる★（写しの 読み直しは 倉庫の 読み直しと 別の 話）。 */
      var _yomi = window.PayslipReloadCloud ? window.PayslipReloadCloud() : Promise.resolve(true);
      _yomi.then(function(loaded){ if(!loaded && window.PayslipPersistSave) window.PayslipPersistSave(); /* 新規=今のローカルを初回アップ */ })
        .catch(function(){ /* 読めなくても 下の 読み直しは する */ })
        /* ★会社名・住所を「会社の設定」から読み直す★（2026-08-28）
           ＝持ち主は入口の 共有データ▸会社。★給与は読むだけ★（読めなくても写しは消さない）。 */
        .then(function(){ if(window.PayslipSyncOrg) return window.PayslipSyncOrg(); });
      showLogout();
    });
  }
  // 利用停止アカウントの画面(ログイン画面と同じオーバーレイを流用してアプリを覆う)。
  function showLock(){
    var m=(window.Access&&Access.lockMessage)?Access.lockMessage():{ title:'このアカウントは現在ご利用いただけません', body:'' };
    ov.innerHTML='<div class="auth-card"><div class="auth-logo">Rakunally</div>'
      +'<p class="lead" style="color:#92500A;font-weight:700;margin:8px 0 14px">'+m.title+'</p>'
      +(m.body?'<p class="lead" style="margin-top:-8px">'+m.body+'</p>':'')
      +'<button class="b2" id="auth-lock-out">別のアカウントでログイン</button></div>';
    show();
    var lo=document.getElementById('auth-lock-out'); if(lo) lo.onclick=function(){ A.signOut().then(function(){ location.reload(); }); };
  }
  function showLogout(){ var sm=$('store-mode'); if(sm){ sm.innerHTML='ログイン中: '+ (curEmail||'') +'<span class="auth-out" id="auth-logout">ログアウト</span>'; var lo=$('auth-logout'); if(lo) lo.onclick=function(){ A.signOut().then(function(){ location.reload(); }); }; } }


  // 起動時: セッションがあればそのまま、無ければログイン画面
  // ★初回のセッション復元(setSessionを含む)が終わるまで onChange の null で早まってログイン画面を出さない。
  var _authChecked = false;
  /* ★パスワードの再設定の最中は 中へ入れない★（2026-12-07 PWRESET・js/auth.js:113-135 と同じ形）
       メールのリンクは ★開いた瞬間に セッションを作る★ ので、セッションが在るだけで afterLogin → hide() し
       ★再設定の札ごと 隠していた★（12-07 試験の倉庫で実測）。 */
  function inRecovery(){ try{ return !!(LOGIN && LOGIN.isRecovery && LOGIN.isRecovery()); }catch(e){ return false; } }
  /* ★目印は在るのにセッションが無い＝このリンクではもう決められない★（2026-12-07 PWRESET・設計前の叩きの止め）
       履歴から ?pwreset=1# を開いた・1時間過ぎた・電波で読めなかった 等。再設定の札のままだと
       打っても通らず出られない＝★ログインの札へ戻して1文を出す★。判じは URL の字でなくセッションの有無。 */
  A.session().then(function(s){ _authChecked = true;
    if(inRecovery() && !s){ if(LOGIN.expired) LOGIN.expired(); else show(); return; }
    if(inRecovery()){ show(); return; }               /* ★再設定が終わるまで 中へ入れない★ */
    if(s){ var em=(s.user&&s.user.email)||''; afterLogin(em, s.user&&s.user.id); } else { show(); } });
  A.onChange(function(s){
    var id=String((s && s.user && s.user.id) || ''), h=Store.hito ? Store.hito() : null;
    if(h && id && id!==h){ Store.hitoMaku(); return; }
    if(_authChecked && !s){ show(); return; } if(s && inRecovery()){ show(); } });
})();
