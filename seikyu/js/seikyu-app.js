/* app.js — 請求書の画面の配線
 * ==============================================================================
 * ★決まりはここに書かない★
 *   消費税 = seikyu/lib/seikyu-tax.js ／ 番号・凍結・入金の状態 = seikyu/lib/seikyu-doc.js
 *   紙      = seikyu/lib/seikyu-paper.js ／ Excelの中身 = seikyu/lib/seikyu-aoa.js
 *   ファイル名 = seikyu/lib/seikyu-name.js ／ 倉庫 = seikyu/js/seikyu-store.js
 *   ここは「押した時に、どれを呼ぶか」だけ。
 *
 * ★税率の数字を1つも書かない★ … 選択肢は SeikyuTax.rates()（唯一の正から）で作る。
 * ★取れなかったを 0 や空にしない★ … 入金が読めない時は「未確認」と出す（0件と作り分ける）。
 * ★押せない時は、押せない理由を出す★ … 黙って無反応にしない。
 */
(function (global) {
  'use strict';

  var DOC = global.SeikyuDoc, TAX = global.SeikyuTax, PAPER = global.SeikyuPaper;
  var NAME = global.SeikyuName, AOA = global.SeikyuAoa, OUT = global.SeikyuOut;
  var COLS = global.SeikyuCols, TPL = global.SeikyuTemplates;
  /* ★紙の作りを「誰が決めるか」は 1か所★（写し > その1通 > ★この相手★ > 会社 > 様式）
     司さん 2026-08-29「取引先ごとに 請求書の様式を ちゃんと設定できてる前提やけど？」 */
  var SCOPE = global.SeikyuScope;
  var GENSEN = global.SeikyuGensen, CARRY = global.SeikyuCarry;
  /* ★登録番号は当てない。打ち間違いだけ弾く（通信なし）★ 判定は lib/toroku-no.js が持ち主 */
  var TOROKU = global.TorokuNo;

  var TEMPLATE_ID = TPL.DEFAULT_ID;
  var ALIGN_LABEL = { left: '左', center: '中', right: '右' };

  var S = {
    sb: null, store: null, suite: null,
    org: null, partners: [], invoices: [], receipts: null,
    /* ★この 画面で 記録できた 入金（id → 倉庫の 行）・消せた 入金（id → 消した 時刻）★＝古い 読みに 重ねる（nyukinWoIreru）。
       mochinushi＝ログインしている 人の id（替わったら 両方 空に する） */
    payOk: {}, payKeshi: {}, mochinushi: null,
    /* ★送った 入金の 控え★（請求書id → 1件・payOkuru の 頭に 訳）／payYomi＝入金の 一覧を 読み直して いる 請求書id */
    payMachi: {}, payYomi: {}, mieta: null,
    /* ★× を 送って 返事を 待って いる 入金★（入金id → { inv, aite, rc }・removeReceipt）＝決まるまで その 取引先の 発行を 止める（machiOf） */
    keshiMachi: {},
    /* ★入金の 一覧の 読みの 番号★＝始めた 順（yomiHajime）と、着いた 中で 一番 新しい 物（yomiTsuita） */
    yomiHajime: 0, yomiTsuita: 0,
    // ★見積は一覧の裏でも持つ★（請求書を開いた時に「どの見積から作ったか」を名前で出すため）
    quotes: [],
    cur: null,            // 今 開いている1通（画面の下書き）
    fil: 'live',      // ★既定は「取り消し以外」＝出した紙が上に来る
    /* ★今 見ている種類（請求書／見積書）★
       見積は 紙も棚も変換も前から在ったのに、どの画面からも作れなかった。ここが入口。
       ★領収書はここに入らない★＝doc_type ではなく、入金1行から出す紙。 */
    docType: 'invoice',
    dirty: false,
    /* ★消した 取引先★（id → 行）＝名前を 引く 為だけ（新しい 請求書の 相手には 出さない・2026-10-23 ⑤） */
    gonePartners: {},
    /* ★この 画面で 選んだ 相手の 様式★（TPL-AITE C7）＝相手id → { id, at, j, why, sumiBan }
       j＝mada（未保存）／oku（送信中）／dame（失敗）／fumei（20秒 返事なし）／sumi（済み）。
       ptOkuri＝返事を 待って いる 保存（相手id → { ji, aka }・aka＝赤い 枠に 出す 知らせ）／ptTplAki＝部品を 開いて いる 相手／ptSumiMise＝「保存しました」を 見せて いる 相手 */
    ptErabi: {}, ptOkuri: {}, ptDame: {}, ptTplAki: '', ptSumiMise: '',
  };

  function $(id) { return document.getElementById(id); }
  function esc(s) { return PAPER.esc(s); }
  function show(el, on) { if (el) el.style.display = on ? '' : 'none'; }
  function setText(id, t) { var e = $(id); if (e) e.textContent = t || ''; }
  /* 注意書きの箱。★1件1行で出す★
     （2文が続けて流れると「何件 出ているか」が読めない＝控除の赤で実際に読みにくかった）
     中身は textContent で入れる＝打った文字がそのまま出る（HTMLとして解釈しない）。 */
  function box(id, text) {
    /* ★知らせは「今 見ている 画面」に 出す★（2026-09-08）
       ＝出す物（PDF・印刷・納品書・Excel）を 一覧の「確認」へ 移したので、
         その時の 成功／失敗を ★入力画面の 箱に 書くと 誰も 読めない★。
       ★確認の 箱が 出ている 間だけ そちらへ 回す★（口は 増やさない）。 */
    if (id === 'edit-err' || id === 'edit-ok') {
      if (lookOpened()) id = (id === 'edit-err') ? 'lv-err' : 'lv-ok';
      /* ★入金の かぶせが 出ている 間は そちらへ★（12-21 SLIM-BC 止3＝領収書の 止めた 訳が 隠れた 入力の 箱に 出ていた） */
      else if (payOpened()) id = (id === 'edit-err') ? 'pay-err' : 'pay-ok';
    }
    var e = $(id); if (!e) return;
    var t = String(text == null ? '' : text);
    e.textContent = '';
    if (t) {
      var lines = t.split('\n').filter(function (x) { return x.trim() !== ''; });
      if (lines.length <= 1) e.textContent = t;
      else lines.forEach(function (ln) {
        var d = document.createElement('div');
        d.className = 'msg-l';
        d.textContent = ln;
        e.appendChild(d);
      });
    }
    show(e, !!t);
  }
  /* ★自動の 発行が 断られた 時の 知らせ★（taiketsu 11-17 止2）
     紙は 出たのに 台帳は 下書きの まま＝客が 必ず 読める 所へ。確認の 窓が 開いている 間は box が 窓の 箱へ 回す。
     窓を 閉じた 後は 客は 一覧に いる＝入力の 箱だけでは 見えない ので 一覧の 箱にも 出す。 */
  function jidoShirase(text) {
    box('edit-err', text);
    if (!lookOpened()) box('list-err', text);
  }

  /* ★画面の金額は「1,100 円」（桁区切り＋円）★
     紙は「¥1,100」（¥ 記号）。画面で ¥ と 円 を両方付けると二重になる。
     どちらも同じ関数から作る＝紙と画面で桁区切りがズレない。 */
  function yen(v) { return PAPER.comma(v); }
  function todayYmd() {
    var d = new Date(), z = function (n) { return ('0' + n).slice(-2); };
    return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate());
  }

  /* ═══ 画面の切り替え ═══ */
  /* ★★紙を 見る かぶせ（代行請求と 同じ形）★★（司さん 2026-09-10「同じように やれや」）
     見本＝Exally-test/daikou-seikyu.html:3490（modal-ov / modal）と closeModal()。
     ★画面（screen）では ない★＝一覧の 上に かぶせるので、
       閉じれば ★一覧が そのまま 残っている★（描き直さない・場所も そのまま）。 */
  function lookOpen(obi) {
    var ov = $('lv-ov'); if (!ov) return;
    /* ★帯「紙を見る」から 開いた 時は ファイルを 作る ボタンと その 添え書きを 出さない★
       （09-08 司さん「中身見るやら印刷やらここにいらんやろ」＝入力に ファイルの ボタンを 戻さない）。
       一覧の「確認」から 開く 時は 今まで どおり 出す（毎回 ここで 決め直す＝前の 開き方を 持ち越さない） */
    kamiObiAku = !!obi;
    var md0 = ov.querySelector('.lv-modal');
    if (md0) Array.prototype.forEach.call(md0.children, function (c) {
      if (c.classList.contains('btn-row') || (c.tagName === 'P' && c.classList.contains('hint'))) c.style.display = obi ? 'none' : '';   /* hidden は .btn-row の display:flex に 負ける */
    });
    ov.classList.add('open');
    /* ★いつも 頭から 見せる★＝前に 開いた 時の 転がした 場所が 残ると
       ★出す ボタンが 貼り付いた 頭の 下に 隠れる★（実測で そうなった） */
    var md = ov.querySelector('.lv-modal');
    if (md) { try { md.scrollTop = 0; } catch (e) { /* 端末差 */ } }
    /* ★後ろが 動かないように★（かぶせの 中だけ 転がす） */
    try { global.document.body.style.overflow = 'hidden'; } catch (e) { /* 端末差 */ }
  }
  function lookClose() {
    var ov = $('lv-ov'); if (!ov) return;
    var aite = ov.classList.contains('open');
    ov.classList.remove('open');
    kamiObiAku = false;
    lookMaeModosu();
    if (aite) kurikoshiEgaku();      /* ★開いている 間に 着いた 入金で 箱を 直す★ */
    try { global.document.body.style.overflow = ''; } catch (e) { /* 端末差 */ }
  }
  /** ★かぶせを 閉じたら 前の 1通に 戻す★（紙の 確認・入金の 2つが 使う 1本） */
  function lookMaeModosu() {
    fnClose();                       /* ★入れ替えた 1通の 名前の 窓も 閉じる★ */
    if (S.lookMae) {
      var lm = S.lookMae;
      S.cur = lm.cur; S.dirty = lm.dirty; S.lookMae = null;
      /* ★窓を 開いている 間に 状態が 変わった 時だけ 描き直す★（発行の 返事が 来ると、閉じた 後も「下書き」の 画面が 残った・taiketsu 10-23）
         ★変わっていなければ 描かない★＝描き直すと 入金の 欄の 打ちかけが 消え、日付が 今日に 戻った */
      if (S.cur && S.cur === S.gamen && (S.cur.status !== lm.st || S.cur.id !== lm.id)) fillEdit();
    }
  }
  /* ★★入金の かぶせ★★（12-21 SLIM-BC 司さん「なんで入金とかこの画面にあるんど」）
     ＝一覧の カードの［入金］から 開く。入れ替えは lookPaper と 同じ（S.lookMae に 前の 1通）。
     中の 仕組み（renderPay・addReceipt・removeReceipt・領収書）は 前の 入力の 箱の まま。 */
  function payOpen(id) {
    var v = null;
    for (var i = 0; i < S.invoices.length; i++) if (S.invoices[i].id === id) v = S.invoices[i];
    if (!v) { box('list-err', 'この請求書が見つかりませんでした。「もっと」の中の「読み直す」を押してください。'); return; }
    if (hakkoMachi(v)) { box('list-err', '発行の 返事を 待っています。少し 待ってから、もう一度 お試しください。'); return; }
    /* ★請求書だけ★（止2＝見積に 記録した 入金は 帳簿 choubo が 外す＝繰越にも 集計にも 効かず 宙に 浮く） */
    if (!payDekiru(v)) return;
    var ov = $('pay-ov'); if (!ov) return;
    /* ★いつも 一覧の 行の 写し★（止1＝入力で 開いている 1通を 使うと、しまえていない 打ちかけの 額と 一覧の 額が 混ざり「残り」が 食い違う） */
    if (!S.lookMae) S.lookMae = { cur: S.cur, dirty: S.dirty, st: S.cur && S.cur.status, id: S.cur && S.cur.id };
    S.cur = JSON.parse(JSON.stringify(v));
    S.dirty = false;
    resetPayForm();
    renderPay();
    setText('pay-h', '入金　' + (v.no || '（未採番）') + '　' + partnerName(v));
    ov.classList.add('open');
    var md = ov.querySelector('.lv-modal');
    if (md) { try { md.scrollTop = 0; } catch (e) { /* 端末差 */ } }
    try { global.document.body.style.overflow = 'hidden'; } catch (e) { /* 端末差 */ }
  }
  /** 入金を 付けられる 1通＝倉庫に 在る・請求書・発行済みか 取り消し済み（前の 入力の 箱と 同じ＋請求書だけ） */
  function payDekiru(v) {
    return !!(v && v.id && (v.doc_type || 'invoice') === 'invoice' && DOC.statusOf(v) !== 'draft');
  }
  function payOpened() { var ov = $('pay-ov'); return !!(ov && ov.classList.contains('open')); }
  function payClose() {
    var ov = $('pay-ov'); if (!ov || !ov.classList.contains('open')) return;
    /* ★断られた 知らせは 1度 見せて 閉じたら 消す★（分からない 物は 決まるまで 残す） */
    var kp = S.cur && S.cur.id && S.payMachi[S.cur.id];
    if (kp && kp.jotai === 'kotowari' && kp.miseta) { delete S.payMachi[S.cur.id]; drawNyukinBako(); }
    ov.classList.remove('open');
    lookMaeModosu();
    /* ★入力の 合計を 戻った 1通で 描き直す★（止3＝領収書の 紙を 作る 時の recalc が 入れ替えた 1通の 合計を 入力の 箱に 書いた） */
    if (S.cur && S.cur === S.gamen) { try { recalc(); } catch (e) { /* 描けなくても 閉じる */ } }
    try { global.document.body.style.overflow = ''; } catch (e) { /* 端末差 */ }
    renderList();                    /* ★一覧の 未入金／一部 残り／入金済 を 塗り直す★ */
  }
  /* ★一覧から 複製★＝開き方（openInvoice）と 写し方（duplicateCur）は 今の 2本の まま */
  /* 止6＝openInvoice を 通すと、見つからない 時は 前の 1通・落ちた 1通は 打ちかけ・発行待ちは 別の 物を 写した。
     ⇒ ★一覧の カードの 行 そのもの★を 写す。前の 1通は 先に しまう（maeWoShimau）。 */
  function dupFromList(id) {
    var v = null;
    for (var i = 0; i < S.invoices.length; i++) if (S.invoices[i].id === id) v = S.invoices[i];
    if (!v) { box('list-err', 'この請求書が見つかりませんでした。「もっと」の中の「読み直す」を押してください。'); return Promise.resolve(); }
    if (hakkoMachi(v)) { box('list-err', '発行の 返事を 待っています。少し 待ってから、もう一度 お試しください。'); return Promise.resolve(); }
    if (!(v.lines || []).length) { box('list-err', 'この紙には 写す中身がありません。'); return Promise.resolve(); }
    maeWoShimau();
    S.cur = JSON.parse(JSON.stringify(v));
    S.dirty = false;
    return duplicateCur();
  }
  function lookOpened() {
    var ov = $('lv-ov');
    return !!(ov && ov.classList.contains('open'));
  }

  function goScreen(id) {
    /* ★入力へ 入る 時に 1通が 無ければ 白紙を 作る★（12-21 SLIM-BC＝削除が 一覧だけに なり、開いている 下書きを 一覧で 消すと S.cur が 空の まま 入力へ 戻れた＝打つと 落ちた）
       起動の 時（attach）と 同じ newInvoice＝中で もう一度 goScreen を 呼ぶ（その 時は S.cur が 在る） */
    if (id === 'scr-edit' && !S.cur) { newInvoice(); return; }
    /* ★★入力の 画面から ★出る時だけ★ しまう★★（2026-09-10）
       下タブは 親指の すぐ下＝★打っている 最中に いちばん 当たりやすい★。
       前は ここで 何もせず 切り替えていたので ★打った明細が 黙って 消えた★。
       ★入る時に 走らせては いけない★＝collect() は ★画面の 字を 読む★ので、
         まだ 描き直していない ★前の1通の 値★を 新しい1通として しまってしまう
         （2026-09-10 実測＝試験が 8本 落ちた）。 */
    var deru = (id !== 'scr-edit') && $('scr-edit') && $('scr-edit').classList.contains('active');
    if (deru) { try { jidoHozon(); } catch (e) { /* しまえなくても 画面は 切り替える */ } }
    /* ★画面の一覧は 1か所★＝ここに足し忘れると ★タブは光るのに 中身が真っ白★
       （2026-08-31 実際にそうなった＝請求/集計を足した日） */
    /* ★scr-look は 画面では なくなった★（2026-09-10 かぶせに した＝代行請求と 同じ） */
    /* ★2026-09-10 「請求/集計」を 外した★（司さん「同じことが できるなら いらんことないか？」）
       ＝一覧の 一部だった（集計の 計算・絞り込み・出す ボタンが 二重）。
       ★2026-10-23 戻した★（司さん「請求／集計のページを作って、代行請求書と全く同じ作りでやって」）
       ＝今度は ★計算も 紙も 2つ目を 作らない★（集計は renderReport 1本・紙は PAPER.build 1本）。 */
    ['scr-list', 'scr-edit', 'scr-set', 'scr-bill'].forEach(function (s) {
      var el = $(s); if (el) el.classList.toggle('active', s === id);
    });
    /* ★紙を 見る 物は かぶせ★（2026-09-10）＝画面は 変わらないので
       タブの 光りも そのまま。ここで 場合分けは 要らない。 */
    var hikaru = id;
    /* ★画面を 変えたら かぶせは 閉じる★（後ろだけ 変わって かぶさったまま、を 作らない） */
    lookClose();
    payClose();
    /* ★入力に 入ったら 待たずに 紙を 描く★（外に 居た 間は 描いていない＝道1）・縮みも 合わせ直す（外で 描くと 幅 0 で 1倍に なる） */
    try { global.document.body.classList.toggle('kami-yoko', id === 'scr-edit'); } catch (e) { /* 端末差 */ }
    /* ★入力に 入る たびに「誰に」の 選びを 今の 取引先で 描き直す★（司さん 2026-12-20「設定から 取引先を 足しても、
       タスクキルして 開き直さないと 誰にに 出てこない」）＝起動で 白紙の 1通が 出来ている 時、下の「入力」タブは
       その 1通を そのまま 出すので、選びは 起動の 時の 一覧の まま だった。選んである 相手は そのまま 残す */
    if (id === 'scr-edit') { aiteYomiNoAto(); kamiIma(); fitPreview(); }
    Array.prototype.forEach.call(document.querySelectorAll('.bn'), function (b) {
      b.classList.toggle('on', b.getAttribute('data-scr') === hikaru);
    });
    /* ★開いたら すぐ 描く★（代行請求の showScreen('billing') と 同じ＝選ぶ前から 紙が 出ている）
       ★かぶせを 閉じた 後で 描く★＝「確認」で 入れ替えた 1通が 戻ってから 紙を 作る */
    if (id === 'scr-bill') {
      /* ★入る たびに 紙を 作り直す★（設定で 自社の情報や 様式を 変えて 戻った 時に 古い 紙を 見せない） */
      billKey = '';
      /* ★一覧が 見積を 見ている 時・読めていない 時は 請求書の 棚を 別に 読む★（taiketsu 10-24 止1） */
      if (!(S.listKind === 'invoice' && S.listReadOk === true)) loadBillInv();
      try { renderBill(); renderReport(); }
      catch (e) { box('bk-err', '請求書の画面が 描けませんでした（' + (e && e.message) + '）。'); }
    }
    try { global.scrollTo(0, 0); } catch (e) { /* 端末によっては動かないが害はない */ }
  }

  /* ═══ 設定（自社の data に同居させる） ═══ */
  function settings(naka) {
    var d = naka || S.org || {};
    var nb = (d.numbering && d.numbering.invoice) || {};
    return {
      format: nb.format || 'ym-seq',
      resetYearly: nb.resetYearly === undefined ? true : !!nb.resetYearly,
      taxMode: d.taxMode === 'inclusive' ? 'inclusive' : 'exclusive',
      rounding: (['floor', 'ceil', 'round'].indexOf(d.taxRounding) >= 0) ? d.taxRounding : 'floor',
      bank: d.bank || '',
      carry: !!d.invoiceCarry,      // ★繰越を紙に出すか（既定は切＝今までどおり）
      /* ★取り消した請求書に残った入金を ほかの請求書に 充てるか★（司さん 2026-10-24「選べるようにしろ」・既定は 充てる）
         充てる＝返金を 記録するまで 相手の 貸し（出し直しても 二重に 請求しない）／充てない＝無かった 事に する
         （一覧の 入金の 状態と 繰越の 両方に 効く＝繰越を 使わない 会社にも 効く） */
      voidPay: d.invoiceVoidPay === 'ignore' ? 'ignore' : 'count',
      template: TPL.get(d.invoiceTemplate) ? d.invoiceTemplate : TPL.DEFAULT_ID,
      /* ★見出し「品名・内容」は「項目」と 見せる★（KOUMOKU・倉庫は 書き換えない） */
      cols: (d.invoiceCols && Array.isArray(d.invoiceCols.items) && d.invoiceCols.items.length) ? COLS.koumokuNi(d.invoiceCols) : null,
      /* ★紙の枠の行数（空＝既定。既定の数は紙の側が持っている）★
         0以上の整数だけ受ける。読めない字が入っていたら「決めていない」と同じ扱い。 */
      /* ★紙の書き方（会社が選べる・焼き付けない）★（指示役 2026-08-28「カスタム性」）
         ★焼き付けてよいのは 法律だけ★＝ここは 全部 見た目と言い方の話。
         空（未設定）なら ★様式の既定★ が効く（何も選ばなければ 今までどおり）。 */
      paperStyle: (d.invoiceStyle && typeof d.invoiceStyle === 'object') ? d.invoiceStyle : {},
      paperRows: rowsSetting(d.invoicePaperRows),
      deductRows: rowsSetting(d.invoiceDeductRows),
    };
  }
  /* 会社が入れた枠の行数を読む。★空欄と 0 は別物★（0＝枠を作らず詰める） */
  function rowsSetting(v) {
    if (v === undefined || v === null || v === '') return null;
    var n = Number(v);
    if (!Number.isFinite(n) || n < 0) return null;
    return Math.trunc(n);
  }

  /* ═══ 列（★どんな項目にも対応する所★） ═══
     発行済み … 写し(snapshot.cols)＝出した紙と同じ並びで刷り直せる
     下書き   … その1通の data.cols ／ 無ければ会社の既定 ／ それも無ければ様式の初期値 */
  function colsOf(inv) {
    var v = inv || {};
    /* ★発行の 後に 様式を 選び直した 1通は、写しの 列を 使わない★（2026-10-29 司さん（客の実画面）
         「ある取引先の請求書やけど 修正から 備考なしで 選択したのに まだ 反映されんやないか」）
       ＝前は 発行済みでも 様式の 合わせ（tplSync）が 様式の 名前を 変えるのに、
         列は ★発行した 時の 写し★（備考つき）の まま＝上の 札は「備考なし」・紙は 備考の 列 で 食い違っていた。
       ⇒ その 1通を 選び直した 印（下）が 在り、写しの 様式（snapshot.templateId）と 違えば、下書きと 同じ 決め方で 列を 出す。
         同じなら 今まで通り 写しの 列（出した紙の 列を 勝手に 変えない）。写しに 様式の 無い 古い 1通も 今まで通り。 */
    var snapTpl = v.snapshot && v.snapshot.templateId;
    /* ★選び直したかは その 1通の 印（data.tplErabi）で 見る★（taiketsu 10-29 止2＝「今の 設定 ≠ 発行の 時」で 判じると、
       設定を 変えただけで その 取引先の 過去の 発行済みが 全部 備考なしに なった）。印は 倉庫に 入る（data）ので
       修正・確認・まとめ出しの どの 出口でも 同じ 紙（止1）。印が 無ければ 今まで通り 写しの 列 */
    var erabiNaoshi = !!(snapTpl && v.template_id && v.data && v.data.tplErabi === v.template_id && snapTpl !== v.template_id);
    /* ★選び直した 時に 固めた 列★（taiketsu 10-30 任意A＝選び直した 後に 取引先・会社の 列を 変えると 出した 紙が 動いた）。
       data.cols に 置かないのは 複製・見積から 写った 下書きに 流れ込むから（taiketsu 止1）＝下書きは erabiNaoshi が 偽で 読まない */
    var ec = erabiNaoshi && v.data.erabiCols;
    if (ec && ec.tpl === v.template_id && ec.cols && Array.isArray(ec.cols.items) && ec.cols.items.length) return COLS.normalizeSpec(ec.cols);
    var snap = v.snapshot && v.snapshot.cols;
    if (!erabiNaoshi && snap && Array.isArray(snap.items) && snap.items.length) return COLS.normalizeSpec(snap);
    // ★もう出してしまった紙（発行済み・取り消し済み）は、会社の「今の列」を当てない★
    //   列を足した日に、去年 出した請求書の紙まで列が増えるのは、控えと紙が食い違うのと同じ。
    //   写しに列が無い＝列を選べるようになる前に出した物 → その様式の既定（＝当時 刷った並び）で刷る。
    if (!erabiNaoshi && v.id && v.status && v.status !== 'draft') {
      /* ★KOUMOKU★＝見出しを「項目」に 変える 前の 列（出した紙の 顔を 動かさない） */
      return COLS.normalizeSpec(TPL.colsMaeOf(v.template_id));
    }
    /* ★★列は その紙の 様式に 合わせる★★（2026-10-23 司さん（客の実画面）
         「設定で『項目と金額だけ＋控除』を選んでいるのに 一覧から確認したら 備考が入っている」）
       ★直す前の作り★ … 下書きを 作った時に 会社の列を data.cols へ 写し、それを いちばん先に 見ていた。
         そのあと 設定で 様式を 変えると 様式（template_id）は tplSync で 変わるのに
         ★列だけ 作った時の 様式の まま★（genba の 6列）＝紙は「控除の様式なのに 備考の列」。
         取引先ごとの様式・前回の様式でも 同じで、★会社の列(s.cols)は 会社の様式の 列★なのに
         別の様式の 紙にも 当てていた。
       ⇒ ★列は「どの様式の為の列か」を 持たせ、今の様式と 合う時だけ 使う★
         ① その1通の列（data.cols）… data.colsTpl が 今の様式と 同じ時だけ
         ② この相手だけの列（設定 ▸ 取引先 で 作った物）… その列が 今の様式の 為の物の時だけ（ptColsAu）
         ③ 会社の列（設定 ▸ 明細の列）… 会社の様式と 今の様式が 同じ時だけ
         ④ 今の様式の 列
       ★発行済みは 上で 写しのまま 返している★（出した紙は 変えない）。お金は 列と 関係ない。 */
    var tpl = v.template_id || templateForPartner(v.partner_id);
    var own = v.data && v.data.cols;
    if (own && Array.isArray(own.items) && own.items.length
      && colsAuMono(v.data.colsTpl, tpl)) return COLS.koumokuNi(own);
    return colsSaki(v.partner_id, tpl);
  }
  /** ★その 相手・様式で 今 出る 列★（相手だけの列 → 会社の列 → 様式の 列）＝colsOf の 下半分と 選び直しの 固めが 使う */
  function colsSaki(pid, tpl) {
    var s = settings();
    /* ★この相手だけの列★（会社の既定より 強い・無ければ 素通り＝今までどおり） */
    var pPaper = SCOPE ? SCOPE.partnerPaper(partnerById(pid)) : {};
    var pc = pPaper.cols;
    if (pc && Array.isArray(pc.items) && pc.items.length && ptColsAu(pPaper, tpl)) return COLS.koumokuNi(pc);
    if (s.cols && colsAuMono(s.template, tpl)) return COLS.normalizeSpec(s.cols);
    return COLS.normalizeSpec(TPL.getOrDefault(tpl).cols);
  }
  /** ★その列が 今の様式の 為の物か★（違う様式の 列を 紙に 当てない＝tpl-kiku-ui が 見張る） */
  function colsAuMono(colsTpl, tpl) {
    return !!colsTpl && colsTpl === tpl;
  }
  /** ★この相手だけの列は どの様式の 為の物か★（2026-10-24 taiketsu 止2）
   *  ＝様式を 見ずに 使うと「様式は 控除・列は 現場名つき」の 相手で ★控除の紙に 備考が 出る★。
   *  ・印（paper.colsTpl）が 在れば それ
   *  ・印の 無い 古い列 … ★並びで 判じる★：どれかの 様式の 初期列と 同じなら その様式。
   *    手で 足し引きした 列なら、★初期列と いちばん 重なる 様式★（重なり＝共通の列 ÷ 合わせた列・同点は 全部）。
   *    （例：std1 から 消費税を 消して 摘要を 足した列＝std1／genba に 現場名を 足した列＝genba）
   *    1本も 重ならない 列は ★どの様式でも 使わない★（様式の 列で 出す）。 */
  function ptColsTpls(paper) {
    var pp = paper || {};
    if (pp.colsTpl && TPL.get(pp.colsTpl)) return [pp.colsTpl];
    var items = (pp.cols && pp.cols.items && pp.cols.items.length) ? COLS.koumokuNi(pp.cols).items : [];
    if (!items.length) return [];
    var best = 0, out = [];
    Object.keys(TPL.TEMPLATES).forEach(function (id) {
      var d = COLS.normalizeSpec(TPL.getOrDefault(id).cols).items;
      var kyotsu = d.filter(function (k) { return items.indexOf(k) >= 0; }).length;
      var awase = items.length + d.length - kyotsu;
      var r = awase ? kyotsu / awase : 0;
      if (r <= 0) return;
      if (r > best + 1e-9) { best = r; out = [id]; } else if (Math.abs(r - best) <= 1e-9) out.push(id);
    });
    return out;
  }
  function ptColsAu(paper, tpl) {
    return ptColsTpls(paper).indexOf(tpl) >= 0;
  }
  /** ★この相手の 紙の行数★（無ければ 会社の既定）。空欄と 0 は 別物 */
  function rowsForPartner(pid, orgRows) {
    var pr = SCOPE && SCOPE.partnerPaper(partnerById(pid)).paperRows;
    return (pr === undefined || pr === null || pr === '') ? orgRows : pr;
  }
  /** ★この相手が 件名を紙に出すか★（相手の決めが 会社の既定より 強い） */
  function subjectOnFor(pid) {
    var ps = SCOPE && SCOPE.partnerPaper(partnerById(pid)).subjectOn;
    if (ps === true || ps === false) return ps;
    return !!((settings().paperStyle || {}).subjectOn);
  }

  function themeOf(inv) {
    var v = inv || {};
    var id = v.template_id || templateForPartner(v.partner_id);
    var th = TPL.getOrDefault(id).theme;
    /* ★もう 発行した紙は 出した時の 顔のまま★＝写しに kao の 印が 無い紙だけ 前の 描き方（kyuKao） */
    if (v.status && v.status !== 'draft' && !(v.snapshot && v.snapshot.kao)) th = Object.assign({}, th, { kyuKao: true });
    return th;
  }
  /** ★この相手の様式★（無ければ 会社の既定）＝様式を決める所は ここ1つ */
  function templateForPartner(pid) {
    var pt = SCOPE && SCOPE.partnerPaper(partnerById(pid)).template;
    if (pt && TPL.get(pt)) return pt;
    /* ★前に この相手へ 出した紙が 在れば それを そのまま 使う★
       ＝2026-09-05 まで これは 入力の画面で「当てました。◯◯には 前回…」と
         ★人に 聞いていた★。紙の様式を 決めるのは 設定に 寄せたので、
         ★聞くのを やめて 黙って 効かせる★（司さんの「聞いてあげる。埋めさせない」）。
       ★捨てていない★＝当てる中身（前回の1通から引く）は そのまま 生きている。 */
    var g = tplFromRireki(pid);
    if (g && TPL.get(g.id)) return g.id;
    return settings().template;
  }
  /** ★この相手へ 前に 出した紙★（新しい順の 1通目）。無ければ null。 */
  function tplFromRireki(pid) {
    if (!pid) return null;
    /* ★今 開いている 1通も 区別しない★（2026-10-24 taiketsu 止B）
       ＝前は 開いている 1通（S.cur）を 外していたので、★開いている 紙に よって 設定の 行が 変わった★。
         数えるのは 発行済みだけ＝開いている 下書きは もともと 数えない。同じ 材料なら 同じ 答え。 */
    /* ★会社の設定で 様式を 選んだ 後は、それより 前に 出した紙の 様式を 当てない★
       （2026-10-23 司さん「設定で 項目と金額だけ＋控除 を 選んでいるのに 備考が 入っている」）
       ＝前に genba で 出した 相手だと、今 選んだ 様式より ★前回の 様式が 勝っていた★。
       ★人が 今 選んだ物が いちばん 新しい 意思★。相手ごとに 変えたい時は 設定 ▸ 取引先 の「紙の様式」。 */
    var org0 = S.org || {};
    var erandaAt = String(org0.invoiceTemplateAt || '');
    /* ★会社が 様式を 保存して いれば、選んだ 時刻が 無くても 会社の 様式が 勝つ★（2026-10-24 taiketsu 止1）
       ＝時刻を 持つ前に 控除の様式を 保存した 客が、前に genba で 出した 相手に 作ると
         ★前回の genba が 勝って 備考の列が 出た★。前回が 勝つのは「選んだ 時刻より 後に 出した紙」だけ。
       ★設定を 1度も 保存して いない 会社だけ★ 前回を 当てる（今までの 当て方を 残す）。
       （設定の 保存は 何を 保存しても 様式を 書く＝保存した 会社は「様式を 選んだ」と 同じに 扱う） */
    var kaishaEranda = !!(org0.invoiceTemplate && TPL.get(org0.invoiceTemplate));
    /* ★会社の 様式が k- の 時は 前回を 当てない★（TPL24-B）＝k- を 選んだ 後に この 画面で 出す 紙は、会社の 様式か
       相手の 様式（templateForPartner が 先に 見る）だけ。違う 前回が 残るのは ★k- を 知らない 開きっぱなしの 古い 画面が 出した 紙★だけで、
       当てると その 相手の 次の 1通から ずっと 隠した 単価が 出て 備考が 落ちる。 */
    if (kaishaEranda && (!erandaAt || /^k-/.test(org0.invoiceTemplate))) return null;
    /* ★「前回」に 数えるのは ★発行した 請求書★ だけ★（2026-10-24 taiketsu 止A）
       ＝下書きは 保存した 日時で 比べていたので、取引先だけ genba に して 下書きを 保存 →
         その取引先を 会社の既定に 戻す と、★残った 下書きが「前回」として 勝ち★
         設定は「会社の既定」と 出るのに 新しい1通は genba・備考の列 だった。
         下書き・取り消し済み・見積は 出した紙では ない。比べるのは 発行した 時刻（issued_at）。 */
    /* ★相手の 様式を 付けた・外した 時刻（paper.templateAt）も 同じに 扱う★（2026-10-24 taiketsu 止B）
       ＝相手だけ genba で 発行 → 相手を「会社の既定のまま」に 戻す と、外した 時刻が どこにも 無く
         ★その 発行済みが「前回」として 勝ち★ 設定の 行（控除／会社の既定）と 紙（genba）が 食い違った。
       ⇒ 会社の 時刻と 相手の 時刻の ★新しい方より 後に 発行した 紙だけ★を 前回に 数える。 */
    var ptAt = String(((SCOPE ? SCOPE.partnerPaper(partnerById(pid)) : {}).templateAt) || '');
    var kijun = (ptAt > erandaAt) ? ptAt : erandaAt;
    /* ★種類は 今の 一覧の 種類と 比べる★（2026-10-24 taiketsu 止C）＝見積は 見積の 前回、請求書は 請求書の 前回。
       （前は 'invoice' と 決め打ちで、見積書の 画面では 前回の 様式が まったく 効かなかった） */
    var shurui = S.docType || 'invoice';
    var mine = (S.invoices || []).filter(function (x) {
      if (!(x.partner_id === pid && x.template_id && TPL.get(x.template_id))) return false;
      if (x.status !== 'issued' || (x.doc_type || 'invoice') !== shurui) return false;
      return !kijun || String(x.issued_at || '') > kijun;
    }).sort(function (a, b) { return String(b.issue_ymd || '').localeCompare(String(a.issue_ymd || '')); });
    if (!mine.length) return null;
    /* ★名前は 今 選んでいる相手から 取る★（古い1通から 引くと、その相手が 消えている時に
       ★「（消えた取引先）には 前回…」という字が 客に 出る★＝2026-08-26 実配信で 踏んだ） */
    var pNow = partnerById(pid);
    var nm = (pNow && pNow.data && pNow.data.name) || '';
    return { id: mine[0].template_id, ymd: mine[0].issue_ymd || '', na: nm || 'この相手',
      label: TPL.getOrDefault(mine[0].template_id).label };
  }

  var ROUND_LABEL = { floor: '切り捨て', ceil: '切り上げ', round: '四捨五入' };

  function fillSelect(el, items, value) {
    if (!el) return;
    el.innerHTML = items.map(function (it) {
      return '<option value="' + esc(it.v) + '">' + esc(it.t) + '</option>';
    }).join('');
    if (value !== undefined && value !== null) el.value = value;
  }

  /* 税率の選択肢。★数字は書かない＝唯一の正から作る★
     ★非課税と対象外(不課税)は別物★（国税庁）。どちらも消費税は付かないが、
     非課税＝本来は課税の取引だが政策で課さない（住宅家賃・保険料など）、
     対象外＝そもそも取引ではない（立替金・寄付など）。紙では別の行に出す。
     選び所は既にあるので、★ここに1つ足すだけ＝聞く回数は増えない★。 */
  var NONTAX_V = '0!nontax';
  function rateOptions() {
    var rs = TAX.rates() || [];
    var out = [];
    rs.forEach(function (p) {
      if (Number(p) === 0) {
        out.push({ v: NONTAX_V, t: '非課税' });
        out.push({ v: String(p), t: '対象外' });
        return;
      }
      out.push({ v: String(p), t: p + '%' });
    });
    return out;
  }
  /** 行が今どれを選んでいるか（選び所の value に直す） */
  function rateValueOf(ln) {
    if (Number(ln.rate) === 0 && ln.nontax) return NONTAX_V;
    return String(ln.rate);
  }

  /* ═══ 取引先 ═══ */
  /* ★消した 取引先も 名前は 引ける★（2026-10-23 ⑤）＝消した 相手の 下書き・前に 出した 紙が
     「（消えた取引先）」「（取引先が未選択）」の 嘘の 字に ならない。
     ★選べる 相手（S.partners）には 入れない★＝新しい 請求書の 相手・設定の 札には 出ない。
     ★使い分け★（taiketsu 10-23 止1）＝ここは ★名前と 紙の 見た目を 引く 用★。
       発行（issue・issueBlockReason）と 設定（札・質問）は ★生きている 相手だけ★の ptLive を 使う。 */
  function partnerById(id) {
    for (var i = 0; i < S.partners.length; i++) if (S.partners[i].id === id) return S.partners[i];
    if (id && S.gonePartners && S.gonePartners[id]) return S.gonePartners[id];
    return null;
  }
  function partnerName(inv) {
    var byId = {};
    Object.keys(S.gonePartners || {}).forEach(function (k) { byId[k] = S.gonePartners[k]; });
    S.partners.forEach(function (p) { byId[p.id] = p; });
    return DOC.partnerNameOf(inv, byId);
  }

  /* ═══ ★その1通で 払ってもらう額★（司さんの 決め「揃えろ」2026-10-24）═══
     紙の「ご請求金額」＝DOC.payableOf(tax, carry, gensen, deduct)（seikyu-paper.js 1051/1084）。
     一覧の 金額・一覧の 頭の 合計・入金の 状態・集計・集計の Excel・請求/集計の 合計は ★この 1つ★から 出す。
       ・控除 … 引いた 後（倉庫の totals.grandTotal が もう 控除の 後）
       ・源泉 … 引いた 後（相手は 源泉を 引いて 払う＝入金の 比べも この 額）。紙と 同じ currentGensen を 通す
       ・繰越 … ★足さない★（前の 月の 残り＝前の 月で 数えている。足すと 二重に 数える）
     ★倉庫の 値は 書き換えない★（読む 時に 数えるだけ）。控除・源泉・繰越の 無い 1通は 今までと 1円も 変わらない。
     読めない 時は null（0円と 言わない）。 */
  function gakuOf(v) {
    var g = v && v.totals && v.totals.grandTotal;
    if (typeof g !== 'number' || !Number.isFinite(g)) return null;
    var keep = S.cur, gs = null;
    try { S.cur = v; gs = currentGensen(); } catch (e) { gs = null; } finally { S.cur = keep; }
    return DOC.payableOf({ grandTotal: g }, null, gs, null);
  }

  /* ═══ 一覧 ═══ */
  /** その1通の入金の状態。★数え方は seikyu-doc.js が唯一の正（画面で数え直さない）★
   *  S.receipts が null＝読めていない → paymentStateOf が 'unknown' を返す（0にしない）。 */
  /* ═══ ★取引先ごとの 帳簿★（2026-10-24 指示役の 決め＝部分の 継ぎ足しを やめて 1つの 決まりに）═══
     ★1つの 帳簿★＝取引先ごとに、発行済みの 請求書（取り消し・下書き・見積を 除く）を 請求日の 古い 順に 並べ、
       各 1通の 額は gakuOf（源泉・控除の 後・繰越を 含まない 1通分）。入金は その 取引先の 入金 全部
       （返金は マイナス・消した 入金は 除く。どの 紙に 記録したかは 問わない＝客が 9月の 紙に 記録しても 10月の 紙に 記録しても 同じ）。
     ① 次の 紙の 繰越＝その 紙より 前に 出した 請求書の gakuOf の 合計 − その 取引先の 入金の 合計（carryFromLedger）
     ② 入金の 状態＝入金を 古い 請求書から 順に 充てる（FIFO の 消込）。返金は 新しい 方から 戻す。余りは 一番 新しい 1通に（過入金）
     ③ 一覧・入力の 入金の 箱・集計・集計の Excel・請求/集計・領収書は 全部 ここから 数える
     ④ ★倉庫は 書き換えない★（読む 時に 数えるだけ）／★発行済みの 紙に 刻んだ 繰越（snapshot.carry）は 変えない★
       ／集計の「請求」は 1通分（繰越を 二重に 数えない）
     前の 作り（前回の 紙だけを 見る CARRY と、繰越を 含む 紙への 入金だけ 前へ 回す 充て方）は ★これで 置き換えた★
       ＝前は 9月の 紙に 記録した 入金が 10月の 紙の 計算に 入らず 二重に 請求した（止1）・返金で 食い違った（止2）・
         多く 払った 分が 次の 紙で 消えたのに 一覧は「一部入金」と 言った（止3）。 */
  /** その 紙の ご請求金額（刷った 繰越 込み）＝領収書の「全額」の 判定だけが 使う（f013957 の 決め） */
  function kamiGakuOf(v) {
    var g = gakuOf(v);
    if (g === null) return null;
    var c = v && v.snapshot && v.snapshot.carry;
    var k = (c && (c.state === 'ok' || c.state === 'over') && Number.isFinite(Number(c.carry))) ? Number(c.carry) : 0;
    return g + k;
  }
  function choubo_jun(a, b) {
    return String(a.issue_ymd || '').localeCompare(String(b.issue_ymd || '')) || String(a.no || '').localeCompare(String(b.no || ''));
  }
  var _cbKey = null, _cbVal = null;
  var VOIDWARN = '取り消した請求書に入金や返金の記録が残っていて、同じ取引先の返金がどの入金を返した物か分からないため、入金と繰越を数えられません。設定の「取り消した請求書に残っている入金を、ほかの請求書に充てる」を入にするか、返金の記録を直してください。';
  function choubo() {
    var rs = S.receipts;
    var src = billSrc();
    var list = (src.ok === true) ? src.list : (S.invoices || []);
    var voidPay = settings().voidPay;
    var key = [rs, list, rs ? rs.length : -1, list.length, voidPay];
    if (_cbKey && _cbKey[0] === key[0] && _cbKey[1] === key[1] && _cbKey[2] === key[2] && _cbKey[3] === key[3] && _cbKey[4] === key[4]) return _cbVal;
    var invById = {}, parts = {}, byInv = {}, byRc = {}, warn = [];
    var P = function (pid) { pid = String(pid || ''); return parts[pid] || (parts[pid] = { invs: [], rcs: [] }); };
    list.forEach(function (v) {
      if (!v || !v.id || (v.doc_type || 'invoice') !== 'invoice') return;
      invById[v.id] = v;
      if (v.status === 'issued') P(v.partner_id).invs.push(v);
    });
    (rs || []).forEach(function (r) {
      if (!r || r.deleted_at) return;                                // 消した 入金は 数えない
      var v = invById[r.invoice_id]; if (!v) return;                 // 別の 種類・知らない 紙の 入金は 数えない
      if (v.status === 'void' && voidPay === 'ignore') {             // ★取り消した 紙の 入金を 充てない 設定★（司さん 10-24）
        var pv = P(v.partner_id); pv.voidNet = pv.voidNet || {};
        pv.voidNet[v.id] = (pv.voidNet[v.id] || 0) + (Number(r.amount) || 0);   // 紙ごとの 正味（その 紙の 上の 返金も 引く）
        return;
      }
      P(v.partner_id).rcs.push(r);
    });
    var put = function (c, r, t) {
      c.paid += t; c.alloc.push({ rc: r, amount: t });
      (byRc[r.id] || (byRc[r.id] = [])).push({ inv: c.v, amount: t });
    };
    Object.keys(parts).forEach(function (pid) {
      var p = parts[pid];
      p.invs.sort(choubo_jun);
      p.rcs.sort(function (x, y) { return String(x.ymd || '').localeCompare(String(y.ymd || '')) || String(x.created_at || '').localeCompare(String(y.created_at || '')); });
      /* ★「充てない」で 数えられない 取引先は 止めて 警告★（司さん 10-25「止めて警告」）
         取り消した 紙に 入金が 残り（正味 ＞ 0）、同じ 取引先の 生きている 紙に 返金（マイナスの 入金）が ある 時は、
         その 返金が 取り消した 紙の 分か 分からない（返金に 紐付けが 無い）＝推測で 打ち消すと 多く 払った 分の 返金まで 食って
         少なく 請求する（taiketsu 止A〜C）。その 取引先は 入金の 状態・繰越・集計を「未確認」に して 発行を 止める。 */
      /* 取り消した 紙の 正味が マイナス（その 紙の 上で ほかの 紙の 分まで 返した）時も、何の 返金か 分からない＝止める（taiketsu 3回目 止1） */
      var vn = p.voidNet || {};
      p.voidWarn = Object.keys(vn).some(function (id) { return vn[id] < 0; })
        || (Object.keys(vn).some(function (id) { return vn[id] > 0; }) && p.rcs.some(function (r) { return (Number(r.amount) || 0) < 0; }));
      if (p.voidWarn) warn.push(pid);
      p.cells = p.invs.map(function (v) { var g = gakuOf(v); return { v: v, gaku: (g === null ? 0 : g), paid: 0, alloc: [], credit: 0 }; });
      p.cells.forEach(function (c) { byInv[c.v.id] = c; });
      var cells = p.cells;
      /* ★マイナスの 請求書（赤伝）は 貸し★＝入金より 先に、古い 請求書から 順に 差し引く（2026-10-24 taiketsu 止3）
         前は 消込で 飛ばされ、紙と 集計は 払い終わりなのに 一覧だけ「一部入金」と 督促していた。
         ★お金の 入金では ない★＝credit に 持ち、chouboReceipts（集計の 入金）には 入れない（集計の 請求は もう 差し引いた 額） */
      /* 当てる 先＝★赤伝の 日 以前で 一番 新しい 正の 紙から 古い 方へ★、余れば 後の 紙へ（taiketsu 4回目 止A）
         一番 古い 紙から 当てると、払い終わった 9月に 当たって 9月の 入金が 10月へ 押し出され、集計の 9月が「一部入金」に 割れた */
      /* ★赤伝の 決まり（taiketsu 6回目で 1つに まとめ直した）★ 集計は 請求月ごとに 赤伝を その 月で 差し引く＝帳簿も 同じ 順で 当てる
         ①入金より 先に ★同じ 月★の 正の 紙（新しい 方から）→ ★前の 月★の 正の 紙（新しい 方から）
         ②返金（マイナスの 入金）は まず ★まだ 引き切れていない 赤伝★に 当てる（こちらが 返した お金＝その 赤伝は 済み）
         ③入金を 全部 充てた 後に まだ 残る 赤伝は 後の 月の 紙へ（古い 方から）
         ④それでも 残れば 赤伝の 紙に 残る＝残りが マイナス＝過入金（こちらが 返す 額）
         前は「日付で 以前→後」を 入金より 先に 当てたので、月の 途中の 返品の 赤伝が 払い終わった 9月に 当たって 集計が 割れ（止A）、
         返金した 赤伝が 後の 10月の 紙を「一部入金」に した（止C）。 */
      var tsuki = function (c) { return String(c.v.issue_ymd || '').slice(0, 7); };
      var ate = function (n, m) {
        if (n.left <= 0 || m === n || m.gaku <= 0) return;
        var sp = m.gaku - m.credit - m.paid; if (sp <= 0) return;
        var u = Math.min(sp, n.left); m.credit += u; n.credit -= u; n.left -= u;
      };
      var reds = cells.filter(function (n) { return n.gaku < 0; });
      reds.forEach(function (n) { n.left = -n.gaku; });
      reds.forEach(function (n) {
        var ym = tsuki(n), j;
        for (j = cells.length - 1; j >= 0; j--) { if (tsuki(cells[j]) === ym) ate(n, cells[j]); }
        for (j = cells.length - 1; j >= 0; j--) { if (tsuki(cells[j]) < ym) ate(n, cells[j]); }
      });
      p.rcs.forEach(function (r) {
        var amt = Number(r.amount) || 0;
        if (!cells.length || !amt) return;
        var i, c, t;
        if (amt > 0) {                                               /* ★古い 請求書から 順に 充てる★ */
          for (i = 0; i < cells.length && amt > 0; i++) {
            c = cells[i]; var room = c.gaku - c.credit - c.paid; if (room <= 0) continue;
            t = Math.min(room, amt); put(c, r, t); amt -= t;
          }
          if (amt > 0) put(cells[cells.length - 1], r, amt);        /* 余りは 一番 新しい 1通（過入金） */
        } else {                                                     /* ★返金は まだ 引き切れていない 赤伝 → 新しい 方から 戻す★ */
          var back = -amt;
          for (i = 0; i < reds.length && back > 0; i++) {
            c = reds[i]; var owe = c.left + c.paid; if (owe <= 0) continue;   // 赤伝の まだ 返していない 額（paid は 返金で マイナス）
            t = Math.min(owe, back); put(c, r, -t); back -= t;
          }
          for (i = cells.length - 1; i >= 0 && back > 0; i--) {
            c = cells[i]; if (c.paid <= 0) continue;
            t = Math.min(c.paid, back); put(c, r, -t); back -= t;
          }
          if (back > 0) put(cells[cells.length - 1], r, -back);
        }
      });
      /* ③ まだ 残る（返金も されていない）赤伝は 後の 月の 紙へ（古い 方から） */
      reds.forEach(function (n) {
        var rest = n.left + n.paid; if (rest <= 0) return;            // 返金で 済んだ 分は 当てない
        var keep = n.left; n.left = rest;
        var ym = tsuki(n);
        for (var j = 0; j < cells.length; j++) { if (tsuki(cells[j]) > ym) ate(n, cells[j]); }
        n.left = keep - (rest - n.left);
      });
    });
    _cbKey = key; _cbVal = { ok: rs !== null && rs !== undefined, parts: parts, byInv: byInv, byRc: byRc, invById: invById, warn: warn };
    return _cbVal;
  }
  /** ★帳簿で 充てた 入金★を 1通ごとの 行に した 写し（集計の REP.summarize に 渡す）。読めない 時は null */
  function chouboReceipts() {
    var L = choubo();
    if (!L.ok || L.warn.length) return null;   // 数えられない 取引先が ある 時は 集計の 入金も「未確認」（0円と 言わない）
    if (machiZen().length) return null;        // ★返事が 決まらない 入金が 1件でも ある★（件6）
    var out = [];
    Object.keys(L.byInv).forEach(function (id) {
      L.byInv[id].alloc.forEach(function (a) { out.push({ invoice_id: id, amount: a.amount, ymd: a.rc.ymd || '' }); });
    });
    return out;
  }
  function payStateOf(inv) {
    var g = gakuOf(inv) || 0;            /* ★払ってもらう 額（源泉の 後）と 比べる★ */
    var L = choubo();
    if (!L.ok) return DOC.paymentStateOf({ id: inv.id, grand_total: g }, null);
    if (inv && L.parts[String(inv.partner_id || '')] && L.parts[String(inv.partner_id || '')].voidWarn) {
      var sw = DOC.paymentStateOf({ id: inv.id, grand_total: g }, null); sw.voidWarn = true; return sw;   // 止めて 警告（未確認）
    }
    var ms = inv ? machiOf(inv.partner_id) : [];
    if (ms.length) {                                                 // ★返事が 決まらない 入金が ある 取引先★（件6）
      var sm = DOC.paymentStateOf({ id: inv.id, grand_total: g }, null); sm.machi = ms; return sm;
    }
    var c = inv && L.byInv[inv.id];
    if (!c) return DOC.paymentStateOf({ id: inv.id, grand_total: g }, S.receipts);   // 下書き・取り消し（帳簿の 外）
    /* 状態の 決め方は DOC.paymentStateOf 1本（充てた 分を その 1通の 入金として 渡す） */
    var st = DOC.paymentStateOf({ id: inv.id, grand_total: g },
      c.alloc.map(function (a) { return { invoice_id: inv.id, amount: a.amount, ymd: a.rc.ymd || '' }; }));
    /* 赤伝で 差し引いた 分は ★入金に 混ぜない★（「充てた入金」の 額は お金だけ）＝残りと 状態だけに 効かせる */
    st.credit = c.credit;
    if (c.credit) {
      st.remain = st.total - st.paid - c.credit;
      /* ★状態は 残りの 符号で 決める★（入金と 貸しが 打ち消して 0 でも、残りが マイナスなら 過入金＝返す 額が ある・taiketsu 4回目 止B） */
      /* 入金 0 で 赤伝だけ 当たった 紙は「未入金」（1円も 入っていない＝集計と 同じ 言葉・taiketsu 7回目 止3） */
      st.state = st.remain < 0 ? 'over' : st.remain === 0 ? 'paid' : (st.paid === 0 ? 'unpaid' : 'partial');
    }
    /* ★引ける 紙が 無い 赤伝★も 残りが マイナス＝こちらが 返す 額が ある＝過入金（「未入金」と 言わない・taiketsu 5回目 止2） */
    if (st.remain < 0) st.state = 'over';
    st.alloc = c.alloc;
    return st;
  }
  /** ★次の 紙の 繰越★＝その 紙より 前に 出した 請求書の gakuOf の 合計 − その 取引先の 入金の 合計
   *  紙に 刷る 形（CARRY と 同じ 形）に して 返す：
   *    前回請求額＝前回の 紙の 時点で 残っていた 額（前回までの gakuOf − 前回の 紙の 日より 前の 入金）
   *    ご入金額 ＝前回の 紙の 日 以後の 入金 ／ 繰越＝前回請求額 − ご入金額（＝①の 式と 同じ 数） */
  /* ═══ ★入金の 足し・消しの 返事が 決まらない 間は 繰越を 数えない★（2026-12-22 件5）═══
     前は 記録が 入ったか 分からない まま 次の 紙を 発行でき、払って もらった 30,000 を もう一度 請求する 紙が 固まった。
     足す側＝S.payMachi（断られた 物は 入って いない＝数えない）／消す側＝S.keshiMachi。
     ★相手は 今の 一覧の 紙で 見る★（送った 後に 紙の 取引先を 直した 時、その 入金は 新しい 相手の 物） */
  function machiOf(pid) {
    pid = String(pid || ''); if (!pid) return [];
    return machiZen().filter(function (m) { return String(m.inv.partner_id || '') === pid; });
  }
  /** 決まって いない 控え 全部（取引先を 問わない＝集計が 使う） */
  function machiZen() {
    var L = choubo();
    var hirou = function (hako, kesu) {
      return Object.keys(hako).map(function (k) {
        var p = hako[k], v = L.invById[p.inv];
        return { kesu: kesu, rc: p.rc, inv: v || { id: p.inv, partner_id: p.aite, no: p.rc.invoice_no }, jotai: p.jotai, osoi: !!p.osoi };
      }).filter(function (m) { return m.jotai !== 'kotowari'; });
    };
    return hirou(S.payMachi, false).concat(hirou(S.keshiMachi, true));
  }
  /** 止めた 訳（1件 1行）＝どの 相手の どの 入金か・次に 何を するか */
  function machiJi(ms) {
    return ms.map(function (m) {
      var atama = '【' + (partnerName(m.inv) || '取引先') + '】' + payGakuJi(m.rc) + ' の' + payNani(m.rc);
      if (m.kesu) return atama + 'の取り消しの 返事を 待っています。変わらない時は アプリを開き直してください';
      return atama + 'が 記録できたか まだ分かりません。一覧の 請求書 ' + (m.inv.no || '（番号なし）')
        + (m.inv.status === 'void' ? '（取り消した請求書）' : '') + ' の［入金］を開いて 確かめてから 発行してください';
    }).join('\n');
  }
  function carryFromLedger(v, thisTotal) {
    var src = billSrc();
    var list = (src.ok === true) ? src.list : (S.invoices || []);
    var pid = String(v.partner_id || '');
    /* ★日付で 切らない★＝この 紙 以外の 発行済み 全部（2026-10-24 taiketsu 止2）
       前は この 紙より 後の 日付の 請求書と その 入金を 外していた＝請求日を 前に さかのぼった 紙（請求漏れ）で、
       もう 払ってもらった 額を もう一度 請求し（9/30 付けで 11,000 の 所 44,000）、一覧の「入金済」と 食い違った。
       取引先の 残り（帳簿の 消込と 同じ 数）を そのまま 繰り越す。 */
    var mae = list.filter(function (x) {
      return x && x.id !== v.id && (x.doc_type || 'invoice') === 'invoice' && x.status === 'issued'
        && String(x.partner_id || '') === pid;
    }).sort(choubo_jun);
    if (!mae.length) {
      return { state: 'first', prevNo: '', prevTotal: null, paid: null, carry: null,
        thisTotal: thisTotal, grandTotal: thisTotal, label: CARRY.STATE_LABEL.first, rcIn: 0, rcOut: 0 };
    }
    var prev = mae[mae.length - 1];
    if (S.receipts === null || S.receipts === undefined) {
      return { state: 'unknown', prevNo: prev.no || '', prevTotal: null, paid: null, carry: null,
        thisTotal: thisTotal, grandTotal: null, label: CARRY.STATE_LABEL.unknown };
    }
    var L = choubo();
    if (L.parts[pid] && L.parts[pid].voidWarn) {                   // ★止めて 警告★（司さん 10-25）
      return { state: 'unknown', prevNo: prev.no || '', prevTotal: null, paid: null, carry: null,
        thisTotal: thisTotal, grandTotal: null, label: CARRY.STATE_LABEL.unknown, voidWarn: true, why: VOIDWARN };
    }
    var ms = machiOf(pid);
    if (ms.length) {                                               // ★返事が 決まらない 入金が ある★（件5）
      return { state: 'unknown', prevNo: prev.no || '', prevTotal: null, paid: null, carry: null,
        thisTotal: thisTotal, grandTotal: null, label: CARRY.STATE_LABEL.unknown, machi: true, why: machiJi(ms) };
    }
    var ids = {}, sumG = 0;
    mae.forEach(function (x) { ids[x.id] = 1; sumG += (gakuOf(x) || 0); });
    var before = 0, since = 0, rcIn = 0, rcOut = 0;
    /* その 取引先の 入金（この 紙 自身に 記録した 物だけ 除く） */
    var p = L.parts[pid] || { rcs: [] };
    p.rcs.forEach(function (r) {
      var on = L.invById[r.invoice_id];
      if (!on || on.id === v.id) return;
      var amt = Number(r.amount) || 0;
      if (r.ymd && prev.issue_ymd && r.ymd < prev.issue_ymd) before += amt; else since += amt;
      if (amt < 0) rcOut += amt; else rcIn += amt;     // 入金（プラス）と 返金（マイナス）を 分けて 数える（★1つの 輪で 数える＝同じ 輪を 2つ 作らない★）
    });
    var prevTotal = sumG - before;
    var carry = prevTotal - since;
    /* ★ご入金額＝前回の 紙を 出した 後に 増えた 入金★（2026-11-03 taiketsu 設計前）
       発行の 時に その 時 数えた 入金の 合計（rcIn）と 返金の 合計（rcOut）を 写しに 刻み、次の 紙では「その 後に 増えた 入金＋返金」を ご入金額に する。
       前は 入金の 日付で 割っていた＝前回の 紙の 発行日より 前の 日付の 入金は 前回請求額から 黙って 引かれ、
       9月 11,000 を 9/25 付けで 払うと 10月の 紙が「前回請求額 0／ご入金額 0」（前回の 紙は 11,000）と 刷った。
       前回請求額＝繰越＋ご入金額（足し引きは 必ず 合う）。繰越の 額そのものは 前と 1円も 変わらない。
       rcIn・rcOut の 無い 古い 紙が 前回の 時は 前の 日付の 割り方の まま（悪くは ならない）。 */
    var pc = prev.snapshot && prev.snapshot.carry;
    var num = function (x) { return (typeof x === 'number' && Number.isFinite(x)) ? x : NaN; };
    var pIn = pc ? num(pc.rcIn) : NaN, pOut = pc ? num(pc.rcOut) : NaN;
    /* ★新しい 割り方は「前回の 紙の 後に 入金が 減っていない・返金が 消えていない」時だけ★（taiketsu 止1・2回）
       入金を 消した／打ち直した・返金を 消した・取り消して 充てない 設定に した 時は 写しの 合計だけが 残り、
       受け取っていない 返金や 受け取っていない 入金を 刷る＝その 時は 前の 日付の 割り方に 戻す（繰越の 額は どちらでも 同じ）。 */
    if (Number.isFinite(pIn) && Number.isFinite(pOut) && rcIn >= pIn && rcOut <= pOut) {
      since = (rcIn - pIn) + (rcOut - pOut);
      prevTotal = carry + since;
    }
    return { state: carry < 0 ? 'over' : 'ok', prevNo: prev.no || '', prevTotal: prevTotal, paid: since, carry: carry, rcIn: rcIn, rcOut: rcOut,
      thisTotal: thisTotal, grandTotal: (thisTotal === null || thisTotal === undefined) ? null : carry + thisTotal,   // ★null に 足すと 繰越だけが 合計に なる★
      label: carry < 0 ? CARRY.STATE_LABEL.over : '' };
  }
  function payLabel(inv) {
    // ★発行していない紙に「未入金」と書かない★（まだ請求していない＝入金の話が無い）
    if (inv.status !== 'issued') return '';
    var st = payStateOf(inv);
    var lb = DOC.PAY_STATE_LABEL[st.state] || '';
    /* ★状態の言葉だけでは督促の判断ができない。いくら残っているかまで出す★ */
    if (st.state === 'partial') lb += '　残り ' + yen(st.remain) + ' 円';
    else if (st.state === 'over') lb += '　' + yen(-st.remain) + ' 円 多い';
    return lb;
  }

  /* ═══ ★よく使う品目★ ═══
     ・数え方は seikyu-items.learn が唯一の正（ここでは数えない）
     ・★出す物が無い時は 候補の箱ごと 出さない★（空の候補は「壊れている」に見える） */
  var itemsCache = null, itemsKey = '';
  function itemList() {
    var IT = global.SeikyuItems; if (!IT) return [];
    var list = S.invoices || [];
    var key = list.length + ':' + (S.kind || 'invoice');
    if (itemsCache && itemsKey === key) return itemsCache;
    itemsKey = key;
    itemsCache = IT.learn(list, { kind: S.kind || 'invoice' });
    return itemsCache;
  }
  function drawItemList() {
    var host = $('items-dl'); if (!host) return;
    host.innerHTML = itemList().map(function (it) {
      return '<option value="' + esc(it.name) + '"></option>';
    }).join('');
  }

  /* ═══ ★集計★（司さん 2026-08-30「競合が当たり前にしてる事は こちらも当たり前に」）═══
     ・数え方は seikyu-report.js（その中も seikyu-doc.paymentStateOf を呼ぶ）＝★ここでは1つも数え直さない★
     ・★入金が読めていない時は「未確認」と書く★（0円と書かない）
     ・★集計は 請求書だけ★（見積は 請求ではない）
     ★2026-10-23 置き場を「請求/集計」の 画面へ 移した★（司さん「代行請求書と全く同じ作りでやって」）
       ＝見せ方は 代行請求の renderReport（daikou-seikyu.html:12608）と 同じ
         ・上に 請求／入金／残額 の 3つの 枠
         ・取引先ごとの 表（取引先〔状態の札〕｜請求｜入金｜残り・請求の 大きい順＝REP の 並び そのまま）
         ・一番 下に「合計（N社・M件）」
       ★数は REP.summarize の 返した物を そのまま 書くだけ★（1円も 足し直さない）。 */
  var repMonth = null;                       // null＝まだ人が選んでいない（＝いちばん新しい月）

  function reportOf(month, kind, list) {
    var REP = global.SeikyuReport;
    if (!REP) return null;
    /* ★集計の「請求」は 紙の ご請求金額の まま（司さんの「揃えろ」）★、帳簿で 赤伝を 差し引いた 分は creditOf で 別に 渡す
       （taiketsu 7回目 止1＝月を またぐ 赤伝でも 月の 行の 残り＝一覧の 残り）。入金が 読めない 時は 0（今までどおり）。 */
    var L = choubo();
    var creditOf = function (v) { var c = L.ok ? L.byInv[v.id] : null; return c ? c.credit : 0; };
    return REP.summarize({ amountOf: gakuOf, creditOf: creditOf, invoices: list || S.invoices || [], receipts: chouboReceipts(),
      partners: S.partners || [], month: month, kind: kind || S.kind || 'invoice', doc: DOC });
  }
  function ymLabel(m) { return m ? (m.slice(0, 4) + '年' + Number(m.slice(5, 7)) + '月') : ''; }
  function renderReport() {
    var REP = global.SeikyuReport;
    /* ★集計は「請求/集計」の 画面 1か所だけ★（一覧の 頭の 集計は ① 一覧の 席が 外した＝2か所で 同じ数を 出さない）
       ★描くのは 画面に 入った時と 月・切り替えを 押した時★（goScreen／billSegShow／bk-rep-month） */
    var sumEl = $('bk-rep-sum'), body = $('bk-rep-body'), sel = $('bk-rep-month');
    if (!sumEl || !body || !sel || !REP) return;
    var src = billSrc();
    if (src.ok !== true) {
      /* ★読めていない 間は「まだ 発行していない」と 言わない★（嘘に なる・taiketsu 10-24 止1） */
      sel.innerHTML = '<option value="">―</option>'; sumEl.innerHTML = '';
      show($('bk-rep-acts'), false);
      body.innerHTML = '<div class="empty">' + esc(billYomenai(src.ok)) + '</div>';
      return;
    }
    var months = REP.monthsOf(src.list.filter(function (v) {
      return (v.doc_type || 'invoice') === 'invoice' && v.status === 'issued';
    }));
    /* ★1通も 無い 間は 決めない★（null の まま）＝前は 空（ぜんぶ）に 固まり、初めて 発行した後も 最新の月に ならなかった */
    if (repMonth === null || (repMonth && months.indexOf(repMonth) < 0)) repMonth = months.length ? months[0] : null;
    sel.innerHTML = '<option value="">ぜんぶ</option>'
      + months.map(function (m) {
        return '<option value="' + esc(m) + '"' + (m === repMonth ? ' selected' : '') + '>'
          + esc(ymLabel(m)) + '</option>';
      }).join('');
    sel.value = repMonth || '';

    var s2 = reportOf(repMonth || '', 'invoice', src.list);
    var lb = repMonth ? ymLabel(repMonth) : 'ぜんぶ';
    var unk = (s2.totals.paid === null);
    /* ★「この月の集計だけExcelに」は 表が 在る時だけ★（手本 renderReport の repActions と 同じ） */
    show($('bk-rep-acts'), !!s2.seen);
    /* ★読めるように なったら「入金が 読めていない」の 古い 知らせを 残さない★（絵で 見つけた・2026-10-23） */
    if (!unk) box('bk-rep-err', '');
    if (!s2.seen) {
      sumEl.innerHTML = '';
      body.innerHTML = '<div class="empty">' + (months.length ? esc(lb) + 'に 発行した請求書は ありません。' : 'まだ 発行した請求書が ありません。')
        + '（下書きと 取り消した紙は 数えません）</div>';
      return;
    }
    /* ★大きい 金額でも 字を 切らない★（taiketsu 10-24 止3＝320px で 2,689,132円 が「2,689,1…」）
       ＝桁区切りの 後ろで だけ 折れる 様に する（数字の 途中では 割らない）。数は yen() の まま 1円も 変えない */
    var yenW = function (n) { return esc(yen(n)).replace(/,/g, ',<wbr>'); };
    var en = function (n) { return unk ? '未確認' : yenW(n) + '円'; };
    var cell = function (cls, t, v) {
      return '<div class="bk-sum-c' + cls + '"><span class="bk-sum-l">' + t + '</span>'
        + '<span class="bk-sum-v">' + v + '</span></div>';
    };
    var t = s2.totals;
    /* 赤伝の 差し引きが ある 時は 枠も 4つ＝請求 ＋ 差し引き − 入金 ＝ 残額 が 足し算で 合う（taiketsu 8回目 止2） */
    var sashiT = s2.rows.some(function (r) { return r.credit; });
    sumEl.innerHTML = cell('', '請求', yenW(t.total) + '円')
      + (sashiT ? cell('', '赤伝で差し引き', unk ? '未確認' : yenW(-t.credit) + '円') : '')
      + cell('', '入金', en(t.paid))
      + cell(' rem', '残額', en(t.remain));
    var num = function (n, rem) {
      if (n === null || n === undefined) return '<td class="bk-n">未確認</td>';
      return '<td class="bk-n' + (rem && n > 0 ? ' bk-rem' : '') + '">' + yenW(n) + '</td>';
    };
    /* ★赤伝の 差し引きが ある 時だけ 列を 出す★（無い 会社の 表は 今までどおり 3列） */
    var sashi = s2.rows.some(function (r) { return r.credit; });
    var sc = function (n) { return sashi ? num(n === null || n === undefined ? n : -n) : ''; };
    body.innerHTML = '<table class="bk-tbl"><thead><tr><th>取引先</th><th>請求</th>' + (sashi ? '<th>赤伝で差し引き</th>' : '') + '<th>入金</th><th>残り</th></tr></thead><tbody>'
      + s2.rows.map(function (r) {
        var tag = unk ? '' : '<span class="tag ' + (r.state === 'paid' ? 'tag-on'
          : r.state === 'unpaid' ? 'tag-off' : 'tag-mute') + '">'
          + esc(DOC.PAY_STATE_LABEL[r.state] || '') + '</span>';
        return '<tr data-pid="' + esc(r.partnerId) + '"><td class="bk-co">' + tag
          + '<span class="bk-co-n">' + esc(r.name) + '</span></td>'
          + num(r.total) + sc(r.credit) + num(r.paid) + num(r.remain, true) + '</tr>';
      }).join('')
      + '</tbody><tfoot><tr><td>合計（' + s2.rows.length + '社・' + t.count + '件）</td>'
      + num(t.total) + sc(t.credit) + num(t.paid) + num(t.remain, true) + '</tr></tfoot></table>'
      + (sashi ? '<p class="hint">「赤伝で差し引き」は、マイナスの請求書（赤伝）をほかの月の請求書から差し引いた額です。差し引かれた月はマイナス、赤伝の月はほかの月へ回した分がプラスで出ます（残り＝請求 ＋ 赤伝で差し引き − 入金）。</p>' : '')
      + '<p class="hint">金額は 円（税込）。' + esc(lb) + 'に 発行した請求書だけを 数えています（下書きと 取り消した紙は 数えません）。</p>'
      + repNote(src.list, repMonth || '')
      + (unk ? '<p class="hint">' + (choubo().warn.length
        ? esc(VOIDWARN + '（' + choubo().warn.map(function (id) { var pp = partnerById(id); return (pp && pp.data && pp.data.name) || id; }).join('・') + '）')
        : (choubo().ok && machiZen().length) ? esc(machiJi(machiZen())).replace(/\n/g, '<br>')
        : '入金が読めていないので、入金と残りは出していません（0円ではありません）。') + '</p>' : '');
  }

  /** ★この月の集計だけ Excel に★（手本 exportReport＝daikou-seikyu.html:12680）
   *  ・中身は ★画面の 表と 同じ REP.summarize の 数★を そのまま 並べるだけ（足し直さない）
   *  ・金額は 数のまま（相手の Excel で 足し算できる）・桁区切りは 書式で 付ける
   *  ・★入金が 読めていない時は 作らない★（手本と 同じ＝入金0・全部未入金 の 表を 出さない）
   *  ・落とすのは 今の Excel の 出し口（SeikyuOut.excel）1本 */
  /** ★紙の「ご請求金額」と 違って 見える 訳を 字で 言う★（繰越・源泉・控除）＝数は gakuOf 1本 */
  function repNote(list, month) {
    var kuri = 0, gen = 0, ko = 0;
    list.forEach(function (v) {
      if (!v || (v.doc_type || 'invoice') !== 'invoice' || v.status !== 'issued') return;
      if (month && billYm(v) !== month) return;
      var c = v.snapshot && v.snapshot.carry;
      if (c && c.state !== 'first' && Number(c.carry)) kuri++;
      if (v.snapshot && v.snapshot.gensen) gen++;
      if (v.totals && Number(v.totals.deduct)) ko++;
    });
    var t = [];
    if (kuri) t.push(kuri + '通は 紙の「ご請求金額」に 前回からの 繰越が 入っています。ここでは その1通の 分だけを 数えています（繰越分は 前の月で 数えています）');
    if (gen) t.push(gen + '通は 源泉徴収を 引いた 額（相手が 払う 額）で 数えています');
    if (ko) t.push(ko + '通は 控除を 引いた 額で 数えています');
    return t.length ? '<p class="hint" id="bk-rep-note">' + esc(t.join('。') + '。') + '</p>' : '';
  }
  function repExcelSheet() {
    var month = repMonth || '';
    var src = billSrc();
    if (src.ok !== true) return { why: billYomenai(src.ok) };
    var s2 = reportOf(month, 'invoice', src.list);
    if (!s2 || !s2.seen) return { why: 'この月に 発行した請求書が ありません。' };
    if (s2.totals.paid === null && choubo().warn.length) return { why: VOIDWARN };
    if (s2.totals.paid === null && choubo().ok && machiZen().length) return { why: machiJi(machiZen()) };
    if (s2.totals.paid === null) return { why: '入金が 読めていないので、集計の Excel は 作りません（入金0円の 表を 出さない為）。「もっと」の中の「読み直す」を 押してから もう一度 お試しください。' };
    var lb = month ? ymLabel(month) : 'ぜんぶ';
    /* 赤伝の 差し引きが ある 時だけ 列を 足す（画面の 表と 同じ） */
    var sashi = s2.rows.some(function (r) { return r.credit; });
    var aoa = [['月', '取引先', '件数', '請求額'].concat(sashi ? ['赤伝で差し引き'] : [], ['入金額', '残額', '状態'])];
    s2.rows.forEach(function (r) {
      aoa.push([lb, r.name, r.count, r.total].concat(sashi ? [-r.credit] : [], [r.paid, r.remain, DOC.PAY_STATE_LABEL[r.state] || '']));
    });
    var t = s2.totals;
    aoa.push(['合計', s2.rows.length + '社', t.count, t.total].concat(sashi ? [-t.credit] : [], [t.paid, t.remain, '']));
    var numFmt = [];
    for (var r = 1; r < aoa.length; r++) (sashi ? [3, 4, 5, 6] : [3, 4, 5]).forEach(function (c) { numFmt.push({ r: r, c: c, z: AOA.YEN_FMT }); });
    return { sheet: { aoa: aoa, numFmt: numFmt, name: '月次集計',
      cols: [{ wch: 10 }, { wch: 28 }, { wch: 6 }, { wch: 12 }].concat(sashi ? [{ wch: 14 }] : [], [{ wch: 12 }, { wch: 12 }, { wch: 10 }]) },
      name: '月次集計_' + (month || 'ぜんぶ') + '.xlsx' };
  }
  function repExcel() {
    box('bk-rep-ok', ''); box('bk-rep-err', '');
    var x = repExcelSheet();
    if (!x.sheet) { box('bk-rep-err', x.why); return; }
    askNameWith(x.name, 'xlsx', function (n) {
      OUT.excel(x.sheet, n)
        .then(function () { box('bk-rep-ok', n + ' を保存しました。'); })
        .catch(function (e) { box('bk-rep-err', 'Excelが出せませんでした（' + ((e && e.message) || 'error') + '）'); });
    });
  }

  /* ═══ ★請求 / 集計 の「請求書」の側★（2026-10-23）═══
     司さん「請求／集計のページを作って、代行請求書と全く同じ作りでやって」
     手本＝代行請求 #scr-billing（refreshInvoiceSelects 6670・generateInvoices 6730・exportInvoicePDF 7437）
       ・月（既定は 最新の月）と 取引先（先頭「全社」）を 選ぶ → その月・その相手の 紙を 下に 並べる
       ・全社なら ★全部の 紙を 続けて★／PDF も 1つに まとめる（請求書_YYYY-MM_全社.pdf）
     ★新しく 作らない 物★
       ・紙 … 一覧の「確認」（lookPaper）と 同じ paperInput → PAPER.build
       ・PDF … 同じ SeikyuPdf.build（紙ごとに 通して、出来た PDF を 頁ごと つなぐだけ）
       ・Excel … 1通なら doExcel と 同じ道（自社の Excel も 効く）／まとめは 同じ AOA.build を 1冊に
     ★出すのは 発行した 請求書だけ★＝集計（REP.summarize）と 同じ 数え方
       （下書き・取り消し・見積は 出さない＝まだ 請求していない 物を 紙にしない）。 */
  var billSeg = 'invoice';                    // 'invoice'＝請求書 ／ 'report'＝集計
  var billPick = { ym: null, pid: '' };       // ym: null＝まだ人が 選んでいない（＝最新の月）／pid: ''＝全社
  var billKey = '';                           // ★同じ 中身なら 紙を 作り直さない★（読み直しの たびに 枠が ちらつかない）

  /* ★★請求書の 棚★★（taiketsu 10-24 止1）
     S.invoices は 一覧が 今 見ている 種類（S.docType）の 棚＝見積を 見ている 時は 見積しか 入っていない。
     ⇒ 請求/集計は ★一覧の 種類に 依らず 請求書の 棚★から 描く。
       ・一覧が 請求書を 読めている 時 … その 棚（S.invoices）
       ・それ以外 … 別に 読んだ 請求書の 棚（S.billInv）／読めなければ ok=false（読み込み中は null） */
  var _billNo = 0;
  function billSrc() {
    if (S.listKind === 'invoice' && S.listReadOk === true) return { ok: true, list: S.invoices || [] };
    if (S.billOk === true) return { ok: true, list: S.billInv || [] };
    return { ok: (S.billOk === false ? false : null), list: [] };
  }
  function billYomenai(ok) {
    return ok === false
      ? '請求書を 読めていません。通信を 確かめて、もう一度 この画面を 開いてください（一覧の「もう一度読み込む」でも 読み直せます）。'
      : '請求書を 読み込んでいます…';
  }
  function loadBillInv() {
    var my = ++_billNo;
    if (S.billOk !== true) S.billOk = null;
    var p;
    try { p = Promise.resolve(S.store.invoices.list('invoice')); }
    catch (e) { p = Promise.reject(e); }
    return p.then(function (r) {
      if (my !== _billNo) return;
      S.billInv = r || []; S.billOk = true; billRedraw();
      kamiYoyaku();      /* ★繰越の 元が 読めた＝生きた 紙も 描き直す★（見積の 一覧を 見ている 時・taiketsu 9回目 任3） */
    }, function (e) {
      if (my !== _billNo) return;
      console.error('★請求/集計：請求書を 取って来られませんでした★', e);
      S.billOk = false; billRedraw();
    });
  }
  /** ★読み直した 後、請求/集計を 開いていたら 描き直す★（同じ 中身なら 紙は 作り直さない） */
  function billRedraw() {
    /* ★設定の 取引先の 紙の 1行も★（「前回と同じ」は 請求書の 一覧から 決まる）。転んでも 外へ 投げない＝一覧が「読めていません」に ならない */
    try { ptTplEgaku(); } catch (e) { console.error('★取引先の 紙の 1行を 描けませんでした★', e); }
    var sb = $('scr-bill');
    if (!sb || !sb.classList.contains('active')) return;
    try { renderBill(); renderReport(); } catch (e) { box('bk-err', '請求書の画面が 描けませんでした（' + (e && e.message) + '）。'); }
  }
  function billIssued() {
    return billSrc().list.filter(function (v) {
      return v && (v.doc_type || 'invoice') === 'invoice' && v.status === 'issued';
    });
  }
  /** 取引先の 選び肢＝マスタの 順＋★マスタに 無いが 請求書だけ 残っている 相手★（代行請求 6692-6694 と 同じ） */
  function billPartners() {
    var out = [], seen = {};
    var master = S.partners || [];      /* ★マスタの 順★ */
    master.forEach(function (p) {
      if (!p || !p.id || seen[p.id]) return;
      seen[p.id] = 1; out.push({ id: String(p.id), nm: (p.data && p.data.name) || '(名称未設定)' });
    });
    billIssued().forEach(function (v) {
      var id = String(v.partner_id || '');
      if (!id || seen[id]) return;
      seen[id] = 1; out.push({ id: id, nm: partnerName(v) });
    });
    return out;
  }
  function billRows() {
    var order = {};
    billPartners().forEach(function (x, i) { order[x.id] = i; });
    var at = function (v) { var o = order[String(v.partner_id || '')]; return (o === undefined) ? 1e9 : o; };
    return billIssued().filter(function (v) {
      if (billYm(v) !== billPick.ym) return false;
      if (billPick.pid && String(v.partner_id || '') !== billPick.pid) return false;
      return true;
    }).sort(function (a, b) {
      return (at(a) - at(b))
        || String(a.issue_ymd || '').localeCompare(String(b.issue_ymd || ''))
        || String(a.no || '').localeCompare(String(b.no || ''));
    });
  }
  /** ★紙の 中身を 作る★＝「確認」と 同じ paperInput を 1通ずつ 通す（作りかけの 1通は 戻す） */
  function billPaperInputs(rows) {
    var keep = S.cur, keepDirty = S.dirty, out = [];
    try {
      rows.forEach(function (v) {
        var c = JSON.parse(JSON.stringify(v));
        if (!c.data) c.data = {};
        if (!Array.isArray(c.lines) || !c.lines.length) c.lines = [blankLine()];
        S.cur = c;
        var pi = null;
        try { pi = paperInput(); } catch (e) { pi = null; }
        out.push({ v: v, pi: pi });
      });
    } finally { S.cur = keep; S.dirty = keepDirty; }
    /* paperInput は 入力の 画面の 合計も 塗り直す＝★入力で 開いている 1通で 塗り直して 戻す★ */
    if (rows.length && S.cur && S.cur === S.gamen) { try { recalc(); } catch (e) { /* 戻せなくても 紙は 出す */ } }
    return out;
  }
  function billPartnerName(pid) {
    var ps = billPartners();
    for (var i = 0; i < ps.length; i++) if (ps[i].id === pid) return ps[i].nm;
    return '';
  }
  function billSegShow(seg) {
    billSeg = (seg === 'report') ? 'report' : 'invoice';
    Array.prototype.forEach.call(document.querySelectorAll('#scr-bill .bk-panel'), function (p) {
      p.classList.toggle('on', p.getAttribute('data-bseg') === billSeg);
    });
    Array.prototype.forEach.call(document.querySelectorAll('#scr-bill .bk-seg-b'), function (b) {
      var on = b.getAttribute('data-bseg') === billSeg;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    if (billSeg === 'report') renderReport(); else renderBill();
  }
  /* ★PDF を 作っている 間は ボタンを 止めた ままに する★（taiketsu 11-09 任b＝作る 間に 月を 変えると 押せる 姿に 戻り、
     終わると 押す前の 姿に 戻して いた）＝作る 間は 終わった 時に 戻す 値の 方を 書き換える */
  function billBtnDis(id, v) {
    var b = $(id); if (!b) return;
    var m = (pdfChu || []).filter(function (x) { return x.b === b; })[0];
    if (m) m.d = v; else b.disabled = v;
  }
  function renderBill() {
    var mSel = $('bk-month'), pSel = $('bk-partner'), host = $('bk-papers');
    if (!mSel || !pSel || !host) return;
    var src = billSrc();
    if (src.ok !== true) {
      /* ★読めていない／読み込み中は その事を 言って 2つとも 止める★（「まだ 発行していない」と 嘘を 言わない） */
      mSel.innerHTML = '<option value="">―</option>'; pSel.innerHTML = '<option value="">全社</option>';
      $('bk-none').textContent = billYomenai(src.ok); show($('bk-none'), true);
      ['b-bk-pdf', 'b-bk-xlsx'].forEach(function (id) { billBtnDis(id, true); });
      setText('bk-count', ''); host.innerHTML = ''; billKey = '';
      return;
    }
    var months = global.SeikyuReport ? global.SeikyuReport.monthsOf(billIssued()) : [];
    if (billPick.ym === null || months.indexOf(billPick.ym) < 0) billPick.ym = months[0] || '';
    mSel.innerHTML = months.length
      ? months.map(function (m) {
        return '<option value="' + esc(m) + '"' + (m === billPick.ym ? ' selected' : '') + '>' + esc(ymLabel(m)) + '</option>';
      }).join('')
      : '<option value="">（発行した月が ありません）</option>';
    mSel.value = billPick.ym;
    var ps = billPartners();
    if (billPick.pid && !ps.some(function (x) { return x.id === billPick.pid; })) billPick.pid = '';
    pSel.innerHTML = '<option value="">全社</option>' + ps.map(function (x) {
      return '<option value="' + esc(x.id) + '"' + (x.id === billPick.pid ? ' selected' : '') + '>' + esc(x.nm) + '</option>';
    }).join('');
    pSel.value = billPick.pid;

    var rows = billRows();
    var dare = billPick.pid ? billPartnerName(billPick.pid) : '全社';
    /* ★無い時は 何が 無いかを 字で 出す★＋★3つとも 押せなくする★（黙って 何も起きない を 作らない） */
    var none = $('bk-none');
    if (!months.length) {
      none.textContent = 'まだ 発行した請求書が ありません。「入力」で 作って「発行する」を 押すと、ここに 紙が 出ます（下書きは 出しません）。';
    } else if (!rows.length) {
      none.textContent = ymLabel(billPick.ym) + 'の ' + dare + (billPick.pid ? ' 宛ての' : 'の')
        + ' 発行した請求書は ありません（下書きと 取り消した紙は 出しません）。別の月か 取引先を 選んでください。';
    }
    show(none, !rows.length);
    ['b-bk-pdf', 'b-bk-xlsx'].forEach(function (id) { billBtnDis(id, !rows.length); });
    var kei = 0, yomeru = 0;
    rows.forEach(function (v) { var g = gakuOf(v); if (typeof g === 'number') { kei += g; yomeru++; } });
    /* ★金額の 読めない 1通を 黙って 抜かない★（一覧の 件数行と 同じ 注記） */
    setText('bk-count', rows.length ? (ymLabel(billPick.ym) + '・' + dare + '　' + rows.length + '通（発行済み）'
      + '　合計 ' + yen(kei) + ' 円' + (yomeru < rows.length ? '（金額が 入っている ' + yomeru + '通ぶん）' : '')) : '');

    /* ★紙★ 同じ 中身なら 作り直さない（入金の 印などで 一覧を 読み直しても 枠が ちらつかない） */
    var key = billPick.ym + '|' + billPick.pid + '|' + rows.map(function (v) {
      return v.id + ':' + (v.updated_at || '') + ':' + (v.totals && v.totals.grandTotal);
    }).join(',');
    if (key === billKey && host.children.length === rows.length) return;
    billKey = key;
    var made = billPaperInputs(rows);
    host.innerHTML = made.map(function (x, i) {
      var v = x.v;
      return '<div class="card bk-paper" data-id="' + esc(v.id) + '">'
        + '<div class="bk-pname">' + esc(v.no || '（未採番）') + '　' + esc(partnerName(v))
        + '<span class="bk-pdate">' + esc(v.issue_ymd || '') + '</span></div>'
        + (x.pi
          ? '<div class="pv-wrap" id="bk-wrap-' + i + '"><iframe class="pv" id="bk-pv-' + i + '" title="請求書の紙" tabindex="-1"></iframe></div>'
          : '<div class="warn">この紙は 中身が 整っていないので 出せません。一覧の「修正」から 直してください。</div>')
        + '</div>';
    }).join('');
    made.forEach(function (x, i) {
      if (!x.pi) return;
      var f = $('bk-pv-' + i); if (!f) return;
      var fit = function () { fitPreviewOf('bk-pv-' + i, 'bk-wrap-' + i); };
      f.onload = fit;
      f.srcdoc = PAPER.build(x.pi).html;
      /* srcdoc は 端末によって load が 来ない 事が 在るので 時間でも 1度 合わせる（確認と 同じ） */
      global.setTimeout(fit, 260);
    });
  }

  /* ── 出す（PDF／印刷／Excel） ── */
  function billMade() {
    var rows = billRows();
    if (!rows.length) { box('bk-err', 'この月・この取引先の 発行した請求書が ありません。'); return null; }
    var made = billPaperInputs(rows);
    var ng = made.filter(function (x) { return !x.pi; });
    if (ng.length) {
      /* ★黙って 抜かない★＝1通でも 作れなければ 出さずに どれかを 言う */
      box('bk-err', '中身が 整っていない 紙が ' + ng.length + '通 あるので 出せません（'
        + ng.map(function (x) { return x.v.no || '（未採番）'; }).join('・') + '）。一覧の「修正」から 直してください。');
      return null;
    }
    return made;
  }
  /** 名前＝1通なら 中身から（seikyu-name）／まとめは 代行請求と 同じ 請求書_YYYY-MM_全社（1社なら 相手の名前） */
  function billName(made, ext) {
    if (made.length === 1) {
      var pi = made[0].pi;
      return NAME.suggest({ docType: pi.inv.doc_type, issueYmd: pi.inv.issue_ymd,
        partnerName: pi.partner.name, grandTotal: nameGakuOf(pi), ext: ext });
    }
    var who = billPick.pid ? (NAME.sanitize(billPartnerName(billPick.pid)) || '取引先') : '全社';
    return '請求書_' + billPick.ym + '_' + who + '.' + ext;
  }
  /** ★PDF は 紙ごとに 今の 作り（SeikyuPdf.build）を 通し、出来た 頁を 1つに つなぐ★ */
  function billPdfBytes(made, name) {
    var PDF = global.SeikyuPdf;
    if (!PDF) return Promise.reject(new Error('PDFを作る部品が読めていません。画面を開き直してください'));
    var all = [], miss = [], bad = 0;
    var chain = made.reduce(function (p, x) {
      return p.then(function () {
        lastPaperHtml = PAPER.build(Object.assign({}, x.pi, { title: name })).html;
        return PDF.build(lastPaperHtml, { base: '../' }).then(function (bytes) {
          all.push(bytes);
          (PDF.lastMissing ? PDF.lastMissing() : []).forEach(function (c) { if (miss.indexOf(c) < 0) miss.push(c); });
          bad += (PDF.lastBadImages ? PDF.lastBadImages() : []).length;
        });
      });
    }, Promise.resolve());
    return chain.then(function () {
      if (all.length === 1) return all[0];
      var L = global.PDFLib;   /* ★SeikyuPdf.build が 読んだ 同じ 道具★（新しく 読みに 行かない） */
      if (!L || !L.PDFDocument) throw new Error('PDFを つなぐ部品が 読めていません');
      return L.PDFDocument.create().then(function (out) {
        return all.reduce(function (p, b) {
          return p.then(function () {
            return L.PDFDocument.load(b).then(function (src) {
              return out.copyPages(src, src.getPageIndices()).then(function (pages) {
                pages.forEach(function (pg) { out.addPage(pg); });
              });
            });
          });
        }, Promise.resolve()).then(function () { return out.save(); });
      });
    }).then(function (bytes) { return { bytes: bytes, miss: miss, bad: bad }; });
  }
  /** 「2026-10」→「2026年10月分」（共有の 字を 他の 紙と 揃える・taiketsu 11-06 任7） */
  function ymJi(ym) {
    var m = /^(\d{4})-(\d{2})$/.exec(String(ym || ''));
    return m ? (Number(m[1]) + '年' + Number(m[2]) + '月分') : String(ym || '');
  }
  /** ★「📄 印刷 / 送る」1つ★（2026-11-09・見本 daikou-seikyu・司さん 10-29）＝開く（そこの 共有ボタンから 送る・印刷する。★ブラウザの 印刷は 使わない★） */
  function billPdf(made, name, yobi) {
    box('bk-err', '');
    if (!pdfChuHajime()) { box('bk-ok', 'PDFを作っています…（出来るまで 少し 待ってください）'); return; }
    pdfHajimeJi('bk-ok', yobi + 'を作っています…（' + made.length + '通・字を紙に埋め込むので 少し待ちます）');
    /* ★「渡した」印は 出来た 後だけ★（taiketsu 10-24 止2）＝作れなかった PDF で 印を 付けない。
       ★全社を まとめた PDF は 付けない★（取引先ごとに 送れない 物＝送った 証に ならない）。
       ★2026-11-09★ 前の「印刷」は 全社の まとめでも 付けていた（c88e8132 の 自分たちの 決め）＝1つに した 時に 付けない 側へ 揃えた */
    var hitori = made.every(function (x) { return String(x.v.partner_id || '') === String(made[0].v.partner_id || ''); });
    var shirushi = hitori;
    billPdfBytes(made, name).then(function (r) {
      /* ★共有に 添える 字★（11-06「B」）＝1社なら その紙の 字・全社の まとめは 月と 通数 */
      var okuriJi = hitori
        ? shareTextFor(made[0].pi) + (made.length > 1 ? '（' + made.length + '通）' : '')
        : ['請求書', ymJi(billPick.ym), '全社（' + made.length + '通）'].filter(function (x) { return x; }).join(' ');
      return OUT.pdfOpen(r.bytes, name, okuriJi, function () { if (shirushi) billOkutta(made); box('bk-ok', shareMsg({ how: 'share' }, yobi)); }).then(function (o) {
        kyouyuNoAto(o);   /* ★12-21 SLIM-A★ */
        /* ★共有を やめた 時・帯で 押し直しを 待つ 時は「渡した」印を 付けない★（帯で 送れたら onShared で 付く・taiketsu 11-06 止3） */
        if (shirushi && !(o && (o.cancelled || o.how === 'need-tap'))) billOkutta(made);
        box('bk-ok', (shareMsg(o, yobi) || akeJi(o, yobi + '（' + made.length + '通）'))
          + (r.miss.length ? 'この字は 字体に無いので 〓 で出しました：' + r.miss.join('') : '')
          + (r.bad ? '出せなかった絵が ' + r.bad + '件 あります' : '')
          + (shirushi ? '' : '（全社の まとめは 取引先ごとに 送れないので「渡した」印は 付けません。取引先を 選んで 出すと 付きます）'));
      });
    }).catch(function (e) {
      pdfDameJi('bk-ok', 'bk-err', e, 'PDF');
    }).then(pdfChuOwari, pdfChuOwari);
  }
  /** ★渡した 印★（一覧の「PDF」「印刷」と 同じ 決まり＝okutta）。読み直しは 最後に 1回だけ */
  function billOkutta(made) {
    if (!S.store || !S.store.invoices || !S.store.invoices.markSent) return;
    var at = new Date().toISOString(), waits = [];
    made.forEach(function (x) {
      var v = x.v;
      if (!v || !v.id || DOC.statusOf(v) !== 'issued' || v.sent_at) return;
      v.sent_at = at;
      waits.push(S.store.invoices.markSent(v.id, at).then(function (r) {
        if (!r || !r.ok) v.sent_at = '';          /* しまえなければ 印も 戻す（嘘を 残さない） */
      }, function () { v.sent_at = ''; }));
    });
    if (waits.length) Promise.all(waits).then(function () { return loadList(); }).catch(function () { /* 印だけ・客の 操作では ない */ });
  }
  function billExcel(made, name) {
    box('bk-err', '');
    if (made.length === 1) {
      /* ★1通＝doExcel と 同じ 道★（自社の Excel を 覚えていれば そちらに 入れる） */
      var keep = S.cur, keepDirty = S.dirty, b = null, sheet = null;
      try {
        S.cur = JSON.parse(JSON.stringify(made[0].v));
        if (!S.cur.data) S.cur.data = {};
        b = bookExcel(name);
        if (!b) sheet = AOA.build(made[0].pi);
      } finally { S.cur = keep; S.dirty = keepDirty; }
      if (S.cur && S.cur === S.gamen) { try { recalc(); } catch (e) { /* 戻せなくても 出す */ } }
      var p = b ? b.then(function (out) {
        return '自社の Excel に 入れて 出しました（書いたセル ' + out.wrote.length + '個'
          + (out.skipped.length ? '／入れられなかった ' + out.skipped.length + '個' : '') + '）。';
      }) : OUT.excel(sheet, name).then(function () { return name + ' を保存しました。'; });
      p.then(function (m) { box('bk-ok', m); })
        .catch(function (e) { box('bk-err', (e && e.dedStop) ? e.message : 'Excelが出せませんでした（' + ((e && e.message) || 'error') + '）'); });
      return;
    }
    /* ★まとめ＝1冊に 紙ごとの シート★（中身は 同じ AOA.build・書き方は SeikyuOut.excel と 同じ） */
    var X = global.XLSX;
    if (!X || !global.FileOut) { box('bk-err', 'Excelの部品が 読めていません。画面を開き直してください。'); return; }
    var wb = X.utils.book_new(), used = {};
    made.forEach(function (x, i) {
      var sh = AOA.build(x.pi);
      var ws = X.utils.aoa_to_sheet(sh.aoa);
      if (sh.cols) ws['!cols'] = sh.cols;            // ★これが無いと相手の画面で ######## になる
      if (sh.merges.length) ws['!merges'] = sh.merges;
      (sh.numFmt || []).forEach(function (f) {
        var ref = X.utils.encode_cell({ r: f.r, c: f.c });
        if (ws[ref] && typeof ws[ref].v === 'number') ws[ref].z = f.z;
      });
      /* シートの 名前＝請求番号（Excel の 決まり＝31字まで・[]:*?/\ は 使えない・同じ名前は 置けない） */
      var nm = String(x.v.no || ('請求書' + (i + 1))).replace(/[\[\]:*?\/\\]/g, '-').slice(0, 28) || ('請求書' + (i + 1));
      var base = nm, k = 2;
      while (used[nm]) nm = base.slice(0, 25) + '(' + (k++) + ')';
      used[nm] = 1;
      X.utils.book_append_sheet(wb, ws, nm);
    });
    var bytes = X.write(wb, { bookType: 'xlsx', type: 'array' });
    OUT.chijimeru(bytes).then(function (b) { return global.FileOut.deliver(b, name); })
      .then(function () {
        box('bk-ok', name + ' を保存しました（' + made.length + '通を 1冊に・1通 1シート）。'
          + (bookSaved() ? '自社の Excel に 入れるのは 1通ずつの 時です（取引先を 選ぶと 使えます）。' : ''));
      })
      .catch(function (e) { box('bk-err', 'Excelが出せませんでした（' + ((e && e.message) || 'error') + '）'); });
  }

  /* ═══ ★毎月の請求（今月まだの相手）★ ═══
     ・見つけ方は seikyu-recurring.js が唯一の正（ここでは数えない）
     ・★勝手に作らない★＝出すのは「まだですよ」の1行と 押す物だけ
     ・押したら ★前回の紙を 複製する★（複製の決まりは seikyu-doc.duplicateDoc） */
  function renderRecurring() {
    var host = $('rec-box'); if (!host) return;
    var RC = global.SeikyuRecurring;
    var isInv = (S.kind || 'invoice') === 'invoice';
    if (!RC || !isInv) { host.innerHTML = ''; return; }
    var due = RC.dueList({ invoices: S.invoices || [], partners: S.partners || [],
      ym: RC.ymOf(todayYmd()) })
      /* ★消した 取引先は 出さない★（taiketsu 10-23 止B＝押すと 消した 相手の 下書きが 出来て 発行は 出来ない） */
      .filter(function (d) { return !!ptLive(d.partnerId); });
    if (!due.length) { host.innerHTML = ''; return; }
    var ym = RC.ymOf(todayYmd());
    var lb = ym.slice(0, 4) + '年' + Number(ym.slice(5, 7)) + '月';
    host.innerHTML = '<div class="card rec-card">'
      + '<p class="rec-h">毎月 出している相手で、' + esc(lb) + 'ぶんが まだの人がいます。</p>'
      + due.map(function (d) {
        return '<div class="rec-row"><span class="rec-n">' + esc(d.name)
          + '<span class="rec-k">' + esc(d.lastYm.slice(0, 4)) + '年'
          + Number(d.lastYm.slice(5, 7)) + '月まで ' + d.run + 'か月つづけて 出しています'
          + (d.lastTotal ? '（前回 ' + yen(d.lastTotal) + ' 円）' : '') + '</span></span>'
          + '<button class="mini" type="button" data-rec="' + esc(d.lastId) + '">前回と同じ内容で作る</button>'
          + '</div>';
      }).join('')
      + '<p class="hint">押すと 前回の中身を 写した下書きが 出来ます（番号と請求日は 取り直します）。'
      + 'この画面が 勝手に 請求書を 作る事は ありません。</p>'
      + '</div>';
    Array.prototype.forEach.call(host.querySelectorAll('[data-rec]'), function (b) {
      b.onclick = function () { return recurFrom(b.getAttribute('data-rec')); };
    });
  }
  /** 前回の紙から 今月ぶんを 作る（＝複製と 同じ道を通る） */
  function recurFrom(id) {
    var src = null, list = S.invoices || [];
    for (var i = 0; i < list.length; i++) if (list[i].id === id) src = list[i];
    if (!src) { box('list-err', 'もとの請求書が 見つかりません。「読み直す」を押してください。'); return Promise.resolve(); }
    S.cur = src;
    return duplicateCur();
  }

  /* ★探す条件★（画面から読むだけ。数え方は 何も触らない） */
  function findQuery() {
    return { text: ($('q-text') || {}).value, from: ($('q-from') || {}).value,
      to: ($('q-to') || {}).value, min: ($('q-min') || {}).value, max: ($('q-max') || {}).value };
  }

  /* ═══ ★請求 / 集計★ ═══
     （司さん 2026-08-31「代行請求書アプリのように 請求書／集計を作って 見せ方も一緒にしろ
       なにがどこにあるとか ごちゃごちゃで分かりにくい」）
     ＝★月と相手を選ぶ → その紙が すぐ出る → PDF／印刷／Excel★。探し回らせない。
     ・出す物は ★もう作った請求書★（ここで 新しく作りはしない）
     ・数え方は seikyu-report が唯一の正（ここでは 1つも数え直さない） */

  function billList() {
    return (S.invoices || []).filter(function (v) {
      return (v.doc_type || 'invoice') === 'invoice' && v.status !== 'void';
    });
  }
  function billYm(v) {
    var t = String((v && v.issue_ymd) || '');
    return /^\d{4}-\d{2}/.test(t) ? t.slice(0, 7) : '';
  }
  /* ★★2026-09-10 「請求/集計」の 画面を 外しました★★
     司さん「一覧と集計の差は なんなん 同じことが できるなら いらんことないか？」
     ★数えて 確かめた★
       ・集計の 計算 … ★同じ REP.summarize を 2か所で★ 呼んでいた（reportOf と ここ）
       ・絞り込みの 欄 … 2組（l-partner/l-month と bill-partner/bill-month）
       ・出す ボタン … ★2組で 中身が ちがう★（一覧5個／集計3個）
         ＝★納品書は 請求/集計からは 出せなかった★（同じ紙なのに 入口で できる事が 変わる）
       ・分ける 理由は「選ぶだけで 紙が すぐ出る」だけ だったが、
         2026-09-10 に 確認を かぶせに したので ★1回 押すだけ★に なった。
     ★消したのは 画面と 二重の 計算だけ★＝数字も 倉庫も 1つも 触っていない。
     ★billList / billYm は 残す★＝一覧の 月の しぼり込みが 使っている
       （★月の 読み方は 1本★＝2か所で 別々に 切らない）。 */

  /** ★一覧の 右端に 出す 額★（数で 出す時だけ 数・出さない時は null）＝★探す の 金額の 範囲も これで 当てる★
   *  金額まだの 行が ある 下書き・控除が 読めない 下書きは 額を 出さない（null）。それ以外は gakuOf（源泉・控除の 後）。 */
  function listGakuOf(v) {
    if (!v) return null;
    if (v.status === 'draft') {
      if (madaOf(v)) return null;
      if (DOC.deductTotalOf(v) === null) return null;
    }
    return gakuOf(v);
  }
  /** ★下書きで 金額を まだ 入れていない 行の 数★（下書き 以外は 0）＝一覧の 右端と 探す の 両方が これ1本を 使う */
  function madaOf(v) {
    var waiting = 0;
    if (v && v.status === 'draft') {
      try { waiting = DOC.rowIssuesOf(v.lines || []).noAmount.length; } catch (e) { waiting = 0; }
    }
    return waiting;
  }

  /** ★一覧の 合計★＝発行済みの 請求書だけ（下書き・取り消し・見積は 足さない）。
   *  soto＝合計に 入れなかった 物を 字で（「下書き 2件・取り消し 1件」）＝黙って 減らさない。 */
  function listSumOf(rows) {
    var n = 0, kei = 0, yomenai = 0, draft = 0, voided = 0, quote = 0;
    (rows || []).forEach(function (v) {
      if ((v.doc_type || 'invoice') !== 'invoice') { quote++; return; }
      var st = DOC.statusOf(v);
      if (st === 'draft') { draft++; return; }
      if (st !== 'issued') { voided++; return; }
      var g = gakuOf(v);
      if (typeof g === 'number') { n++; kei += g; } else yomenai++;
    });
    var soto = [];
    if (draft) soto.push('下書き ' + draft + '件');
    if (voided) soto.push('取り消し ' + voided + '件');
    if (quote) soto.push('見積 ' + quote + '件');
    return { n: n, kei: kei, yomenai: yomenai, soto: soto.join('・') };
  }

  function renderList() {
    renderRecurring();
    /* ★2026-10-23 一覧の 頭の「ぜんぶ」の 集計は 外した★（司さん 赤丸）
       ＝集計は 別の「請求／集計」の 画面へ 移る。renderReport そのものは 残す（その 画面が 呼ぶ）。
       ここで 呼ぶのを やめただけ＝無い 欄を 触って 転ばない。 */
    var host = $('list-body'); if (!host) return;
    drawListPartners();
    var rows = S.invoices.filter(function (v) {
      if (S.fil === 'live') return v.status !== 'void';   // ★既定は取り消し以外（出した紙が上に来る）
      return S.fil === 'all' || v.status === S.fil;
    });
    /* ★取引先で しぼる★（2026-09-08）＝代行請求の 一覧と 同じ 1つだけの 絞り込み。
       ★選んでいない時は 全部★（黙って 減らさない）。 */
    drawListMonths();
    var lp = $('l-partner');
    if (lp && lp.value) rows = rows.filter(function (v) { return v.partner_id === lp.value; });
    /* ★何年何月分★（代行請求と 同じ＝空なら 素通り） */
    var lm = $('l-month');
    if (lm && lm.value) rows = rows.filter(function (v) { return billYm(v) === lm.value; });
    /* ★探す★（相手・番号・件名／請求日の範囲／金額の範囲。決まりは seikyu-find が唯一の正）
       ★何件から 何件に 絞ったかを 必ず出す★＝「消えた」と 思わせない。 */
    var FIND = global.SeikyuFind, before = rows.length, q = findQuery();
    if (FIND && !FIND.isEmpty(q)) {
      rows = FIND.filter(rows, q, { partnerName: partnerName, amountOf: listGakuOf });
      setText('q-hint', before + '通のうち ' + rows.length + '通が 当てはまりました。'
        + (rows.length ? '' : '（言葉を減らすか、範囲を広げてみてください）'));
      var fb = $('find-box'); if (fb) fb.open = true;
    } else {
      setText('q-hint', '');
    }
    /* ★何件に 絞ったか・いくらか を 必ず出す★（代行請求の #listSum と 同じ）
       ＝「消えた」と 思わせない。★絞り込み中★と 書くのは 実際に 絞っている時だけ。 */
    var shibotta = !!((lp && lp.value) || (lm && lm.value));
    /* ★★合計は「発行済みの 請求書」だけ★★（2026-10-24 taiketsu が 止めた＝実測）
       前は 金額が 数で 入っていれば 何でも 足していた＝★下書き（品名だけは 0・一部だけ金額は 1,100 等）
       と 取り消した 1通（99,999）が 合計に 混ざり★、「金額まだ」の カードが 在るのに 注記も 出なかった。
       ★決め★＝足すのは 発行済み（取り消し・下書き・見積を 除く）だけ・字で「発行済み N件の合計」と 言う。
         ★下書きは 1通も 足さない★ので「金額まだ」（rowIssuesOf＝下書きだけを 見る）と 合計の 判定は ずれない。
         発行済みが 0通の 絞りでは 合計を 出さずに その事を 字で 言う。お金の 計算（grandTotal）は 触らない。 */
    var sumOf = listSumOf(rows);
    var sumEl = $('list-sum');
    if (sumEl) sumEl.innerHTML = '<span class="ls-n">' + rows.length + '件'
      + (shibotta ? '（絞り込み中）' : '') + '</span>'
      + '<span class="ls-v">' + (sumOf.n
        ? '発行済み ' + sumOf.n + '件の合計 ' + yen(sumOf.kei) + ' 円'
          + (sumOf.yomenai ? '<span class="ls-k">（金額が 読めない ' + sumOf.yomenai + '件は 入れていません）</span>' : '')
        : '発行済みの請求書はありません')
      + (sumOf.soto ? '<span class="ls-k">（' + sumOf.soto + 'は 合計に 入れていません）</span>' : '')
      + '</span>';
    if (!rows.length) {
      host.innerHTML = '<div class="card"><div class="empty">'
        + (S.invoices.length ? 'この絞り込みに当てはまる請求書はありません。' : 'まだ請求書がありません。「＋ 新しい請求書」から出せます。')
        + '</div></div>';
      return;
    }
    host.innerHTML = rows.map(function (v) {
      var tag = v.status === 'issued' ? '<span class="tag tag-on">発行済</span>'
        : v.status === 'void' ? '<span class="tag tag-mute">取り消し</span>'
          : '<span class="tag tag-off">下書き</span>';
      var g = gakuOf(v);           /* ★紙の ご請求金額（繰越の 前）と 同じ 額★ */
      /* ★「まだ金額を入れていない下書き」を 0円と 見せない★（司さん 2026-08-30
         「項目だけ入れて金額入れずに保存もしとける？」＝★出来る★。だが 一覧では
          ★0円★と出ていて ★入れ忘れと 本当の0円が 見分けられなかった★）。
         ★数え方は DOC.rowIssuesOf 1本★＝発行の時に止める判定と 同じ物を使う
         （2か所で 別々に数えると 片方だけ直った時に 食い違う）。 */
      var waiting = madaOf(v);
      /* ★2026-09-08 司さん「取引先のところに 確認や修正と削除のボタン作って
           押したらPDFが見えたり修正できたりでええやろ」★
         ＝行そのものを 押す（どこへ行くか 分からない）のを やめて、
           ★何が 起きるかを 書いた ボタン★を 並べる。
         ★消すは 状態で 言葉が 変わる★＝下書きは「削除」、発行済は「取り消す」。
           発行した 請求書は ★消せない★（番号を 二度 使わない為）＝嘘を 書かない。 */
      var keseru = DOC.canDelete(v) && v.id;
      var kesu = keseru ? '削除' : (DOC.canVoid(v) ? '取り消す' : '');
      /* ★2026-10-23 司さん（赤丸）★＝金額の 行に ★会社名（左）と 合計金額（右端）★
         （代行請求の .list-item＝.li-meta が 左・.li-amt が 右端）。
         ★下書きで 金額が 無い時は 右端に「金額まだ N行」★（0円と 見せない 知らせは 消さない）。 */
      /* ★控除が 読めない 下書きは 額を 出さない★（倉庫の totalsOf は その時 控除前の 額で しまう＝発行は 門が 止める・2026-11-03）
         ＝0円の 控除として 数えた 額を 一覧に 出さない（紙・画面と 同じ（未確認））。 */
      var dedNg = v.status === 'draft' && DOC.deductTotalOf(v) === null;
      var migi = waiting
        ? '<span class="iv-amt iv-amt-mada">金額まだ ' + waiting + '行</span>'
        : dedNg ? '<span class="iv-amt iv-amt-mada">控除（未確認）</span>'
        : '<span class="iv-amt">' + (g === undefined || g === null ? '—' : yen(g) + ' 円') + '</span>';
      return '<div class="card iv-card">'
        + '<div class="iv-top">' + tag
        + '<span class="iv-no">' + (esc(v.no) || '（未採番）') + '</span></div>'
        + '<div class="iv-sub">' + esc(v.issue_ymd || '請求日なし')
        + (v.due_ymd ? '　期限 ' + esc(v.due_ymd) : '')
        + '　' + esc(payLabel(v))
        /* ★12-21 SLIM-A 司さん「まだ渡していませんとかいるか」＝一覧に 出さない（送った 印 sent_at は 今まで通り 付ける＝見せないだけ） */
        + '</div>'
        + '<div class="iv-line">'
        + '<span class="iv-name" title="' + esc(partnerName(v)) + '">' + esc(partnerName(v)) + '</span>' + migi + '</div>'
        /* ★ボタンは 控えめに★（2026-10-23 司さん「もっと スタイリッシュに」）
           ＝太い 枠を やめ、カードの 下に 線で 区切った 1列（代行請求の 行の 操作は 控えめ）。
           ★指で 押せる 高さ（44px）と 削除の 赤★は 守る。 */
        + '<div class="iv-btns">'
        + '<button class="iv-b" type="button" data-look="' + esc(v.id) + '">確認</button>'
        + '<button class="iv-b" type="button" data-open="' + esc(v.id) + '">修正</button>'
        /* ★入金・複製も 一覧から★（12-21 SLIM-BC）＝入金は 発行した／取り消した 1通（前の 入力の 箱と 同じ 条件）・複製は 中身の 在る 1通 */
        + (payDekiru(v) ? '<button class="iv-b" type="button" data-pay="' + esc(v.id) + '">入金</button>' : '')
        + (v.id && (v.lines || []).length ? '<button class="iv-b" type="button" data-dup="' + esc(v.id) + '">複製</button>' : '')
        + (kesu ? '<button class="iv-b iv-b-del" type="button" data-kesu="' + esc(v.id) + '">' + kesu + '</button>' : '')
        + '</div></div>';
    }).join('');
    Array.prototype.forEach.call(host.querySelectorAll('[data-open]'), function (b) {
      b.onclick = function () { openInvoice(b.getAttribute('data-open')); };
    });
    Array.prototype.forEach.call(host.querySelectorAll('[data-look]'), function (b) {
      b.onclick = function () { lookPaper(b.getAttribute('data-look')); };
    });
    Array.prototype.forEach.call(host.querySelectorAll('[data-kesu]'), function (b) {
      b.onclick = function () { kesuFromList(b.getAttribute('data-kesu')); };
    });
    Array.prototype.forEach.call(host.querySelectorAll('[data-pay]'), function (b) {
      b.onclick = function () { payOpen(b.getAttribute('data-pay')); };
    });
    Array.prototype.forEach.call(host.querySelectorAll('[data-dup]'), function (b) {
      b.onclick = function () { return dupFromList(b.getAttribute('data-dup')); };
    });
  }

  /** 一覧の見出し・ボタンの言葉を、今 見ている種類にそろえる（呼び名は DOC が唯一の正） */
  function drawKind() {
    var lb = DOC.docLabel(S.docType);
    var b = $('b-new'); if (b) b.textContent = '＋ 新しい' + lb;
    /* ★★2026-09-10 画面が 嘘を 言っていた★★
     司さん 2026-09-09「発行とゆう概念が めんどくさい／★いつでも 編集できるように★」
     ＝canEdit は true に したのに ★この字を 直していなかった★（3か所・231文字）。
     読んだ人は「もう 直せん」と 思って ★直せる紙を わざわざ 取り消して 作り直す★。 */
    setText('list-hint', '出した' + lb + 'も、あとから中身を直せます。'
      + '番号は同じ物を二度使いません（' + DOC.docLabel('invoice') + 'と' + DOC.docLabel('quote') + 'は別の系列です）。');
    Array.prototype.forEach.call(document.querySelectorAll('#kind-seg [data-kind]'), function (x) {
      x.classList.toggle('on', x.getAttribute('data-kind') === S.docType);
    });
  }

  /* ★一覧を 読む★（2026-10-13 司さん「赤字の警告はなんどぼけ」）
     ・前は 読めないと 赤字で ★ブラウザの 生の 文（Load failed）★ を 出していた。
       読む 道具（postgrest）は 中で もう 3回 読み直して いる（1・2・4秒）＝ここで 足しても 効かない（taiketsu 10-13）。
     ⇒ 生の 文は 出さず、★知らせの 箱（list-yomenai）に「もう一度読み込む」★ を 出す（drawYomenai）。
     ・opts.ato＝保存・発行・取り消し・削除・送った印 の 後＝★書けて いる★ので「保存は できています」を 添える
       （「読めない」だけを 見た 客が 発行し直して 同じ 相手に 二重に 請求する 道を 塞ぐ）。
       ★.then(loadList) は 配列が 渡る★ので opts.ato === true の 時だけ 見る。
     ・★最後に 呼んだ 1本だけが 書く★（読みが 遅れて 種類を 切り替えると 見積の 一覧に 請求書が 入った・taiketsu 10-13）。
     ・読めない 間は S.listReadOk=false＝★発行しない★（一覧が [] の まま だと 前回の 繰越が 黙って 消える＝60000 が 10000 に なる）。 */
  var _listNo = 0;
  function loadList(opts) {
    var my = ++_listNo;
    var kind = S.docType;
    var yomiBan = S.henjiNo;           /* ★読み直しを 始めた 時の 返事の 番号★（これより 後に 着いた 保存の 返事で 直した 行は 読んだ 物で 戻さない。
                                          送った 番号で 比べると、読み直しの 前に 送って 後に 返事が 着いた 保存を 守れなかった・taiketsu 7回 止1） */
    /* ato＝true（保存など）か 字（発行の 番号つき）。★.then(loadList) の 配列は 見ない★ */
    var ato = (opts && (opts.ato === true || typeof opts.ato === 'string')) ? opts.ato : false;
    /* ★読み直して いる 間は「読み込み中」★＝発行した ばかりの 1通が 入って いない 古い 一覧で 繰越を 数えない。
       落ちた 後（false）は そのまま（直し方の ボタンを 消さない）。箱は ここでは 描き直さない（保存の たびに 箱が 一瞬 出ない） */
    if (S.listReadOk === true) S.listReadOk = null;
    box('list-err', '');
    var nyukinBan = ++S.yomiHajime;
    return Promise.all([
      S.store.invoices.list(kind),
      S.store.receipts.list(),
      // ★見積の一覧も持つ（請求書に「どの見積から作ったか」を番号で出すため）
      kind === 'quote' ? Promise.resolve(null) : S.store.invoices.list('quote'),
    ]).then(function (r) {
      if (my !== _listNo) return;            // ★後から 呼んだ 読みが 在る＝古い 一覧で 上書きしない★
      S.invoices = r[0] || [];
      /* ★読み直しの 返事が 遅い 間に 保存の 返事で 直した 行は 戻さない★（taiketsu 6回 止1＝倉庫を 読んだのは 保存より 前・返事は 後で、
         一覧の 行が 7000 に 戻り、開き直して 件名を 直すだけで 倉庫の 8000 を 7000 に 戻した）。状態が 違えば 読んだ 物の 方が 新しい */
      S.invoices.forEach(function (gyo, i) {
        var id = gyo && gyo.id, u = id && S.utsushitaGyo[id];
        if (u && (S.utsushitaHenji[id] || 0) > yomiBan && String(gyo.status || 'draft') === String(u.status || 'draft')) {
          S.invoices[i] = Object.assign({}, gyo, JSON.parse(JSON.stringify(u)));
        }
      });
      nyukinWoIreru(r[1], nyukinBan);        // ★null のまま持つ＝「未確認」と「0件」を作り分ける
      S.quotes = (kind === 'quote') ? S.invoices : (r[2] || []);
      furuiStd1(S.invoices); furuiStd1(S.quotes);
      S.listReadOk = true; S.listAto = false; S.listKind = kind;   /* ★読めた 種類も 持つ★（種類が 違う 一覧では 繰越を 数えられない） */
      /* ★請求/集計の 棚★（taiketsu 10-24 止1）＝請求書を 読めたら それを 持つ・見積なら 請求書を 別に 読む */
      if (kind === 'invoice') { S.billInv = S.invoices; S.billOk = true; _billNo++; } else loadBillInv();
      billRedraw();
      kamiYoyaku();      /* ★繰越は 一覧から 数える＝読めたら 紙も 描き直す★ */
      drawKind();
      renderList();
      nyukinTsuita();
      drawNyukinBako();  /* ★読み直しで × が 決まった 時は 箱も 消す★（件6） */
      payEgakinaosu();   /* ★入金の かぶせが 出ていれば 今の 帳簿で 描き直す★（一覧・請求/集計の 棚・読めた 印が 全部 新しく なった 後） */
      drawYomenai();
      if ($('b-issue')) drawIssueButton();
      aiteYomiNoAto();   /* ★まだの 相手の 組を 今の 一覧で 描く★（2026-11-09 v8 件1） */
      kurikoshiEgaku();
    }).catch(function (e) {
      if (my !== _listNo) return;
      console.error('★一覧を 取って来られませんでした★', e);   /* ★生の 文は 画面に 出さず ここに 残す★ */
      /* ★「できています」は 読めるまで 持ち越す★（「もう一度読み込む」が また 落ちても 消さない・taiketsu 10-13） */
      S.listReadOk = false; S.listAto = ato || S.listAto;
      if (kind === 'invoice') { S.billOk = false; _billNo++; }   /* ★読めない 事を 請求/集計でも 言う★ */
      billRedraw();
      drawYomenai();
      if ($('b-issue')) drawIssueButton();
      aiteYomiNoAto();   /* ★読めない 時は 古い 組を 消す★（組は 一覧が 読めた 時だけ） */
      kurikoshiEgaku();
    });
  }
  /* ★読めて いない 物の 知らせ★（自社・取引先・一覧）＝1つの 箱に まとめて 言う／★生の 文は 出さない★
     前は 自社が 読めない 赤字を すぐ 後の loadList の 1行目が 消して いた（客に 一度も 出ない＝taiketsu 10-13）。 */
  /* ★今の 紙と 同じ 種類の 一覧が 読めて いるか★（繰越は 同じ 種類の 前回から 数える＝seikyu-carry prevOf）
     一覧で 見積書に 切り替えてから 請求書の 入力へ 戻ると、前は「前回の請求はありません」の まま 発行できた（61000 が 11000・taiketsu 10-13） */
  /* ★白名簿★＝「読めた・同じ 種類」の 時だけ 通す（taiketsu 10-13 3回目：まだ 1回も 読めて いない 間は 開いて いて、
     読みが 戻らない まま 発行すると 71000 が 11000 で 固まった）。
     戻り：null（通す）／'yomikomi'（まだ 読めて いない）／'yomenai'（読めなかった）／'shurui'（種類が 違う） */
  function listWhy(v) {
    if (S.listReadOk === false) return 'yomenai';
    if (S.listReadOk !== true) return 'yomikomi';
    var k = (v && v.doc_type) || 'invoice';
    return (S.listKind === k) ? null : 'shurui';
  }
  function listOkFor(v) { return !listWhy(v); }
  /* ★繰越を 数えられない 下書きは 発行しない★（2026-11-04 taiketsu 設計前 止3＝ボタンの 灰色と 発行の 両方が この 1本を 呼ぶ）
     ・取り消した 紙の 入金と 返金が 両方 ある＝voidWarn（司さん 10-25）
     ・★入金の 記録が 読めていない★（receipts.list は 落ちても null を 返す＝一覧は 読めた 顔の まま）
       前は 黙って 発行でき、繰越「未確認」・ご請求金額 null の 紙が 写しに 固まった（後で 読めても 直らない）
     初回（first）・見積・繰越を 切った 会社は currentCarry が unknown を 返さない＝止めない。
     ・入金の 足し・消しの 返事が 決まらない＝machi（2026-12-22 件5）
     戻り：null（通す）／{ kind:'void'|'machi'|'nyukin', short:ボタンの 字, long:押した 後の 字 } */
  var NYUKIN_YOMENAI = '入金の 記録が 読めていないので 発行できません（前回の 請求からの 繰越を 数えられないため）。「もう一度読み込む」を 押してから、もう一度 お試しください。';
  function carryBlock() {
    var cw = currentCarry();
    if (!cw || cw.state !== 'unknown') return null;
    if (cw.voidWarn) return { kind: 'void', short: '繰越を数えられません', long: cw.why };
    if (cw.machi) return { kind: 'machi', short: '入金を確かめてください', long: cw.why };
    return { kind: 'nyukin', short: '入金が読めません', long: NYUKIN_YOMENAI };
  }
  function drawYomenai() {
    ['edit-yomenai'].forEach(function (id) { drawYomenaiIn(id, id + '-t'); });
    var el = $('list-yomenai'); if (!el) return;
    var na = [];
    if (S.orgReadOk === false) na.push('自社の 情報');
    if (S.partnersReadOk === false) na.push('取引先');
    if (S.listReadOk === false) na.push(DOC.docLabel(S.docType) + 'の 一覧');
    if (!na.length) { el.style.display = 'none'; return; }
    setText('list-yomenai-t', yomenaiBun(na));
    el.style.display = '';
  }
  /* 字は 1か所で 作る（一覧と 入力の 2つの 箱が 同じ 字を 言う） */
  function yomenaiBun(na) {
    var ato = S.listAto;
    return na.join('・') + ' を 取って来られませんでした。'
      + (typeof ato === 'string' ? ato : ato ? '保存は できています。' : '')
      + (S.listReadOk === false ? '一覧が 読めるまで' : '読めるまで') + ' 新しい 発行は 止めて います。下の「もう一度読み込む」を 押してください。';
  }
  /* ★入力の 画面にも 出す★（保存・発行の 後に 落ちた 時、客は 入力の 画面に 居る＝一覧の 箱は 見えない） */
  function drawYomenaiIn(id, tid) {
    var el = $(id); if (!el) return;
    var na = [];
    if (S.orgReadOk === false) na.push('自社の 情報');
    if (S.partnersReadOk === false) na.push('取引先');
    if (S.listReadOk === false) na.push(DOC.docLabel(S.docType) + 'の 一覧');
    var btn = el.querySelector('button');
    /* ★発行済み・取り消し済みの 紙には 発行の 理由を 出さない★（taiketsu 10-14＝「発行できます」と 嘘に なった） */
    var shitagaki = S.cur && (!S.cur.status || S.cur.status === 'draft');
    /* ★入金だけが 読めない 時も 直す 手（もう一度読み込む）を 出す★（2026-11-04 taiketsu 止1）
       ★この 1通が 止まる 時だけ★＝繰越を 切った 会社・初回・見積に「発行は 止めて います」と 嘘を 言わない */
    if (shitagaki && !na.length && !listWhy(S.cur)) {
      var cbk = carryBlock();
      if (cbk && cbk.kind === 'nyukin') na.push('入金の 記録');
      else if (cbk && (cbk.kind === 'void' || cbk.kind === 'machi')) {
        /* ★取り消した 紙の 入金と 返金＝直し方（設定 か 返金の 記録）を ここで 言う★（taiketsu 11-04 2回目 止2）
           ボタンは 灰色で 押せない＝押した 後の 字は 出ない。読み直しでは 直らない＝「もう一度読み込む」は 隠す */
        if (btn) btn.style.display = 'none';
        el.style.display = '';
        setText(tid, cbk.long);
        return;
      }
    }
    var why = (shitagaki && !na.length) ? listWhy(S.cur) : null;
    if (why === 'shurui' || why === 'yomikomi') {
      /* ★押しても 直らない ボタンは 出さない★（種類違いは 読み直しでは 直らない・taiketsu 10-13） */
      if (btn) btn.style.display = 'none';
      el.style.display = '';
      var kl = DOC.docLabel(S.cur.doc_type || 'invoice');
      setText(tid, why === 'shurui'
        ? ('一覧が ' + DOC.docLabel(S.listKind) + ' に なっているので、この ' + kl + ' の 前回の 繰越を 数えられません。一覧で ' + kl + ' に 戻すと 発行できます。')
        : ('一覧を 読み込んで います。読めるまで 発行は 止めて います（前回の 繰越を 数えるため）。'));
      return;
    }
    if (btn) btn.style.display = '';
    if (!na.length) { el.style.display = 'none'; return; }
    setText(tid, yomenaiBun(na));
    el.style.display = '';
  }

  /* ═══ 1通の編集 ═══ */
  function blankInvoice(o) {
    var s = settings();
    return {
      // ★今 見ている種類で作る（見積の入口）★
      id: '', doc_type: (o && o.docType) || S.docType || 'invoice', no: '', partner_id: '',
      issue_ymd: todayYmd(), due_ymd: '',
      status: 'draft', tax_mode: s.taxMode, rounding: s.rounding,
      lines: [blankLine()],
      totals: {}, snapshot: {},
      /* ★★列は 写さない★★（2026-10-24 taiketsu 止2 の 試験で 見つけた）
         ＝前は 作った時に 会社の列を data.cols へ 写していた。この写しは colsOf で
           ★取引先だけの列より 先に 効く★ので、新しい1通には ★相手だけの列が 1度も 出なかった★。
         ⇒ 紙の列は colsOf が その場で 決める（相手 → 会社 → 様式）。発行の時に 写し（snapshot.cols）へ 固める。 */
      data: {
        subject: '', memo: '', noMode: 'auto', term: { kind: 'none', n: 0 },
      },
      template_id: s.template || TEMPLATE_ID, quote_from: '',
    };
  }
  function firstRate() {
    var rs = TAX.rates() || [];
    return rs.length ? String(rs[0]) : '';
  }

  function newInvoice() {
    S.tplErabi = null;                 /* 別の 1通＝発行済みの 1通の 選び直しの 覚えは 捨てる */
    S.cur = blankInvoice();
    S.dirty = false;
    /* ★前の 1通の「当てた」印・札・知らせを 白紙に 持ち越さない★（2026-10-23 司さん
       「新しい請求書を入力から作る時に、前の取引先の中身が反映されてる時がある」）
       ＝前は 印が 残って 同じ 相手の 2通目に 前回が 当たらず、白紙の 上に「前回（No.…）と 同じで 用意しました」が 残った */
    S.guessDone = false; S.guess = null; S.guessApplied = null;
    S.jido = { cur: S.cur, vals: {} };          /* ★この 1通に 自動で 入れた 値★（相手を 変えたら 外す） */
    ['tag-subject', 'tag-term', 'tag-gensen'].forEach(function (id) { show($(id), false); });
    box('edit-ok', ''); box('edit-err', ''); box('edit-warn', '');
    // 取引先が1社だけなら選んでおく（白紙を埋めさせない）
    if (S.partners.length === 1) S.cur.partner_id = S.partners[0].id;
    applyPartnerDefaults();
    fillEdit();
    autoNumber();
    goScreen('scr-edit');
  }

  /** ★何年何月分で しぼる★（2026-09-09 司さん
   *  「代行請求書アプリのように ここでも 請求ごとや 何年何月分とか 全体とか 選べれるようにして」）
   *  ★代行請求と 同じ作り★＝出した紙が 在る月だけを 実データから 拾って 新しい順。
   *    「全期間」は ★value="" の option 1個★（特別扱いを 作らない）。
   *  ★月の 読み方は billYm 1本★＝「請求/集計」の 画面と 同じ物を 使う
   *    （2か所で 別々に 切ると、片方だけ 直った時に 食い違う）。 */
  function drawListMonths() {
    var el = $('l-month'); if (!el) return;
    var ima = el.value || '';
    var mita = {}, list = [];
    (S.invoices || []).forEach(function (v) {
      var m = billYm(v); if (!m || mita[m]) return;
      mita[m] = 1; list.push(m);
    });
    list.sort().reverse();
    el.innerHTML = '<option value="">全期間</option>'
      + list.map(function (m) {
        return '<option value="' + esc(m) + '"' + (m === ima ? ' selected' : '') + '>'
          + esc(m.slice(0, 4) + '年' + String(Number(m.slice(5, 7))) + '月') + '</option>';
      }).join('');
    if (ima && el.value !== ima) el.value = '';   /* 無くなった月を 選んだままに しない */
  }

  /* ★一覧の 会社の 選び★（2026-10-23 司さん 赤丸＝代行請求と 同じ）
     ＝★取引先の 登録（マスタ）の 会社★を 登録の 順に（請求書が まだ 無い 会社も 並ぶ）。
     ★登録から 消えたが 請求書は 残っている 相手★は 後ろに 足す（代行請求の 請求の 選びと 同じ
       ＝消えた 相手の 請求書を 絞れなく しない）。先頭は「全社」＝value="" の 1個。 */
  function drawListPartners() {
    var el = $('l-partner'); if (!el) return;
    var ima = el.value || '';
    var mita = {}, list = [];
    (S.partners || []).forEach(function (p) {
      if (!p || !p.id || mita[p.id]) return;
      mita[p.id] = 1;
      list.push({ id: p.id, nm: (p.data && p.data.name) || '（名前なし）', d: p.data || {} });
    });
    /* ★同じ 名前の 取引先が 2件 在る時は 見分けが 付く 字を 添える★（2026-10-24 taiketsu）
       ＝住所 → 番号 → 電話 の 順に 在る物。どれも 無ければ 登録の 何番目か。 */
    var kazu = {};
    list.forEach(function (x) { kazu[x.nm] = (kazu[x.nm] || 0) + 1; });
    var jun = {};
    list.forEach(function (x) {
      if (kazu[x.nm] < 2) return;
      jun[x.nm] = (jun[x.nm] || 0) + 1;
      var d = x.d || {};
      var soe = String(d.addr || '').trim() || (d.code ? '番号 ' + String(d.code).trim() : '')
        || String(d.tel || '').trim() || ('登録 ' + jun[x.nm] + '件目');
      x.nm = x.nm + '（' + soe + '）';
    });
    (S.invoices || []).forEach(function (v) {
      if (!v.partner_id || mita[v.partner_id]) return;
      mita[v.partner_id] = 1;
      list.push({ id: v.partner_id, nm: partnerName(v) });
    });
    el.innerHTML = '<option value="">全社</option>'
      + list.map(function (x) {
        return '<option value="' + esc(x.id) + '"' + (x.id === ima ? ' selected' : '') + '>' + esc(x.nm) + '</option>';
      }).join('');
    if (ima && el.value !== ima) el.value = '';      /* 消えた相手を 選んだままに しない */
  }

  /* ★確認＝その紙を そのまま 見せる★（2026-09-08 司さん
     「押したらPDFが見えたり修正できたりでええやろ」）
     ★入力画面へ 飛ばさない★＝一覧に 居たまま 中身が 見える。
     紙の 作り方は ★入力の 紙（kamiIkiru）と 同じ 1本（PAPER.build）★＝2つの 紙を 作らない。 */
  /* ★発行した 直後だけ 出す★＝下書きに 戻った時・別の1通を 開いた時は 消す */
  /* ★12-21 SLIM-A＝「出来た紙を見る」は 消した（入力の［印刷 / 送る］が 発行済みで いつも 出る）。呼ぶ 所が 残っても 何も しない */
  function drawAfterIssue() {}

  /* ★★「送った」記録★★（2026-09-10 専門家の 審査で 出た）
     ★実測★ 倉庫には markSent が 在るのに ★呼んでいる人が 0人★だった。
       画面は「PDFを開く（★送る★）」と 書いてあるのに 何も 残らない。
     ＝毎月 十数社に 出す 会社で ★「発行したが まだ 送っていない」が 見えない★
       ＝送り漏れを 目で 数えるしか なく、催促の 時に「そもそも 送ったか」に 答えられない。
     ★出した紙を 渡す 道（PDFで保存・PDFを開く・印刷）を 通ったら 記録する★。
     ★sent_at は 固まる列では ない★（発行後でも 入る＝seikyu-doc.js の註）。 */
  function okutta(v0) {
    var v = v0 || S.cur;
    if (!v || !v.id) return;
    if (DOC.statusOf(v) !== 'issued') return;      /* 下書きの 下見は 送ったに しない */
    if (v.sent_at) return;                          /* 何度 押しても 最初の1回だけ */
    if (!S.store || !S.store.invoices || !S.store.invoices.markSent) return;
    var at = new Date().toISOString();
    v.sent_at = at;
    S.store.invoices.markSent(v.id, at).then(function (r) {
      if (!r || !r.ok) { v.sent_at = ''; return; }  /* しまえなければ 印も 戻す（嘘を 残さない） */
      return loadList();   /* ★裏で 付ける 印＝客の 操作で ない★ので「できています」は 言わない（taiketsu 10-14） */
    }).catch(function () { v.sent_at = ''; });
  }

  /* ★押した 時の 1通に 印を 付ける 手★（taiketsu 11-06 止A）
     印を 付けるのが 遅れる（PDF を 作り終えた 後・帯から 送れた 時）＝その 間に 確認を 閉じる・別の 1通を 開くと
     S.cur が 入れ替わり、送っていない 1通に 印が 付いた。押した 時の v を 掴んでおく。 */
  function okuttaWo(v) {
    return v ? function () { okutta(v); } : function () {};   /* ★空なら 何もしない★（後の S.cur に 付けない・taiketsu 3回目 任1） */
  }

  /* ═══ 開きっぱなしの 古い 画面（k- を 知らず std1 と 読む）への 備え（TPL24-B）═══
     ① 会社の 様式＝古い 画面で 設定を「保存」すると 名だけ std1 に 書き換わる（選んだ 時刻は そのまま 送り返す）
        ⇒ k- を しまう 時に 名と 時刻を 控え（invoiceTemplateK）、★時刻が 同じ std1 だけ★ 控えの 名へ 戻す。
        人が 本当に std1 を 選べば 時刻が 新しい＝戻さない。 */
  function orgYomu(d) {
    var k = d && d.invoiceTemplateK;
    if (!k || d.invoiceTemplate !== 'std1' || !k.at || k.at !== d.invoiceTemplateAt || !/^k-/.test(String(k.id || '')) || !TPL.get(k.id)) return d;
    return Object.assign({}, d, { invoiceTemplate: k.id });
  }
  /* ② 会社が k- を 選んだ 後に 古い 画面が しまった 新しい 1通（下書き・名 std1・相手の 様式は 無い）＝会社の 様式で 見せる。
        入力で 開けば tplSync が 同じ 様式に 揃える＝一覧の「確認」「印刷 / 送る」も それと 同じに する。
        取引先が 読めて いない 間は 触らない（相手の 様式が 在るか 分からない）。 */
  function furuiStd1(gyou) {
    var o = S.org || {}, at = Date.parse(o.invoiceTemplateAt || '');
    if (!Array.isArray(gyou) || !S.partnersReadOk || !/^k-/.test(String(o.invoiceTemplate || '')) || !TPL.get(o.invoiceTemplate) || !(at > 0)) return;
    gyou.forEach(function (v) {
      if (!v || v.status !== 'draft' || v.template_id !== 'std1' || !(Date.parse(v.updated_at || '') > at)) return;
      if (SCOPE && SCOPE.partnerPaper(partnerById(v.partner_id)).template) return;
      v.template_id = o.invoiceTemplate;
    });
  }
  function lookPaper(id) {
    var v = null;
    for (var i = 0; i < S.invoices.length; i++) if (S.invoices[i].id === id) v = S.invoices[i];
    if (!v) { box('list-err', 'この請求書が見つかりませんでした。「もっと」の中の「読み直す」を押してください。'); return; }
    /* ★発行の 返事を 待つ 1通は 開かない★（件8c）＝開いた 窓は 下書きの 写しの まま 残り、発行の 後に 古い 額の 紙を 渡せた */
    if (hakkoMachi(v)) { box('list-err', '発行の 返事を 待っています。少し 待ってから、もう一度 お試しください。'); return; }
    /* ★入力で 直している その 1通なら 入れ替えない★（打った 値の 紙を 見せる・閉じても 打ち続けられる） */
    var jibun = S.cur && S.cur === S.gamen && S.cur.id === id;
    if (jibun) { try { collect(); } catch (e) { /* 欄が 読めなくても 紙は 出す */ } }
    else {
      /* ★閉じたら 前の 1通に 戻す★（入れ替えた まま 残すと、入力へ 戻った 時の「保存」が 別の 1通へ 行った） */
      if (!S.lookMae) S.lookMae = { cur: S.cur, dirty: S.dirty, st: S.cur && S.cur.status, id: S.cur && S.cur.id };
      S.cur = JSON.parse(JSON.stringify(v));
      S.dirty = false;
    }
    if (!S.cur.data) S.cur.data = {};
    if (!Array.isArray(S.cur.lines) || !S.cur.lines.length) S.cur.lines = [blankLine()];
    var pi = paperInput();
    if (!pi) {
      /* ★窓を 開かずに 抜ける時も 前の 1通に 戻す★（戻さないと 欄と S.cur が 食い違い、打った物を 黙って しまわない・taiketsu 10-23） */
      if (S.lookMae) { S.cur = S.lookMae.cur; S.dirty = S.lookMae.dirty; S.lookMae = null; }
      box('list-err', 'この紙は まだ 中身が 整っていないので 出せません。「修正」から 直してください。'); return;
    }
    var built = PAPER.build(pi);
    var f = $('lv');
    if (f) { f.onload = fitLook; f.srcdoc = built.html; }
    /* srcdoc は 端末によって load が 来ない事が 在るので 時間でも 1度 合わせる（入力と 同じ） */
    global.setTimeout(fitLook, 260);
    setText('lv-h', (v.no || '（未採番）') + '　' + partnerName(v));
    /* ★一覧の 上に かぶせる★（2026-09-10 司さん「代行請求と 同じように やれや」）
       ＝前は 別の 画面へ 行っていたので、閉じると 一覧を 描き直して
         ★見ていた 場所まで 戻らなかった★。かぶせなら 一覧は そのまま 残る。 */
    lookOpen();
    applyPaperGate();                 /* ★出せない紙の ボタンは 押させない★（入力と 同じ門） */
    box('lv-err', ''); box('lv-ok', '');
  }

  /* ★一覧から 消す★＝下書きは 削除／発行済は 取り消し。
     ★中の 判定は DOC 1本★（canDelete / canVoid）＝入力画面の ボタンと 同じ物を 見る。 */
  function kesuFromList(id) {
    var v = null;
    for (var i = 0; i < S.invoices.length; i++) if (S.invoices[i].id === id) v = S.invoices[i];
    if (!v) return Promise.resolve();
    /* ★発行の 返事を 待つ 1通は 消さない★（消すのが 先に 当たると 発行で 生き返り、後に 当たると 0行で「消せた」に なる） */
    if (hakkoMachi(v)) { box('list-err', '発行の 返事を 待っています。少し 待ってから、もう一度 お試しください。'); return Promise.resolve(); }
    var mae = { cur: S.cur, dirty: S.dirty };
    S.cur = JSON.parse(JSON.stringify(v));
    S.dirty = false;
    var kopi = S.cur;
    /* ★終わったら 前の 1通に 戻す★（消した 1通が 前の 1通 なら 戻さない＝空にする） */
    var modosu = function () {
      if (mae.cur && mae.cur.id && S.kieta && S.kieta[mae.cur.id]) { S.cur = null; S.dirty = false; return; }
      /* ★開いている 1通 自身を 取り消した 時は 戻さない★（戻すと「発行済」の 古い 写しに 戻り、打つと 倉庫に 弾かれた・taiketsu 10-23） */
      /* ★開いている 1通 自身を 取り消した 時は、打った 値は 捨てずに「取り消し済」に する★
         （古い 写しで 戻すと「発行済」で 書いて 弾かれた／写しへ 替えると 打った 値と 知らせが 黙って 消えた・taiketsu 10-23） */
      if (mae.cur && mae.cur.id && mae.cur.id === v.id) {
        if (kopi.status === 'void') {
          mae.cur.status = 'void';
          var rec = S.ochita && S.ochita[v.id];
          if (rec && rec.v) rec.v.status = 'void';
        }
        S.cur = mae.cur; S.dirty = mae.dirty;
        /* 描き直すのは 取り消せた 時か 欄が 写しに なった 時だけ（何も 変わらない 時に 描くと 入金の 打ちかけが 消える） */
        if (kopi.status === 'void' || S.cur !== S.gamen) fillEdit();
        return;
      }
      S.cur = mae.cur; S.dirty = mae.dirty;
      /* ★取り消しは 欄を 取り消した 1通で 描き直す★＝戻した 1通で 描き直して 欄と S.cur を 揃える（混ぜ物の 画面を 残さない・taiketsu 10-23） */
      if (S.cur && S.gamen && S.cur !== S.gamen) fillEdit();
    };
    var p = (DOC.canDelete(v) && v.id) ? removeDraft() : DOC.canVoid(v) ? voidIt() : Promise.resolve();
    return Promise.resolve(p).then(function () { modosu(); renderList(); }, function (e) { modosu(); throw e; });
  }

  function openInvoice(id) {
    var v = null;
    for (var i = 0; i < S.invoices.length; i++) if (S.invoices[i].id === id) v = S.invoices[i];
    if (!v) { box('list-err', 'この請求書が見つかりませんでした。「読み直す」を押してください。'); return; }
    /* ★発行の 返事を 待つ 1通は、写しで なく その 1通 そのものを 開く★（taiketsu 10-25 止A）＝写しで 開くと「別の 1通」に 見えて
       自動の しまいと「保存」の 止めを すり抜け、下書きの 9000 が 発行済みの 7000 と 食い違ったり 凍結に 拒まれたりした */
    /* id の 付く 前でも 同じ 番号の 行なら その 1通（写しは 倉庫の 古い 下書きで、開き直すと 打ち直した 値が 古い 値に 戻った・taiketsu 5回 止2） */
    /* 開き直したら ★打ちかけの 印を 立てる★（別の 1通を 開いた 時に 印が 落ち、断られると 打った 値が 黙って 消えた・taiketsu 6回 止1）
       ＝返事の 後に その 1通を もう一度 しまう（同じ 中身なら 害は 無い） */
    if (hakkoMachi(v)) { S.cur = S.hakkoChu; S.dirty = true; fillEdit(); goScreen('scr-edit'); return; }
    var okuriNo = okuriChuNoId(id);
    /* 状態が 一覧の 行と 違えば 倉庫の 方が 先に 進んだ（取り消し・別の 端末）＝その 1通は 使わず 行の 方で 開く（taiketsu 5回 止C） */
    if (okuriNo && String(okuriNo.status || 'draft') !== String(v.status || 'draft')) { okuriOwari(okuriNo); okuriNo = null; }
    if (okuriNo) { S.cur = okuriNo; S.dirty = true; fillEdit(); goScreen('scr-edit'); return; }
    S.cur = JSON.parse(JSON.stringify(v));
    S.dirty = false;                  // ★前の 1通の「直しかけ」を 持ち越さない★（taiketsu 10-14）
    /* ★保存できなかった 1通は ★打った 値で★ 開く★（倉庫の 古い値で 上書きしない＝打った物を 黙って 捨てない） */
    var rec = S.ochita && S.ochita[id];
    if (rec && rec.v) { S.cur = JSON.parse(JSON.stringify(rec.v)); S.dirty = true; }
    if (!S.cur.data) S.cur.data = {};
    if (!Array.isArray(S.cur.lines) || !S.cur.lines.length) S.cur.lines = [blankLine()];
    fillEdit();
    goScreen('scr-edit');
  }

  function locked() { return S.cur && !DOC.canEdit(S.cur); }

  /* ★その 1通は 発行の 返事を 待っているか★（2026-10-25 taiketsu 3回）＝同じ 物か ★同じ id★ か で 見る
     （一覧から 開いた 写しも 同じ 1通。写しを 別の 1通と 見ると 自動の しまい・保存・削除が 止めを すり抜けた）。
     止める 口は ここ 1つ（自動の しまい・保存・削除・取り消し・一覧から 消す）＝口ごとに 書くと 口が 増えた 日に 割れる */
  function hakkoMachi(v) {
    var h = S.hakkoChu;
    if (!(h && v)) return false;
    if (h === v || (v.id && h.id === v.id)) return true;
    /* ★まだ id の 無い 1通★（最初の しまいが 倉庫に 当たり、返事の 前）＝★一覧の 行（id の 在る 物）だけ★ 同じ 種類・同じ 番号で 見分ける
       （番号は 種類ごとに 1つ＝倉庫の 一意。taiketsu 4回 止1＝見分けないと 古い 下書きの 写しが 開き、発行済みの 金額を 書き戻した）。
       id の 無い 別の 1通（新しく 作って 自動で 同じ 番号が 出た 等）は 止めない（taiketsu 5回 止1＝止めると 打った 字が 黙って 残らなかった） */
    /* 番号は ★発行を 押した 時の 番号★（S.hakkoNo）＝返事待ちに 相手を 選び直すと 番号が 取り直されて 動いた・taiketsu 6回 止2 */
    var no = S.hakkoNo || h.no;
    return !h.id && !!v.id && !!no && String(v.no || '') === String(no) && (v.doc_type || 'invoice') === (h.doc_type || 'invoice');
  }

  /* ★今の 1通は 保存か 発行を 終えて、その後 何も 打っていないか★（2026-10-23）
     ＝下の「入力」を 押した時に 白紙で 開く 条件。打ちかけ・しまえなかった 1通は 続きを 出す（失わない） */
  /* ★人が 打つ 中身★（番号・状態は 倉庫の 返事で 変わるので 入れない） */
  /* ★紙を 作った 時と 発行の 時で 紙の 中身が 同じか★の 型（2026-11-16 taiketsu 止4）＝違えば 自動の 発行は しない（送った 紙と 台帳が ずれる）
     ★2026-12-22★ 名前が 下の jidoKata（前の 取引先の 当て直し・10-23）と 同じで、後の 物に 上書きされて いた
       ＝いつも null 同士を 比べ、1度も 止めて いなかった（入金が 読めて 紙 66,000・台帳 36,000 で 発行済みに なった）。
     ★比べるのは 刷る 紙 そのもの★＝元の 値を 並べて 比べると、紙は 同じなのに 違うと 言う
       （会社の 情報を 読み直して 項目の 順が 変わった・角印の 保存が 終わった・空の 件名が 無しから 空に なった）。
     紙に 出ない 番号（番号を 刷らない 様式）と 相手、欄の 打ちかけは 足して 比べる。紙が 組めない 時は null＝同じと 言わない */
  function kamiKata(v) {
    if (!v || v !== S.cur) return null;
    var pi = null;
    var kami = '';
    try { pi = paperInputOf(v, currentTax()); if (!pi) return null; kami = PAPER.build(pi).html; if (global.KamiJi) kami = global.KamiJi.hazusu(kami);   /* ★画面の 字体は 紙の 中身では ない★（遅れて 読めた だけで「違う 紙」と 言わない） */ } catch (e) { return null; }
    var ran = [];
    if (v === S.gamen) ['e-no', 'e-issue', 'e-due', 'e-subject', 'e-memo'].forEach(function (id) { var el = $(id); ran.push(el ? el.value : null); });
    return JSON.stringify([kami, String(v.no || '').trim(), v.partner_id || '', ran]);
  }
  function nakamiKata(v) {
    return JSON.stringify([v.partner_id, v.issue_ymd, v.due_ymd, v.tax_mode, v.rounding,
      cleanLines(v.lines || []), ['subject', 'memo', 'term', 'gensen', 'deductions', 'lead'].map(function (k) {
        return (v.data || {})[k];
      })]);
  }
  function owattaKata(v) { return JSON.stringify([v.no, v.status, nakamiKata(v)]); }
  /* ★保存の 比べ★＝番号も 入れる（返事待ちに 番号を 打っても 見分ける）。発行は 番号が 進むので nakamiKata だけ */
  /* ★様式（template_id・印 tplErabi）も 比べる★（taiketsu 10-30 4回 止1＝返事を 待つ 間に「この1通も…」を 押すと、
     中身が 同じと 見て 印を 降ろし、選んだ 紙が 倉庫に 入らなかった）。nakamiKata は 発行の 比べにも 使うので 触らない */
  function hozonKata(v) { return JSON.stringify([v.no, nakamiKata(v), v.template_id || null, (v.data && v.data.tplErabi) || null]); }
  function owattaOboe(v) { S.owatta = v; S.owattaKata = v ? owattaKata(v) : null; }
  function owattaNoMama() {
    var v = S.cur;
    if (!v || !S.owatta || S.owatta !== v || S.dirty) return false;
    /* ★終えた 後に 1文字でも 触ったら 続き★（taiketsu S6＝保存の 後に 打つと 1.5秒の 自動しまいで dirty が 戻り、
       一覧→入力 で 直している 途中の 1通が 消えた ように 見えた）＝終えた 時の 中身と 比べる */
    if (S.owattaKata !== owattaKata(v)) return false;
    if (S.ochita && ((v.id && S.ochita[v.id]) || (v._k && S.ochita[v._k]))) return false;
    return true;
  }

  /* ═══ ★相手の 選び（e-partner）だけを 描く★ 2026-11-09 請求書 UI/UX 案 v8 件1 ═══
     ・先頭に「◯月ぶん まだ」＝毎月の 相手で 今月 まだの 取引先（見つけ方は seikyu-recurring の dueList が 唯一の 正）。
       同じ 相手は 2回 並べない（下は 組が ある 時だけ「ほかの相手」で 包む）。選んだ 後は 今の 道（change→aiteWoKaeta）。
     ・★欄の ほかの 所・S.lookMae・S.gamen・入金の 欄には 触らない★（fillEdit は lookMae を 消し 入金の 欄を 空に 戻す＝
       読み直しから fillEdit を 呼ぶと 打ちかけが 消えた・v7 の 叩き 3回）。中身の 元は S.cur だけ（欄から 読まない）。
     ・innerHTML と value の 代入だけ＝change は 出ない（fillSelect と 同じ）。
     ・組を 出すのは 一覧と 取引先が 読めて、一覧も 今の 1通も 請求書の 時だけ＝読めない 時に「まだ」と 言い切らない。 */
  function aiteMadaGumi(v) {
    var RC = global.SeikyuRecurring;
    if (!RC || S.listReadOk !== true || S.partnersReadOk !== true || S.listKind !== 'invoice') return null;
    if ((v.doc_type || S.docType || 'invoice') !== 'invoice') return null;
    var ym = RC.ymOf(todayYmd());
    var due = RC.dueList({ invoices: S.invoices || [], partners: S.partners || [], ym: ym })
      /* ★消した 取引先は 出さない★（一覧の 箱 renderRecurring と 同じ＝発行で 止まる 下書きを 作らせない） */
      .filter(function (d) { return !!ptLive(d.partnerId); });
    if (!due.length) return null;
    return { label: Number(ym.slice(5, 7)) + '月ぶん まだ', ids: due.map(function (d) { return d.partnerId; }) };
  }
  /* ★0社の 注意書きと 作る 欄★（fillEdit と 入力に 入る 時の 描き直しの 2か所から 呼ぶ・2026-12-20 taiketsu 止1
     ＝0社で 始めて 設定で 1社目を 足して 戻ると、選びには 出るのに「まだ1社もありません」と 作る 欄が 残った） */
  function aiteHintWoKaku() {
    var noPartner = !S.partners.length;
    show($('e-partner-hint'), noPartner);
    if (noPartner) setText('e-partner-hint', '取引先がまだ1社もありません。下に会社名を入れると、その相手を作ってそのまま使えます。');
    /* ★0社なら最初から開けておく★（1社でも在れば「＋」を選んだ時に開く） */
    show($('pt-new'), (noPartner || S.ptNewOpen) && !locked());
  }
  function aiteSelectWoKaku() {
    var v = S.cur, el = $('e-partner'); if (!v || !el) return;
    var opt = function (id, t) { return '<option value="' + esc(id) + '">' + esc(t) + '</option>'; };
    var nameOf = function (p) { return (p.data && p.data.name) || '(名称未設定)'; };
    var gone = ptGoneOpt(v);
    var atama = opt('', '（選んでください）');
    var shita = (gone ? opt(gone.v, gone.t) : '')
      /* 「＋ 新しい相手を作る」を いつでも一番下に置く（組の 外） */
      + (locked() ? '' : opt('__new__', '＋ 新しい相手を作る'));
    var naka = null;
    try {
      var g = aiteMadaGumi(v);
      if (g) {
        var hoka = S.partners.filter(function (p) { return g.ids.indexOf(p.id) < 0; });
        naka = '<optgroup label="' + esc(g.label) + '">'
          + g.ids.map(function (id) { return opt(id, nameOf(ptLive(id))); }).join('') + '</optgroup>'
          + (hoka.length ? '<optgroup label="ほかの相手">' + hoka.map(function (p) { return opt(p.id, nameOf(p)); }).join('') + '</optgroup>' : '');
      }
    } catch (e) {
      /* ★組が 作れない・転んだ 時は 今の 並び★（ここで 投げると 読みの then が catch に 落ちて 一覧が「読めない」に なる） */
      console.error('★まだの 相手の 組を 作れませんでした★', e);
      naka = null;
    }
    if (naka === null) naka = S.partners.map(function (p) { return opt(p.id, nameOf(p)); }).join('');
    el.innerHTML = atama + naka + shita;
    el.value = v.partner_id || '';
  }
  /* ★読み直しの 後に 組を 描く★（loadList の then・catch の 終わり）
     ・入力の 欄に 今 出ている 1通の 時だけ（確認の 窓の 途中・別の 1通を 見ている 時は 描かない＝次の fillEdit で 描かれる）
     ・取引先が 読めていない 時は 描かない（S.partners=[] で 描くと 今の 相手が「（選んでください）」に 見える）
     ・選びを 開いている 最中（focus）は 描かない＝閉じる 端末が ある。blur で 1回 描く（その時 門を もう一度 見る） */
  var aiteBlurMachi = false;
  function aiteYomiNoAto() {
    try {
      if (!(S.cur && S.cur === S.gamen && !S.lookMae)) return;
      if (S.partnersReadOk !== true) return;
      var el = $('e-partner'); if (!el) return;
      if (global.document.activeElement === el) { aiteBlurMachi = true; return; }
      aiteSelectWoKaku();
      aiteHintWoKaku();
    } catch (e) { console.error('★相手の 選びの 描き直しに 失敗しました★', e); }
  }

  function fillEdit() {
    var v = S.cur; if (!v) return;
    S.gamen = v;                      // ★入力の 欄に 今 出ている 1通★（collect は この 1通にしか 読まない・2026-10-14）
    S.lookMae = null;                 // ★欄を 描き直したら「確認」を 閉じても 前の 1通へ 戻さない★（戻すと 欄と S.cur が 食い違う・taiketsu 10-23）
    drawOchita();                     // ★保存できなかった 1通の 知らせは 描き直しでも 消さない★（2026-10-14）
    /* ★書類の 名前は 種類から 取る★（司さん 2026-09-08「出来てないものは全部やれ」で 見つけた）
       ★実測した 姿★＝「＋ 新しい見積書」で 作ったのに 入力画面の 見出しが ★「新しい請求書」★のまま。
       倉庫には ちゃんと doc_type='quote'・番号も 別系列で 入っていた
       ＝★中身は 正しく 画面の 字だけが 嘘★。お客さんは「見積のつもりが 請求書に なった」と 誤解する。 */
    var _lb = DOC.docLabel(v.doc_type || S.docType || 'invoice');
    setText('edit-h', v.id ? ((v.no || '（未採番）') + '　' + (v.status === 'issued' ? '発行済' : v.status === 'void' ? '取り消し済' : '下書き')) : ('新しい' + _lb));
    // ★別の1通に切り替えたら、前の紙の下見は消す（違う請求書の紙を出したままにしない）
    /* ★2026-11-06 生きた紙★＝★別の 1通の 時だけ★ 表も裏も 空に する（同じ 1通の 保存・発行・取り消しの 描き直しで 紙を 消さない）。
       新しい 1通の 紙は fillEdit の 終わりで すぐ 描く */
    kamiBetsuNoIttsuu(v);

    /* ★いつでも新しい相手を作れる★（2026-08-18 DB-testの1周で判明）
       前は「その場で作る」を ★0社の時だけ★出していたので、1社でも在ると
       2社目からは ★外のアプリへ行くしかなかった★＝司さんの決定と食い違う。 */
    /* ★注意書きは「今 困っている時」だけ出す（いつも出ていると読まれない）
       ★外のアプリへ行かせない★（司さん 2026-08-17）
         前は「Exally のハブで追加してください」＝★1通も出さないうちに 外へ出していた★。
         ＝★その場で作れる口を出す★（会社名だけ答えたら 相手が出来て そのまま選ばれる）。 */
    aiteSelectWoKaku();
    aiteHintWoKaku();

    $('e-issue').value = v.issue_ymd || '';
    var term = (v.data && v.data.term) || { kind: 'none', n: 0 };
    fillSelect($('e-term'), DOC.PAY_TERMS.map(function (t) { return { v: t.key, t: t.label }; }), term.kind);
    $('e-termn').value = term.n || '';
    show($('e-termn'), term.kind === 'days' || term.kind === 'nextDay');
    $('e-due').value = v.due_ymd || '';

    // ★番号はふだん読むだけ（「変える」を押した時だけ直せる）
    setText('e-no-view', v.no || '（自動）');
    $('e-no').value = v.no || '';
    show($('e-no'), ((v.data && v.data.noMode) || 'auto') === 'manual');

    $('e-subject').value = (v.data && v.data.subject) || '';
    $('e-memo').value = (v.data && v.data.memo) || '';
    $('e-gensen').checked = !!(v.data && v.data.gensen);
    drawGensenHint();

    // ★この1通の金額の入れ方（設定の既定を引き継ぐ／取引先ごとに違うので1通だけ変えられる）
    if ($('e-taxmode')) $('e-taxmode').value = (v.tax_mode === 'inclusive') ? 'inclusive' : 'exclusive';
    // ★「◯年◯月分」＝請求日の前月（実物32枚と同じ）。空なら自動で入る
    if ($('e-lead')) $('e-lead').value = (v.data && v.data.lead) || '';
    drawLeadHint();
    /* ★設定で 決めた 紙を その場で 効かせる★（入力では 聞かなくなった＝2026-09-05）
       ここを 呼ばないと ★設定を 変えたのに 下書きは 前の紙のまま★になる。
       ★renderTplAsk より 先★＝1行に 出す名前と 実際に 出る紙を 食い違わせない。 */
    erabiAteru();
    tplSync();
    renderTplAsk();
    renderGuess();
    renderPtAsk();
    renderInvAsk();      /* ★この1通のこと（件名・支払期限）も 1問ずつ聞く★ */
    renderLines();
    renderDeductions();
    recalc();
    lockInputs();
    /* ★入金は 入力に 出さない★（12-21 SLIM-BC＝一覧の［入金］の かぶせ payOpen が 描く） */
    kamiIma();           /* ★関所A＝欄を 描き直したら 待たずに 紙も（別の 1通に 替えても すぐ 新しい 紙）★ */
  }

  /* ═══ ★前回から当てて確かめる★ ═══
     空欄を並べて埋めさせない。取引先を選んだら前回の請求から当てて、
     ★「✓ はい、これで」を押すだけ★にする。当てた値には印を出し、押せば直せる。 */
  function prevOf(partnerId) {
    var best = null;
    for (var i = 0; i < S.invoices.length; i++) {
      var v = S.invoices[i];
      if (!v || v.status !== 'issued') continue;
      if ((v.partner_id || '') !== (partnerId || '')) continue;
      if (S.cur && v.id === S.cur.id) continue;
      if (!best) { best = v; continue; }
      var newer = (v.issue_ymd || '') > (best.issue_ymd || '')
        || ((v.issue_ymd || '') === (best.issue_ymd || '') && String(v.no || '') > String(best.no || ''));
      if (newer) best = v;
    }
    return best;
  }

  /** 前回の1通から、この1通に当てる物を作る（★入れるのは押された時だけ★） */
  function guessFrom(prev) {
    if (!prev) return null;
    var d = prev.data || {};
    var snapCols = (prev.snapshot && prev.snapshot.cols) || null;
    return {
      no: prev.no || '',
      term: d.term || { kind: 'none', n: 0 },
      subject: d.subject || '',
      memo: d.memo || '',
      taxMode: prev.tax_mode,
      rounding: prev.rounding,
      gensen: !!(d.gensen),                       // ★源泉あり／なしも前回のまま
      carryOn: !!(prev.snapshot && prev.snapshot.carry),
      templateId: prev.template_id || '',
      cols: (snapCols && snapCols.items && snapCols.items.length) ? snapCols : (d.cols || null),
      lineCount: Array.isArray(prev.lines) ? prev.lines.length : 0,
      total: (prev.totals && prev.totals.grandTotal),
      /* ★前回の 明細と 控除を そのまま 覚える★（2026-09-09 司さん
         「項目や控除は 前のを 記憶して 消すか 足すか 選べたらええ
           ★記憶してたら 金額変えたりするだけだから 楽★
           （項目名や 控除名も もちろん その場で 変えれたらええ）」）
         ★写しを 渡す★＝前の1通を 指したまま 渡すと、打った字が 前の紙まで 書き換える。 */
      lines: Array.isArray(prev.lines) ? JSON.parse(JSON.stringify(prev.lines)) : [],
      deductions: Array.isArray(d.deductions) ? JSON.parse(JSON.stringify(d.deductions)) : [],
    };
  }

  function termLabel(t) {
    for (var i = 0; i < DOC.PAY_TERMS.length; i++) {
      if (DOC.PAY_TERMS[i].key === (t && t.kind)) {
        return DOC.PAY_TERMS[i].label + ((t.kind === 'days' || t.kind === 'nextDay') && t.n ? '（' + t.n + '）' : '');
      }
    }
    return '決めていない';
  }

  /* ── ★どの紙で出しますか★（司さん 2026-08-17／2026-08-24） ─────────────
     ・★何を書くかより先に テンプレを決めさせる★
     ・★見本も一緒に見せる★＝★本物の紙を そのまま小さくして出す★（作り物の絵を置かない）
     ・★答えたら その場で畳んで1行に★／★[変える]で いつでも戻って 続きから★
     ・★1問ごと保存★（下書きなら その場で保存する）
     ★別ウィザードは作らない★＝この画面のまま 1問だけ増やす。 */
  function tplGuess() {
    /* ★当てて見せる★＝この相手に 前に出した紙が在れば それを勧める（根拠つき） */
    var v = S.cur; if (!v || !v.partner_id) return null;
    var mine = S.invoices.filter(function (x) {
      return x.partner_id === v.partner_id && x.id !== v.id && x.template_id;
    }).sort(function (a, b) { return String(b.issue_ymd || '').localeCompare(String(a.issue_ymd || '')); });
    if (!mine.length) return null;
    var t = TPL.get(mine[0].template_id); if (!t) return null;
    /* ★名前は 今 選んでいる相手から取る★（古い1通から引くと、その相手が消えている時に
       ★「（消えた取引先）には 前回…」という字が 客に出る★＝2026-08-26 実配信で踏んだ） */
    var pNow = partnerById(v.partner_id);
    var nm = (pNow && pNow.data && pNow.data.name) || '';
    return { id: t.id, why: (nm || 'この相手') + ' には 前回 「' + t.label + '」 で出しています（'
      + (mine[0].issue_ymd || '日付なし') + '）' };
  }

  /* ★見本は 自分で 枠の幅に合わせる★（親のJSに頼らない）
     ＝A4(794px幅)で作った紙を、枠の幅ぶんだけ縮める。枠は A4縦と同じ形なので ★下も切れない★。
     ★2026-08-26 司さんの指摘★…前は 親が決め打ちの縮尺で縮めていたので、
     枠が横長＋紙が下から はみ出して ★紙が横に見えた★。 */
  function fitInFrame(html) {
    /* ★紙の実寸を 測ってから縮める★（794px と決めつけない）
       ★2026-08-26 司さん「見切れとるやないか」★
         私は ★html（枠と同じ幅131pxの入れ物）★ を縮めていた。
         中の紙(794px)は 131pxで切られ、それをさらに0.165倍＝★紙の左上21pxぶんしか出ていなかった★。
       ⇒ ★縮めるのは 紙そのもの（.sheet）★／★縮尺は 幅と高さの小さい方＝全部 入る方★
         （代行請求が canvas に object-fit: contain でやっているのと 同じ意味）。 */
    /* ★大きさが 変わったら 測り直す★（2026-11-13 375幅の 絵で 実測）
       畳んだ 中（設定▸テンプレートの「変える」など）で 描くと 読み込みの 時は 幅0＝縮めずに 抜け、
       開いた 後も ★縮まない まま★（紙の 左上の 字だけが 大きく 写っていた）。
       ⇒ 読み込みの 時に 1回＋窓の 大きさが 変わる たびに もう一度（開くと iframe の 中で resize が 出る）。 */
    var js = '<script>(function(){'
      + 'function fit(){'
      + 'var s=document.querySelector(".sheet")||document.body;'
      + 'var w=s.scrollWidth,h=s.scrollHeight; if(!w||!h||!window.innerWidth||!window.innerHeight) return;'
      + 'var k=Math.min(window.innerWidth/w, window.innerHeight/h);'
      + 's.style.transformOrigin="0 0"; s.style.transform="scale("+k+")";'
      + 'document.documentElement.style.overflow="hidden";'
      + 'document.body.style.margin="0"; document.body.style.overflow="hidden";'
      + '}'
      + 'fit(); window.addEventListener("resize",fit);'
      + '})();<' + '/script>';
    var i = html.lastIndexOf('</body>');
    return (i < 0) ? (html + js) : (html.slice(0, i) + js + html.slice(i));
  }

  /** ★控除を出す様式の 見本には 控除の行を 入れる★
   *  （司さん 2026-09-05「項目と控除だけやのに テンプレが2段になって 控除の欄がない」）
   *  ＝見本の 中身に 控除が 1件も 無いと ★控除明細の 所が 描かれない★ので、
   *    「控除つきの 紙」を 選ぼうとしている人に ★その違いが 1つも 見えない★。
   *  ★足すのは 見本の 絵だけ★＝本物の 請求書には 1円も 足していない。 */
  /** ★中身が 入っているか★（明細が 1行でも 在るか）
   *  ★paperInput() は 明細0行の 下書きでも 中身を 返す★ので、
   *  「作りかけが 在るか」を if (pi) で 見ると ★空の紙★を 見本として 見せてしまう。
   *  2026-09-05 実測＝3枚とも「明細がまだ1行もありません」の 空の紙で、
   *  さらに 控除の見本を 足した koujo は ★ご請求金額 ¥-7,310★ と 出た（0円−控除）。 */
  function naiyouAru(pi) {
    return !!(pi && pi.inv && Array.isArray(pi.inv.lines) && pi.inv.lines.length);
  }

  var DED_MIHON = [{ name: '（見本）弁当代', amount: 7310 }];
  var DED_MIHON_KEI = 7310;
  /** ★紙の様式は 設定で 決める★（司さん 2026-09-05
   *  「設定で 会社情報やるんやったら 設定やないか？ 取引先マスタは 設定にあるんやろが？」）
   *  ＝会社の情報（自社の情報）も 取引先も ★設定に 在る★。紙の様式だけ 入力にも 在って
   *    ★同じ物が 2か所★だった（index.html の 入力180行目 と 設定390行目）。
   *  ⇒ ★決めるのは 設定 1か所★／入力では ★今 どの紙で 出るかを 見せるだけ★。
   *    変えたい時は ここから 設定の「紙の様式」へ 飛ぶ（続きから 戻れる）。
   *  ★発行済みは 写しのまま★＝出した紙は 設定を あとで 変えても 動かない。 */
  function renderTplAsk() {
    var card = $('tpl-card'), strip = $('tpl-strip'), why = $('tpl-strip-why');
    if (!card || !strip) return;
    show(card, false);                    /* ★入力では 様式を 聞かない★ */
    var v = S.cur;
    if (!v) { show(strip, false); show(why, false); return; }
    var ro = locked();
    var dashita = !!(v.status && v.status !== 'draft');   /* 発行済み・取り消し済み＝その 1通の 様式を 言う（設定の 様式でなく） */
    var cur = (ro || dashita) ? (tplKiku(v) || settings().template) : tplNow(v);
    var t = TPL.getOrDefault(cur);
    setText('tpl-strip-v', t.label);
    show(strip, true);
    /* ★どこで そう決まったのかを 言う★（同じ状態を 2か所で 別々に 判定しない＝tplKara 1つ） */
    var kara = ro ? '発行済み＝出した時の 紙のまま（設定を変えても 動きません）'
      : dashita ? ((v.data && v.data.tplErabi === v.template_id && v.snapshot && v.snapshot.templateId !== v.template_id)
        ? '発行した 後に この1通の 紙を 選び直しました'
        : (v.status === 'void' ? '取り消し済み' : '発行済み') + '＝出した時の 紙のまま' + (tplAteruSaki(v)
          ? '（この取引先の 今の紙は「' + (ptTplJo(v.partner_id) ? ptTplNa(v.partner_id) : TPL.getOrDefault(tplAteruSaki(v)).label) + '」です。「この1通も この取引先の紙にする」で この1通も その紙に できます）'
          : '（「この取引先の紙を変える」で 選び直すと この1通にも 当たります）'))
      : tplKara(v.partner_id).kara;
    setText('tpl-strip-why', kara + '。項目（列）も 設定で 足す・消す・並べ替えが できます。');
    show(why, true);
    var ch = $('b-tpl-change'); if (ch) show(ch, !ro);
    /* ★取引先ごとに 紙を 変えられる事を ここで 見せる★（2026-10-23 司さん
         「会社ごとに 請求書の様式の変えも ちゃんとできるか 分かりにくい」）
       ＝前は「設定で変える」が 会社の既定へ 行くだけで、取引先ごとの 決め所（設定 ▸ 取引先 の
         「ぜんぶ見る」の中）は ★入力からは 見えなかった★。相手が 決まっている時だけ 出す。 */
    var pb = $('b-tpl-pt');
    if (pb) {
      var pOk = !ro && !!partnerById(v.partner_id);
      show(pb, pOk);
      if (pOk) {
        var pt0 = SCOPE.partnerPaper(partnerById(v.partner_id)).template;
        pb.textContent = (pt0 && TPL.get(pt0)) ? 'この取引先の紙を変える' : 'この取引先だけ 別の紙にする';
      }
    }
    /* ★発行済みの 1通が 取引先の 今の紙と 違う時は、その場で この1通に 当てる 釦を 出す★（taiketsu 10-29 3回 止A）
       ＝取引先の 紙を 先に 保存してあると「この取引先の紙を変える」で 同じ 物を 選び直しても change が 起きず、
         選び直す 手が 無かった（ある取引先の 1通そのもの）。黙って 当てず、押した 時だけ 当てる */
    var ab = $('b-tpl-ateru');
    if (ab) {
      var saki = ro ? null : tplAteruSaki(v);
      show(ab, !!saki);
      /* 字は 短く 決まった 物＝様式の 名前を 入れると スマホの 幅で 箱から はみ出す（taiketsu 4回 止2）。名前は 下の 言い分で 言う */
    }
  }

  /** ★発行済み・取り消し済みの 1通に 当てられる 様式★＝取引先の 今の紙が その 1通と 違う時だけ（同じ・下書き・相手なし＝null） */
  function tplAteruSaki(v) {
    if (!v || !v.id || !v.status || v.status === 'draft' || !v.partner_id) return null;
    if (!yometaKa(v)) return null;
    var t = tplNow(v);
    return (t && t !== tplKiku(v)) ? t : null;
  }
  /** ★取引先・自社が 読めているか★（読めない 時に 当てると 違う 様式・列を 固めて 戻らない・taiketsu 10-30 止2） */
  function yometaKa(v) {
    return S.partnersReadOk !== false && S.orgReadOk !== false && !!partnerById(v.partner_id);
  }
  /** ★発行済み・取り消し済みの 1通に 今 効いている 様式★＝選び直した 印が その 名前と 同じなら その 名前、無ければ 写しの 様式。
   *  前の 作り（tplSync が 発行済みにも 当たった）で ★名前だけ ずれて しまわれた 1通★（template_id＝今の紙・写し＝発行の 時・印 無し）を
   *  名前で 見ると「もう 当たっている」と 見えて 釦が 出ず、選び直しても 当たらなかった（taiketsu 10-30 止1） */
  function tplKiku(v) {
    if (!v) return null;
    if (v.data && v.data.tplErabi && v.data.tplErabi === v.template_id) return v.template_id;
    return (v.snapshot && v.snapshot.templateId) || v.template_id || null;
  }
  /** ★その 1通に 様式を 当てて 印を 付け、自動で しまう★（erabiAteru と 釦の 2か所が 使う＝当て方は 1つ） */
  function tplAteru(v, t) {
    if (!yometaKa(v)) return;
    v.template_id = t;
    v.data = v.data || {};
    v.data.tplErabi = t;
    /* ★その 時の 列を この 1通に 固める★（後で 取引先・会社の 列を 変えても 出した 紙は 動かない）。
       下書きの 頃の data.cols は 見ない（人が この1通の 為に 選んだ 列では ない・taiketsu 止1 の 2）。
       写しの 様式へ 戻した 時は 固めない＝写しの 列で 出る */
    var snapTpl = v.snapshot && v.snapshot.templateId;
    if (snapTpl && snapTpl !== t) v.data.erabiCols = { tpl: t, cols: colsSaki(v.partner_id, t) };
    else delete v.data.erabiCols;
    S.dirty = true;
    jidoYoyaku();
  }

  /** ★この相手に 今 出る紙と、どこで そう決まったか★（入力と 設定 ▸ 取引先 の 両方が これを 見る） */
  function tplKara(pid) {
    var cur = templateForPartner(pid);
    var p = partnerById(pid);
    var na = (p && p.data && p.data.name) || 'この取引先';
    var kaisha = TPL.getOrDefault(settings().template).label;
    var pt = SCOPE && SCOPE.partnerPaper(p).template;
    var g = tplFromRireki(pid);
    /* ★まだ 倉庫に 入って いない 様式を「してあります」と 言わない★（TPL-AITE C8） */
    var jo = ptTplJo(pid);
    var kara = jo
      ? (na + ' は 設定 ▸ 取引先 で ' + ((pt && TPL.get(pt)) ? 'この紙を 選んでいます' + jo : ptTplNa(pid) + 'を 選んでいます') + '（会社の既定は「' + kaisha + '」）')
      : (pt && TPL.get(pt))
      ? (na + ' は 設定 ▸ 取引先 で この紙に してあります（会社の既定は「' + kaisha + '」）')
      : (g && g.id === cur) ? (na + ' には 前回 この紙で 出しています（' + (g.ymd || '日付なし') + '）')
        : '会社の 既定（設定の「紙の様式」）です。取引先ごとに 別の紙にも できます';
    return { id: cur, label: TPL.getOrDefault(cur).label, kara: kara, own: !!(pt && TPL.get(pt)) };
  }

  /** ★その1通に 効く 様式★＝取引先の決め → 会社の既定（設定が 唯一の正） */
  function tplNow(v) { return templateForPartner((v || {}).partner_id); }

  /** ★下書きの 中身を 設定に そろえる★
   *  ＝入力で 聞かなくなったので、設定を 変えたら その場で 下書きにも 効かせる。
   *  ★発行済みには 触らない★（写しは 動かさない）。 */
  /* ★発行済みの 1通から「この取引先の紙を変える」で 様式を 選んで 戻ったら、その 1通に 当てて 印を 付けて しまう★（2026-10-29 司さん） */
  function erabiAteru() {
    var m = S.tplErabi, v = S.cur;
    if (!m) return;
    /* ★同じ 1通かは id で 見る★（一覧の「修正」で 開き直すと 写しの 物に なる＝物で 比べると 当たらなかった・taiketsu 10-29 2回 止2）。
       違う 1通を 開いたら 覚えは 捨てる（後で 戻っても 当てない） */
    S.tplErabi = null;
    if (!v || !v.id || v.id !== m.id) return;
    if (!m.erabi) return;
    var t = tplNow(v);
    if (!t || t === tplKiku(v)) return;
    tplAteru(v, t);
  }
  function tplSync() {
    var v = S.cur;
    if (!v || locked()) return;
    /* ★発行済み・取り消し済みには 当てない★（注記の 決めの 通り。canEdit が いつも 真に なってから 発行済みにも 当たり、
       設定を 変えるたびに 過去の 紙の 様式の 名前が 変わっていた・taiketsu 10-29）。その 1通に 当てるのは erabiAteru だけ */
    if (v.status && v.status !== 'draft') return;
    var beki = tplNow(v);
    if ((v.template_id || null) === beki) return;
    /* ★勝手に 直す時は 様式だけ★（列には 触らない）
       ★2026-09-06 実測で 踏んだ★ … chooseTplCore は v.data.cols を 書く。
       colsOf() は ★v.data.cols を 取引先ごとの 列より 先に 見る★ので、
       ここで 書くと ★「この相手だけの 列」が 二度と 紙に 出なくなる★
       （seikyu/tests/scope-ui.mjs が 赤に なって 気づいた）。
       ⇒ 列は colsOf() に 任せる＝★取引先 → 会社 → 様式★の 順で 解ける。
       ★人が 設定で 様式を 押した時（chooseTpl）は 今までどおり 列も 変える★＝そちらは 人の 意思。 */
    v.template_id = beki;
    v.data = v.data || {};
    v.data.tplAsked = true;
  }

  function chooseTpl(id) { if (chooseTplCore(id)) { renderTplAsk(); renderLines(); renderDeductions(); recalc(); } }
  /** ★中身だけ 変える★（画面の 描き直しは 呼んだ側が やる＝行ったり来たりを 作らない） */
  function chooseTplCore(id) {
    var v = S.cur; if (!v) return false;
    var maeId = v.template_id || settings().template;
    v.template_id = id;
    v.data = v.data || {}; v.data.tplAsked = true;
    /* ★様式を 選び直したら 列も その様式の 物にする★（司さん 2026-09-05
         「選んだテンプレによって スクロールした下の カスタムするところは 変わらないかん」）
       ★前の作り★ if (!v.data.cols) …＝1度でも 列が 入ると 二度と 追従しなかった
         （設定の画面で 同じ穴を 実測した＝std1/elegant/koujo の3つとも 同じ7列だった）。
       ★自分で 直していた列は 消さない★＝前の様式の 既定と 同じ時だけ 差し替える。 */
    var mae = v.data.cols ? COLS.koumokuNi(v.data.cols) : null;
    var maeKitei = COLS.normalizeSpec(TPL.getOrDefault(maeId).cols);
    var jibunDe = !!(mae && JSON.stringify([mae.items, mae.widths, mae.aligns])
      !== JSON.stringify([maeKitei.items, maeKitei.widths, maeKitei.aligns]));
    if (!mae || !jibunDe) v.data.cols = COLS.normalizeSpec(TPL.getOrDefault(id).cols);
    v.data.colsTpl = id;              /* ★人が 選んだ 様式の 列＝この様式で 使う★ */
    /* ★1問ごと保存★（下書きだけ。発行済みは触らない） */
    /* 日付と番号がそろっている下書きだけ その場で保存する
       （そろう前に保存を呼ぶと「請求日を入れてください」の赤が出る＝まだ聞いていない事で怒らない） */
    /* ★しまう 決めは jidoHozon 1か所★（2026-09-10。相手が 決まる前は しまわない） */
    S.dirty = true;
    jidoHozon(true);
    return true;
  }

  /* ★聞かない。黙って 引き継ぐ★（2026-09-09 司さん「前回と同じで作りますか？は いらない」）
     ★代行請求の 実物も 聞いていない★（confirm は 全部で 2か所・どちらも別用途）
       ＝前回の 会社を 自動で 選ぶ／直前の行の 日付を 引き継ぐ／
         会社ごとの 項目の 構成は そのまま 使う。★問いかけは 1つも 出さない★。
     ⇒ うちも 問いを やめる。ただし ★黙っては やらない★＝
       何を 引き継いだかを ★1行 言う★（決まり「黙って いじらない」を 破らない）。
     ★明細の 中身は 引き継がない★（毎月 違う）＝前と 同じ。 */
  /* ★★相手から 自動で 入れた 値を 覚えて、相手を 変えたら 外す★★（2026-10-23 司さん
       「新しい請求書を入力から作る時に、前の取引先の中身が反映されてる時がある」）
     ★実測（本物の 画面を jsdom で 押した）★
       ・A社を 選ぶ → 前回の 件名・備考・明細・控除・支払期限・源泉・税の 入れ方が 入る
         → ★B社に 選び直す★と、B社に 前回が 無ければ ★A社の 物が 全部 残った★。
         B社に 前回が 在っても ★A社の 明細と 控除が 残り★ B社の 明細は 入らなかった
         （「まだ 何も 打っていない 時だけ 入れる」が A社から 入れた 行を「打った 行」と 見た）。
       ・A社を 選んで 1.5秒で 自動で しまわれ id が 付くと、その後の 選び直しは ★何も 外さず 当て直しも しない★。
     ★決め★
       ・前回から 当てるのは ★同じ 相手の 時だけ★＝相手を 変えたら、前の 相手から 入れた 値は 外す
       ・★外すのは 入れた 値の まま の 物だけ★＝人が 直した 物（打った 件名・打ち直した 明細）は 消さない
       ・覚えるのは ★新しく 作った 下書き★だけ（一覧から 開いた 1通・発行済みは 人の 物＝触らない）
       ・お金の 計算は 触らない＝外した 後の 値は「最初から その相手を 選んだ 1通」と 同じ */
  function zeiNa(m) { return m === 'inclusive' ? '税込み' : '税抜き'; }
  function marumeNa(r) { return r === 'ceil' ? '切り上げ' : r === 'round' ? '四捨五入' : '切り捨て'; }
  function jidoNoCur(v) {
    return !!(v && S.jido && S.jido.cur === v && DOC.statusOf(v) === 'draft');
  }
  function jidoKata(v, k) {
    var d = v.data || {};
    if (k === 'subject') return String(d.subject || '');
    if (k === 'memo') return String(d.memo || '');
    if (k === 'term') return [(d.term && d.term.kind) || 'none', Number((d.term && d.term.n) || 0)];
    if (k === 'due') return String(v.due_ymd || '');
    if (k === 'gensen') return !!d.gensen;
    if (k === 'tax') return String(v.tax_mode || '');
    if (k === 'round') return String(v.rounding || '');
    return null;
  }
  /* ★明細・控除は ★1行ずつ★ 覚える★（taiketsu S5 2026-10-23）
     ＝前は 全部の 行を まとめて 比べたので、1行でも 触る（×で 消す・単価を 直す）と
       触っていない A社の 行まで 全部 残った。★入れた まま の 行だけ 外す★（直した 行は 残す） */
  function jidoGyo(l) {
    l = l || {};
    /* ★会社が 足した 列（extra）も 比べる★（taiketsu 止3＝「現場」だけ 打った 行が「入れた まま」と 見られて 外れた） */
    var ex = l.extra || {};
    var exKata = Object.keys(ex).sort().filter(function (k) { return String(ex[k] == null ? '' : ex[k]) !== ''; })
      .map(function (k) { return [k, String(ex[k])]; });
    return JSON.stringify([String(l.name || ''), String(l.qty || ''), String(l.unit || ''), String(l.price || ''),
      String(l.amount || ''), String(l.rate == null ? '' : l.rate), !!l.nontax, String(l.memo || ''), exKata]);
  }
  function jidoKoujo(x) {
    return JSON.stringify([String((x && x.name) || ''), String((x && x.amount) == null ? '' : x.amount)]);
  }
  function gyoAru(l) {
    return !!(l && (String(l.name || '').trim() || String(l.amount || '').trim() || String(l.price || '').trim()));
  }
  function jidoBasho(v) {
    if (!v) return null;
    if (!S.jido || S.jido.cur !== v) {
      if (v.id) return null;          /* 一覧から 開いた 1通は 覚えない（人の 物） */
      S.jido = { cur: v, vals: {}, lines: [], ded: [] };
    }
    if (!S.jido.lines) S.jido.lines = [];
    if (!S.jido.ded) S.jido.ded = [];
    return S.jido;
  }
  function jidoOboe(v, keys) {
    var j = jidoBasho(v); if (!j) return;
    keys.forEach(function (k) { j.vals[k] = JSON.stringify(jidoKata(v, k)); });
  }
  /** 入れた 行を 覚える（★足した 行だけ★） */
  function jidoGyoOboe(v, lines, deds) {
    var j = jidoBasho(v); if (!j) return;
    (lines || []).forEach(function (l) { j.lines.push(jidoGyo(l)); });
    (deds || []).forEach(function (x) { j.ded.push(jidoKoujo(x)); });
  }
  /** 前の 相手から 入れた まま の 値を 外す。
   *  戻り＝{ out: 外した 物の 名前, nokoriL/nokoriD: 残した（打った・直した）行の 数 }（言う為） */
  function jidoHazusu(v) {
    var kekka = { out: [], nokoriL: 0, nokoriD: 0 };
    if (!jidoNoCur(v)) return kekka;
    var j = S.jido.vals, d = v.data = v.data || {}, s = settings(), out = kekka.out;
    var mama = function (k) { return Object.prototype.hasOwnProperty.call(j, k) && j[k] === JSON.stringify(jidoKata(v, k)); };
    if (mama('subject') && d.subject) { d.subject = ''; out.push('件名'); }
    if (mama('memo') && d.memo) { d.memo = ''; out.push('備考'); }
    /* 明細＝入れた まま の 行だけ 外す */
    var mi = (S.jido.lines || []).slice(), hazuL = 0;
    var nokoriLines = (v.lines || []).filter(function (l) {
      if (!gyoAru(l)) return false;
      var i = mi.indexOf(jidoGyo(l));
      if (i >= 0) { mi.splice(i, 1); hazuL++; return false; }
      return true;
    });
    if (hazuL) {
      v.lines = nokoriLines.length ? nokoriLines : [blankLine()];
      out.push('明細 ' + hazuL + '行');
      kekka.nokoriL = nokoriLines.length;
    }
    var md = (S.jido.ded || []).slice(), hazuD = 0;
    var nokoriDed = (d.deductions || []).filter(function (x) {
      var i = md.indexOf(jidoKoujo(x));
      if (i >= 0) { md.splice(i, 1); hazuD++; return false; }
      return true;
    });
    if (hazuD) { d.deductions = nokoriDed; out.push('控除 ' + hazuD + '行'); kekka.nokoriD = nokoriDed.length; }
    if (mama('term') && d.term && d.term.kind && d.term.kind !== 'none') {
      /* ★期日は 支払期限から 自動で 出た 物なら 一緒に 外す★（taiketsu S4＝請求日を 変えると 期日が 動き、
         覚えた 値と 違って 期日だけ A社の まま 残った）。手で 打った 期日は 残す */
      if (mama('due') || String(v.due_ymd || '') === String(DOC.dueDateFrom(v.issue_ymd, d.term) || '')) v.due_ymd = '';
      d.term = { kind: 'none', n: 0 }; out.push('支払期限');
    }
    if (mama('gensen') && d.gensen) { d.gensen = false; out.push('源泉徴収'); }
    /* ★税の 入れ方・端数★（taiketsu S2/S3・指示役の 決め 2026-10-23）
       ・★打った・直した 明細が 残る 時は 戻さない★＝打った 金額の 意味（税込みで 打った 60000）を 変えない。
         そのまま に した事を 言う（kekka.zeiNokoshi）
       ・外す 行しか 無い 時は 会社の 既定に 戻す。★言うのは 当て直しが 終わった 後の 値と 比べて★（aiteWoKaeta）
         ＝ここで「戻した」と 書くと、次の 相手の 前回が 税込みを 入れ直した 時に 字と 中身が 逆に なる */
    kekka.taxMae = v.tax_mode; kekka.roundMae = v.rounding;
    var zei = mama('tax') && v.tax_mode !== s.taxMode, hasu = mama('round') && v.rounding !== s.rounding;
    if (nokoriLines.length && (zei || hasu)) {
      kekka.zeiNokoshi = true;
    } else {
      if (zei) v.tax_mode = s.taxMode;
      if (hasu) v.rounding = s.rounding;
    }
    S.jido = { cur: v, vals: {}, lines: mi, ded: md };
    /* 残した 税・端数は この1通の 物として 覚え直す（次に 選び直した 時も 打った 行が 在れば 残す） */
    if (kekka.zeiNokoshi) jidoOboe(v, ['tax', 'round']);
    return kekka;
  }

  function renderGuess() {
    var v = S.cur;
    /* ★id が 付いても 新しく 作った 下書きなら 当て直す★（相手を 選んで 1.5秒で 自動で しまわれ id が 付く。
       前は その後に 相手を 選び直すと 何も 当てず 前の 相手の 中身が 残った・2026-10-23） */
    if (!v || locked() || (v.id && !jidoNoCur(v)) || S.guessDone) return;
    if (!v.partner_id) return;
    var g = guessFrom(prevOf(v.partner_id));
    S.guess = g;
    if (!g) { S.guessDone = true; return; }   /* 初めての相手＝引き継ぐ物が 無い */
    applyGuess();
  }

  /** ✓ を押した＝前回の中身をこの1通に入れる（明細の中身は入れない＝毎月 違うので） */
  function applyGuess() {
    var g = S.guess, v = S.cur;
    if (!g || !v) return;
    v.data.term = { kind: (g.term && g.term.kind) || 'none', n: (g.term && g.term.n) || 0 };
    /* ★打った 件名・備考は 上書きしない★（自動で 入れた 物は 相手を 変えた時に もう 外してある・2026-10-23） */
    var jido = ['term', 'gensen'];
    if (!String(v.data.subject || '').trim()) { v.data.subject = g.subject; jido.push('subject'); }
    if (!String(v.data.memo || '').trim()) { v.data.memo = g.memo; jido.push('memo'); }
    /* ★打った・直した 明細が 在る 時は 前回の 税の 入れ方・端数を 当てない★（指示役の 決め 2026-10-23）
       ＝打った 金額の 意味（税込みで 打った 60000）を 変えない。当てなかった 事は 知らせで 言う */
    var uttaGyo = Array.isArray(v.lines) && v.lines.some(gyoAru);
    var zeiTome = '', zeiChigau = false;
    if (!uttaGyo) {
      if (g.taxMode) { v.tax_mode = g.taxMode; jido.push('tax'); }
      if (g.rounding) { v.rounding = g.rounding; jido.push('round'); }
    } else {
      var tomeTax = !!(g.taxMode && g.taxMode !== v.tax_mode), tomeRound = !!(g.rounding && g.rounding !== v.rounding);
      if (tomeTax || tomeRound) {
        zeiChigau = true;
        zeiTome = '打った 明細が 在るので、' + [tomeTax ? '金額の入れ方（' + zeiNa(v.tax_mode) + '）' : '',
          tomeRound ? '端数の 扱い（' + marumeNa(v.rounding) + '）' : ''].filter(Boolean).join('と ')
          + ' は 前回（' + [tomeTax ? zeiNa(g.taxMode) : '', tomeRound ? marumeNa(g.rounding) : ''].filter(Boolean).join('・')
          + '）に 合わせず そのままに しました。';
      }
    }
    if (g.templateId) v.template_id = g.templateId;
    /* ★列は 引き継がない★（2026-09-09）
       ＝「はい」を 押していた頃は「前回と 同じ列で」で よかったが、
         ★聞かずに 自動で 入れる★ようにした今 これを やると
         ★設定で 足した 列が 黙って 消える★（見張り seikyu-ui 2-b が 捕まえた）。
       ★列は 設定（会社／取引先）が 唯一の 正★＝代行請求も 会社ごとの 項目構成を 使う。 */
    /* ★「前回と同じ」で源泉を消さない★
       取引先の設定で「源泉徴収の対象」にしてあるのに、前回（設定より古い1通）が
       源泉なしだと、✓ を押した瞬間に源泉が外れる＝★振り込まれる額が黙って変わる★。
       前回で足す事はあっても、★引く事はしない★（消したい時は畳みの中で自分で外す）。 */
    var wantGensen = !!g.gensen || !!(v.data && v.data.gensen) || partnerGensen(v.partner_id);
    v.data.gensen = wantGensen;
    /* ★前回の 明細と 控除を 入れる★（2026-09-09 司さん「記憶してたら 金額変えたりするだけだから 楽」）
       ★まだ 何も 打っていない 時だけ★＝打ち始めていたら 上書きしない（打った字を 消さない）。
       ★名前も 金額も そのまま★＝要らない行は ×で 消す・足すのは ＋・名前は その場で 直せる
         （どれも 前から 出来ていた＝★入れて おくだけ★が 足りなかった）。 */
    var kara = !Array.isArray(v.lines) || v.lines.every(function (l) {
      return !String((l && l.name) || '').trim() && !String((l && l.amount) || '').trim()
        && !String((l && l.price) || '').trim();
    });
    var hikiL = 0, hikiD = 0;
    /* ★相手を 選び直して 前の 相手の 行を 外した 時は、残った（直した）行の 後ろに この相手の 前回を 足す★
       （taiketsu S5＝前は 1行でも 残ると この相手の 明細が 入らなかった）。ふだんは 打ち始めていたら 入れない */
    /* ★止めて 警告★（taiketsu 2026-10-23 止1＝打った 行の 税で 前回の 行を 読むと 足した 行の 金額の 意味が 変わる
       （A社 税込み 50000 → C社 前回 税抜き 5000 を 足すと 合計 51,700 が 47,000）。
       ⇒ 打った 行が 残り、前回と 税の 入れ方（か 端数）が 違う 時は 前回の 明細・控除を 足さず、そう 言う。同じなら 今まで通り 足す */
    var tasu = !!S.oiToki && !zeiChigau;
    /* ★控除は 円の 額＝税の 入れ方に 関わらない★＝税が 違っても 前回の 控除は 今まで通り 足す（taiketsu ⑦ 止1・
       前は 控除まで 黙って 落ち、ご請求金額が 控除の 分 多く なった）。止めて 言うのは 前回の 明細が 在る 時だけ */
    var tasuD = !!S.oiToki;
    if (S.oiToki && zeiChigau && g.lines && g.lines.length) {
      var pNm = ((partnerById(v.partner_id) || {}).data || {}).name || 'この相手';
      zeiTome += pNm + 'の 前回の 明細は 金額の入れ方が 違う（' + (tomeTax ? zeiNa(g.taxMode) : marumeNa(g.rounding)) + '）ので 足していません。';
    }
    var ireL = [], ireD = [];
    if ((kara || tasu) && g.lines && g.lines.length) {
      ireL = g.lines.map(function (l) { return Object.assign(blankLine(), l); });
      v.lines = kara ? ireL : v.lines.filter(gyoAru).concat(ireL);
      hikiL = ireL.length;
    }
    if ((kara || tasuD) && g.deductions && g.deductions.length && (tasuD || !(v.data.deductions || []).length)) {
      ireD = g.deductions.map(function (x) {
        return { name: String((x && x.name) || ''), amount: (x && x.amount) };
      });
      v.data.deductions = (v.data.deductions || []).concat(ireD);
      hikiD = ireD.length;
    }
    S.guessApplied = { subject: !!g.subject && jido.indexOf('subject') >= 0, term: !!(g.term && g.term.kind !== 'none'), gensen: !!g.gensen };
    S.guessDone = true;
    recalcDue();
    jido.push('due');
    jidoOboe(v, jido);
    jidoGyoOboe(v, ireL, ireD);                /* ★この 相手から 入れた 物を 覚える★（相手を 変えたら 外す） */
    fillEdit();
    show($('tag-subject'), !!S.guessApplied.subject);
    show($('tag-term'), !!S.guessApplied.term);
    show($('tag-gensen'), !!S.guessApplied.gensen);
    /* ★何を 引き継いだかを 言う★（2026-09-09 司さん「前回と同じで作りますか？は いらない」
       ＝★聞くのは やめる。言うのは やめない★）。 */
    var hiki = [];
    if (g.term && g.term.kind && g.term.kind !== 'none') hiki.push('支払期限');
    if (g.subject && jido.indexOf('subject') >= 0) hiki.push('件名');
    /* ★紙の様式は 設定が 決める（tplSync）★＝前回と 同じに なった時だけ「引き継いだ」と 言う */
    if (g.templateId && g.templateId === v.template_id) hiki.push('紙の様式');
    if (wantGensen) hiki.push('源泉徴収');
    /* ★税・端数を 会社の 既定と 違う 物に した 時も 言う★（taiketsu 止2＝黙って 税込みに しない） */
    if (jido.indexOf('tax') >= 0 && v.tax_mode !== settings().taxMode) { hiki.push('金額の入れ方（' + zeiNa(v.tax_mode) + '）'); S.zeiItta = true; }
    if (jido.indexOf('round') >= 0 && v.rounding !== settings().rounding) { hiki.push('消費税の 端数の 扱い（' + marumeNa(v.rounding) + '）'); S.zeiItta = true; }
    if (zeiTome) S.zeiItta = true;
    if (hikiL) hiki.push('明細 ' + hikiL + '行');
    if (hikiD) hiki.push('控除 ' + hikiD + '行');
    box('edit-ok', (g.no ? '前回（No.' + g.no + '）と 同じで 用意しました' : '前回と 同じで 用意しました')
      + (hiki.length ? '＝' + hiki.join('・') : '')
      + (hikiL ? '。金額を 確かめてください（要らない行は × で 消せます）。'
        : '。明細を 打てば 出せます（直したい所は「細かく決める」から）。')
      + (zeiTome ? '\n' + zeiTome : ''));
  }

  /* ★いつでも 触れる★（2026-09-09 司さん「代行請求書のように いつでも編集できるように」
       ＋「一覧から 取り消して 入力画面はいると ★何も触れない★」）
     ＝欄を 塞ぐのは やめた（locked() は もう いつも false）。
     ★「発行する」だけは 下書きの時だけ★＝
       番号を 付ける 1回きりの 操作なので、番号が 付いた後に 出すと 二度押しに なる
       （見張り 12-c が 捕まえた）。直した後は「保存」で 上書きする。 */
  function lockInputs() {
    var ro = locked();
    ['e-partner', 'e-issue', 'e-term', 'e-termn', 'e-due', 'e-no', 'e-subject', 'e-memo'].forEach(function (id) {
      var el = $(id); if (el) el.disabled = ro;
    });
    var noEdit = $('b-no-edit'); if (noEdit) noEdit.disabled = ro;
    Array.prototype.forEach.call(document.querySelectorAll('#lines-body input, #lines-body select, #lines-body button'), function (b) { b.disabled = ro; });
    var add = $('b-addline'); if (add) add.disabled = ro;
    ['e-taxmode', 'e-lead'].forEach(function (id) { var el = $(id); if (el) el.disabled = ro; });
    renderDeductions();

    var v = S.cur || {};
    // ★押せない物は出さない（説明で補わない）★
    /* ★番号を 付ける 前だけ★＝発行済み・取り消し済みに「発行する」は 出さない */
    var mada = DOC.statusOf(v) === 'draft';
    show($('b-issue'), mada);
    /* ★12-21 SLIM-A★ 発行済み・取り消し済み＝［印刷 / 送る］［保存］／下書き＝［発行する］［保存］
       （取り消し済みも 直せる＝司さん 09-09「取り消して入力画面はいると何も触れない」→ いつでも 直せる・itsudemo-naoseru ③） */
    var stOk = DOC.statusOf(v);
    show($('b-e-okuru'), !!v.id && (stOk === 'issued' || stOk === 'void'));
    show($('b-save'), true);
    setText('b-save', '保存');
    show($('more-box'), true);
    if (mada) drawIssueButton();

    /* ★出した見積の主役の操作＝「請求書を作る」★（発行するが消えた後のここが次の一手）
       ★存在しない時は出さない／在るのに塞がっている時は灰色＋理由をボタンの中★ */
    var toinv = $('b-toinv');
    if (toinv) {
      var isIssuedQuote = (v.doc_type === 'quote' && v.status === 'issued');
      show(toinv, isIssuedQuote);
      if (isIssuedQuote) drawToInvButton();
    }
    // ★どこから来た紙か（見積 → 請求 のつながり）を出す
    drawFromQuote();

    /* ★複製・取り消す・削除は 入力に 出さない★（12-21 SLIM-BC 司さん「一覧から消せるようにしろや」＝一覧の カードに 在る） */
    /* ★12-21 SLIM-A 司さん「他にできることとか隠す必要あるか」＝畳み（ほかに 出来る事）・中身を見る は 消した。紙は 入力の 下（広い 画面は 右）に その場で 映る */

    var why = '';
    /* ★ここも 種類から★（見積書なのに「この請求書は…」と 出ていた・2026-09-08 実測） */
    var lb2 = DOC.docLabel(v.doc_type || S.docType || 'invoice');
    if (ro && v.status === 'issued') why = 'この' + lb2 + 'は発行済みです。取り消すのは「一覧」の［取り消す］からです。';
    else if (ro && v.status === 'void') why = 'この' + lb2 + 'は取り消し済みです。新しく作り直してください。';
    setText('act-why', why);
  }

  /* ═══ ★差し引く（控除）★ ═══
     ★引き算は2種類。混ぜると消費税がズレる★（実物の式で確かめた）
       値引き行（明細の中）… 課税の対象が減る＝税額も減る（seikyu-tax.js が数える）
       控除（ここ）        … ★税込の合計から引く＝税額は動かない★
     決まりは seikyu-doc.js が唯一の正。ここは画面の配線だけ。
     置き場所は data の自由枠＝★棚は増やさない★ */
  function deductions() {
    var v = S.cur; if (!v) return [];
    if (!v.data) v.data = {};
    if (!Array.isArray(v.data.deductions)) v.data.deductions = [];
    return v.data.deductions;
  }
  function renderDeductions() {
    var host = $('ded-list'); if (!host) return;
    var v = S.cur;
    var ro = locked();
    var list = deductions();
    /* ★控除の 箱は 控除を 出す様式の 時だけ 出す★（司さん 2026-09-05
         「今 控除ないやつ 選んどんのに 控除があるし」）
       ・すでに 1行でも 入っていれば ★どの様式でも 出す★（入れた物を 隠して 迷子にしない）
       ・様式が 控除の紙（項目と金額だけ＋控除）なら 出す
       ★紙の 決まりは 1行も 触っていない★＝控除の行が 在れば 紙には 刷られる。 */
    var dedTpl = !!v && TPL.usesDeduction(v.template_id || settings().template);
    show($('ded-card'), !!v && (list.length > 0 || (!ro && dedTpl)));
    show($('b-ded-add'), !ro);
    /* ★記入ガイドは薄く・先に読ませない★
       行が0本の時は1行だけ。詳しい話は ★足した後★（その時に要る言葉だけ出す）。 */
    setText('ded-why', dedWhyText());
    if (!list.length) {
      host.innerHTML = '<p class="hint">控除はありません。</p>';
    } else {
      host.innerHTML = list.map(function (d, i) {
        return '<div class="ded-row">'
          + '<input class="finput ded-n" data-dn="' + i + '" type="text" placeholder="例：弁当代" value="' + esc(d.name || '') + '"' + (ro ? ' disabled' : '') + '>'
          + '<input class="finput num ded-a" data-da="' + i + '" type="text" inputmode="numeric" placeholder="0" value="' + esc(d.amount === undefined || d.amount === null ? '' : d.amount) + '"' + (ro ? ' disabled' : '') + '>'
          + (ro ? '' : '<button class="l-del" type="button" data-dd="' + i + '" aria-label="この行を消す">×</button>')
          + '</div>';
      }).join('');
      Array.prototype.forEach.call(host.querySelectorAll('[data-dn]'), function (el) {
        el.oninput = function () { deductions()[+el.getAttribute('data-dn')].name = el.value; S.dirty = true; jidoYoyaku(); recalc(); };
      });
      Array.prototype.forEach.call(host.querySelectorAll('[data-da]'), function (el) {
        el.oninput = function () { deductions()[+el.getAttribute('data-da')].amount = el.value; S.dirty = true; jidoYoyaku(); recalc(); };
      });
      Array.prototype.forEach.call(host.querySelectorAll('[data-dd]'), function (b) {
        b.onclick = function () { deductions().splice(+b.getAttribute('data-dd'), 1); S.dirty = true; renderDeductions(); recalc(); };
      });
    }
    drawDedErr();
  }
  /* ★赤い印だけを塗り直す★（行を作り直さない＝打っている途中で欄が飛ばない）
     ★古い文を残さない★＝名前や金額を打った瞬間に赤が消える。
     （2026-08-15 実測：足した直後の「名前がありません」が、埋めても残ったままだった＝
       同じ状態を2か所で別々に出していた） */
  /* ふだんの説明（行が0本の時は出さない＝先に読ませない） */
  function dedWhyText() {
    return deductions().length
      ? '税込の合計から引きます（消費税は動きません）。値引き（税も一緒に減る物）は 明細にマイナスの行で。'
      : '';
  }
  function drawDedErr() {
    if (!$('ded-err')) return;
    var chk = DOC.validateDeductions(S.cur || {});
    box('ded-err', chk.ok ? '' : chk.errors.join('\n'));
    drawDedOver();
  }
  /* ★端（差し引く額が合計を超える）★
     ★止めない★＝前に多く貰っている分の返金など、本当にマイナスになる月がある。
     ただし ★黙って マイナスの請求書を出さない★＝画面で1回 言う。
     （2026-08-15 実測：控除 11,340 ／ 合計 10,450 で 紙に「¥-890」と刷れた） */
  function drawDedOver() {
    if (!$('ded-why')) return;
    var t = lastTax;
    var d = currentDeduct();
    var base = (t && t.ok) ? Number(t.grandTotal) : null;
    /* ★出しっぱなしにしない★＝金額を下げたら すぐ ふだんの説明に戻す
       （同じ状態を2か所で別々に出すと「直したのに赤が残る」になる） */
    /* ★ふだんの説明は薄く・注意は目に入る色★（皮の .warn を借りる＝色を新しく作らない） */
    var el = $('ded-why');
    if (base === null || d === null || d <= base) {
      el.className = 'hint';
      setText('ded-why', dedWhyText());
      return;
    }
    el.className = 'warn';
    setText('ded-why', '控除の額（' + yen(d) + ' 円）が 合計（' + yen(base)
      + ' 円）より大きいので、請求額は マイナス ' + yen(d - base)
      + ' 円になります。このまま出せますが、多く貰っている分の返金でなければ 金額を確かめてください。');
  }
  /** 控除の合計。★読めない行が1つでもあれば null（0にしない）★ */
  function currentDeduct() {
    var v = S.cur; if (!v) return null;
    var list = deductions();
    if (!list.length) return 0;
    var t = 0;
    for (var i = 0; i < list.length; i++) {
      var n = DOC.receiptAmountOf(list[i].amount);
      if (n === null) return null;      // ★読めない＝0にしない（引き忘れた紙を出さない）
      t += n;
    }
    return t;
  }

  /* ═══ ★見積 → 請求 のつながり★ ═══
     見積で決めた物を、請求で もう一度 打たせない（引き継ぎの中身は seikyu-doc.js が唯一の正）。
     ★どこから来た紙かを画面に出す★＝あとから見て辿れるようにする。 */
  function quoteById(id) {
    for (var i = 0; i < S.quotes.length; i++) if (S.quotes[i].id === id) return S.quotes[i];
    return null;
  }
  function drawFromQuote() {
    var v = S.cur, el = $('from-quote');
    if (!el) return;
    var qid = (v && v.quote_from) || '';
    if (!qid) { show(el, false); return; }
    var q = quoteById(qid);
    // ★見積が見つからなくても「無い」で済ませない（元が消えた事も言う）★
    setText('from-quote', 'この' + DOC.docLabel('invoice') + 'は '
      + DOC.docLabel('quote') + ' ' + (q ? ('No.　' + (q.no || '（未採番）')) : '（元の見積が見つかりません）')
      + ' から作りました。');
    show(el, true);
  }

  /** 「この見積から請求書を作る」が押せない理由（★理由はボタンの中★） */
  function toInvBlockReason() {
    var v = S.cur;
    if (!v || v.doc_type !== 'quote') return 'この紙は見積ではありません';
    if (v.status !== 'issued') return '見積を発行してから作れます';
    var made = null;
    for (var i = 0; i < S.invoices.length; i++) if (S.invoices[i].quote_from === v.id) made = S.invoices[i];
    // ★同じ見積から2通目を作るのは止めない（作り直しは在る）が、在る事は言う★
    if (made) return null;
    return null;
  }
  function drawToInvButton() {
    var b = $('b-toinv'); if (!b) return;
    var why = toInvBlockReason();
    b.disabled = !!why;
    b.textContent = why ? ('この見積から請求書を作る（' + why + '）') : 'この見積から請求書を作る';
    b.title = why || '';
  }

  /** ★印（colsTpl）の 無い 写した 列に 付ける 印★（toInvoice・duplicateCur の 2か所）
   *  前は 元の紙の ★今の★ 様式を 当てたので、様式を 選び直した 紙の 古い列（備考つき）が「備考なし」の 請求書・複製に 出た。
   *  ・出した紙 … 10-23 より前の 発行では 写しの列＝その時の data.cols（taiketsu 10-31 止1＝捨てると 手で 足した 列が 消える）
   *               ⇒ ★写しの 様式★を 印に する＝選び直して いなければ 同じ 列・選び直した 紙は 印が 合わず colsOf ① が 使わない
   *               写しに 様式の 無い 古い 紙は 今まで通り その紙の 様式
   *  ・下書き … 印の 無い 列は colsOf ① が 使っていない＝null（呼ぶ側が 捨てる）＝紙と 同じ 列で 出る */
  function utsushiShirushi(src) {
    if (!src || !src.status || src.status === 'draft') return null;
    return (src.snapshot && src.snapshot.templateId) || src.template_id || null;
  }

  /** ★写した 1通（S.cur）を その場で 入力に 出す★（toInvoice・duplicateCur の 2か所・2026-12-22 本番前 taiketsu 止1）
   *  前は 一覧の 返事を 待ってから 描いて 移った＝待つ 間に 別の カードを 押すと、★別の 発行済みの 1通が「写した物」として 出て★
   *  打った 字が その 発行済みに 保存された。⇒ 先に 出す。番号と 一覧は 後から 着く（着いた 時に 別の 1通なら 触らない） */
  function utsushitaWoDasu(shirase) {
    var d = S.cur;
    fillEdit();
    goScreen('scr-edit');
    box('edit-ok', shirase);
    return Promise.all([loadList(), autoNumber()]).then(function () {
      if (S.cur !== d || S.gamen !== d) return;
      /* 一覧から 数える 物を 描き直す。★欄に 指が 在る 間は 合計だけ★（描き直すと 打っている 欄が 入れ替わる） */
      var a = global.document.activeElement, e = $('scr-edit');
      if (a && e && e.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) recalc(); else fillEdit();
    });
  }

  /** 見積 → 請求（★品目・数量・単価・税区分・件名・備考・源泉・列をそのまま持っていく★） */
  function toInvoice() {
    var q = S.cur;
    var why = toInvBlockReason();
    if (why) { box('edit-err', why); return Promise.resolve(); }
    maeWoShimau();
    var draft = DOC.convertQuoteToInvoice(q);
    draft.issue_ymd = todayYmd();
    S.docType = 'invoice';
    drawKind();
    S.cur = Object.assign(blankInvoice({ docType: 'invoice' }), draft);
    S.cur.data = Object.assign({}, draft.data || {});
    /* ★見積の列は 見積の様式の 為の物★（様式が 同じなら そのまま 持っていく＝印は convertQuoteToInvoice が 写す）。
       印の 無い 列（10-23 より前）は utsushiShirushi で 印を 決める */
    if (S.cur.data.cols && !S.cur.data.colsTpl) {
      var shq = utsushiShirushi(q);
      if (shq) S.cur.data.colsTpl = shq; else delete S.cur.data.cols;
    }
    S.guessDone = true;              // ★見積から当てたので「前回と同じで作りますか？」は出さない
    S.dirty = true;
    return utsushitaWoDasu(DOC.docLabel('quote') + ' ' + (q.no || '') + ' の中身をそのまま写しました。'
      + '請求日と番号は新しく取り直しています。中身を確かめて「発行する」を押してください。');
  }

  /** ★この紙と同じ物を もう1通★（写す物・写さない物の決まりは seikyu-doc.duplicateDoc が唯一の正）
   *  ★入金は 付いてこない★（元の紙の物＝付けたら 二重に数える）。 */
  function duplicateCur() {
    var src = S.cur;
    if (!src || !src.id || !(src.lines || []).length) {
      box('edit-err', 'この紙には 写す中身がありません。'); return Promise.resolve();
    }
    maeWoShimau();
    var from = src.no || '';
    var draft = DOC.duplicateDoc(src);
    draft.issue_ymd = todayYmd();
    S.docType = draft.doc_type;
    drawKind();
    S.cur = Object.assign(blankInvoice({ docType: draft.doc_type }), draft);
    S.cur.data = Object.assign({}, draft.data || {});
    /* ★写した列は 元の紙の 様式の 為の物★（様式が 同じなら 同じ列で 出る＝印は duplicateDoc が data ごと 写す）。
       印の 無い 列は utsushiShirushi で 印を 決める（toInvoice と 同じ） */
    if (S.cur.data.cols && !S.cur.data.colsTpl) {
      var shd = utsushiShirushi(src);
      if (shd) S.cur.data.colsTpl = shd; else delete S.cur.data.cols;
    }
    S.guessDone = true;               // 中身は もう写してある＝「前回と同じで作りますか」は出さない
    S.dirty = true;
    return utsushitaWoDasu((from ? from + ' ' : '') + 'の中身を そのまま写しました。'
      + '番号と請求日は 新しく取り直しています。'
      + '入金は 写していません（元の紙のままです）。'
      + '中身を直してから「発行する」を押してください。');
  }

  /* ═══ ★請求 → 領収（入金1行から出す紙）★ ═══
     ★棚を増やさない★＝①で作った pay_receipts の1行が、そのまま1枚の領収書になる。
     ★番号は請求番号＋枝番。消した入金も席を占める★（同じ番号の紙を2枚 外に出さない）。 */
  /** その請求に付いた入金の全部（★消した物も含む★＝枝番のため） */
  function receiptsAllOf(id) {
    if (S.receipts === null) return null;
    return S.receipts.filter(function (r) { return r.invoice_id === id; });
  }
  function receiptById(id) {
    if (S.receipts === null) return null;
    for (var i = 0; i < S.receipts.length; i++) if (S.receipts[i].id === id) return S.receipts[i];
    return null;
  }
  /** 領収書の紙の材料。作れない時は null（理由は box に出す） */
  function receiptPaperInput(rcId) {
    var v = S.cur, rc = receiptById(rcId);
    if (!rc) { box('pay-err', 'この入金が見つかりません。「読み直す」を押してください。'); return null; }
    var chk = DOC.canReceipt(rc, v);
    if (!chk.ok) { box('pay-err', chk.reason); return null; }
    var all = receiptsAllOf(v.id) || [];
    var no = DOC.receiptNoOf(v.no, DOC.receiptBranchOf(all, rc.id));
    var pi = paperInput();
    if (!pi) return null;
    /* ★消費税額を区分して書けるのは「請求の全額を受け取った時」だけ★
       一部だけの紙で按分すると、★紙に嘘の消費税額が載る★（国税庁 No.7124 は
       「区分して記載されている」時の扱いなので、書けない物を書かない）。 */
    /* ★「全額」は 相手が 実際に 払う 額（gakuOf＝源泉の 後）で 判じる★（司さん 10-24「法律的に最適解で」）
       ＝源泉の ある 1通は 源泉を 引いた 額が 振り込まれる（源泉は 払う側が 国へ 納める・所得税法 204条・212条）。
         前は 源泉の 前の 額と 比べていたので、全部 受け取っても「全額」に ならなかった。源泉の 無い 1通は 今までと 同じ。 */
    /* ★2026-10-24 その 紙の ご請求金額（刷った 繰越 込み・源泉と 控除の 後＝相手が その 紙で 払うべき 額）と 比べる★
       ＝繰越を 含む 紙（66,000）に 66,000 払われたら 全額。kurikoshi＝その 紙に 刷った 前回からの 繰越 */
    var total = kamiGakuOf(v) || 0;
    var kurikoshi = (kamiGakuOf(v) || 0) - (gakuOf(v) || 0);
    var taxTotal = (v.totals && Number(v.totals.taxTotal)) || 0;
    /* ★2つの 判定を 分ける★（taiketsu 10-24 止1）
       zengaku … 払う 額を 全部 受け取ったか ＝★源泉の 注記は これだけで 決める★
       whole   … その上で 消費税額を 区分して 書けるか（消費税 0 の 免税の 相手は 書く 物が 無い）
       前は 2つを 1つに していたので、免税の 相手で 全部 受け取っても「源泉徴収税額 X円 差引」が 出なかった。 */
    var zengaku = (total > 0 && Number(rc.amount) === total);
    var whole = (zengaku && taxTotal > 0);
    var gen = (pi.gensen && pi.gensen.on) ? Number(pi.gensen.amount) || 0 : 0;
    return Object.assign({}, pi, {
      docKind: 'receipt',
      receipt: {
        no: no, ymd: rc.ymd, amount: Number(rc.amount), method: rc.method || '',
        note: (v.data && v.data.subject) || '',
        taxTotal: taxTotal, taxSeparate: whole,
        /* ★全額の 時は 差し引いた 源泉を 添える★（紙の 言葉は 請求書と 同じ「源泉徴収税額」） */
        gensen: zengaku ? gen : 0,
        /* ★全額の 時は 前回からの 繰越を 分けて 書く★＝消費税額は この 紙の 今回の 1通分だけ（前の 月の 分は 前の 月の 紙に 書いてある） */
        kurikoshi: whole ? kurikoshi : 0,
      },
    });
  }
  /** ★領収書を 自作PDFで★（紙は 今の紙のまま／落とし口は 1本／出せない時は 黙らない） */
  function doReceiptPdf(rcId, name, how) {
    /* ★止めた理由は receiptPaperInput が もう出している★＝ここで上書きしない
       （2か所で言うと 後の方の 当たりさわりのない字が 本当の理由を 消す） */
    var pi = receiptPaperInput(rcId);
    if (!pi) return;
    var PDF = global.SeikyuPdf;
    if (!PDF) { box('pay-err', 'PDFを作る部品が読めていません。画面を開き直してください。'); return; }
    var built = PAPER.build(Object.assign({}, pi, { title: name }));
    var open = (how === 'open');
    /* ★作っている間の 2度押しで 2枚 作らない★（2026-11-19）＝請求書PDF（pdfDase）と 同じ 鍵を 使う。
       鍵は PAPER.build の 後で 取る（前だと PAPER.build が 投げた時に 鍵が 残り、全部の PDF が 断られる・taiketsu 止1） */
    if (!pdfChuHajime()) { box('pay-ok', 'PDFを作っています…（出来るまで 少し 待ってください）'); return; }
    pdfHajimeJi('pay-ok', '領収書のPDFを作っています…（字を紙に埋め込むので 少し待ちます）');
    PDF.build(built.html, { base: '../' }).then(function (bytes) {
      var miss = PDF.lastMissing ? PDF.lastMissing() : [];
      return (open ? OUT.pdfOpen(bytes, name, shareTextFor(pi, '領収書')) : OUT.pdfSave(bytes, name, shareTextFor(pi, '領収書'))).then(function (r) {
        kyouyuNoAto(r);   /* ★12-21 SLIM-A 共有から 戻った 直後の 名前の 窓を 止める★ */
        box('pay-ok', (open
          /* ★請求書と 同じ 知らせ（akeJi）★＝スマホは 窓を 開かず 保存（saved）に なった（2026-11-09）ので、
             保存しただけで「別の窓で 開きました」と 言わない（taiketsu 11-09 叩き直しの 止1） */
          ? (shareMsg(r, '領収書 ' + pi.receipt.no + ' のPDF') || akeJi(r, '領収書 ' + pi.receipt.no + ' のPDF'))
          : (shareMsg(r, '領収書 ' + pi.receipt.no + ' のPDF') || '領収書 ' + pi.receipt.no + ' のPDFを作りました。'))
          + (miss.length ? 'この字は 字体に無いので 〓 で出しました：' + miss.join('') : ''));
      });
    }).catch(function (e) {
      pdfDameJi('pay-ok', 'pay-err', e, '領収書のPDF');
    }).then(pdfChuOwari, pdfChuOwari);
  }

  function receiptFileName(rcId) {
    var v = S.cur, rc = receiptById(rcId);
    if (!rc) return null;
    var pi = paperInput();
    return NAME.suggest({
      docType: 'receipt', issueYmd: rc.ymd,
      partnerName: (pi && pi.partner && pi.partner.name) || '',
      grandTotal: Number(rc.amount), ext: 'pdf',
    });
  }
  /* ★2026-09-10 領収書も ブラウザの 印刷を やめた★
     ＝請求書だけ 直すと ★領収書の 紙にだけ URL が 残る★（作る道が 2本 在る時は 両方 直す）。 */
  function doReceipt(rcId, name) {
    var pi = receiptPaperInput(rcId);
    if (!pi) return;
    var built = PAPER.build(Object.assign({}, pi, { title: name }));
    pdfDase(built.html, name, 'open', '領収書', 'pay-ok', 'pay-err', shareTextFor(pi, '領収書'));
  }

  /* ═══ ★入金（1回＝1行。上書きしない）★ ═══
     ・決まり（0円・日付・桁）は seikyu-doc.validateReceipt が唯一の正
     ・数え方（合計・残り・過入金）は seikyu-doc.paymentStateOf が唯一の正
       ＝ここでは1つも数え直さない（2か所で数えると必ずどこかで食い違う）
     ・★取れなかったを0にしない★ … S.receipts === null は「未確認」。0円と書き分ける
     ・★記録しても、すでに出した紙は変わらない★
       紙に出る繰越は発行時に写し（snapshot.carry）へ固まっている。ここは次に出す紙に効く。 */

  /** この1通に付いている入金（新しく足した順ではなく日付順）。★読めていない時は null★ */
  function receiptsOf(id) {
    if (S.receipts === null) return null;
    return S.receipts.filter(function (r) {
      return !r.deleted_at && r.invoice_id === id;
    }).sort(function (a, b) {
      if ((a.ymd || '') !== (b.ymd || '')) return (a.ymd || '') < (b.ymd || '') ? -1 : 1;
      return String(a.id) < String(b.id) ? -1 : 1;      // 同じ日は id で並びを固定する
    });
  }

  /* ★「入金を記録」が押せない理由★
     入金カードの主役の操作なので ★隠さず、灰色にして理由をボタンの中★（発行するボタンと同じ流儀）。
     理由の言葉は DOC.validateReceipt が持つ物をそのまま使う＝押す前と押した後で別々に書かない。 */
  function payBlockReason() {
    var v = S.cur;
    if (!v || !v.id) return '先に発行してください';
    if (v.status === 'void') return '取り消した請求書には記録できません';
    if (v.status !== 'issued') return '発行してから記録できます';
    if (S.payYomi[v.id]) return '入金の一覧を 読み直しています';
    var chk = DOC.validateReceipt({
      ymd: $('pay-ymd').value, amount: $('pay-amt').value,
      method: $('pay-method').value, memo: $('pay-memo').value,
    });
    return chk.ok ? null : (chk.errors[0] || '記録できません');
  }
  function drawPayButton() {
    drawPayMachi();
    var b = $('b-pay-add'); if (!b) return;
    var why = payBlockReason();
    b.disabled = !!why;
    /* ★訳は 決めた所で 2行目へ★（280px で 割れ方が 読めなかった・12-08 MIKIRE-ALL）。字は 今までと 同じ */
    b.textContent = '入金を記録';
    if (why) { var ku = document.createElement('span'); ku.className = 'kugiri'; ku.textContent = '（' + why + '）'; b.appendChild(ku); }
    b.title = why || '';
  }

  /** 打ち込む欄を初期に戻す（日付は今日・方法は前回と同じ・金額と備考は空） */
  function resetPayForm(keepMethod) {
    var m = $('pay-method');
    if (m && (!m.options.length || !keepMethod)) {
      fillSelect(m, DOC.PAY_METHODS.map(function (k) { return { v: k, t: k }; }), keepMethod || DOC.PAY_METHODS[0]);
    }
    if ($('pay-ymd')) $('pay-ymd').value = todayYmd();
    if ($('pay-amt')) $('pay-amt').value = '';
    if ($('pay-memo')) $('pay-memo').value = '';
    box('pay-err', ''); box('pay-ok', '');
  }

  function renderPay() {
    var card = $('pay-card'); if (!card) return;
    var v = S.cur;
    /* 下書きには「請求」がまだ無いので、この箱ごと出さない
       （押せない操作を灰色で並べるより、その状態に存在しない物は出さない） */
    var on = !!(v && v.id && v.status !== 'draft');
    show(card, on);
    if (!on) return;

    /* ★2026-10-24 帳簿 1つ（choubo）から 出す★＝上の 合計も 下の 行も 同じ 数（止4）
       この 1通の 額（gakuOf）・この 1通に 充てた 入金（どの 入金から 何円）・残り。 */
    var st = payStateOf(v);
    var tsuki = function (inv) { var d = String((inv && inv.issue_ymd) || ''); return /^\d{4}-\d{2}/.test(d) ? (d.slice(0, 4) + '年' + Number(d.slice(5, 7)) + '月') : ''; };
    var rows = '<div class="tot-r"><span class="tot-l">請求額（この1通）</span><span class="tot-v">' + yen(st.total) + ' 円</span></div>';
    if (st.paid === null) {
      // ★読めなかった＝0円と書かない★
      rows += '<div class="tot-r"><span class="tot-l">この1通に充てた入金</span><span class="tot-v">（未確認）</span></div>'
        + '<div class="tot-r tot-g"><span class="tot-l">残り</span><span class="tot-v">（未確認）</span></div>'
        + (st.voidWarn ? '<p class="hint err">' + esc(VOIDWARN) + '</p>' : '');   /* ★止めた 訳を 返金を 直す 場所で 言う★ */
      /* ★返事が 決まらない 入金の 訳★（件6）。この 1通の 足す 側は 下の 札（pay-machi）が 言うので 省く */
      var hokaMs = (st.machi || []).filter(function (m) { return m.kesu || m.inv.id !== v.id; });
      if (hokaMs.length) rows += '<p class="hint err">' + esc(machiJi(hokaMs)).replace(/\n/g, '<br>') + '</p>';
    } else {
      rows += '<div class="tot-r"><span class="tot-l">この1通に充てた入金</span><span class="tot-v">'
        + yen(st.paid) + ' 円' + (st.count ? '（' + st.count + '回）' : '') + '</span></div>';
      /* ★どの 入金から 何円★（別の 紙に 記録した 入金から 充てた 時は その 紙も 言う） */
      (st.alloc || []).forEach(function (a) {
        var on = choubo().invById[a.rc.invoice_id];
        rows += '<div class="hint pay-ate">' + esc(a.rc.ymd || '日付なし') + ' の入金から '
          + (a.amount < 0 ? '− ' : '') + yen(Math.abs(a.amount)) + ' 円'
          + (on && on.id !== v.id ? '（' + esc(tsuki(on)) + 'の紙 ' + esc(on.no || '') + ' に記録した入金）' : '') + '</div>';
      });
      if (st.credit) {
        rows += '<div class="tot-r"><span class="tot-l">' + (st.credit > 0 ? 'マイナスの請求書で差し引いた額' : 'ほかの請求書から差し引いた額')
          + '</span><span class="tot-v">' + yen(Math.abs(st.credit)) + ' 円</span></div>';
      }
      rows += st.remain < 0
        ? '<div class="tot-r tot-g"><span class="tot-l">過入金</span><span class="tot-v">' + yen(-st.remain) + ' 円</span></div>'
        : '<div class="tot-r tot-g"><span class="tot-l">残り</span><span class="tot-v">' + yen(st.remain) + ' 円</span></div>';
    }
    $('pay-sum').innerHTML = rows;

    var list = receiptsOf(v.id);
    var host = $('pay-list');
    if (list === null) {
      host.innerHTML = '<p class="hint">入金の記録が読めませんでした（＝0件ではありません）。'
        + '一覧の「読み直す」を押すと、もう一度 取りにいきます。</p>';
    } else if (!list.length) {
      host.innerHTML = '<p class="hint">まだ入金の記録がありません。下の欄から1回ぶんずつ足します（'
        + '分けて払われた時は、そのぶん行が増えます）。</p>';
    } else {
      var cb = choubo();
      host.innerHTML = list.map(function (r) {
        var neg = Number(r.amount) < 0;
        /* ★倉庫の 記録 そのもの★の 行。帳簿で 別の 紙へ 充てた 分が あれば 添える（止4） */
        var hoka = ((cb.byRc && cb.byRc[r.id]) || []).filter(function (x) { return x.inv.id !== v.id && x.amount; });
        var soe = hoka.map(function (x) {
          return 'この入金のうち ' + yen(Math.abs(x.amount)) + ' 円を ' + tsuki(x.inv) + 'の紙（' + (x.inv.no || '番号なし') + '）'
            + (x.amount < 0 ? 'から戻しました' : 'へ充てました');
        }).join('／');
        return '<div class="pay-row"><span class="pay-main">'
          + '<span class="pay-l1">'
          + '<span class="pay-d">' + esc(r.ymd || '日付なし') + '</span>'
          + '<span class="pay-v">' + (neg ? '− ' : '') + yen(Math.abs(Number(r.amount) || 0)) + ' 円</span>'
          + (r.method ? '<span class="pay-w">' + esc(r.method) + '</span>' : '')
          + (neg ? '<span class="pay-w">返金</span>' : '')
          + '</span>'
          + (r.memo ? '<span class="pay-memo">' + esc(r.memo) + '</span>' : '')
          + (soe ? '<span class="pay-memo pay-ate-r">' + esc(soe) + '</span>' : '')
          + '</span>'
          /* ★この1回ぶんの領収書★（棚は増やさない＝この行がそのまま1枚になる）
             返金の行には出さない（受け取っていない物の領収書を作らせない）。 */
          + (neg ? '' : '<button class="mini" type="button" data-rcp="' + esc(r.id) + '">領収書</button>')
          /* ★領収書も 自作PDFで 出せる★（司さん 2026-08-30）
             ＝印刷だけだと ★iPhoneで 紙の下に URLと日付が 付く★ */
          + (neg ? '' : '<button class="mini" type="button" data-rcpdf="' + esc(r.id) + '">領収書PDF</button>')
          /* ★送る★＝PDFを その場で開く → iPhoneの共有ボタンから メールに乗る（代行と同じ道） */
          + (neg ? '' : '<button class="mini" type="button" data-rcsend="' + esc(r.id) + '">送る</button>')
          + '<button class="l-del" type="button" data-rc="' + esc(r.id) + '"' + (S.keshiMachi[r.id] ? ' disabled' : '') + ' aria-label="この入金の記録を消す">×</button>'
          + '</div>';
      }).join('');
      Array.prototype.forEach.call(host.querySelectorAll('[data-rc]'), function (b) {
        b.onclick = function () { return removeReceipt(b.getAttribute('data-rc')); };
      });
      /* ★領収書を 自作PDFで★（落とす＝data-rcpdf ／ 開いて送る＝data-rcsend）
         名前を先に決めさせるのは 下と同じ。中身は 同じ1本（doReceiptPdf）。 */
      Array.prototype.forEach.call(host.querySelectorAll('[data-rcsend]'), function (b) {
        b.onclick = function () {
          var id = b.getAttribute('data-rcsend');
          var chk = DOC.canReceipt(receiptById(id), S.cur);
          if (!chk.ok) { box('pay-err', chk.reason); return; }
          var n = receiptFileName(id);
          if (!n) { box('pay-err', '中身がまだ整っていないので、領収書が出せません。'); return; }
          askNameWith(n, 'pdf', function (name) { doReceiptPdf(id, name, 'open'); });
        };
      });
      Array.prototype.forEach.call(host.querySelectorAll('[data-rcpdf]'), function (b) {
        b.onclick = function () {
          var id = b.getAttribute('data-rcpdf');
          var chk = DOC.canReceipt(receiptById(id), S.cur);
          if (!chk.ok) { box('pay-err', chk.reason); return; }
          var n = receiptFileName(id);
          if (!n) { box('pay-err', '中身がまだ整っていないので、領収書が出せません。'); return; }
          askNameWith(n, 'pdf', function (name) { doReceiptPdf(id, name); });
        };
      });
      /* ★落とす前に「中身から作った名前」を出して直させる★（うちの決まり・全アプリ共通） */
      Array.prototype.forEach.call(host.querySelectorAll('[data-rcp]'), function (b) {
        b.onclick = function () {
          var id = b.getAttribute('data-rcp');
          var chk = DOC.canReceipt(receiptById(id), S.cur);
          if (!chk.ok) { box('pay-err', chk.reason); return; }
          var n = receiptFileName(id);
          if (!n) { box('pay-err', '中身がまだ整っていないので、領収書が出せません。'); return; }
          askNameWith(n, 'pdf', function (name) { doReceipt(id, name); });
        };
      });
    }

    /* ★金額を打たずに入れる近道★（代行請求の「全額／残額／半額」から採った）。
       ただし ★残りが読めていない時は出さない★＝当てずっぽうの金額を入れさせない。 */
    var q = $('pay-quick');
    var qh = '';
    if (st.paid !== null && st.remain > 0) {
      qh += '<button class="mini" type="button" data-fill="' + st.remain + '">残り全部（' + yen(st.remain) + '）</button>';
      var half = Math.floor(st.remain / 2);
      if (half > 0 && half !== st.remain) qh += '<button class="mini" type="button" data-fill="' + half + '">半分（' + yen(half) + '）</button>';
    }
    q.innerHTML = qh;
    Array.prototype.forEach.call(q.querySelectorAll('[data-fill]'), function (b) {
      b.onclick = function () { $('pay-amt').value = b.getAttribute('data-fill'); drawPayButton(); };
    });

    setText('pay-why', v.status === 'void'
      ? 'この請求書は取り消し済みです。入金は記録できません（すでに記録した分はそのまま残ります）。'
      : '記録しても、すでに出した紙は変わりません（紙の繰越は発行した時の入金で固まっています）。'
        + 'ここに足した分は、次にこの取引先へ出す請求書の「前回の残り」に効きます。');
    drawPayButton();
  }

  /* ═══ ★入金の 2度押し・押し直しで 2行に しない★（2026-12-22 件2）═══
     芯：★入ったか 分からない 間は、同じ id・同じ 中身でしか 送れない★。「一覧に 無い」を「入って いない」の 証拠に しない
         （前は 返事だけ 落ちた 時に「記録できませんでした」と 言い、もう一度 押すと 2行に なって 残りが 少なく 出た）。
     控え S.payMachi[請求書id]＝{ id, inv, rc(送った 中身), aite, dare, jotai, kai, fumeiAtta, wake }・請求書ごとに 1つ
       jotai … 'okuri' 送り中／'fumei' 入ったか 分からない／'kotowari' 断られた（入って いない）
     ★描く 物は 毎回 控えだけを 見る★（欄の 値には 触らない・欄を 灰色に しない）。 */
  var PAY_KIGEN = 15000;           // 返事を 待つ 長さ（これを 過ぎたら「分からない」）
  function payGakuJi(rc) {
    var a = DOC.receiptAmountOf(rc.amount);
    return rc.ymd + '・' + yen(Math.abs(a)) + ' 円';
  }
  function payNani(rc) { return DOC.receiptAmountOf(rc.amount) < 0 ? '返金' : '入金'; }
  function payWake(p) { return p.wake ? '（訳：' + p.wake + '）' : ''; }
  function payKotowariJi(p) { return payGakuJi(p.rc) + ' は 記録できませんでした（' + p.wake + '）'; }
  /** 入金の かぶせの 札と 欄（renderPay・drawPayButton から 毎回） */
  function drawPayMachi() {
    var fuda = $('pay-machi'); if (!fuda) return;
    var p = S.cur && S.cur.id && S.payMachi[S.cur.id];
    var tomari = !!(p && p.jotai !== 'kotowari');
    show($('pay-form'), !tomari); show($('pay-why'), !tomari);
    show(fuda, !!p); show($('pay-machi-b'), !!(p && p.jotai === 'fumei'));
    var ji = '';
    if (p && p.jotai === 'kotowari') { ji = payKotowariJi(p); if (payOpened()) p.miseta = true; }
    else if (p) {
      ji = [payGakuJi(p.rc) + (payNani(p.rc) === '返金' ? '（返金）' : ''), p.rc.method, p.rc.memo].filter(Boolean).join('　') + '\n'
        + (p.jotai === 'okuri' ? '記録しています…'
          : '記録できたか まだ分かりません。「もう一度 確かめる」を押してください（この画面からは 2重になりません）' + payWake(p));
    }
    setText('pay-machi-t', ji);
  }
  /** 一覧と 入力の 箱（かぶせを 閉じても 決まるまで 言い続ける）。drawOchita と 同じ 型 */
  function drawNyukinBako() {
    var ji = Object.keys(S.payMachi).map(function (k) {
      var p = S.payMachi[k];
      if (p.jotai === 'fumei') {
        return '【' + p.dare + '】' + payGakuJi(p.rc) + ' の' + payNani(p.rc) + 'が 記録できたか 分かりません。'
          + '一覧の この請求書の［入金］を開いて「もう一度 確かめる」を押してください' + payWake(p);
      }
      return p.jotai === 'kotowari' ? '【' + p.dare + '】' + payKotowariJi(p) : '';
    }).concat(machiZen().filter(function (m) { return m.kesu && m.osoi; }).map(function (m) { return machiJi([m]); }))   /* ★× の 返事が 遅い★（件6） */
      .filter(Boolean).join('\n');
    ['list-nyukin', 'edit-nyukin'].forEach(function (id) {
      var e = $(id); if (!e) return;
      e.textContent = ji; e.style.whiteSpace = 'pre-line'; show(e, !!ji);
    });
  }
  /** ★入金か 控えが 動いた 後に 描く 物は この 1本★（件6）＝一覧の 状態・請求/集計（出ていれば）・入金の 窓・箱・入力の 繰越。
   *  一覧が 描けなくても 送る・控えを 外す 手は 止めない */
  function payMachiEgaku() {
    try { renderList(); } catch (e) { console.error('★一覧を 描けませんでした★', e); }
    billRedraw(); payEgakinaosu(); drawNyukinBako(); kurikoshiEgaku();
  }

  /** 入金を1件 足す。★足すだけ＝前の記録を書き換えない★ */
  function addReceipt() {
    var v = S.cur, mae = v && v.id && S.payMachi[v.id];
    if (mae && mae.jotai !== 'kotowari') return Promise.resolve();   // ★送り中・分からない 間の 2度目は 捨てる★
    var why = payBlockReason();
    if (why) { box('pay-err', why); box('pay-ok', ''); return Promise.resolve(); }
    box('pay-err', ''); box('pay-ok', '');
    if (mae) { delete S.payMachi[v.id]; payMachiEgaku(); }
    if (S.receipts === null) return payYominaosu(v.id);
    /* ★最初の await の 前に 控えを 置く★ */
    var p = S.payMachi[v.id] = {
      id: S.store.receipts.newId(), inv: v.id, aite: v.partner_id || '', dare: ochiDare(v),
      rc: { invoice_id: v.id, invoice_no: v.no || '', ymd: $('pay-ymd').value, amount: $('pay-amt').value,
        method: $('pay-method').value, memo: $('pay-memo').value.trim() },
      jotai: 'okuri', kai: 0, fumeiAtta: false, wake: '',
    };
    return payOkuru(p);
  }
  /** ［もう一度 確かめる］＝同じ id・同じ 中身で 送り直す（入って いれば 倉庫が 断り、その 行が 返る） */
  function payTashikameru() {
    var p = S.cur && S.cur.id && S.payMachi[S.cur.id];
    if (!p || p.jotai !== 'fumei') return Promise.resolve();
    box('pay-err', ''); box('pay-ok', '');
    return payOkuru(p);
  }
  function payOkuru(p) {
    var kai = ++p.kai, oboe = S.payOk;
    var ima = function () { return S.payMachi[p.inv] === p; };
    p.jotai = 'okuri'; p.wake = '';
    payMachiEgaku();
    var tokei = global.setTimeout(function () { if (ima() && p.kai === kai) payFumei(p, ''); }, PAY_KIGEN);
    return S.store.receipts.add(Object.assign({ id: p.id }, p.rc)).catch(function (e) {
      return { ok: false, kind: 'fumei', code: '', reason: (e && e.message) || '' };
    }).then(function (r) {
      global.clearTimeout(tokei);
      if (S.payOk !== oboe) return;                    // 別の 人で 入り直した 後に 着いた 返事
      if (r.ok) {                                      // ★入った 知らせは どの 回でも 効く★
        if (ima()) payKimari(p, r.row, false);
        else { S.payOk[r.id] = r.row; nyukinWoIreru(S.receipts); payMachiEgaku(); }
        return reloadReceipts();
      }
      if (!ima() || p.kai !== kai) return;             // ★失敗は 今の 回の 物だけ★
      /* ★1度でも「分からない」に なった 後は、断りだけでは「入って いない」と 言えない★
         （前の 回の 分が 入って いるかも しれない）。22・23 は 中身への 断り＝同じ 中身の 前の 分も 断られて いる */
      if (r.kind === 'kotowari' && (!p.fumeiAtta || /^(22|23)/.test(r.code || ''))) {
        p.jotai = 'kotowari'; p.wake = r.reason; payMachiEgaku(); return;
      }
      payFumei(p, r.kind !== 'kotowari' ? '' : (r.login ? 'ログインを 確かめられませんでした' : '記録を 断られました'));
    });
  }
  function payFumei(p, wake) {
    p.jotai = 'fumei'; p.fumeiAtta = true; p.wake = wake;
    if (!nyukinTsuita()) payMachiEgaku();
  }
  /** 入った（または 入って いた）と 決まった 1件を 一続きで 映す＝★読み直しを 待たない★（待つ 間 欄に 額が 残り 2度 押せた）。
   *  読み直しは 後から（返っても 欄と 知らせには 触らない＝その間に 打った 次の 額を 消さない） */
  function payKimari(p, row, atode) {
    delete S.payMachi[p.inv];
    S.payOk[p.id] = row;
    if (payNoMado(p.inv)) resetPayForm(p.rc.method);
    nyukinWoIreru(S.receipts);
    payMachiEgaku();
    if (!payNoMado(p.inv)) return;
    var a = DOC.receiptAmountOf(p.rc.amount);
    if (row.deleted_at) box('pay-err', 'さっきの' + payNani(p.rc) + '（' + payGakuJi(p.rc) + '）は 記録の後に 消されています');
    else if (atode) box('pay-ok', 'さっきの' + payNani(p.rc) + '（' + payGakuJi(p.rc) + '）は 記録できていました');
    // ★行の書き方とそろえる（行は「− 2,000 円 返金」なので、ここも「返金」と言う）
    else box('pay-ok', p.rc.ymd + ' に ' + yen(Math.abs(a)) + ' 円 の' + payNani(p.rc) + 'を記録しました。');
  }
  /** 一覧に「分からない」入金の id が 在れば 決まり。返り＝1件でも 決まったか */
  function nyukinTsuita() {
    var n = 0;
    Object.keys(S.payMachi).forEach(function (k) {
      var p = S.payMachi[k], r = p.jotai === 'fumei' && receiptById(p.id);
      if (r) { payKimari(p, r, true); n++; }
    });
    return n > 0;
  }
  /** ★入金の 一覧が 読めて いない 時は 読んで 描くだけ★（足さない＝もう 入って いる 分を 見ずに 2行に しない）。打った 字は 残す */
  function payYominaosu(id) {
    S.payYomi[id] = true;
    drawPayButton();
    var tokei, kigen = new Promise(function (res) { tokei = global.setTimeout(function () { res(null); }, PAY_KIGEN); });
    return Promise.race([reloadReceipts(), kigen]).catch(function (e) {
      console.error('★入金を もう一度 読めませんでした★', e); return null;
    }).then(function (rs) {
      global.clearTimeout(tokei);
      delete S.payYomi[id];
      if (!payNoMado(id)) return;
      drawPayButton();
      if (rs) box('pay-ok', '入金の一覧を 読み直しました。入っていないか見て、もう一度 押してください');
      else box('pay-err', '入金の一覧が 読めないので、まだ 記録していません');
    });
  }

  function removeReceipt(id) {
    if (S.keshiMachi[id]) return Promise.resolve();                // ★返事待ちの 2度目は 送らない★（訊きもしない）
    if (!global.confirm('この入金の記録を消しますか？\n（合計と残りは その場で数え直します）')) return Promise.resolve();
    box('pay-err', ''); box('pay-ok', '');
    var vid = S.cur && S.cur.id, toki = new Date().toISOString();
    /* ★送る 前に 控えを 置く★。外すのは 3つだけ＝消せた 時／失敗の 後の 読み直しが 終わった 時／一覧で 消えたと 分かった 時（nyukinWoIreru） */
    var g = receiptById(id) || {}, oboe = S.payKeshi;
    var k = S.keshiMachi[id] = { inv: g.invoice_id || vid, aite: (S.cur && S.cur.partner_id) || '',
      rc: { ymd: g.ymd || '日付なし', amount: g.amount, invoice_no: g.invoice_no || '' } };
    /* ★期限を 過ぎても 控えが 残って いたら 箱で 言う★（件6）。止める 手は 控えを 外す 事だけ＝失敗の 返事が 来ても 読み直しが 返らない 間は 言う */
    global.setTimeout(function () { if (S.keshiMachi[id] === k) { k.osoi = true; drawNyukinBako(); } }, PAY_KIGEN);
    payMachiEgaku();
    return S.store.receipts.remove(id, toki).catch(function (e) {
      return { ok: false, reason: (e && e.message) || '通信できませんでした' };
    }).then(function (r) {
      if (S.payKeshi !== oboe) return;                              // 別の 人で 入り直した 後に 着いた 返事
      /* ★消せなかった時も 入金を 読み直す★（別の端末で 先に 消えた行が 画面に 残らない）。読み直しが 失敗しても 字は 出す */
      if (!r.ok) {
        return reloadReceipts().catch(function (e) { console.error('★入金を もう一度 読めませんでした★', e); })
          .then(function () {
            if (S.payKeshi !== oboe) return;
            if (S.keshiMachi[id] === k) delete S.keshiMachi[id];
            payMachiEgaku();
            if (payNoMado(vid)) box('pay-err', '消せませんでした（' + r.reason + '）');
          });
      }
      S.payKeshi[id] = toki;
      delete S.keshiMachi[id];
      nyukinWoIreru(S.receipts);
      payMachiEgaku();
      if (payNoMado(vid)) box('pay-ok', '入金の記録を1件 消しました。');
      return reloadReceipts();
    });
  }
  /** その 請求書の 入金の かぶせが 今 出ているか（返事を 待つ 間に 閉じた・別の 1通に 替わった 時は 欄と 知らせに 触らない） */
  function payNoMado(id) { return !!(payOpened() && S.cur && S.cur.id === id); }
  /** 入金の かぶせが 出ていれば 描き直す（★打ちかけの 欄には 触らない★）。ここで 転んでも 一覧の 読みを 失敗に しない */
  function payEgakinaosu() {
    if (!payOpened()) return;
    try { renderPay(); } catch (e) { console.error('★入金の 箱を 描けませんでした★', e); }
  }
  /** ★S.receipts を 書くのは ここだけ★（2026-12-22）
   *  記録・取り消しの 前に 始めた 読みが 後から 着くと、記録した ばかりの 入金が 消え、消した 入金が 生き返って いた
   *  ＝この 画面で 記録できた 行・消せた 行を いつも 重ねる。読めない 時（null）は 重ねない＝未確認の まま。
   *  ★毎回 新しい 配列★（choubo は 同じ 配列なら 前の 計算を 返す）
   *  ban＝その 読みを 始めた 番号。★後から 始めた 読みが 着いた 後の 古い 読みは 捨てる★（2026-12-22 件4＝× が 電波切れで
   *  読み直しで 消えたと 分かった 後に 遅い 読みが 着くと、消えた 入金が 生き返って いた）。読めなかった（null）も「着いた」に 数える。
   *  番号なし＝今の 一覧に 重ね直すだけ */
  function nyukinWoIreru(rs, ban) {
    if (ban) {
      if (ban < S.yomiTsuita) return;
      S.yomiTsuita = ban;
    }
    if (!Array.isArray(rs)) { S.receipts = null; return; }
    var aru = {};
    var ato = rs.map(function (r) { aru[r.id] = true; return Object.assign({}, r); });
    Object.keys(S.payOk).forEach(function (id) { if (!aru[id]) ato.push(Object.assign({}, S.payOk[id])); });
    ato.forEach(function (r) { if (S.payKeshi[r.id] && !r.deleted_at) r.deleted_at = S.payKeshi[r.id]; });
    S.receipts = ato;
    /* ★× の 控えは 重ねた 後の 一覧で 見る★（記録した ばかりの 入金は 古い 読みには 無い＝倉庫の 生の 返事で 見ると 早く 外れる） */
    Object.keys(S.keshiMachi).forEach(function (id) {
      if (!ato.some(function (r) { return r.id === id && !r.deleted_at; })) delete S.keshiMachi[id];
    });
  }
  /** ★別の 人で 入り直したら 覚えを 捨てる★（前の 人の 入金を 足さない）。読めない 時は 比べず 前の id を 持ち続ける */
  function mochinushiWoMiru(sb) {
    return Promise.resolve().then(function () { return sb.auth.getSession(); }).then(function (r) {
      var id = r && r.data && r.data.session && r.data.session.user && r.data.session.user.id;
      if (!id) return;
      if (S.mochinushi && S.mochinushi !== id) { S.payOk = {}; S.payKeshi = {}; S.payMachi = {}; S.keshiMachi = {}; payMachiEgaku(); }
      S.mochinushi = id;
    }).catch(function (e) { console.error('★ログインの 持ち主を 読めませんでした★', e); });
  }

  /** 入金を取り直して、入金に依るもの（一覧の状態・繰越）を塗り直す。
   *  ★S.receipts が唯一の正★（null＝読めていない／[]＝読めた上で0件） */
  function reloadReceipts() {
    var ban = ++S.yomiHajime;
    return S.store.receipts.list().catch(function (e) {
      console.error('★入金の 一覧を 読めませんでした★', e); return null;
    }).then(function (rs) {
      nyukinWoIreru(rs, ban);
      if (!nyukinTsuita()) payMachiEgaku();
      return S.receipts;   /* 捨てた 読みでなく 今の 一覧（payYominaosu の「読み直しました」を 嘘に しない） */
    });
  }

  /* ── 明細（★列は会社が決めた items のとおりに作る★） ── */
  function renderLines() {
    var v = S.cur, host = $('lines-body'), head = $('lines-head'); if (!host || !head) return;
    var spec = colsOf(v);
    var rates = rateOptions();
    var role = function (k) { return COLS.roleOfIn(spec, k); };
    /* ★税率は「紙に出す列」とは別に、入力では必ず選べる★
       うちの実物32枚は ★税率の列を持たず、消費税（税額）の列を持つ★。
       紙をそれに合わせた結果、★税率を選ぶ所が消えた★（＝軽減税率も非課税も入れられない）。
       税率は ★計算に要る入力★なので、紙に出さなくても ★入力の表には必ず出す★。
       （適用税率そのものは 紙の「（内訳）」に必ず出るので、適格請求書の要件は落ちない） */
    var hasRate = spec.items.some(function (k) { return role(k) === 'rate'; });
    var rateHead = hasRate ? '' : '<th class="l-md">税率<span class="l-only">紙には出ません</span></th>';

    head.innerHTML = spec.items.map(function (k) {
      var r = role(k);
      var cls = (r === 'name') ? 'l-name' : (r === 'rate') ? 'l-md' : 'l-sm';
      return '<th class="' + cls + '">' + esc(k) + '</th>';
    }).join('') + rateHead + '<th class="l-x"></th><th class="l-x"></th>';

    var list = v.lines;
    host.innerHTML = list.map(function (ln, i) {
      var rateCell = function (cls) {
        return '<td class="' + cls + ' l-c-rate" data-label="税率"><select class="finput" data-f="rate">'
          + rates.map(function (x) { return '<option value="' + esc(x.v) + '"' + (rateValueOf(ln) === x.v ? ' selected' : '') + '>' + esc(x.t) + '</option>'; }).join('')
          + '</select></td>';
      };
      var tds = spec.items.map(function (k) {
        var r = role(k);
        var cls = (r === 'name') ? 'l-name' : (r === 'rate') ? 'l-md' : 'l-sm';
        if (r === 'index') return '<td class="l-x l-c-index" data-label="#">' + (i + 1) + '</td>';
        if (r === 'rate') return rateCell(cls);
        /* ★行ごとの税額は「打つ物」ではなく「出る物」★
           打てるようにすると ★行ごとに丸めた数を足す道★ ができる＝
           国税庁 Q&A 問57 で認められていない形になる。★読むだけで出す★。 */
        if (r === 'tax') {
          var tx = lineTaxOf(i);
          return '<td class="' + cls + ' l-ro l-c-tax" data-label="' + esc(k) + '">'
            + (tx === null ? '—' : yen(tx)) + '</td>';
        }
        var val, mode = '', extra = '';
        /* ★よく使う品目★（司さん 2026-08-30「競合が当たり前にしてる事は…」）
           ＝過去の紙から覚えた品名を 候補に出す。選ぶと 単位・単価・税率が 入る。
           ★登録させない★＝もう出した紙に 答えが書いてある（うちの「聞いてあげる」の形）。 */
        if (r === 'name') { val = ln.name; extra = ' placeholder="品名" list="items-dl"'; }
        else if (r === 'unit') { val = ln.unit; extra = ' placeholder="式"'; }
        else if (r === 'qty') { val = ln.qty; mode = ' inputmode="decimal"'; }
        else if (r === 'price') { val = ln.price; mode = ' inputmode="decimal"'; }
        else if (r === 'amount') { val = ln.amount; mode = ' inputmode="numeric"'; }
        else if (r === 'memo') { val = ln.memo; }
        else { val = (ln.extra || {})[k]; }         // ★会社が足した列＝自由枠に入れる
        var num = (r === 'qty' || r === 'price' || r === 'amount') ? ' num' : '';
        /* ★「日付」は 会社が足した列と 同じ 自由枠（extra）に 書く★＝値を 読む所（上の val）も 保存（cleanLines）も extra。
           data-f="date" で ln.date に 書くと どこも 写さず、打った日付が 保存で 消える（Z4）。 */
        var f = (r && r !== 'date') ? ('data-f="' + r + '"') : ('data-x="' + esc(k) + '"');
        /* ★狭い幅では表の見出しが消える★ので、欄そのものに名前を持たせる
           （CSSが ::before で出す＝広い画面では出さない） */
        return '<td class="' + cls + ' l-c-' + (r || 'x') + '" data-label="' + esc(k) + '">'
          + '<input class="finput' + num + '" ' + f + mode + extra
          + ' value="' + esc(val === undefined || val === null ? '' : val) + '"></td>';
      }).join('');
      /* ★並べ替え★ 打ち直させないための物（消して打ち直すと必ず写し間違いが出る）。
         ★端の行では、その向きのボタンを出さない★（押しても何も起きない物を置かない）。 */
      var up = i > 0 ? '<button class="l-mv" type="button" data-up="' + i + '" aria-label="この行を上へ">▲</button>' : '';
      var dn = i < list.length - 1 ? '<button class="l-mv" type="button" data-down="' + i + '" aria-label="この行を下へ">▼</button>' : '';
      return '<tr data-i="' + i + '">' + tds
        + (hasRate ? '' : rateCell('l-md'))
        + '<td class="l-x l-ord">' + up + dn + '</td>'
        + '<td class="l-x"><button class="l-del" type="button" data-del="' + i + '" aria-label="この行を消す">×</button></td></tr>';
    }).join('');

    drawItemList();

    Array.prototype.forEach.call(host.querySelectorAll('input,select'), function (el) {
      el.oninput = el.onchange = function () {
        var tr = el.closest('tr'), i = +tr.getAttribute('data-i');
        var f = el.getAttribute('data-f');
        if (f === 'rate') {
          // ★非課税は「税率0＋非課税の印」の2つで表す（0だけでは対象外と見分けが付かない）
          var non = el.value === NONTAX_V;
          S.cur.lines[i].rate = non ? '0' : el.value;
          S.cur.lines[i].nontax = non;
        } else if (f) S.cur.lines[i][f] = el.value;
        else {
          if (!S.cur.lines[i].extra) S.cur.lines[i].extra = {};
          S.cur.lines[i].extra[el.getAttribute('data-x')] = el.value;
        }
        S.dirty = true;
        jidoYoyaku();                    /* ★打ったら 少し 待って しまう★ */
        recalc();
      };
    });
    /* ★品名が決まった時だけ★ 埋める（1文字打つたびに 動かさない＝打っている最中に 邪魔しない）。
       ★人が打った物は 1文字も 上書きしない★（決まりは seikyu-items.fill が唯一の正）。 */
    Array.prototype.forEach.call(host.querySelectorAll('[data-f="name"]'), function (el) {
      el.addEventListener('change', function () {
        var IT = global.SeikyuItems; if (!IT) return;
        var tr = el.closest('tr'), i = +tr.getAttribute('data-i');
        var item = IT.find(itemList(), el.value);
        if (!item) return;
        var r = IT.fill(S.cur.lines[i], item);
        if (!r.filled.length) return;
        S.cur.lines[i] = r.line;
        S.dirty = true;
        renderLines(); recalc(); lockInputs();
        box('edit-ok', '前に出した「' + item.name + '」から ' + r.filled.join('・')
          + ' を入れました（違うときは そのまま直せます）。');
      });
    });
    Array.prototype.forEach.call(host.querySelectorAll('[data-del]'), function (b) {
      b.onclick = function () {
        var i = +b.getAttribute('data-del');
        S.cur.lines.splice(i, 1);
        if (!S.cur.lines.length) S.cur.lines.push(blankLine());
        /* ★打った 行が 無くなったら「打った 明細が 在る／残っているので…」の 知らせは 嘘に なる★＝消す（任意4） */
        var okEl = $('edit-ok');
        if (!S.cur.lines.some(gyoAru) && okEl && /打った 明細が (在る|残っている)ので/.test(okEl.textContent || '')) box('edit-ok', '');
        S.dirty = true;
        jidoYoyaku();
        renderLines(); recalc(); lockInputs();
      };
    });
    /* ★並べ替え★（消して打ち直させない）。★金額は1円も動かない★＝順番を入れ替えるだけ。 */
    function move(from, to) {
      var L = S.cur.lines;
      if (to < 0 || to >= L.length) return;
      var x = L[from]; L[from] = L[to]; L[to] = x;
      S.dirty = true;
      jidoYoyaku();
      renderLines(); recalc(); lockInputs();
    }
    Array.prototype.forEach.call(host.querySelectorAll('[data-up]'), function (b) {
      b.onclick = function () { var i = +b.getAttribute('data-up'); move(i, i - 1); };
    });
    Array.prototype.forEach.call(host.querySelectorAll('[data-down]'), function (b) {
      b.onclick = function () { var i = +b.getAttribute('data-down'); move(i, i + 1); };
    });
  }
  function blankLine() {
    return { name: '', qty: '', unit: '', price: '', amount: '', rate: firstRate(), nontax: false, memo: '', extra: {} };
  }



  /* 画面の文字を、計算に渡せる形に直す（★空は空のまま＝0にしない★） */
  function cleanLines(lines) {
    return (lines || []).map(function (ln) {
      var o = { name: ln.name || '', unit: ln.unit || '', rate: ln.rate, memo: ln.memo || '' };
      // ★非課税の印は必ず持って回る（落とすと非課税が対象外に化けて、紙の区分が変わる）
      if (ln.nontax) o.nontax = true;
      // ★源泉の対象か（1通の入/切から、報酬の行にだけ立てる。立替＝対象外の行には立てない）
      if (gensenOn() && !(Number(ln.rate) === 0 && !ln.nontax)) o.gensen = true;
      if (ln.qty !== '' && ln.qty !== undefined && ln.qty !== null) o.qty = Number(ln.qty);
      if (ln.price !== '' && ln.price !== undefined && ln.price !== null) o.price = Number(ln.price);
      if (ln.amount !== '' && ln.amount !== undefined && ln.amount !== null) o.amount = Number(ln.amount);
      // ★会社が足した列の中身も落とさずに持つ（空文字だけの物は捨てる＝空欄を保存しない）
      var ex = {};
      var src = ln.extra || {};
      for (var k in src) {
        if (Object.prototype.hasOwnProperty.call(src, k) && String(src[k] == null ? '' : src[k]).trim() !== '') ex[k] = src[k];
      }
      o.extra = ex;
      return o;
    }).filter(function (o) {
      // ★何も入っていない行は数えない（空行で「明細0行」の赤を出さない）
      return (o.name || o.qty !== undefined || o.price !== undefined || o.amount !== undefined
        || Object.keys(o.extra).length > 0);
    });
  }

  /* ★この1通は源泉徴収するか★
     決まり方は3段： ① この1通の入/切（畳みの中）
                     ② 無ければ 取引先の既定（設定 ▸ 取引先ごと）
                     ③ 発行済みは写しに固まっている
     ★入力の画面に新しい設問は出さない★（既定で入るので、ふつうは触らない）。 */
  function gensenOn() {
    var v = S.cur; if (!v) return false;
    return !!(v.data && v.data.gensen);
  }
  function partnerGensen(partnerId) {
    var p = partnerById(partnerId);
    return !!(p && p.data && p.data.gensen);
  }
  /* ★源泉の説明は1か所で作る★（画面の数字と説明が食い違わないように、
     数え直した結果 g をそのまま渡す。ここで数え直さない＝二度数えて違う答えを出さない） */
  function gensenHintText(g, c) {
    if (!$('e-gensen-hint')) return;
    if (!gensenOn()) { setText('e-gensen-hint', '相手（払う側）が源泉徴収する時に入れます。取引先ごとの既定は「設定」で決められます。'); return; }
    if (!g || !g.on) { setText('e-gensen-hint', '源泉の対象になる行がまだありません（立替など対象外だけの時は掛かりません）。'); return; }
    var t = null;
    try { t = currentTax(); } catch (e) { t = null; }
    /* ★説明も 控除の 後★（紙と 同じ payableOf に 控除を 渡す・2026-11-02）。前は 控除を 渡さず 紙 179,676 に 説明 197,150 の 形。
       ★控除が 読めない 時は（未確認）★＝payableOf は null を「控除なし」と 読む＝ここで 先に 止める */
    var ded = currentDeduct();
    var pay = (t && t.ok && ded !== null) ? DOC.payableOf(t, c || null, g, ded) : null;
    setText('e-gensen-hint', '対象額 ' + yen(g.base) + ' 円 → ' + g.label + ' ' + yen(g.amount) + ' 円 → '
      + g.netLabel + ' ' + (pay === null ? '（未確認）' : yen(pay) + ' 円'));
  }
  function drawGensenHint() { gensenHintText(currentGensen(), currentCarry()); }
  function currentGensen() {
    var v = S.cur; if (!v) return null;
    if (v.snapshot && v.snapshot.gensen) return GENSEN.fromSnapshot(v.snapshot.gensen, v.totals && v.totals.grandTotal);
    if (!gensenOn()) return null;
    var t;
    try { t = currentTax(); } catch (e) { return null; }
    if (!t || !t.ok) return null;
    return GENSEN.compute({ lines: cleanLines(v.lines), tax: t, taxMode: v.tax_mode, rounding: v.rounding });
  }

  /* ★繰越★ 会社ごとの入/切。入力の画面では聞かない（前回と入金から機械が出す）。 */
  function carryOn() { return !!settings().carry; }
  function currentCarry() {
    var v = S.cur; if (!v) return null;
    if (v.snapshot && v.snapshot.carry) return CARRY.fromSnapshot(v.snapshot.carry);
    /* ★発行済みで 繰越を 写していない 紙は 繰越を 出さない★＝出した 時の 顔の まま（taiketsu 4回目 止C）
       前は 開き直す たびに 数え直し、後から 繰越を「入」に すると 出した 9月の 紙が 99,000・後の 紙を「前回」と 刷った */
    if (v.status && v.status !== 'draft') return null;
    /* ★見積書に 請求書の 繰越を 乗せない★（帳簿は 請求書だけ＝見積には 入金が 無い・taiketsu 5回目 別件） */
    if ((v.doc_type || 'invoice') !== 'invoice') return null;
    if (!carryOn()) return null;
    var t;
    try { t = currentTax(); } catch (e) { return null; }
    if (!t || !t.ok) return null;
    /* ★取引先ごとの 帳簿 1つから 数える★（choubo の 註・2026-10-24）
       ・入金が 読めていない 時は「未確認」（0 に しない＝紙に「未確認」と 出る）
       ・1通の 額は gakuOf（源泉の 後＝源泉は 相手が 国へ 納める・所得税法 204条・212条＝払い残りでは ない）
       ・★発行済みの 紙は snapshot の 繰越の まま★（上の fromSnapshot で 返る＝書き換えない） */
    /* ★表の 今回請求額は 控除の 後★（2026-11-02 司さん「リサーチして最適解ならそれでやれ」）
       ＝弥生・バクラク：控除・相殺は 引いた 後が 請求額／MF の 5項目：繰越＋今回＝合計請求額。
       控除前を 渡すと 表の 合計請求額が 上の 御請求金額より 控除の 分 大きく 出た（322,600 と 311,260）。
       ★控除が 読めない 時は null★＝表の 今回・合計も（未確認）。0 に しない（繰越だけが 請求額に 見える）。 */
    var ded = currentDeduct();          // ★billedOf は null を「控除なし」と 読む＝ここで 先に 止める★
    return carryFromLedger(v, ded === null ? null : DOC.billedOf(t, null, ded));
  }

  /** 「◯年◯月分」の説明。★空なら 請求日の前月から自動で入る事を言う★ */
  function drawLeadHint() {
    var v = S.cur; if (!v || !$('e-lead-hint')) return;
    var auto = DOC.periodLabelOf(v.issue_ymd);
    setText('e-lead-hint', ($('e-lead') && $('e-lead').value)
      ? '打った言葉をそのまま紙に出します。'
      : (auto ? '空のままなら「' + auto + '」と出ます（請求日の前月）。' : '請求日が読めないので、この行は出ません。'));
  }
  /** 金額の入れ方を、打つ人の言葉で言う（★数字の意味を取り違えさせない★） */
  function drawTaxModeNote() {
    var v = S.cur; if (!v || !$('taxmode-note')) return;
    var inc = v.tax_mode === 'inclusive';
    setText('taxmode-note', inc
      ? '金額は税込で入れています（中から消費税を出します）。変えるときは「細かく決める」から。'
      : '金額は税抜で入れています（消費税を足します）。変えるときは「細かく決める」から。');
    if ($('e-taxmode-hint')) {
      setText('e-taxmode-hint', inc
        ? '税込でいくら、が先に決まっている相手はこちら。入れた税込と合計は1円もずれません。'
        : '単価や金額を税抜で持っている相手はこちら。');
    }
  }

  /** 倉庫に残す合計。★grandTotal は「請求額」＝控除を引いた後★
   *  理由＝入金の残り(paymentStateOf)も繰越(CARRY)も この数を見る。
   *        ここが控除前だと ★全額 払っても「残り」が残る★。
   *  紙に出る「合計＝小計＋消費税」は gross（控除前）。恒等式は両方 残す。 */
  function totalsOf(t) {
    var ded = currentDeduct();
    var gross = t.grandTotal;
    var billed = (ded === null) ? gross : (gross - ded);
    return {
      subtotal: t.subtotal, taxTotal: t.taxTotal,
      gross: gross,                    // 小計＋消費税（控除前）
      deduct: (ded === null) ? 0 : ded,
      deductLines: DOC.deductionsOf(S.cur).map(function (d) {
        return { name: String(d.name || ''), amount: DOC.receiptAmountOf(d.amount) };
      }),
      grandTotal: billed,              // ★請求額（控除を引いた後）★
      byRate: t.byRate, exempt: t.exempt, nontaxable: t.nontaxable, hasReduced: t.hasReduced,
    };
  }

  /** その行の税額（★seikyu-tax.js が出した物をそのまま読む★・数え直さない）
   *  数え直すと ★端数の寄せ★ が効かず、足しても消費税の合計に一致しなくなる。 */
  var lastTax = null;
  function lineTaxOf(i) {
    if (!lastTax || !lastTax.ok) return null;
    for (var k = 0; k < lastTax.lines.length; k++) if (lastTax.lines[k].index === i) return lastTax.lines[k].tax;
    return null;   // 計算に入らなかった行（空行）＝0にしない
  }
  /** その行の金額（数量×単価から出た物も含む）。読めない時は null */
  function lineAmountOf(i) {
    if (!lastTax || !lastTax.ok) return null;
    for (var k = 0; k < lastTax.lines.length; k++) if (lastTax.lines[k].index === i) return lastTax.lines[k].amount;
    return null;
  }

  function currentTax() {
    var v = S.cur;
    return TAX.compute({ lines: cleanLines(v.lines), taxMode: v.tax_mode, rounding: v.rounding });
  }

  /** 明細の表の「消費税」の欄を塗り直す（★行を作り直さない＝打っている途中で欄が飛ばない★） */
  function paintLineTax() {
    var host = $('lines-body'); if (!host) return;
    Array.prototype.forEach.call(host.querySelectorAll('tr'), function (tr) {
      var i = +tr.getAttribute('data-i');
      var cell = tr.querySelector('.l-ro');
      if (cell) {
        var tx = lineTaxOf(i);
        cell.textContent = (tx === null) ? '—' : yen(tx);
      }
      /* ★数量×単価の行でも、その行の金額が読める★
         打っていない時は ★出た金額を薄く出す★（打てば その字が勝つ）。
         ＝空欄を並べて人に埋めさせない／★一番 見たい金額が空のまま★にしない。
         （2026-08-15 実測：狭い幅の札にしたら、数量×単価の行の金額が空で見えなかった） */
      var amt = tr.querySelector('[data-f="amount"]');
      if (amt) {
        var v = lineAmountOf(i);
        var typed = String(amt.value || '').trim() !== '';
        amt.setAttribute('placeholder', (!typed && v !== null && v !== 0) ? yen(v) : '');
        amt.classList.toggle('l-calc', !typed && v !== null && v !== 0);
      }
    });
  }

  /* ── ★紙が出せない時は 押せなくして 理由を出す★（指示役 2026-08-24 ■④） ──────
     前は doPrint/doExcel が ★if (!pi) return;★ で ★黙って何も起きなかった★。
     ＝★押したのに 何も起きない★＝いちばん困る形（給与で「下絵0枚の白紙ダイアログ」を踏んだ型）。
     ⇒ ★出せない間は ボタンを押せなくして、なぜ出せないかを1行 出す★。 */
  function paperGate() {
    var v = S.cur;
    if (!v) return { ok: false, why: '請求書を開いてから 出せます。' };
    var t = null;
    try { t = currentTax(); } catch (e) { t = null; }
    if (!t || !t.ok) {
      return { ok: false, why: '中身がまだ整っていないので 紙は出せません。'
        + ((t && t.errors && t.errors.length) ? '（' + t.errors[0] + '）' : '（明細を入れてください）') };
    }
    if (!v.partner_id) return { ok: false, why: '「だれに」を選ぶと 紙が出せます。' };
    if (!v.issue_ymd) return { ok: false, why: '請求日を入れると 紙が出せます。' };
    return { ok: true };
  }
  /* ★紙から作る物は ぜんぶ ここに書く★（1つでも 書き忘れると
     ★出せない中身なのに 押せる★＝押した後で 赤い字を出す形に 戻ってしまう）。
     ★b-pdf（自作PDF）は 2026-08-30 に足した時 ここに書き忘れていた★ */
  /* ★2026-09-08 出す物の 置き場を 分けた★
     ＝b-preview（中身を見る）は ★入力に 残した★（打ちながら 見る＝入力の話）。
     ★ファイルを 作る 5つ★は 一覧の「確認」の 箱に ★同じ id のまま★ 移した。
     ⇒ どちらに 在っても この門は そのまま 効く（id で 探している）。 */
  var PAPER_BTNS = ['b-e-okuru', 'b-pdfopen', 'b-delivery', 'b-xlsx'];   /* ★12-21 SLIM-A b-preview を 消し 入力の［印刷 / 送る］b-e-okuru を 足した★ */   /* ★11-09 b-print・b-pdf は「印刷 / 送る」(b-pdfopen) 1つに した★ */
  function applyPaperGate() {
    var g = paperGate();
    PAPER_BTNS.forEach(function (id) {
      billBtnDis(id, !g.ok);   /* ★PDF を 作る 間は 止めた まま★（taiketsu 11-09 任1＝任b と 同じ 形） */
    });
    var p = $('paper-gate');
    if (p) { show(p, !g.ok); if (!g.ok) p.textContent = g.why; }
    /* ★入力の［印刷 / 送る］は 出せない 訳を 釦の 中に★（drawToInvButton と 同じ 形・PDF 作成中は 字を 触らない＝終わりで 戻して また ここへ 来る） */
    var eo = $('b-e-okuru');
    if (eo && !(pdfChu || []).some(function (x) { return x.b === eo; })) {
      eo.textContent = g.ok ? '📄 印刷 / 送る' : '📄 印刷 / 送る（' + g.why + '）';
      eo.title = g.ok ? '' : g.why;
    }
    return g;
  }

  /* ★★見えていた 繰越と 違う 額では 発行しない★★（2026-12-22 件3）
     ＝入力を 開いた まま 入金が 読めると、箱は 66,000・固まる 写しは 36,000 だった。
     入金・一覧の 行が 動いたら 箱を 描き直し、それでも 違えば 発行を 1度 止めて 直した 額を 見せる（issue）。 */
  var KURI_KAWATTA = '前回からの繰越が 変わったので 直しました。額を確かめて もう一度 押してください';
  function kuriKata(c) { return JSON.stringify(c ? [c.state, c.prevTotal, c.paid, c.carry] : null); }
  /** 入力の 合計の 箱を 今の 帳簿で 描き直す。★別の 1通を 入れ替えている 間・窓が 出ている 間は 描かない★（閉じた 時に 描く）。
   *  recalc は 赤字を 消すので、出ていた 赤字は 節ごと 戻す（KURI_KAWATTA は 描き直したら 用済み） */
  function kurikoshiEgaku() {
    if (!S.cur || S.cur !== S.gamen || S.lookMae || lookOpened() || payOpened()) return;
    try {
      var e = $('edit-err');
      var mae = (e && e.style.display !== 'none' && e.textContent !== KURI_KAWATTA) ? Array.prototype.slice.call(e.childNodes) : [];
      var t = recalc();
      if (t && t.ok && mae.length) {
        e.textContent = '';
        mae.forEach(function (n) { e.appendChild(n); });
        show(e, true);
      }
    } catch (err) { console.error('★繰越の 箱を 描けませんでした★', err); }
  }

  /* ★recalc の 出口は 4つ（S.cur 無し・数えられない・明細が 崩れた・正常）★＝どの 出口からでも 生きた紙を 予約する（taiketsu 3回目 止め1）
     ＝壊れた 明細では 生きた紙が 理由を 出し、古い 合計の 紙を 残さない */
  function recalc() {
    try { return recalcHontai(); }
    finally { if (S.cur && S.cur === S.gamen) kamiYoyaku(); }
  }
  function recalcHontai() {
    var v = S.cur; if (!v) return null;
    drawYomenaiIn('edit-yomenai', 'edit-yomenai-t');   /* ★明細が 崩れて 早く 返る 時も 古い 知らせを 残さない★（taiketsu 10-13） */
    var t;
    try { t = currentTax(); }
    catch (e) { box('edit-err', (e && e.message) || '計算できませんでした'); return null; }
    var host = $('tot-box');
    if (!t.ok) {
      box('edit-err', t.errors.join('\n'));
      if (host) host.innerHTML = '<div class="hint">合計は、明細が直ったら出ます。</div>';
      applyPaperGate();          /* ★出せない間は 押せなくする★ */
      return t;
    }
    box('edit-err', '');
    lastTax = t;                 // ★行ごとの税額はここから読む（数え直さない）
    drawDedErr();                // ★古い赤を残さない（同じ状態を2か所で別々に出さない）
    paintLineTax();
    drawTaxModeNote();
    /* ★同じ数字を2回 言わない★
       税率が1種類しか無い紙では「◯%対象 …（消費税 …）」の行が、
       すぐ下の「小計／消費税」と ★まったく同じ数字★になる。画面では出さない。
       ★税率が2種類 以上になった時だけ 内訳として出す★
       （税率ごとの区分は適格請求書の要件なので、混ざれば必ず出す）。
       ★紙は今までどおり（内訳）を必ず出す★＝変えたのは入力の画面だけ。
       ★率の数字はここに書かない★（唯一の正は kyuyo/lib/shouhizei-ritsu.js）。 */
    var rows = (t.byRate.length >= 2) ? t.byRate.map(function (b) {
      return '<div class="tot-r"><span class="tot-l">' + esc(b.pct) + '% 対象</span><span class="tot-v">'
        + yen(b.base) + ' 円（消費税 ' + yen(b.tax) + ' 円）</span></div>';
    }).join('') : '';
    /* ★非課税と対象外は別の行に出す（同じ0円でも意味が違う）★ */
    if (t.nontaxable && t.nontaxable.base) {
      rows += '<div class="tot-r"><span class="tot-l">非課税</span><span class="tot-v">' + yen(t.nontaxable.base) + ' 円</span></div>';
    }
    if (t.exempt && t.exempt.base) {
      rows += '<div class="tot-r"><span class="tot-l">消費税の対象外</span><span class="tot-v">' + yen(t.exempt.base) + ' 円</span></div>';
    }
    if (host) {
      var g = currentGensen();
      var c = currentCarry();
      S.mieta = { cur: S.cur, kuri: kuriKata(c) };   /* ★箱に 出した 繰越★（発行の 直前に 比べる） */
      var ded = currentDeduct();
      /* ★払う金額は1つだけ 一番 大きく★
         合計・控除・源泉は ★その上に小さく★ 並べ、★一番 下の1行だけ大きくする★。
         （大きい数字が2つ並ぶと、どれを振り込むのか一目で決まらない） */
      var lines = [
        /* ★画面と紙で同じ言葉★（紙は「小計」）＝突き合わせる時に迷わない。
           ★2026-09-03★ 実物45枚に 無い「明細の合計」を やめ ★小計★に 揃えた（数は 変えていない）。 */
        ['小計', yen(t.subtotal) + ' 円'],
        ['消費税', yen(t.taxTotal) + ' 円'],
        ['合計', yen(t.grandTotal) + ' 円'],
      ];
      /* ★控除（明細の外・税込から引く）★ 税額は動かさない。
         ★読めない控除は 0 にしない★＝「（未確認）」と出して、引き忘れた紙を出さない。 */
      if (ded === null || ded > 0) {
        lines.push(['控除', ded === null ? '（未確認）' : '− ' + yen(ded) + ' 円']);
        /* ★控除が読めない時は 請求額も数字にしない★
           0として計算した額を「請求額」と一番 大きく出すと、★引き忘れた紙★ になる
           （2026-08-15 スクショで実際に「控除（未確認）／請求額 292,600」と出ていた）。 */
        var billed = (ded === null) ? null : DOC.billedOf(t, null, ded);
        lines.push(['請求額', billed === null ? '（未確認）' : yen(billed) + ' 円']);
      }
      /* ★源泉があるなら、画面にも「引いたあと」まで出す★
         紙にだけ出して画面に出さないと、見ている数字と振り込まれる額が食い違う。 */
      if (g && g.on) {
        /* ★差引は「合計請求額（繰越こみ）− 源泉」★ 順番は seikyu-doc.js が唯一の正 */
        /* ★控除が 読めない 時は 差引も（未確認）★＝payableOf は null を「控除なし」と 読む（紙 seikyu-paper.js と 同じ 止め・2026-11-02） */
        var pay = (ded === null) ? null : DOC.payableOf(t, c, g, ded);
        lines.push([g.label, '− ' + yen(g.amount) + ' 円']);
        lines.push([g.netLabel, pay === null ? '（未確認）' : yen(pay) + ' 円']);
      }
      var last = lines.length - 1;
      var html = rows + lines.map(function (x, i) {
        return '<div class="tot-r' + (i === last ? ' tot-g' : '') + '"><span class="tot-l">'
          + esc(x[0]) + '</span><span class="tot-v">' + esc(x[1]) + '</span></div>';
      }).join('');
      /* ★1円の端数を最後の行に寄せた時は 黙らない★
         （税率ごとに1回だけ端数処理する＝国税庁 Q&A 問57。行ごとに丸めて足す道は作らない）

         ★これは 画面にだけ出す。紙には出さない★（決めた事・2026-08-28 指示役へ回答）
           理由① 適格請求書の記載事項（国税庁 No.6625 の6つ）に ★行ごとの税額は 入っていない★。
                 紙に要るのは「★税率ごとに区分した消費税額等★」だけ。
           理由② 寄せた話は ★作る人が確かめる為の物★で、★受け取る人には要らない★。
                 紙に出すと「1円を どこかへ寄せた」と読めて 逆に不安にさせる。
           理由③ 紙は ★1枚に収める★のが決まり（行が増えると 明細が押し出される）。
         ★出さないと決めた★＝出したくなった日は ここを読んでから決める。 */
      if (t.spread && t.spread.length) {
        html += '<div class="hint">' + t.spread.map(function (x) {
          return esc(x.pct) + '% の消費税の端数 ' + yen(x.residual) + ' 円を、'
            + x.line + '行目' + (x.name ? '「' + esc(x.name) + '」' : '') + 'に寄せました'
            + '（税率ごとに1回だけ端数処理するため）。';
        }).join('<br>') + '</div>';
      }
      gensenHintText(g, c);   // ★明細を打つたびに説明も直す（古い文を残さない）
      /* ★繰越があるなら、前回の残りを足したあとまで出す★ */
      if (c && c.state === 'first') {
        // ★初回は1行だけ言う（「未確認」と書かない＝読めなかったのと作り分ける）
        html += '<div class="hint">' + esc(c.label) + '</div>';
      } else if (c) {
        CARRY.ROWS.forEach(function (r) {
          if (r.key === 'thisTotal') return;                       // 今回請求額＝上の「請求額」（控除の 後）と 同じ
          var val = c[r.key];
          var txt = (val === null || val === undefined) ? '（未確認）' : yen(val) + ' 円';
          html += '<div class="tot-r' + (r.key === 'grandTotal' ? ' tot-g' : '') + '"><span class="tot-l">'
            + esc(r.label) + '</span><span class="tot-v">' + txt + '</span></div>';
        });
        if (c.label) html += '<div class="hint">' + esc(c.label) + (c.prevNo ? '（前回 No.　' + esc(c.prevNo) + '）' : '') + '</div>';
      }
      host.innerHTML = html;
    }
    drawPagesNote(t);      // ★2枚目に入る前に言う★
    drawIssueButton();     // ★打つたびに「発行する」の押せる/押せないを塗り直す★
    applyPaperGate();      /* ★紙が出せない間は 出す物のボタンを押せなくする★ */
    return t;
  }

  /* ★何枚になるかは 紙の lib に聞く（画面で数え直さない）★
     画面と紙で別々に数えると「画面は1枚・紙は2枚」が出る。
     ★『あと何行で2枚目』まで言う★＝出してから気づく物にしない。 */
  function drawPagesNote(t) {
    var v = S.cur;
    if (!v || !t || !t.ok) { setText('pages-note', ''); return; }
    /* ★区分（内訳）の数でも 載る行数は変わる★＝紙と同じ数を使う（画面で数え直さない） */
    var pi = { deduct: currentDeduct(), deductLines: DOC.deductionsOf(v), rateRows: PAPER.rateRowsOf(t) };
    /* ★振込先の 行数も 紙と 同じ 物で 数える★（2026-10-13・長い 口座は 名義が 2行目に なり 明細が 減る） */
    var op = orgPartnerOf(v);
    pi.bankRows = PAPER.bankRowsOf(op.org, op.partner);
    var st = settings();
    var own = (v.data && v.data.paperRows);
    var rows = (own === undefined || own === null || own === '')
      ? rowsForPartner(v.partner_id, st.paperRows) : own;
    if (rows !== null && rows !== undefined && rows !== '') pi.paperRows = rows;
    var n = (t.lines || []).length;
    /* ★枚数は紙の lib が決めた物をそのまま使う★（画面で ceil し直さない）
       ＝締めがページ数で伸びる分まで数えているのは planOf だけ。 */
    pi.lineCount = n;
    var laid = PAPER.planOf(v, pi);
    var frame = laid.frameRows;
    var pages = laid.plan ? laid.plan.length : PAPER.pagesOf(n, frame);
    /* ★1枚に収まっている間は 何も言わない★（司さん 2026-08-16 ⑤）
       既定は ★A4 1枚に収まるように測って決めてある★ので、ふだんは案内が要らない。
       毎回 出すと「読まなくていい字」が増えて、本当に読ませたい時に効かなくなる。 */
    if (!laid.plan || pages <= 1) { setText('pages-note', ''); show($('pages-note'), false); return; }
    show($('pages-note'), true);
    /* ★枠が0＝最後の紙は締めだけ★（控除や区分が多くて A4 を使い切っている）
       この時に「1枚の枠は 0 行」と出すと意味が通らないので、起きている事をそのまま書く。 */
    setText('pages-note', frame
      ? ('明細 ' + n + ' 行 ＝ 紙は ' + pages + ' 枚になります（1枚の枠は ' + frame
        + ' 行）。1枚に収めたい時は 枠を増やしてください。')
      : ('明細 ' + n + ' 行 ＝ 紙は ' + pages + ' 枚になります。控除や区分が多いので '
        + '最後の紙は 締めと振込先だけ になります。'));
    /* ★その場から飛べる★＝設定のどこを触ればよいか探させない */
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'btn-ghost'; b.id = 'b-goto-rows';
    b.textContent = '枠を増やす';
    b.onclick = function () { openRowsSetting(); };
    $('pages-note').appendChild(document.createElement('br'));
    $('pages-note').appendChild(b);
  }

  /* 「枠を増やす」→ 設定を開いて、畳んである所を開いて、その欄へ連れて行く */
  function openRowsSetting() {
    fillSettings();
    goScreen('scr-set');
    showSetSeg('tpl');   /* ★行数は「テンプレート」の 中★（2026-10-23 ⑥ 設定を 3つに 分けた） */
    var box = $('set-more');
    if (box) box.open = true;
    var el = $('s-rows');
    if (el) { try { el.scrollIntoView({ block: 'center' }); } catch (e) { /* 端末による */ } el.focus(); }
  }

  /* ── 番号 ── */
  function autoNumber() {
    var v = S.cur;
    if (!v || locked()) return Promise.resolve();
    /* ★発行済みの 番号は 付け直さない★（2026-10-14 taiketsu A1）
       ＝倉庫が 種類・番号・発行した時刻を 凍らせている。付け直すと 請求日を 直しただけで ★保存が 落ちる★ */
    if (v.status && v.status !== 'draft') return Promise.resolve();
    if (((v.data && v.data.noMode) || 'auto') !== 'auto') { setText('e-no-hint', '自分で決めた番号も「使用済み」として数えます。同じ番号は 二度 受け付けません。'); return Promise.resolve(); }
    var s = settings();
    var p = partnerById(v.partner_id);
    var code = (p && p.data && p.data.code) || '';
    var errs = DOC.validateNumbering({ format: s.format, resetYearly: s.resetYearly, partnerCode: code });
    if (errs.length) {
      $('e-no').value = '';
      v.no = '';
      setText('e-no-view', '（作れません）');
      setText('e-no-hint', errs.join(' '));
      kamiYoyaku();
      return Promise.resolve();
    }
    return S.store.invoices.usedNos(v.doc_type || 'invoice').then(function (used) {
      var no = DOC.nextNo({ format: s.format, resetYearly: s.resetYearly, ymd: v.issue_ymd, partnerCode: code, existing: used });
      v.no = no;
      if (S.gamen !== v) return;      /* ★別の 1通が 出ている 欄に 番号を 書かない★ */
      $('e-no').value = no;
      // ★ふだん読むだけの欄にも入れる（番号は非同期に決まるので、ここで入れないと「（自動）」のまま）
      setText('e-no-view', no || '（作れません）');
      setText('e-no-hint', no
        ? '「設定」で決めた形から作りました。同じ番号は 二度 出しません。'
        : '番号が作れませんでした（請求日か取引先コードを確かめてください）。');
      /* ★番号は後から（非同期で）決まる★
         ここで塗り直さないと「発行する」が ★『請求番号が空です』と言ったまま灰色★ で残る。
         番号は入っているのに押せない＝人には ★壊れているようにしか見えない★。
         （2026-08-15 実測：見積から請求書を作った直後に発生。取引先を選んだ直後も同じ形） */
      drawIssueButton();
      kamiYoyaku();      /* ★番号も 紙に 載る★（非同期で 決まる＝then で 描き直す） */
    }).catch(function () {
      if (S.gamen !== v) return;
      setText('e-no-hint', '使用済みの番号が読めませんでした。番号は手で入れてください。');
      drawIssueButton();
    });
  }

  /* ── 支払期限 ── */
  function recalcDue() {
    var v = S.cur; if (!v) return;
    var term = (v.data && v.data.term) || { kind: 'none', n: 0 };
    var d = DOC.dueDateFrom(v.issue_ymd, term);
    if (d) { v.due_ymd = d; $('e-due').value = d; }
  }

  /* 取引先を選んだ時、その相手の「いつまでにもらう約束」を既定にする */
  function applyPartnerDefaults() {
    var v = S.cur; if (!v) return;
    var p = partnerById(v.partner_id);
    var t = p && p.data && p.data.payTerm;
    if (t && t.kind) {
      v.data.term = { kind: t.kind, n: t.n || 0 };
      recalcDue();
      jidoOboe(v, ['term', 'due']);   /* ★相手の 既定から 入れた＝相手を 変えたら 外す★（2026-10-23） */
    }
    // ★源泉の対象かは相手が決める＝取引先の既定を入れておく（打つ前に聞かない）
    /* ★自動で しまわれて id が 付いた 新しい 下書きも 同じ★（前は 前の 相手の 源泉が 残った・2026-10-23） */
    if (!v.id || jidoNoCur(v)) { v.data.gensen = partnerGensen(v.partner_id); jidoOboe(v, ['gensen']); }
  }

  /* ── 紙・Excel ── */
  /* ★紙に 渡す 会社と 相手★＝paperInput と「2枚に なります」の 案内が 同じ 物を 使う（2026-10-13・振込先の 行数） */
  function orgPartnerOf(v) {
    var snap = v.snapshot && v.snapshot.partner ? v.snapshot : null;
    var p = partnerById(v.partner_id);
    var partner = snap ? snap.partner : ((p && p.data) || {});
    var org = snap ? snap.org : (S.org || {});
    // ★下書きの下見では、まだ保存していない角印も出す（押してから保存できる）
    if (!snap && S.org) org = Object.assign({}, S.org, { bank: settings().bank },
      sealPending ? { sealDataUrl: sealPending } : {});
    return { org: org, partner: partner };
  }
  function paperInput() {
    var v = S.cur;
    var t = recalc();
    if (!t || !t.ok) return null;
    return paperInputOf(v, t);
  }
  /** ★紙に渡す物を 組むだけ★（DOM に 触らない・recalc を 呼ばない）
   *  ＝生きた紙（kamiIkiru）が 打つたびに 呼ぶ。recalc を 呼ぶと 予約→recalc→予約 の 輪になり、
   *    edit-err も 消える（taiketsu 止14-2）。v は S.cur そのもの・t は v から 数えた 税。 */
  function paperInputOf(v, t) {
    if (!v || v !== S.cur || !t || !t.ok) return null;
    var op = orgPartnerOf(v), partner = op.partner, org = op.org;
    var inv = Object.assign({}, v, { lines: cleanLines(v.lines) });
    /* ★控除も紙へ渡す★
       渡し忘れると ★画面は 281,260 なのに 紙は 292,600★ と書く（実際に起きた）。
       発行済みは写しの数（あとで控除を直しても 出した紙は変わらない）。 */
    var ded = (v.status && v.status !== 'draft' && v.totals && v.totals.deduct !== undefined)
      ? Number(v.totals.deduct) : currentDeduct();
    var dedLines = (v.status && v.status !== 'draft' && v.totals && v.totals.deductLines)
      ? v.totals.deductLines
      : DOC.deductionsOf(v).map(function (d) { return { name: String(d.name || ''), amount: DOC.receiptAmountOf(d.amount) }; });
    /* ★枠の行数★ その1通が持っていればそれ、無ければ会社の設定、それも無ければ紙の既定。
       ★発行済みは写しの数★（あとで行数を変えても、出した紙は同じ顔のまま）。 */
    var st = settings();
    var own = (v.data && v.data.paperRows), ownD = (v.data && v.data.deductRows);
    var rows = (own === undefined || own === null || own === '')
      ? rowsForPartner(v.partner_id, st.paperRows) : own;
    var dRows = (ownD === undefined || ownD === null || ownD === '') ? st.deductRows : ownD;
    return {
      inv: inv, tax: t, partner: partner, org: org, cols: colsOf(v), theme: themeOf(v),
      gensen: currentGensen(), carry: currentCarry(),
      deduct: ded, deductLines: dedLines,
      /* ★件名を紙に出すか★も この相手の決めが 強い（会社の既定は そのまま残る） */
      style: Object.assign({}, st.paperStyle, { subjectOn: subjectOnFor(v.partner_id) }),
      paperRows: (rows === null ? undefined : rows),
      deductRows: (dRows === null ? undefined : dRows),
    };
  }

  /** @param kind ★紙の 種類を 上書きする★（納品書は 同じ1通から 別の 紙を 出す） */
  function suggestName(ext, kind) {
    var pi = paperInput();
    if (!pi) return null;
    return NAME.suggest({
      docType: kind || pi.inv.doc_type, issueYmd: pi.inv.issue_ymd,
      partnerName: pi.partner.name, grandTotal: nameGakuOf(pi), ext: ext,
    });
  }
  /** ★ファイル名の 額＝紙の 頭の「ご請求金額」と 同じ★（seikyu-paper の grandBlock と 同じ式＝DOC.billedOf）
   *  前は 税込の 合計（控除を 引く前・繰越を 足す前）を 名前に 付けていた＝紙の 一番 大きい 額と 名前の 額が 割れた。
   *  控除が 読めない（pi.deduct が null）・入金が 未確認の 繰越 → null（名前は「金額不明」＝0や 引く前の 額を 付けない）。 */
  function nameGakuOf(pi) {
    if (!pi) return null;
    if (pi.deduct === null) return null;
    return DOC.billedOf(pi.tax, pi.carry, pi.deduct);
  }

  /* ★落とす前に名前を出して直させる★ */
  var fnPending = null;
  function askName(ext, run, kind) {
    var n = suggestName(ext, kind);
    if (!n) { box('edit-err', '中身がまだ整っていないので、この形では出せません。上の赤い印を直してください。'); return; }
    askNameWith(n, ext, run);
  }
  /** 名前を先に決めてある時（領収書など）。★小窓の出し方は1か所★ */
  /* ★共有から 戻った 直後 1秒は 名前の 窓を 開かない★（12-21 SLIM-A 司さん「送る押してLINEで送った後に名前決める画面でてきた」）
     ＝戻った 指が 確認の 箱の Excel・納品書・領収書に 当たって 窓が 出た。戻った 時＝共有の 返事が 来た 時・窓が また 見えた 時 */
  var kyouyuModoriAt = 0;
  function kyouyuModotta() { kyouyuModoriAt = Date.now(); }
  /* ★共有の 窓（navigator.share）が 閉じた 時だけ★＝やめた 時も 指は 戻る。保存・別の窓で 開く・帯で 待つ は 戻りでない（印を 付けない） */
  function kyouyuNoAto(r) { if (r && r.how === 'share') kyouyuModotta(); }
  var KYOUYU_MODORI_MACHI = 1000;
  function askNameWith(n, ext, run) {
    if (kyouyuModoriAt && Date.now() - kyouyuModoriAt < KYOUYU_MODORI_MACHI) return;
    var base = n.replace(new RegExp('\\.' + ext + '$'), '');
    $('fn-input').value = base;
    setText('fn-ext', '拡張子は . ' + ext + ' が付きます');
    fnPending = { ext: ext, run: run };
    $('fn-ov').classList.add('open');
  }
  function fnClose() { $('fn-ov').classList.remove('open'); fnPending = null; }

  /* ★紙はA4の幅で組んである。スマホの幅にそのまま入れると右が切れて金額が見えない。
       だから紙は縮めず、まるごと縮小して全体を見せる（実物と同じ形のまま小さくする）。 */
  /* ★紙を 枠に 収める★（1か所）
     ★2026-09-08★ 一覧の「確認」にも 同じ 枠を 作ったので ★2つとも ここで 縮める★
     （写して 2本に すると、片方だけ 直った日に ★確認の紙だけ はみ出す★）。 */
  function fitPreviewOf(fid, wid) {
    var f = $(fid), wrap = $(wid);
    if (!f || !wrap || wrap.style.display === 'none') return;
    var d = f.contentDocument;
    if (!d || !d.documentElement) return;
    var pw = Math.max(320, d.documentElement.scrollWidth);
    var ph = Math.max(320, d.documentElement.scrollHeight);
    f.style.width = pw + 'px';
    f.style.height = ph + 'px';
    var avail = wrap.clientWidth || pw;
    var k = Math.min(1, avail / pw);
    f.style.transform = 'scale(' + k + ')';
    wrap.style.height = Math.ceil(ph * k) + 'px';
  }
  function fitPreview() { fitPreviewOf('pv', 'pv-wrap'); }
  function fitLook() { fitPreviewOf('lv', 'lv-wrap'); }

  /* ═══ ★★入力したら 紙が その場で 映る（生きた紙）★★ ═══
     司さん 2026-11-04「完成形の PDF が見えないまま入力するのでイメージ湧かない」。
     ★設計の正本★＝記憶 project_rakunally_sonoba_no_kami_taiketsu_2026-11-06.md（taiketsu 止14＋2〜8回目）。
     ★持つ物は 3つだけ★：kamiOmoteHtml（表に 出ている 全文・空可）／kamiMachi（裏で 待っている {n, html} か null）／kamiN（番号）。
       「覚えた 全文」は 別に 持たない＝いつも「machi ? machi.html : omote」から 出す（ずれようが ない）。
     ★n++ と machi の 代入は kamiBan の 中だけ★・★表の srcdoc を 書くのは kamiOmote だけ★・★画面を 塗るのは kamiNuri だけ★。
     道1 画面の外・S.cur!==S.gamen＝何もしない（戻った時の goScreen('scr-edit') で 必ず 描く）
     道2 止まる（paperGate・税・組めない）＝n++・machi=null・表も裏も 空・理由
     道3 組んだ 全文 ＝ machi か omote＝何もしない（待っている 入れ替えを 生かす）
     道4 裏に 書いて load か 260ms の 早い方で「machi が その番」の 時だけ id を 入れ替える（光らない）
     道5 「中身を見る」は 12-21 SLIM-A で 消した（釦ごと 無い）
     ★edit-ok/edit-err は 触らない★（発行した・前回と 同じ 等の 知らせを 消さない＝止14-1）。 */
  var KAMI_MATSU = 220, KAMI_KAE = 260;
  var kamiOmoteHtml = '', kamiMachi = null, kamiN = 0, kamiWhy = '', kamiTokei = null, kamiNo = null, kamiObiAku = false;
  function kamiBan(machiNew) { kamiN++; kamiMachi = machiNew; return kamiN; }
  function kamiOmote(html) { var f = $('pv'); if (f) f.srcdoc = html; kamiOmoteHtml = html; }
  function kamiUra(html) { var f = $('pv-ura'); if (f) f.srcdoc = html; }
  function kamiTokeiKesu() { if (kamiTokei) { global.clearTimeout(kamiTokei); kamiTokei = null; } }
  /** ★予約★（打つたび・recalc の 出口・非同期の 返事）＝220ms 打つ手が 止まったら 描く */
  function kamiYoyaku() {
    kamiTokeiKesu();
    kamiTokei = global.setTimeout(function () { kamiTokei = null; kamiIkiru(); }, KAMI_MATSU);
  }
  /** ★今すぐ★（別の 1通に 替えた・入力の 画面に 入った）＝待っている 時計を 消してから */
  function kamiIma() { kamiTokeiKesu(); kamiIkiru(); }
  function kamiGamenNi() { var e = $('scr-edit'); return !!(e && e.classList.contains('active')); }
  /** 道2＝止める：表も裏も 前の 紙を 持たない・理由は 1つの 字 */
  function kamiTomeru(why) {
    kamiBan(null);
    kamiOmote(''); kamiUra('');
    kamiWhy = why || '紙が組めませんでした。';
    kamiNuri();
  }
  /** ★(omote, machi, kamiWhy) から 画面を 塗る 関数は これ 1つ★（taiketsu 7回目 止2） */
  function kamiNuri() {
    show($('pv-maku'), kamiMachi !== null);
    show($('pv-wrap'), kamiOmoteHtml !== '' || kamiMachi !== null);
    var p = $('paper-gate');
    if (p) {
      var g = kamiWhy ? { ok: false, why: kamiWhy } : paperGate();
      show(p, !g.ok); p.textContent = g.ok ? '' : g.why;
    }
    var obi = $('kami-obi');
    if (obi) {
      obi.disabled = kamiOmoteHtml === '';
      var t = $('kami-obi-t');
      if (t) t.textContent = kamiOmoteHtml !== '' ? '紙を見る ▲'
        : (kamiMachi !== null ? 'プレビュー作成中…'
          : '紙はまだ出ません' + ((p && p.textContent) ? '：' + p.textContent : ''));   /* ★止まった 理由も 帯に★（作成中とは 分ける） */
    }
    /* ★帯から 開いている 間に 描き直したら 窓も 同じ 全文へ★ */
    if (kamiObiAku && lookOpened() && kamiOmoteHtml !== '') {
      var lv = $('lv');
      if (lv && lv.srcdoc !== kamiOmoteHtml) { lv.onload = fitLook; lv.srcdoc = kamiOmoteHtml; global.setTimeout(fitLook, KAMI_KAE); }
    }
  }
  /** ★裏で 待っている 紙を 表へ★＝load と 260ms の どちらが 来ても、その番が まだ 待っている 時だけ 1回 */
  function kamiKaeru(n) {
    if (!kamiMachi || kamiMachi.n !== n) return;
    var omoteF = $('pv'), uraF = $('pv-ura');
    if (!omoteF || !uraF) return;
    var html = kamiMachi.html;
    /* ★中身を 入れ直さず id を 入れ替える★＝光らない（止14-8）。title・aria-hidden・tabindex も 一緒に */
    omoteF.id = 'pv-ura'; uraF.id = 'pv';
    var t0 = omoteF.getAttribute('title') || '', t1 = uraF.getAttribute('title') || '';
    omoteF.setAttribute('title', t1); uraF.setAttribute('title', t0);
    omoteF.setAttribute('aria-hidden', 'true'); omoteF.setAttribute('tabindex', '-1');
    uraF.removeAttribute('aria-hidden'); uraF.removeAttribute('tabindex');
    uraF.onload = kamiOnload; omoteF.onload = kamiOnload;
    kamiOmoteHtml = html;
    kamiBan(null);
    kamiUra('');                     /* ★入れ替えた 後の 新しい 裏は 空★ */
    kamiNuri();
    fitPreview();                    /* ★入れ替えの 直後にも 1回 縮め直す★（taiketsu 8回目 任3） */
  }
  function kamiOnload() {
    /* ★表の load では いつも 縮め直す★（id を 入れ替えると 表に なった 方にも 効く） */
    if (this.id === 'pv') { fitPreview(); return; }
    if (this.id === 'pv-ura' && kamiMachi && this.srcdoc === kamiMachi.html) {
      /* ★字体が 揃ってから 表へ★（打つたびに 代わりの 字が 一瞬 出ない）。遅い 電波は 260ms の 時計が 先に 入れ替える */
      var n = kamiMachi.n, d = this.contentDocument, fs = [];
      if (d && d.fonts && d.fonts.forEach) d.fonts.forEach(function (f) { fs.push(f.load()); });
      if (!fs.length) { kamiKaeru(n); return; }
      var go = function () { kamiKaeru(n); };
      Promise.all(fs).then(go, go);
    }
  }
  function kamiIkiru() {
    var v = S.cur;
    if (!v || v !== S.gamen || !kamiGamenNi()) return;              /* 道1 */
    var html;
    try {
      var g = paperGate();
      if (!g.ok) { kamiTomeru(g.why); return; }                      /* 道2 */
      var t = currentTax();
      if (!t || !t.ok) { kamiTomeru('中身がまだ整っていないので 紙は出せません。'); return; }
      var pi = paperInputOf(v, t);
      if (!pi) { kamiTomeru('中身がまだ整っていないので 紙は出せません。'); return; }
      var built = PAPER.build(pi);
      html = (typeof built === 'string') ? built : ((built && built.html) || '');
    } catch (e) { kamiTomeru('紙が組めませんでした（' + ((e && e.message) || e) + '）。'); return; }
    if (!html) { kamiTomeru('紙が組めませんでした。'); return; }
    kamiWhy = '';
    /* 道3＝★比べる 相手は 最後に 頼んだ 全文★（出ている 紙では ない・字の 長さで 比べない＝止14-6） */
    if (html === (kamiMachi ? kamiMachi.html : kamiOmoteHtml)) { kamiNuri(); return; }
    /* 道4 */
    var m = { n: 0, html: html };
    var n = kamiBan(m);
    m.n = n;
    var ura = $('pv-ura');
    if (ura) ura.onload = kamiOnload;
    kamiUra(html);
    kamiNuri();
    global.setTimeout(function () { kamiKaeru(n); }, KAMI_KAE);
  }
  /** ★別の 1通に 替えた 時だけ★ 表も裏も 空に する（fillEdit から・同じ 1通の 保存・発行では 消さない＝紙が 跳ばない） */
  function kamiBetsuNoIttsuu(v) {
    if (v === kamiNo) return;
    kamiNo = v;                      /* ★kamiNo を 書くのは ここ 1か所★ */
    kamiBan(null);
    kamiOmote(''); kamiUra('');
    kamiWhy = '';
    kamiNuri();
  }
  /** 帯「紙を見る」＝★lookPaper を 通さない★（今の 全文を そのまま 窓へ・ファイルを 作る ボタンは 出さない＝09-08 司さん「ここにいらん」） */
  function kamiObiHiraku() {
    if (kamiOmoteHtml === '') return;
    var v = S.cur;
    setText('lv-h', v ? ((v.no || '（未採番）') + '　' + partnerName(v)) : '紙の中身');
    box('lv-err', ''); box('lv-ok', '');
    var lv = $('lv');
    if (lv) { lv.onload = fitLook; lv.srcdoc = kamiOmoteHtml; }
    lookOpen(true);
    global.setTimeout(fitLook, KAMI_KAE);
  }

  /* doPreview（［中身を見る］・道5）は 12-21 SLIM-A で 消した＝紙は 打てば その場で 映る（道1〜4） */

  /* ★★2026-09-10 ブラウザの 印刷を 使うのを やめました★★
     司さん「印刷するのに ★この左下のやつ 消えてない★／
       なんで 他のアプリで ちゃんと やれとんのに 確認しながら やらんのど」
     ★実物で 確かめた★（司さんの 写真）＝出来た 紙の
       左下に「https://rakually.vercel.app/seikyu/」
       右下に「2026/09/11 12:53 ／ 1 / 1ページ」
     ＝これは ★ブラウザが 印刷の時に 勝手に 足す 頭と足★。
       ★CSS では 消せません★（端末の 印刷の 設定なので こちらから 触れない）。
       ＝お客さんに 渡す 請求書に ★うちの URL が 刷り込まれていた★。
     ★給与（kyuyo/meisai.html）は 前から これを 避けていた★
       「PDF保存=jsPDFで自前生成(A4ぴったり1ページ・ブラウザのフッター無し)。
         iOSのwebページ印刷は必ずURL/日付フッターが付き…ため不使用。」
     ⇒ ★うちも 自前の PDF を 開く★（PDFは もう 自前で 作れている＝doPdf）。
       印刷は その PDF の 共有ボタンから する。
     ★2026-11-09★ 印刷と 送るを「📄 印刷 / 送る」1つに した（見本 daikou-seikyu・司さん 10-29）＝名前を doPrint → doOkuru */
  function doOkuru(name, sumi) {
    doPdf(name, 'open', null, YOBI_OKURU, sumi);
  }

  /* ★自作PDF★（司さん 2026-08-30「自作PDFのやり方しか指示してないわ」）
     ・紙の形は ★今の紙のまま★（同じ PAPER.build を通す）
     ・落とすのは ★渡し口1本（FileOut.deliver）★＝ここで 自前に 落とさない
     ・★出せない時は 黙らない★（なぜ出せないかを 1行 出す） */
  /** ★PDFを 落とす／開く★（作り方は 1つ。最後の1歩だけ 違う）
   *  how = 'save'（落とす）／'open'（iPhoneのビューアで開く→共有からメール） */
  /** ★紙を PDF に して 出す 道は 1本★（2026-09-10）
   *  ＝請求書も 納品書も 領収書も ここを 通る。
   *    ★ブラウザの 印刷は 使わない★＝紙に URL と 日付が 刷り込まれる（司さんの 実物で 確認）。
   *  html … PAPER.build が 作った 紙 ／ how … 'open'（開く）/'save'（落とす）
   *  yobi … 画面に 出す 呼び名 ／ okId・errId … 知らせを 出す 箱 */
  /** ★共有に ファイルだけ 渡した 時の 知らせ★（司さん 2026-11-04「LINE に 開けん URL も 送られる」＝FileOut.sharePdf）
   *  共有で 出していない（開いた・落とした）時は null＝今までの 字を 使う */
  function shareMsg(o, yobi) {
    if (!o) return null;
    if (o.how === 'share') return o.cancelled
      ? (yobi + 'の 送り先を 選ぶ 画面を 閉じました（送っていません）。')
      : (yobi + 'を 渡しました（選んだ 先へ PDF と 何の紙かの 1行が 届きます）。');
    if (o.how === 'need-tap') return yobi + 'が できました。下の「送る・印刷する」を 押すと LINE・メール・プリントを 選べます。';
    return null;
  }
  var lastPaperHtml = '';        /* ★最後に PDF に した 紙★（見張りが 中身を 見る為） */
  /** ★共有に 添える 字1行★（司さん 11-06「B」＝「請求書 2026年10月分 〇〇株式会社 御中」）
   *  紙の 種類（納品書・領収書は 呼び名を 上書き）＋「◯年◯月分」の 行（打った字・無ければ 請求日の 前月）＋ あて先（敬称は 紙と 同じ addresseeOf）。
   *  ★金額は 入れない★（LINE の 一覧に 出る＝見られて 困る 人が 居る）。 */
  function shareTextFor(pi, kindLabel) {
    if (!pi || !pi.inv) return '';
    var inv = pi.inv;
    var label = kindLabel || DOC.docLabel(inv.doc_type || 'invoice');
    var lead = String((inv.data && inv.data.lead) || DOC.periodLabelOf(inv.issue_ymd) || '').trim();
    var a = DOC.addresseeOf(pi.partner || {});
    var ate = a.line2 ? (a.line1 ? a.line1 + ' ' : '') + a.line2 + a.honor2 : (a.line1 ? a.line1 + (a.honor1 ? ' ' + a.honor1 : '') : '');
    return [label, lead, ate].filter(function (x) { return x; }).join(' ');
  }
  /** ★「📄 印刷 / 送る」の 呼び名★（知らせの 字「PDFを 渡しました」等）＝前の「PDFを開く（送る）」と 同じ 'PDF' */
  var YOBI_OKURU = 'PDF';
  /** ★作っている 間は もう 1つ 作らない★（見本 exportInvoicePDF の btn.disabled・「PDF作成中…」と 同じ・2026-11-09 taiketsu 任1）
   *  ＝名前の 窓が 無くなり 2度押しで PDF が 2つ 出来る／iPhone は 2回目の 共有を 断られて blob を Safari で 開く 道に 戻った。
   *  押す物（印刷 / 送る・納品書・請求/集計の 印刷 / 送る）を 止め、字を「PDF作成中…」に。終われば 前の 形に 戻す */
  var PDF_CHU_BTNS = ['b-pdfopen', 'b-e-okuru', 'b-delivery', 'b-bk-pdf'];
  var pdfChu = null;
  function pdfChuHajime() {
    if (pdfChu) return false;
    pdfChu = PDF_CHU_BTNS.map(function (id) {
      var b = $(id); if (!b) return null;
      var moto = { b: b, d: b.disabled, t: b.innerHTML };   /* ★innerHTML で 戻す★＝<wbr>（決めた 折り所）を 落とさない（12-08 MIKIRE-ALL：戻した後 280px で 字の 途中で 割れた） */
      b.disabled = true; b.textContent = 'PDF作成中…';
      return moto;
    }).filter(function (x) { return x; });
    return true;
  }
  function pdfChuOwari() {
    var m = pdfChu; pdfChu = null;
    (m || []).forEach(function (x) { x.b.disabled = x.d; x.b.innerHTML = x.t; });
    try { applyPaperGate(); } catch (e) { /* 門は 次の 打鍵で 掛け直る */ }
  }
  /** ★PDF が 作れない 時の 字は ここ1つ★（請求書・まとめ・領収書）。
   *  部品・字体が 読めない＝もう1度 押せば 読み直す（画面を 開き直させない＝打ちかけを 失わせない）／ほかは 開き直し */
  function pdfDame(e, nani) {
    if (e && e.yomenai) return nani + 'が作れませんでした。PDFの 部品が 読めません。電波を 確かめて、この画面の まま もう1度 押してください。';
    return nani + 'が作れませんでした（' + (e && e.message) + '）。画面を 開き直して もう一度 お試しください。';
  }
  /** ★緑（okId）と 赤（errId）を 同時に 出さない★（請求書・まとめ・領収書の 3つの 口・12-24 叩き直しの 止め）
   *  始める 時＝前の「作れませんでした」だけ 消す（保存や 発行の 失敗の 赤は 残す）。窓を 移っていても 残らない よう 箱は 全部 見る */
  function pdfHajimeJi(okId, ji) {
    ['edit-err', 'lv-err', 'pay-err', 'bk-err'].forEach(function (id) {
      var el = $(id);
      if (el && /PDFが作れませんでした/.test(el.textContent || '')) { el.textContent = ''; show(el, false); }
    });
    box(okId, ji);
  }
  /** 作れなかった 時＝「作っています…」を 消してから 言う */
  function pdfDameJi(okId, errId, e, nani) { box(okId, ''); box(errId, pdfDame(e, nani)); }
  /* ═══ 紙を 作る 間・帯の 間に 発行／取り消しが 済んだら その 紙は 渡さない（2026-12-25 件KAMIMON）═══
     PDF を 作る 間に「発行する」を 押すと 番号が N→N+1 に 進み、N の 紙が 客へ・台帳は N+1 に なった。
     ★番号は 見ない★＝台帳の 番号が 動くのは 発行の 時だけ＝必ず 状態も 変わる（下書きの 番号の 打ち直しは 今まで通り 渡る） */
  function kamiGyo(id) {
    var g = id ? (S.invoices || []).filter(function (x) { return x && x.id === id; })[0] : null;
    return g ? DOC.statusOf(g) : '';
  }
  /** 紙を 組んだ 時の 控え（kamiMon に 渡す） */
  function kamiOshita(held) { return { held: held, jotai: DOC.statusOf(held), id: held.id || '', gyo: kamiGyo(held.id) }; }
  var KAMI_MACHI = '発行の 返事を 待って いるので、紙は 出して いません。返事の 後で もう一度 押してください。';
  var KAMI_KAWATTA = 'この 紙を 作る 間に 請求書が 発行 または 取り消しに なったので、紙は 出して いません。もう一度 押してください。';
  /** 渡して よければ ''・渡さない 時は その 訳の 字 */
  function kamiMon(o) {
    if (hakkoMachi(o.held)) return KAMI_MACHI;
    if (DOC.statusOf(o.held) !== o.jotai) return KAMI_KAWATTA;
    var ima = kamiGyo(o.id);
    if (o.gyo && ima && ima !== o.gyo) return KAMI_KAWATTA;   /* 写しで 開いた 1通・別の 端末の 発行 */
    return '';
  }
  /** ★画面の 上の 帯★＝どの 画面・かぶせの 上でも 見える。［閉じる］か 次の 印刷/送る・発行 まで 残る（recalc・fillEdit・loadList は 消さない） */
  function shiraseObi(text) {
    var b = $('shirase-obi'); if (!b) return;
    $('shirase-obi-t').textContent = text || '';
    b.classList.toggle('open', !!text);
  }
  /** 紙の ボタンを 押した 時＝前の 帯を 消し、返事待ちなら 断る（true＝断った） */
  function kamiOsuMae(held) {
    shiraseObi(held && hakkoMachi(held) ? KAMI_MACHI : '');
    return !!(held && hakkoMachi(held));
  }

  /* mon＝渡す 直前（と 帯を 押した 時）に 呼ぶ 門。字を 返したら 渡さない（請求書の 紙だけ・領収書は 無し） */
  function pdfDase(html, name, how, yobi, okId, errId, okuriJi, sumi, miruJi, toriKeshi, mon, held) {
    lastPaperHtml = String(html || '');
    var PDF = global.SeikyuPdf;
    if (!PDF) { box(errId, 'PDFを作る部品が読めていません。画面を開き直してください。'); return; }
    if (!pdfChuHajime()) { box(okId, 'PDFを作っています…（出来るまで 少し 待ってください）'); return; }
    /* how＝'open'（送る＝共有）／'view'（★未発行の 紙を 見るだけ＝共有に 渡さない★ 11-06）／'save'（落とす） */
    var open = (how === 'open' || how === 'view');
    pdfHajimeJi(okId, yobi + 'を作っています…（字を紙に埋め込むので 少し待ちます）');
    PDF.build(html, { base: '../' }).then(function (bytes) {
      var bad = PDF.lastBadImages ? PDF.lastBadImages() : [];
      var miss = PDF.lastMissing ? PDF.lastMissing() : [];
      var dame = mon ? mon() : '';
      if (dame) { box(okId, ''); shiraseObi(dame); return; }   /* 窓・共有・保存の 前＝「送った」印も 自動の 発行も 無し */
      /* 帯から 送れた 時＝印を 付けて 箱の 字も「渡しました」に（任a） */
      var tabiSumi = function () { kyouyuModotta(); if (typeof sumi === 'function') sumi(); box(okId, shareMsg({ how: 'share' }, yobi)); };
      /* ★下書きの 見るだけは iPhone・iPad で 共有へ（url 無し）・取り消した 紙は 今まで通り 見るだけ★（2026-11-16） */
      return (how === 'view' ? (toriKeshi ? OUT.pdfView(bytes, name) : OUT.pdfDraft(bytes, name, okuriJi, mon)) : open ? OUT.pdfOpen(bytes, name, okuriJi, tabiSumi, mon) : OUT.pdf(bytes, name)).then(function (r) {
        kyouyuNoAto(r);
        if (held && r && r.how === 'need-tap' && $('fo-share')) $('fo-share')._kami = held;   /* どの 1通の 帯か（発行を 押したら 消す） */
        /* ★「送った」印は 済んだ 時だけ★（見るだけ・やめた・帯で 待つ 時は 付けない＝帯で 送れたら onShared で 付く） */
        if (how !== 'view' && typeof sumi === 'function' && !(r && (r.cancelled || r.how === 'need-tap'))) sumi();
        /* ★見るだけ（未発行）の 知らせ★＝共有ボタンから 送れ とは 言わない（blob の 窓から 送ると LINE に 開けない URL が 届く・taiketsu 11-06 止4） */
        if (how === 'view') {
          /* ★共有の 画面に 出した（iPhone・iPad の 下書き）★＝まだ 発行していない 事を 言う。「送った」印は 付けない */
          if (r && (r.how === 'share' || r.how === 'need-tap')) {
            box(okId, (r.cancelled
              ? yobi + 'の 送り先を 選ぶ 画面を 閉じました（送っていません）。'
              : r.how === 'need-tap'
                ? yobi + '（' + (miruJi || '見るだけの 紙') + '）が できました。下の「送る・印刷する」を 押すと LINE・メール・プリントを 選べます。'
                : yobi + '（' + (miruJi || '見るだけの 紙') + '）を 共有の 画面に 出しました。')
              + '正式に 送る時は「発行する」を 押してから「印刷 / 送る」で 送ってください。'
              + (miss.length ? 'この字は 字体に無いので 〓 で出しました：' + miss.join('') : '')
              + (bad.length ? '出せなかった絵が ' + bad.length + '件 あります' : ''));
            return;
          }
          box(okId, ((r && r.fellBack)
            ? 'この端末では 新しい窓が開けなかったので、' + yobi + '（' + (miruJi || '見るだけの 紙') + '）を 落としました。'
            : (r && r.saved)
              ? yobi + '（' + (miruJi || '見るだけの 紙') + '）を 作りました。'
              : yobi + '（' + (miruJi || '見るだけの 紙') + '）を 開きました。')
            + (/取り消/.test(miruJi || '') ? '取り消した 紙は 送れません。' : '送る時は「発行する」を 押してから「印刷 / 送る」で 送ってください。')
            + (miss.length ? 'この字は 字体に無いので 〓 で出しました：' + miss.join('') : '')
            + (bad.length ? '出せなかった絵が ' + bad.length + '件 あります' : ''));
          return;
        }
        box(okId, (open
          ? (shareMsg(r, yobi) || akeJi(r, yobi))
          : yobi + 'を作りました。')
          + (miss.length ? 'この字は 字体に無いので 〓 で出しました：' + miss.join('') : '')
          + (bad.length ? '出せなかった絵が ' + bad.length + '件 あります' : ''));
      });
    }).catch(function (e) {
      /* ★逃げ道に ブラウザの 印刷を 出さない★＝紙に URL が 刷り込まれる */
      pdfDameJi(okId, errId, e, 'PDF');
    }).then(pdfChuOwari, pdfChuOwari);
  }
  /** ★開いた・保存した 時の 知らせ★（見本 exportInvoicePDF の 字と 同じ 中身・2026-11-09）
   *  PC＝新しい 窓（印刷・保存・送るは その画面から）／スマホ＝保存（開いた 画面の 共有から）／窓を 止められた＝落とした */
  function akeJi(r, yobi) {
    if (r && r.fellBack) return 'この端末では 新しい窓が開けなかったので、' + yobi + 'を 落としました。（ブラウザの ポップアップの設定を 見てください）';
    if (r && r.saved) return yobi + 'を 作りました（開いた 画面の 共有から 送る・プリント できます）。';
    return yobi + 'を 別の窓で 開きました（印刷・保存・送るは その画面から できます）。';
  }

  /* sumi＝共有（か 開く）が 済んだ 後に 呼ぶ（「送った」印）。やめた・帯で 待つ・作れなかった 時は 呼ばない */
  function doPdf(name, how, docKind, yobi, sumi) {
    if (kamiOsuMae(S.cur)) return;
    var pi = paperInput();
    if (!pi) { box('edit-err', '中身がまだ整っていないので、PDFが作れません。上の赤い印を直してください。'); return; }
    /* ★納品書は 同じ1通を 別の顔で出すだけ★（棚は増やさない） */
    var built = PAPER.build(Object.assign({}, pi, { title: name },
      docKind ? { docKind: docKind } : {}));
    /* ★未発行（下書き）の 1通は 送らず 見るだけ★（2026-11-06 コンサル談＝ダイコメの「確認」と 揃える）
       ＝「PDFを開く（送る）」「印刷」「納品書」でも 共有に 渡さず 今まで通り 開く。発行した 1通だけ 共有（LINE・メール・プリント）へ */
    /* ★「発行した」と 分かる 時だけ 送る★（下書き・取り消し・分からない 状態は 見るだけ＝止まる 側へ・taiketsu 11-06 任2） */
    /* ★紙が 出たら 自動で 発行★（2026-11-16 司さん「送るか印刷で 発行」・taiketsu 止6＝納品書(docKind)・見積・取り消しは 外す）
       ＝請求書の 下書きで、今の 発行と 同じ 検査（issueBlockReason）を 通る 時だけ。通らない 時は 今まで通り 見るだけ（発行しない）。
       「出た」＝共有で 送れた・窓が 開いた・保存した（やめた・作れなかった は 発行しない）。帯で 待つ 時は 送れた 時。 */
    /* ★確認の 窓の 後ろで 別の 1通を 打ちかけの 時は 発行しない★（発行の 描き直しで 打ちかけが 消える・taiketsu-naoshi 止1） */
    var held = S.cur, oshita = kamiOshita(held), mae = null;
    var jido = how === 'open' && !docKind && !!held && (held.doc_type || 'invoice') === 'invoice'
      && DOC.statusOf(held) === 'draft' && !issueBlockReason() && !(S.lookMae && S.lookMae.dirty);
    if (jido) {
      /* 紙を 作った 時の 中身（止4b〜f）＝発行の 直前に 同じか 見る。違えば 送った 紙と 発行後が ずれるので 発行しない */
      var katami = kamiKata(held);
      var sumi0 = sumi;
      sumi = function () {
        /* 別の 1通に 替わった 時の 訳は issue が 言う */
        if (S.cur === held && (!katami || kamiKata(held) !== katami)) {
          jidoShirase('紙を 出した 後に 中身が 変わったので 発行していません。送り直す 時は 入力の 画面で「発行する」を 押してから「印刷 / 送る」を 押してください。');
          return;
        }
        return issue({ auto: true, held: held }).catch(function (e) {
          jidoShirase('発行できませんでした（' + ((e && e.message) || '理由不明') + '）。入力の 画面で「発行する」を 押してください。');
        }).then(function () {
          /* ★「送った」印は 発行できた 後★（止7＝下書きの 間は 何も 付かない） */
          if (held.status === 'issued' && typeof sumi0 === 'function') sumi0();
        });
      };
      /* ★帯が 残って いる 間に 手で 発行した・入金が 読めた・別の 1通を 開いた★＝古い 紙を 送らない（送った 後に 比べても 遅い・2026-12-22 taiketsu 止1） */
      mae = function () {
        if (S.cur === held && DOC.statusOf(held) === 'draft' && katami && kamiKata(held) === katami) return '';
        return 'この PDF を 作った 後に 請求書が 変わったので 送って いません。閉じて もう一度「印刷 / 送る」を 押してください。';
      };
    } else if (how === 'open' && DOC.statusOf(S.cur) !== 'issued') how = 'view';
    var miruJi = (DOC.statusOf(S.cur) === 'void') ? '取り消した 見るだけの 紙' : 'まだ 発行していない 見るだけの 紙';
    pdfDase(built.html, name, how, yobi || (docKind === 'delivery' ? '納品書' : 'PDF'),
      'edit-ok', 'edit-err', shareTextFor(pi, docKind === 'delivery' ? '納品書' : null), sumi, miruJi, DOC.statusOf(S.cur) === 'void',
      function () { return kamiMon(oshita) || (mae ? mae() : ''); }, held);
  }

  function doExcel(name) {
    if (kamiOsuMae(S.cur)) return;
    var pi = paperInput(); if (!pi) return;
    /* ★自社のExcelを 覚えていれば そちらに 入れて出す★（覚えていなければ 今まで通り） */
    var oshita = kamiOshita(S.cur);
    var b = bookExcel(name, function () { return kamiMon(oshita); });
    if (b) {
      box('edit-ok', '自社の Excel に 入れています…');
      b.then(function (out) {
        box('edit-ok', '自社の Excel に 入れて 出しました（書いたセル ' + out.wrote.length + '個'
          + (out.skipped.length ? '／入れられなかった ' + out.skipped.length + '個' : '') + '）。');
      }).catch(function (e) {
        if (e && e.kamiStop) { box('edit-ok', ''); shiraseObi(e.message); return; }
        if (e && e.dedStop) { box('edit-ok', ''); box('edit-err', e.message); return; }
        box('edit-err', '自社の Excel に 入れられませんでした（' + (e && e.message) + '）。'
          + '設定の「自社の請求書（Excel）を使う」で 読み直してください。');
      });
      return;
    }
    var sheet = AOA.build(pi);
    OUT.excel(sheet, name)
      .then(function () { box('edit-ok', name + ' を保存しました。'); })
      .catch(function (e) { box('edit-err', 'Excelが出せませんでした（' + ((e && e.message) || 'error') + '）'); });
  }

  /* ── 保存・発行 ── */
  /* ★★入力の 欄を 読むのは「欄に 出ている 1通」だけ★★（2026-10-14 taiketsu）
     前は 一覧の「確認」「消す」が S.cur を 入れ替えた 後でも 欄を 読み、
     ★前の 1通の 番号・請求日・件名を 別の 1通へ 書いていた★（知らせ 0）。 */
  function collect() {
    var v = S.cur;
    if (!v || v !== S.gamen) return null;
    v.data.subject = $('e-subject').value;
    v.data.memo = $('e-memo').value;
    v.data.gensen = $('e-gensen').checked;
    v.no = $('e-no').value.trim();
    v.issue_ymd = $('e-issue').value || '';
    v.due_ymd = $('e-due').value || '';
    return v;
  }

  /* ★★打った物が 消えないように する★★（2026-09-10 専門家の 審査で 出た）
     ★実測で 分かった事★
       ・明細を 打つと S.dirty＝true を 立てるだけ。
         ★この印は 14か所で 書かれて 1か所も 読まれていなかった★。
       ・画面を 切り替える goScreen は 保存を 呼ばない。
       ・窓を 閉じる時の 保険（beforeunload）も 無い。
       ⇒ 明細を 5行 打って ★下タブに 指が 当たった 瞬間 消える★。
         下タブは 親指の すぐ下＝いちばん 当たりやすい 所。
     ★新しい 道具は 作らない★＝saveDraft は もう 在る。呼ぶ所を 3つ 足すだけ。
     ★打っている 最中に 倉庫へ 行かない★＝最後の 打鍵から 1.5秒 待つ。 */
  var jidoTimer = null;
  var JIDO_MACHI = 1500;
  /* tsukuruYoi … ★まだ 倉庫に 無い 紙を 新しく 作ってよいか★
       true  … 打鍵が 止まった時（人が 本当に 打っている）
       false … 画面を 変えた時・窓を 隠した時＝★もう在る 紙を 直すだけ★
               （ここで 作ると 触っただけの 空の紙が 一覧に 増える＝実測で 試験が 9本 落ちた） */
  /** ★発行済み・取り消し済みで 金額が 計算できない★＝しまうと 合計が 空 {} で 倉庫に 入る（下書きは 今まで通り しまう）
   *  ★控除が 読めない 時も 同じ★（taiketsu 10-30 1回 止1＝控除は TAX.compute に 入らないので t.ok は 真の まま、
   *    totalsOf が 控除 0・請求額＝控除前 で 書いていた） */
  function keisanDekinaiHakko(v, t) {
    return !!(v && v.status && v.status !== 'draft' && (!(t && t.ok) || currentDeduct() === null));
  }
  var KEISAN_DEKINAI = '金額が 計算できない 形の ままです。明細か 控除の 数に ならない 欄を 直すと しまいます';
  function jidoHozon(tsukuruYoi) {
    if (jidoTimer) { clearTimeout(jidoTimer); jidoTimer = null; }
    if (!S.dirty) return;
    /* ★出せる形に なっていない物は 触らない★＝日付も 番号も 無い間は しまわない
       （saveDraft が 赤い 知らせを 出してしまう） */
    var v = null;
    try { v = collect(); } catch (e) { return; }
    if (!v || !v.issue_ymd || !v.no) return;
    /* ★中身が 何も 無い 紙は しまわない★（2026-09-10）
       ＝質問カードを 1つ 押しただけで
         「（取引先が未選択）0円」の 下書きが 倉庫に たまっていた
         （司さんの 一覧の 絵に その行が 8件 並んでいた）。
       ★決め★
         ・★もう 倉庫に 在る 紙★（id が 在る）… いつでも しまう
           ＝人が 一度 保存した物は、その後の 直しを 落とさない。
         ・★まだ 倉庫に 無い 紙★… ★相手と 中身が そろってから★ しまう
           ＝新しい 空の紙を 勝手に 増やさない
             （ゆるく すると 一覧に 0円の 行が 増える。
               きつく すると 打った物を 落とす＝実測で 試験が 9本 落ちた）。 */
    var naka = (v.lines || []).some(function (l) {
      return String((l && l.name) || '').trim() || String((l && l.amount) || '').trim()
        || String((l && l.price) || '').trim();
    });
    if (!(S.cur && S.cur.id) && !(tsukuruYoi && v.partner_id && naka)) return;
    if (!S.store || !S.store.invoices || !S.store.invoices.saveDraft) return;
    /* ★★静かに しまう★★（2026-09-10）
       ★saveDraft を そのまま 呼ばない★＝あれは 終わった後に
         loadList → fillEdit で ★画面を 描き直す★。
         打っている 最中に 描き直すと ★指の下で 欄が 入れ替わる★（実測で 試験も 落ちた）。
       ⇒ ここは ★倉庫へ 書くだけ★。画面は 触らない。
         知らせも 出さない（人が 押していないので「保存しました」は 余計）。 */
    var t = null;
    try { t = recalc(); } catch (e) { return; }
    /* ★画面の 行は 詰めない★（2026-10-23 taiketsu 止2＝ここで S.cur.lines から 空行を 抜くと、画面は 描き直さないので
       行の 番号（data-i）が ずれ、空行に 打つと 次の 行が 黙って 消え／3行目に 打つと TypeError で しまえなかった）。
       ⇒ ★送る 物だけ 詰めた 写し★にする（打っている 欄の カーソルも 奪わない） */
    /* ★発行済み・取り消し済みは 計算できない 間 しまわない★（taiketsu 10-30 本番の 凍結 入れ替え前 止1）
       ＝ここで 合計を 空 {} に して 送ると、凍結が 3列に なった 倉庫は 通し、入金の 残り・繰越・源泉・集計が 空を 読む。
       12列の 凍結が たまたま 拒んで 塞いでいた 穴。打ち直しの 途中（「1万」「-」）で 手を 止めた だけで 起きる。
       知らせは recalc が edit-err に 出す（どの 行が 数に ならないか）。直れば 次の 打鍵で また しまう */
    if (keisanDekinaiHakko(v, t)) {
      /* ★画面を 出る 時（tsukuruYoi が 偽＝下タブ・別の 1通・複製・窓を 隠す）は 打った 値ごと 知らせを 残す★
         （taiketsu 10-30 1回 止2＝黙って 戻ると、一覧から 同じ 1通を 開き直した 時に 古い 行で 開いて 打ちかけが 消えた） */
      if (!tsukuruYoi) ochita(S.cur, { reason: KEISAN_DEKINAI });
      return;
    }
    v.totals = (t && t.ok) ? totalsOf(t) : {};
    var okuru = Object.assign({}, v, { lines: cleanLines(v.lines) });
    var okuttaCur = S.cur;
    var okuttaKata = hozonKata(v);    /* ★送った 時の 中身★（返事を 待つ 間に 打った 字を 見分ける・taiketsu 止A） */
    var okuttaGyo = gyoNoUtsushi(okuru);   /* ★送った 時の 14列の 写し★（返事の 後に 一覧へ 置く） */
    if (v.id && S.kieta && S.kieta[v.id]) return;
    /* ★発行の 返事を 待つ 1通は しまわない★（2026-10-25）＝下書きの まま 送ると 発行済みに 当たって 凍結に 拒まれ（偽の「取り消して 作り直して」）、
       id の 無い 1通なら 同じ 番号で 2通目を 作ろうとした。待つ 間に 打った 字は 発行の 返事の 後に 予約し直す（issue） */
    if (hakkoMachi(S.cur)) return;
    /* ★返事が 逆に 着いても 古い 方に 負けない★（taiketsu 3回 止1）＝並べずに すぐ 送る（並べると 返事の 来ない 1本で その 1通が 止まり、
       移った 後の 打ち足しが 消えた・taiketsu 4回）。代わりに ①一覧の 行は 一番 新しく 送った 分より 古い 返事を 置かない
       ②返事の 時に 画面が 送った 物と 違えば 印を 立てて 送り直す（倉庫に 当たる 順が 逆でも 最後は 画面の 中身に 揃う） */
    var okuriBan = ++S.okuriBan;
    try {
      okuriKaishi(okuttaCur);
      S.hozonChu = S.store.invoices.saveDraft(okuru, colsOf(okuru));
      S.hozonChu.then(function (r) {
        okuriOwari(okuttaCur);
        if (r && r.ok) {
          /* ★id は 送った 1通に 付ける★（返事の 前に 別の 1通を 見ても、戻った 時に id が 無いと 同じ番号で 2通目を 作ろうとした・taiketsu 10-23） */
          if (okuttaCur && !okuttaCur.id) okuttaCur.id = r.id;
          if (okuttaCur) okuttaCur._shimatta = okuttaKata;   /* ★倉庫に 入った 中身★（発行を 断られた 時に 積むかを 見る） */
          /* ★返事を 待つ 間に 打った 字は まだ 倉庫に 無い★（taiketsu 止A）＝送った 時と 同じ 中身の 時だけ 印を 落とす。
             違えば 印を 残して 次の 自動の しまいに 任せる */
          if (S.cur && S.cur === okuttaCur) {
            if (hozonKata(S.cur) === okuttaKata) S.dirty = false;
            else { S.dirty = true; jidoYoyaku(); }   /* ★印を 立てて 送り直す★（立てないと 次の しまいが 何も しなかった・taiketsu 3回） */
          }
          ichiranNiUtsusu(okuttaGyo, r.id, okuriBan);
          ochiKesu(okuttaCur); return;
        }
        ochita(okuttaCur, r);
      }).catch(function (e) { okuriOwari(okuttaCur); ochita(okuttaCur, { ok: false, reason: e && e.message }); });
    } catch (e) { okuriOwari(okuttaCur); ochita(okuttaCur, { ok: false, reason: e && e.message }); }
  }
  /* ★自動の しまいが 通ったら、手元の 一覧の その 行も 倉庫と 同じ 中身に する★（2026-10-25 指示役・taiketsu 6回 の 前から 在る 穴）
     ＝静かに しまうので 一覧は 読み直さない。前は 一覧の 行が 古い まま 残り、下タブで 一覧へ 出て 同じ 1通を 開くと
       古い 値（7000）で 開き、件名を 1文字 直すだけで 倉庫の 8000 を 7000 に 黙って 書き戻した（お金）。
     ・置くのは ★保存が 倉庫へ 書く 列だけ★（seikyu-store.js saveDraft と 同じ 14列）。
       送った日時・発行日時 等の 倉庫だけが 持つ 列と、手元だけの 印（_shimatta・_k）は 置かない
       （丸ごと 重ねると 送った日時が 古い 空で 上書きされ「まだ 渡していません」が 出た／手元の 印が 漏れて 発行を 断られた 時の 知らせが 消えた・taiketsu 止1・止2）
     ・一覧に まだ 無い 1通（新しく 作った 1通）は 足さない＝次に 読み直した 時に 出る
     ・一覧の 種類が 違う 時は 触らない */
  var KURA_NI_KAKU = ['doc_type', 'no', 'partner_id', 'issue_ymd', 'due_ymd', 'status', 'tax_mode', 'rounding',
    'lines', 'totals', 'snapshot', 'data', 'template_id', 'quote_from'];
  /* ★返事を 待っている 1通★（id ごと）＝返事の 前に 一覧から 同じ 1通を 開くと、古い 行の 写しで なく ★その 1通 そのもの★を 開く
     （写しで 開くと 古い 7000 で 開き、件名を 直すだけで 倉庫の 8000 を 7000 に 戻した・taiketsu 4回 止3）。
     手元の 印を 1通に 書かない（写しや 知らせに 漏れる）＝別の 置き場で 数で 持つ */
  var OKURI_CHU = [];
  S.okuriBan = 0; S.utsushitaBan = {}; S.utsushitaGyo = {}; S.henjiNo = 0; S.utsushitaHenji = {};
  function okuriKaishi(o) { if (o) OKURI_CHU.push(o); }
  function okuriOwari(o) { var i = OKURI_CHU.indexOf(o); if (i >= 0) OKURI_CHU.splice(i, 1); }
  function okuriChuNoId(id) {
    for (var i = OKURI_CHU.length - 1; i >= 0; i--) if (OKURI_CHU[i] && OKURI_CHU[i].id && OKURI_CHU[i].id === id) return OKURI_CHU[i];
    return null;
  }
  /* ★送る その時に 14列の 深い 写しを 取る★（返事を 待つ 間に 打った 字が 入らない・taiketsu 2回 止1＝
     返事の 時の 画面を 写すと 倉庫に 無い 番号が 一覧に 入り、偽の「取り消して 作り直して」に なった） */
  function gyoNoUtsushi(v) {
    var o = {};
    KURA_NI_KAKU.forEach(function (k) { if (v && (k in v)) o[k] = JSON.parse(JSON.stringify(v[k] === undefined ? null : v[k])); });
    return o;
  }
  /* hakkou＝true（発行の 返事・件8c）の 時だけ：下書きの 行にも 置く・行が 無ければ 先頭に 足す・取り消し済みには 置かない */
  function ichiranNiUtsusu(utsushi, id, ban, hakkou) {
    if (!id || !utsushi || !Array.isArray(S.invoices)) return;
    /* ★一番 新しく 送った 分より 古い 返事は 置かない★（返事が 逆に 着いた 時に 古い 方で 上書きしない） */
    if (ban) { if ((S.utsushitaBan[id] || 0) > ban) return; S.utsushitaBan[id] = ban; }
    /* ★倉庫に 入った 中身は 一覧の 行の 状態に 関わらず 覚える★（遅い 読み直しの 返事に 重ねる 為＝重ねるのは 読んだ 行と 状態が 合う 時だけ・loadList。
       発行の 直後は 一覧の 行が まだ 下書きで ここでは 置けないが、読み直した 発行済みの 行には 重ねる・taiketsu 6回 止1） */
    S.utsushitaGyo[id] = JSON.parse(JSON.stringify(utsushi));
    S.utsushitaHenji[id] = ++S.henjiNo;   /* 返事が 着いた 順（読み直しの 返事と 比べる） */
    var shurui = utsushi.doc_type || 'invoice';
    /* ★毎回 新しい 配列★（2026-12-22 件3）＝choubo は 同じ 配列なら 前の 帳簿を 返す。
       前は 行だけ 替え、相手を 直した 紙の 入金が 前の 相手に 付いた まま 36,000 が 66,000 で 固まった */
    var kae = function (gyou) {
      for (var i = 0; i < gyou.length; i++) {
        if (!gyou[i] || gyou[i].id !== id) continue;
        /* ★倉庫の 方が 先に 進んで いたら 置かない★（taiketsu 5回 止A・止B）＝返事を 待つ 間に 発行・取り消し・読み直しで 一覧の 行の 状態が
           送った 時と 変わって いれば、その 行の 方が 新しい（置くと 発行済みが 下書きに・取り消し済みが 発行済みに 戻り、集計と 繰越が ずれた） */
        var ima = String(gyou[i].status || 'draft');
        if (ima !== String(utsushi.status || 'draft') && !(hakkou && ima === 'draft')) return null;
        var n = gyou.slice();
        n[i] = Object.assign({}, gyou[i], JSON.parse(JSON.stringify(utsushi)));
        return n;
      }
      return hakkou ? [Object.assign({ id: id }, JSON.parse(JSON.stringify(utsushi)))].concat(gyou) : null;
    };
    var mae = S.invoices, ato = (shurui === (S.listKind || S.docType || 'invoice')) ? kae(mae) : null;
    /* ★一覧が 見積の 時は 帳簿の 元（billInv）が 別の 配列★＝そちらも 替える */
    var bato = (S.billInv !== mae && Array.isArray(S.billInv) && shurui === 'invoice') ? kae(S.billInv) : null;
    if (bato) S.billInv = bato;
    if (ato) {
      if (S.billInv === mae) S.billInv = ato;
      if (S.quotes === mae) S.quotes = ato;
      S.invoices = ato;
    }
    /* ★発行の 前に 始まった 棚の 読みは 捨てる★（遅れて 着くと 下書きに 戻した）。まだ 読めて いなければ 読み直す（読み込み中の まま 残さない） */
    if (hakkou && shurui === 'invoice') { if (S.billOk === true) _billNo++; else loadBillInv(); }
    if (ato || bato) kurikoshiEgaku();
  }
  /* ★★しまえなかった事を 黙らない★★（2026-10-14 指示役・taiketsu）
     ＝倉庫が 発行済みの 直しを 拒むと ★自動の しまいは 黙って 落ち★、画面は 直した値・紙と 台帳は 古い値の まま だった。
     ★決め★
       ・字は ★送った 1通（v）★ から 作る＝返事が 遅れて 別の 1通を 開いていても、その 1通に 付けない
       ・★1通ごとに 覚える（S.ochita[鍵]）★＝鍵は id、まだ id の 無い 新しい 1通は その場の 印（_k）。
         専用の 箱（edit-ochita・list-ochita）に 出し、recalc・loadList では 消さない
       ・★打った 値も 一緒に 覚える★＝一覧から 開き直すと ★打った 値の まま★ 開く（倉庫の 古い値で 上書きしない）。
         ＝「保存」を 押せば ★打った 値で★ もう一度 試す。知らせが 消えるのは ★その 1通の 保存が 通った 時だけ★
         （前は 開き直すと 古い値に 戻り、何も 直さず「保存」で「保存しました」と 出て 知らせも 消えた・taiketsu 10-14）
       ・分かれ道は 倉庫の 文言でなく ★errcode 23514 と 送った 1通の 状態★ */
  function ochiKey(cur) {
    if (!cur) return '';
    if (cur.id) return cur.id;
    if (!cur._k) cur._k = 'k' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    return cur._k;
  }
  function ochita(cur, r) {
    cur = cur || {};
    r = r || {};
    if (S.cur === cur) box('edit-ok', '');
    S.ochita = S.ochita || {};
    S.ochita[ochiKey(cur)] = { bun: hozonOchiBun(cur, r) + ' この直しは クラウドに 入っていないので、再読み込みすると 消えます。', dare: ochiDare(cur), v: JSON.parse(JSON.stringify(cur)) };
    drawOchita();
  }
  function ochiKesu(cur) {
    if (!S.ochita) return;
    var n = 0;
    [cur && cur._k, cur && cur.id].forEach(function (k) { if (k && S.ochita[k]) { delete S.ochita[k]; n++; } });
    if (n) drawOchita();
  }
  /* どの 1通か（番号は 出さない 紙も 在るので 相手と 請求日で 言う） */
  function ochiDare(v) {
    var nm = '';
    try { nm = partnerName(v) || ''; } catch (e) { nm = ''; }
    return (nm || '（取引先 未選択）') + '・' + (v.issue_ymd || '日付なし');
  }
  function drawOchita() {
    var o = S.ochita || {};
    var ed = $('edit-ochita');
    if (ed) {
      var mine = S.cur && ((S.cur.id && o[S.cur.id]) || (S.cur._k && o[S.cur._k]));
      ed.textContent = mine ? mine.bun : '';
      ed.style.display = mine ? '' : 'none';
    }
    var li = $('list-ochita');
    if (li) {
      var ks = Object.keys(o);
      li.textContent = ks.map(function (k) { return '【' + o[k].dare + '】' + o[k].bun; }).join('\n');
      li.style.whiteSpace = 'pre-line';
      li.style.display = ks.length ? '' : 'none';
    }
  }
  /* ★番号を 出すか★＝紙と 同じ 重ね方（PAPER.noDasu）。読めない 時は 出さない（漏れない 側） */
  function noDasuOf(v) {
    try { return !!PAPER.noDasu({ inv: v, theme: themeOf(v), style: settings().paperStyle }); } catch (e) { return false; }
  }
  /* ★保存が 落ちた 時の 字★（自動・押した時 共通の 1か所）
     ・番号は ★倉庫が 持っている 番号（倉庫の 字の no=）★ を、紙が 番号を 出す 時だけ。打ちかけの 番号は 出さない
     ・倉庫の 字（no=…）は そのまま 出さない */
  function hozonOchiBun(v, r) {
    v = v || {}; r = r || {};
    var raw = String(r.reason || '');
    var m = /no=(\S+)/.exec(raw);
    var kuraNo = m ? m[1] : '';
    var why = raw.replace(/\s*[:：]\s*no=.*$/, '');
    var bango = (kuraNo && noDasuOf(v)) ? '（番号 ' + kuraNo + '）' : '';
    var kori = String(r.code || '') === '23514' && (v.status === 'issued' || v.status === 'void');
    var mae = '出す紙（PDF・印刷・Excel）と 一覧は、まだ 前の 値の ままです。';
    if (r.dup) return '直した内容は まだ 保存されていません。この番号は 既に 使われています。別の番号にしてください。';
    /* ★番号を 変えて 拒まれた★＝取り消しは 要らない（3列の 凍結でも 番号は 変えられない）。元に 戻せば 通る */
    var kura = null;
    for (var i = 0; i < (S.invoices || []).length; i++) if (v.id && S.invoices[i].id === v.id) kura = S.invoices[i];
    if (kori && kura && String(kura.no || '') !== String(v.no || '')) {
      return '直した内容は 保存されていません' + bango + '。発行した後の 番号は 変えられません。'
        + mae + '番号を 元に 戻して（「変える」の 後の「自動」でも 戻ります）、もう一度 保存してください。';
    }
    if (kori && v.status === 'void') {
      return '直した内容は 保存されていません' + bango + '。取り消し済みの請求書なので、クラウドが この直しを 受け付けませんでした。'
        + mae + '直した内容で 出すには、「複製」で 新しく 作り直してください。';
    }
    if (kori) {
      return '直した内容は 保存されていません' + bango + '。発行済みの請求書なので、クラウドが この直しを 受け付けませんでした。'
        + mae + '直した内容で 出すには、この請求書を「取り消し」にして、新しく 作り直してください。';
    }
    return '直した内容は まだ 保存されていません' + bango + '（' + (why || '理由不明') + '）。「保存」を押して もう一度 試してください。';
  }
  /* 打っている 間は 先延ばし、手が 止まったら しまう */
  /* ★入力の 画面の 上で 1通を 入れ替える 前に（複製・見積→請求）、前の 1通を その 1通の id へ しまう★（打った物を 黙って 捨てない）
     落ちても 1通ごとの 知らせ（S.ochita）に 打った 値ごと 残る。
     ★入れ替えは 止めない★＝今の 倉庫（08-18 版の 凍結）では 発行済みの 保存が 必ず 落ちるので、止めると どの 1通も 開けなくなる。
       凍結を 3列に 流した 後に「落ちたら 入れ替えない」へ 戻すかを もう一度 叩く（指示役 10-14）。 */
  function maeWoShimau() {
    if (jidoTimer) { clearTimeout(jidoTimer); jidoTimer = null; }
    try { jidoHozon(); } catch (e) { /* 落ちても 入れ替えは 進める（知らせは ochita が 出す） */ }
  }
  function jidoYoyaku() {
    if (jidoTimer) clearTimeout(jidoTimer);
    jidoTimer = setTimeout(function () { jidoTimer = null; jidoHozon(true); }, JIDO_MACHI);
  }

  /* ★書く 操作を 始めたら「…できています」の 印を 消す★（2026-10-14 taiketsu 本番前）＝前は 後の 保存が 落ちても
     「保存は できています」が 残り、倉庫は 5000・画面は 7000 の まま 閉じ得た。通れば loadList が また 立てる */
  function atoKesu() { if (S.listAto) { S.listAto = false; drawYomenai(); } }
  function saveDraft() {
    atoKesu();
    var v = collect();
    if (!v) { box('edit-err', '入力の画面と 中身が 合っていないので 保存しませんでした。一覧の「修正」から 開き直してください。'); return Promise.resolve(); }
    if (v.id && S.kieta && S.kieta[v.id]) { box('edit-err', 'この下書きは 削除しました。'); return Promise.resolve(); }
    /* ★発行の 返事を 待つ 1通は 下書きで 送らない★（taiketsu 10-25 止2＝発行済みに 当たって 偽の「取り消して 作り直して」／
       id の 無い 1通は 偽の「番号は 既に 使われています」）。打った 字は 発行の 返事の 後に 自動で しまう */
    if (hakkoMachi(S.cur)) { box('edit-err', '発行の 返事を 待っています。直した 内容が あれば、返事の 後に 保存します。'); return Promise.resolve(); }
    var t = recalc();
    /* ★発行済み・取り消し済みは 計算できない 間 しまわない★（jidoHozon と 同じ 門・taiketsu 10-30 止1） */
    if (keisanDekinaiHakko(v, t)) {
      box('edit-err', ((t && t.errors && t.errors.length) ? t.errors.join('\n') + '\n' : '')
        + '発行済みの 請求書は、金額が 計算できる 形に なるまで 保存しません（合計を 空に しない為）。' + KEISAN_DEKINAI + '。');
      return Promise.resolve();
    }
    var motoGyo = (v.lines || []).length;
    v.lines = cleanLines(v.lines);
    /* ★詰めたら その場で 描き直す★（行の 番号を 中身と 合わせる・taiketsu 止2）＝押したのは「保存」なので 打っている 欄は 無い */
    if (v.lines.length !== motoGyo) renderLines();
    v.totals = (t && t.ok) ? totalsOf(t) : {};
    if (!v.issue_ymd) { box('edit-err', '請求日を入れてください（下書きでも日付は要ります）。'); return Promise.resolve(); }
    if (!v.no) { box('edit-err', '請求番号が空です。「自動」に戻すか、自分で番号を入れてください。'); return Promise.resolve(); }
    box('edit-err', '');
    box('edit-ok', '');               // ★前の「保存しました」を 残さない★（落ちた時に 並んで 出ていた・taiketsu 10-14）
    var okuttaCur = S.cur;
    var okuttaKata = hozonKata(v);    /* ★送った 時の 中身★（返事を 待つ 間に 打った 字を 見分ける・taiketsu 止1） */
    var okuttaGyo = gyoNoUtsushi(v);  /* ★送った 時の 14列の 写し★（v は 画面の 1通 そのもの＝返事の 後に 写すと 待つ 間に 打った 字が 入った） */
    var okuriBan = ++S.okuriBan;
    okuriKaishi(okuttaCur);
    var pr = Promise.resolve().then(function () { return S.store.invoices.saveDraft(v, colsOf(v)); });
    S.hozonChu = pr;
    return pr.then(function (r) {
      okuriOwari(okuttaCur);
      if (!r || !r.ok) {
        if (r && r.dup) { box('edit-err', 'この番号（' + v.no + '）は既に使われています。別の番号にしてください。'); return; }
        ochita(okuttaCur, r);
        return;
      }
      ochiKesu(okuttaCur);
      /* ★返事の 前に 別の 1通へ 移ると 下で 読み直しを 飛ばす★＝一覧の 行は ここで 倉庫と 同じに する（taiketsu 10-26 D） */
      ichiranNiUtsusu(okuttaGyo, r.id, okuriBan);
      if (okuttaCur && !okuttaCur.id) okuttaCur.id = r.id;   // ★id は 送った 1通に 付ける★（taiketsu 10-23）
      if (okuttaCur) okuttaCur._shimatta = okuttaKata;
      if (S.cur !== okuttaCur) return;   // 返事の 前に 別の 1通を 開いた＝今の 画面には 付けない
      S.cur.id = r.id;
      /* ★返事を 待つ 間に 打った 字は まだ 倉庫に 無い★（taiketsu 止1）＝送った 時と 同じ 中身の 時だけ
         「しまえた」に して 終えた 印を 付ける。違えば 打ちかけの まま（自動の しまいに 任せる） */
      if (hozonKata(S.cur) === okuttaKata) {
        S.dirty = false;
        owattaOboe(S.cur);             /* ★人が 保存を 終えた 1通★（次の「入力」は 白紙・owattaNoMama） */
      } else { S.dirty = true; jidoYoyaku(); }
      /* ★言葉は 状態なりに★（2026-09-09 いつでも直せるように したので
         発行済みを 直した時に「下書きを保存しました」と 出ると 嘘に なる）。 */
      box('edit-ok', (S.cur.status === 'issued' ? '直した内容を 保存しました（番号 ' + (S.cur.no || '') + ' は そのままです）。'
        : S.cur.status === 'void' ? '取り消し済みの 中身を 保存しました。'
          : '下書きを保存しました。'));
      /* ★入金の かぶせが 出ている 間は 描かない★（止5＝入れ替えた 1通で 入力を 描き、lookMae も 消えた）。閉じた 時に payClose が 合計を 描き直す */
      return loadList({ ato: true }).then(function () { if (!payOpened()) fillEdit(); });
    }, function (e) { okuriOwari(okuttaCur); ochita(okuttaCur, { ok: false, reason: e && e.message }); });
  }

  /* ═══ ★「発行する」が押せない理由★ ═══
     うちの決まり（2026-08-12・指示役が書き直した物）:
       ・その画面の ★主役の操作★ が塞がっている → ★出す。灰色にして理由をボタンの中★
         （隠すと「機能が消えた」と見える）
       ・その状態に ★存在しない操作★（下書きに「取り消す」等） → ★出さない★
     発行するは この画面の主役なので ★隠さず、押せない理由を中に入れる★。

     ★理由の言葉は DOC.validateInvoice が持っている物をそのまま使う★
     （押す前と押した後で違う言い方をしない＝同じ状態を2か所で別々に判定しない）。
     戻り: null（押せる）／ 短い理由の文字列 */
  function issueBlockReason() {
    var v = S.cur;
    if (!v) return '中身がありません';
    if (locked()) return null;                    // 発行済み＝この操作は「存在しない」＝出さない側
    if (S.orgReadOk === false) return '自社情報が読めません';
    /* ★繰越を 数えられない＝止める★（司さん 10-04「計算できなければ止めて警告」）＝訳は 3つに 分けて 言う */
    var lw = listWhy(v);
    if (lw) return lw === 'shurui' ? '一覧が' + DOC.docLabel(S.listKind) + 'です' : lw === 'yomikomi' ? '一覧を読み込み中' : '一覧が読めません';
    var t;
    try { t = currentTax(); } catch (e) { return '計算できません'; }
    if (!t || !t.ok) return '明細を直してください';
    var cb = carryBlock();                          /* ★押した 後の issue() と 同じ 判じ★（taiketsu 11-04 止3） */
    if (cb) return cb.short;
    var chk = DOC.validateInvoice({
      inv: Object.assign({}, v, { lines: cleanLines(v.lines) }),
      /* ★打たれたそのままの行も渡す★＝品名だけ空の行を「黙って捨てる」のをやめる */
      rawLines: v.lines,
      /* ★発行は 生きている 相手だけ★（taiketsu 10-23 止1）＝partnerById は 消した 相手の 名前も 返す（一覧・紙の 名前用）。
         消した 相手の 下書きは 前と 同じく「取引先がマスタに見つかりません」で 止める（番号も 使わない）。 */
      partner: ptLive(v.partner_id),
      org: { data: S.org || {} },
    });
    if (chk.ok) return null;
    return chk.errors[0] || '発行できません';     // ★1つ目だけ★（ボタンに全部は入らない）
  }

  /** 「発行する」の見た目を、押せるか押せないかで塗り直す */
  function drawIssueButton() {
    drawYomenaiIn('edit-yomenai', 'edit-yomenai-t');   /* ★押せない 訳と 直し方を 入力の 画面にも★（2026-10-13） */
    var b = $('b-issue'); if (!b) return;
    var why = issueBlockReason();
    b.disabled = !!why;
    b.textContent = why ? ('発行する（' + why + '）') : '発行する';
    b.title = why || '';
    drawAfterIssue();          /* ★発行した後は「紙を見る」が 出る★ */
  }

  /* opt.auto＝「印刷 / 送る」で 紙が 出た 後の 自動の 発行（2026-11-16 司さん「送るか印刷で 発行にしろ」）。
     ・opt.held＝押した 時の 1通（確認の 写しでも 良い）＝今の S.cur と 同じ 物の 時だけ 発行（別の 1通を 発行しない・taiketsu 11-16 止2）
     ・確認の 窓から 開いた 別の 1通（S.cur≠S.gamen）は 欄を 読まず その 写しを そのまま 発行（止1）
     ・状態が 下書きの 時だけ（止3）・番号は 進めない（止4a＝送った 紙の 番号と 変わるため） */
  function issue(opt) {
    var auto = !!(opt && opt.auto === true);
    /* ★断りの知らせ★＝自動の 発行の 時は 窓を 閉じた 後の 客にも 見える よう 一覧の 箱にも 出す（taiketsu 11-17 止2 の 残り） */
    function say(text) { if (auto) jidoShirase(text); else box('edit-err', text); }
    if (auto && (!opt.held || S.cur !== opt.held || DOC.statusOf(S.cur) !== 'draft')) {
      jidoShirase('紙は 出しましたが、開いている 1通が 変わったので 発行していません。発行する 時は 入力の 画面で「発行する」を 押してください。');
      return Promise.resolve();
    }
    atoKesu();
    shiraseObi('');
    /* ★押せない時は何もしない（歯止め。見た目＝灰色だけで守らない）★
       ここで断る時の言葉は ★下の元の検査がそのまま出す★。
       ボタンの中の短い理由と、押した後の長い説明を ★別々に書かない★
       （同じ状態を2か所で別々に判定すると、必ずどこかで食い違う）。 */
    if (issueBlockReason()) { /* 下の検査が理由を出す */ }
    var v = (auto && S.cur !== S.gamen) ? S.cur : collect();
    if (!v) { say('入力の画面と 中身が 合っていないので 発行しませんでした。一覧の「修正」から 開き直してください。'); return Promise.resolve(); }
    var mieta = S.mieta;             /* ★押した 時に 見えていた 繰越★（下の recalc が 書き換える 前に 取る） */
    var t = recalc();
    if (!t || !t.ok) { say('計算が通らないので発行できません。上の赤い印を直してください。'); return Promise.resolve(); }
    // ★自社情報が読めていないまま発行しない（写しに空の自社が固まる＝直せない紙になる）
    if (S.orgReadOk === false) {
      say('会社の情報が読めていないので発行できません。一覧の「もう一度読み込む」を押してから、もう一度お試しください。');
      return Promise.resolve();
    }
    /* ★一覧が 読めて いない まま 発行しない★＝前回の 請求が 見えず ★繰越が 黙って 消えた 紙★ が 写しに 固まる（10-13 taiketsu：60000 が 10000） */
    var lw2 = listWhy(v);
    if (lw2) {
      var kl2 = DOC.docLabel(v.doc_type || 'invoice');
      say(lw2 === 'shurui'
        ? ('一覧が ' + DOC.docLabel(S.listKind) + ' になっているので発行できません（この' + kl2 + 'の前回の繰越を数えられないため）。一覧で ' + kl2 + ' に戻してから、もう一度お試しください。')
        : lw2 === 'yomikomi'
          ? (kl2 + 'の一覧を読み込み中なので、まだ発行できません（前回の請求からの繰越を数えるため）。読み込めてから、もう一度お試しください。')
          : (kl2 + 'の一覧が読めていないので発行できません（前回の請求からの繰越を数えられないため）。一覧の「もう一度読み込む」を押してから、もう一度お試しください。'));
      return Promise.resolve();
    }
    /* ★止めて 警告★（司さん 10-25）＝取り消した 紙の 入金と 返金が 両方 ある 取引先は、繰越を 数えられないので 発行しない */
    /* ★入金が 読めていない 時も 止める★（2026-11-04）＝判じは carryBlock 1本（ボタンの 灰色と 同じ） */
    var cb = carryBlock();
    if (cb) { say(cb.long); return Promise.resolve(); }
    /* ★発行は 生きている 相手だけ★（taiketsu 10-23 止1・上の issueBlockReason と 同じ 判じ） */
    var p = ptLive(v.partner_id);
    var chk = DOC.validateInvoice({ inv: Object.assign({}, v, { lines: cleanLines(v.lines) }), rawLines: v.lines, partner: p, org: { data: S.org || {} } });
    if (!chk.ok) { say(chk.errors.join('\n')); box('edit-warn', ''); return Promise.resolve(); }
    /* ★箱は 上の recalc で 直っている＝2度目は 通る★。自動の 発行は 紙を 出した 後の jidoKata が 見る */
    if (!auto && S.cur === S.gamen && (!mieta || mieta.cur !== S.cur || mieta.kuri !== kuriKata(currentCarry()))) {
      say(KURI_KAWATTA); return Promise.resolve();
    }
    box('edit-warn', chk.warnings.join('\n'));
    box('edit-err', '');

    var at = new Date().toISOString();
    var orgData = Object.assign({}, S.org || {}, { bank: settings().bank });
    var tplId = v.template_id || settings().template;
    var spec = colsOf(v);
    var snap = DOC.snapshotOf({
      at: at, partner: p, org: { data: orgData }, tax: t, templateId: tplId, cols: spec,
    });
    /* ★源泉と繰越も写しに固める★
       繰越は「その時 読めていた入金」で出した数字。あとで入金が入っても、
       出してしまった紙は変わってはいけない（＝写しから読む）。
       源泉も同じ。率が将来変わっても、出した紙の金額は動かない。 */
    var gen = currentGensen();
    var car = currentCarry();
    if (gen && gen.on) snap.gensen = GENSEN.snapshotOf(gen);
    if (car) snap.carry = CARRY.snapshotOf(car);
    snap.kao = 2;   /* 紙の 描き方の 印（themeOf が 読む） */
    var row = Object.assign({}, v, {
      lines: cleanLines(v.lines),
      totals: totalsOf(t),
      snapshot: snap, template_id: tplId,
    });
    /* ★押した 時の 深い 写しを 送る★（件8c）＝data を 画面と 分け合うと、押した 後に 打った 字の 一部だけが 倉庫に 入った */
    row = JSON.parse(JSON.stringify(row));
    var okuttaGyo = null, okuriBan = 0, nushi = null;   /* 送った 時の 14列・番・ログインの 持ち主 */
    /* ★返事の 後は 送った 1通（hakko）に 付ける★（返事の 前に 一覧で 別の 1通を 開くと、その 1通に 発行の 番号が 付き、
       発行済みの 明細が 別の 1通の 明細で 上書きされた・taiketsu 10-23） */
    var hakko = S.cur;
    var hakkoKata = nakamiKata(v);    /* ★送った 時の 中身★（taiketsu 止1） */
    /* ★★発行と 自動の しまいを ぶつけない★★（2026-10-25 指示役・実測 3つ）
       ①打ち直して すぐ 発行＝予約の しまいが 発行済みに 下書きで 当たり、凍結に 拒まれて 偽の「取り消して 作り直して」が 残った
       ②id の 無い 1通を すぐ 発行＝予約の しまいが 同じ 番号で 2通目を 作ろうとして 偽の「この番号は 既に 使われています」
       ③最初の しまいの 返事待ちに 発行＝下書きと 発行済みの ★2通★（番号が 1つ 進む）＝後で 下書きを 発行すると 二重の 請求
       ⇒ 予約を 消す・発行の 返事まで この 1通の 自動の しまいを 止める・しまいの 返事を 待って、返った id で 発行する。
       ★2度 押しも 通さない★（返事の 前の 2度目は id が 無く、番号を 進めて 2通 発行した） */
    if (S.hakkoChu) { say('発行の 返事を 待っています。少し 待ってから、もう一度 お試しください。'); return Promise.resolve(); }
    if (jidoTimer) { clearTimeout(jidoTimer); jidoTimer = null; }
    S.hakkoChu = hakko;
    S.hakkoNo = row.no;
    /* ★その 1通の 紙の 帯が 残って いれば 消す★（発行で 番号が 進むと 帯の 紙は 古い・別の 1通や 領収書の 帯は 触らない） */
    var tabi = $('fo-share');
    if (tabi && tabi._kami && hakkoMachi(tabi._kami)) tabi.parentNode.removeChild(tabi);
    var maeDirty = S.dirty;           /* 押した 時に 打ちかけ だったか */
    var owari = function () {
      if (S.hakkoChu === hakko) { S.hakkoChu = null; S.hakkoNo = ''; }
      /* 一覧に 出した「返事を 待っています」は 返事が 来たら 消す（断られた 時は 一覧を 読み直さないので 残り続けた・taiketsu 5回 止2） */
      var le = $('list-err');
      if (le && /発行の 返事を 待っています/.test(le.textContent)) box('list-err', '');
    };
    /* ★待つ 間に 打った 字を 黙って 捨てない★（taiketsu 10-25 止1）＝この 1通の 自動の しまいは 止めて あるので、
       返事の 前に 別の 1通へ 移ると 誰も しまわなかった。今の 1通なら 予約し直す・別の 1通なら 打った 値ごと
       「まだ 保存されていません」に 残す（開き直すと その 値で 戻る。合計は その 1通を 開いて 数え直すので ここでは しまわない） */
    var nokosu = function (why, kakita) {
      if (S.cur === hakko) { if (S.dirty) jidoYoyaku(); return; }
      /* 倉庫に 無い 中身か＝発行できた 時は 発行で 送った 中身と、断られた 時は 最後に しまえた 中身と 比べる
         （打っていない 1通に 偽の「まだ 保存されていません」を 積まない・taiketsu 10-25 任意1） */
      var mada = nakamiKata(hakko) !== hakkoKata || (!kakita && maeDirty && hozonKata(hakko) !== hakko._shimatta);
      if (mada) ochita(hakko, { ok: false, reason: why });
    };
    return Promise.resolve(S.hozonChu).then(function () { return null; }, function () { return null; }).then(function () {
      if (!row.id && hakko.id) row.id = hakko.id;   /* ★しまいが 付けた id★＝その 下書きを 発行済みに する（2通に しない） */
      okuttaGyo = gyoNoUtsushi(row); okuriBan = ++S.okuriBan; nushi = S.mochinushi;
      return S.store.invoices.issue(row, at, auto ? { noBump: true } : undefined);
    }).then(function (r) {
      owari();
      if (!r || !r.ok) {
        say('発行できませんでした（' + ((r && r.reason) || '理由不明') + '）'
          + (auto ? '。紙は もう 出しています＝送った 紙の 番号は そのままです。入力の 画面で 番号を 直して「発行する」を 押してください。' : ''));
        nokosu('発行できなかったため', false);   /* 待つ 間に 打った 字は 下書きと して しまう */
        return;
      }
      hakko.id = r.id; hakko.no = r.no; hakko.status = 'issued'; hakko.issued_at = at;
      ochiKesu(hakko);                 // ★発行で 中身も 倉庫に 入った＝「まだ 保存されていません」を 残さない★（taiketsu 10-14）
      hakko.snapshot = snap; hakko.totals = row.totals;
      /* ★一覧の 読み直しを 待たずに 手元の 行も 発行済みに する★（件8c）＝読みが 遅い・落ちる 間、一覧の「確認」から 台帳 77,000 なのに 古い 66,000 の 紙を 渡せた。
         ★上の 番号・状態・写し・合計を 入れた 後★（前に 置くと 出した 1通が 自分を 前回に 数える）・別の 人で 入り直して いたら 触らない */
      if (r.id && r.no && S.mochinushi === nushi) {
        okuttaGyo.no = r.no; okuttaGyo.status = 'issued'; okuttaGyo.issued_at = at;
        ichiranNiUtsusu(okuttaGyo, r.id, okuriBan, true);
        renderList();
      }
      /* ★発行を 終えた 1通★（中身は 発行で 全部 倉庫に 入った＝次の「入力」は 白紙・owattaNoMama） */
      /* ★返事を 待つ 間に 打った 字は 発行の 中に 入っていない★（taiketsu 止1）＝送った 時と 同じ 中身の 時だけ
         終えた 印を 付けて「しまえた」に する。違えば 打ちかけの まま＝自動の しまいで 倉庫へ 送る */
      var onaji = nakamiKata(hakko) === hakkoKata;
      if (onaji) {
        owattaOboe(hakko);
        if (S.cur === hakko) S.dirty = false;
      } else if (S.cur === hakko) { S.dirty = true; jidoYoyaku(); }
      if (S.cur !== hakko) nokosu('発行の 返事を 待つ 間に 直したため', true);
      box('edit-ok', (auto ? '紙を 出したので ' : '') + '請求書 ' + r.no + ' を発行しました。'
        + (r.bumped ? '（同じ番号が先に使われていたので ' + r.bumped + ' つ進めました）' : '')
        /* ★固まるのは 番号だけ★（中身は あとからでも 直せる） */
        + ' 中身は あとからでも 直せます。');
      /* ★次の 一手★＝入力の［印刷 / 送る］（fillEdit → lockInputs が 発行済みで 出す・12-21 SLIM-A） */
      return loadList({ ato: DOC.docLabel(v.doc_type || 'invoice') + ' ' + r.no + ' の 発行は できています（一覧に 出るのは 読み込めてから です）。' }).then(function () { if (S.cur === hakko) fillEdit(); });
    }, function (e) {
      owari();
      say('発行できませんでした（' + ((e && e.message) || '理由不明') + '）');
      nokosu('発行できなかったため', false);
    });
  }

  function voidIt() {
    atoKesu();
    var v = S.cur;
    if (hakkoMachi(v)) { box('edit-err', '発行の 返事を 待っています。少し 待ってから、もう一度 お試しください。'); return Promise.resolve(); }
    if (!DOC.canVoid(v)) return Promise.resolve();
    if (!global.confirm('請求書 ' + (v.no || '') + ' を取り消しますか？\n（中身は残ります。番号は他で使えません）')) return Promise.resolve();
    return S.store.invoices.voidIt(v.id, new Date().toISOString()).then(function (r) {
      if (!r.ok) {
        var msg = '取り消せませんでした（' + r.reason + '）';
        box('edit-err', msg);
        /* ★取り消せなかった時は 読み直して 見える 所に 字を 出す★（taiketsu 11-16 止3）＝一覧から 押した 時は edit-err が 見えない／
           別の 端末で 先に 取り消された 1通なら 一覧の 行も「取消済」に 揃える（入力画面の 古い「発行済」を 残すと 次の 保存が 倉庫に 弾かれる） */
        return loadList().then(function () {
          var fresh = null;
          for (var i = 0; i < S.invoices.length; i++) if (S.invoices[i].id === v.id) fresh = S.invoices[i];
          if (fresh && fresh.status === 'void') v.status = 'void';
          var ido = (S.cur === v && S.gamen === v);
          if (ido && v.status === 'void') fillEdit();
          if (!ido) box('list-err', msg);
        });
      }
      v.status = 'void';               // ★送った 1通に 付ける★（返事の 前に 別の 1通を 開いても その 1通を「取り消し済」に しない・taiketsu 10-23）
      /* ★どの 1通を 取り消したかを 言う★（一覧から 別の 1通を 取り消すと、入力に 出ている 別の 1通の 上に「取り消しました。」だけが 残り、その 1通を 取り消したと 読めた・taiketsu 10-23） */
      box('edit-ok', DOC.docLabel(v.doc_type || 'invoice') + ' ' + (v.no || '（未採番）') + ' を取り消しました。');
      return loadList({ ato: '取り消しは できています（一覧に 出るのは 読み込めてから です）。' }).then(function () { if (S.cur === v && S.gamen === v) fillEdit(); });   // ★欄に 出ている 1通の 時だけ 描く★（一覧から 別の 1通を 取り消すと 入金の 打ちかけが 消えた・taiketsu 10-23）
    });
  }

  function removeDraft() {
    atoKesu();
    var v = S.cur;
    /* ★発行の 返事を 待つ 1通は 消さない★（消すのが 後に 当たると 0行で「消せた」に なり、消した 印で その 発行済みが 直せなくなった・taiketsu 3回 止1） */
    if (hakkoMachi(v)) { box('edit-err', '発行の 返事を 待っています。少し 待ってから、もう一度 お試しください。'); return Promise.resolve(); }
    if (!(DOC.canDelete(v) && v.id)) return Promise.resolve();
    if (!global.confirm('この下書きを削除しますか？')) return Promise.resolve();
    /* ★消した 下書きが 生き返らない様に★（2026-10-14 taiketsu）
       前は 打って すぐ 消すと、予約して あった しまいが 消した 後に upsert して 生き返らせた */
    S.kieta = S.kieta || {};
    S.kieta[v.id] = true;
    var chu = S.hozonChu;
    return Promise.resolve(chu).then(function () { return null; }, function () { return null; }).then(function () {
      return S.store.invoices.removeDraft(v.id);
    }).then(function (r) {
      if (!r.ok) { delete S.kieta[v.id]; box('edit-err', '削除できませんでした（' + r.reason + '）'); return; }
      ochiKesu(v);
      return loadList({ ato: '下書きは 消せています（一覧から 消えるのは 読み込めてから です）。' }).then(function () { goScreen('scr-list'); });
    });
  }

  /* ═══ 様式（テンプレ）を選ぶ ═══
     ★変わるのは見た目だけ。金額は1円も動かない（seikyu-templates.js が守る）★ */
  /** ★様式は 絵で選ぶ★（司さん 2026-08-31「テンプレ選ぶ所も分かりにくい」
   *  ＝字だけの札では ★何が違うか 分からない★。入力の見本と ★同じ物★を 設定にも出す。
   *  ★見本は 本物の紙★（作り物の絵を置かない）。 */
  /* ═══ 型3つ＋［No.］［備考］［控除］（TPL-KIRIKAE・2026-12-21 司さん）═══
     ★見本は 決まった 数字で 描く★（下書きに 依らない＝アカウントで 違って 見えない）。
     ★24組とも 押すと その様式を 選ぶ★（TPL24-B・倉庫へは［保存］で 入る）。 */
  /* ★今 見せている 組（tkKumi）と その組を 起こした 様式 id（tkMoto）は host ごとに 持つ★（会社と 取引先で 混ざらない・TPL-AITE C2） */
  /* ★見本の 中身は ここ1か所★＝［テンプレ］の 絵と 下の 大きい 紙が 同じ 明細・同じ 控除に なる。
     控除は 様式の theme.dedHead が 在る 時だけ（印の 位置決めは theme を 渡さない＝控除なし）。 */
  function mihonNaka(theme, ymd, id) {
    var ln = [
      { name: '（見本）作業費', qty: '1', unit: '式', price: '30000', rate: 10, memo: '（見本）現場A' },
      { name: '（見本）材料費', qty: '5', unit: '個', price: '1200', rate: 10, memo: '（見本）現場B' },
      { name: '（見本）交通費', qty: '1', unit: '式', price: '2000', rate: 10, memo: '（見本）現場A' },
    ];
    var tx = TAX.compute({ lines: ln, taxMode: 'exclusive', rounding: 'floor' });
    var ded = !!(theme && theme.dedHead);
    return Object.assign({}, ded ? { deductLines: DED_MIHON, deduct: DED_MIHON_KEI } : {}, {
      inv: { no: '（見本）', issue_ymd: ymd, kind: 'invoice', lines: ln,
        totals: { grandTotal: tx.grandTotal }, data: ded ? { deductions: DED_MIHON } : {}, template_id: id || '' },
      tax: tx, partner: { name: '（取引先）', honor: '御中' },
    });
  }
  function kumiMihonHtml(t) {
    return fitInFrame(PAPER.build(Object.assign(mihonNaka(t.theme, '2026-12-01', t.id), {
      org: Object.assign({}, S.org || {}, { bank: settings().bank || '（見本）銀行 ◯◯支店 普通 1234567' }),
      template: t, templateId: t.id || '', theme: t.theme,
      cols: COLS.normalizeSpec(t.cols),
    })).html);
  }
  function renderTplKumi(host, current, onPick) {
    if (!host.tkKumi || host.tkMoto !== current) { host.tkKumi = TPL.kumiOf(current); host.tkMoto = current; }
    var c = host.tkKumi;
    var segB = function (on, attr, txt) {
      return '<button class="seg-b' + (on ? ' on' : '') + '" type="button" ' + attr
        + ' aria-pressed="' + (on ? 'true' : 'false') + '">' + esc(txt) + '</button>';
    };
    var sw = function (key, nm) {
      return '<div class="tk-sw"><span class="tk-sw-k">' + esc(nm) + '</span>'
        + '<div class="seg tk-seg">' + segB(c[key], 'data-tk-sw="' + key + '" data-v="1"', 'あり')
        + segB(!c[key], 'data-tk-sw="' + key + '" data-v="0"', 'なし') + '</div></div>';
    };
    /* ★ボタンは 小さく まとめ、紙の 見本の 全体を 同時に 見せる★（司さん 2026-12-26・TPL-MIRU）
       ★前の 見本は 新しい 紙が 描けてから 外す★＝押した 時に 白く 抜けない・枠が 縮まず 画面が 飛ばない。
       新しい iframe を 先頭に 入れる＝.tk-shot iframe は いつも 今の 組。前の 物は 後ろ（上に 重なる）。 */
    var bt = host.querySelector('.tk-bt'), shot = host.querySelector('.tk-shot');
    if (!bt || !shot) {
      host.innerHTML = '<div class="tk-bt"></div><div class="tpl-shot tk-shot"></div>';
      bt = host.querySelector('.tk-bt'); shot = host.querySelector('.tk-shot');
    }
    var fo = document.activeElement, foSel = '';
    if (fo && bt.contains(fo)) {
      foSel = fo.hasAttribute('data-tk-kata') ? '[data-tk-kata="' + fo.getAttribute('data-tk-kata') + '"]'
        : '[data-tk-sw="' + fo.getAttribute('data-tk-sw') + '"][data-v="' + fo.getAttribute('data-v') + '"]';
    }
    bt.innerHTML = '<div class="seg tk-kata">' + TPL.kataList().map(function (k) {
        return segB(k.k === c.kata, 'data-tk-kata="' + k.k + '"', k.label);
      }).join('') + '</div>'
      + '<div class="tk-sws">' + sw('no', 'No.') + sw('memo', '備考') + sw('koujo', '控除') + '</div>';
    if (foSel) { var fb = bt.querySelector(foSel); if (fb) { try { fb.focus({ preventScroll: true }); } catch (e) { /* 端末差 */ } } }
    var html = kumiMihonHtml(TPL.kumiTemplate(c)), mae = shot.querySelector('iframe');
    if (!mae || mae.srcdoc !== html) {
      var f = document.createElement('iframe');
      f.setAttribute('title', '選んだ組の見本'); f.setAttribute('tabindex', '-1');
      f.style.width = '100%'; f.style.height = '100%';
      f.onload = function () { while (f.nextSibling) shot.removeChild(f.nextSibling); };
      f.srcdoc = html;
      shot.insertBefore(f, shot.firstChild);
    }
    var ato = function () {
      var nid = TPL.kumiId(c);
      if (nid !== current) { host.tkMoto = nid; onPick(nid); return; }
      /* ★今の 様式の 組を もう1度 押した＝前の 札と 同じく「今 これを 選んだ」を 覚える★（tpl-kiku-ui G4b） */
      onPick(nid);
      renderTplKumi(host, current, onPick);
    };
    Array.prototype.forEach.call(host.querySelectorAll('[data-tk-kata]'), function (b) {
      b.onclick = function () { c.kata = b.getAttribute('data-tk-kata'); ato(); };
    });
    Array.prototype.forEach.call(host.querySelectorAll('[data-tk-sw]'), function (b) {
      b.onclick = function () { c[b.getAttribute('data-tk-sw')] = b.getAttribute('data-v') === '1'; ato(); };
    });
  }

  function renderTplSeg(hostId, noteId, current, onPick, disabled) {
    var host = $(hostId); if (!host) return;
    /* ★設定の様式は 型＋切り替えで 選ぶ★（押せない時＝発行済みは 今まで通り 字の札のまま） */
    if (hostId === 's-tpl' && !disabled) {
      host.className = 'tpl-kumi';
      renderTplKumi(host, current, onPick);
      if (noteId) setText(noteId, '');            /* 説明は 札の中に 書いてある＝2回 言わない */
      /* ★今の紙を 1行で★（2026-09-10＝6枚の 絵は 畳んだ 中） */
      setText('s-tpl-now', TPL.getOrDefault(current).label);
      drawTplPtList();
      return;
    }
    host.innerHTML = TPL.list().map(function (t) {
      return '<button class="seg-b' + (t.id === current ? ' on' : '') + '" type="button" data-tpl="'
        + esc(t.id) + '"' + (disabled ? ' disabled' : '') + '>' + esc(t.label) + '</button>';
    }).join('');
    var cur = TPL.getOrDefault(current);
    /* ★同じ事を2回 言わない★
       「見た目だけ・金額は変わらない」は 画面に固定の1行として書いてある。
       ここは ★選んだ様式が どういう形か★ だけを言う。 */
    if (noteId) setText(noteId, cur.note);
    Array.prototype.forEach.call(host.querySelectorAll('[data-tpl]'), function (b) {
      b.onclick = function () { onPick(b.getAttribute('data-tpl')); };
    });
  }

  /* ═══ 列の編集（★どんな項目にも対応する所★） ═══ */
  function editCols() {
    /* ★★列の 直し場は 設定だけ★★（2026-10-24 taiketsu 叩き4回目 止1）
       ＝直すのは ★会社の列★ か ★この相手だけの列★ の どちらか。★今の1通（S.cur）には 書かない★。
       ★前の作り★ … 「設定の 画面で ない 時は 今の1通の data.cols を 返す（無ければ 書く）」だった。
         ところが 設定の 下タブは fillSettings を ★goScreen より 先★に 呼ぶ（入力の 画面が まだ active）ので、
         設定へ 行くだけで ★今の1通に 列が 書き込まれ★、A社（相手だけの列＝現場名つき）で 作り始めて
         設定へ 1度 行き、戻って B社を 選ぶと ★B の紙に A の「現場名」★（発行で 写しに 固まる）。
         列を 直す 部品（col-list）は 設定にしか 無い＝入力の 画面から ここへ 来る 道は もう 無い。
       ⇒ 画面を 見て 分けるのを やめ、★設定で 選んでいる 相手★だけで 決める。
         今の1通の 紙の列は colsOf が その場で 決める（相手 → 会社 → 様式）。 */
    var pid = $('s-partner') && $('s-partner').value;
    var pOwn = pid ? SCOPE.partnerPaper(partnerById(pid)) : {};
    if (pOwn.cols && pOwn.cols.items && pOwn.cols.items.length) return koumokuKoko(pOwn.cols);
    var s = settings();
    if (!S.org) S.org = {};
    if (!S.org.invoiceCols) S.org.invoiceCols = COLS.normalizeSpec(s.cols || TPL.getOrDefault(s.template).cols);
    return koumokuKoko(S.org.invoiceCols);
  }
  /** ★列を 直す 部品は 返した 物を その場で 書き換える★＝見出しを「項目」に 直すのも その物の 上で（KOUMOKU）。
   *  倉庫へは 人が［保存］した 時だけ 入る（ここでは 書かない） */
  function koumokuKoko(spec) {
    var k = COLS.koumokuNi(spec);
    if (k.items.join('\u0001') !== spec.items.join('\u0001')) {
      spec.items = k.items; spec.widths = k.widths; spec.aligns = k.aligns;
      if (spec.roles) spec.roles = k.roles;
    }
    return spec;
  }

  function renderColEditor() {
    drawSetPaper();                       /* ★列を触ったら 紙も 変える★ */
    var host = $('col-list'); if (!host) return;
    var spec = COLS.normalizeSpec(editCols());
    var w = COLS.widthsOf(spec.items, spec.widths);
    host.innerHTML = spec.items.map(function (k, i) {
      var role = COLS.roleOf(k);
      var raw = Number(spec.widths[k]);
      if (!Number.isFinite(raw)) raw = COLS.BASE_W[k] || 80;
      var al = COLS.alignOf(spec, k);
      return '<div class="col-row" data-col="' + esc(k) + '">'
        + '<span class="col-name">' + esc(k)
        + '<span class="col-role">' + (role ? '（計算に使う）' : '（自由な列）') + '</span></span>'
        + '<button class="mini" type="button" data-mv="-1"' + (i === 0 ? ' disabled' : '') + ' aria-label="左へ">←</button>'
        + '<button class="mini" type="button" data-mv="1"' + (i === spec.items.length - 1 ? ' disabled' : '') + ' aria-label="右へ">→</button>'
        + '<span class="col-gap"></span>'
        + '<button class="mini" type="button" data-w="-8" aria-label="幅を狭く">−</button>'
        + '<span class="col-w">' + Math.round(raw) + '</span>'
        + '<button class="mini" type="button" data-w="8" aria-label="幅を広く">＋</button>'
        + '<span class="col-w" style="color:#6E6E6E">' + w[i].toFixed(1) + '%</span>'
        + '<span class="col-gap"></span>'
        + ['left', 'center', 'right'].map(function (a) {
          return '<button class="mini' + (al === a ? ' on' : '') + '" type="button" data-al="' + a + '">' + ALIGN_LABEL[a] + '</button>';
        }).join('')
        + '<span class="col-gap"></span>'
        + '<button class="l-del" type="button" data-cdel="1" aria-label="この列を消す">×</button>'
        + '</div>';
    }).join('');

    Array.prototype.forEach.call(host.querySelectorAll('.col-row'), function (row) {
      var col = row.getAttribute('data-col');
      Array.prototype.forEach.call(row.querySelectorAll('[data-mv]'), function (b) {
        b.onclick = function () { moveCol(col, +b.getAttribute('data-mv')); };
      });
      Array.prototype.forEach.call(row.querySelectorAll('[data-w]'), function (b) {
        b.onclick = function () { widthCol(col, +b.getAttribute('data-w')); };
      });
      Array.prototype.forEach.call(row.querySelectorAll('[data-al]'), function (b) {
        b.onclick = function () { alignCol(col, b.getAttribute('data-al')); };
      });
      var del = row.querySelector('[data-cdel]');
      if (del) del.onclick = function () { removeCol(col); };
    });

    var errs = COLS.validate(spec.items);
    box('col-err', errs.join(' '));
    setText('col-why', '幅は ' + COLS.MIN_W + '〜' + COLS.MAX_W + ' の間だけ。並べた幅の比率で紙に割り付けるので、'
      + '列を何本足しても紙からはみ出しません（今 ' + spec.items.length + ' 本／最大 ' + COLS.MAX_COLS + ' 本）。');
  }

  function afterColChange() {
    box('col-ok', '');
    renderColEditor();
    if (S.cur && !locked()) { renderLines(); recalc(); lockInputs(); }
  }
  function moveCol(col, d) {
    var spec = editCols();
    var i = spec.items.indexOf(col);
    var j = i + d;
    if (i < 0 || j < 0 || j >= spec.items.length) return;
    spec.items.splice(j, 0, spec.items.splice(i, 1)[0]);
    afterColChange();
  }
  function widthCol(col, d) {
    var spec = editCols();
    spec.widths = COLS.bumpWidth(spec.widths, col, d);
    afterColChange();
  }
  function alignCol(col, a) {
    var spec = editCols();
    spec.aligns[col] = a;
    afterColChange();
  }
  function removeCol(col) {
    var spec = editCols();
    if (spec.items.length <= 1) { box('col-err', '列を全部は消せません（1本は残ります）。'); return; }
    spec.items = spec.items.filter(function (k) { return k !== col; });
    delete spec.widths[col]; delete spec.aligns[col];
    afterColChange();
  }
  function addCol() {
    var name = String($('col-new').value || '').trim();
    var spec = editCols();
    var next = spec.items.concat([name]);
    var errs = COLS.validate(next);
    if (errs.length) { box('col-err', errs.join(' ')); return; }
    spec.items = next;
    $('col-new').value = '';
    box('col-err', '');
    afterColChange();
    box('col-ok', '「' + name + '」の列を足しました。金額と消費税は変わっていません。');
  }
  function resetCols() {
    var s = settings();
    var t = TPL.getOrDefault(s.template);
    var spec = editCols();
    var fresh = COLS.normalizeSpec(t.cols);
    spec.items = fresh.items; spec.widths = fresh.widths; spec.aligns = fresh.aligns;
    box('col-err', '');
    afterColChange();
    box('col-ok', '「' + t.label + '」の既定の列に戻しました。');
  }

  /* ═══ 角印（会社の印） ═══
     ★決まりは seikyu-doc.js（使える種類・上限・大きさ）★。ここは画面の配線だけ。
     ★画像は data URL で持つ＝Blob を作らない（落とす口は js/file-out.js の1本だけ）★ */
  var sealPending = null;   // 選んだばかりでまだ保存していない画像
  /* ★入れた判子の形から 当てた大きさ★（司さん 2026-08-30
     「個人の苗字の判子の大きさと 角印の判子の大きさも 自動で選別してるか？」）
     ＝★当てて見せるだけ★。人が その場で 直せる（うちの決まり「聞いてあげる。埋めさせない」）。 */
  var sealGuess = null;

  /* ★倉庫に 白い地の 判子が 残っていたら 自動で 透かす★（2026-09-09 司さん
     「判子が ★自動で 透過されない★から 背景が 邪魔になる」）
     ★実測（scripts/_hakaru-hanko.mjs）★
       白い地の 判子を ★今 入れれば 透ける★（白 83%→0%／透け 0%→74%）。
       ＝白抜きの 道具は 効いている。効いていないのは
       ★道具を 入れた 2026-08-30 より 前に 保存した 判子★＝倉庫に 白い四角のまま 残っている。
       今までは ★入れ直さないと 直らなかった★。
     ⇒ 設定を 開いた時に 1度だけ 見て、白い地なら 透かして 下見に 出す。
     ★倉庫は 触らない★＝下見に 出して「保存を押すと…」と 言うだけ
       （決めるのは 司さん＝勝手に 会社の 判子を 書き換えない）。 */
  var sealAutoDone = false;
  function sealAutoTouka() {
    if (sealAutoDone) return Promise.resolve(false);
    var SEAL = global.SeikyuSeal;
    var url = (S.org || {}).sealDataUrl || '';
    if (!SEAL || !SEAL.shiroiKa || !url || sealPending) return Promise.resolve(false);
    sealAutoDone = true;                 /* ★1度だけ★（開くたびに 何度も 言わない） */
    return SEAL.shiroiKa(url).then(function (r) {
      if (!r || !r.shiroi) return false;
      return SEAL.prepare(url).then(function (p) {
        var next = p && p.dataUrl;
        if (!next || next === url) return false;
        var chk = DOC.validateSeal(next);
        if (!chk.ok) { box('seal-err', chk.reason); return false; }
        sealPending = next;
        fillSeal();
        box('seal-ok', '前に 入れた 判子の 白い背景を 透かしました'
          + '（白かった所 ' + r.shiro + '%）。「保存」を押すと 紙に 出ます。');
        return true;
      });
    }).catch(function () { return false; });
  }

  function fillSeal() {
    var d = S.org || {};
    var url = sealPending || d.sealDataUrl || '';
    var pv = $('seal-pv');
    if (url) { pv.src = url; show(pv, true); show($('seal-none'), false); }
    else { pv.removeAttribute('src'); show(pv, false); show($('seal-none'), true); }
    /* ★当てた大きさが在る時は それを出す★（保存前の下見の間だけ） */
    $('seal-mm').value = DOC.sealSizeMm(sealGuess ? sealGuess.mm : d.sealSizeMm);
    /* ★印の場所★（司さん 2026-08-31「場所は自由に変えれんのか？」）
       ＝紙の左上からの mm。★空＝いつもの場所（社名に重ねる）＝これが 既定★。
       ★倉庫に 決めた場所が 在れば それを 画面へ戻す★
         （2026-08-31 実測で 抜けていた＝一度 決めた場所が 開き直すと 消え、
           そのまま保存すると ★決めた場所が 黙って 消えた★） */
    if (!sealTouched) {
      sealXY = {
        x: DOC.sealXY(d.sealX, d.sealSizeMm, 'x'),
        y: DOC.sealXY(d.sealY, d.sealSizeMm, 'y'),
      };
    }
    if ($('seal-x')) $('seal-x').value = (sealXY.x === null ? '' : sealXY.x);
    if ($('seal-y')) $('seal-y').value = (sealXY.y === null ? '' : sealXY.y);
    drawSealStage();
    drawSetPaper();
    setText('seal-why', (sealGuess ? sealGuess.why + '（違う時は 上の数を 直してください）' : '')
      + '大きさは ' + DOC.SEAL_MIN_MM + '〜' + DOC.SEAL_MAX_MM + 'mm の間だけ（既定 '
      + DOC.SEAL_DEFAULT_MM + 'mm）。'
      /* ★同じ事を 2度 書かない★＝写真の 大きさ・撮り方は
         ★カードの 上の 3つの 箇条書き★（index.html の .seal-tips）に 書いた。 */
      + '発行した時の印は写しに残るので、あとで印を替えても出した紙は変わりません。');
    $('b-seal-clear').disabled = !(d.sealDataUrl || sealPending);
  }

  /* ═══ ★印の場所を 紙の上で 決める★ ═══
     （司さん 2026-08-31「そこも違うかないか？ 場所は自由に変えれんのか？」）
     ★決まった置き方を 選ばせるのを やめた★＝本物の紙の絵の上で ★つまんで動かす★。
     ・場所は 紙の左上からの mm（seikyu-doc.sealXY が 唯一の正＝紙から出ない所に 収める）
     ・空（未設定）＝いつもの場所（社名に重ねる）＝黙って 見た目を 変えない
     ・★紙の絵は 本物★（PAPER.build で作った紙を そのまま縮める。作り物の絵を置かない） */
  var sealXY = { x: null, y: null };
  /* ★人が 触ったか★＝触った後は 倉庫の値で 上書きしない（打ちかけを 消さない） */
  var sealTouched = false;

  function sealXYRead() {
    var d = S.org || {};
    var mm = DOC.sealSizeMm($('seal-mm') ? $('seal-mm').value : d.sealSizeMm);
    return {
      x: DOC.sealXY($('seal-x') ? $('seal-x').value : d.sealX, mm, 'x'),
      y: DOC.sealXY($('seal-y') ? $('seal-y').value : d.sealY, mm, 'y'),
    };
  }
  /** 紙の絵を 描き直す（印は 絵の上に 別に置く＝つまめる様に） */
  function drawSealStage() {
    var stage = $('seal-stage'), fr = $('seal-paper'), img = $('seal-drag');
    if (!stage || !fr || !img) return;
    var d = S.org || {};
    var url = sealPending || d.sealDataUrl || '';
    show(stage, !!url);
    if ($('b-seal-home')) show($('b-seal-home'), !!url);
    if (!url) { setText('seal-pos-why', ''); return; }
    var mm = DOC.sealSizeMm($('seal-mm') ? $('seal-mm').value : d.sealSizeMm);
    var free = (sealXY.x !== null && sealXY.y !== null);
    /* ★紙は 印なしで描く★＝つまむ印は 絵の上に 置く（二重に出さない）。
       ★未設定の時だけ 紙に 印を入れる★＝いつもの場所が そのまま 見える。 */
    var org = Object.assign({}, d, { bank: settings().bank },
      sealPending ? { sealDataUrl: sealPending } : {},
      free ? { sealDataUrl: '' } : {});
    var html = sealPaperHtml(org);
    /* ★同じ物かは 全文で 比べる★（字の 長さで 比べると、長さが 同じで 中身の 違う 紙を「同じ」として 描かなかった＝taiketsu 止14-6）
       data-h は「描いた」印だけ（消すと 次は 必ず 描く） */
    if (!(fr.getAttribute('data-h') === '1' && fr.srcdoc === html)) {
      fr.setAttribute('data-h', '1');
      fr.srcdoc = html;
    }
    show(img, free);
    if (!free) {
      setText('seal-pos-why', 'いつもの場所（社名に重ねる）です。紙の絵を 押すか、'
        + '下の欄に mm を入れると、そこへ動かせます。');
      img.removeAttribute('src');
      return;
    }
    img.src = url;
    var w = stage.clientWidth || 300, h = stage.clientHeight || Math.round(w * 297 / 210);
    var px = w / DOC.PAPER_W_MM, py = h / DOC.PAPER_H_MM;
    img.style.width = (mm * px) + 'px';
    img.style.height = (mm * py) + 'px';
    img.style.left = (sealXY.x * px) + 'px';
    img.style.top = (sealXY.y * py) + 'px';
    setText('seal-pos-why', '紙の左から ' + sealXY.x + 'mm ／ 上から ' + sealXY.y + 'mm に押します。'
      + 'つまんで動かすか、下の欄で 細かく決められます。');
  }
  /** 紙の絵（本物の紙を そのまま縮めた物）。中身がまだ無い時は 見本の中身で描く。 */
  function sealPaperHtml(org, extra) {
    var ex = extra || {};
    var pi = paperInput();
    if (naiyouAru(pi)) return fitInFrame(PAPER.build(Object.assign({}, pi, { org: org }, ex)).html);
    return fitInFrame(PAPER.build(Object.assign(mihonNaka(ex.theme, todayYmd(), ex.templateId), {
      org: org,
      template: TPL.getOrDefault(settings().template),
      cols: COLS.normalizeSpec(editCols()),
    }, ex)).html);
  }
  /** 紙の絵の中の 点 → 紙の mm（印の真ん中を その点に 合わせる） */
  function sealPutAt(clientX, clientY) {
    var stage = $('seal-stage'); if (!stage) return;
    var r = stage.getBoundingClientRect();
    if (!r.width || !r.height) return;
    var mm = DOC.sealSizeMm($('seal-mm') ? $('seal-mm').value : (S.org || {}).sealSizeMm);
    var x = ((clientX - r.left) / r.width) * DOC.PAPER_W_MM - mm / 2;
    var y = ((clientY - r.top) / r.height) * DOC.PAPER_H_MM - mm / 2;
    sealXY = { x: DOC.sealXY(x, mm, 'x'), y: DOC.sealXY(y, mm, 'y') };
    sealTouched = true;
    if ($('seal-x')) $('seal-x').value = sealXY.x;
    if ($('seal-y')) $('seal-y').value = sealXY.y;
    drawSealStage();
  }
  function bindSealStage() {
    var stage = $('seal-stage'); if (!stage || stage.getAttribute('data-bound')) return;
    stage.setAttribute('data-bound', '1');
    var dragging = false;
    /* ★指・マウス・ペン どれでも 動く様に 2通り 受ける★
       ＝pointer だけに するのは 危ない。★本物のブラウザ（WebKit）で
         マウスの pointerdown が 来ない事が 実際に在った（2026-08-31 実測）★。
       ★二重に動かない★様に、pointer が来た端末では mouse/touch を 無視する。 */
    var sawPointer = false;
    var down = function (x, y) { dragging = true; sealPutAt(x, y); };
    var move = function (x, y, e) { if (!dragging) return; if (e) e.preventDefault(); sealPutAt(x, y); };
    var up = function () { dragging = false; };

    stage.addEventListener('pointerdown', function (e) {
      sawPointer = true;
      try { stage.setPointerCapture(e.pointerId); } catch (err) { /* 取れなくても 動く */ }
      down(e.clientX, e.clientY);
    });
    stage.addEventListener('pointermove', function (e) { move(e.clientX, e.clientY, e); });
    stage.addEventListener('pointerup', up);
    stage.addEventListener('pointercancel', up);

    stage.addEventListener('mousedown', function (e) {
      if (sawPointer) return;
      e.preventDefault();
      down(e.clientX, e.clientY);
    });
    stage.addEventListener('mousemove', function (e) { if (!sawPointer) move(e.clientX, e.clientY, e); });
    stage.addEventListener('mouseup', function () { if (!sawPointer) up(); });
    stage.addEventListener('mouseleave', function () { if (!sawPointer) up(); });

    stage.addEventListener('touchstart', function (e) {
      if (sawPointer || !e.touches || !e.touches[0]) return;
      e.preventDefault();
      down(e.touches[0].clientX, e.touches[0].clientY);
    }, { passive: false });
    stage.addEventListener('touchmove', function (e) {
      if (sawPointer || !e.touches || !e.touches[0]) return;
      move(e.touches[0].clientX, e.touches[0].clientY, e);
    }, { passive: false });
    stage.addEventListener('touchend', function () { if (!sawPointer) up(); });
  }

  /* ═══ ★自社の Excel を そのまま使う★ ═══
     （司さん 2026-08-31「ユーザーが自社のテンプレ持ってくる機能は？」）
     ・seikyu-book.js は 2026-08-12 に作ってあったのに ★画面から1度も呼ばれていなかった★
     ・流れ … ①読む（1バイトも書かない）②中身を そのまま表で見せる
              ③どのセルに何を入れるかを 当てて 見せる（当てられない物は そう言う）
              ④「この形で使う」で 会社の物として 覚える
              ⑤ Excelに書き出す時 その Excel に 値を入れて出す（紙・PDFは 今まで通り）
     ★当てた結果は 必ず 人に見せてから 使う★（lib の決まり④をそのまま守る） */
  var bookPending = null;        // 読んだばかりで まだ「使う」を押していない物

  function bookLib() { return global.SeikyuBook; }
  function bookSaved() {
    var d = S.org || {};
    return (d.bookXlsx && d.bookPlan) ? { b64: d.bookXlsx, plan: d.bookPlan, name: d.bookName || '' } : null;
  }
  function b64ToBytes(b64) {
    var bin = global.atob(String(b64 || ''));
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function bytesToB64(bytes) {
    var s2 = '', b = bytes, step = 0x8000;
    for (var i = 0; i < b.length; i += step) {
      s2 += String.fromCharCode.apply(null, b.subarray(i, i + step));
    }
    return global.btoa(s2);
  }
  /** 読んだ中身を そのまま 表で見せる（当てたセルは 色を変える） */
  function drawBookGrid(info, plan) {
    var host = $('book-info'); if (!host) return;
    var B = bookLib();
    var g = B.previewGrid(info, null, { maxCols: 10, maxRows: 24 });
    if (!g || !g.ok) { host.innerHTML = '<p class="hint">中身が 読めませんでした。</p>'; return; }
    var hit = {};
    Object.keys((plan && plan.slots) || {}).forEach(function (k) {
      var sl = plan.slots[k]; if (sl && sl.addr) hit[sl.addr] = 1;
    });
    /* ★返ってくる形に こちらが 合わせる★＝head（左上は空）／rows[].cells[]
       （2026-08-31 実測：g.cols という物は 無かった＝表の見出しが 出ていなかった） */
    var head = '<tr>' + g.head.map(function (c) { return '<th>' + esc(c) + '</th>'; }).join('') + '</tr>';
    var body = g.rows.map(function (r) {
      return '<tr><th>' + esc(String(r.row)) + '</th>'
        + r.cells.map(function (c) {
          /* ★元のファイルに マスが無い所は そう見せる★＝そこには 書けない（lib の決まり） */
          return '<td' + (hit[c.addr] ? ' class="hit"' : (c.exists ? '' : ' class="none"'))
            + '>' + esc(c.text || '') + '</td>';
        }).join('') + '</tr>';
    }).join('');
    host.innerHTML = '<p class="hint">読んだ物 … '
      + esc(info.sheets.map(function (x) { return x.name; }).join(' / '))
      + '　' + g.rows.length + '行 × ' + Math.max(0, g.head.length - 1) + '列（先頭だけ出しています）'
      + '　数式 ' + (info.formulaCount === null ? '（読めませんでした）' : info.formulaCount + '本')
      + '</p><div class="book-grid"><table><tbody>' + head + body + '</tbody></table></div>';
  }
  /** どこに 何を入れるかを 見せる（当てられない物は「当てられません」と言う） */
  function drawBookSlots(plan) {
    var host = $('book-slots'); if (!host) return;
    var B = bookLib();
    host.innerHTML = B.SLOTS.map(function (sl) {
      var got = (plan.slots || {})[sl.key];
      if (!got || !got.addr) {
        return '<div class="book-slot"><span class="bs-l">' + esc(sl.label) + '</span>'
          + '<span class="bs-v bs-no">当てられません（この Excel には 見つかりませんでした）</span></div>';
      }
      return '<div class="book-slot"><span class="bs-l">' + esc(sl.label) + '</span>'
        + '<span class="bs-v">' + esc(got.addr) + '　今は「' + esc(String(got.now || '')) + '」</span></div>';
    }).join('');
  }
  function pickBook(file) {
    box('book-err', ''); box('book-ok', '');
    var B = bookLib();
    if (!B) { box('book-err', 'Excelを読む部品が 読めていません。画面を開き直してください。'); return; }
    if (!file) return;
    if (file.size > B.MAX_BYTES) {
      box('book-err', 'このファイルは 大きすぎます（' + Math.round(file.size / 1024) + 'KB）。'
        + Math.round(B.MAX_BYTES / 1024 / 1024) + 'MB までです。');
      return;
    }
    var fr = new FileReader();
    fr.onload = function () {
      var bytes = new Uint8Array(fr.result);
      Promise.resolve(B.inspect(bytes)).then(function (info) {
        if (!info || !info.ok) {
          box('book-err', 'この Excel は 読めませんでした（' + ((info && info.reason) || '理由が分かりません') + '）。');
          show($('book-acts'), false);
          return;
        }
        var plan = B.guessSlots(info);
        bookPending = { bytes: bytes, info: info, plan: plan, name: file.name };
        drawBookGrid(info, plan);
        drawBookSlots(plan);
        show($('book-acts'), true);
        box('book-ok', '読みました。上の表で 当てた場所（色の付いたセル）を 確かめてください。');
      }).catch(function (e) {
        box('book-err', 'この Excel は 読めませんでした（' + (e && e.message) + '）。');
      });
    };
    fr.onerror = function () { box('book-err', 'ファイルが 読めませんでした。'); };
    fr.readAsArrayBuffer(file);
  }
  function useBook() {
    if (!bookPending) { box('book-err', 'まだ Excel を読んでいません。'); return Promise.resolve(); }
    var b64 = bytesToB64(bookPending.bytes);
    return S.store.org.save({
      bookXlsx: b64, bookPlan: bookPending.plan, bookName: bookPending.name,
    }).then(function (r) {
      if (!r.ok) { box('book-err', '覚えられませんでした（' + r.reason + '）'); return; }
      S.org = Object.assign({}, S.org, { bookXlsx: b64, bookPlan: bookPending.plan, bookName: bookPending.name });
      box('book-ok', 'この Excel を 会社の形として 覚えました。'
        + '「Excelに書き出し」を押すと、この Excel に 値を入れて 出します。');
    });
  }
  function clearBook() {
    bookPending = null;
    show($('book-acts'), false);
    $('book-info').innerHTML = ''; $('book-slots').innerHTML = '';
    return S.store.org.save({ bookXlsx: '', bookPlan: null, bookName: '' }).then(function (r) {
      if (!r.ok) { box('book-err', '消せませんでした（' + r.reason + '）'); return; }
      S.org = Object.assign({}, S.org, { bookXlsx: '', bookPlan: null, bookName: '' });
      box('book-ok', 'Rakunallyの紙に 戻しました。');
    });
  }
  /** 覚えた Excel に 値を入れて 出す（覚えていなければ null＝今まで通り） */
  function bookExcel(name, mon) {
    var B = bookLib(), saved = bookSaved();
    if (!B || !saved) return null;
    var pi = paperInput(); if (!pi) return null;
    /* ★控除の在る1通は 自社 Excel に 入れない★（2026-11-01 taiketsu 止1）
       自社 Excel には 控除を 入れる マスが 無い＝ご請求金額が 数式なら 控除前の額を 計算して 出し、
       値のマスでも「小計＋消費税≠合計」で 控除の行の無い 紙になる。★黙って違う額を出さず 止めて 知らせる★。 */
    if (bookDedStop(pi)) {
      var er = new Error(BOOK_DED_MSG); er.dedStop = true;
      return Promise.reject(er);
    }
    /* ★繰越の 在る 1通も 自社 Excel に 入れない★（2026-11-03）
       自社 Excel には 繰越の マスが 無い＝合計に 今回分だけが 入り、紙の ご請求金額（繰越 込み）と 割れる。
       ★黙って 繰越を 落とさず 止めて 知らせる★（dedStop と 同じ 出し方＝画面は e.message を そのまま 出す）。 */
    if (bookCarryStop(pi)) {
      var ec = new Error(bookCarryMsg(pi)); ec.dedStop = true; ec.carryStop = true;
      return Promise.reject(ec);
    }
    var vals = bookVals(pi);
    var bytes = b64ToBytes(saved.b64);
    return bookFill(B, saved, bytes, vals, name, pi, mon);
  }
  var BOOK_DED_MSG = 'この請求書には 控除が あります。覚えた 自社の Excel には 控除を 入れる 場所が 無いので、'
    + '出すと 控除前の 額に なります。PDF で 出すか、設定で「Rakunallyの紙に 戻す」と Rakunally の Excel で 控除まで 出せます。';
  var BOOK_CARRY_MSG = 'この請求書には 前回からの 繰越が あります。覚えた 自社の Excel には 繰越を 入れる 場所が 無いので、'
    + '出すと 今回分だけの 額に なります。PDF で 出すか、設定で「Rakunallyの紙に 戻す」と Rakunally の Excel で 繰越まで 出せます。';
  /** 止めた 訳の 字。★入金が 未確認の 時は「繰越が ある」と 言わない★（本当は 0 かも 知れない・Rakunally の Excel に 戻しても 額は 決まらない）
   *  取り消した 請求書の 入金で 止めた 時は その 訳（VOIDWARN）を そのまま 出す＝直し方に たどり着ける */
  function bookCarryMsg(pi) {
    var c = (pi && pi.carry) || {};
    if (c.state === 'unknown') {
      if (c.why) return c.why;
      /* ★発行済みで 未確認が 写しに 固まった 1通★（11-04 より 前に 入金が 読めない まま 発行できた）
         読み直しても 写しは 変わらない＝「読み直して」は 嘘。PDF も 同じ 写し＝ご請求金額が（未確認）の 紙に なる（taiketsu 11-04 止2）
         ＝取り消して 作り直す 道へ 導く（作り直せば 今の 入金で 数える）。出した 紙を 書き換える 道は 作らない（お金の 決め＝司さん） */
      var inv = pi && pi.inv;
      if (inv && inv.status && inv.status !== 'draft') {
        return 'この請求書は 入金が 確かめられない まま 発行され、前回からの 繰越が「未確認」で 固まっています。'
          + 'PDF でも ご請求金額が 決まらないので、取り消して 作り直してください（作り直すと 今の 入金で 繰越を 数えます）。';
      }
      return '入金が まだ 確かめられていないので、前回からの 繰越の 額が 決まりません。入金の 記録を 読み直してから 出してください（自社の Excel にも Rakunally の Excel にも 額を 入れません）。';
    }
    return BOOK_CARRY_MSG;
  }
  /** 繰越が 在る（0 でない・読めない も 含む）＝自社 Excel では 出せない 1通か。初回（first）と 繰越 0 は 出せる（額が 割れない） */
  function bookCarryStop(pi) {
    var c = pi && pi.carry;
    if (!c || c.state === 'first') return false;
    var k = Number(c.carry);
    if (c.carry === null || c.carry === undefined || c.carry === '' || !Number.isFinite(k)) return true;
    return k !== 0;
  }
  /** 控除が 在る（読めない控除も 含む）＝自社 Excel では 出せない 1通か */
  function bookDedStop(pi) {
    if (!pi || !PAPER.showDeductOf(pi.inv, pi)) return false;
    var d = (pi.deduct === undefined || pi.deduct === null) ? null : Number(pi.deduct);
    return d === null || !Number.isFinite(d) || d !== 0;
  }
  /* ★自社 Excel に 入れる 値★（試験から 呼べる 1か所・2026-10-14） */
  function bookVals(pi) {
    var inv = pi.inv || {}, tax = pi.tax || {}, p = pi.partner || {};
    return {
      partnerName: String(p.name || ''),
      issueYmd: String(inv.issue_ymd || ''),
      /* ★出さない 時は 自社 Excel の 番号の マスを 空で 上書き★（2026-10-14）＝'' だと fill が 飛ばして 見本の 番号が 残った（taiketsu） */
      no: PAPER.noDasu(pi) ? String(inv.no || '') : { kesu: true },
      subject: String((inv.data && inv.data.subject) || ''),
      dueYmd: String(inv.due_ymd || ''),
      subtotal: Number(tax.subtotal || 0),
      taxTotal: Number(tax.taxTotal || 0),
      grandTotal: Number(tax.grandTotal || 0),
    };
  }
  /* mon＝保存の 直前の 門（入力の「Excel」だけ・まとめの Excel は 渡さない） */
  function bookFill(B, saved, bytes, vals, name, pi, mon) {
    var inv = pi.inv || {}, tax = pi.tax || {};
    /* ★読み直してから 書く★＝fill は「入れる先のマスが 元のファイルに在るか」を
       ★srcInfo で 確かめてから★ 書く作り。渡さないと ★全部のマスが「無い」と見えて 断られる★
       （2026-08-31 実測：私が null を渡していて 1マスも 書けなかった）。 */
    return Promise.resolve(B.inspect(bytes)).then(function (info) {
      if (!info || !info.ok) throw new Error((info && info.reason) || '読めませんでした');
      var lineCols = B.guessLineCols(info, saved.plan);
      var lineMap = lineCols ? B.lineCells(lineCols, inv.lines || [], tax.lines || []) : null;
      return B.fill(bytes, saved.plan, vals, lineMap, info);
    }).then(function (out) {
      if (!out || !out.ok) throw new Error((out && out.reason) || '書けませんでした');
      var dame = mon ? mon() : '';
      if (dame) { var ek = new Error(dame); ek.kamiStop = true; throw ek; }
      return OUT.pdf(out.bytes, name.replace(/\.[A-Za-z0-9]+$/, '') + '.xlsx').then(function () {
        return out;
      });
    });
  }

  function pickSeal(file) {
    box('seal-err', ''); box('seal-ok', '');
    if (!file) return;
    var fr = new FileReader();
    fr.onload = function () { sealUrlPicked(String(fr.result || '')); };
    fr.onerror = function () { box('seal-err', 'この画像は読めませんでした。別の画像でお試しください。'); };
    fr.readAsDataURL(file);
  }
  /** ★判子を 1枚 受け取った時の 道は ここ 1本★
   *  （2026-09-10 まで ★見張り用の入口が 同じ事を 別に 書いて★ いた＝
   *    片方だけ 直すと ★見張りは 緑・お客さんは 赤★に なる。作る道を 2本に しない。） */
  function sealUrlPicked(url) {
    box('seal-err', ''); box('seal-ok', '');
    /* ★★大きさは ここでは 見ない★★（2026-09-10 司さん
         「判子の ファイルや 画像が ★300KB以下にしてって出る★けど 正常か？」）
       ★順番が 逆だった★＝この後の applySealTools が
         ①白抜き ②まわりの余白を 切る ③長辺600点に 縮める を やるので、
         ★縮める前の 写真の 大きさで 断っていた★（スマホの写真は 2〜5MB＝必ず 断られる）。
       ⇒ ここでは ★形（PNG/JPEG か）だけ★を 見る。
         大きさは ★そろえた後★に 見て、それでも 超える時だけ 断る。
       ★代行請求（Exally-test/daikou-seikyu.html）には 大きさの 上限が そもそも 無い★
         （"KB" の字が 0か所・loadHanko は 読んで HankoTool.process に 渡すだけ）＝
         あちらでは この知らせは ★出ない★。 */
    var chk = DOC.validateSeal(url);
    if (!chk.ok) { box('seal-err', chk.reason); sealPending = null; sealGuess = null; fillSeal(); return chk; }
    sealPending = url;
    sealGuess = null;
    fillSeal();
    box('seal-ok', '下見に出しました。「保存」を押すと紙に出ます。');
    var SEAL = global.SeikyuSeal;
    if (!SEAL) return chk;
    /* ★そろえて 当て終わるのを 待てる形で返す★（見張りが「その後」を見られるように） */
    return Object.assign({}, chk, {
      guessed: Promise.resolve(applySealTools(url)).then(function () { return sealGuess; }),
    });
  }

  /** ★入れた判子を そろえて、形から 大きさを当てる★（司さん 2026-08-30「ハンコの情報あるんやけんやれや」）
   *  ① 白抜き・余白切り・大きすぎたら縮める（道具は 借りた hanko.js）
   *  ② その結果で 角印か 丸い印かを 見分けて mm を入れる
   *  ★やった事は ぜんぶ 画面で言う（黙って いじらない）★
   *  ★絵を読むのに 少し時間が要るので、下見は 先に出してある★ */
  function applySealTools(url) {
    var SEAL = global.SeikyuSeal;
    if (!SEAL) return Promise.resolve();
    /* ★返す★＝呼ぶ側（と 見張り）が「終わったか」を 待てる（待てない物は 測れない） */
    /* ★大きさで 断らない★（司さん 2026-09-10「判子も 上限きめんなや」）
       ＝白抜き → まわりの余白を 切る → 長辺600点に 縮める を やって、その物を 使う。
         ★やった事は 画面で 言う★（黙って いじらない）。 */
    return SEAL.prepare(url).then(function (r) {
      if (sealPending !== url) return null;         // 途中で 別の画像に替えられていたら 捨てる
      var next = (r && r.dataUrl) || url;
      var did = (r && r.did) || [];
      if (next !== url) { sealPending = next; fillSeal(); }
      if (did.length) box('seal-ok', did.join('／') + '。「保存」を押すと紙に出ます。');
      return SEAL.guessFromUrl(next).then(function (g) {
        if (sealPending !== next && sealPending !== url) return;
        sealGuess = g;
        fillSeal();
      });
    }).catch(function () { /* そろえられなくても 下見は出ている＝入れた画像のまま */ });
  }

  function saveSeal() {
    var mm = DOC.sealSizeMm($('seal-mm').value);
    sealGuess = null;                     // 保存したら「当てた値」ではなく「決まった値」
    var xy = sealXYRead();
    sealTouched = false;                  // 保存したら 倉庫の値が 正になる
    var patch = { sealSizeMm: mm, sealX: xy.x, sealY: xy.y };
    if (sealPending) {
      /* ★形だけ 見る★＝PNG/JPEG か（大きさでは 断らない） */
      var chk = DOC.validateSeal(sealPending);
      if (!chk.ok) { box('seal-err', chk.reason); return Promise.resolve(); }
      patch.sealDataUrl = sealPending;
    }
    box('seal-err', '');
    return S.store.org.save(patch).then(function (r) {
      if (!r.ok) { box('seal-err', '保存できませんでした（' + r.reason + '）'); return; }
      S.org = orgYomu(r.data);
      sealPending = null;
      fillSeal();
      box('seal-ok', '保存しました。次に発行する紙から この印で刷ります。');
    });
  }

  function clearSeal() {
    if (!global.confirm('角印を消しますか？\n（これから出す紙に印が付かなくなります。すでに出した紙は変わりません）')) return Promise.resolve();
    sealPending = null;
    sealGuess = null;
    return S.store.org.save({ sealDataUrl: '' }).then(function (r) {
      if (!r.ok) { box('seal-err', '消せませんでした（' + r.reason + '）'); return; }
      S.org = orgYomu(r.data);
      fillSeal();
      box('seal-ok', '角印を消しました。');
    });
  }

  /* ═══ 設定の画面 ═══ */
  /* ★今 紙に刷られる自社の情報を そのまま見せる★（司さん 2026-08-17）
     ★置き場所の説明ではなく 中身を出す★＝この画面で「何が刷られるか」が分かる。
     ★入っていない物は「（未入力）」と字で置く★＝空欄を黙って飛ばさない。 */
  function drawOrgView() {
    var box2 = $('org-view'); if (!box2) return;
    var g = S.org || {};
    var rows = [
      ['会社名', g.yago], ['住所', g.addr], ['電話', g.tel], ['インボイス登録番号', g.invoiceNo],
    ];
    box2.innerHTML = rows.map(function (r) {
      var v = String(r[1] == null ? '' : r[1]).trim();
      return '<div class="ov-row"><span class="ov-k">' + esc(r[0]) + '</span>'
        + '<span class="ov-v' + (v ? '' : ' ov-none') + '">' + esc(v || '（未入力）') + '</span></div>';
    }).join('');
  }

  /** ★設定の紙の下見★（司さん 2026-08-31「見せてあげて 変えて見せな分からん」）
   *  ・今の設定（様式・行数・列・印）で ★本物の紙★を組んで そのまま小さくする
   *  ・作りかけの1通が在れば その中身で、無ければ 見本の中身で 描く
   *  ・★触るたびに 呼ぶ★（設定を開いた時／様式を選んだ時／列を触った時／印を触った時） */
  /** ★設定の 紙の下見を 畳める帯にする★
   *  （司さん 2026-09-05「設定も この画面が邪魔で スクロールしても まったく見れんし」）
   *  ・下見の箱＝539px／スマホで 見える所＝約544px ⇒ sticky で 貼り付いたまま 下が 出てこなかった
   *  ・★スマホ（600px以下）は 畳んだ状態で 始める★／広い画面は 今までどおり 開いたまま
   *  ・押した結果は 覚える＝毎回 畳み直させない
   *  ★開いた時に 下見を 描き直す★＝畳んでいる間に 変えた設定が 反映されていない紙を 見せない */
  var SET_PV_KEY = 'seikyu.setPv';
  function setPvHiraku(open) {
    var c = $('set-pv-card'); if (!c) return;
    c.classList.toggle('tojiru', !open);
    var t = $('set-pv-toggle'); if (t) t.setAttribute('aria-expanded', open ? 'true' : 'false');
    /* ★字は 押す物 そのものに 出す★（見出しを button に すると 台帳に 無い顔に なる） */
    if (t) t.textContent = open ? '閉じる ▲' : '紙を見る ▼';
    try { global.localStorage.setItem(SET_PV_KEY, open ? '1' : '0'); } catch (e) { /* 覚えられなくても 動く */ }
    /* ★開いた時は 必ず 描き直す★
       畳んでいる間（display:none）に 描くと、見本の 中の JS が 測る 幅と 高さが 0 で
       ★scale(0) ＝真っ白の 紙★ になる（2026-09-05 絵を 開いて 見つけた）。
       drawSetPaper は「同じ物は 描き直さない」ので、★覚え書き(data-h)を 消してから 呼ぶ★。 */
    if (open) {
      var fr = $('set-paper'); if (fr) fr.removeAttribute('data-h');
      drawSetPaper();
    }
  }
  function bindSetPv() {
    var t = $('set-pv-toggle'); if (!t) return;
    var mae = null;
    try { mae = global.localStorage.getItem(SET_PV_KEY); } catch (e) { mae = null; }
    /* ★狭い画面の 既定は 畳む★（前に 自分で 押していれば その通りにする） */
    /* 背の低い画面（スマホの横向き）も 畳む＝開いたまま 貼り付くと 下の設定に 触れない */
    var semai = Math.min(global.innerWidth || 0, global.innerHeight || 0) <= 600;
    setPvHiraku(mae === null ? !semai : mae === '1');
    t.onclick = function () {
      var c = $('set-pv-card');
      setPvHiraku(!!(c && c.classList.contains('tojiru')));
    };
  }

  function drawSetPaper() {
    var fr = $('set-paper'); if (!fr) return;
    /* ★打ちかけの行数も そのまま出す★＝保存しないと 見えない、を 作らない */
    var rw = rowsSetting($('s-rows') ? $('s-rows').value : '');
    var dw = rowsSetting($('s-dedrows') ? $('s-dedrows').value : '');
    var ex = {};
    if (rw !== null && rw !== undefined) ex.paperRows = rw;
    if (dw !== null && dw !== undefined) ex.deductRows = dw;
    ex.cols = COLS.normalizeSpec(editCols());
    /* ★下見は 設定で 選んだ 様式で 描く★（司さん 2026-09-05
         「項目と控除だけやのに テンプレが2段になって 控除の欄がない」）
       ★前の作り★＝作りかけの1通(paperInput)が 在ると その1通の 様式で 描いていたので、
         設定で koujo を 選んでも ★下見は std1 のまま★だった（3枚とも 同じ絵）。 */
    ex.template = TPL.getOrDefault(settings().template);
    ex.templateId = ex.template.id;
    ex.theme = ex.template.theme;      /* ★紙は o.theme を 見る★（上と 同じ理由） */
    var html = sealPaperHtml(Object.assign({}, S.org || {}, { bank: settings().bank },
      sealPending ? { sealDataUrl: sealPending } : {}), ex);
    /* ★同じ物は 描き直さない★＝★全文で 比べる★（長さで 比べると 長さが 同じで 中身の 違う 紙を 描かなかった＝止14-6）。data-h は「描いた」印だけ */
    if (fr.getAttribute('data-h') === '1' && fr.srcdoc === html) return;
    fr.setAttribute('data-h', '1');
    fr.srcdoc = html;
  }

  /* ★お振込先は 1口座＝1つの 欄★（2026-09-10 司さん
     「振込先を 今の 設定からだと ★どこで 改行など 分からん★から ちゃんとして
       それと ★2個 表示する時用で 追加ボタンで また 入力する★ようにしろ」）
     ★倉庫の 形は 変えない★＝改行1つで つないで しまう
       （紙の bankLines が そのまま 読む＝2か所で 別々に 切らない）。
     ★空の 欄は しまわない★＝打っていない 欄が 紙に 空行を 作らない。 */
  function bankRows() {
    var t = String(($('s-bank') && $('s-bank').value) || '');
    var a = t.split(String.fromCharCode(10)).map(function (x) { return x.trim(); }).filter(function (x) { return x; });
    return a.length ? a : [''];
  }

  /* ★★口座は 分けて 打つ★★（2026-09-10 司さん
       「銀行口座の 入れ方を ★分けて いれさせろ★／銀行名、支店、口座番号、名前」）
     ★倉庫の 形も 紙も 変えない★＝打った物を つないで ★1口座＝1行★に して しまう
       （紙の bankLines は 前のまま＝2か所で 別々に 切らない）。
     ★預金の種類（普通/当座）も 欄に する★＝今 紙に 出ている 物を 黙って 消さない為
       （今 使っている 人の 設定にも 銀行名・支店・普通・番号・名義の 順で 入っている）。 */
  var BANK_SHU = ['普通', '当座', '貯蓄'];
  var BANK_P = ['ginko', 'shiten', 'shubetsu', 'bango', 'meigi'];
  function bankJoin(p) {
    return BANK_P.map(function (k) { return String((p && p[k]) || '').trim(); })
      .filter(function (x) { return x; }).join(' ');
  }
  /* ★口座番号の 見分け方は 紙と 同じ 決まりを 使う★＝5〜8桁
     （seikyu-paper.js の bank-no と 同じ。2か所で 別々に 決めない） */
  function bankParse(line) {
    var t = String(line || '').replace(/\u3000/g, ' ').trim();
    var out = { ginko: '', shiten: '', shubetsu: '', bango: '', meigi: '', raw: '' };
    if (!t) return out;
    var tok = t.split(/\s+/).filter(function (x) { return x; });
    var bi = -1;
    for (var i = 0; i < tok.length; i++) { if (/^[0-9]{5,8}$/.test(tok[i])) { bi = i; break; } }
    if (bi < 0) { out.raw = t; return out; }
    out.bango = tok[bi];
    out.meigi = tok.slice(bi + 1).join(' ');
    var mae = tok.slice(0, bi);
    if (mae.length && BANK_SHU.indexOf(mae[mae.length - 1]) >= 0) { out.shubetsu = mae.pop(); }
    /* ★支店らしい 語で 切る★＝無ければ ★最後の1つを 支店★（ゆうちょの「〇一八店」等）。
       ★どちらでも 字は 1文字も 落とさない★＝下の 突き合わせで 確かめる。 */
    var si = -1;
    for (var j = mae.length - 1; j >= 0; j--) {
      if (/(支店|支所|出張所|本店|営業部|店)$/.test(mae[j])) { si = j; break; }
    }
    if (si < 0 && mae.length >= 2) si = mae.length - 1;
    if (si >= 0) { out.shiten = mae.slice(si).join(' '); out.ginko = mae.slice(0, si).join(' '); }
    else { out.ginko = mae.join(' '); }
    /* ★分けた物を 戻して 元と 同じか★＝違ったら ★分けずに そのまま 見せる★
       （勝手に 直したり 落としたり しない） */
    if (bankJoin(out) !== tok.join(' ')) {
      return { ginko: '', shiten: '', shubetsu: '', bango: '', meigi: '', raw: t };
    }
    return out;
  }

  function bankRowsWrite(list) {
    var v = (list || []).map(function (x) { return String(x || '').trim(); })
      .filter(function (x) { return x; }).join(String.fromCharCode(10));
    if ($('s-bank')) $('s-bank').value = v;
  }
  /* ★画面の 欄の 数は 別に 持つ★
     ＝倉庫の 形は「空を 落として 改行つなぎ」なので、
       ★空の 欄を 足した 瞬間に 画面から 消えて しまう★（実測で 踏んだ）。 */
  var bankRanN = 0;
  /* ★触っていない 行は 打たれた 字を そのまま 残す★
     ＝全角の あきや 並びを ★こちらの 都合で 書き換えない★（触った 行だけ 組み立て直す） */
  var bankMoto = [];
  function bankLabel(i) { return (i + 1) + 'つ目の口座'; }
  function drawBankRows(fuyasu) {
    var host = $('s-bank-list'); if (!host) return;
    var list = bankRows();
    if (fuyasu === true) bankRanN = Math.max(list.length, bankRanN) + 1;
    else if (typeof fuyasu === 'number') bankRanN = fuyasu;
    else if (!bankRanN) bankRanN = list.length;
    bankRanN = Math.max(1, Math.min(bankRanN, 20));
    while (list.length < bankRanN) list.push('');
    list = list.slice(0, bankRanN);
    bankMoto = list.slice();
    var ran = function (na, k, ph, extra) {
      return '<div class="frow"><div class="flabel">' + na + '</div>'
        + '<input class="finput" data-bank-p="' + k + '" type="text"' + (extra || '')
        + ' placeholder="' + ph + '"></div>';
    };
    host.innerHTML = list.map(function (x, i) {
      var b = bankParse(x);
      var head = '<div class="bank-h"><span class="bank-t">' + bankLabel(i) + '</span>'
        + (list.length > 1
          ? '<button class="l-del" type="button" data-bank-d="' + i + '" aria-label="' + bankLabel(i) + 'を消す">×</button>'
          : '') + '</div>';
      if (b.raw) {
        /* ★分けて 読めなかった 物★＝打った 字を そのまま 見せる（落とさない） */
        return '<div class="bank-c" data-bank-row="' + i + '" data-bank-raw="1">' + head
          + '<div class="frow"><div class="flabel">そのまま<span class="hint2">分けて 読めませんでした</span></div>'
          + '<input class="finput" data-bank-p="raw" type="text"></div></div>';
      }
      return '<div class="bank-c" data-bank-row="' + i + '">' + head
        + '<div class="bank-2">'
        + ran('銀行名', 'ginko', 'サンプル銀行')
        + ran('支店', 'shiten', 'サンプル支店')
        + '</div><div class="bank-2">'
        + '<div class="frow"><div class="flabel">預金の種類</div>'
        + '<select class="finput" data-bank-p="shubetsu">'
        + BANK_SHU.map(function (k) { return '<option value="' + k + '">' + k + '</option>'; }).join('')
        + '<option value="">（なし）</option>'
        + '</select></div>'
        + ran('口座番号', 'bango', '1234567', ' inputmode="numeric"')
        + '</div>'
        + ran('口座名義', 'meigi', 'カ）サンプル（カナ）')
        + '</div>';
    }).join('');
    /* ★打たれた 字は 属性でなく value に 入れる★＝エスケープの 事故を 作らない */
    Array.prototype.forEach.call(host.querySelectorAll('[data-bank-row]'), function (row, i) {
      var b = bankParse(list[i] || '');
      /* ★何も 打っていない 口座は 種類を「普通」から★（世の中で いちばん 多い）
         ＝打ってある 口座の 種類は ★そのまま★（勝手に 足さない）。 */
      if (!String(list[i] || '').trim()) b.shubetsu = BANK_SHU[0];
      Array.prototype.forEach.call(row.querySelectorAll('[data-bank-p]'), function (el) {
        el.value = String(b[el.getAttribute('data-bank-p')] || '');
      });
    });
    var yomu = function () {
      return Array.prototype.map.call(host.querySelectorAll('[data-bank-row]'), function (row, i) {
        if (bankMoto[i] != null) return bankMoto[i];
        if (row.getAttribute('data-bank-raw')) {
          var r = row.querySelector('[data-bank-p="raw"]');
          return r ? r.value : '';
        }
        var p = {};
        Array.prototype.forEach.call(row.querySelectorAll('[data-bank-p]'), function (el) {
          p[el.getAttribute('data-bank-p')] = el.value;
        });
        /* ★預金の種類は 選ぶだけで 中身に ならない★
           ＝何も 打っていない 口座が「普通」の 1行として 紙に 出るのを 止める。 */
        var uchi = ['ginko', 'shiten', 'bango', 'meigi']
          .some(function (k) { return String(p[k] || '').trim(); });
        return uchi ? bankJoin(p) : '';
      });
    };
    Array.prototype.forEach.call(host.querySelectorAll('[data-bank-p]'), function (el) {
      var teuchi = function () {
        var row = el.parentNode;
        while (row && !(row.getAttribute && row.getAttribute('data-bank-row'))) row = row.parentNode;
        if (row) bankMoto[+row.getAttribute('data-bank-row')] = null;  /* ★触った 行だけ 組み立て直す★ */
        bankRowsWrite(yomu()); drawSetPaper();
      };
      el.oninput = teuchi; el.onchange = teuchi;
    });
    Array.prototype.forEach.call(host.querySelectorAll('[data-bank-d]'), function (b) {
      b.onclick = function () {
        var v = yomu(); v.splice(+b.getAttribute('data-bank-d'), 1);
        bankRowsWrite(v); drawBankRows(v.length || 1); drawSetPaper();
      };
    });
  }

  /* ═══ ★古い 画面の 保存で 別の 端末の 変更を 戻さない★（K1b・2026-12-25） ═══
     前は 触って いない 欄も 毎回 全部 送って いた＝先に 開いた 画面で 番号だけ 直しても、
     別の 端末が 変えた 繰越・税・端数が 戻り、請求額が 変わった（11,000円 ⇔ 66,000円）。
     ・setHikae＝最後に 描いた 値。これと 違う 組だけが「触った」
     ・setMachi＝押したのに 倉庫に 入ったと 確かめて いない 組。描く 時に 重ね、次の 保存で 必ず 送る
     ・setChu＝保存の 返事待ち（同時に 1本だけ・その間 テンプレートの 面は 触れない）
     様式の 3鍵（invoiceTemplate・At・Cols）は 今まで通り 毎回 送る（別の件）。 */
  var SET_KIGEN = 20000;      // 返事を 待つ 長さ（過ぎたら 訳を 出す。面は 返事まで 戻さない＝遅い 書き込みが 後の 保存を 上書きしない）
  var setHikae = null, setMachi = {}, setChu = null;
  /* 組と 画面での 名（番号の 形と 年で 戻すは 1組＝別々に 重ねると 発行できない 組が 出来る） */
  var SET_KUMI = [['no', '番号の形'], ['taxMode', '税の入れ方'], ['taxRounding', '円未満の丸め方'], ['invoiceCarry', '繰越'],
    ['invoiceVoidPay', '取り消した請求書の入金'], ['invoicePaperRows', '明細の行数'], ['invoiceDeductRows', '控除の行数'],
    ['sumsOrder', '締めの並び'], ['noOn', '請求番号を紙に出す'], ['taxNote', 'ひとこと']];
  var SET_STYLE = ['sumsOrder', 'noOn', 'taxNote'];      // invoiceStyle の 中の 鍵（null＝既定＝鍵を 持たない）
  /** 画面の 10組を「送る 形」で 読む */
  function setYomu() {
    var smOn = document.querySelector('input[name="s-sumsorder"]:checked');
    return {
      no: { format: $('s-format').value, resetYearly: $('s-reset').checked },
      taxMode: $('s-taxmode').value,
      taxRounding: $('s-round').value,
      invoiceCarry: $('s-carry').checked,
      invoiceVoidPay: $('s-voidpay').checked ? 'count' : 'ignore',
      invoicePaperRows: rowsSetting($('s-rows').value),
      invoiceDeductRows: rowsSetting($('s-dedrows').value),
      sumsOrder: (smOn && smOn.value === 'B') ? 'B' : null,
      noOn: ($('s-no') && $('s-no').value === 'off') ? false : null,
      taxNote: String($('s-taxnote').value || '').trim() || null,
    };
  }
  function setOnaji(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
  /** 会社の 中身 moto に 組を 重ねる 分だけ（画面から 外した 古い 鍵は 倉庫の まま） */
  function setPatch(moto, kumi) {
    var o = {}, style = null;
    Object.keys(kumi).forEach(function (k) {
      if (k === 'no') o.numbering = Object.assign({}, moto.numbering || {}, { invoice: kumi.no });
      else if (SET_STYLE.indexOf(k) >= 0) {
        style = style || Object.assign({}, moto.invoiceStyle || {});
        if (kumi[k] === null) delete style[k]; else style[k] = kumi[k];
      } else o[k] = kumi[k];
    });
    if (style) o.invoiceStyle = style;
    return o;
  }
  /** 返事待ちの 間 テンプレートの 面を 触れなくする（古い iOS は inert が 無い＝pointer-events と saveSettings の 頭で 守る） */
  function setFusagu(on) {
    var p = $('set-p-tpl');
    if (on) {
      if (document.activeElement && p.contains(document.activeElement)) document.activeElement.blur();
      p.setAttribute('inert', '');
    } else p.removeAttribute('inert');
    p.style.pointerEvents = on ? 'none' : '';
    $('b-set-save').textContent = on ? '保存しています' : '保存';
  }
  /** 設定を 開いた 時の 知らせ */
  function setShirase() {
    if (setChu) { if (setChu.osoi) box('set-err', '保存できたか、まだ分かりません。アプリを閉じて開き直し、設定を確かめてください。'); return; }
    if (!Object.keys(setMachi).length) return;
    box('set-ok', '');
    box('set-err', '前の保存ができていません。もう一度「保存」を押してください。');
  }
  /** 10組を 描く＝倉庫の 値の 上に 待ちを 重ねる。描いた 値が 次の 控え */
  function drawSetKumi() {
    var s = settings(Object.assign({}, S.org || {}, setPatch(S.org || {}, setMachi)));
    fillSelect($('s-format'), DOC.NUMBER_FORMATS.map(function (f) {
      return { v: f.key, t: f.label };   /* ★見本の 番号は 欄の 下の 一言へ★（欄の 中だと 280px で 切れた・12-08） */
    }), s.format);
    $('s-reset').checked = s.resetYearly;
    $('s-taxmode').value = s.taxMode;
    fillSelect($('s-round'), TAX.ROUNDINGS.map(function (k) { return { v: k, t: ROUND_LABEL[k] }; }), s.rounding);
    $('s-carry').checked = s.carry;
    $('s-voidpay').checked = s.voidPay === 'count';
    $('s-rows').value = (s.paperRows === null ? '' : s.paperRows);
    $('s-dedrows').value = (s.deductRows === null ? '' : s.deductRows);
    /* ★紙の書き方（会社ごと）★＝空なら 様式の既定（何も選ばなければ 今までどおり） */
    (function () {
      var st = s.paperStyle || {};
      /* ★★2026-09-10 ここを 7つ → 2つに しました★★
         外した5つ（¥記号・（税込）・件名を紙に出す・控除の見出し・控除の合計の呼び名）は
         ★倉庫に 残っている 値は 消していません★＝すでに 入れた 会社の 紙は そのまま。
         画面から 触れなくなるだけ（司さん「設定で 詳細いじるのは 少しにしろ」）。 */
      /* 締めの並びは 丸（radio）2つ（12-08 MIKIRE）＝選ぶ欄の .value ではなく 丸を 入れる */
      var smB = (st.sumsOrder === 'B');
      document.querySelectorAll('input[name="s-sumsorder"]').forEach(function (r) { r.checked = (r.value === (smB ? 'B' : '')); });
      if ($('s-no')) $('s-no').value = (st.noOn === false) ? 'off' : '';
      $('s-taxnote').value = st.taxNote || '';
      /* ★率は lib が唯一の正★＝画面の見本の文にも 数字を直書きしない
         （法が変わった日に ★画面の文だけ 取り残される★のを止める） */
      (function () {
        var rs = (TAX.rates ? TAX.rates() : []) || [];
        var top = rs.length ? Math.max.apply(null, rs.map(Number)) : null;
        $('s-taxnote').placeholder = top ? ('例：消費税は' + top + '%です。') : '例：消費税について ひとこと';
        /* ★聞いてあげる。埋めさせない★（司さん 2026-08-16／08-28 ④の指摘）
           空の欄に 打たせず ★札を 押すだけ★にする。打ちたい人は 下の欄に そのまま 打てる。
           ★実物45枚（16社）は 45枚とも この一言が 在った★
             「消費税は◯%と なっております。」35枚 ／「…と します。」11枚（XEMOS 25.3 は 両方）
           ★率は lib から 作る★＝法が変わっても 札の字が 取り残されない。 */
        var host = $('s-taxnote-ask');
        if (host) {
          var cand = [];
          var now = String($('s-taxnote').value || '').trim();
          if (now) cand.push({ v: now, t: '今の文：' + now });
          if (top) {
            ['消費税は' + top + '%となっております。', '消費税は' + top + '%とします。'].forEach(function (x) {
              if (x !== now) cand.push({ v: x, t: x });
            });
          }
          cand.push({ v: '', t: '出さない' });
          /* ★選んである札が 絵で 分かる★（指示役 2026-09-02）＝押した後に「これが効いている」を見せる。
             見た目は 様式の札（.tpl-pick.on）と 同じ 緑の縁を 借りる（新しい見た目を 作らない）。 */
          var cur = String($('s-taxnote').value || '');
          host.innerHTML = cand.map(function (c) {
            var on = (c.v === cur);
            return '<button class="pask-c btn-ghost' + (on ? ' chip-on' : '') + '" type="button"'
              + ' aria-pressed="' + (on ? 'true' : 'false') + '"'
              + ' data-taxnote="' + esc(c.v) + '">' + esc(c.t) + '</button>';
          }).join('');
          if (!host.dataset.bound) {
            host.dataset.bound = '1';
            host.addEventListener('click', function (ev) {
              var b = ev.target && ev.target.closest && ev.target.closest('[data-taxnote]');
              if (!b) return;
              $('s-taxnote').value = b.getAttribute('data-taxnote') || '';
              /* ★押した その場で 効かせる★（保存を押すまで 何も変わらない、にしない） */
              $('s-taxnote').dispatchEvent(new Event('input', { bubbles: true }));
              $('s-taxnote').dispatchEvent(new Event('change', { bubbles: true }));
              /* ★選んだ札を その場で 光らせる★（★状態は 欄が 唯一の正★＝札は それを 見て 描き直すだけ） */
              var v2 = String($('s-taxnote').value || '');
              Array.prototype.forEach.call(host.querySelectorAll('[data-taxnote]'), function (x) {
                var on2 = (x.getAttribute('data-taxnote') || '') === v2;
                x.classList.toggle('chip-on', on2);
                x.setAttribute('aria-pressed', on2 ? 'true' : 'false');
              });
            });
          }
        }
      })();
      /* ★控除の 見出し・合計の 呼び名は 画面から 外しました★（2026-09-10）
         ＝様式が すでに 持っている／合計の 呼び名は 半分しか 効いていなかった。
           倉庫の 値は 消していないので、入れてある 会社の 紙は そのまま。 */
    })();
    setHikae = setYomu();
    rowsHint();
    settingsHint();
  }

  function fillSettings() {
    var s = settings();
    drawOrgView();
    $('s-bank').value = s.bank;
    drawBankRows(bankRows().length);
    drawSetKumi();
    setShirase();

    fillPtSelect('');
    fillSelect($('s-pterm'), DOC.PAY_TERMS.map(function (t) { return { v: t.key, t: t.label }; }), 'none');
    fillPartnerForm('');
    renderPtAsk();
    renderPtCards();   /* ★取引先は 会社ごとの 札★（2026-10-23 ⑥）＝開き直したら 全部 閉じた 姿から（前の 選び箱と 同じ） */

    // 様式と列（★会社の既定★。作りかけの1通ではなく、これから作る物に効く）
    drawSetTpl(s.template);
    renderColEditor();
    dedRowsShow();
    fillSeal();
    /* ★倉庫の 判子に 白い地が 残っていたら 自動で 透かす★（2026-09-09 司さん）
       ＝1度だけ・倉庫は 触らない（下見に 出して 保存を 押してもらう）。 */
    sealAutoTouka();
    renderPaperAsk();   /* ★紙の作り（列・行数）の聞く形も 一緒に描き直す★ */
  }

  /* ★様式を 選び直したら 下の 列も 紙も 変わる★
     （司さん 2026-09-05「選んだテンプレによって スクロールした下の カスタムするところは 変わらないかん」
       「今 控除ないやつ 選んどんのに 控除があるし」）
     ★前の作り★ if (!settings().cols) …で「まだ自分で決めていない会社だけ」合わせていた。
     ところが editCols() が ★初回の 描画で S.org.invoiceCols を 必ず作る★ ので、
     2回目から この if は ★二度と 通らない★＝★様式を 何度 選び直しても 列は std1 のまま★。
     2026-09-05 実測（std1／elegant／koujo を 押して 下を 写した）＝★3つとも 1文字も 同じ★だった。
     ⇒ ★選んだら 必ず その様式の 列にする★。自分で 直していた会社の分は 消さずに 取っておいて
       ★「元に戻す」で そのまま 返せる★ようにする（黙って 捨てない）。 */
  /** ★控除の枠（行）の 欄を 出すか★（司さん 2026-09-05「今 控除ないやつ 選んどんのに 控除があるし」）
   *  ・控除を 出す様式（＝控除明細の 見出しを 持つ様式）を 選んでいる時＝出す
   *  ・すでに 会社が 数を 入れている時も 出す（★入れた物を 隠して 迷子にしない★）
   *  ★紙の 決まりは 触っていない★＝控除の行が 在れば どの様式でも 控除は 刷られる。 */
  function dedRowsShow() {
    var row = $('s-dedrows-row'); if (!row) return;
    var inp = $('s-dedrows');
    var utsu = TPL.usesDeduction(settings().template) || !!(inp && String(inp.value).trim());
    row.style.display = utsu ? '' : 'none';
  }

  var colsUndo = null;      /* { tpl: 直前の様式, cols: 直前の列 } */
  function drawSetTpl(id) {
    renderTplSeg('s-tpl', 's-tpl-note', id, function (pick) {
      if (!S.org) S.org = {};
      var mae = settings();
      /* 同じ物を 押した＝列は 何も しない。★ただ「今 これを 選んだ」は 覚える★
         （前に 別の様式で 出した 相手にも、今 選んだ 様式を 効かせる＝tplFromRireki） */
      if (pick === mae.template) {
        S.org.invoiceTemplate = pick;
        S.org.invoiceTemplateAt = new Date().toISOString();
        box('col-ok', '「' + TPL.getOrDefault(pick).label + '」で 出します（前に 別の紙で 出した 相手にも この紙を 使います）。');
        return;
      }
      var maeCols = mae.cols ? COLS.normalizeSpec(mae.cols) : null;
      var chigau = !!(maeCols && !onajiCols(maeCols, TPL.getOrDefault(mae.template).cols));
      S.org.invoiceTemplate = pick;
      S.org.invoiceCols = COLS.normalizeSpec(TPL.getOrDefault(pick).cols);
      S.org.invoiceTemplateAt = new Date().toISOString();   /* ★選んだ時＝これより 前の紙の 様式は 当てない★ */
      /* ★手直しの 在る 列から 離れた 時だけ 控えを 替える★（TPL24-B）＝釦を 1つ 押すたびに 組が 変わるので、
         手直しの 無い 押しで 控えを 空にすると 2つ目の 釦で「前の列に戻す」が 消えて 直した 列へ 帰れない */
      if (chigau) colsUndo = { tpl: mae.template, cols: maeCols };
      drawSetTpl(pick);
      renderColEditor();
      dedRowsShow();
      box('col-ok', colsUndo
        ? '「' + TPL.getOrDefault(pick).label + '」の 列に 変えました。'
          + '前に 自分で 決めていた 列は 下の「前の列に戻す」で そのまま 返せます。'
        : '「' + TPL.getOrDefault(pick).label + '」の 列に 変えました。');
      var u = $('b-col-undo'); if (u) u.style.display = colsUndo ? '' : 'none';
    }, false);
  }
  /** 列が 同じ物か（並び・幅・揃え） */
  function onajiCols(a, b2) {
    var x = COLS.normalizeSpec(a), y = COLS.normalizeSpec(b2);
    return JSON.stringify([x.items, x.widths, x.aligns]) === JSON.stringify([y.items, y.widths, y.aligns]);
  }
  /** ★前の列に 戻す★（様式を 変えた時に 消した 会社の 列を そのまま 返す） */
  function undoCols() {
    if (!colsUndo) return;
    if (!S.org) S.org = {};
    S.org.invoiceTemplate = colsUndo.tpl;
    S.org.invoiceCols = COLS.normalizeSpec(colsUndo.cols);
    S.org.invoiceTemplateAt = new Date().toISOString();
    colsUndo = null;
    drawSetTpl(S.org.invoiceTemplate);
    renderColEditor();
    box('col-ok', '前の 列に 戻しました。');
    var u = $('b-col-undo'); if (u) u.style.display = 'none';
  }

  /* ★既定の数は紙の lib が持ち主★（画面に書き写すと、片方だけ直した時に食い違う） */
  function rowsHint() {
    var r = rowsSetting($('s-rows').value);
    var d = rowsSetting($('s-dedrows').value);
    var txt = '空のままなら 既定（控除を出さない紙 ' + PAPER.PAPER_ROWS + ' 行 ／ 出す紙 '
      + PAPER.PAPER_ROWS_DED + ' 行 ／ 控除の枠 ' + PAPER.DEDUCT_ROWS + ' 行）で刷ります。'
      + 'この数は A4 1枚に載るところまで実際に測った数です。';
    /* ★1枚に載る数には 物理の上限がある★（紙は A4 固定）。
       大きい数を入れても そこで頭打ちにして、残りは2枚目に送る（黙って切らない）。 */
    if (r !== null && r > PAPER.PAPER_ROWS) {
      txt += ' 明細の枠は 1枚に ' + PAPER.PAPER_ROWS + ' 行までしか載りません（控除を出す紙は '
        + PAPER.PAPER_ROWS_DED + ' 行）。それより多い分は 2枚目に送ります。';
    }
    if (d !== null && d > PAPER.DEDUCT_ROWS) {
      txt += ' 控除の枠を増やすと、その分 明細に載る行が減ります。';
    }
    if (r === 0) txt += ' 明細の枠 0 ＝ 枠を作らず、打った行の数だけ刷ります。';
    setText('s-rows-note', txt);
    drawSetPaper();                         /* ★行数を打ったら 紙も 変える★ */
  }

  function settingsHint() {
    var f = $('s-format').value, reset = $('s-reset').checked;
    var errs = DOC.validateNumbering({ format: f, resetYearly: reset, partnerCode: 'A001' });
    var fd = DOC.NUMBER_FORMATS.filter(function (x) { return x.key === f; })[0];
    setText('s-format-hint', errs.length ? errs.join(' ')
      : (fd ? fd.label + '＝' + fd.sample + '。' : '') + '「取引先＋年月＋連番」を選ぶ時は、下の欄で取引先コードを入れてください（空のままだと番号を作りません）。');
  }

  /* ═══ ★取引先を1問ずつ聞く★（司さん 2026-08-16「聞いてあげる。埋めさせない。」）═══
     ・問いの中身と ★当てと その根拠★ は seikyu/lib/seikyu-partner-ask.js が持ち主
       （画面で当て直すと、画面と lib が別々の答えを出す）
     ・★1問 答えるたびに倉庫へ書く★（まとめて保存を待たせない）
     ・出る場所は2つ ＝ 入力（作った直後）と 設定。★同じ描き手・同じ配線★
     ・★答え終われば 自分で消える★（答えた人の画面に空欄を残さない） */
  var PTASK = global.SeikyuPartnerAsk;

  function ptAskPartner(where) {
    var id = (where === 'set') ? ($('s-partner') && $('s-partner').value) : (S.cur && S.cur.partner_id);
    /* ★消した 取引先には 聞かない★（2026-10-23 ⑤）＝答えても しまう 先が 無い（倉庫の 行は 消してある） */
    return ptLive(id);
  }
  function ptQs(p) {
    return PTASK.questions({
      partner: p, partners: S.partners, invoices: S.invoices,
      terms: DOC.PAY_TERMS, numberFormat: settings().format,
    });
  }
  /** ★答えたら その場で返す言葉★（日付の計算は seikyu-doc が持ち主） */
  function ptResultOf(q, d) {
    if (q.key === 'payTerm') {
      var t = d.payTerm || { kind: 'none', n: 0 };
      if (!t.kind || t.kind === 'none') return '支払期限は 紙に出しません。';
      var due = DOC.dueDateFrom(todayYmd(), t);
      return due
        ? '今日（' + todayYmd() + '）出すと お支払期限は ' + due + ' になります。'
        : 'この約束では 期限を作れませんでした（日数を入れてください）。';
    }
    if (typeof q.result === 'function') {
      var v = (q.key === 'gensen') ? (d.gensen ? 'yes' : 'no') : d[q.key];
      return q.result(v) || '';
    }
    return '';
  }
  function ptNowLabel(q, d) {
    if (q.key === 'gensen') return (d.gensen === true) ? 'する' : (d.gensen === false) ? 'しない' : '';
    if (q.key === 'payTerm') {
      var t = d.payTerm || {}; if (!t.kind || t.kind === 'none') return '決めていない';
      return termLabel(t);
    }
    if (q.key === 'honor') return String(d.honor || d.keisho || '');
    var v = String(d[q.key] == null ? '' : d[q.key]);
    /* ★空の時は 聞いた言葉で返す★（「出しますか？」に「（入れない）」だと 噛み合わない） */
    return v || (q.skipLabel ? '（' + q.skipLabel + '）' : '（決めていない）');
  }

  function ptAskHTML(where) {
    var p = ptAskPartner(where);
    if (!p) {
      return where === 'set'
        ? '<p class="hint">上で相手を選ぶと、決まっていない事だけを 1問ずつ聞きます。</p>'
        : '';
    }
    var d = (p.data || {});
    var r = ptQs(p);
    var name = String(d.name || '(名称未設定)');
    var h = '<div class="pask" data-pask-where="' + esc(where) + '">';
    h += '<div class="pask-prog">' + esc(name) + '　<b>' + r.total + '問のうち ' + r.done + '問 答えました</b></div>';

    /* ★飛ばす ボタン（どの 問いにも 付ける）★
       ★字は 問いが 決めた 物が 先★（「出さない」「入れない」等）。無ければ「あとで」。 */
    var skipBtn = function (qq) {
      return '<div class="pask-row"><button class="pask-skip btn-ghost" type="button" data-pask-skip="'
        + esc(qq.key) + '">' + esc(qq.skipLabel || 'あとで') + '</button></div>';
    };
    var q = r.next;
    if (!q) {
      h += '<p class="pask-fin">この相手のことは ぜんぶ決まっています。</p>';
    } else {
      h += '<div class="pask-q"><div class="pask-qt">' + esc(q.q) + '</div>';
      if (q.hint) h += '<p class="pask-hint">' + q.hint.replace(/★/g, '') + '</p>';
      if (q.guess) {
        h += '<div class="pask-guess">当てました：<b>' + esc(ptGuessLabel(q)) + '</b>'
          + '<button class="pask-why btn-ghost" type="button" data-pask-why="' + esc(q.key) + '">なぜ？</button></div>';
      }
      if (q.kind === 'pick') {
        h += '<div class="pask-opts">' + q.options.map(function (o) {
          var on = (String(q.now) === String(o.v));
          return '<button class="pask-o ' + (on ? 'on btn-primary' : 'btn-ghost') + '" type="button" data-pask-pick="'
            + esc(q.key) + '" data-v="' + esc(o.v) + '">' + esc(o.t) + '</button>';
        }).join('') + '</div>';
        /* ★★どの問いも 飛ばせる★★（2026-09-10 専門家の 審査）
           ★実測★ 飛ばす ボタンを 描いていたのは ★打つ形（text）だけ★。
             選ぶ形（敬称・支払いの約束）と はい/いいえ（源泉）は
             ★答えるまで カードが 消えなかった★＝本題（品名・金額）の 前に
             ★意味の 分からない 問い（源泉徴収）が 立ちはだかっていた★。
           ⇒ ★あとで を どの問いにも 付ける★（答えは 空のまま・もう 聞かない）。 */
        h += skipBtn(q);
        if (q.key === 'payTerm' && (q.now === 'days' || q.now === 'nextDay')) {
          h += '<div class="pask-n"><input class="finput num" id="pask-n" type="text" inputmode="numeric" '
            + 'placeholder="日数" value="' + esc((d.payTerm && d.payTerm.n) || '') + '">'
            + '<button class="pask-ok btn-primary" type="button" data-pask-ok="payTerm">これで</button></div>';
        }
      } else if (q.kind === 'yesno') {
        h += '<div class="pask-opts">'
          + '<button class="pask-o ' + (q.now === 'yes' ? 'on btn-primary' : 'btn-ghost') + '" type="button" data-pask-pick="' + esc(q.key) + '" data-v="yes">する</button>'
          + '<button class="pask-o ' + (q.now === 'no' ? 'on btn-primary' : 'btn-ghost') + '" type="button" data-pask-pick="' + esc(q.key) + '" data-v="no">しない</button>'
          + '</div>';
        h += skipBtn(q);
      } else {
        var val = q.now || (q.guess ? q.guess.value : '');
        h += '<input class="finput" id="pask-t" type="text" value="' + esc(val) + '">';
        if (q.chips && q.chips.length) {
          h += '<div class="pask-chips">' + q.chips.map(function (c) {
            return '<button class="pask-c btn-ghost" type="button" data-pask-chip="' + esc(c.v) + '">' + esc(c.t) + '</button>';
          }).join('') + '</div>';
        }
        h += '<div class="pask-row"><button class="pask-ok btn-primary" type="button" data-pask-ok="' + esc(q.key) + '">これで</button>';
        if (q.skipLabel) h += '<button class="pask-skip btn-ghost" type="button" data-pask-skip="' + esc(q.key) + '">' + esc(q.skipLabel) + '</button>';
        h += '</div>';
      }
      h += '</div>';
    }

    var answered = r.list.filter(function (x) { return x.done; });
    if (answered.length) {
      h += '<div class="pask-done"><div class="pask-done-h">答えた物（押すと直せます）</div>'
        + answered.map(function (x) {
          var res = ptResultOf(x, d);
          return '<button class="pask-d" type="button" data-pask-again="' + esc(x.key) + '">'
            + '<span class="pask-d-k">' + esc(ptQTitle(x)) + '</span>'
            + '<span class="pask-d-v">' + esc(ptNowLabel(x, d)) + '</span>'
            + (res ? '<span class="pask-d-r">' + esc(res) + '</span>' : '')
            + '</button>';
        }).join('') + '</div>';
    }
    h += '</div>';
    return h;
  }

  var PT_TITLE = {
    name: '会社名', honor: '敬称', person: '担当者', payTerm: '支払いの約束',
    gensen: '源泉徴収', addr: '住所', code: '取引先コード',
  };
  function ptQTitle(q) { return PT_TITLE[q.key] || q.key; }
  function ptGuessLabel(q) {
    var g = q.guess; if (!g) return '';
    if (q.key === 'gensen') return g.value === 'yes' ? 'する' : 'しない';
    if (q.key === 'payTerm') return termLabel({ kind: g.value, n: 0 });
    return String(g.value);
  }

  /* ═══ ★この1通のことを 1問ずつ聞く★（件名・支払期限）════════════════════
     ★別ウィザードを作らない★＝下の「細かく決める」と ★同じ値の 2つの見え方★。
     ★見た目は 取引先の聞く形（pask）と同じ物を使う★＝作り直さない。
     ★1問ごと保存★／★答えたら その場で返す★／★当てた物は 根拠を見せる★。 */
  var IASK = (typeof window !== 'undefined' && window.SeikyuInvoiceAsk) || null;

  function invAskCtx() {
    var v = S.cur; if (!v || !IASK) return null;
    var all = (S.list || []).filter(function (x) { return x && x.id !== v.id; });
    var prev = all.filter(function (x) { return x.partner_id && x.partner_id === v.partner_id; })
      .sort(function (a, b) { return String(b.issue_ymd || '').localeCompare(String(a.issue_ymd || '')); })[0] || null;
    return {
      inv: v, issue: v.issue_ymd || '', prev: prev, others: all,
      partner: (S.partners || []).filter(function (x) { return x.id === v.partner_id; })[0] || null,
      dueFrom: function (ymd, term) { return DOC.dueDateFrom(ymd, term); },
      payTerms: DOC.PAY_TERMS,
      answered: (v.data && v.data.askOk) || {},
      /* ★今の設定で 紙に出るか★（返しの言葉を 設定に追わせる＝言い切らない） */
      subjectOnPaper: subjectOnFor(v.partner_id),
    };
  }

  function invAskHTML() {
    var c = invAskCtx(); if (!c) return '';
    var r = IASK.progress(c);
    var h = '<div class="pask" data-iask="1">';
    h += '<div class="pask-prog"><b>' + r.total + '問のうち ' + r.done + '問 答えました</b></div>';
    var q = r.next;
    if (!q) { h += '<p class="pask-fin">この1通のことは ぜんぶ決まっています。</p>'; }
    else {
      h += '<div class="pask-q"><div class="pask-qt">' + esc(q.q) + '</div>';
      if (q.hint) h += '<p class="pask-hint">' + esc(q.hint) + '</p>';
      if (q.guess) {
        h += '<div class="pask-guess">当てました：<b>' + esc(q.guess.value) + '</b>'
          + '<button class="pask-why btn-ghost" type="button" data-iask-why="' + esc(q.key) + '">なぜ？</button></div>';
      }
      var val = q.now || (q.guess ? q.guess.value : '');
      h += '<input class="finput" id="iask-t" type="' + (q.kind === 'date' ? 'date' : 'text') + '" value="' + esc(val) + '">';
      /* ★もう欄に入っている物は 札に出さない★（同じ字が2つ並ぶと 押す意味が無い） */
      var chips = (q.chips || []).filter(function (c2) { return String(c2.v) !== String(val); });
      if (chips.length) {
        h += '<div class="pask-chips">' + chips.map(function (c2) {
          return '<button class="pask-c btn-ghost" type="button" data-iask-chip="' + esc(c2.v) + '">' + esc(c2.v) + '</button>';
        }).join('') + '</div>';
      }
      h += '<div class="pask-row"><button class="pask-ok btn-primary" type="button" data-iask-ok="' + esc(q.key) + '">これで</button>'
        + '<button class="pask-skip btn-ghost" type="button" data-iask-skip="' + esc(q.key) + '">' + esc(q.skipLabel || '飛ばす') + '</button></div>';
      h += '</div>';
    }
    /* 答えた物＝押すと 聞き直せる（その場の返しも 出す） */
    var done = r.list.filter(function (x) { return x.done; });
    if (done.length) {
      h += '<div class="pask-done"><div class="pask-done-h">答えた物（押すと直せます）</div>'
        + done.map(function (x) {
          var now = (x.key === 'subject') ? ((S.cur.data && S.cur.data.subject) || '') : (S.cur.due_ymd || '');
          var res = x.q.result ? x.q.result(now) : '';
          return '<button class="pask-d" type="button" data-iask-again="' + esc(x.key) + '">'
            + '<span class="pask-d-k">' + esc(x.key === 'subject' ? '件名' : '支払期限') + '</span>'
            + '<span class="pask-d-v">' + esc(now || '（入れていません）') + '</span>'
            + (res ? '<span class="pask-d-r">' + esc(res) + '</span>' : '')
            + '</button>';
        }).join('') + '</div>';
    }
    h += '</div>';
    return h;
  }

  /* 押した時（★取引先の聞く形とは 別のハンドラ★＝混ぜると どちらの答えか 分からなくなる） */
  function bindInvAsk() {
    var host = $('inv-ask'); if (!host || host.dataset.bound) return;
    host.dataset.bound = '1';
    host.addEventListener('click', function (ev) {
      var t = ev.target;
      var why = t.closest && t.closest('[data-iask-why]');
      if (why) {
        var c = invAskCtx(); if (!c) return;
        var q = IASK.progress(c).list.filter(function (x) { return x.key === why.dataset.iaskWhy; })[0];
        var qq = (q && q.q) || IASK.questions(c).filter(function (x) { return x.key === why.dataset.iaskWhy; })[0];
        if (qq && qq.guess) {
          uiNote('どうして そう当てたか', esc(qq.q) + '：<b>' + esc(qq.guess.value) + '</b><br>'
            + esc(qq.guess.why) + '<br><span class="pask-note">当てただけです。直せば そのまま変わります。</span>');
        }
        return;
      }
      var chip = t.closest && t.closest('[data-iask-chip]');
      if (chip) { var i = $('iask-t'); if (i) { i.value = chip.dataset.iaskChip; i.focus(); } return; }
      var okb = t.closest && t.closest('[data-iask-ok]');
      if (okb) { invAskAnswer(okb.dataset.iaskOk, ($('iask-t') && $('iask-t').value) || ''); return; }
      var skip = t.closest && t.closest('[data-iask-skip]');
      if (skip) { invAskAnswer(skip.dataset.iaskSkip, ''); return; }
      var again = t.closest && t.closest('[data-iask-again]');
      if (again) {
        var v = S.cur; if (!v) return;
        var okm = Object.assign({}, (v.data && v.data.askOk) || {});
        delete okm[again.dataset.iaskAgain];
        /* ★聞き直す＝今の中身も 空に戻す★（でないと「入っている＝済み」で また出ない） */
        if (again.dataset.iaskAgain === 'subject') { v.data.subject = ''; }
        else if (again.dataset.iaskAgain === 'period') { v.data.lead = ''; }
        else { v.due_ymd = ''; }
        v.data.askOk = okm;
        fillEdit();
        renderInvAsk();
      }
    });
  }

  /* ═══ ★紙の作りを 1問ずつ聞く★（⑤明細の列・⑥紙の行数）════════════════
     ★聞く前に 数える★＝出した請求書を数えて「使っていない列」「足りる行数」を当てる。
     ★見た目は 取引先・この1通の聞く形（pask）と同じ物★＝作り直さない。
     ★1問ごと保存★（答えた瞬間に 会社の設定へ書く）。 */
  var PASK2 = (typeof window !== 'undefined' && window.SeikyuPaperAsk) || null;

  function paperAskCtx() {
    if (!PASK2 || !S.org) return null;
    var st = settings();
    var spec = COLS.normalizeSpec((S.org && S.org.invoiceCols) || TPL.getOrDefault(st.template).cols);
    /* ★出した紙だけ 数える★（下書きは 実績ではない） */
    var issued = (S.list || []).filter(function (v) { return v && v.status && v.status !== 'draft'; });
    var def = TPL.getOrDefault(st.template);
    return {
      cols: spec, invoices: issued,
      rows: st.paperRows, defaultRows: (def && def.rows) || PAPER.ROWS_FIRST || 0,
      answered: (S.org && S.org.paperAskOk) || {},
      cellOf: function (ln, col, i, sp) { return COLS.cellOf(ln, col, i, sp); },
      roleOf: function (sp, col) { return COLS.roleOfIn(sp, col); },
    };
  }

  function paperAskHTML() {
    var c = paperAskCtx(); if (!c) return '';
    var r = PASK2.progress(c);
    var h = '<div class="pask" data-paskp="1">';
    h += '<div class="pask-prog"><b>' + r.total + '問のうち ' + r.done + '問 答えました</b></div>';
    var q = r.next;
    if (!q) { h += '<p class="pask-fin">紙の作りは ぜんぶ決まっています。</p>'; }
    else {
      h += '<div class="pask-q"><div class="pask-qt">' + esc(q.q) + '</div>';
      if (q.hint) h += '<p class="pask-hint">' + esc(q.hint) + '</p>';
      if (q.guess) {
        h += '<div class="pask-guess">当てました：<b>' + esc(String(q.guess.value)) + '</b>'
          + '<button class="pask-why btn-ghost" type="button" data-paskp-why="' + esc(q.key) + '">なぜ？</button></div>';
      }
      if (q.kind === 'yesno') {
        h += '<div class="pask-opts">'
          + '<button class="pask-o btn-ghost" type="button" data-paskp-pick="' + esc(q.key) + '" data-v="yes">消す</button>'
          + '<button class="pask-o btn-ghost" type="button" data-paskp-pick="' + esc(q.key) + '" data-v="no">このまま残す</button>'
          + '</div>';
      } else {
        h += '<div class="pask-opts">' + (q.options || []).map(function (o) {
          return '<button class="pask-o btn-ghost" type="button" data-paskp-pick="' + esc(q.key) + '" data-v="' + esc(o.v) + '">' + esc(o.t) + '</button>';
        }).join('') + '</div>';
      }
      h += '</div>';
    }
    h += '</div>';
    return h;
  }

  function renderPaperAsk() {
    var card = $('paper-ask-card'), host = $('paper-ask');
    if (!card || !host) return;
    var c = paperAskCtx();
    var on = !!(c && PASK2.progress(c).next);
    show(card, on);
    host.innerHTML = on ? paperAskHTML() : '';
    bindPaperAsk();
  }

  /** ★1問ごと保存★（会社の設定へ書く。答えた印も 会社の設定に持つ） */
  function paperAskAnswer(key, val) {
    var c = paperAskCtx(); if (!c) return;
    var q = PASK2.questions(c).filter(function (x) { return x.key === key; })[0];
    if (!q) return;
    if (/^col:/.test(key)) {
      if (val === 'yes') {
        var spec = COLS.normalizeSpec((S.org && S.org.invoiceCols) || TPL.getOrDefault(settings().template).cols);
        var next = spec.items.filter(function (x) { return x !== q.col; });
        var errs = COLS.validate(next);
        if (errs.length) { box('col-err', errs.join(' ')); return; }   /* ★消せない時は 消さない★ */
        spec.items = next;
        S.org = Object.assign({}, S.org || {}, { invoiceCols: spec });
      }
    } else if (key === 'rows') {
      S.org = Object.assign({}, S.org || {}, { invoicePaperRows: rowsSetting(val) });
    }
    var okm = Object.assign({}, (S.org && S.org.paperAskOk) || {});
    okm[key] = true;
    S.org = Object.assign({}, S.org || {}, { paperAskOk: okm });
    box('col-ok', q.result ? q.result(val) : '');
    fillSettings();
    renderPaperAsk();
    savePaperAsk();
  }
  /** ★保存できない時は 何もしない（「保存しました」と嘘を言わない）★ */
  function savePaperAsk() {
    if (!(S.store && S.store.org)) return;
    S.store.org.save({
      invoiceCols: S.org.invoiceCols, invoicePaperRows: S.org.invoicePaperRows, paperAskOk: S.org.paperAskOk,
    }).then(function (r) {
      if (!r || !r.ok) box('set-err', '保存できませんでした（' + ((r && r.reason) || '') + '）');
      else if (r.data) S.org = orgYomu(r.data);
    });
  }

  function bindPaperAsk() {
    var host = $('paper-ask'); if (!host || host.dataset.bound) return;
    host.dataset.bound = '1';
    host.addEventListener('click', function (ev) {
      var t = ev.target;
      var why = t.closest && t.closest('[data-paskp-why]');
      if (why) {
        var c = paperAskCtx(); if (!c) return;
        var q = PASK2.questions(c).filter(function (x) { return x.key === why.dataset.paskpWhy; })[0];
        if (q && q.guess) {
          uiNote('どうして そう当てたか', esc(q.q) + '<br>' + esc(q.guess.why).replace(/★/g, '')
            + '<br><span class="pask-note">当てただけです。ちがう物を押せば そのまま変わります。</span>');
        }
        return;
      }
      var pick = t.closest && t.closest('[data-paskp-pick]');
      if (pick) { paperAskAnswer(pick.dataset.paskpPick, pick.dataset.v); }
    });
  }

  function renderInvAsk() {
    var card = $('inv-ask-card'), host = $('inv-ask');
    if (!card || !host) return;
    var c = invAskCtx();
    var on = !!(c && !locked() && IASK.progress(c).next);
    show(card, on);
    host.innerHTML = on ? invAskHTML() : '';
    bindInvAsk();
  }

  /** ★1問ごと保存★（答えた瞬間に この1通へ書く。最後まで行かないと保存されない、にしない） */
  function invAskAnswer(key, val) {
    var v = S.cur; if (!v) return;
    v.data = v.data || {};
    if (key === 'subject') { v.data.subject = String(val == null ? '' : val).trim(); }
    else if (key === 'due') { v.due_ymd = String(val == null ? '' : val).trim(); }
    /* ★対象期間は 紙の頭の1行(lead)そのもの★＝★値の持ち主を 2つにしない★
       （聞く形と 編集画面の「◯年◯月分」の欄が 同じ物を 指す） */
    else if (key === 'period') { v.data.lead = String(val == null ? '' : val).trim(); }
    var okm = Object.assign({}, v.data.askOk || {});
    okm[key] = true;                                  // ★「飛ばす」も 答えたうち★（空のまま 何度も聞かない）
    v.data.askOk = okm;
    fillEdit();
    renderInvAsk();
    /* ★1問ごと保存★（最後まで行かないと保存されない、にしない）。
       ★下書きにできない時（請求日や番号が空）は 黙って何もしない★＝
       「保存しました」と嘘を言わない。その時は 下の「下書き保存」で残る。
       ★★2026-09-10 相手が 決まる前は しまわない★★
         ＝質問カードを 1つ 押しただけで
           「（取引先が未選択）0円」の 下書きが 倉庫に たまっていた
           （司さんの 一覧の 絵に その行が 8件 並んでいた）。
         ★しまう 決めは jidoHozon と 同じ★（2か所で 別々に 決めない）。 */
    S.dirty = true;                 /* ★答えた＝直った★（jidoHozon は 印が 無いと 動かない） */
    jidoHozon(true);
  }

  function renderPtAsk() {
    var setHost = $('pt-ask-set');
    if (setHost) setHost.innerHTML = ptAskHTML('set');
    var card = $('pt-ask-card'), editHost = $('pt-ask-edit');
    if (card && editHost) {
      var p = ptAskPartner('edit');
      var r = p ? ptQs(p) : null;
      /* ★出すのは まだ答えていない事が在る時だけ★（答えた人の画面に空欄を残さない） */
      var on = !!(p && r && r.next && !locked());
      show(card, on);
      editHost.innerHTML = on ? ptAskHTML('edit') : '';
    }
    /* ★同じ値を2か所で別々に持たない★＝「ぜんぶ見る」も同時に描き直す */
    if ($('s-partner')) fillPartnerForm($('s-partner').value);
    ptHeads();   /* ★札の 一言も 同じ 値から★（答えた 敬称・紙が 閉じた 札にも すぐ 出る） */
  }

  /** ★1問ごとに保存★（倉庫へ書けなければ 画面の値も戻す＝嘘の成功を出さない） */
  function ptAskSave(id, add, ok) {
    var p = partnerById(id); if (!p) return Promise.resolve();
    var askOk = Object.assign({}, (p.data && p.data.askOk) || {});
    if (ok) askOk[ok] = true;
    var patch = Object.assign({}, add, { askOk: askOk });
    /* 先に手元へ入れて すぐ描く（返事を待たせない）。書けなければ読み直して戻す */
    p.data = Object.assign({}, p.data || {}, patch);
    renderPtAsk();
    if (S.cur) { recalc(); fillEdit(); }
    ptErrKaku('kiku:' + id, '');
    return S.store.partners.patch(id, patch).then(function (r) {
      if (!r || !r.ok) {
        ptErrKaku('kiku:' + id, '保存できませんでした（' + ((r && r.reason) || '理由不明') + '）。もう一度 押してください。');
        return ptYomu().then(function () { renderPtAsk(); kamiYoyaku(); });
      }
      return ptYomu().then(function () { renderPtAsk(); kamiYoyaku(); });
    }).catch(function (e) {
      ptErrKaku('kiku:' + id, '保存できませんでした（' + ((e && e.message) || 'error') + '）。もう一度 押してください。');
    });
  }

  function ptAskAnswer(where, key, v, tobasu) {
    var p = ptAskPartner(where); if (!p) return Promise.resolve();
    var d = p.data || {};
    var add = {}, markOk = key;
    /* ★★飛ばした時は 値を 作らない★★（2026-09-10 どの問いも 飛ばせるように した）
       ＝「あとで」で 空を 入れると
         ・支払いの約束 … kind:'' の 約束が できて ★期限が 出ない紙★に なる
         ・源泉徴収 … しない と 同じに なる（それは 答えた事に なってしまう）
       ⇒ ★答えた印だけ 付けて 中身は 触らない★（もう 聞かない・値は そのまま）。 */
    if (tobasu) return ptAskSave(p.id, {}, key);
    if (key === 'honor') { add.honor = v; add.keisho = v; }
    else if (key === 'gensen') { add.gensen = (v === 'yes'); }
    else if (key === 'payTerm') {
      var n = Math.trunc(Number(($('pask-n') && $('pask-n').value) || (d.payTerm && d.payTerm.n) || 0));
      add.payTerm = { kind: v, n: n };
      /* ★日数が要る約束は 日数を聞くまで「答えた」にしない★（0日後の期限を黙って作らない） */
      if ((v === 'days' || v === 'nextDay') && !(n > 0)) markOk = null;
    } else { add[key] = String(v == null ? '' : v).trim(); }
    return ptAskSave(p.id, add, markOk);
  }

  function bindPtAsk() {
    ['pt-ask-set', 'pt-ask-edit'].forEach(function (hostId) {
      var host = $(hostId); if (!host) return;
      host.addEventListener('click', function (ev) {
        var t = ev.target;
        var box_ = t.closest && t.closest('[data-pask-where]');
        var where = (box_ && box_.dataset.paskWhere) || (hostId === 'pt-ask-set' ? 'set' : 'edit');
        var p = ptAskPartner(where); if (!p) return;

        var why = t.closest && t.closest('[data-pask-why]');
        if (why) {
          var q = ptQs(p).list.filter(function (x) { return x.key === why.dataset.paskWhy; })[0];
          if (q && q.guess) {
            box('pt-ok', '');
            uiNote('どうして そう当てたか', esc(ptQTitle(q)) + '：<b>' + esc(ptGuessLabel(q)) + '</b><br>'
              + esc(q.guess.why) + '<br><span class="pask-note">当てただけです。ちがう物を押せば そのまま変わります。</span>');
          }
          return;
        }
        var pick = t.closest && t.closest('[data-pask-pick]');
        if (pick) { ptAskAnswer(where, pick.dataset.paskPick, pick.dataset.v); return; }
        var chip = t.closest && t.closest('[data-pask-chip]');
        if (chip) { var i = $('pask-t'); if (i) { i.value = chip.dataset.paskChip; i.focus(); } return; }
        var okb = t.closest && t.closest('[data-pask-ok]');
        if (okb) {
          var k = okb.dataset.paskOk;
          if (k === 'payTerm') { ptAskAnswer(where, 'payTerm', (p.data && p.data.payTerm && p.data.payTerm.kind) || 'none'); return; }
          ptAskAnswer(where, k, ($('pask-t') && $('pask-t').value) || '');
          return;
        }
        var skip = t.closest && t.closest('[data-pask-skip]');
        if (skip) { ptAskAnswer(where, skip.dataset.paskSkip, '', true); return; }
        var again = t.closest && t.closest('[data-pask-again]');
        if (again) {
          var key = again.dataset.paskAgain;
          var askOk = Object.assign({}, (p.data && p.data.askOk) || {});
          delete askOk[key];
          p.data = Object.assign({}, p.data || {}, { askOk: askOk });
          renderPtAsk();
          S.store.partners.patch(p.id, { askOk: askOk });
        }
      });
    });
  }

  /** 小さな知らせ（★知らせの出口は1つ★＝alert は使わない） */
  function uiNote(title, html) {
    var d = $('pask-note-box');
    if (!d) {
      d = document.createElement('div');
      d.id = 'pask-note-box';
      d.className = 'pask-note-box';
      d.innerHTML = '<div class="pask-note-in"><h3 id="pask-note-t"></h3><div id="pask-note-b"></div>'
        + '<button class="btn-primary" type="button" id="pask-note-x">閉じる</button></div>';
      document.body.appendChild(d);
      d.addEventListener('click', function (ev) {
        if (ev.target.id === 'pask-note-x' || ev.target === d) d.style.display = 'none';
      });
    }
    $('pask-note-t').textContent = title;
    $('pask-note-b').innerHTML = html;
    d.style.display = '';
  }

  /* ══ ★この相手だけの紙★（司さん 2026-08-29）════════════════════════
     ★何も選ばなければ 会社の既定のまま★＝今までと 1ドットも 変わらない。
     決める順番は seikyu-scope.js が 1か所で持っている（画面で 別の判定をしない）。 */
  /* ★押した時の配線は 描く時に する★（画面の他の所と 同じやり方）
     ＝ログインの後だけ縛る形にすると ★試験で 1回も押せない★（2026-08-29 に踏んだ）。 */
  function bindPartnerPaper() {
    var box2 = $('s-prows'); if (!box2 || box2.dataset.bound) return;
    box2.dataset.bound = '1';
    /* ★様式（s-ptpl）は ここで 拾わない★＝変える 道は ptTplKaeru 1本（TPL-AITE C1） */
    ['s-prows', 's-psubject'].forEach(function (id) {
      var el = $(id); if (!el) return;
      /* ★選んだ その場で 効かせる★（保存を押すまで 何も変わらない、にしない） */
      var run = function () {
        var pp = partnerById($('s-partner') && $('s-partner').value);
        if (!pp) return;
        pp.data = pp.data || {};
        pp.data.paper = partnerPaperFromForm(pp.id);
        fillPartnerPaper(pp);
        renderColEditor();
      };
      el.addEventListener('change', run);
      el.addEventListener('input', run);
    });
    if ($('b-pcols-own')) $('b-pcols-own').addEventListener('click', function () { partnerColsOwn(true); });
    if ($('b-pcols-clear')) $('b-pcols-clear').addEventListener('click', function () { partnerColsOwn(false); });
  }

  /* ★この相手に出す口座★（2026-09-02・実物45枚＝相手ごとに 1〜6行で 違っていた）
     ★聞いてあげる。埋めさせない★＝打たせない。会社の設定に在る口座を そのまま 出して 選ばせるだけ。
     ・何も触らなければ ★全部★（＝今までと 同じ紙）
     ・1つも 選ばないは ★全部に 戻す★（紙から 振込先が 消える方が 危ない）
     ・★会社から 消えた口座を 選んだままの時は そう言う★（黙って 減らさない） */
  function renderPartnerBanks(p) {
    var host = $('s-pbanks'); if (!host) return;
    var all = PAPER.bankLines(settings().bank || '');
    var pick = PAPER.banksFor({ bank: settings().bank || '' }, SCOPE.partnerPaper(p));
    var chosen = SCOPE.partnerPaper(p).banks;
    if (!all.length) {
      host.innerHTML = '';
      setText('s-pbanks-why', '会社の設定に 口座が まだ ありません。'
        + '「会社の設定」の お振込先に 入れると、ここで 相手ごとに 選べます。');
      return;
    }
    host.innerHTML = all.map(function (line, i) {
      var on = !Array.isArray(chosen) || !chosen.length
        || pick.lines.indexOf(line) >= 0;
      return '<label class="pbank"><input type="checkbox" data-bank="' + i + '"'
        + (on ? ' checked' : '') + '> <span>' + esc(line) + '</span></label>';
    }).join('');
    Array.prototype.forEach.call(host.querySelectorAll('input[data-bank]'), function (cb) {
      cb.addEventListener('change', function () {
        var pp = partnerById($('s-partner') && $('s-partner').value);
        if (!pp) return;
        pp.data = pp.data || {};
        pp.data.paper = partnerPaperFromForm(pp.id);
        fillPartnerPaper(pp);
        renderColEditor();
      });
    });
    var n = pick.lines.length;
    var why = (!Array.isArray(chosen) || !chosen.length)
      ? '今は 会社の口座を 全部（' + all.length + '）出します。'
      : ('この相手には ' + n + '／' + all.length + ' を 出します。');
    if (pick.missing.length) {
      why += '会社の設定から 消えた口座が ' + pick.missing.length + ' あります（出しません）：'
        + pick.missing.join(' ／ ') + '';
    }
    why += ' 1つも 選ばないと 全部 出します（紙から 振込先が 消えないように）。';
    /* ★紙の 上の 行で 数える★（長い 口座は 名義が 2行目に なる＝口座の 数より 行が 多い・2026-10-13） */
    var gyo = PAPER.bankKumi(pick.lines).length;
    if (gyo > PAPER.BANK_ROWS_FREE) {
      why += ' 振込先が 紙の 上で ' + gyo + '行 なので 明細に使える行が '
        + (PAPER.maxRowsOf(false, 0, 0, PAPER.BANK_ROWS_FREE) - PAPER.maxRowsOf(false, 0, 0, gyo))
        + ' 減ります（紙から 字が 切れないように）。';
    }
    setText('s-pbanks-why', why);
  }

  function fillPartnerPaper(p) {
    var sel = $('s-ptpl'); if (!sel) return;
    bindPartnerPaper();
    var pp = SCOPE.partnerPaper(p);
    var st = settings();
    /* ★隠した 控えは 24通り 全部（k- も）を 持つ★（TPL.list は 6つだけ＝足さないと 口座や 行数を 触った 時に 様式が 落ちる・C1）。
       今の 選びに 無い 前の 様式（elegant）を 持つ 相手は その 名も 足す＝同じ 理由 */
    var ids = tplZenbuId();
    if (pp.template && TPL.get(pp.template) && ids.indexOf(pp.template) < 0) ids.push(pp.template);
    fillSelect(sel, [{ v: '', t: '会社の既定のまま' }].concat(ids.map(function (id) {
      return { v: id, t: TPL.getOrDefault(id).label };
    })), pp.template || '');
    $('s-prows').value = (pp.paperRows === undefined || pp.paperRows === null || pp.paperRows === '')
      ? '' : String(pp.paperRows);
    $('s-psubject').value = (pp.subjectOn === true) ? 'on' : ((pp.subjectOn === false) ? 'off' : '');
    var own = !!(pp.cols && pp.cols.items && pp.cols.items.length);
    show($('b-pcols-own'), !own);
    show($('b-pcols-clear'), own);
    var imaT = p ? templateForPartner(p.id) : st.template;
    var moto = own ? ptColsTpls(pp) : [];
    setText('s-pcols-hint', !own ? '今は 会社の既定の列です。'
      : (moto.indexOf(imaT) >= 0)
        ? ('この相手だけの列です（' + pp.cols.items.length + '本）。下の「明細の列」で 直せます。')
        : ('この相手だけの列（' + pp.cols.items.length + '本）は'
          + (moto.length ? '「' + TPL.getOrDefault(moto[0]).label + '」の 紙の為の 列なので、' : ' どの様式にも 合わないので、')
          + '今の紙「' + TPL.getOrDefault(imaT).label + '」では 使わず、様式の 列で 出します（消してはいません'
          + (moto.length ? '。「' + TPL.getOrDefault(moto[0]).label + '」に 戻すと また 使います' : '') + '）。'));
    renderPartnerBanks(p);
    drawPtTplNow(p);
  }
  /** 型3つ × ［No.］［備考］［控除］＝選べる 24通りの id */
  function tplZenbuId() {
    var out = [];
    TPL.kataList().forEach(function (k) {
      [true, false].forEach(function (no) { [true, false].forEach(function (memo) { [true, false].forEach(function (koujo) {
        out.push(TPL.kumiId({ kata: k.k, no: no, memo: memo, koujo: koujo }));
      }); }); });
    });
    return out;
  }
  /** ★この取引先に 今 出る紙を 1行で★（「ぜんぶ見る」を 開かなくても 見える所に 出す）
   *  （2026-10-23 司さん「会社ごとに 請求書の様式の変えも ちゃんとできるか 分かりにくい」）
   *  ＝前は 取引先の 紙の様式が「ぜんぶ見る」の 畳みの 中に だけ 在り、
   *    ★今 どの紙で 出るのか★は どこにも 出ていなかった。
   *  ★［変える］で 開く 部品・［保存］・戻す・知らせも ここで 描く★（TPL-AITE C2・C3・C9＝描く 所は 1つ） */
  function drawPtTplNow(p) {
    drawTplPtList();                      /* 会社の「紙の様式」の 一覧も 合わせる */
    var row = $('s-pt-tpl-row'); if (!row) return;
    var pid = (p && ptLive(p.id)) ? p.id : '';
    if (S.ptTplAki !== pid) S.ptTplAki = '';        /* 相手を 替えたら 閉じる */
    var aki = !!pid && S.ptTplAki === pid;
    var e = S.ptErabi[pid] || {}, chu = !!S.ptOkuri[pid];
    var cur = pid ? templateForPartner(pid) : '', own = false, zenkai = false;
    show(row, !!pid);
    if (pid) {
      var pt = SCOPE.partnerPaper(p).template, g = tplFromRireki(pid);
      own = !!(pt && TPL.get(pt)); zenkai = !own && !!(g && g.id === cur);
      setText('s-pt-tpl-now', TPL.getOrDefault(cur).label + (own ? '' : zenkai ? '（前回と同じ）' : '（会社と同じ）') + ptTplJo(pid));
    }
    var ob = $('b-pt-tpl-open');
    ob.textContent = aki ? '閉じる' : '変える';
    ob.setAttribute('aria-expanded', aki ? 'true' : 'false');
    show($('s-pt-tpl-box'), aki);
    if (aki) {
      renderTplKumi($('s-pt-tpl'), cur, function (id) {
        /* ★押した 組は 会社と 同じでも id で 持つ★／もう 持って いる 組なら 何もしない（C2） */
        if (SCOPE.partnerPaper(partnerById(pid)).template !== id) ptTplKaeru(pid, id);
      });
    }
    var mada = e.j === 'mada' || e.j === 'dame';
    box('s-pt-tpl-ok', (e.j === 'sumi' && S.ptSumiMise === pid) ? '紙の様式を保存しました。' : '');
    box('s-pt-tpl-err', e.j === 'dame' ? '保存できませんでした（' + e.why + '）。もう一度押してください。' : e.j === 'fumei' ? PT_FUMEI : '');
    show($('s-pt-tpl-btns'), aki || mada);
    show($('b-pt-tpl-modosu'), aki && (own || zenkai));
    /* ★返事まで 塞ぐのは 送った 相手だけ★（C9） */
    Array.prototype.forEach.call($('s-pt-tpl').querySelectorAll('button'), function (b) { b.disabled = chu; });
    $('b-pt-tpl-save').disabled = chu || !mada;      /* 選んで いない 時は しまう 物が 無い */
    $('b-pt-tpl-modosu').disabled = chu;
    if ($('b-pt-save')) $('b-pt-save').disabled = !p || chu;
  }

  /* ═══ ★取引先の 紙の 様式＝選ぶ・しまう・名を 出す★（TPL-AITE・定め sadame_tpl_aite_v5.md）═══ */
  var PT_KIGEN = 20000;      /* 返事を 待つ 長さ（会社の SET_KIGEN と 同じ） */
  var PT_FUMEI = '保存できたか、まだ分かりません。アプリを閉じて開き直してください。';
  var PT_JO = { mada: '（未保存）', oku: '（保存中）', fumei: '（保存中）', dame: '（保存できていません）' };
  /** 倉庫に 入ったと まだ 言えない 相手の 印（済み・選んで いない＝''） */
  function ptTplJo(pid) {
    var e = S.ptErabi[pid];
    return (e && ptLive(pid) && PT_JO[e.j]) || '';
  }
  /** ★相手の 様式の 名★＝出す 所は 全部 ここ（C8）。様式を 持たず 決まって いる 相手は '' */
  function ptTplNa(pid) {
    var t = SCOPE.partnerPaper(partnerById(pid)).template, jo = ptTplJo(pid);
    if (t && TPL.get(t)) return TPL.getOrDefault(t).label + jo;
    return jo ? '会社と同じ' + jo : '';
  }
  /** 状態か 一覧が 変わったら 名を 出す 所を 全部 描き直す（C8） */
  function ptTplEgaku() {
    drawPtTplNow(partnerById($('s-partner') && $('s-partner').value));
    ptHeads();
    /* 入力の 1行は ★入力の 1通★で 描く（一覧の「確認」で 入れ替えて いる 間の 別の 1通で 塗らない） */
    var ima = S.cur;
    if (S.lookMae) S.cur = S.lookMae.cur;
    try { renderTplAsk(); } finally { S.cur = ima; }
  }
  /** data に 重ねる 3つだけ（様式・時刻・k- の 控え）を 作る（C6）。id が '' ＝会社と 同じ */
  function ptTplKasane(d, id, at) {
    var paper = Object.assign({}, (d && d.paper) || {}, { templateAt: at });
    if (id) paper.template = id; else delete paper.template;
    return { paper: paper, paperTplK: ptTplK(id, at) };
  }
  function ptTplK(id, at) { return /^k-/.test(id || '') ? { id: id, at: at || null } : null; }
  /** ★取引先の 様式を 変える 道は これ 1本★（C1・戻す＝id ''）。その場で 手元と 発行に 効く。倉庫へは［保存］ */
  function ptTplKaeru(pid, id) {
    var p = ptLive(pid);
    if (!p || (id && !TPL.get(id)) || S.ptOkuri[pid]) return;
    var mae = Date.parse(SCOPE.partnerPaper(p).templateAt || '');
    /* ★時刻は 必ず 前より 進める★（端末の 時計が 遅れて いても・C1） */
    var at = new Date(Math.max(Date.now(), mae > 0 ? mae + 1 : 0)).toISOString();
    p.data = Object.assign({}, p.data || {}, ptTplKasane(p.data, id, at));
    S.ptErabi[pid] = { id: id, at: at, j: 'mada' };
    /* 発行済みの 1通から 来た 時＝★来た 時の 様式と 違う 時だけ★ その 1通にも 当てる（C12） */
    if (S.tplErabi && S.tplErabi.pid === pid) S.tplErabi.erabi = templateForPartner(pid) !== S.tplErabi.moto;
    /* ★様式を 選び直しても この相手だけの列は 消さない・上書きしない★（2026-10-24 taiketsu 止3）
       ＝合わない 様式の 紙では 使わない だけ（colsOf ②）。元の様式に 戻すと 手で 作った列が 帰る。
       知らせは fillPartnerPaper（s-pcols-hint）が 中身どおりに 言う。 */
    if ($('s-partner') && $('s-partner').value === pid) { fillPartnerPaper(p); renderColEditor(); }
    ptTplEgaku();
  }
  /** ★取引先の 一覧を 読む★＝番号は 読みを 出した 時に 振る（C7） */
  var ptBan = 0;
  function ptYomu() {
    var ban = ++ptBan;
    return S.store.partners.list().then(function (list) { ptIreru(ban, list); return list; });
  }
  /** ★S.partners へ 入れる 所は ここ 1本★（C7）＝済む 前の 選びと、済む 前に 出た 読みには 選んだ 様式を 重ねる。
   *  済んだ 後に 出た 読みは 倉庫の まま（倉庫と 違う 紙を 見せ続けない） */
  function ptIreru(ban, list) {
    S.partners = (list || []).map(function (p) {
      var e = S.ptErabi[p.id];
      if (!e) return p;
      if (e.j === 'sumi' && ban > e.sumiBan) {
        var pp = SCOPE.partnerPaper(p);
        if (S.ptSumiMise === p.id && ((pp.template || '') !== e.id || pp.templateAt !== e.at)) S.ptSumiMise = '';
        return p;
      }
      return Object.assign({}, p, { data: Object.assign({}, p.data || {}, ptTplKasane(p.data, e.id, e.at)) });
    });
    ptTplEgaku();
  }
  /** ★相手 1件の 保存を 送る★（様式だけの［保存］と「この取引先を保存」の 2つが 使う）。
   *  at＝送った 様式の 時刻。★同じ at の 選びだけ★ 状態を 動かす（C7）。返り＝{ ok, ji（断りの 訳） } */
  function ptOkuru(pid, add, at, osoi) {
    var chu = S.ptOkuri[pid] = { ji: '' };
    var jotai = function (j, why) {
      var e = S.ptErabi[pid];
      if (e && e.at === at && e.j !== 'sumi') {
        e.j = j; e.why = why || '';
        if (j === 'sumi') { e.sumiBan = ptBan; S.ptSumiMise = ($('s-partner') && $('s-partner').value === pid) ? pid : S.ptSumiMise; }
      }
      ptTplEgaku();
    };
    jotai('oku');
    var tokei = global.setTimeout(function () { jotai('fumei'); if (osoi) osoi(chu); }, PT_KIGEN);
    var p;
    try { p = Promise.resolve(S.store.partners.patch(pid, add)); } catch (e) { p = Promise.reject(e); }
    return p.catch(function (e) { return { ok: false, reason: (e && e.message) || '' }; }).then(function (r) {
      global.clearTimeout(tokei);
      delete S.ptOkuri[pid];
      var ok = !!(r && r.ok), ji = ok ? '' : ptWhy(r && r.reason);
      if (!ok && !/[ぁ-んァ-ヶ一-龠]/.test(ji)) ji = '理由不明';      /* 英語の 誤り文を 客に 見せない */
      jotai(ok ? 'sumi' : 'dame', ji);
      return { ok: ok, ji: ji };
    });
  }
  /** ★［保存］＝様式だけ★（C6）。倉庫の 最新の data に 3つだけ 重ねる＝口座・住所・聞いた 印は 倉庫の まま。一覧は 読まない */
  function ptTplHozon() {
    var pid = ($('s-partner') && $('s-partner').value) || '', e = S.ptErabi[pid];
    if (!ptLive(pid) || !e || (e.j !== 'mada' && e.j !== 'dame') || S.ptOkuri[pid]) return Promise.resolve();
    var id = e.id, at = e.at;
    return ptOkuru(pid, function (d) { return ptTplKasane(d, id, at); }, at);
  }
  /** 今の 高さの 位置（見えて いない 物は null） */
  function ptIchi(el) { var r = el && el.getBoundingClientRect(); return (r && r.height > 0) ? r.top : null; }
  /** ★貼り付く 下見を 隠すのは「取引先の面・相手の札・部品」が 揃って 開く 間だけ★（C13）。
   *  出し入れで 高さが 変わる＝押した 所（el・押す 前の 位置 mae）を 元の 位置へ 合わせる（貼り付く 下見の 下には 隠さない） */
  function ptShitami(el, mae) {
    var pvc = $('set-pv-card'); if (!pvc) return;
    var pid = ($('s-partner') && $('s-partner').value) || '';
    var kakusu = (S.setSeg || 'torihiki') === 'torihiki' && !!pid && S.ptTplAki === pid && !!ptLive(pid);
    if (kakusu === (pvc.style.display === 'none')) return;
    show(pvc, !kakusu);
    /* 隠れて いた 間に 描いた 紙は 幅 0 で 測られて いる＝描き直す（setPvHiraku と 同じ） */
    if (!kakusu) { var fr = $('set-paper'); if (fr) fr.removeAttribute('data-h'); drawSetPaper(); }
    if (mae === null || mae === undefined || ptIchi(el) === null) return;
    var haru = !kakusu && global.getComputedStyle(pvc).position === 'sticky';
    var saki = haru ? Math.max(mae, pvc.getBoundingClientRect().height + 10) : mae;
    var zure = ptIchi(el) - saki;
    if (zure) { try { global.scrollBy(0, zure); } catch (e) { /* 端末差 */ } }
  }
  /** ［変える］／［閉じる］ */
  function ptTplAkeru(on) {
    var pid = ($('s-partner') && $('s-partner').value) || '', row = $('s-pt-tpl-row');
    if (!ptLive(pid)) return;
    var mae = ptIchi(row);
    S.ptTplAki = on ? pid : '';
    drawPtTplNow(partnerById(pid));
    ptShitami(row, mae);
  }
  /** 開いた 部品を 見える 所へ（会社の［変える］と 同じ＝背の 低い 画面は 釦から） */
  function ptTplMiseru() {
    try { (global.innerHeight <= 600 ? $('s-pt-tpl-box') : $('s-pt-tpl-row')).scrollIntoView({ block: 'start' }); } catch (e) { /* 端末差 */ }
  }
  /** ★会社の「紙の様式」に 取引先ごとの 紙も 並べる★（どこで 変えられるか・今 だれが 別の紙か） */
  function drawTplPtList() {
    var el = $('s-tpl-pt'); if (!el) return;
    var betsu = (S.partners || []).filter(function (p) { return ptTplNa(p.id); }).map(function (p) {
      return ((p.data && p.data.name) || '(名称未設定)') + '＝「' + ptTplNa(p.id) + '」';
    });
    setText('s-tpl-pt', 'ここは 会社の既定です。取引先ごとに 別の紙にも できます（上の「取引先」で 相手の札を 開く）。'
      + (betsu.length ? ' 今 別の紙の取引先：' + betsu.join('／') : ' 今は どの取引先も 会社の既定の紙です。'));
  }
  /** この相手だけの列を 作る（★会社の今の列を 写してから 直す★＝白紙から作らせない） */
  function partnerColsOwn(on) {
    var id = $('s-partner') && $('s-partner').value;
    var p = partnerById(id); if (!p) return;
    p.data = p.data || {};
    p.data.paper = Object.assign({}, p.data.paper || {});
    if (on) {
      var st = settings();
      /* ★この相手の 今の様式の 列を 写す★（会社の列は 会社の様式の 列＝様式が 同じ時だけ 写す） */
      var tP = templateForPartner(p.id);
      p.data.paper.cols = COLS.normalizeSpec((st.cols && st.template === tP) ? st.cols : TPL.getOrDefault(tP).cols);
      p.data.paper.colsTpl = tP;          /* ★どの様式の 為の列か★（colsOf ②） */
    } else {
      delete p.data.paper.cols;
      delete p.data.paper.colsTpl;
    }
    fillPartnerPaper(p);
    renderColEditor();
  }

  /** ★入力の「この取引先の紙を変える」から 来た★＝部品を 開いて 見せ、最初の 釦へ（C12） */
  function ptTplHiraku() {
    ptTplAkeru(true);
    if (!S.ptTplAki) return;
    global.setTimeout(function () {
      ptTplMiseru();
      var b = $('s-pt-tpl').querySelector('button');
      if (b) { try { b.focus({ preventScroll: true }); } catch (e) { /* 端末差 */ } }
    }, 60);
  }

  function fillPartnerForm(id) {
    var p = partnerById(id);
    var d = (p && p.data) || {};
    $('s-pcode').value = d.code || '';
    $('s-phonor').value = d.honor || d.keisho || '御中';
    $('s-pperson').value = d.person || '';
    $('s-paddr').value = d.addr || '';
    $('s-pzip').value = d.zip || '';
    $('s-ptel').value = d.tel || '';
    $('s-pinvoice').value = d.invoiceNo || '';
    ptInvoiceHint();
    var t = d.payTerm || { kind: 'none', n: 0 };
    $('s-pterm').value = t.kind || 'none';
    $('s-ptermn').value = t.n || '';
    show($('s-ptermn'), t.kind === 'days' || t.kind === 'nextDay');
    $('s-pgensen').checked = !!d.gensen;
    fillPartnerPaper(p);
    var on = !!p;
    ['s-pcode', 's-phonor', 's-pperson', 's-paddr', 's-pzip', 's-ptel', 's-pinvoice', 's-pterm', 's-ptermn', 's-pgensen',
      's-ptpl', 's-prows', 's-psubject'].forEach(function (x) { if ($(x)) $(x).disabled = !on; });
    ['b-pcols-own', 'b-pcols-clear'].forEach(function (x) { if ($(x)) $(x).disabled = !on; });
    $('b-pt-save').disabled = !on || !!S.ptOkuri[id];
  }

  /* ═══ ★設定を 3つに 分ける★（司さん 2026-10-23 ⑥「設定の中身も 代行請求書アプリのように 分かりやすく、
         会社マスタや 自社情報など ちゃんと 分けろ」）══════════════════════════════
     手本＝代行請求書の showSettingsSeg（上に 切り替え 3つ・中身は 1つずつ・既定は 相手の 一覧）。
     ★中の 関数は 1つも 変えていない★＝置き場所を 分けただけ（欄の id も 前のまま）。 */
  var SET_SEGS = ['torihiki', 'jisha', 'tpl'];
  function showSetSeg(seg) {
    if (SET_SEGS.indexOf(seg) < 0) seg = 'torihiki';
    S.setSeg = seg;
    Array.prototype.forEach.call(document.querySelectorAll('#scr-set .set-panel'), function (p) {
      p.classList.toggle('on', p.getAttribute('data-setseg') === seg);
    });
    Array.prototype.forEach.call(document.querySelectorAll('#set-seg .set-seg-b'), function (b) {
      var on = b.getAttribute('data-setseg') === seg;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    ptTplEgaku();      /* 会社の 様式を 変えて 戻った 時も 今の 紙の 名に 合わせる */
    ptShitami();
  }

  /* ═══ ★取引先は 会社ごとの 札★（司さん 2026-10-23 ⑥・手本＝代行請求書の 会社マスタ）══════════
     ★前★ 選び箱（s-partner）で 1社ずつ 選んでいた＝★何社 在るか・誰が 居るかが 画面に 出ない★。
     ★今★ 札を 並べ、押すと 開いて 中で 直す。もう一度 押すと 閉じる（開くのは 1枚だけ）。
     ★中の 欄は 1組だけ★（#pt-editor）を 開いた 札へ 移す＝札の 数だけ 欄を 作らない
       （同じ 値を 2か所で 別々に 持たない・前の 関数は そのまま 動く）。
     ★s-partner は 中で 動く 相手の 印として 残す★（見せない）＝前の 関数は ぜんぶ これを 読む。 */
  /** 生きている（消していない）取引先だけ */
  function ptLive(id) {
    for (var i = 0; i < S.partners.length; i++) if (S.partners[i].id === id) return S.partners[i];
    return null;
  }
  function fillPtSelect(v) {
    fillSelect($('s-partner'), [{ v: '', t: '（選んでください）' }].concat(S.partners.map(function (p) {
      return { v: p.id, t: (p.data && p.data.name) || '(名称未設定)' };
    })), v || '');
  }
  /** 閉じた 札の 一言（敬称・この相手だけの紙）＝★決めた 事だけ★ 出す（空なら 何も 出さない） */
  function ptSub(p) {
    var d = (p && p.data) || {};
    var bits = [];
    var h = d.honor || d.keisho || '';
    if (h && h !== '（なし）') bits.push(h);
    var na = p ? ptTplNa(p.id) : '';
    if (na) bits.push(na);
    return bits.join('・');
  }
  /** 中の 欄を 預かり所へ 戻す（札を 描き直す 前に＝欄ごと 消さない） */
  function ptPark() {
    var ed = $('pt-editor'), park = $('pt-park');
    if (ed && park && ed.parentNode !== park) park.appendChild(ed);
  }
  function renderPtCards() {
    var host = $('pt-cards'); if (!host) return;
    ptPark();
    if (!S.partners.length) {
      host.innerHTML = '<p class="hint">取引先は まだ ありません。下に 会社名を 入れて 足してください。</p>';
      ptShitami();
      return;
    }
    host.innerHTML = S.partners.map(function (p) {
      var nm = (p.data && p.data.name) || '(名称未設定)';
      /* ★消すは 2つの 道★（手本＝代行請求書の 会社マスタ）
         ・閉じた 札を 左へ 払う → 右に 赤い「削除」
         ・開いた 中の 一番下「取引先を削除」
         ★顔は 台帳の「消す（赤）」★（.bdel）＝塗りの 赤は 台帳に 無い。 */
      return '<div class="pt-co" data-pt="' + esc(p.id) + '">'
        + '<div class="swipe-action"><button class="bdel swipe-del" type="button" tabindex="-1" data-pt-del="' + esc(p.id) + '">削除</button></div>'
        + '<div class="swipe-content">'
        + '<div class="pt-co-hd" role="button" tabindex="0" aria-expanded="false" data-pt-open="' + esc(p.id) + '">'
        + '<span class="pt-co-name">' + esc(nm) + '</span>'
        + '<span class="pt-co-sub">' + esc(ptSub(p)) + '</span>'
        + '<span class="pt-co-caret" aria-hidden="true">▾</span></div>'
        + '<div class="pt-co-body">'
        + '<div class="btn-row pt-del-row"><button class="bdel" type="button" data-pt-del="' + esc(p.id) + '">取引先を削除</button></div>'
        + '</div>'
        + '</div></div>';
    }).join('');
    ptCardsSync();
    ptSwipe();
    ptShitami();
  }

  /* ═══ ★取引先を 消す★（司さん 2026-10-23 ⑤「取引先を削除できるようにしろ」）══════════════
     手本＝代行請求書の deleteCompany＝確かめ → 論理削除（deleted_at）→ 描き直し → 「削除しました」。
     ★出した 請求書・下書きは 残る★（倉庫の 請求書は 1通も 触らない）。名前は S.gonePartners から 引く。
     ★書けなかったら 消したと 言わない★（札も 残す）。 */
  /** 倉庫の 断りの 訳を 客の 言葉に（中の 名前を そのまま 見せない・taiketsu 10-23 d） */
  function ptWhy(reason) {
    var r = String(reason || '');
    if (!r) return '理由不明';
    if (r === 'no-user') return 'ログインが 切れています。入り直してから もう一度';
    if (/row-level security|permission|JWT|401|403/i.test(r)) return 'この 取引先を 直す 許しが ありません';
    if (/fetch|network|Failed to|timeout/i.test(r)) return 'つながりません。電波の 良い 所で';
    return r;
  }
  function ptDelete(id) {
    var p = ptLive(id); if (!p) return Promise.resolve();
    var nm = (p.data && p.data.name) || '(名称未設定)';
    if (!global.confirm(nm + ' を取引先から削除します。よろしいですか？（出した請求書は残ります）')) return Promise.resolve();
    box('pt-list-ok', ''); box('pt-list-err', '');
    return S.store.partners.remove(id).then(function (r) {
      if (!r || !r.ok) {
        box('pt-list-err', '削除できませんでした（' + ptWhy(r && r.reason) + '）。もう一度 押してください。');
        return;
      }
      S.gonePartners[id] = p;
      delete S.ptErabi[id];      /* 消した 相手の 選びは 捨てる（C9） */
      var mae = ($('s-partner') && $('s-partner').value) || '';
      return ptYomu().then(null, function () {
        S.partners = S.partners.filter(function (x) { return x.id !== id; });
      }).then(function () {
        fillPtSelect(mae === id ? '' : mae);
        renderPtCards();
        ptOpen(mae === id ? '' : mae);
        /* ★一覧の 絞り込みも その場で 描き直す★（足す・戻すと 同じ・2026-12-20＝消しても 開き直すまで 残っていた。
           出した 請求書が 在る 相手は 絞り込みに 残る＝drawListPartners の 決まり どおり） */
        try { drawListPartners(); } catch (e) { /* 一覧が 無い 画面でも 止めない */ }
        box('pt-list-ok', '「' + nm + '」を取引先から削除しました（出した請求書は残ります）。');
      });
    }).catch(function (e) {
      box('pt-list-err', '削除できませんでした（' + ptWhy(e && e.message) + '）。もう一度 押してください。');
    });
  }
  /** 消した 取引先の 名前を 倉庫から 読む（読めなければ 何も しない） */
  function ptGoneLoad() {
    var st = S.store && S.store.partners;
    if (!st || typeof st.gone !== 'function') return Promise.resolve();
    return Promise.resolve(st.gone()).then(function (rows) {
      /* ★読めなかった（null）と 0件（[]）を 作り分ける★（taiketsu 10-23 止A②＝落ちて「無し」扱いに しない） */
      if (!Array.isArray(rows)) { S.goneReadOk = false; return; }
      rows.forEach(function (x) { if (x && x.id) S.gonePartners[x.id] = x; });
      S.goneReadOk = true;
    }).catch(function () { S.goneReadOk = false; /* 画面は 止めない（足す 時に 止める） */ });
  }
  /** ★この 1通の 相手が 消した 取引先なら★ 選び肢に「（削除済み）」で 1つだけ 足す
   *  ＝黙って「（選んでください）」に 見せない（相手は 外れていない）。新しい 請求書には 出ない。 */
  function ptGoneOpt(v) {
    var id = v && v.partner_id;
    if (!id || ptLive(id)) return null;
    var g = S.gonePartners && S.gonePartners[id];
    if (!g) return null;
    return { v: id, t: ((g.data && g.data.name) || '(名称未設定)') + '（取引先から削除済み）' };
  }
  /* ★左へ 払うと 赤い 削除★（手本＝代行請求書の attachSwipeHandlers・iOS の メールと 同じ 動き）
     ・開いて 直している 札は 払っても 動かない（打つ 邪魔を しない）
     ・欄・ボタンの 上から 払っても 動かない
     ・払って 開いている 時に 押す＝閉じるだけ（開かない・消さない）
     ・1枚 払うと 他の 払った 札は 閉じる */
  var PT_SW_OPEN = -86, PT_SW_TH = -42;
  function ptSwipe() {
    Array.prototype.forEach.call(document.querySelectorAll('#pt-cards .swipe-content'), function (content) {
      if (content._sw) return;
      content._sw = true;
      var sx = 0, sy = 0, dx = 0, dragging = false, decided = false, horiz = false;
      function opened() { return content.classList.contains('swipe-open'); }
      function setX(x) { content.style.transform = 'translateX(' + x + 'px)'; }
      function closeOthers() {
        Array.prototype.forEach.call(document.querySelectorAll('#pt-cards .swipe-content.swipe-open'), function (c) {
          if (c !== content) { c.classList.remove('swipe-open'); c.style.transform = 'translateX(0px)'; }
        });
      }
      content.addEventListener('touchstart', function (e) {
        dragging = false;
        if (!e.touches || e.touches.length !== 1) return;
        var co = content.closest('.pt-co');
        if (co && co.classList.contains('open')) return;
        if (e.target && e.target.closest && e.target.closest('input,select,textarea,button')) return;
        sx = e.touches[0].clientX; sy = e.touches[0].clientY;
        dx = opened() ? PT_SW_OPEN : 0;
        dragging = true; decided = false; horiz = false;
        content.classList.add('swiping');
      }, { passive: true });
      content.addEventListener('touchmove', function (e) {
        if (!dragging || !e.touches || !e.touches.length) return;
        var ddx = e.touches[0].clientX - sx, ddy = e.touches[0].clientY - sy;
        if (!decided && (Math.abs(ddx) > 8 || Math.abs(ddy) > 8)) {
          decided = true;
          horiz = Math.abs(ddx) > Math.abs(ddy);
          if (horiz) closeOthers();
        }
        if (decided && horiz) {
          if (e.cancelable) e.preventDefault();
          var base = opened() ? PT_SW_OPEN : 0;
          dx = Math.max(PT_SW_OPEN, Math.min(0, base + ddx));
          setX(dx);
        }
      }, { passive: false });
      function end() {
        if (!dragging) return;
        dragging = false;
        content.classList.remove('swiping');
        if (!horiz) return;
        if (dx < PT_SW_TH) { content.classList.add('swipe-open'); setX(PT_SW_OPEN); }
        else { content.classList.remove('swipe-open'); setX(0); }
      }
      content.addEventListener('touchend', end);
      content.addEventListener('touchcancel', end);
      content.addEventListener('click', function (e) {
        if (!opened()) return;
        e.stopPropagation(); e.preventDefault();
        content.classList.remove('swipe-open'); setX(0);
      });
    });
  }
  /** 開いている 札を s-partner に 合わせる（中の 欄を 移す） */
  function ptCardsSync() {
    var host = $('pt-cards'); if (!host) return;
    var cur = ($('s-partner') && $('s-partner').value) || '';
    var ed = $('pt-editor');
    var moved = false;
    Array.prototype.forEach.call(host.querySelectorAll('.pt-co'), function (c) {
      var on = !!cur && c.getAttribute('data-pt') === cur;
      c.classList.toggle('open', on);
      var hd = c.querySelector('.pt-co-hd');
      if (hd) hd.setAttribute('aria-expanded', on ? 'true' : 'false');
      if (on && ed) {
        var body = c.querySelector('.pt-co-body');
        if (body && ed.parentNode !== body) body.insertBefore(ed, body.firstChild);
        moved = true;
      }
    });
    if (!moved) ptPark();
  }
  /** 札の 一言だけ 書き直す（★欄は 動かさない★＝打っている 最中に 欄が 消えない） */
  function ptHeads() {
    var host = $('pt-cards'); if (!host) return;
    Array.prototype.forEach.call(host.querySelectorAll('.pt-co'), function (c) {
      var p = ptLive(c.getAttribute('data-pt')); if (!p) return;
      var sb2 = c.querySelector('.pt-co-sub'); if (sb2) sb2.textContent = ptSub(p);
    });
  }
  /** この 相手の 札を 開く（'' で 全部 閉じる）。★前の 選び箱を 選んだのと 同じ 道★ */
  function ptOpen(id) {
    if (id && !ptLive(id)) id = '';
    var sel = $('s-partner');
    var mae = (sel && sel.value) || '';
    /* 押した 札の 位置（下見の 出し入れで 飛ばさない・C13） */
    var hd = Array.prototype.filter.call(document.querySelectorAll('#pt-cards .pt-co-hd'), function (h) { return h.getAttribute('data-pt-open') === (id || mae); })[0];
    var ichi = ptIchi(hd);
    if (sel) sel.value = id || '';
    /* ★別の 相手へ 移ったら 前の 相手の「保存しました」を 残さない★（返事を 待って いる 相手に 戻ったら その 知らせを 出す） */
    if (mae !== (id || '')) { box('pt-ok', ptOkuriJi(id, false)); S.ptDame = {}; ptErrKaku('', ''); S.ptSumiMise = ''; }
    fillPartnerForm(id || '');
    renderPtAsk();
    ptCardsSync();
    ptShitami(hd, ichi);
  }
  function ptToggle(id) {
    var cur = ($('s-partner') && $('s-partner').value) || '';
    ptOpen(cur === id ? '' : id);
  }
  /** ★取引先を 足す★＝名前 1つだけ 聞く（入力の「＋ 新しい相手を作る」と 同じ 倉庫の 道）。
   *  ★同じ名前の 相手は 2つ 作らない★（倉庫の create が 在る 相手を 返す）＝その 札を 開く。 */
  var PT_ADD_KIGEN = 20000;   /* ★倉庫が 返らない 時の 期限★（訳を 出す・印は 本体が 返るまで 下ろさない） */
  /** ★同じ 名前の 取引先を どうするか 決めて 書く★＝1か所（設定の「＋ 取引先を追加」と 入力の「この相手を作る」）
   *  （司さん 10-16 の 決め＝前に 消した 同じ 名前に 記録が 残っていれば 混ぜるかを 訊く・手本 mazeruKaKiku）
   *  ・★毎回 倉庫から 読み直す★（生きている 取引先・消した 取引先・残っている 請求書）＝画面の 控えに 頼らない
   *  ・どれか 読めなければ ★作らない★
   *  ・★期限（PT_ADD_KIGEN）が 来たら 訳だけ 出す★。確かめ中の 印は ★本体が 返るまで 下ろさない★
   *    （下ろすと「もう一度」で 2本 走り、同じ 名前が 2行 出来る・taiketsu 10-23 4回目 止1）。
   *    期限の 後に 返った 時は ★確かめも 作りも 戻しも しない★（書く 直前でも 見る）。
   *  waza: { err(字), create(betsu) → 書けたら true, revive(前の相手) → 書けたら true } */
  function ptNayose(name, waza) {
    if (S.ptAddChu) { waza.err('取引先の 記録を 確かめています。少し 待ってから もう一度 押してください。'); return Promise.resolve(); }
    var DAME = '取引先を 足しませんでした（今は 前に 消した 取引先の 記録を 確かめられません）。少し 待ってから もう一度 押してください。';
    S.ptAddChu = true;
    var kireta = false;
    var tid = global.setTimeout(function () {
      kireta = true;
      waza.err('取引先の 記録の 確かめが 返ってきません（' + Math.round(PT_ADD_KIGEN / 1000) + '秒）。'
        + '返ってくるまで 待ってください（このまま 作りも 戻しも しません）。');
    }, PT_ADD_KIGEN);
    var osoi = function () { waza.err('確かめが 遅れたので、取引先は 作りも 戻しも しませんでした。もう一度 押してください。'); };
    var ban = ++ptBan;
    var hontai = Promise.all([
      S.store.partners.list(),
      Promise.resolve(S.store.partners.gone ? S.store.partners.gone() : null),
    ]).then(function (r) {
      if (kireta) return osoi();
      var live = r[0], gone = r[1];
      if (!Array.isArray(live) || !Array.isArray(gone)) { waza.err(DAME); return; }
      /* 読めた 物で 控えも 直す（以後の 画面も 正しく） */
      ptIreru(ban, live);
      gone.forEach(function (x) { if (x && x.id) S.gonePartners[x.id] = x; });
      S.goneReadOk = true;
      var onaji = function (x) { return String(((x && x.data && x.data.name) || '')).trim() === name; };
      /* ★生きている 同じ 名前★は 倉庫の create が その 相手を 返す（2つ 作らない）＝訊かない */
      if (live.some(onaji)) return waza.create(false);
      var cand = gone.filter(onaji);
      if (!cand.length) return waza.create(false);
      return ptKiroku(cand).then(function (mae) {
        if (kireta) return osoi();
        if (!mae) { waza.err(DAME); return; }
        if (mae.tsu > 0) {
          var mazeru = global.confirm('「' + name + '」の 名前で 前に 消した 取引先の 記録が 残っています（'
            + '請求書 ' + mae.tsu + '通' + (mae.nyukin === null ? '・入金は未確認' : mae.nyukin ? '・入金 ' + mae.nyukin + '件' : '') + '）。\n'
            + 'この 取引先に 混ぜますか？ 混ぜると、前の 請求書・入金・繰越が この 取引先に 続きます。\n'
            + '混ぜないと、新しい 取引先として 作ります（前の 請求書は 前の まま 残り、繰越は 引き継ぎません）。');
          if (kireta) return osoi();               /* ★書く 直前でも 見る★ */
          return mazeru ? waza.revive(mae.p) : waza.create(true);
        }
        return waza.create(false);
      });
    }, function () { waza.err(DAME); });
    return hontai.then(function (kaketa) {
      global.clearTimeout(tid);
      S.ptAddChu = false;
      if (kaketa === true && kireta) waza.err('');     /* 遅れたが 書けた＝「返ってきません」を 残さない */
    }, function (e) {
      global.clearTimeout(tid);
      S.ptAddChu = false;
      waza.err('足せませんでした（' + ptWhy(e && e.message) + '）。もう一度 押してください。');
    });
  }
  function ptAdd() {
    var inp = $('pt-add-name');
    var name = String((inp && inp.value) || '').trim();
    box('pt-list-ok', ''); box('pt-list-err', '');
    if (!name) { box('pt-list-err', '会社名を入れてください。'); return Promise.resolve(); }
    return ptNayose(name, {
      err: function (m) { box('pt-list-err', m); },
      create: function (betsu) {
        return ptCreate(name, betsu ? '「' + name + '」を 新しい 取引先として 足しました（前の 請求書は 前の まま・繰越は 引き継ぎません）。' : null);
      },
      revive: function (g) { return ptRevive(g, name); },
    });
  }
  /** ★残っている 記録を 倉庫から 数える★（★請求書だけを 数える★＝繰越・お金が 続くのは 請求書だけ。見積は 数えない。
   *  今 画面が 見積書の 一覧でも 倉庫の 請求書を 読む・入金も）。
   *  読めなければ null（＝確かめられない＝足さない）。いちばん 記録の 多い 相手を 返す。 */
  function ptKiroku(cand) {
    return Promise.all([
      S.store.invoices.list('invoice'),
      Promise.resolve(S.store.receipts.list()).catch(function () { return null; }),
    ]).then(function (r) {
      var invs = r[0] || [];
      /* ★入金が 読めない 時は 0件と 言わない★（silent-catch の 門・2026-10-25）＝null＝「入金は未確認」と 訊く 文に 出す */
      var recs = Array.isArray(r[1]) ? r[1] : null;
      var best = null;
      cand.forEach(function (g) {
        var mine = invs.filter(function (v) { return v.partner_id === g.id; });
        var ids = {}; mine.forEach(function (v) { ids[v.id] = 1; });
        var nyukin = recs ? recs.filter(function (x) { return ids[x.invoice_id]; }).length : null;
        var e = { p: g, tsu: mine.length, nyukin: nyukin };
        if (!best || e.tsu > best.tsu) best = e;
      });
      return best;
    }, function () { return null; });
  }
  /** ★混ぜる＝前の 相手を 戻す★（同じ id＝前の 請求書・入金・繰越が 続く） */
  function ptRevive(g, name) {
    return S.store.partners.revive(g.id).then(function (r) {
      if (!r || !r.ok) { box('pt-list-err', '戻せませんでした（' + ptWhy(r && r.reason) + '）。もう一度 押してください。'); return; }
      delete S.gonePartners[g.id];
      return ptYomu().then(function () {
        var inp = $('pt-add-name'); if (inp) inp.value = '';
        fillPtSelect('');
        renderPtCards();
        ptOpen(g.id);
        try { drawListPartners(); } catch (e) { /* 一覧が 無い 画面でも 止めない */ }
        box('pt-list-ok', '「' + name + '」を 前の 取引先に 戻しました（前の 請求書・入金・繰越が 続きます）。');
        return true;
      });
    }).catch(function (e) {
      box('pt-list-err', '戻せませんでした（' + ptWhy(e && e.message) + '）。もう一度 押してください。');
    });
  }
  function ptCreate(name, okMsg) {
    var inp = $('pt-add-name');
    return S.store.partners.create({ name: name }).then(function (r) {
      if (!r || !r.ok) { box('pt-list-err', '足せませんでした（' + ptWhy(r && r.reason) + '）。もう一度 押してください。'); return; }
      return ptYomu().then(function () {
        if (inp) inp.value = '';
        fillPtSelect('');
        renderPtCards();
        ptOpen(r.id);
        try { drawListPartners(); } catch (e) { /* 一覧が 無い 画面でも 止めない */ }
        box('pt-list-ok', r.already
          ? '「' + name + '」は もう在ったので、その相手を開きました。'
          : (okMsg || ('「' + name + '」を足しました。開いた札の中で 1問ずつ聞きます。')));
        return true;
      });
    }).catch(function (e) {
      box('pt-list-err', '足せませんでした（' + ptWhy(e && e.message) + '）。もう一度 押してください。');
    });
  }

  /** ★打った その場で 形を見る★（通信しない・国税庁のサイトは叩かない） */
  function ptInvoiceHint() {
    var el = $('s-pinvoice'), h = $('s-pinvoice-hint'); if (!el || !h) return;
    var base = '紙には出ません（適格請求書に要るのは 出す側＝自社の登録番号です）。控えとして持っておく欄です。';
    var chk = TOROKU.check(el.value);
    h.textContent = (chk.level === 'empty') ? base : (chk.msg + '　' + base);
    h.className = 'hint' + (chk.ok ? '' : ' bad-t');
  }

  /* ★お振込先だけを しまう★（taiketsu ⑤⑥ 止1・2026-10-25）
     設定を 3つに 分けた（⑥）ので、自社情報の「保存」が テンプレートの 欄（繰越・取り消した入金・税・番号…）まで
     黙って しまっていた＝見えていない 変えかけが 倉庫に 入る。倉庫は 渡した 欄だけ 重ねる（suite-data）＝お振込先だけ 渡す。 */
  function saveBankOnly() {
    /* ★知らせは お振込先の 札（bank-ok／bank-err）だけ★（taiketsu ⑤⑥ 3回目 止1）
       テンプレートの 欄の set-ok に「保存しました。」を 書くと、まだ しまっていない 様式も しまったと 読めた */
    box('bank-ok', ''); box('bank-err', '');
    var okuru = $('s-bank').value;
    return S.store.org.save({ bank: okuru }).then(function (r) {
      if (!r.ok) { box('bank-err', '保存できませんでした（' + ptWhy(r.reason) + '）'); return; }
      /* ★しまった 欄だけ 手元に 重ねる★（taiketsu ⑤⑥ 2回目 止1）＝倉庫の 返りで S.org を 丸ごと 置き換えると、
         テンプレートで 選んで まだ しまっていない 様式・列（手元の S.org にだけ 在る）が 黙って 元に 戻った。
         返りに bank が 無い 時は ★送った 値★（待つ 間に 打った 字では ない） */
      S.org = Object.assign({}, S.org || {}, { bank: (r.data && r.data.bank !== undefined) ? r.data.bank : okuru });
      box('bank-ok', '保存しました。');
    });
  }
  function saveSettings() {
    if (setChu) return setChu.p;      /* ★同時に 1本だけ★ */
    var ima = setYomu();
    /* お振込先は 自社情報の「保存」だけが しまう（saveBankOnly）＝テンプレートの 保存で 打ちかけの 口座を 入れない */
    var yoshiki = {
      invoiceTemplate: settings().template,
      invoiceTemplateAt: (S.org && S.org.invoiceTemplateAt) || null,
      invoiceCols: COLS.normalizeSpec((S.org && S.org.invoiceCols) || TPL.getOrDefault(settings().template).cols),
    };
    if (/^k-/.test(yoshiki.invoiceTemplate)) yoshiki.invoiceTemplateK = { id: yoshiki.invoiceTemplate, at: yoshiki.invoiceTemplateAt };   /* 控え＝orgYomu */
    var errs = DOC.validateNumbering({ format: ima.no.format, resetYearly: ima.no.resetYearly, partnerCode: 'A001' });
    var cerrs = COLS.validate(yoshiki.invoiceCols.items);
    if (cerrs.length) errs = errs.concat(cerrs);
    /* ★押した 時に 前の 知らせを 両方 消す★（taiketsu 10-23 止3＝成功と 失敗が 同時に 出ていた） */
    box('set-ok', '');
    if (errs.length) { box('set-err', errs.join(' ')); return Promise.resolve(); }
    box('set-err', '');
    /* ★触った 組（控えと 違う）と、前に 入ったと 確かめて いない 組だけ★ */
    Object.keys(ima).forEach(function (k) {
      if (!setHikae || !setOnaji(ima[k], setHikae[k]) || (k in setMachi)) setMachi[k] = ima[k];
    });
    setHikae = ima;
    var okuru = Object.assign({}, setMachi), chu = setChu = { osoi: false, p: null };
    setFusagu(true);
    var tokei = global.setTimeout(function () { chu.osoi = true; setShirase(); }, SET_KIGEN);
    chu.p = Promise.resolve().then(function () { return S.store.org.get(); }).then(function (naka) {
      /* ★「行が 無い」は 新しい 会社だけ 信じる★（ログイン切れも 0行で 返る＝空の 会社と 読んで 上書き しない） */
      if (naka) S.orgGyou = 'aru';
      else if (S.orgGyou === 'aru') return { ok: false, reason: 'no-user' };
      else if (S.orgGyou === 'fumei') return { ok: false, ji: '自社の情報が読めていません。「読み直す」を押してから、もう一度「保存」を押してください。' };
      return S.store.org.save(Object.assign(setPatch(naka || {}, okuru), yoshiki));
    }).catch(function (e) { return { ok: false, reason: (e && e.message) || '' }; }).then(function (r) {
      global.clearTimeout(tokei); setChu = null; setFusagu(false);
      if (!r || !r.ok) { box('set-err', (r && r.ji) || '保存できませんでした（' + ptWhy(r && r.reason) + '）'); return; }
      S.org = orgYomu(r.data); S.orgGyou = 'aru'; setMachi = {};
      drawSetKumi();
      dedRowsShow();
      /* ★触って いない 設定が 替わったら 名を 言う★（請求額が 変わる 物が 黙って 替わらない） */
      var kawatta = SET_KUMI.filter(function (k) { return !(k[0] in okuru) && !setOnaji(ima[k[0]], setHikae[k[0]]); }).map(function (k) { return k[1]; });
      box('set-err', '');
      box('set-ok', '保存しました。' + (kawatta.length ? '別の端末で変わった設定に合わせました（' + kawatta.join('・') + '）。' : ''));
    });
    return chu.p;
  }

  /* ★その場で相手を作る★（司さん 2026-08-17「Rakually は別アプリ」）
     ＝★他のアプリへ行かせない★。聞くのは ★会社名 1つだけ★。
       残り（敬称・住所・登録番号・支払いの約束…）は ★使う時に聞く★＝ここでは聞かない。
     ★答えたら その場で結果を返す★＝作った相手が すぐ選ばれた状態になる。 */
  function newPartner() {
    var name = String($('pt-new-name').value || '').trim();
    show($('pt-new-msg'), false);
    var say = function (m) { setText('pt-new-msg', m); show($('pt-new-msg'), !!m); };
    if (!name) { say('会社名を入れてください。'); return Promise.resolve(); }
    /* ★設定の「＋ 取引先を追加」と 同じ 判じ★（taiketsu 10-23 4回目 止2・司さん 10-16 の 決めを 入力の 道にも）
       ＝倉庫を 読み直す → 生きている 同じ 名前なら それを 選ぶ／前に 消した 同じ 名前に 請求書が 残れば 混ぜるかを 訊く／
         読めなければ 作らない。★混ぜる＝前の 相手を 戻して この 請求書の 相手に する★（前の 請求書・繰越が 続く）。 */
    var tsukau = function (id, ji) {
      return ptYomu().then(function () {
        $('pt-new-name').value = '';
        S.ptNewOpen = false;              // 作れたら 欄は閉じる（空欄を残さない）
        /* ★作った相手を そのまま使う★＝選びで 変えた 時と 同じ 道（aiteWoKaeta）を 通す（taiketsu S1・もう在った 相手でも） */
        if (S.cur && S.cur.partner_id !== id) aiteWoKaeta(id);
        var ok = ($('edit-ok') && $('edit-ok').style.display !== 'none') ? $('edit-ok').textContent : '';
        fillEdit();                       /* 選びに 新しい 相手を 並べる */
        recalc();
        if (ok) box('edit-ok', ok);       /* 外した・当てた 知らせは 残す */
        say(ji);
        return true;
      });
    };
    return ptNayose(name, {
      err: say,
      create: function (betsu) {
        return S.store.partners.create({ name: name }).then(function (r) {
          if (!r || !r.ok) { say('作れませんでした（' + ptWhy(r && r.reason) + '）。もう一度 押してください。'); return; }
          return tsukau(r.id, r.already
            ? '「' + name + '」は もう在ったので、その相手を選びました。'
            : betsu
              ? '「' + name + '」を 新しい 取引先として 作り、この請求書の相手にしました（前の 請求書は 前の まま・繰越は 引き継ぎません）。'
              : '「' + name + '」を作って、この請求書の相手にしました。あとは下で 1問ずつ聞きます。');
        }).catch(function (e) { say('作れませんでした（' + ptWhy(e && e.message) + '）。もう一度 押してください。'); });
      },
      revive: function (g) {
        return S.store.partners.revive(g.id).then(function (r) {
          if (!r || !r.ok) { say('戻せませんでした（' + ptWhy(r && r.reason) + '）。もう一度 押してください。'); return; }
          delete S.gonePartners[g.id];
          return tsukau(g.id, '「' + name + '」を 前の 取引先に 戻して、この請求書の相手にしました（前の 請求書・入金・繰越が 続きます）。');
        }).catch(function (e) { say('戻せませんでした（' + ptWhy(e && e.message) + '）。もう一度 押してください。'); });
      },
    });
  }

  /** 画面の3つ＋列 を ひとまとめに（★空欄は 入れない＝会社の既定のまま★） */
  function partnerPaperFromForm(id) {
    var now = SCOPE.partnerPaper(partnerById(id));
    var out = {};
    var tpl = $('s-ptpl') ? $('s-ptpl').value : '';
    if (tpl && TPL.get(tpl)) out.template = tpl;
    /* ★様式を 付けた・外した 時刻を 持つ★（2026-10-24 taiketsu 止B）＝それより 前に 発行した 紙は「前回」に 数えない */
    if ((now.template || '') !== (out.template || '')) out.templateAt = new Date().toISOString();
    else if (now.templateAt) out.templateAt = now.templateAt;
    var rows = $('s-prows') ? String($('s-prows').value).trim() : '';
    if (rows !== '') {
      var n = Number(rows);
      if (Number.isFinite(n) && n >= 0) out.paperRows = Math.trunc(n);
    }
    var sj = $('s-psubject') ? $('s-psubject').value : '';
    if (sj === 'on') out.subjectOn = true;
    else if (sj === 'off') out.subjectOn = false;
    /* 列は ボタンで作る物（フォームの欄ではない）＝今の物を そのまま持ち越す */
    if (now.cols && now.cols.items && now.cols.items.length) {
      out.cols = now.cols;
      if (now.colsTpl) out.colsTpl = now.colsTpl;      /* ★列の 様式の 印も 持ち越す★ */
    }
    /* ★口座★ … 全部にチェックが入っている時は ★入れない★（＝会社の既定のまま＝全部）。
       1つも 選んでいない時も 入れない（全部に 戻す）。＝空欄を 相手に 持たせない。 */
    var host = $('s-pbanks');
    if (host) {
      var all = PAPER.bankLines(settings().bank || '');
      var on = [];
      Array.prototype.forEach.call(host.querySelectorAll('input[data-bank]'), function (cb) {
        var i = Number(cb.getAttribute('data-bank'));
        if (cb.checked && all[i] !== undefined) on.push(all[i]);
      });
      if (on.length && on.length < all.length) out.banks = on;
    }
    return out;
  }

  /* 返事を 待って いる 相手の 知らせ。送信中＝緑の 枠（失敗では ない）・無返事＝赤い 枠 */
  function ptOkuriJi(id, aka) {
    var c = S.ptOkuri[id];
    return (c && !!c.aka === aka && c.ji) || '';
  }
  /* ★赤い 枠は 相手ごとに 持つ★＝後から 着いた 別の 相手の 成功・失敗で、前の 相手の 失敗を 消さない（TPL-AITE S1） */
  function ptErrKaku(kagi, ji) {
    if (ji) S.ptDame[kagi] = ji; else delete S.ptDame[kagi];
    var out = Object.keys(S.ptDame).map(function (k) { return S.ptDame[k]; });
    var ima = ptOkuriJi($('s-partner').value, true);
    if (ima && out.indexOf(ima) < 0) out.push(ima);
    box('pt-err', out.join(' '));
  }
  function savePartner() {
    var id = $('s-partner').value;
    if (!id) { ptErrKaku('', '先に取引先を選んでください。'); return Promise.resolve(); }
    if (S.ptOkuri[id]) return Promise.resolve();      /* ★同じ 相手は 同時に 1本だけ★ */
    var kind = $('s-pterm').value;
    var add = {
      code: $('s-pcode').value.trim(),
      honor: $('s-phonor').value,
      keisho: $('s-phonor').value,   // ★ハブの取引先画面が読むキー。片方だけ直すと画面で食い違う
      person: $('s-pperson').value.trim(),
      addr: $('s-paddr').value.trim(),
      zip: $('s-pzip').value.trim(),
      tel: $('s-ptel').value.trim(),
      invoiceNo: TOROKU.check($('s-pinvoice').value).no,
      payTerm: { kind: kind, n: Math.trunc(Number($('s-ptermn').value) || 0) },
      gensen: $('s-pgensen').checked,   // ★源泉の対象かは相手が決める（この相手の既定）
      /* ★この相手だけの紙★（空＝会社の既定のまま） */
      paper: partnerPaperFromForm(id),
    };
    add.paperTplK = ptTplK(add.paper.template, add.paper.templateAt);
    /* ★「ぜんぶ見る」で自分で入れた物も『答えた』にする★
       ＝ここで入れたのに あとから同じ事を聞かれる（＝2度 聞く）のを止める。 */
    var askOk = Object.assign({}, ((partnerById(id) || {}).data || {}).askOk || {});
    ['honor', 'person', 'addr', 'code', 'payTerm', 'gensen'].forEach(function (k) { askOk[k] = true; });
    add.askOk = askOk;
    /* ★登録番号は当てない★＝形が違う時だけ止める（検査用数字の違いは注意に留める） */
    var chk = TOROKU.check($('s-pinvoice').value);
    if (!chk.ok) { ptErrKaku(id, chk.msg); return Promise.resolve(); }
    /* ★待つ 間に 別の 相手を 開いても どの 相手の 話か 分かる★＝名を 付ける（C9） */
    var na = '「' + (((partnerById(id) || {}).data || {}).name || '(名称未設定)') + '」';
    delete S.ptDame['kiku:' + id];
    ptErrKaku(id, '');
    var kekka = ptOkuru(id, add, add.paper.templateAt, function (chu) {
      chu.ji = na + 'を 保存できたか、まだ分かりません。アプリを閉じて開き直してください。';
      chu.aka = true;
      if ($('s-partner').value === id) box('pt-ok', '');
      ptErrKaku(id, chu.ji);
    });
    S.ptOkuri[id].ji = na + 'を 保存しています。';
    box('pt-ok', S.ptOkuri[id].ji);
    return kekka.then(function (r) {
      if (!r.ok) { if ($('s-partner').value === id) box('pt-ok', ''); ptErrKaku(id, na + 'を 保存できませんでした（' + r.ji + '）。もう一度押してください。'); return; }
      var ima = $('s-partner').value;
      /* 今 開いて いる 相手も 返事待ちなら その 知らせは 残す */
      ptErrKaku(id, '');
      box('pt-ok', (ima === id ? '' : na + 'を ') + '保存しました。' + (chk.level === 'digit' ? '（' + chk.msg + '）' : '') + ptOkuriJi(ima, false));
      return ptYomu().then(function () { renderPtAsk(); kamiYoyaku(); }, function (e) {
        /* 保存は 出来て いる＝読み直しだけ 落ちた。打った 字の まま 残す */
        console.error('★保存した 後の 取引先の 読み直しに 失敗しました★', e);
      });
    });
  }

  /* ★相手を 変えた 時の 道は 1本★（taiketsu S1 2026-10-23＝その場で 相手を 作る 道は partner_id を 書き換えて
     描き直す だけで、前の 相手の 明細・控除・件名・源泉・税・期限と「前回（No.…）と同じ」が 新しい 相手に 残った）
     ＝選びで 変えても その場で 作っても ★ここを 通す★ */
  function aiteWoKaeta(pid) {
    S.cur.partner_id = pid;
    S.dirty = true; jidoYoyaku();
    S.guessDone = false;          // 相手を変えたら、また前回から当て直す
    /* ★前の 相手から 自動で 入れた まま の 値は 外す★（2026-10-23 司さん「前の取引先の中身が反映されてる時がある」）
       ＝外さないと B社の 1通に A社の 件名・明細・控除が 残る。打った 物は 残す（jidoHazusu の 註） */
    var hz = jidoHazusu(S.cur), hazushita = hz.out;
    S.oiToki = !!hazushita.length;  /* 前の 相手の 物を 外した＝残った 行の 後ろに この相手の 前回を 足してよい */
    /* ★画面は いつも 中身で 描き直す★（taiketsu S2＝外す物が 無い 時に 税の 欄だけ 前の まま 残った） */
    $('e-subject').value = (S.cur.data && S.cur.data.subject) || '';
    $('e-memo').value = (S.cur.data && S.cur.data.memo) || '';
    /* 税の 欄は 当て直しの 後で 描く（下の zeiBun の 所＝最後の 値で 1回） */
    if (hazushita.length) ['tag-subject', 'tag-term', 'tag-gensen'].forEach(function (id) { show($(id), false); });
    box('edit-ok', '');           /* ★前の 相手の「前回（No.…）と 同じで 用意しました」を 残さない★ */
    applyPartnerDefaults();
    /* ★取引先の既定（源泉の対象か・支払期限）を画面へ戻す★
       ここを忘れると、中では源泉ありなのにチェックが外れて見える＝
       人が「入れ直す」ために1回 余計に押すことになる（2026-08-11 検査で発生）。 */
    $('e-gensen').checked = !!(S.cur.data && S.cur.data.gensen);
    var term = (S.cur.data && S.cur.data.term) || { kind: 'none', n: 0 };
    $('e-term').value = term.kind || 'none';
    $('e-termn').value = term.n || '';
    show($('e-termn'), term.kind === 'days' || term.kind === 'nextDay');
    $('e-due').value = S.cur.due_ymd || '';
    /* ★相手を変えたら 紙も 変わりうる★（取引先ごとに 様式を 設定で 決められる＝2026-09-05）
       ★ここを 呼ばないと 1行に 出る名前と 実際に 出る紙が 食い違う★ */
    tplSync();
    renderTplAsk();
    renderLines();
    renderDeductions();
    recalc();
    drawGensenHint();
    S.zeiItta = false;
    renderGuess();
    S.oiToki = false;
    /* ★税・端数は 当て直しが 終わった 後の 値と 比べて 言う★（taiketsu 止2＝「税抜きに 戻す」と 書いた 直後に
       次の 相手の 前回が 税込みを 黙って 入れ、字と 中身と 欄が 逆に なった） */
    var zeiBun = '';
    /* ★当て直しの 知らせが もう 税・端数を 言った 時は 言わない★（2回 言わない・任意4） */
    if (S.zeiItta) {
      zeiBun = '';
    } else if (hz.zeiNokoshi && S.cur.tax_mode === hz.taxMae && S.cur.rounding === hz.roundMae) {
      zeiBun = '打った 明細が 残っているので、金額の入れ方（' + zeiNa(S.cur.tax_mode) + '）と 端数の 扱い（' + marumeNa(S.cur.rounding) + '）は そのままに しました。';
    } else {
      if (hz.taxMae && S.cur.tax_mode !== hz.taxMae) zeiBun += '金額の入れ方を ' + zeiNa(S.cur.tax_mode) + ' に しました。';
      if (hz.roundMae && S.cur.rounding !== hz.roundMae) zeiBun += '消費税の 端数の 扱いを ' + marumeNa(S.cur.rounding) + ' に しました。';
    }
    if ($('e-taxmode')) $('e-taxmode').value = (S.cur.tax_mode === 'inclusive') ? 'inclusive' : 'exclusive';
    if (zeiBun && !hazushita.length) {
      var ateta0 = ($('edit-ok') && $('edit-ok').style.display !== 'none') ? $('edit-ok').textContent : '';
      box('edit-ok', zeiBun + (ateta0 ? '\n' + ateta0 : ''));
    }
    if (hazushita.length) {
      /* ★黙って 外さない★＝何を 外したかを 言う（当てた 知らせが 在れば その 前に 並べる） */
      var ateta = ($('edit-ok') && $('edit-ok').style.display !== 'none') ? $('edit-ok').textContent : '';
      var nokori = [];
      if (hz.nokoriL) nokori.push('明細 ' + hz.nokoriL + '行');
      if (hz.nokoriD) nokori.push('控除 ' + hz.nokoriD + '行');
      box('edit-ok', '前の 相手から 入れていた ' + hazushita.join('・') + ' は 外しました。'
        + (nokori.length ? '（打った・直した ' + nokori.join('・') + ' は 残しています。要らなければ × で 消せます）' : '')
        + (zeiBun ? '\n' + zeiBun : '')
        + (ateta ? '\n' + ateta : ''));
    }
    /* ★相手を変えたら 聞く形も描き直す★
       （実UIの押し込みで見つけた：変えても聞かれない＝設定へ行かせていた） */
    renderPtAsk();
    return autoNumber();
  }

  /* ═══ 配線 ═══ */
  function bind() {
    Array.prototype.forEach.call(document.querySelectorAll('.bn'), function (b) {
      b.onclick = function () {
        var t = b.getAttribute('data-scr');
        /* ★保存・発行を 終えた 1通の 後の「入力」は 新しい 白紙★（2026-10-23 司さん
           「新しい請求書を入力から作る時に、前の取引先の中身が反映されてる」）
           ＝前は 終えた 1通が そのまま 出て、相手を 変えて 打つと ★その 1通が 書き換わった★。
           ★打ちかけ（修正で 開いて まだ 保存も 発行も していない）は 続きを 出す★＝打った 物を 失わない */
        /* ★発行済みの 1通から「この取引先の紙を変える」で 様式を 選んで 戻る 時は、その 1通へ 戻す★（発行・保存の 直後でも 白紙に しない・taiketsu 10-29 2回 止1） */
        var erabiModori = t === 'scr-edit' && S.tplErabi && S.tplErabi.erabi && S.cur && S.cur.id === S.tplErabi.id;
        if (t === 'scr-edit' && !erabiModori && (!S.cur || owattaNoMama())) { newInvoice(); return; }
        if (t === 'scr-set') fillSettings();
        /* ★設定を変えて戻ってきた時、古い案内を残さない★
           （紙の行数を20行にしたのに「紙は2枚になります」と言ったまま＝
             人は「直っていない」と見る。2026-08-15 実UIで実際に出た） */
        if (t === 'scr-edit' && S.cur) {
          /* ★設定で 紙の様式を 変えて 戻ってきた時、その場で 効かせる★（2026-09-05）
             ＝ここを 呼ばないと ★設定は koujo なのに 入力の 1行は 前のまま★になる（実測）。
             ★同じ状態を 2か所で 別々に 判定しない★＝正は 設定（tplNow）1つ。 */
          erabiAteru();   /* 発行済みの 1通から 来て 様式を 選んだ 時だけ その 1通に 当てる */
          tplSync();
          renderTplAsk();
          renderLines();
          renderDeductions();
          recalc();
        }
        goScreen(t);
      };
    });
    Array.prototype.forEach.call(document.querySelectorAll('#fil-seg [data-fil]'), function (b) {
      b.onclick = function () {
        S.fil = b.getAttribute('data-fil');
        Array.prototype.forEach.call(document.querySelectorAll('#fil-seg [data-fil]'), function (x) { x.classList.toggle('on', x === b); });
        renderList();
      };
    });
    /* ★種類の切替（請求書／見積書）★ 見積の入口はここ1つ。番号も棚も前から在る。 */
    Array.prototype.forEach.call(document.querySelectorAll('#kind-seg [data-kind]'), function (b) {
      b.onclick = function () {
        var k = b.getAttribute('data-kind');
        if (k === S.docType) return;
        S.docType = k;
        drawKind();
        /* ★作りかけを黙って捨てない★＝打ちかけの下書きが在る時は、そのまま残して一覧だけ切替える */
        return loadList();
      };
    });
    $('b-new').onclick = function () { newInvoice(); };
    $('b-toinv').onclick = function () { return toInvoice(); };
    // ★「読み直す」は共有マスタも取り直す（自社が読めなかった時の直し方がこれ）
    $('b-reload').onclick = function () { return loadMasters().then(loadList); };
    /* ★読めない 時の 直し方は 知らせの 箱の 中★（畳んだ「もっと」の 中に 探させない） */
    ['b-yomikomi', 'b-yomikomi2'].forEach(function (id) {
      if ($(id)) $(id).onclick = function () { return loadMasters().then(function () { return loadList(); }); };
    });
    /* ★一覧の 取引先の 選び★（2026-09-08） */
    if ($('l-partner')) $('l-partner').onchange = function () { renderList(); };
    /* ★何年何月分★（2026-09-09 司さん）＝取引先と 同じ 1本の 道で 描き直す */
    if ($('l-month')) $('l-month').onchange = function () { renderList(); };
    /* ★確認で 出した 紙の ボタン★＝作り方は 入力画面と 同じ 1本（doPdf/doOkuru）。
       ★S.cur は lookPaper が すでに その1通に している★ので そのまま 使える。 */
    /* ★戻る道は 1つ★＝「← 一覧へ戻る」。下のタブの「一覧」でも 戻れる。 */
    if ($('b-shirase-tojiru')) $('b-shirase-tojiru').onclick = function () { shiraseObi(''); };
    if ($('b-lv-back')) $('b-lv-back').onclick = function () { lookClose(); };
    if ($('b-pay-back')) $('b-pay-back').onclick = function () { payClose(); };
    if ($('pay-ov')) $('pay-ov').onclick = function (e) { if (e.target === this) payClose(); };
    /* ★暗い所を 押しても 閉じる★（代行請求 daikou-seikyu.html:3491 と 同じ）
       ＝中（紙）を 押した時は 閉じない（event.target === this の 形） */
    if ($('lv-ov')) {
      $('lv-ov').onclick = function (e) { if (e.target === this) lookClose(); };
    }
    /* Esc でも 閉じる（パソコンで 見る人の為。押す物は 増やさない） */
    global.addEventListener('keydown', function (e) {
      /* ★一番 上の 窓から 閉じる★（12-22 止2＝名前の 窓の 下の かぶせが 先に 閉じ、別の 会社あての 領収書が 出た） */
      if (e.key === 'Escape' && $('fn-ov') && $('fn-ov').classList.contains('open')) fnClose();
      else if (e.key === 'Escape' && lookOpened()) lookClose();
      else if (e.key === 'Escape' && payOpened()) payClose();
    });


    $('e-partner').onchange = function () {
      /* ★「＋ 新しい相手を作る」を選んだら その場で作る欄を開く★（外のアプリへ行かせない） */
      if ($('e-partner').value === '__new__') {
        S.ptNewOpen = true;
        $('e-partner').value = S.cur.partner_id || '';
        show($('pt-new'), true);
        var nm = $('pt-new-name'); if (nm) nm.focus();
        return;
      }
      return aiteWoKaeta($('e-partner').value);
    };
    /* ★選びを 開いている 間に 来た 読み直しの 組は 閉じた 時に 描く★（1本＝onblur の 代入・2026-11-09 v8 件1） */
    $('e-partner').onblur = function () {
      if (!aiteBlurMachi) return;
      aiteBlurMachi = false;
      aiteYomiNoAto();
    };
    $('e-issue').onchange = function () {
      S.cur.issue_ymd = $('e-issue').value;
      S.dirty = true; jidoYoyaku();
      recalcDue();
      drawLeadHint();          // ★「◯年◯月分」は請求日から作る＝日付を変えたら言い直す
      return autoNumber();
    };
    $('e-term').onchange = function () {
      var k = $('e-term').value;
      S.cur.data.term = { kind: k, n: Math.trunc(Number($('e-termn').value) || 0) };
      show($('e-termn'), k === 'days' || k === 'nextDay');
      recalcDue();
    };
    $('e-termn').oninput = function () {
      S.cur.data.term = { kind: $('e-term').value, n: Math.trunc(Number($('e-termn').value) || 0) };
      recalcDue();
    };
    $('e-due').onchange = function () { S.cur.due_ymd = $('e-due').value; S.dirty = true; jidoYoyaku(); };
    /* ★税の入れ方・円未満の丸め方・紙の様式は「設定」で1回 決める★
       ＝入力の画面では聞かない（打つ前に選ばせない）。
       番号も ふだんは読むだけ。「変える」を押した時だけ自分で決める形にする。 */
    /* ★[変える]＝1問目へ戻る（続きから）★（司さん 2026-08-24）
       ★中身は消さない★＝戻っても 相手も明細も そのまま。紙だけ選び直せる。 */
    /* ★[設定で変える]＝紙の様式を 決める 1か所へ 連れて行く★（司さん 2026-09-05）
       ★飛ばしっぱなしに しない★＝その場所まで 転がして、どこを 見ればよいか 分かるように する。 */
    var tplCh = $('b-tpl-change');
    if (tplCh) tplCh.onclick = function () {
      /* ★タブから 入った時と 同じ道を 通す★
         ＝goScreen だけだと ★タブは 光るのに 様式の 札が 0枚★（2026-09-05 実測）。
           札を 描いているのは fillSettings（下のタブの 押し方と 同じ）。 */
      fillSettings();
      goScreen('scr-set');
      showSetSeg('tpl');   /* ★様式は「テンプレート」の 中★（2026-10-23 ⑥ 設定を 3つに 分けた） */
      global.setTimeout(function () {
        var c = $('s-tpl-card'); if (!c) return;
        /* ★無い物を 呼ばない★＝転がす手が 無い所（試験の 仮の画面・古い端末）では
           ★画面が 例外で 止まる★（2026-09-05 実測 jsdom で TypeError）。
           転がせなくても ★設定の画面には 着いている★ので 害は 無い。 */
        if (typeof c.scrollIntoView !== 'function') return;
        try { c.scrollIntoView({ block: 'start' }); } catch (e) { try { c.scrollIntoView(); } catch (e2) { /* 転がせなくても 着いている */ } }
      }, 60);
    };
    /* ★[この取引先だけ 別の紙にする]＝設定 ▸ 取引先 の その相手の「様式」へ 連れて行く★（2026-10-23）
       ★作りかけの 1通は 消さない★（[設定で変える] と 同じ＝続きから 戻れる） */
    var tplAt = $('b-tpl-ateru');
    if (tplAt) tplAt.onclick = function () {
      var v = S.cur;
      if (!v || locked()) return;
      var t = tplAteruSaki(v);
      if (!t) return;
      tplAteru(v, t);
      renderTplAsk();
      renderLines();
      renderDeductions();
      recalc();
    };
    var tplPt = $('b-tpl-pt');
    if (tplPt) tplPt.onclick = function () {
      var pid = S.cur && S.cur.partner_id;
      /* ★発行済みの 1通から 来たら その 1通を 覚える★＝設定で この 相手の 様式を 選んだら、戻った 時に その 1通にも 当てる（erabiAteru） */
      S.tplErabi = (S.cur && S.cur.id && S.cur.status && S.cur.status !== 'draft' && pid) ? { id: S.cur.id, pid: pid, erabi: false, moto: templateForPartner(pid) } : null;
      fillSettings();
      goScreen('scr-set');
      /* ★取引先は「取引先」の 切り替えの 中の 札★（2026-10-23 ⑥ 設定を 3つに 分けた）＝その 相手の 札を 開く */
      showSetSeg('torihiki');
      if (pid && ptLive(pid)) ptOpen(pid);
      ptTplHiraku();
    };
    if ($('b-pt-tpl-open')) $('b-pt-tpl-open').onclick = function () {
      var on = !S.ptTplAki;
      ptTplAkeru(on);
      if (on) ptTplMiseru();
    };
    if ($('b-pt-tpl-save')) $('b-pt-tpl-save').onclick = function () { return ptTplHozon(); };
    if ($('b-pt-tpl-modosu')) $('b-pt-tpl-modosu').onclick = function () { ptTplKaeru($('s-partner').value, ''); };
    $('b-no-edit').onclick = function () {
      var open = $('e-no').style.display !== 'none';
      if (open) {
        S.cur.data.noMode = 'auto';
        show($('e-no'), false);
        return autoNumber().then(function () { setText('e-no-view', S.cur.no || '（自動）'); });
      }
      S.cur.data.noMode = 'manual';
      show($('e-no'), true);
      try { $('e-no').focus(); } catch (e) { /* 端末によっては動かないが害はない */ }
    };
    /* ★見出しの 欄も 直しかけの 印を 立てて しまう★（2026-10-14 taiketsu＝前は 件名・支払期日だけの 直しは 窓を 閉じると 消えた） */
    $('e-no').oninput = function () { S.cur.no = $('e-no').value; setText('e-no-view', S.cur.no || '（自動）'); S.dirty = true; jidoYoyaku(); };
    $('e-subject').oninput = function () { S.cur.data.subject = $('e-subject').value; S.dirty = true; jidoYoyaku(); };
    $('e-memo').oninput = function () { S.cur.data.memo = $('e-memo').value; S.dirty = true; jidoYoyaku(); };
    $('b-addline').onclick = function () {
      S.cur.lines.push(blankLine());
      renderLines(); recalc(); lockInputs();
    };

    $('e-gensen').onchange = function () {
      S.cur.data.gensen = $('e-gensen').checked;
      S.dirty = true;
      recalc();
      drawGensenHint();
    };
    $('s-carry').onchange = function () { settingsHint(); };
    /* ★「はい／ちがう」の ボタンは 消した★（2026-09-09 司さん「前回と同じで作りますか？は いらない」）
       ＝聞かずに 引き継ぐ（renderGuess が その場で applyGuess を 呼ぶ）。 */
    bindSetPv();
    /* ★関所B＝入力の 画面の 欄は ぜんぶ ここ 1本で 拾う★（id を 並べない＝並べると 足した 欄が 漏れる・taiketsu 7回目 止3）
       ＝予約だけ（同期で 描かない）。recalc を 呼ばない 欄（支払期限・◯月分・件名・メモ・番号・請求日）も 拾う */
    if ($('scr-edit')) {
      $('scr-edit').addEventListener('input', kamiYoyaku, true);
      $('scr-edit').addEventListener('change', kamiYoyaku, true);
    }
    if ($('kami-obi')) $('kami-obi').onclick = function () { kamiObiHiraku(); };
    ['pv', 'pv-ura'].forEach(function (id) { var f = $(id); if (f) f.onload = kamiOnload; });
    try { global.document.body.classList.toggle('kami-yoko', kamiGamenNi()); } catch (e) { /* 端末差 */ }
    /* ★紙の 枠が 画面に 入っている 間は 帯を 隠す★（無い 端末では 帯を 出したまま＝押せば 見られる） */
    if ($('kami-obi') && $('pv-wrap') && typeof global.IntersectionObserver === 'function') {
      try {
        new global.IntersectionObserver(function (ents) {
          var e = ents[ents.length - 1];
          $('kami-obi').classList.toggle('kami-obi-mieru', !!(e && e.isIntersecting));
        }).observe($('pv-wrap'));
      } catch (e) { /* 帯を 出したまま */ }
    }
    /* ★「📄 印刷 / 送る」1つ★（2026-11-09・見本 daikou-seikyu btnInvPdf＝司さん 10-29「PDFで保存/送ると印刷のボタンは
       同じ画面が開かれるんやけん 1つのボタンにして印刷/送るにまとめろ」）
       ＝前の「PDFで保存」「PDFを開く（送る）」「印刷」の 3つは 同じ PDF を 開いていた（違いは 名前を 聞くか だけ）。
       ★名前は 聞かない★（司さん 09-05「印刷押すだけ これはいらんやろが」・見本も 聞かない）＝中身から 作った 勧める名前を そのまま 付ける。
       ★「送った」印は 共有が 済んだ 後★（押した 瞬間に 付けない＝やめた・作れなかった 時に 付いていた・taiketsu 11-06 止3） */
    var okuruOsu = function () {
      var te = okuttaWo(S.cur);   /* ★押した 時の 1通★ */
      var n = suggestName('pdf');
      if (!n) { box('edit-err', 'この' + DOC.docLabel((S.cur && S.cur.doc_type) || S.docType || 'invoice') + 'は 中身がまだ整っていないので 出せません。'); return; }
      doOkuru(n, te);
    };
    if ($('b-pdfopen')) $('b-pdfopen').onclick = okuruOsu;
    /* ★入力の［印刷 / 送る］★（12-21 SLIM-A）＝押した その場で 打った 値を しまう（maeWoShimau）→ 一覧の 確認と 同じ 道。確認の かぶせを 挟まない */
    if ($('b-e-okuru')) $('b-e-okuru').onclick = function () { maeWoShimau(); okuruOsu(); };
    $('b-xlsx').onclick = function () { askName('xlsx', doExcel); };
    $('fn-ok').onclick = function () {
      if (!fnPending) return;
      var ext = fnPending.ext, run = fnPending.run;
      var base = NAME.sanitize($('fn-input').value) || 'seikyu';
      fnClose();
      run(base + '.' + ext);
    };
    $('fn-cancel').onclick = fnClose;

    $('b-save').onclick = function () { return saveDraft(); };
    /* ★納品書★＝同じ1通を 納品書の顔で PDFにして 開く（送るところまで 同じ道） */
    /* ★納品書は 納品書の 名前で 落とす★（2026-09-05 実測＝「請求書」の名前で 落ちていた） */
    if ($('b-delivery')) $('b-delivery').onclick = function () {
      askName('pdf', function (n) { doPdf(n, 'open', 'delivery'); }, 'delivery');
    };
    /* ★印刷も「出した」うち★＝紙で 渡す 会社も 在る。印は doOkuru に 渡した okutta が 済んだ 後に 付ける（11-06） */
    $('b-issue').onclick = function () { return issue(); };

    /* ★入金★ 打つたびに「押せる/押せない」を塗り直す（黙って無反応にしない） */
    /* ★差し引く（控除）★ 明細の外・税込から引く。値引き（税も減る物）は明細のマイナス行。 */
    $('b-ded-add').onclick = function () {
      deductions().push({ name: '', amount: '' });
      S.dirty = true; renderDeductions(); recalc();
    };
    /* ★この1通の金額の入れ方★（設定の既定を、この1通だけ変える） */
    $('e-taxmode').onchange = function () {
      S.cur.tax_mode = $('e-taxmode').value === 'inclusive' ? 'inclusive' : 'exclusive';
      S.dirty = true;
      renderLines(); recalc();
    };
    /* ★「◯年◯月分」★ 空なら請求日の前月から自動で入る */
    $('e-lead').oninput = function () {
      S.cur.data.lead = $('e-lead').value;
      S.dirty = true; drawLeadHint();
    };
    $('b-pay-add').onclick = function () { return addReceipt(); };
    if ($('b-pay-kaku')) $('b-pay-kaku').onclick = function () { return payTashikameru(); };
    ['pay-ymd', 'pay-amt', 'pay-memo'].forEach(function (id) {
      var el = $(id); if (el) el.oninput = el.onchange = drawPayButton;
    });
    $('pay-method').onchange = drawPayButton;

    /* ★集計する月を 変える★（選んだ月は 覚えておく＝押すたびに 戻らない） */
    /* ★探す★＝打つたびに 絞る（押させない）。★やめる は 1押しで 元に戻す★ */
    ['q-text', 'q-from', 'q-to', 'q-min', 'q-max'].forEach(function (id) {
      var el = $(id); if (!el) return;
      el.oninput = function () { renderList(); };
    });
    if ($('b-q-clear')) $('b-q-clear').onclick = function () {
      ['q-text', 'q-from', 'q-to', 'q-min', 'q-max'].forEach(function (id) {
        var el = $(id); if (el) el.value = '';
      });
      renderList();
    };
    /* ★2026-10-23 一覧の 集計の 月の 選び（rep-month）の 配線は 外した★＝欄が 一覧から 無くなった。
       集計は 別の「請求／集計」の 画面が 配線する。 */
    /* ═══ ★請求 / 集計★（2026-10-23）切り替え・選ぶ・出す ═══ */
    Array.prototype.forEach.call(document.querySelectorAll('#scr-bill .bk-seg-b'), function (b) {
      b.onclick = function () { billSegShow(b.getAttribute('data-bseg')); };
    });
    if ($('bk-rep-month')) $('bk-rep-month').onchange = function () {
      repMonth = $('bk-rep-month').value; box('bk-rep-ok', ''); box('bk-rep-err', ''); renderReport();
    };
    if ($('b-bk-rep-xlsx')) $('b-bk-rep-xlsx').onclick = function () { repExcel(); };
    if ($('bk-month')) $('bk-month').onchange = function () {
      billPick.ym = $('bk-month').value; box('bk-ok', ''); box('bk-err', ''); renderBill();
    };
    if ($('bk-partner')) $('bk-partner').onchange = function () {
      billPick.pid = $('bk-partner').value; box('bk-ok', ''); box('bk-err', ''); renderBill();
    };
    /* PDF は 名前を 先に 見せて 直させる（司さんの 決まり）／印刷は 聞かない（「印刷押すだけ」） */
    /* ★「📄 印刷 / 送る」1つ★（2026-11-09・見本 daikou-seikyu btnInvPdf）＝名前は 聞かない（中身から 作った 名前を 付ける） */
    if ($('b-bk-pdf')) $('b-bk-pdf').onclick = function () {
      var made = billMade(); if (!made) return;
      billPdf(made, billName(made, 'pdf'), YOBI_OKURU);
    };
    if ($('b-bk-xlsx')) $('b-bk-xlsx').onclick = function () {
      var made = billMade(); if (!made) return;
      askNameWith(billName(made, 'xlsx'), 'xlsx', function (n) { billExcel(made, n); });
    };
    /* ★動かしたら その場で 絵が変わる★（押さないと分からない、を作らない） */
    ['seal-mm', 'seal-x', 'seal-y'].forEach(function (id) {
      var el = $(id);
      if (el) el.oninput = function () { sealTouched = true; sealXY = sealXYRead(); drawSealStage(); };
    });
    bindSealStage();
    if ($('b-seal-home')) $('b-seal-home').onclick = function () {
      sealTouched = true;
      sealXY = { x: null, y: null };
      if ($('seal-x')) $('seal-x').value = '';
      if ($('seal-y')) $('seal-y').value = '';
      drawSealStage();
    };
    /* ★請求 / 集計★ 月・相手を変えたら すぐ 紙も 集計も 変える */
    /* ★自社のExcel★ 読む・使う・やめる */
    if ($('book-file')) $('book-file').onchange = function (e) {
      var f = e.target.files && e.target.files[0];
      setText('book-fname', f ? f.name : '選んでいません');
      pickBook(f);
    };
    if ($('b-book-use')) $('b-book-use').onclick = function () { return useBook(); };
    if ($('b-book-clear')) $('b-book-clear').onclick = function () { return clearBook(); };
    $('b-seal-save').onclick = function () { return saveSeal(); };
    $('b-seal-clear').onclick = function () { return clearSeal(); };
    /* ★ブラウザの 英語の ボタンを 出さない★（司さん 2026-09-10「なんで いきなり 英語 入れるんど」）
       ＝入れ物は 隠して、日本語の ボタンから 呼ぶ。選んだ 名前も 自分で 出す。 */
    $('b-seal-pick').onclick = function () { $('seal-file').click(); };
    $('seal-file').onchange = function (e) {
      var f = e.target.files && e.target.files[0];
      setText('seal-fname', f ? f.name : '選んでいません');
      pickSeal(f);
    };
    $('b-book-pick').onclick = function () { $('book-file').click(); };
    $('b-col-add').onclick = function () { addCol(); };
    $('b-col-reset').onclick = function () { resetCols(); };
    if ($('b-col-undo')) $('b-col-undo').onclick = function () { undoCols(); };
    $('col-new').onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); addCol(); } };
    $('s-format').onchange = settingsHint;
    $('s-rows').oninput = rowsHint;
    $('s-dedrows').oninput = rowsHint;
    $('s-reset').onchange = settingsHint;
    /* ★選び箱は 見せない★（2026-10-23 ⑥）が、中で 動く 相手の 印＝選んだら その 札を 開く */
    $('s-partner').onchange = function () { ptOpen($('s-partner').value); };
    /* ★設定の 切り替え 3つ★（取引先／自社情報／テンプレート） */
    Array.prototype.forEach.call(document.querySelectorAll('#set-seg .set-seg-b'), function (b) {
      b.onclick = function () { showSetSeg(b.getAttribute('data-setseg')); };
    });
    /* ★取引先の 札★＝押すと 開く／閉じる（キーボードは Enter・空白）。何度 配線しても 1つ（onclick で 持つ） */
    if ($('pt-cards')) {
      $('pt-cards').onclick = function (ev) {
        var t = ev.target;
        /* ★消す★（払って 出た 赤／開いた 中の「取引先を削除」）＝どちらも 同じ 確かめを 通す */
        var del = t && t.closest && t.closest('[data-pt-del]');
        if (del) { ptDelete(del.getAttribute('data-pt-del')); return; }
        var hd = t && t.closest && t.closest('[data-pt-open]');
        if (hd) ptToggle(hd.getAttribute('data-pt-open'));
      };
      $('pt-cards').onkeydown = function (ev) {
        if (ev.key !== 'Enter' && ev.key !== ' ') return;
        var hd = ev.target && ev.target.closest && ev.target.closest('[data-pt-open]');
        if (!hd || ev.target !== hd) return;     /* ★中の 欄で 打つ Enter は 拾わない★ */
        ev.preventDefault();
        ptToggle(hd.getAttribute('data-pt-open'));
      };
    }
    if ($('b-pt-add')) $('b-pt-add').onclick = function () { return ptAdd(); };
    if ($('pt-add-name')) $('pt-add-name').onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); ptAdd(); } };
    $('s-pinvoice').oninput = ptInvoiceHint;
    bindPtAsk();
    $('s-pterm').onchange = function () {
      var k = $('s-pterm').value;
      show($('s-ptermn'), k === 'days' || k === 'nextDay');
    };
    /* ★様式の 6枚の 絵は 押した時だけ★（2026-09-10＝設定の 先頭 1,289px を 畳んだ） */
    if ($('b-tpl-open')) $('b-tpl-open').onclick = function () {
      var box = $('s-tpl-box'); if (!box) return;
      var aku = (box.style.display === 'none');
      box.style.display = aku ? '' : 'none';
      $('b-tpl-open').setAttribute('aria-expanded', aku ? 'true' : 'false');
      $('b-tpl-open').textContent = aku ? '閉じる' : '変える';
      var pvc = $('set-pv-card'); if (pvc) pvc.classList.toggle('hanasu', aku);
      $('s-tpl-card').classList.toggle('aki', aku);   /* 開いている 間は 見出しと［閉じる］を 1行に */
      /* ★開いた 絵が 画面の外だと 気づけない★（2026-08-26 司さんの 指摘と 同じ型）
         ＝押した その場に 見本を 持ってくる。 */
      if (aku) {
        try { (global.innerHeight <= 600 ? box : $('s-tpl-card')).scrollIntoView({ block: 'start' }); } catch (e) { /* 端末によっては 動かない */ }
      } else if (pvc) {
        /* 閉じると 下見の札が また 貼り付く＝その 下に 隠れたら 出す */
        var tc = $('s-tpl-card'), shita = pvc.getBoundingClientRect().bottom;
        if (tc.getBoundingClientRect().top < shita) {
          try { tc.style.scrollMarginTop = Math.ceil(shita + 10) + 'px'; tc.scrollIntoView({ block: 'start' }); } catch (e) { /* 端末差 */ }
          tc.style.scrollMarginTop = '';
        }
      }
    };
    if ($('b-bank-add')) $('b-bank-add').onclick = function () {
      drawBankRows(true);
      var host = $('s-bank-list');
      var rows = host ? host.querySelectorAll('[data-bank-row]') : [];
      var last = rows[rows.length - 1];
      var el = last ? last.querySelector('[data-bank-p]') : null;
      if (el && el.focus) el.focus();
    };
    $('b-set-save').onclick = function () { return saveSettings(); };
    /* ★お振込先は 自社情報へ 移した★（2026-10-23 ⑥）＝しまう 道は 前と 同じ saveSettings 1本。
       知らせは ★押した 所（お振込先の 札）に 出す★（隣の 切り替えの 箱に 書いても 読めない）。 */
    if ($('b-bank-save')) $('b-bank-save').onclick = function () {
      /* ★落ちた 時は 成功の 字を 出さない★（taiketsu 10-23 止3）＝saveBankOnly が bank-ok／bank-err に 直に 書く */
      return saveBankOnly().then(function () {}, function (er) {
        box('bank-err', '保存できませんでした（' + ptWhy(er && er.message) + '）');
        box('bank-ok', '');
      });
    };
    $('b-pt-save').onclick = function () { return savePartner(); };
    $('b-pt-new').onclick = function () { return newPartner(); };
    /* Enter でも作れる（打ってから ボタンを探させない） */
    $('pt-new-name').onkeydown = function (e) { if (e.key === 'Enter') { e.preventDefault(); newPartner(); } };

    // 画面を回した・幅が変わった時も、下見が切れないように合わせ直す
    global.addEventListener('resize', fitPreview);
    /* ★窓を 閉じる・別のアプリへ 行く時も しまう★（2026-09-10）
       ★visibilitychange を 使う★＝スマホは 窓を 閉じる合図（beforeunload）が
       来ない事が ある（ホームに 戻した・別のアプリに 切り替えた）。
       ★人に 聞かない★＝「保存しますか」の 窓は 出さず、黙って しまう
       （司さんの 決め「1押し＝1件」に 余計な 問いを 足さない）。 */
    global.addEventListener('visibilitychange', function () {
      if (global.document && global.document.visibilityState === 'hidden') {
        try { jidoHozon(); } catch (e) { /* 落ちても 画面は そのまま */ }
      }
      /* ★共有（LINE 等）から 戻った＝窓が また 見えた★＝1秒は 名前の 窓を 開かない（12-21 SLIM-A） */
      if (global.document && global.document.visibilityState === 'visible') kyouyuModotta();
    });
    global.addEventListener('pagehide', function () {
      try { jidoHozon(); } catch (e) { /* 同上 */ }
    });
  }

  /* ★中央(statutory)の 消費税を 請求書にも 流し込む★（2026-09-11 指示役1）
     ★なぜ★＝率の 唯一の正は kyuyo/lib/shouhizei-ritsu.js（seikyu-tax.js が そこから 取る）。
       給与の画面は 中央から 流し込んでいたのに ★請求書の画面には その口が 無かった★
       ＝★中央で 税率を 直しても 請求書だけ 古いまま★（配信し直すまで 変わらない）。
     ★取れない時は 何もしない★＝lib の 値のまま（オフライン・DB無しでも 止めない）。
     ★率の数字は ここに 書かない★＝書いた瞬間 法が変わった日に 嘘をつく。 */
  function hydrateShouhizei(sb) {
    try {
      var SR = global.ShouhizeiRitsu;
      if (!sb || !SR || typeof SR.hydrate !== 'function') return Promise.resolve(false);
      return Promise.resolve(sb.from('statutory').select('kind,year,data').eq('kind', 'shouhizei'))
        .then(function (r) {
          var rows = (r && r.data) || [];
          if (!rows.length) return false;
          rows.sort(function (a, b) { return (b.year || 0) - (a.year || 0); });
          SR.hydrate(rows[0].data);
          kamiYoyaku();      /* ★中央の 消費税＝S.cur は 変わらず 紙の 率が 変わる★ */
          return true;
        })
        .catch(function () { return false; });
    } catch (e) { return Promise.resolve(false); }
  }

  /* ログインが済んでから呼ばれる（seikyu/js/auth.js） */
  function attach(sb, hito) {
    S.sb = sb;
    S.suite = global.SuiteData.create({ client: sb, hito: hito || null });
    S.store = global.SeikyuStore.create({ client: sb, suite: S.suite, hito: hito || null });
    hydrateShouhizei(sb);
    bind();
    /* ★消した 取引先の 名前も 読む★（2026-10-23 ⑤）＝読めなくても 止めない（前の 出方に 戻るだけ） */
    return mochinushiWoMiru(sb).then(function () { return loadMasters(); }).then(function () { return ptGoneLoad(); }).then(function () { return loadList(); }).then(function () {
      /* ★開いた所が「入力」なので、白紙の1通をここで作っておく★
         これが無いと、初めて開いた人の画面は
         請求日も明細の行も取引先も空のまま＝どこも押せない（2026-08-11 実機で発生）。
         一覧から開いた1通を作りかけで持っている時は、そのままにする。 */
      if (!S.cur) newInvoice();
      return S.store;
    });
  }

  /* ★共有マスタ（自社・取引先）を読む★
     ここで失敗したのを空っぽ扱いにすると、自社情報が入っているのに
     「（自社情報が未入力）」の紙が出る（2026-08-10 実機で発生：ログイン直後の1回だけ401）。
     ・1回だけ間を置いて取り直す（トークンが乗る前の1発目で落ちることがある）
     ・それでも読めなければ ★読めなかったと言う★（空と作り分ける）。発行も止める。 */
  function loadMasters(retried) {
    var ban = ++ptBan;
    return Promise.all([
      S.suite.org.get().then(function (v) { return { ok: true, v: v }; }, function (e) { return { ok: false, e: e }; }),
      S.suite.partners.list().then(function (v) { return { ok: true, v: v }; }, function (e) { return { ok: false, e: e }; }),
    ]).then(function (r) {
      var bad = r.filter(function (x) { return !x.ok; });
      if (bad.length && !retried) {
        return new Promise(function (res) { global.setTimeout(res, 500); }).then(function () { return loadMasters(true); });
      }
      S.orgReadOk = r[0].ok;
      S.orgGyou = !r[0].ok ? 'fumei' : (r[0].v ? 'aru' : 'nai');      // 会社の 行＝在った／無い（新しい 会社）／分からない（設定の 保存が 見る）
      S.org = r[0].ok ? orgYomu(r[0].v || {}) : null;      // ★読めなかったら null。{} にしない
      S.partnersReadOk = r[1].ok;
      ptIreru(ban, r[1].ok ? r[1].v : []);
      furuiStd1(S.invoices); furuiStd1(S.quotes);      // 一覧の 方が 先に 読めて いた 時
      if (bad.length) {
        console.error('★自社・取引先を 取って来られませんでした★', bad[0].e);   /* ★生の 文は 画面に 出さず ここに 残す★ */
      }
      drawYomenai();
      return r;
    });
  }

  /* ★倉庫に まだ 無い 物が 在るか★（ログインの 札が 言う・2026-12-25 件HITO）＝確認の 窓の 後ろの 1通と 返事待ちの 発行も 数える */
  function uchikake() {
    return !!(S.dirty || (S.lookMae && S.lookMae.dirty) || S.hakkoChu || Object.keys(S.ochita || {}).length
      /* 選んだ 取引先の 紙で 済みで ない 物（消した 相手は 数えない。取引先を 読めて いない 時は 消えたか 分からない＝数える） */
      || Object.keys(S.ptErabi).some(function (id) { return S.ptErabi[id].j !== 'sumi' && (S.partnersReadOk === false || !!ptLive(id)); }));
  }

  global.SeikyuApp = {
    attach: attach,
    uchikake: uchikake,
    _state: S,          // テストから中を見るため（画面の外からは使わない）
    _go: goScreen,
    _new: newInvoice,
    _fillSettings: fillSettings,
    _setKigenForTest: function (ms) { SET_KIGEN = ms; },         // テスト用: 設定の 保存の 返事を 待つ 長さを 縮める
    _setPtKigenForTest: function (ms) { PT_KIGEN = ms; },         // テスト用: 取引先の 保存の 返事を 待つ 長さを 縮める
    _ptTplKaeruForTest: function (pid, id) { return ptTplKaeru(pid, id); },   // テスト用: 取引先の 様式を 変える（知らない id を 渡した 時を 見る）
    _showSetSegForTest: function (k) { return showSetSeg(k); },   // テスト用: 設定の 切り替え（取引先／自社情報／テンプレート）
    _openRowsForTest: function () { return openRowsSetting(); },  // テスト用: 入力の「枠を増やす」と 同じ 道
    _ptAddKigenForTest: function (ms) { PT_ADD_KIGEN = ms; },     // テスト用: 取引先を 足す 確かめの 期限を 縮める
    /* ★倉庫の 字を 入れ替えて 描き直す道★＝設定を 開き直したのと 同じ（見張り用） */
    _drawBankRowsForTest: function (n) { return drawBankRows(n); },
    /* テスト用: ★相手ごとの紙の設定を 画面から 作る★（口座の札を 押した結果が 入るか を 見る為） */
    _partnerPaperFromForm: function (id) { return partnerPaperFromForm(id); },
    _loadMasters: function () { return loadMasters(true); },   // テストから1回だけ読ませる
    _loadList: function (o) { return loadList(o); },
    _issue: function () { return issue(); },
    _bookDedStopForTest: function () { var pi = paperInput(); return pi ? bookDedStop(pi) : null; },
    _carryFromLedgerForTest: function (v, t) { return carryFromLedger(v, t); },   // テスト用: 繰越の 紙の 5項目を 直に 数える
    _bookCarryStopForTest: function () { var pi = paperInput(); return pi ? bookCarryStop(pi) : null; },
    _bookExcelForTest: function (name) { return bookExcel(name); },   // テスト用: 控除の在る 1通で 自社 Excel が 止まるか
    _bookValsForTest: function () { var pi = paperInput(); return pi ? bookVals(pi) : null; },   // テスト用: 自社 Excel に 入れる 値（番号を 出さない 時に 空か）                    // テスト用: ボタンの 灰色を 通らずに 発行の 歯止めを 見る           // テスト用: 一覧だけ 読ませる（読めない 時の 知らせを 見る）
    _recalcForTest: function () { return recalc(); },
    _issueBlockReasonForTest: function () { return issueBlockReason(); },   // テスト用: 今の1通が 発行できない 訳（自動発行の 道に 入れない 時の 切り分け）
    _suggestNameForTest: function (ext, kind) { return suggestName(ext, kind); },   // テスト用: 落とす前に 出す 名前
    _colsForTest: function () { return S.cur ? COLS.normalizeSpec(colsOf(S.cur)) : null; },   // テスト用: 今の1通の 紙の列          // テスト用: 数え直しだけ走らせる
    _fillEdit: fillEdit,          // テスト用: 入力の画面を描き直す（★見られない物は 見張れない★）
    _invAskAnswer: function (k, v) { return invAskAnswer(k, v); },   // テスト用: 聞く形に答える
    _saveDraftForTest: function () { return saveDraft(); },          // テスト用: 下書き保存を そのまま走らせる
    _renderListForTest: function () { return renderList(); },        // テスト用: 一覧を 描き直す
    _repExcelForTest: function (m) { var keep = repMonth; repMonth = m; try { return repExcelSheet(); } finally { repMonth = keep; } },   // テスト用: 集計の Excel の 表
    _reportForTest: function (m) { return reportOf(m); },            // テスト用: 集計の数だけ取る
    /* テスト用: ★本物の紙★を そのまま返す（見張りが 紙の中身を数える為。
       ★画面と同じ道を通す★＝紙だけ別の作り方をしない） */
    _paperHtml: function () {
      var pi = paperInput();
      if (!pi) return '';
      var built = PAPER.build(pi);
      return (typeof built === 'string') ? built : ((built && built.html) || '');
    },
    _payKigenForTest: function (ms) { PAY_KIGEN = ms; },       // テスト用: 入金の 返事を 待つ 長さを 縮める
    _renderPayForTest: function () { return renderPay(); },    // テスト用: 入金の箱だけ描き直す
    _itemsForTest: function () { itemsCache = null; return itemList(); },  // テスト用: 覚えた品目
    _duplicateForTest: function () { return duplicateCur(); }, // テスト用: 複製を そのまま走らせる
    /* テスト用: ★ボタンに 手を紐づける所だけ★ 走らせる（attach は倉庫に つなぎに行くので
       倉庫の無い試験からは 押せない＝「ボタンが在る」で 終わらせない為の 穴） */
    _bindForTest: function () { return bind(); },
    _paperBtnsForTest: function () { return PAPER_BTNS.slice(); },   // テスト用: 門を掛ける相手の一覧
    _lookOpenedForTest: function () { return lookOpened(); },
    _payOpenedForTest: function () { return payOpened(); },        // テスト用: かぶせが 出ているか
    /* テスト用: 最後に PDF に した 紙（2026-09-10 ブラウザの印刷を やめたので
       「開いた窓の中身」では もう 見られない＝ここで 見る） */
    _lastPaperHtmlForTest: function () { return lastPaperHtml; },
    _pdfChuOwariForTest: function () { return pdfChuOwari(); },   // テスト用: jsdom で 終わらない PDF 作りの「作成中」を 解く
    _pickBookForTest: function (bytes, nm) {                 // テスト用: 読む所だけ 走らせる
      var B = bookLib(); if (!B) return Promise.resolve(null);
      return Promise.resolve(B.inspect(bytes)).then(function (info) {
        if (!info || !info.ok) return { ok: false, reason: info && info.reason };
        var plan = B.guessSlots(info);
        bookPending = { bytes: bytes, info: info, plan: plan, name: nm || 'x.xlsx' };
        drawBookGrid(info, plan); drawBookSlots(plan); show($('book-acts'), true);
        return { ok: true, plan: plan };
      });
    },
    _useBookForTest: function () { return useBook(); },
    _bookSavedForTest: function () { return bookSaved(); },
    _sealStageForTest: function () { bindSealStage(); return drawSealStage(); },
    _sealPutAtForTest: function (x, y) { return sealPutAt(x, y); },
    _sealXYForTest: function () { return sealXY; },
    _saveSealForTest: function () { return saveSeal(); },       // テスト用: 保存を そのまま走らせる
    /* テスト用: ファイル選択の代わりに data URL を渡す。
       ★お客さんが 通る道（sealUrlPicked）を そのまま 呼ぶ★＝同じ事を 2度 書かない。 */
    _pickSealUrl: function (url) { return sealUrlPicked(url); },
  };
})(window);
