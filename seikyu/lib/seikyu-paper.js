/* seikyu-paper.js — ★請求書の紙を刷る唯一の場所★
 * ==============================================================================
 * ★焼き付けてよい型は「法律」だけ★（2026-08-10 指示役の方向の訂正）
 *   国税庁 適格請求書の記載事項6つ ＝ 業種に関係なく必ず要る＝ここは動かさない。
 *     ①発行する側の名称と登録番号 ②取引年月日 ③取引の内容（軽減税率の対象である旨）
 *     ④税率ごとの対価の額と適用税率 ⑤税率ごとの消費税額 ⑥受け取る側の名称
 *   ★これ以外の言い回し（挨拶文・ラベルの字間・和暦・¥・ページ送りの言葉）は
 *     「出せる」ようにしてあるだけで、「出さなければ赤」にはしていません。★
 *   理由: 代行請求アプリは ★源泉なし・繰越なし・非課税なし・1税率★＝一番 単純な1業種の紙。
 *         見本としては良いが、そこに錠を掛けると 士業（源泉）・掛け売り（繰越）・
 *         不動産（非課税）の客が全部 落ちる。★見本は写す相手ではない。★
 *
 * ★見た目の決めごと（うちの家の作り。理由は「他所がそうだから」ではない）★
 *   ・金額は ★枠で囲まず、大きく出して下に細い線★
 *     ＝紙の主役は金額。塗った箱に入れると「囲みの中の一情報」に見えて主役が下がる。
 *   ・お振込先・備考も ★囲まない★。囲みが増えるほど、どこを読めばよいか分からなくなる。
 *   ・明細は ★縦の罫を引かず、横の細い罫だけ★。列を会社が足せるので、
 *     縦罫があると列を増やすたびに紙が檻のようになる。
 *   ・色は Exally／Kyually と同じ緑（css/rakunally-ui.css と同じ13色から）。
 *     ※代行請求（ダイコメの製品）は今 事務所の青(#007AFF)ですが、それは別の家の色です。
 *
 * ★税率の数字を1つも書かない★（区分は seikyu-tax.js が出した物を並べるだけ）
 * ★画面に依らない（DOMを1つも触らない）／時計も乱数も持たない★
 *
 * 見本として読んだ物（写してはいない）: daikou-seikyu-test/invoice-pdf.js
 *
 * 【利用】ブラウザ window.SeikyuPaper ／ Node require('./seikyu-paper.js')
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./seikyu-cols.js'), require('./seikyu-carry.js'), require('./seikyu-doc.js'));
  else root.SeikyuPaper = factory(root.SeikyuCols, root.SeikyuCarry, root.SeikyuDoc);
})(typeof self !== 'undefined' ? self : this, function (COLS, CARRY, DOC) {
  'use strict';
  if (!COLS) throw new Error('seikyu-cols.js を先に読んでください');
  if (!CARRY) throw new Error('seikyu-carry.js を先に読んでください');
  if (!DOC) throw new Error('seikyu-doc.js を先に読んでください');

  /* ★繰越の行の名前は「繰越 lib」が持ち主★
     紙の側に書き写すと、片方だけ直した時に画面と紙で名前が食い違う。 */
  var CARRY_ROWS = CARRY.ROWS;

  var TEMPLATE_ID = 'std1';

  /* 1枚に載る明細の行数。★ここを超えたら次の紙へ送る（黙って切らない）★
     1枚目は 宛名・挨拶・御請求金額 が乗るぶん少ない。 */
  /* ★項目が少なくても 紙の顔を同じにする★
     うちの実物が すでにそうなっている（実測 2026-08-15）:
       型見空例 … 入っているのは6行／枠は ★12〜41行＝30行★
       XEMOS   … 入っているのは2行／枠は ★同じ30行★
       例野工業 … 控除の枠は ★E17:H20＝4行★（1行しか使っていない）
     ＝★中身が2行でも6行でも、毎月 同じ場所に同じ物が来る★。
       経理の人は「いつも同じ場所」を見るので、動くと毎回 探し直しになる。
     ★足りない行は空の枠のまま残す（罫線は消さない）★
     ★固定にするのは「紙」だけ★＝入力の画面は今までどおり可変（空欄を並べて埋めさせない）。 */
  /* ★行の高さは1か所で決める★＝左（明細）と右（控除）の罫線がずれない
     （2026-08-15 司さんの指摘：右の空の枠の横線が左と合っていなかった） */
  /* ★行の高さは実物に合わせる★（2026-08-15 実物32枚を機械で読んだ数字）
       xlsx の row/@ht ＝ 中央値 ★17.85pt＝6.3mm★（最小 5.29mm ／ 最大 6.35mm・32枚全部）
       上下の余白も32枚 全部 ★0.748in＝19mm★
     ★前は 7.2mm と書いてあったのに 実際は 8.1mm で刷れていた★
       ＝ height は「最低の高さ」でしかなく、中身（9.5pt×1.55＋上下1.4mm＝30.2px）の方が高くて
         ROW_H が ★一度も効いていなかった★。だから余白と行間も ここで決める。 */
  /* ★罫の太さは1か所★（濃さは THEME.line）＝紙の中に太さの違う線を作らない */
  var HAIR = '0.5pt';
  /* ★締めの 線★＝「項目の合計」「中計」「合計」「請求額（差引請求額）」の 上の 1本。
     ★2026-09-09 司さん「③は 中計の上の線だけ 濃いくなってるのを、
       項目の合計と 下の請求額ってとこの 上の線も 濃いくして 統一感だせよ」★
     ★実測（絵の 画素を 数えた／A4の 2倍の 絵）★
       項目の合計の上 2px ／ ★中計の上 4px★ ／ 合計の上 2px ／ 請求額の上 2px
       ＝中計だけ 濃かったのは ★別の 表（.ded と .bsum）で 線が 2本 重なっていた★から
         （わざとでは ない。ほかは border-collapse で 1本に なる）。
     ⇒ ★濃い方に そろえる★＝4本とも この太さ。重なりは 下の .ded で 止める。
     ★太さは 1pt では 変わらない★（実測 2026-09-09）＝1pt=1.33px は ブラウザ が
       0.5pt と 同じ 1CSSpx に 丸めるので ★絵が 1ドットも 変わらなかった★。
       司さんが 見ていた「濃い 中計」は ★2CSSpx（絵の 上で 4px）★＝1.5pt。 */
  var RULE_SUM = '1.5pt';
  /* ★ご請求金額の下線★だけ 字と 同じ 濃さ（2026-12-24 司さん「もう少し濃くせな意味ない」）。
     太さは 締めの線と 同じ＝1pt だと ブラウザが 1px に 丸めて 明細の 罫と 同じ 太さに なる（測った） */
  var GRAND_SEN = RULE_SUM;
  /* ★表の外側の余白は1つ★（司さん 2026-08-16「左揃えか中央か右かきっちりやれ」）
     明細・締め・控除・（内訳）で バラバラ（1.2mm と 3mm）だったので、
     ★数字の右端が表ごとに違う位置★に来ていた。ここで1つに決める。 */
  var EDGE = '1.2mm';
  /* ★紙の 全部の 文字を 左右 1本ずつの 線に 揃える★（司さん 2026-12-26「赤の線で全ての文字が揃うべき」・KAMI-HASHI）
     ＝線は 帯・罫線の 端から 3mm。宛名・日付・会社名・見出し・振込先の 字も 同じ 線。帯・罫線・箱の 枠は 端の まま。
     ＝列どうしの 間は 1.2mm の まま。番号の 列も 左の 線から 書く（中央に しない）。
       消費税と 広い（30mm〜）金額の 列は 元から 空きが 在る＝幅は そのまま。
       ほかの 列が 端の 時だけ 足した 分（1.8mm）を 広い（30mm〜）金額 → 備考 → 一番 広い 列 の 順で 取る＝項目名の 折れを 増やさない。
     直す前に 発行した 紙（kyuKao）は 出した時の 顔のまま＝足さない。 */
  var HASHI_MM = 3;
  var ROW_H = '6.3mm';
  /* ★あて名の下と「◯月分」の間の余白（mm）★＝★元の紙と同じ数★（実測 15.3mm）
     ここを 0にしてしまい 司さんに 差し戻された（2026-08-31）。★言われていない所は 変えない★ */
  /* ★あて名の 下〜「◯月分」の 余白★
     ★2026-08-31 司さん「赤線の所の 余白 詰めろなんか ゆうたか？ いらんことすんなや」★
       ＝その時は ★触るな★だったので 15.3mm を そのまま 残した。
     ★2026-09-10 司さん「下が 重たく 感じるから ★赤線の ところの 余白を 少なくして★
       項目の 行数を 2個 減らして」★＝★今回は 減らせ★と 言われた。
     ⇒ 15.3 → 8.0mm（★前の 決めを 上書き★。言われた日と 中身を 両方 残す）。 */
  var MID_PAD_MM = 8.0;
  var ROW_PAD = '0.9mm 1.2mm';
  var ROW_LH = '1.35';
  /* ★A4 1枚に載る行数★（★実測して決めた数★）
     ★紙は A4 そのもの（297mm 固定）★になったので、入れすぎると ★黙って切れる★。
     ＝★ここが物理の上限★。会社が これより大きい数を入れても ここで頭打ちにして、
       残りは2枚目に送る（★黙って切らない★）。画面はその事を人に言う。

     ★実測（Chromium・1行ずつ26行まで総当たり／2026-08-16）★
       紙 A4 297mm＝1123px − 上下の余白 10mm×2 ＝ ★使える高さ 1047px★
       足元（締め＋振込先）＝ ★280px★（控除あり）／ ★222px★（控除なし）
       → 載る最大 ＝ ★21行★（控除なし・余り0px）／ ★10行★（控除あり・余り0px）
         ＋1行で −3px ＝ ★足元に食い込む★ ので ここが上限。

     ★数字が動いた履歴（★紙に何か足した日／並べ替えた日に 必ず測り直す★）★
       30/21/14（当てずっぽう・全部はみ出し）→ 16/7（行の高さを実物6.3mmに）
       → 16/6（締めに控除の行）→ 20/10（紙の頭を詰めた）→ 22/12（A4固定＋足元を下端に）
       → 21/11（振込先の名義を次の行に）→ 21/10（箱に字の余白）
       → 19/9（頭の並びを どの紙も同じにした＝挨拶と ページ番号が明細の上に来た）
       → ★18/8（振込先の高さを 3行ぶんで固定＝名義が長い会社でも 行数が変わらない）★
       ★2026-08-31 自社の塊を「ご請求金額」と 下そろえにした日★
         ・一度 20/10 に上げたが ★上げた理由は 私が 余白を詰めたから★で、
           司さんに 差し戻された（「赤丸合わせろ ってゆうただけ」）。
         ・余白を 元に戻したので ★数も 元のまま 18/8★（表の始まりは 79.9mm で 元と同じ）
         ・測り直し（★元と同じ engine＝Chromium★）… 18行=余り0px／19行で +1px はみ出し
           控除あり 8行=余り0px／9行で +14px
         ★WebKitで測ると 19行に見えた★＝engine が違うと 数も違う。
           ★台帳の数を 直す時は 元と同じ engine で 測る★（物差しを 先に そろえる）
         ・1枚物 … 控除あり ★9行★／控除なし ★19行★（実測・余り0px）
         ・複数ページの最後の紙は もう少し入るが、★1枚物に合わせる★（毎月おなじ顔）

     ★実物（32枚）との突き合わせ★
       型見空例/XEMOS ＝ 30行 ／ ★例野（控除あり）＝ 3行★（控除枠は4行）
       実物が30行 入るのは頭が小さいから。うちは 21行まで来た（差は
       「ご請求金額を大きく」「振込先を枠で囲う」＝★うちが決めて残した所★）。 */
  /* ★2026-09-08 どちらも 1行 減らした★
     ＝表の 一番下に ★「項目の合計」の 1行を 足した★ので、
       明細に 使える 行が その分 減る（司さん「控除なしのやつって言わんかったか」）。
     ★足したのに 減らさなかったら A4を 超えた★（実測）：
       CI(Linux) … 1124px＝★A4を 1px 超えた★
       手元(WebKit/Windows) … 1145px＝★22px 超えた★（字幅が 違うので 数も 違う）
     ★.sheet は overflow:hidden＝黙って 切れる★ので、超えたら 字が 消える。 */
  /* ★2026-09-08（同じ日の 2回目）もう 1行 減らした★
     ＝控除が 無い 紙にも ★3つ目の 帯（ご請求金額｜金額）★を 出したので、
       足元が また 1行ぶん 高く なった。
     ★測ってから 減らした★＝減らす前に 出したら 1142px（A4 1122.5px を 19px 超え）。 */
  /* ★2026-09-10 司さん「下が 重たく 感じるから … ★項目の 行数を 2個 減らして★」★
     ＝18 → 16／控除ありは 7 → 5。★上限が 減るのでは なく 出す 空行が 減る★
       （明細が それより 多い時は 今までどおり 2枚目へ 送る）。 */
  var PAPER_ROWS = 16;        /* ★控除を出さない紙★（★実測＝物理の上限は 19・司さんの 決めで 16★）
     ★2026-09-08 の 道すじ★ 18 →（合計行を 足す）17 →（帯を 足す）16
       →（★足元の 備考の箱を 消した★＝司さんの 実物で 備考は 明細の 列と 分かった）★18★
     ★実測（WebKit・A4 1122.5px）★ 18行 緑／19行 緑／★20行で 1146px＝23px 超え★ */
  var PAPER_ROWS_DED = 5;     /* ★控除を出す紙★（2026-09-10 司さんの 決めで 7→5） */
  var DEDUCT_ROWS = 4;        // 控除の枠 ★会社が変えられる★（実物 例野＝E17:H20＝4行）
  var ROWS_FIRST = 12;
  var ROWS_REST = 24;

  /* 色は★直hex★。★禁止色（濃い緑）は使わない＝緑は #2E7D54★ */
  /* ★色は役割で持つ／読ませる字は「薄い黒」★（司さん 2026-08-16）
     見本＝代行請求の invoice-pdf.js（クラシック）を読んで、そこの役割分けに合わせた:
       inkStrong #0d0d0d 主役 ／ ink #1a1a1a 本文 ／ muted #6b6b6b 補助
       ruleHairline #b0b0b0 罫（★FAX/白黒で消えないよう一段濃く★ と註がある）
     うちは 全アプリの決まり「読ませる字は #333 前後の薄い黒」に寄せて ink=#333333。
     ★紙に「押せる物」は無い＝色で強弱を作らない。強弱は 大きさ と 太さ で作る。★
     ★線は1種類だけ★（前は 薄い罫 0.7pt と 濃い緑 0.9pt が混ざっていて、
       「明細の合計」だけ線が濃く見えた＝司さんの指摘①） */
  var THEME = {
    ink: '#333333',       // 本文・数字・金額（★薄い黒★）
    sub: '#6B6B6B',       // 補助文（挨拶・ラベル）
    line: '#B0B0B0',      // ★罫は1種類（この1色・この太さ）★
    accent: '#B0B0B0',    // 飾り線も同じ罫（色で強弱を作らない）
    headBg: '#F2F2F2',    // 表の見出しの地（無彩色の面）
    headInk: '#333333',
    grandInk: '#333333',
    rule: 'rows',
    titleSpacing: '.32em',
    grandGo: 'ご',        // 「ご請求金額（税込）」（様式で「御」にもできる）
    /* ★件名を紙に出すか★（司さん 2026-08-29「件名がいる会社もあるやろうから対応させとけ」）
       ★既定は false（出さない）★＝★うちの実物45通（16社）は 件名の欄が0通★（機械で数えた）。
       ★法律の要件でもない★（適格請求書の記載事項6つに 件名は無い／国税庁 No.6625）。
       ⇒ ★要る会社は 設定で出す★（カスタム性の決まり＝焼き付けてよいのは法律だけ）。
       ★世の中で多いか少ないかは まだ測っていない★＝測ったら 既定を見直す。 */
    subjectOn: false,
    /* ★請求番号を 紙に 出すか★（2026-09-09 司さん「請求番号を除ける設定がない」）
       ★既定は 出す★＝今 出ている物を 黙って 消さない（切りたい会社が 設定で 切る）。
       ★代行請求は 逆で 既定 OFF★（showInvoiceNo:false／実物に 番号を 刷っていなかった）
         ＝うちは 前から 出しているので、既定を 変えると ★紙の顔が 黙って 変わる★。
       ★番号を 付けるのは 止めない★＝紙に 書くかどうかだけ
         （番号は 控えと 二度使わない為に 要る）。 */
    noOn: true,
  };
  function themeOf(t) { return Object.assign({}, THEME, t || {}); }
  /* ★番号を 出すか＝1か所★（2026-10-14 司さん「出さんってゆうとんのに出る」）
     紙・Excel・画面が ★同じ 重ね方★（様式の theme → 会社の style → 1通の data.style）で 見る。
     前は 紙の No. だけ 見て、繰越の「前回 No.」・領収書の 但し書き・<title>（PDF の 名前）・Excel は 見て いなかった。 */
  function noDasu(o) {
    o = o || {};
    var inv = o.inv || {};
    return themeOf(Object.assign({}, o.theme || {}, o.style || {}, (inv.data && inv.data.style) || {})).noOn !== false;
  }

  /* ★控除と締めの 呼び名＝1か所★（2026-11-01 taiketsu 止3）
     紙（deductBlock・sumsRows）と Excel（seikyu-aoa.js）が ★同じ 重ね方★で 呼び名を 決める。
     Excel に「控除」「控除計」を 焼き付けると、控除型の 様式の 会社では 紙と 違う 字になる。 */
  function labelsOf(o) {
    o = o || {};
    var inv = o.inv || {};
    var d = inv.data || {};
    var TH = themeOf(Object.assign({}, o.theme || {}, o.style || {}, d.style || {}));
    return {
      dedHead: textOf(d.dedHeadLabel || o.dedHeadLabel || TH.dedHead) || '控除',
      dedSum: textOf(d.dedSumLabel || o.dedSumLabel || TH.dedSum) || '控除計',
      finalLabel: textOf(TH.finalLabel) || '合計',
    };
  }

  var DEFAULT_COLS = {
    items: ['#', '品名・内容', '数量', '単位', '単価', '金額', '消費税'],
    widths: { '#': 28, '品名・内容': 220, '数量': 56, '単位': 44, '単価': 80, '金額': 100, '消費税': 72 },
    aligns: {},
  };

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  /* ★人が読む文として使えるか★
     String() は 物 を渡されると "[object Object]" を作る。それを紙に刷ると、
     客の手元に [object Object] と書かれた請求書が届く
     （2026-08-11 実機で発生：お振込先に 物 が入っていた）。
     ★読めない物は紙に出さない★（ここは法定の項目ではなく、書いてあれば読む物）。 */
  function textOf(v) {
    if (v == null) return '';
    if (typeof v === 'string') return v;
    if (typeof v === 'number') return Number.isFinite(v) ? String(v) : '';
    return '';
  }

  /* ★紙の金額は ¥ 記号（画面は「1,100 円」。二重に付けない）★
     数にならない物は 0 にしない（取れなかったを 0 と作り分ける）。 */
  /* ★¥記号を付けるか★は 会社が選べる（焼き付けない・既定は付ける）
     実物は ★型A 4通は付く／型B 7通は付かない★（2026-08-28 実測）。
     ★数そのものは 1円も変わらない★＝見た目だけの話。 */
  var YEN_ON = true;
  function yen(v) {
    var n = Number(v);
    if (!Number.isFinite(n)) return '—';
    return (YEN_ON ? '¥' : '') + Math.round(n).toLocaleString('ja-JP');
  }
  /* 表の中の数（¥ を付けない・桁区切りだけ。桁が詰まって読みにくくなるため） */
  function comma(v) {
    if (v === undefined || v === null || v === '') return '';
    var n = Number(v);
    if (!Number.isFinite(n)) return esc(v);
    return n.toLocaleString('ja-JP');
  }
  function num(v) { return comma(v); }

  /* ★日付＝和暦か西暦を選べる（既定は西暦）★
     era='reiwa' … 令和8年9月30日 ／ それ以外 … 2026/9/30
     読めない日付は空（勝手に今日を入れない）。 */
  function dateStr(ymd, era) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || ''));
    if (!m) return '';
    var y = +m[1], mo = +m[2], d = +m[3];
    if (era === 'reiwa') return '令和' + (y - 2018) + '年' + mo + '月' + d + '日';
    return y + '/' + mo + '/' + d;
  }
  /* 昔の紙との読み合わせ用（残す）。和暦なしの長い形。 */
  function jpDate(ymd) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || ''));
    if (!m) return '';
    return +m[1] + '年' + (+m[2]) + '月' + (+m[3]) + '日';
  }

  /* 敬称。★取引先マスタは hub が `keisho` で書いている★ ので両方を見る。 */
  function honorOf(p) {
    var h = (p && (p.honor || p.keisho)) || '';
    if (!h || h === '（なし）' || h === '(なし)' || h === 'なし') return '';
    return h;
  }

  /* 消費税のラベル。★率の数字は書かない＝区分から作る★
     1種類だけ … 消費税（10%）／内税なら 消費税（10%・内税）
     2種類以上 … 消費税（内訳は下に出す） */
  function taxLabel(tax, taxMode) {
    var by = (tax && tax.byRate) || [];
    var inTax = (taxMode === 'inclusive') ? '・内税' : '';
    if (by.length === 1) return '消費税（' + comma(by[0].pct) + '%' + inTax + '）';
    return '消費税' + (inTax ? '（内税）' : '');
  }

  /* 角印の大きさ（mm）。10〜40に収める＝紙からはみ出す印を作らない。
     ★既定は 20mm★（司さん 2026-09-10）＝seikyu-doc.SEAL_DEFAULT_MM と 同じ数に する */
  function sealMm(v) {
    var n = Number(v);
    if (!Number.isFinite(n)) return 20;
    return Math.max(10, Math.min(40, Math.round(n)));
  }
  /* ★印の場所は 紙の上のどこでもよい★
     （司さん 2026-08-31「そこも違うかないか？ 場所は自由に変えれんのか？」）
     ・sealX / sealY が 入っていれば ★紙の左上から その mm の所★に 押す
     ・入っていなければ ★今までの場所★（社名に重ねる）＝黙って 見た目を 変えない
     ★紙から出ない★のは seikyu-doc.sealXY が 収めている（ここは 置くだけ）。
     ★どの紙にも 同じ所に押す★（2枚以上でも 場所は 動かない）。 */
  var PAPER_W_MM = 210, PAPER_H_MM = 297;
  function sealFree(g) {
    var x = (g && g.sealX), y = (g && g.sealY);
    if (typeof x !== 'number' || typeof y !== 'number') return null;
    /* ★紙から出さない蓋は 紙の側にも 置く★（2026-08-31 実測で 抜けていた）
       ＝決まり（seikyu-doc.sealXY）を 通らずに 紙を作る道が 在る（試験・別の呼び方）。
         ★片方だけの蓋は 蓋ではない★＝999mm と渡されたら 紙の外へ出ていた。 */
    var mm = sealMm(g.sealSizeMm);
    var cl = function (v, max) { return Math.max(0, Math.min(max - mm, v)); };
    return { x: cl(x, PAPER_W_MM), y: cl(y, PAPER_H_MM) };
  }
  /* ★印が 自社の塊より 下へ はみ出す量（mm）★
     ＝印は 社名の行の 真ん中に 重ねるので、★社名の下に 行が少ないほど 下へ はみ出す★。
     （司さん 2026-08-31「分かったんなら 最初からやれや」＝1行だけの会社で
       印が 明細の表に 1.6mm かかっていた・実測）
     字の大きさは この紙の CSS と 同じ数を 使う（2つの正を 作らない）:
       社名 11pt × 行送り1.45 ／ 住所・TEL・登録番号 9pt × 行送り1.45 ／ 1pt = 0.3528mm */
  var PT_MM = 0.3528;
  var NAME_LH_MM = 11 * 1.45 * PT_MM;      // 社名の行の高さ
  var SUB_LH_MM = 9 * 1.45 * PT_MM;        // その下の行の高さ
  function sealOverflowMm(g) {
    var mm = sealMm(g.sealSizeMm);
    var lines = 1
      + (textOf(g.addr) ? 1 : 0)
      + (textOf(g.tel) ? 1 : 0)
      + (textOf(g.invoiceNo) ? 1 : 0);
    /* 印の下端 − 社名の行の下端 − 社名より下に在る行の高さ */
    var over = (mm / 2 - NAME_LH_MM / 2) - (lines - 1) * SUB_LH_MM;
    return Math.max(0, Math.round(over * 10) / 10);
  }
  function sealStyle(g) {
    var mm = sealMm(g.sealSizeMm);
    var f = sealFree(g);
    var size = 'width:' + mm + 'mm;height:' + mm + 'mm;';
    /* ★自由な場所★＝紙（.sheet）の左上から。紙の余白の中でも外でも 置ける。 */
    if (f) return size + 'left:' + f.x + 'mm;top:' + f.y + 'mm;right:auto;bottom:auto;';
    /* ★今までの場所★＝社名の行の右端に 重ねる（縦は 行の真ん中）。
       ★はみ出す時だけ その分 上へ★＝明細の表に かからない（4行の会社では 0mm＝今までのまま）。 */
    var up = sealOverflowMm(g);
    return size + 'right:0;top:50%;' + (up ? 'margin-top:-' + up + 'mm;' : '');
  }

  function hasRole(items, role) {
    for (var i = 0; i < items.length; i++) if (COLS.roleOf(items[i]) === role) return true;
    return false;
  }

  /* 明細を紙ごとに分ける（★黙って切らない・次の紙へ送る★） */
  function paginate(lines, o) {
    var first = (o && o.rowsFirst) || ROWS_FIRST;
    var rest = (o && o.rowsRest) || ROWS_REST;
    if (!lines.length) return [[]];
    if (lines.length <= first) return [lines.slice()];
    var pages = [lines.slice(0, first)];
    for (var i = first; i < lines.length; i += rest) pages.push(lines.slice(i, i + rest));
    return pages;
  }

  /* ★途中のページには もっと明細が載る★（司さん 2026-08-16
     「控除を最後に持ってくるなら 余白のぶん 項目を増やしてページを減らせ」）
     途中の紙には ★控除も締めも振込先も（内訳）も無い★＝その高さが丸ごと明細に使える。
     実測（Chromium 2026-08-16）：★途中の紙は 30行★（31行で −25px＝足元に食い込む）
       ＝最後の紙（控除あり8行）の ★3.75倍★。前は全ページ同じ8行で刷っていて、
         途中の紙に ★22行ぶんの余白★ ができ、紙が無駄に増えていた。
     ★★分け方＝前の紙から 順に いっぱいまで 入れる★★（司さん 2026-09-10
       「★なんで 1ページ目が 少ないやつがあるんど おかしかろが★」）
     ★前は こうだった（2026-08-16〜09-10）★
       「最後の紙に『最後の紙の枠』ぶん 残し、残りを 途中の紙へ ★均等に★ 配る」
       ＝明細17本・最後の枠15本なら ★1枚目に 2本しか 載らなかった★
         （実測：1枚目 2行／2枚目 15行。1枚目の 3分の2が 真っ白）。
       「均等」は ★途中の紙どうし★の 話で、★1枚目が スカスカ★なのを 見ていなかった。
     ★今★＝前の紙から 順に ★途中の枠いっぱい（MID_ROWS）★まで 入れ、
       ★最後の紙は 残り★（0〜「最後の紙の枠」）。
       ・1枚目が いちばん 多い（後ろの紙が 1枚目より 多くなる事は 無い）
       ・★0 も許す＝最後の紙は 締めだけ★（控除が多い・区分が多い紙は
         締めだけで A4 を使い切る。無理に1行 押し込むと ★黙って はみ出す★＝実測 −193px）
       ・★紙の枚数は 増えない★（17本→2枚／46本→3枚／35本→3枚＝前と同じ。実測） */
  /* ★途中の紙に 載る 本数★＝実測（scripts/_hakaru-mid-rows.mjs）
     ★2026-09-10 実測 28行★（29行で +29px＝足元に食い込む）。どの様式でも 同じ。
     ★前は 30★＝2026-08-16 の 数。その後 紙の 作り（余白・締めの線・行の高さ）が
       変わったのに 直していなかった。★30 を 使う道が 無かったので 誰も 気づかなかった★
       （前の 分け方は 均等に 配るので 30 まで 届かなかった）。
     ★数を 変えたら _hakaru-mid-rows.mjs で 測り直す★ */
  var MID_ROWS = 28;
  function planPages(n, midRows, lastRows) {
    var total = Math.max(0, Math.trunc(Number(n) || 0));
    var mid = Math.max(1, Math.trunc(Number(midRows) || 1));
    var last = Math.max(0, Math.trunc(Number(lastRows) || 0));
    if (total <= last) return [Math.max(total, 0)];          // 1枚で収まる
    var plan = [];
    var left = total;
    /* ★前の紙から 順に いっぱいまで★＝残りが「最後の紙の枠」に 収まるまで 途中の紙を 足す */
    while (left > last) { var take = Math.min(mid, left); plan.push(take); left -= take; }
    plan.push(left);                                          // 最後の紙（0〜last）
    return plan;
  }
  /* 明細を「ページごとの本数」で切り分ける（★黙って切らない★＝全部どこかの紙に載る） */
  function splitByPlan(lines, plan) {
    var out = [], i = 0;
    for (var p = 0; p < plan.length; p++) { out.push(lines.slice(i, i + plan[p])); i += plan[p]; }
    if (i < lines.length) out[out.length - 1] = out[out.length - 1].concat(lines.slice(i));
    return out;
  }

  /* ★「差し引くを出すか」「枠は何行か」「何枚になるか」を決めるのは ここ1か所★
     画面（2枚になりますの案内）と紙が別々に判定すると、
     ★画面は「1枚」・紙は2枚★という食い違いが必ず出る（過去に同じ型の事故あり）。
     ＝画面はこの3つを呼ぶ。自前で数えない。 */
  function showDeductOf(inv, o) {
    o = o || {};
    var dLines = Array.isArray(o.deductLines) ? o.deductLines : [];
    var d = (o.deduct === undefined || o.deduct === null) ? null : Number(o.deduct);
    var has = dLines.length > 0
      || !!(inv && inv.data && inv.data.deductions && inv.data.deductions.length)
      || (d !== null && d !== 0);
    if (has) return true;                       // ★1件でも入れたら自動で出す★
    if (o.showDeduct !== undefined) return !!o.showDeduct;
    return !!(inv && inv.data && inv.data.showDeduct);   // ★既定は出さない★
  }
  /** ★備考の枠を 出すか★（1か所で 決める）
   *  ★同じ事を 2か所で 別々に 判定しない★＝行数の 計算と 紙の 描画が 食い違うと
   *    「載ると 言って 切れる」紙が 出る。 */
  function memoBoxOf(inv, o) {
    o = o || {};
    if (o.memoBox !== undefined && o.memoBox !== null) return !!o.memoBox;
    var st = Object.assign({}, o.theme || {}, o.style || {}, (inv && inv.data && inv.data.style) || {});
    if (st.memoBox !== undefined && st.memoBox !== null) return !!st.memoBox;
    return false;
  }
  /* ★★「すきま自動」は 消しました★★（2026-09-09）
     司さん「★項目入力行や 控除入力行は なんもなくても デフォで 何行って 決めてないか？
       それ以上 増えた時だけ A4に 収まるような 増やせって 設定したど★」
     ＝★空行を 出さない のは この 決めに 反する★。
     ★今の 動き（2026-09-09 実測）★
       既定の 枠 … 控除なし 18行／控除あり 7行（なんも 無くても この行数）
       明細 18件までは 1枚・★19件目から 2枚目に 増える★（A4に 収まる 範囲で）
     ⇒ 決めは もう 効いている。様式 slim（すきま自動）も 消した。 */
  function frameRowsOf(inv, o) {
    o = o || {};
    var given = (o.paperRows !== undefined ? o.paperRows : (inv && inv.data && inv.data.paperRows));
    var ded = (o.showDeductResolved !== undefined) ? !!o.showDeductResolved : showDeductOf(inv, o);
    var max = maxRowsOf(ded, o.rateRows, o.dedLines, o.bankRows, memoBoxOf(inv, o));
    var n = Math.max(0, Math.trunc(Number(given) || max));
    /* ★物理の上限で頭打ち★＝紙は A4 固定なので、これ以上は載せると切れる。
       ★黙って切らない★＝ここで止めて、残りは2枚目に送る。画面はその事を人に言う。 */
    return Math.min(n, max);
  }
  /* 1枚に載る最大（★控除の箱を出すか★と ★（内訳）の区分の数★で変わる）★実測値★
     ★区分が増えると（内訳）が伸びる★＝その分 明細に使える高さが減る。
     実測（2026-08-16 Chromium）：（内訳）の高さ ＝ 区分1で48px、1区分ごとに +24.5px。
       区分3までは 振込先の箱（109px）の方が高いので ★行数は減らない★。
       区分4で内訳122px＝振込先を超える → ★そこから1区分ごとに1行 減らす★。
     ※今の法律の区分は最大4（10%/8%/非課税/対象外）だが、
       ★法が変われば率は増える★（率の一覧は kyuyo/lib が唯一の正）。
       実測：区分6＋明細12行で ★52px はみ出した＝黙って切れた★ので、ここで止める。 */
  var RATE_ROWS_FREE = 3;     // ここまでは（内訳）が振込先より低い＝行数に影響しない
  /* ★口座は 3つまでは 行数に響かない★（.note-bb の min-height 83px＝2行ぶんを 先に取ってある）
     2026-09-02 実測 … 3口座で 紙の下端から 37.8px 内側／4口座で 7.3px 内側／★6口座で 63.1px はみ出し★ */
  var BANK_ROWS_FREE = 3;
  /* ★控除の件数が枠（DEDUCT_ROWS）を超えたら その分 明細に使える行が減る★
     （司さん 2026-08-16「控除項目が増えたら ちゃんと行が増えるようにもやれよ」）
     ＝控除の箱は 件数ぶん伸びるので、伸びた分だけ 明細の枠を減らして はみ出させない。 */
  function maxRowsOf(showDeduct, rateRows, dedLines, bankRows, memoBox) {
    var base = showDeduct ? PAPER_ROWS_DED : PAPER_ROWS;
    /* ★備考の枠を 出すと 足元が 23px 高くなる＝明細を 1行 減らす★
       ★2026-09-05 実測（WebKit・A4 297mm＝1122.5px）★
         枠18行＋備考 … 1146px ＝★23px はみ出す★
         枠17行＋備考 … 1123px ＝載る（15/16/17行とも 1123px）
       ★黙って 切らない★＝ここで 1行 減らして、あふれる分は 2枚目に 送る。 */
    /* ★足元に 備考の 枠を 出すと その高さぶん 明細を 減らす★
       ★2026-09-10 実測（Chromium・A4 1122.5px）★
         枠の 大きさ … 263×88px（空のまま）／263×96px（2行 書いた時）
         減らさない … 1172px（★49px はみ出す★）／1行だけ 減らす … まだ 足りない
         ★4行 減らす … 1123px（収まる）★（明細 1行＝約24px）
       ★2026-09-05 に「1行で足りる」と 書いたのは 箱が 23px の 時の 話★＝
         今の 箱（手で 書き足せる 2行ぶん）とは 別物。★測り直した★。 */
    if (memoBox && !showDeduct) base -= 4;
    var n = Math.max(0, Math.trunc(Number(rateRows) || 0));
    var d = Math.max(0, Math.trunc(Number(dedLines) || 0));
    /* ★口座が 3つを 超えたら 1つごとに 明細を1行 減らす★（2026-09-02 実測）
       実物45枚に ★4口座1枚・6口座1枚★ が在り、6口座では
       ★口座番号が 紙から はみ出して 丸ごと 消えた★（.sheet は overflow:hidden＝黙って切れる）。
       実測（Chromiumで 描いて 測った）… 3口座=はみ出し0個／4口座=0個／★6口座=15個・字が1個 消えた★
       ＝区分（rateRows）と 同じ形にする（振込先の箱と 内訳の箱は 同じ足元に 並ぶ）。
       ★渡さない時（古い呼び方）は 0扱い＝今までと 1行も 変わらない★ */
    var bk = Math.max(0, Math.trunc(Number(bankRows) || 0));
    /* 控除の枠を超えた件数ぶん 明細を減らす。★超えた時は +1行 の保険★
       （実測：ちょうど引くだけだと −2px 超えた紙が出た） */
    var over = 0;
    if (showDeduct && d > DEDUCT_ROWS) over = (d - DEDUCT_ROWS) + 1;
    /* ★控除の紙で 口座が多い時は もう1行 保険★（2026-09-02 実測）
       ちょうど引くだけだと ★口座6・控除あり・明細1行で 2.3px はみ出した★
       （控除の箱と 振込先の箱が 同じ足元に 並ぶので 少しだけ 足りない）。
       ＝控除の件数が枠を超えた時の「+1行の保険」と 同じ形。 */
    var bankOver = Math.max(0, bk - BANK_ROWS_FREE);
    if (showDeduct && bankOver) bankOver += 1;
    return Math.max(1, base - Math.max(0, n - RATE_ROWS_FREE) - over - bankOver);
  }
  /* 紙に出る区分の数（税率ごと＋非課税＋対象外）＝（内訳）の行数 */
  function rateRowsOf(tax) {
    var t = tax || {};
    var n = (Array.isArray(t.byRate) ? t.byRate.length : 0);
    if (t.nontaxable && Number(t.nontaxable.base)) n += 1;
    if (t.exempt && Number(t.exempt.base)) n += 1;
    return n;
  }
  /* 明細が何本で 何枚になるか（枠0＝詰める指定の時は 昔の数え方に任せて1枚と言わない） */
  function pagesOf(lineCount, frameRows) {
    var n = Math.max(0, Math.trunc(Number(lineCount) || 0));
    var f = Math.max(0, Math.trunc(Number(frameRows) || 0));
    if (!f) return paginate(new Array(n).fill(0)).length;
    return Math.max(1, Math.ceil(n / f));
  }

  /* ★何枚になるか・どの紙に何行 載せるか を決める唯一の場所★
     ＝紙（build）も 画面（「2枚になります」の案内）も ★ここを呼ぶ★。
     別々に数えると「画面は2枚・紙は3枚」が出る（同じ型の事故を何度もやっている）。

     ★締めはページ数で伸びる★（司さん 2026-08-16「明細の合計1ページ・2ページ…と増やしていくべき」）
       ページが増える → 締めが伸びる → 最後の紙に載る明細が減る → またページが増える…
       ＝★収まるまで数え直す★。frame は必ず ★減る方向だけ★ に動かすので 必ず止まる。
     ★会社が枠を決めている時（paperRows）は動かさない★＝毎月おなじ顔にする約束。 */
  function planOf(inv, o) {
    o = o || {};
    var n = Math.max(0, Math.trunc(Number(o.lineCount) || 0));
    var given = (o.paperRows !== undefined ? o.paperRows : (inv && inv.data && inv.data.paperRows));
    var fixed = !!(Number(given) > 0);
    var base = frameRowsOf(inv, o);
    if (!base) return { frameRows: 0, midRows: 0, plan: null };
    var mid = fixed ? base : Math.max(base, MID_ROWS);
    var frame = base;
    var plan = planPages(n, mid, frame);
    if (!fixed) {
      for (var k = 0; k < 60; k++) {
        /* ★締めはページ数で伸びない★（全ページの合計を2行 書くだけ）＝1行だけ保険を取る。
           ここを「ページごとに1行」にすると 4枚目以降で必ず はみ出す（実測 −28px）。 */
        var extra = (plan.length > 1) ? 1 : 0;
        var f2 = Math.min(frame, Math.max(0, base - extra));   // ★減る方向だけ★
        if (f2 === frame) break;
        frame = f2;
        plan = planPages(n, mid, f2);
      }
    }
    return { frameRows: frame, midRows: mid, plan: plan };
  }

  /* ★振込先を何行に分けるか＝ここが唯一の正★（司さん 2026-08-16）
     ・1行目 … 銀行名／支店／種別／口座番号
     ・2行目 … ★名義（会社名）★（★長い名義が中途半端な所で折れるのを避ける★）
     ・★会社が自分で改行を入れているなら それに従う★（勝手に組み替えない）
     ・名義が無ければ 1行のまま（空の行を作らない）
     ★紙も Excel も この関数を呼ぶ★＝出し方ごとに書くと片方だけ直る事故になる。 */
  function bankLines(bank) {
    var t = textOf(bank);
    if (!t) return [];
    if (/\n/.test(t)) {
      return t.split('\n').map(function (x) { return x.trim(); }).filter(function (x) { return x; });
    }
    /* ★★勝手に 割るのを やめました★★（2026-09-10 司さん
         「そもそも どこで 改行とやなしに ★字を 少し 小さくしても 長い振込先でも 1行で 収めれないか？★」
          →「★収まるなら 口座番号は 目立つようにして★」）
       ★前は ここで 口座番号（5〜8桁）の 後ろを 見つけて 2行に 割っていました★
         （2026-08-16・司さんの 指示なし＝私の 都合）。
       ★実測（2026-09-10・左の列 438px）★
         本文 9.5pt のまま … 世の中の 長い 振込先 4件が ★1行に 入らない★（最長 510px）
         ★本文 8pt・口座番号は 13pt のまま … 6件とも 1行に 入る★（最長 441px）
       ⇒ 割るのを やめて、★字だけ 小さく／口座番号は 目立たせたまま★。
       ★改行を 打った時は そのまま 割る★（上の分岐）＝どこで 割るかは 人が 決める。 */
    return [t];
  }

  /* ★1行が 箱に 入らない時の 地の字の 倍率★（2026-10-13 司さん「（内訳）を 右端に 固定してけや」）
     ・（内訳）を 右に 74mm で 固定したので 振込先の 箱は ★左の 欄いっぱい＝中 402px★（7様式・控除・備考の 有り無しで 同じ・測った）。
       前の 112mm（09-10）の 箱は 欄より 広く、（内訳）を 右へ 押し出して いた（合計より 21px 右・長い 名義で 紙の 外へ）。
     ・紙は 字で 作る（ブラウザで 測れない）ので ★字の 数から 見積もる★＝大きめに 出す 側へ 寄せる
       （全角 1em・半角カナ 0.5em・英大文字 0.8em・ほかの 英数字 0.6em／口座番号は 13pt 等幅 0.66em）＋★12px の 余り★。
       ★英大文字を 0.6em に すると 少なく 出た★（taiketsu 10-13：英大文字だけの 名義で +20px・GMO… WEBMONEYWORLD支店 で +13px）。
     ・★口座番号（13pt）は 縮めない★（09-10「収まるなら 口座番号は 目立つように」）。 */
  var BANK_AKI = 402 - 12;
  function bankChijimi(line) {
    var PX = 96 / 72, CHI = 7.5 * PX, BAN = 13 * PX;
    var ban = 0, ji = 0;
    String(line).replace(/(\d{5,8})|([\s\S])/g, function (m, num, c) {
      if (num) ban += num.length * BAN * 0.66;
      else if (/[\uFF61-\uFF9F]/.test(c)) ji += CHI * 0.5;
      else if (/[MWmw@%]/.test(c)) ji += CHI;   /* ★幅の 広い 英字★（W 約0.92em・m 約0.85em を 0.8／0.6 と 見て 19〜71px 重なった・taiketsu 10-13 4回目） */
      else if (/[A-Z]/.test(c)) ji += CHI * 0.8;
      else if (/[\x20-\x7e]/.test(c)) ji += CHI * 0.6;
      else ji += CHI;
      return m;
    });
    if (ban + ji <= BANK_AKI) return 1;
    /* ★数字だけの 長い 行は「入らない」★（前は ji<=0 で 1＝入ると 判じ、折りも 縮めも せず 内訳に 最大 330px 重なった・taiketsu 10-13 4回目） */
    if (ji <= 0) return 0;
    return Math.max(0, (BANK_AKI - ban) / ji);
  }
  /* ★振込先の 見た目の 行★（紙と 行数の 計算が 同じ物を 見る＝唯一の正）
     ・入る 行は そのまま（倍率 1）。
     ・入らない 1口座は ★地の 字を 0.8 まで 縮めて 1行★（09-10 司さん「字を 少し 小さくしても 1行で 収めれないか」）。
     ・0.8 でも 入らない 時だけ ★最初の 口座番号の 後ろ（名義）を 2行目へ★（09-10「収まるなら」の 外）。それでも 入らない 行は 空白で 折る（bankOru）。
       ★下限 0.7 で 1行に 押し込むと 内訳に 19〜24px 重なった★（taiketsu 10-13：北海道信用農業協同組合連合会…・7px＝6pt を 割る）。
     ・★送った 行は bankRows に 数える★（数えないと 紙の 下が 黙って 切れる＝taiketsu 10-13 実測 +13〜72px）。
     ・1つの 箱の 中の 字の 大きさは ★一番 小さい 行に 揃える★（口座ごとに 大きさが 違う 紙に しない）。
     ・Excel（seikyu-aoa.js）は bankLines の まま＝字の 大きさの 話は 紙だけ。 */
  var BANK_SHITA = 0.8;   /* 7.5pt→6pt（印刷物の 下限の 目安）。0.85 だと 09-10 の 手本「青森県信用組合…」（0.848）まで 割れた */
  function bankHairu(t) { return bankChijimi(t) >= BANK_SHITA - 1e-9; }
  /* ★0.8 でも 入らない 字を 入る 長さに 折る★（taiketsu 10-13 3回目：番号の 無い 長い 行・全角数字の 番号・
     銀行名と 支店名だけ 長い・名義だけ 長い で 箱が 内訳に 最大 111px 重なった）。
     空白（半角・全角）で 折る。空白の 無い 長い 塊は 字の 途中で 折る（結合文字と サロゲートは 割らない）＝★どの 行も 箱に 入る★。
     ★見積もりは 手元の 字（Yu Gothic）で 測った★＝iPhone（Hiragino）と CI（ubuntu）の 字では 未測定（余り 12px）。 */
  function bankOru(t) {
    var out = [], cur = '';
    (String(t).match(/[^\s\u3000]+[\s\u3000]*/g) || []).forEach(function (tok) {
      if (bankHairu(cur + tok)) { cur += tok; return; }
      if (cur.trim()) out.push(cur.trim());
      cur = '';
      if (bankHairu(tok)) { cur = tok; return; }
      /* ★字の 単位で 回す★（UTF-16 の 単位だと 𠮷 などの サロゲートを 半分に 割り、濁点（結合文字）だけの 行頭を 作った・taiketsu 10-13 4回目） */
      (tok.match(/\p{M}+|\P{M}\p{M}*/gu) || [tok]).forEach(function (ch) {
        if (bankHairu(cur + ch)) { cur += ch; return; }
        if (cur.trim()) out.push(cur.trim());
        cur = ch;
      });
    });
    if (cur.trim()) out.push(cur.trim());
    return out;
  }
  function bankKumi(lines) {
    var rows = [];
    (lines || []).forEach(function (line) {
      line = String(line);
      if (bankHairu(line)) { rows.push({ t: line }); return; }
      /* ★名義を 送るのは ★最初の★ 口座番号の 後ろ★（最後の 5〜8桁 だと 名義の 中の 数字で 切れた・taiketsu 10-13） */
      var m = /\d{5,8}/.exec(line);
      var ato = m ? line.slice(m.index + m[0].length).trim() : '';
      var kire = (m && ato) ? [line.slice(0, m.index + m[0].length), ato] : [line];
      kire.forEach(function (k) { bankOru(k).forEach(function (t) { rows.push({ t: t }); }); });
    });
    /* 1つの 箱の 中の 字の 大きさは ★一番 小さい 行に 揃える★ */
    var sc = rows.reduce(function (a, r) { return Math.min(a, Math.max(BANK_SHITA, Math.min(1, bankChijimi(r.t)))); }, 1);
    /* ★倍率は 10px／9px／8px の どれかに 切り下げる★（7.5pt＝10px）
       端数の 大きさ（8.67px など）は ubuntu の Chromium が 丸めて 大きく 描き、
       「名義だけ長い」が 内訳の 枠を 3px 越えた（10-13 CI・実際の 幅が 見積もりの 約1.038倍＝8.67→9px と 同じ 割合＝見立て）。
       ちょうどの px なら 丸めが 起きない。余りを 24px に 広げる 手は 09-10 の 手本「三菱UFJ銀行…ジャパン」を 割ったので 採らない。 */
    sc = Math.max(BANK_SHITA, Math.floor(sc * 10 + 1e-9) / 10);
    rows.forEach(function (r) { r.s = sc; });
    return rows;
  }
  /* ★振込先が 紙の 上で 何行に なるか★＝紙（build）と 画面の「2枚に なります」が ★同じ 物を 呼ぶ★
     （taiketsu 10-13：画面は 口座の 数しか 知らず、紙が 2枚に なっても 黙って いた） */
  function bankRowsOf(org, partner) { return bankKumi(banksFor(org || {}, partner || {}).lines).length; }

  /* ★相手ごとに 出す口座を 決める（唯一の正）★（2026-09-02・実物45枚から）
     ・相手が 何も選んでいなければ ★会社の口座 全部★（＝今までと 同じ）
     ・選んでいれば ★その口座だけ★。★並びは 会社の設定の順★（相手が 並べ替えない）
     ・★会社から 消えた口座は 出さない★＋★消えた物を missing で 返す★（黙って 減らさない）
     ・★1つも 残らない時は 全部に 戻す★（★紙から 振込先が 消える方が 危ない★）
     返す物 … { lines: [出す口座], missing: [会社から 消えていた物], all: [会社の口座] } */
  function banksFor(org, partner) {
    var all = bankLines((org && org.bank) || '');
    /* ★どこに 書いてあっても 読む★＝相手の設定は data.paper に入る（SCOPE.partnerPaper と同じ場所）。
       画面は p.data を そのまま 渡す／控え(snapshot)も 同じ形。★1か所で 吸収する★ */
    var pp = partner || {};
    var want = null;
    if (Array.isArray(pp.banks)) want = pp.banks;
    else if (pp.paper && Array.isArray(pp.paper.banks)) want = pp.paper.banks;
    else if (pp.data && pp.data.paper && Array.isArray(pp.data.paper.banks)) want = pp.data.paper.banks;
    if (!want || !want.length) return { lines: all, missing: [], all: all };
    var norm = function (x) { return String(x == null ? '' : x).replace(/\s+/g, ' ').trim(); };
    var pool = all.map(norm);
    var missing = want.filter(function (w) { return pool.indexOf(norm(w)) < 0; });
    var picked = all.filter(function (a) {
      return want.some(function (w) { return norm(w) === norm(a); });
    });
    if (!picked.length) return { lines: all, missing: missing, all: all };
    return { lines: picked, missing: missing, all: all };
  }

  /* ═══ 紙 ═══
   * build({ inv, tax, partner, org, cols, theme, era, page })
   *   era … 'reiwa' で和暦。既定は西暦（代行請求の既定 dateEra:'seireki' と同じ）
   */
  function build(o) {
    o = o || {};
    var inv = o.inv || {};
    var tax = o.tax || {};
    var p = o.partner || {};
    var g = o.org || {};
    /* ★相手ごとに 出す口座を 決める（唯一の正＝banksFor）★（2026-09-02・実物45枚から）
       会社の設定は「口座の一覧」／相手は「その中から 見せる物」を 選ぶだけ。
       ★選んでいなければ 全部＝今までと 1文字も 変わらない★ */
    var bankPick = banksFor(g, p);
    var NLx = String.fromCharCode(10);
    if (bankPick.lines.join(NLx) !== textOf(g.bank)) {
      g = Object.assign({}, g, { bank: bankPick.lines.join(NLx) });
    }
    /* ★紙の書き方は 会社が選べる★（2026-08-28 指示役「カスタム性」）
       ★順番★ … ①その1通が持つ物（inv.data.style）→②会社が決めた物（o.style）→③様式の既定（theme）
       ★焼き付けてよいのは 法律だけ★＝ここに来る物は 全部 見た目と言い方の話。 */
    var TH = themeOf(Object.assign({}, o.theme || {}, o.style || {}, (inv.data && inv.data.style) || {}));
    /* ★¥記号★ … 数は1円も変わらない（見た目だけ）。既定は付ける。 */
    YEN_ON = (TH.yenMark === false) ? false : true;
    var era = o.era || (inv.data && inv.data.dateEra) || 'seireki';

    var spec = COLS.normalizeSpec((o.cols && o.cols.items && o.cols.items.length) ? o.cols : DEFAULT_COLS);
    if (COLS.validate(spec.items).length) spec = COLS.normalizeSpec(DEFAULT_COLS);
    var colW = COLS.widthsOf(spec.items, spec.widths);

    /* ★紙の種類は4つ★ 請求書／見積書／★領収書★／★納品書★
       領収書と納品書は doc_type ではない（★棚を増やさない★）＝
       ・領収書 … 入金1行から出す紙（呼ぶ側が docKind:'receipt' と receipt:{…} を渡す）
       ・納品書 … ★同じ1通を「品物を納めた証」として出す紙★（docKind:'delivery'）
         ★司さん 2026-08-30「競合が当たり前にしてる事は こちらも当たり前にしてな」★
         ＝Misoca も freee も「見積→納品→請求→領収」を1押しで出せる。うちに 納品書だけ 無かった。
         ★納品書は 支払いの依頼ではない★ので ★お振込先と お支払期限を 出さない★
         （出すと「これで払え」の紙になり、後から出す請求書と 二重請求に見える）。 */
    var rc = o.receipt || null;
    var kind = o.docKind || (inv.doc_type === 'quote' ? 'quote' : 'invoice');
    if (kind === 'receipt' && !rc) kind = 'invoice';        // 中身が無いのに領収書の顔をしない
    var isQuote = (kind === 'quote');
    var isReceipt = (kind === 'receipt');
    var isDelivery = (kind === 'delivery');
    var heading = isReceipt ? '領　収　書' : isDelivery ? '納　品　書'
      : isQuote ? '見　積　書' : '請　求　書';
    /* 金額のラベルは様式が持つ（ご／御）。★どちらでもよい＝縛らない★ */
    var go = TH.kyuKao ? (TH.grandGo || 'ご') : 'ご';   /* ★頭の札は どの様式でも「ご請求金額」★。kyuKao＝直す前に 発行した紙（出した時の 顔のまま） */
    /* ★「（税込）」を付けるか★（会社が選べる・焼き付けない／既定は付ける）
       ★根拠★ 国税庁の記載事項は「税抜価額 又は 税込価額」＝どちらでもよい。
       ★どちらの額かが 読む人に分かる★ので 既定は「付ける」。 */
    var zk = (TH.zeikomiTag === false) ? '' : '（税込）';
    var grandLabel = isReceipt ? ('領収金額' + zk)
      : isDelivery ? ('納品金額' + zk)          // ★「ご請求」と書かない＝払えの紙ではない★
        : go + (isQuote ? ('見積金額' + zk) : ('請求金額' + zk));
    var noLabel = 'No.　';
    var headNo = isReceipt ? String((rc && rc.no) || '') : (inv.no || '');
    var docTitle = (o.title || (heading.replace(/　/g, '') + ((headNo && noDasu(o)) ? ' ' + headNo : '')));   /* ★出さない 時は PDF の 名前にも 書かない★ */

    var lines = Array.isArray(tax.lines) ? tax.lines : [];
    var byRate = Array.isArray(tax.byRate) ? tax.byRate : [];
    var exemptBase = (tax.exempt && Number(tax.exempt.base)) || 0;
    var nontaxBase = (tax.nontaxable && Number(tax.nontaxable.base)) || 0;
    /* ★控除（明細の外・税込の合計から引く）★
       ★ここを紙に出し忘れると、画面は 281,260 なのに 紙は 292,600 と書く★
       ＝★請求している額と、紙に書いた額が食い違う★（2026-08-15 スクショで実際に見つけた）。
       決め方は seikyu-doc.js が唯一の正（billedOf）。 */
    var deduct = (o.deduct === undefined || o.deduct === null) ? null : Number(o.deduct);
    var deductLines = Array.isArray(o.deductLines) ? o.deductLines : [];
    /* ★枠の本数（固定）★ 会社が変えられる。0以下は「詰める」＝昔の形に戻す道
       ★既定は 控除の枠を出すかで変わる★（下の showDeduct が決まってから入れる）。 */
    var frameRowsGiven = (o.paperRows !== undefined ? o.paperRows : (inv.data && inv.data.paperRows));
    var frameRows = 0;
    var dedRows = Math.max(0, Math.trunc(Number(
      (o.deductRows !== undefined ? o.deductRows : (inv.data && inv.data.deductRows))) || DEDUCT_ROWS));
    /* ★控除の話を渡されたか★
       渡されていない紙（見積・領収・古い呼び方）に「控除計（未確認）」を出さない。
       ★渡された時は 0件でも枠を出す★＝毎月 同じ顔（実物 例野は4行の枠に1行しか使っていない）。
       ★「出さない」も会社が選べる★（控除を使わない会社が多いため）。 */
    /* ★紙は1カラム★（司さん 2026-08-15「2カラムは見にくい」）
         2カラムだと ★明細の幅が狭くなる／控除1件の会社は右が空白だらけ／
         左28行に対して右3行＝紙の右半分が死ぬ★。
       ★col2 のコードは残す★（後で「横に並べたい」会社が出た時に戻せるように）。
       ★ただし 選ぶ所には出さない★＝今は人に見せない。 */
    var layout = String((o.layout !== undefined ? o.layout : (inv.data && inv.data.paperLayout)) || 'col1');
    if (layout !== 'col1' && layout !== 'col2') layout = 'col1';
    /* ★控除を使わない会社の方が多い★（司さん 2026-08-15）
       ・★既定は「使わない」★＝見出しごと出さない（★中身が空の枠だけ出す★のが一番 悪い）
       ・★控除を1件でも入れたら 自動で「使う」★（入れたのに出ない事故を作らない）
       ・使わない紙は ★その分の高さを明細に回す★（入る行数が増える） */
    var showDeduct = showDeductOf(inv, o);
    /* ★税込で打つ紙か★＝金額の列に刷るのが「税込の額」になる。
       ここを見ないと ★列を足した数と その真下の数が食い違う紙★が出る（実測 204通り）。 */
    var inclusive = (inv.tax_mode === 'inclusive');
    /* ★枠の本数は 控除の枠を出すかで変わる★（出すと明細に使える高さが減る） */
    /* ★口座の数も 行数に効く★（3つを超えたら 1つごとに 明細を1行 減らす）
       ＝入れないと ★6口座で 口座番号が 紙から切れて 黙って 消える★（2026-09-02 実測） */
    var planInput = { paperRows: frameRowsGiven, showDeductResolved: showDeduct,
      rateRows: rateRowsOf(tax), dedLines: deductLines.length, lineCount: lines.length,
      bankRows: bankRowsOf(g, p),   /* ★名義を 2行目へ 送った 行・折った 行も 数える★（2026-10-13・画面の 案内も 同じ 物を 呼ぶ） */
      /* ★備考の枠も 行数に 効く★（+23px＝明細 1行ぶん）。
         ★ここへ 渡し忘れると 行数の 計算だけ 知らないまま になり、
           「載る」と 言って ★はみ出す★紙が 出る（2026-09-05 実測 1146px）。 */
      memoBox: memoBoxOf(inv, o) };
    frameRows = frameRowsOf(inv, planInput);
    var gen = o.gensen || null;     // ★源泉徴収（引く紙だけ）★
    var carry = o.carry || null;    // ★繰越（前回の残り）★
    /* ★ページごとに載る本数が違う★（司さん 2026-08-16）
         最後の紙 … 控除・締め・振込先・（内訳）が乗る＝frameRows（実測して決めた数）
         途中の紙 … それらが無い＝★MID_ROWS（実測28行・2026-09-10）★まで載る
       ＝途中の紙の余白ぶん 紙が増えるのをやめる。
       ★会社が枠を決めている時（paperRows）は その数を全ページで使う★（毎月おなじ顔） */
    var laid = planOf(inv, planInput);        // ★数えるのは1か所★（画面もこれを呼ぶ）
    frameRows = laid.frameRows;
    /* ★途中の紙の 枠★＝planOf が 決めた 数（会社が 行数を 決めている時は その数）。
       ★MID_ROWS を 直に 使わない★＝会社の 決めた 行数が 効かなくなる。 */
    var midRows = laid.midRows || MID_ROWS;
    var plan = laid.plan;
    var pages = plan ? splitByPlan(lines, plan) : paginate(lines, o.page);
    if (!pages.length) pages = [[]];
    var multi = pages.length > 1;
    /* そのページの枠（空の行を何本 出すか）＝そのページに配った本数 */
    function frameOfPage(idx, isLast) {
      if (!plan) return frameRows;
      /* ★途中の紙も 枠は いっぱい★（司さん 2026-09-10「おかしかろが」）
         ＝前は「その紙に 配った本数」を そのまま 枠に していたので、
           16本しか 載らない紙は ★表が 途中で 終わって 下 4割が 真っ白★だった。
         最後の紙と 同じで ★足りない行は 空の枠のまま 残す★（詰めない・罫線を消さない）。 */
      return isLast ? frameRows : midRows;
    }

    /* 明細の見出し（items のとおり・その順） */
    var hashiW = TH.kyuKao ? colW : hashiHaba(colW, layout === 'col1' ? 190 : 133);
    var headHtml = spec.items.map(function (k, c) {
      return '<th class="c-col' + gapR(spec, c) + '" style="width:' + hashiW[c].toFixed(4) + '%;text-align:' + COLS.alignOf(spec, k) + '">' + esc(k) + '</th>';
    }).join('');

    /* ★足りない行は「空の枠」のまま残す★（罫線を消さない・詰めない）
       ここで詰めると ★中身の本数で紙の顔が毎月 変わる★＝経理が毎回 探し直す。 */
    function blankRowsHtml(n) {
      if (n <= 0) return '';
      var tds = spec.items.map(function (k, ci) {
        return '<td class="c-col c-' + COLS.alignOf(spec, k) + ' c-blank' + gapR(spec, ci) + '">&nbsp;</td>';
      }).join('');
      var out = '';
      for (var i = 0; i < n; i++) out += '<tr class="r-blank">' + tds + '</tr>';
      return out;
    }

    /* ★② 明細の合計は「列の真下」に置く★（司さん 2026-08-15）
       前は 表の外に 2列の小さい表（label|値）で出していたので、
       ★金額の合計が「消費税」の列の真下★に来て、何の合計か分からなかった。
       ＝★表の一番下に合計行を入れて、金額の列には金額の合計・消費税の列には消費税の合計★
         （Timeally の勤務表と同じ作法＝上の行と縦にぴったり重なる）。
       ★列は会社が決める★ので、どこに置くかは ★役割（role）で探す★。 */
    function itemsFootHtml(pageLines, label, amountSum, taxSum) {
      var iAmount = -1, iTax = -1;
      spec.items.forEach(function (k, c) {
        var role = COLS.roleOfIn(spec, k);
        if (role === 'amount' && iAmount < 0) iAmount = c;
        if (role === 'tax' && iTax < 0) iTax = c;
      });
      /* 金額の列も消費税の列も無い様式（会社が全部 消した）＝置き場所が無いので出さない。
         ★その時は締めに同じ数が出る★ので、紙から合計が消える事はない。 */
      if (iAmount < 0 && iTax < 0) return '';
      var firstVal = Math.min.apply(null, [iAmount, iTax].filter(function (x) { return x >= 0; }));
      var cells = '<th class="c-col c-left c-sumlabel"'
        + (firstVal > 1 ? ' colspan="' + firstVal + '"' : '') + '>' + esc(label) + '</th>';
      if (firstVal === 0) cells = '';       // 1列目が金額＝ラベルを置く所が無い（下で値だけ並べる）
      for (var c = (firstVal === 0 ? 0 : firstVal); c < spec.items.length; c++) {
        var v = (c === iAmount) ? comma(amountSum) : (c === iTax) ? comma(taxSum) : '';
        cells += '<td class="c-col c-' + COLS.alignOf(spec, spec.items[c]) + (TH.kyuKao ? '' : gapR(spec, c)) + '">' + v + '</td>';
      }
      return '<tfoot><tr class="r-sum">' + cells + '</tr></tfoot>';
    }

    function rowsHtmlOf(pageLines, offset, frame) {
      var fr = (frame === undefined) ? frameRows : frame;
      /* ★1行も無い時は「無い」と言う★（空の枠だけだと、消えたのか元から無いのか分からない）。
         言った上で ★残りは空の枠★＝紙の顔は同じ高さのまま。 */
      if (!pageLines.length) {
        return '<tr><td class="c-empty" colspan="' + spec.items.length + '">明細がまだ1行もありません</td></tr>'
          + blankRowsHtml(Math.max(0, fr - 1));
      }
      return pageLines.map(function (ln, i) {
        return '<tr>' + spec.items.map(function (k) {
          var cell = COLS.cellOf(ln, k, offset + i, spec);
          var al = COLS.alignOf(spec, k);
          var role = COLS.roleOfIn(spec, k);
          var noWrap = (role === 'rate' || role === 'unit' || role === 'index');
          var body = cell.kind === 'money' ? (cell.text === '' ? '' : comma(cell.text))
            : cell.kind === 'num' ? (cell.text === '' ? '' : num(cell.text))
              : esc(cell.text);
          /* ★★品名の 下に 備考を 出すのは やめました★★（2026-09-10 司さん
               「なんで 勝手に 項目を 2行に しとんど／★誰が 指示したんだ★」）
             ★測った事実★ この仕組みは 2026-08-18 の「Rakually の器を立てる」に
               最初から 入っていて、★司さんが 頼んだ 記録は 1件も 無い★
               （見張りも 0本）＝私が 勝手に 足した物。
             ★司さんの 実物★（型見空例 2026/7分・2026-09-08 に 本人が 見せた）は
               備考が ★列★（消費税の 右隣）。品名の 下では ない。
             ★実害★ 1行が 2行に なるのに 行数の 計算は 1行としか 数えず、
               A4を はみ出して ★合計も 振込先も 丸ごと 消えていた★（実測 +310px）。
             ⇒ 出すのを やめる。備考は ★列★だけ
               （設定 ▸ 明細の列 で 足せる／様式「項目・金額＋備考」は 既定で 持つ）。 */
          return '<td class="c-col c-' + al + ((cell.kind === 'text' && !noWrap) ? ' c-wrap' : '')
            + (noWrap ? ' c-nowrap' : '') + gapR(spec, spec.items.indexOf(k)) + '">' + body + '</td>';
        }).join('') + '</tr>';
      }).join('') + blankRowsHtml(fr - pageLines.length);
    }

    /* ── 頭（宛名・自社・日付） ★ラベルの後ろは全角スペース★ ── */
    /* ★自社の塊は「ご請求金額」と 下をそろえる★
       （司さん 2026-08-31「バランス考えたら この赤丸の高さを 下同士で合わせるやろがぼけ」
                        「代行請求書と一緒で 下にせんのか」）
       ★やり方＝同じ表の中に入れて 縦を「下寄せ」にする★（rowspan＝2段ぶんの高さを持たせる）
         ・固定の mm で 下げるのは ★合わない紙が出る★（繰越が入ると 金額が1行 伸びる）
         ・表で組めば ★中身が伸びても 下は いつも そろう★
       ★頭は 低くなる★＝自社(19.4mm)が あて名(7.2mm)の高さを 決めていたのを やめるので、
         明細に使える高さが 増える（★行数は 測り直す★）。 */
    /* ★消費税と 備考の 間に すきまを 作る★（2026-09-10 司さん
       「★全部のテンプレでなんやけど 消費税と備考欄の間が 少な過ぎる★
         消費税を もう少し 金額側に 寄せて 間をもって」）
       ＝消費税は 右寄せなので、右隣に 備考が 来ると ★数字と 現場名が くっついて 見える★。
       ★1か所で 決める★＝様式ごとに 幅を いじらない
         （様式は 4つ／会社が 自分で 列を 足す 道も 在るので、
           ★「消費税の 右隣が 備考」なら いつでも★ 効くようにする）。
       ★消費税が いちばん右の 様式（std1・elegant）には 効かない★＝
         そこに すきまを 足すと 紙の 右の 余白が ずれるだけ。 */
    /* 両端の 列を 足した 余白の 分だけ 広げ、一番 広い 列から 引く（％・合計は 同じ） */
    function hashiHaba(w, mm) {
      var out = w.slice(), n = out.length, t = (HASHI_MM - 1.2) / mm * 100;
      if (n < 2) return out;
      var hiro = out.indexOf(Math.max.apply(null, out));
      spec.items.forEach(function (k, i) { if (COLS.roleOfIn(spec, k) === 'memo') hiro = i; });
      spec.items.forEach(function (k, i) { if (COLS.roleOfIn(spec, k) === 'amount' && i > 0 && i < n - 1 && out[i] * mm / 100 >= 30) hiro = i; });
      [0, n - 1].forEach(function (i) {
        var r = COLS.roleOfIn(spec, spec.items[i]);
        if (i === hiro || r === 'tax' || (r === 'amount' && out[i] * mm / 100 >= 30)) return;
        /* 番号は 左の 線から 書く＝桁が 入る 分だけ 要る（ふつうは 今の 幅で 足りる） */
        var ta = r === 'index' ? Math.max(0, (HASHI_MM + String(lines.length).length * 1.95 + 0.8) / mm * 100 - out[i]) : t;
        out[i] += ta; out[hiro] -= ta;
      });
      /* 一番 右の 額が 入り切らないと 右の 線を 越える＝桁が 多い 紙だけ 要る 分を 広げる（ふつうの 額では 動かない） */
      var mg = COLS.roleOfIn(spec, spec.items[n - 1]);
      if ((mg === 'amount' || mg === 'tax') && hiro !== n - 1) {
        var gaku = (tax && tax.lines || []).map(function (x) { return Math.abs(Number(x.amount) || 0) * (mg === 'tax' ? 0.1 : 1); });
        gaku.push(Math.abs(Number(tax && (mg === 'tax' ? tax.taxTotal : tax.subtotal)) || 0));
        var ji = comma(Math.round(Math.max.apply(null, gaku))), iru = (ji.replace(/,/g, '').length * 1.95 + (ji.split(',').length - 1) * 0.8 + 1.3 + HASHI_MM + 1.2) / mm * 100;
        if (iru > out[n - 1]) { out[hiro] -= iru - out[n - 1]; out[n - 1] = iru; }
      }
      return out;
    }
    function gapR(sp, i) {
      var items = (sp && sp.items) || [];
      if (i < 0 || i + 1 >= items.length) return '';
      var r = COLS.roleOfIn(sp, items[i]);
      if (r !== 'tax' && (TH.kyuKao || r !== 'amount')) return '';   /* 型3＝金額の 右隣が 備考 */
      return (COLS.roleOfIn(sp, items[i + 1]) === 'memo') ? ' c-gap-r' : '';
    }

    function headBlock(pageIdx, midHtml) {
      /* 並びは 請求日 → No. → お支払期限。
         ★番号は空でも欄を出す（「（未採番）」と書く）＝取れなかったを空欄にしない★ */
      /* 領収書は ★入金日★ が日付・★領収番号（請求番号＋枝番）★ が番号 */
      var ds = dateStr(isReceipt ? (rc && rc.ymd) : inv.issue_ymd, era);
      var dLabel = isReceipt ? '領収日　' : isDelivery ? '納品日　' : isQuote ? '見積日　' : '請求日　';
      var meta = '<div class="meta-l">' + dLabel + (ds || '（未入力）') + '</div>';
      /* ★番号を 紙に 出すかは 会社が 決める★（2026-09-09 司さん「請求番号を除ける設定がない」）
         ★出さない時は 欄ごと 出さない★＝空の「No.」だけが 残ると 何かが 抜けたように 見える。 */
      if (TH.noOn !== false) meta += '<div class="meta-l">' + esc(noLabel) + (esc(headNo) || '（未採番）') + '</div>';
      // ★もう受け取った紙に「お支払期限」を出さない★
      /* ★納品書に お支払期限を 出さない★（支払いの依頼ではない） */
      if (!isReceipt && !isDelivery && inv.due_ymd) meta += '<div class="meta-l">お支払期限　' + dateStr(inv.due_ymd, era) + '</div>';

      return '<h1 class="ttl">' + heading + '</h1>'
        + '<div class="meta">' + meta + '</div>'
        + '<table class="party"><tbody><tr>'
        + '<td class="party-to">'
        /* ★あて名の作法は DOC が 1か所で持つ★（紙と 聞く形で 別の作法を持たない）
           ★担当者が居る時は 会社行に 御中を付けない★＝二重敬称（御中＋様）を作らない */
        + (function () {
          var ad = DOC.addresseeOf(p);
          /* 相手の名前と 自社の名前が 両方 長いと、内側へ 寄せた 分で 横に ぶつかる＝その 紙だけ 相手の 字を 2pt 下げる */
          var haba = function (t) { return Array.from(String(t || '')).reduce(function (a, c) { return a + (c.charCodeAt(0) < 256 ? 0.6 : 1); }, 0); };
          var semai = !TH.kyuKao && haba(ad.line1 + (ad.honor1 ? '　' + ad.honor1 : '')) * 4.94 + haba(g.yago) * 3.88 > 178;
          return '<div class="to-name"' + (semai ? ' style="font-size:12pt"' : '') + '>' + (esc(ad.line1) || '（取引先が未選択）')
            + (ad.honor1 ? '　' + esc(ad.honor1) : '') + '</div>'
            + (ad.line2 ? '<div class="to-sub">' + esc(ad.line2)
              + (ad.honor2 ? '　' + esc(ad.honor2) : '') + '</div>' : '');
        }())
        /* ★件名★（出す会社だけ・宛名のすぐ下）。空なら 出さない（空の見出しを刷らない）。 */
        + ((TH.subjectOn && inv.data && inv.data.subject)
          ? '<div class="to-subject">件名　' + esc(inv.data.subject) + '</div>' : '')
        /* ★宛先の下に住所は出さない★（司さん 2026-08-16「要らんくないか？」）
           ・実物32枚とも ★0枚★（機械で数えた）
           ・適格請求書の記載事項は ★受け取る側の「名称」★ まで＝住所は要らない
           ★データは消していない★（取引先マスタの住所はそのまま。必要になれば戻せる） */
        + '</td>'
        + '<td class="party-from" rowspan="2"><div class="from-box">'
        /* ★角印は 社名の1行目の右端に 重ねて押す＝角印標準★
           （司さん 2026-08-30「なんで角印の場所がそこなんど 請求書アプリ見てこい」）
           ★直す前★は 登録番号の下に ぶら下げていた＝ハンコが 宙に浮いていた。
           ★見本＝代行請求 invoice-pdf.js:760「判子（社名＝1行目の右端に"重ねて"押す＝角印標準）」★
           うちの自社情報は 右揃えなので、社名の右端＝この箱の右端。そこへ 重ねる。 */
        /* ★自由な場所の印は ここに入れない★＝紙（.sheet）に 直に貼る。
           ここへ入れると ★自社の箱が 基準になり★、紙の左上からの mm が 狂う
           （2026-08-31 実測：自社の塊を 下げた日に そうなった）。 */
        + '<div class="from-name">' + (esc(g.yago) || '（自社情報が未入力）')
        + ((g.sealDataUrl && !sealFree(g))
          ? '<img class="seal" style="' + sealStyle(g) + '" src="' + esc(g.sealDataUrl) + '" alt="">' : '')
        + '</div>'
        + (g.addr ? '<div class="from-sub">' + esc(g.addr) + '</div>' : '')
        + (g.tel ? '<div class="from-sub">TEL ' + esc(g.tel) + '</div>' : '')
        + (g.invoiceNo ? '<div class="from-sub">登録番号 ' + esc(g.invoiceNo) + '</div>' : '')
        + '</div></td></tr>'
        + '<tr><td class="party-mid">' + (midHtml || '') + '</td></tr>'
        + '</tbody></table>'
        /* ★何枚のうちの何枚目か★（司さん 2026-08-16「複数ページになったらどうするんど」）
           「2ページ目」だけだと ★全部で何枚か分からない＝1枚 抜けても気づけない★。
           見本＝代行請求 invoice-pdf.js:748 も ★"1 / 3" を出している★。 */
        ;   /* ★ページ番号はここでは出さない★＝明細のすぐ上（金額の下）に置く */
    }

    /* ── 挨拶（★下記の通り御請求申し上げます。★） ── */
    /* ★「◯年◯月分」＝請求日の★前月★★
       うちの実物32枚の標準様式は全部 =TEXT(EDATE(請求日,-1),"yyyy年m月分")。
       ここが「当月」だと、7月に出す紙に「7月分」と書いてしまう（★実物は6月分★）。
       決め方は seikyu-doc.js が唯一の正。読めない日付なら出さない（でっち上げない）。

       ★頭の並びは どの紙も同じ★（司さん 2026-08-16）
         ◯月分（1枚目）→ 下記の通り…（金額の直上）→ ご請求金額 → ◯/◯ページ → 明細
       ＝★ページ番号は いつも明細のすぐ上★・★挨拶は いつも金額のすぐ上★。 */
    function periodBlock() {
      var lead = (inv.data && inv.data.lead) || '';
      if (!lead) lead = DOC.periodLabelOf(inv.issue_ymd);
      if (!lead) return '';
      return '<div class="lead"><div class="lead-l"><span class="lead-p">' + esc(lead) + '</span></div></div>';
    }
    function greetBlock() {
      var greet = isQuote ? '下記の通り御見積申し上げます。' : '下記の通り御請求申し上げます。';
      /* ★消費税の一言★（会社が選べる・焼き付けない／既定は出さない）
         ★根拠★ 適格請求書の記載事項（国税庁 No.6625）に この文は入っていない＝法律の要件ではない。
         うちの実物には47通とも在るが ★うちの実物は「正」ではなく1例★なので 既定にはしない。
         ★言い方も会社が決める★（実物は「となっております」36通／「とします」11通に割れている）。 */
      var note = textOf(TH.taxNote);
      var noteHtml = note
        ? '<div class="lead lead-greet"><div class="lead-l"><span class="lead-g">' + esc(note) + '</span></div></div>'
        : '';
      return noteHtml
        + '<div class="lead lead-greet"><div class="lead-l"><span class="lead-g">' + greet + '</span></div></div>';
    }
    /* ★何枚のうち何枚目か★（1枚で収まる紙には出さない） */
    function pagenoBlock(pageIdx) {
      if (!multi) return '';
      return '<div class="pageno">' + (pageIdx + 1) + ' / ' + pages.length + ' ページ</div>';
    }

    /* ── 御請求金額（★枠なし・ラベル＋大きい金額・下に線★） ── */
    /* ★下線は「金額の下」だけ★（司さん 2026-08-16）
       前は 紙の幅いっぱいに線を引いていて、★何に対する線か分からない★。
       ★表で組む★（flex は使わない＝文が1文字ずつ縦に割れる） */
    function grandHtml(v) {
      return '<table class="grand"><tbody><tr>'
        + '<th class="grand-l">' + grandLabel + '</th>'
        + '<td class="grand-v">' + v + '</td>'
        + '<td class="grand-x"></td>'
        + '</tr></tbody></table>';
    }
    function grandBlock() {
      /* ★領収書は「実際に受け取った額」★（請求額ではない）。
         一部だけ受け取った時に請求額を書くと、★受け取っていない金額の領収書★になる。 */
      if (isReceipt) {
        var got = Number(rc && rc.amount);
        return grandHtml(Number.isFinite(got) ? yen(got) : '（未確認）');
      }
      /* ★見出しの額は「実際に請求している額」★＝繰越があれば足し、★控除があれば引いたあと★。
         ここだけ今回分のままにすると、下の 合計請求額／請求額 と食い違う。 */
      /* ★控除の話が在るのに読めない時は 頭の金額も数字にしない★
         （0として計算した額を大きく出すと ★引き忘れた紙★ になる） */
      var billed = (showDeduct && deduct === null) ? null : DOC.billedOf(tax, carry, deduct);
      return grandHtml(billed === null ? '（未確認）' : yen(billed));
    }

    /* ── 小計・消費税・合計（★枠なし・合計の上に線★）
         源泉徴収を引く紙は、合計の下に ★源泉徴収税額★ と ★差引お支払額★ を足す。
         ★足した2行が迷子にならないよう、合計の直下に続けて並べ、
           いちばん下（実際に払う額）を太くする★ */
    /* ★この紙で「実際に振り込む額」は1か所で決める★（司さん 2026-08-16）
       ＝締めの一番 下の行と、振込先の箱に出す金額を ★同じ物から作る★。
       別々に計算すると、片方だけ直した日に ★紙の中で額が食い違う★。 */
    function sumsRows() {
      /* ★表の中は「このページの小計」・締めは「全ページの合計」★（司さん 2026-08-16）
           表の中の合計＝そのページの分。締めの合計＝紙 全部の分。
           ★どちらも 何を足した数かを 字で書く★＝「なぜ数が違うのか」を起こさせない。
         ★ページごとに1行ずつ増やさない★（司さん 2026-08-16
           「全ページ明細合計、全ページ消費税合計にしたら行を増やさなくてもいけるのでは」）
           ＝ページが増えても締めの高さが変わらない。
           実測：ページごとに並べると 明細100行・控除8件で締めが13行＝370px になり
           ★−28px はみ出した★（明細4枚以上で必ず起きる）。この書き方なら 何枚でも2行。 */
      var rows = [];
      var allPfx = multi ? '全ページの ' : '';
      /* ★締めの並びは 2通り在る★（実物11通を1通ずつ突き合わせて分かった・2026-08-28）
           A … 明細の合計（税抜）→ 消費税 → 合計（税込）   ← 4通
           B … 消費税 → ★小計（税込）★                    ← 7通（税抜の行を出さない）
         ★計算は どちらも同じ（外税・税抜×10%）★＝違うのは ★並びと言い方だけ★。
         ★同じ「小計」が 型Aでは税抜・型Bでは税込を指す★ので ★言葉を焼き付けない★。 */
      if (TH.sumsOrder === 'B') {
        rows.push(['', allPfx + taxLabel(tax, inv.tax_mode), yen(tax.taxTotal)]);
        rows.push(['sums-mid', textOf(TH.sumsTotalLabel) || '小計', yen(tax.grandTotal)]);
        var hasDedB = showDeduct && (deduct === null || Number(deduct) !== 0);
        if (hasDedB) {
          var netB = (deduct === null) ? null : (tax.grandTotal - deduct);
          /* ★控除に マイナスを付けない★（司さん 2026-08-31
             「控除で引くもの分かっとんのに マイナス表記にすんなや」）
             ＝「控除」と書いてある行の額は 引く物と 分かる。★源泉は 言われていないので そのまま★ */
          rows.push(['sums-minus', textOf(TH.dedSum) || '控除', (deduct === null) ? '（未確認）' : yen(deduct)]);
          rows.push(['', textOf(TH.finalLabel) || '合計', (netB === null ? '（未確認）' : yen(netB))]);
        }
        if (gen && gen.on) {
          /* ★控除が 読めない 時は 差引お支払額も 数に しない★（2026-11-02）
             payableOf は deduct=null を「控除なし」と 読む＝控除前から 源泉だけ 引いた 額を 刷っていた（¥99,790） */
          var payB = (showDeduct && deduct === null) ? null : DOC.payableOf(tax, carry, gen, deduct);
          rows.push(['sums-minus', esc(gen.label), '-' + yen(gen.amount)]);
          rows.push(['', esc(gen.netLabel), (payB === null ? '（未確認）' : yen(payB))]);
        }
        rows[rows.length - 1][0] = 'sums-net';
        return rows;
      }
      /* ★税込で打つ紙は ここが「税抜」★＝表の中の「（税込）」と同じ言葉にしない。
         同じ「明細の合計」で 62,000 と 56,364 が並ぶと、必ず「なぜ？」になる。 */
      /* ★言葉は 実物に 合わせる★（2026-09-03 指示役の裁定＝C）
         ★実物45枚（16社）で「明細の合計」は 0回★／足元は ★小計 → 消費税 → 合計★（機械で 読んだ数）。
         ★数は 1円も 変えない★＝ここは 今までどおり tax.subtotal（税抜）。 */
      rows.push(['', allPfx + '小計' + (inclusive ? '（税抜）' : ''), yen(tax.subtotal)]);
      rows.push(['', allPfx + taxLabel(tax, inv.tax_mode), yen(tax.taxTotal)]);
      /* ★控除を 引く 紙では ここは「中計」★（2026-09-09 司さん
         「2個目の赤丸の 合計は ★中計★」）
         ＝下に 控除を 引いた ★合計★が 来るので、ここは まだ 途中の 計。
         ★控除が 無い 紙は 今までどおり「合計」★（引く物が 無い＝ここが 最後）。 */
      rows.push(['sums-mid', (showDeduct && (deduct === null || Number(deduct) !== 0)) ? '中計' : '合計',
        yen(tax.grandTotal)]);
      var hasRealDeduct = showDeduct && (deduct === null || Number(deduct) !== 0);
      if (hasRealDeduct) {
        var billedNet = (deduct === null) ? null : (tax.grandTotal - deduct);
        rows.push(['sums-minus', '控除', (deduct === null) ? '（未確認）' : yen(deduct)]);
        /* ★いちばん下は「合計」★（2026-09-09 司さん
           「3個目の赤丸の 差引請求額は ★合計★の方が えんやないか？」）
           ＝上から 小計 → 消費税 → 中計 → 控除 → ★合計★ と 下りて 終わる。
             ③の 帯の 見出し（差引請求額）は ★この 塊の 名前★で、
             ここは ★その 塊の いちばん下の 数★＝役目が 違う。 */
        rows.push(['', textOf(TH.finalLabel) || '合計',
          (billedNet === null ? '（未確認）' : yen(billedNet))]);
      }
      if (gen && gen.on) {
        var pay = (showDeduct && deduct === null) ? null : DOC.payableOf(tax, carry, gen, deduct);   // ★読めない 控除＝（未確認）★
        rows.push(['sums-minus', esc(gen.label), '-' + yen(gen.amount)]);
        rows.push(['', esc(gen.netLabel), (pay === null ? '（未確認）' : yen(pay))]);
      }
      rows[rows.length - 1][0] = 'sums-net';
      return rows;
    }
    /* ★締めの 帯の 呼び名は ここ 1か所★（2026-09-09）
       ＝③の 帯（見出し）と いちばん下の 行が ★同じ 字★に なる。
       会社が 変えたい時は inv.data.sumsHeadLabel か o.sumsHeadLabel。
       ★引く物が 無い 紙は 別の 呼び名★（sumsHeadPlain＝合計金額）
         ＝控除が 無いのに「差引」と 書かない。 */
    function sumsHeadOf() {
      return textOf((inv.data && inv.data.sumsHeadLabel) || o.sumsHeadLabel
        || (showDeduct ? TH.sumsHead : TH.sumsHeadPlain));
    }

    /* 締めの一番 下の行＝★この紙で実際に払う額★（字のまま返す＝「（未確認）」もそのまま） */
    function payTextOf() {
      var r = sumsRows();
      return r[r.length - 1][2];
    }

    function totalsBlock() {
      /* ★締め★ 明細の合計 → 消費税 → 合計 →（控除）→ 請求額。
         ★大きい数字は紙の頭に1つだけ★なので ここは全部 小さく、
         ★一番 下の行（＝実際に払う額）だけ 線と太さで強く★する。 */
      var tbl = '<table class="sums"><tbody>' + sumsRows().map(function (r) {
        return '<tr' + (r[0] ? ' class="' + r[0] + '"' : '') + '><th>' + r[1] + '</th><td>' + r[2] + '</td></tr>';
      }).join('') + '</tbody></table>';

      /* ★2026-09-08 司さん「3番目の青線の所に なんの塊か 上の2つと 分かるように 何が作れや」★
         ★2026-09-08（同じ日の 2回目）司さん「項目とか内容みたいに 緑の枠つくれよ」★
         ＝①の「項目｜金額」・②の「内容｜金額」は ★薄い緑の 帯★の 見出し行。
           ③だけ 字だけの 見出しだったので ★同じ 帯★に そろえる。
         ★見た目は 作らない★＝②の 帯（.ded-hd）と ★1文字も 違わない 値★を 使う。
         ★控除を 出さない紙は 塊が 1つ★なので 見出しは 出さない（要らない物を 増やさない）。 */
      /* ★控除が 無い 紙にも 帯を 出す★（2026-09-08 司さん
         「この赤の線にも 控除ありの時のように 分かりやすくやって」）
         ★呼び名は 控除の 有無で 変える★＝引く物が 無いのに「差引」と 書かない。 */
      var sHead = sumsHeadOf();
      if (!sHead) return tbl;
      /* ★右は「金額」★＝①②の 帯と 同じ 言葉（3つとも 同じ 読み方に なる） */
      var hd = '<thead><tr class="sums-hd"><th>' + esc(sHead) + '</th><td>金額</td></tr></thead>';
      return '<table class="sums">' + hd
        + tbl.replace('<table class="sums">', '').replace(/<\/table>$/, '') + '</table>';
    }

    /* ── 繰越（前回の残り）★紙の頭・箱で囲まない★
         ★取れなかったを0にしない★＝読めなければ「入金は未確認」、初回は「前回の請求はありません」 */
    function carryBlock() {
      if (!carry) return '';
      /* ★「前回が無い」と「前回の入金が読めていない」は別物★
         初回に 前回請求額 — ／ 入金額 — ／ 繰越額 — の表を出すと、
         読めなかったのか元から無いのか、受け取った人に分からない。
         初回は ★1行だけ言う★（表は出さない）。 */
      if (carry.state === 'first') {
        return '<div class="carry"><div class="carry-n">' + esc(carry.label || '前回の請求はありません') + '</div></div>';
      }
      var v = function (x) { return (x === null || x === undefined) ? '（未確認）' : yen(x); };
      var rows = CARRY_ROWS.map(function (r) {
        return '<tr><th>' + r.label + '</th><td>' + v(carry[r.key]) + '</td></tr>';
      }).join('');
      var note = carry.label
        ? '<div class="carry-n">' + esc(carry.label) + ((carry.prevNo && noDasu(o)) ? '（前回 No.　' + esc(carry.prevNo) + '）' : '') + '</div>'
        : ((carry.prevNo && noDasu(o)) ? '<div class="carry-n">前回 No.　' + esc(carry.prevNo) + '</div>' : '');
      return '<div class="carry"><table class="carry-t"><tbody>' + rows + '</tbody></table>' + note + '</div>';
    }

    /* ── （内訳）＝税率ごとの区分（適格請求書の要件）★枠で囲まない★ ── */
    function breakdownBlock() {
      var rows = byRate.map(function (b) {
        return '<tr><th>' + comma(b.pct) + '% 対象</th>'
          + '<td>' + yen(b.base) + '</td><td>' + yen(b.tax) + '</td></tr>';
      }).join('');
      /* ★非課税と対象外は別の行★（同じ「消費税0」でも意味が違う）
         非課税 … 住宅の家賃・保険料・切手・印紙＝★取引だが消費税がかからない★
         対象外 … 立替金・給与・寄付＝★そもそも消費税の取引でない★
         ★紙にはこの2つのうち「対象外」しか出ていなかった★（Excel には両方 出ていた）
         ＝不動産・保険の会社の紙で ★非課税の区分が消える★（2026-08-16 実測で発見）。
         ★どの業種でも成り立つ紙にする★（うちの実物32枚は全部10%だけ＝1例に過ぎない）。 */
      if (nontaxBase !== 0) {
        rows += '<tr><th>非課税</th><td>' + yen(nontaxBase) + '</td><td>—</td></tr>';
      }
      if (exemptBase !== 0) {
        rows += '<tr><th>消費税の対象外</th><td>' + yen(exemptBase) + '</td><td>—</td></tr>';
      }
      if (!rows) rows = '<tr><td class="r-none" colspan="3">区分はまだありません</td></tr>';
      return '<div class="bd"><div class="bd-h">（内訳）</div>'
        /* ★列の幅を決める★＝見出しと本文が必ず同じ幅で並ぶ（auto だと毎回 幅が動いてずれて見える） */
        + '<table class="rates' + (!TH.kyuKao && Math.abs(Number(tax.subtotal) || 0) >= 1e7 ? ' rates-f' : '') + '">'
        + '<colgroup><col class="rc-k"><col class="rc-n"><col class="rc-n"></colgroup>'
        + '<thead><tr><th class="rt-l">区分</th><th class="rt-r">対象額</th><th class="rt-r">消費税</th></tr></thead>'
        + '<tbody>' + rows + '</tbody></table></div>';
    }

    /* ── ★② 差し引く（控除）★ ────────────────────────────────
       ★①の明細と はっきり別の枠★（見出し・罫線で分ける）。
       ★給料明細の「支給／控除／差引支給額」と同じ並び★＝Rakunally の中で紙の作法をそろえる。
       ★税の外で引く★（①の中のマイナス行＝値引きは税の中なので、こちらに混ぜない）。
       ★中身が1行でも枠は固定★（実物 例野工業は E17:H20＝4行のうち1行しか使っていない）。 */
    /* ★給料明細と同じ作法★（kyuyo/js/render.js を読んで合わせた・2026-08-15）
         ・「支 給」「控 除」の ★見出しの下に線★（.st）＝左右の1行目が同じ高さから始まる
         ・足りない行は ★高さの決まった空行★ で埋める（rowsHTML の minCells と同じ考え方）
         ・★各ブロックの下にそのブロックの合計★（支給合計／控除合計＝上に線を引いた1行）
         ・★大きい数字は紙の頭に1つだけ★（差引支給額）＝ブロックの合計は小さく
       請求書では 支給→★ご請求の内訳★／控除→★控除★（給料明細と同じ言葉にそろえる）。 */
    function blockHead(t) { return '<div class="st">' + esc(t) + '</div>'; }
    function blockSum(label, value) {
      return '<table class="bsum"><tbody><tr><th>' + esc(label) + '</th><td>' + value + '</td></tr></tbody></table>';
    }

    function deductBlock() {
      if (!showDeduct) return '';
      var used = deductLines.length;
      var rows = deductLines.map(function (d) {
        /* ★空・null の 額を ¥0 と 刷らない★（2026-11-02）＝Number('')・Number(null) は 0。
           読み方は 画面の 控除の 合計（currentDeduct）と 同じ receiptAmountOf 1本 */
        var dv = DOC.receiptAmountOf(d && d.amount);
        if (dv === null) dv = NaN;
        return '<tr><th>' + (esc(d && d.name) || '控除') + '</th><td>'
          + (Number.isFinite(dv) ? yen(dv) : '（未確認）') + '</td></tr>';
      }).join('');
      var blanks = Math.max(0, dedRows - used);
      for (var i = 0; i < blanks; i++) rows += '<tr class="r-blank"><th>&nbsp;</th><td>&nbsp;</td></tr>';
      /* ★このブロックの合計はこのブロックが持つ★（給料明細の「控除合計」と同じ）。
         締めの「請求額」とは役目が違う（ブロックの足し算／払う額）。 */
      /* ★呼び名は焼き付けない★（指示役の裁定 2026-08-27）
         実物は ★同じ相手・同じ年でも 中計7通／小計4通に割れている★＝機械では決められない。
         ⇒ ①その1通が持つ物 → ②会社が決めた物 → ③様式の既定 → ④今までの言い方 の順で決める。 */
      var dHead = textOf((inv.data && inv.data.dedHeadLabel) || o.dedHeadLabel || TH.dedHead) || '控除';
      var dSum = textOf((inv.data && inv.data.dedSumLabel) || o.dedSumLabel || TH.dedSum) || '控除計';
      return '<div class="blk blk-ded">' + blockHead(dHead)
        + '<table class="ded"><tbody>'
        + '<tr class="ded-hd"><th>内容</th><td>金額</td></tr>'
        + rows + '</tbody></table>'
        + blockSum(dSum, (deduct === null) ? '（未確認）' : yen(deduct))
        + '</div>';
    }

    /* ── 足元（★左＝お振込先／右＝小計・消費税・合計＋（内訳）★）
         左右に並べるのは、紙の下半分を1列で長くしないため。
         ★2段組みは表で作る★（flex だと文が1文字ずつ縦に割れる） */
    /* ★口座番号だけ 大きく・等幅★（読み間違いが一番 困る所）
       分け方（何行に分けるか）は ★bankLines が唯一の正★＝紙も Excel も同じ形にする。 */
    function bankHtml(bank) {
      var parts = bankLines(bank);
      /* ★★2026-09-10 司さん「なんで 2個 あるのに 改行してないんど／★1行で まとめなや★」★★
         ＝bankOneLine（実物の 控除型は 11通とも 振込先が 1行）を
           ★口座が 2つ以上 在る時にも 効かせていた★＝2口座が 1行に つながって 出ていた。
         ★1行で出す★の 意味は ★1つの 口座を 1行に 収める★事であって、
           ★別々の 口座を くっつける★事では ない。
         ⇒ ★口座は いつも 1つ1行★。bankOneLine は もう 見ない
           （2026-09-10 に 勝手な 割りを やめたので、1口座は もともと 1行に なる）。 */
      /* ★2026-10-13 見た目の 行は bankKumi が 決める★（入らない 1口座は 地の 字を 縮める／それでも 入らなければ 名義を 2行目へ） */
      return bankKumi(parts).map(function (r, i) {
        var t = esc(r.t).replace(/(\d{5,8})/g, '<span class="bank-no">$1</span>');
        var st = r.s < 1 ? ' style="font-size:' + Math.round(r.s * 1000) / 10 + '%"' : '';
        if (i === 0) return st ? '<span' + st + '>' + t + '</span>' : t;
        return '<span class="bank-nm"' + st + '>' + t + '</span>';
      }).join('<br>');
    }
    /* ★★足元の「備考の箱」は 消しました★★（2026-09-08）
       ★司さんが 実物を 見せてくれて 私の 読み違いが 分かった★
       「おれの備考欄は 消費税の横にもって来て 現場名とか 書いてないか？」の
       ★「消費税の横」＝明細表の 消費税の列の 右隣の 列★（＝行ごとに 現場名を 書く）。
       私は「締めの 横」と 読み違えて 足元に 箱を 作っていた。
       ★2026-09-05 の「デフォで 備考欄つけとけよ」も この列の 話だった★。
       ⇒ ★備考は 明細の 列★（seikyu-cols.js に 前から 在る＝役目 'memo'／
         「備考」「摘要」や 会社が 決めた 列名でも spec.roles で 割り当てられる）。
       ⇒ 足元の 箱は ★実物に 無い★ので 出さない。 */

    function footerBlock() {
      var left = '';
      /* ★納品書には お振込先を 出さない★（払えの紙ではない＝二重請求に見える） */
      var bank = isDelivery ? '' : textOf(g.bank);
      /* ★⑧ 客が一番 使う情報＝ここへ振り込む★（司さん 2026-08-16）
         枠で囲って薄く塗る（★白黒コピーでも枠は残る濃さ★）。 */
      if (bank) left += '<div class="note note-bank"><div class="note-h">お振込先</div>'
        + '<div class="note-b note-bb">' + bankHtml(bank) + '</div></div>';
      /* ★書いた 備考は そのまま 出す★（2026-09-08）
         ★空の 箱は 出さない★＝司さん「おれの備考欄は 消費税の横にもって来て
         現場名とか 書いてないか？」＝★行ごとの 備考は 明細の 列★（消費税の 右隣）。
         ★ここは 紙 全体の 備考★（1通に 1つ・お客さんが 書いた 時だけ 出す）。
         ★2026-09-08 に 一度 これも 消して しまった★＝納品書の 備考が 紙から 落ちて
         delivery.test.mjs が 捕まえた。★空の箱を 消すのと 書いた物を 消すのは 別★。 */
      var memo = textOf(inv.data && inv.data.memo);
      if (memo) left += '<div class="note note-memo"><div class="note-h">備考</div><div class="note-b">'
        + esc(memo).split(String.fromCharCode(10)).join('<br>') + '</div></div>';
      /* ★空でも 備考の 枠を 刷る★（2026-09-10 司さん「備考欄が 下に あるバージョン 見せろや」）
         ＝手で 書き足す 為の 欄。★出すか どうかは 様式が 決める★（theme.memoBox）。
         ★既定は 出さない★＝どの様式も memoBox を 持っていないので、今までと 1ドットも 変わらない。
         ★納品書には 出さない★（払えの紙では ないので 書き足す欄が 要らない）。
         ★行数の 計算は もう 知っている★（maxRowsOf の memoBox＝出すと 明細が 1行 減る）。 */
      else if (memoBoxOf(inv, o) && !isDelivery) {
        left += '<div class="note note-memo"><div class="note-h">備考</div>'
          + '<div class="note-b note-mb"></div></div>';
      }
      var right = breakdownBlock();
      /* ★（内訳）が無い時は 右のマスごと出さない★＝振込先が幅いっぱい使える
         （空のマスを残すと 左が狭いままで、長い銀行名が折り返す） */
      if (!right) return '<table class="foot"><tbody><tr><td class="foot-l">' + left + '</td></tr></tbody></table>';
      return '<table class="foot"><tbody><tr>'
        + '<td class="foot-l">' + left + '</td>'
        + '<td class="foot-r">' + right + '</td>'
        + '</tr></tbody></table>';
    }

    /* ★2026-08-29 死んでいた2行を 消した★（司さん「件名はどこにでる？」で見つかった）
       `subject` / `caption` は ★作るだけで 誰も使っていなかった★＝
       「紙に件名を出すつもりだった跡」が 残ったまま だった。
       ★実測★ 3様式(std1/elegant/koujo)とも 紙に件名が出た回数 ★0回★。
       ★残すと「出るはず」と読める★ので 消す。
       ★紙に出すと決めた日★は、ここに ★様式ごとの置き場★として 作り直す
       （うちの実物45通は 件名の欄が無い＝既定は「出さない」側）。 */

    /* ── 領収書の中身 ────────────────────────────────────────────
       ★明細も内訳も出さない★
         受け取ったのは「その1回ぶんのお金」で、明細は請求書の側にある。
         一部だけ受け取った紙に税率ごとの区分を出すと ★按分＝嘘の数字★ になる。
         だから ★どの請求の代金か（但し書き）で紐づける★。
       ★消費税額を区分して書くのは、はっきりしている時だけ★（国税庁 No.7124）
         書けた時は ★印紙の判定でも その分を記載金額から外す★（呼ぶ側が taxSeparate を立てる）。 */
    function receiptBody() {
      var but = textOf(rc.note) || ((inv.no && noDasu(o)) ? ('請求書 ' + inv.no + ' の代金として') : '上記代金として');
      var sep = !!rc.taxSeparate && Number(rc.taxTotal) > 0;
      var rows = '';
      /* ★源泉を 差し引いて 受け取った 時★（呼ぶ側が 全額の 時だけ 渡す）＝領収の 額は 実際に 受け取った 額の まま、
         差し引いた 源泉徴収税額を 添える（源泉は 払う側が 国へ 納める＝受け取っていない 額を 領収と 書かない） */
      var gen = Number(rc.gensen) || 0;
      /* ★刷る 額と 印紙の 判定に 渡す 額を 同じ 材料から 作る★（taiketsu 10-24 止2）
         st＝印紙の 判定に 渡す 物。刷る 税抜金額＝差し引く 前の 額（DOC.stampBeforeGensenOf(st)）。 */
      var st = { amount: Number(rc.amount), taxTotal: Number(rc.taxTotal), taxSeparate: sep, gensen: gen };
      /* ★繰越を 含む 紙の 全額★＝前回からの 繰越を 1行 分けて、残りを 今回の 1通の 税抜・消費税で 書く
         （消費税額は 今回の 1通の 分だけ＝前の 月の 分は 前の 月の 紙に 書いてある）。印紙の 判定は st の まま（受け取った 額） */
      var kuri = Number(rc.kurikoshi) || 0;
      if (sep) {
        var base = DOC.stampBeforeGensenOf(st) - kuri;
        rows = '<table class="sums"><tbody>'
          + (kuri ? '<tr><th>前回からの繰越</th><td>' + yen(kuri) + '</td></tr>' : '')
          + '<tr><th>' + (kuri ? '今回分 税抜金額' : '税抜金額') + '</th><td>' + yen(base) + '</td></tr>'
          + '<tr><th>消費税額等</th><td>' + yen(Number(rc.taxTotal)) + '</td></tr>'
          + (gen ? '<tr><th>源泉徴収税額</th><td>-' + yen(gen) + '</td></tr>' : '')
          + '<tr class="sums-g"><th>' + (gen ? '差引お支払額' : '合計') + '</th><td>' + yen(Number(rc.amount)) + '</td></tr>'
          + '</tbody></table>';
      }
      /* ★印紙の注意は「要る時だけ」出す★。判定は seikyu-doc.js が唯一の正
         （区分して書けた時は、その消費税額を記載金額から外して数える＝No.7124）。 */
      var stamp = DOC.stampNote(st);
      var memo = textOf(inv.data && inv.data.memo);
      return '<div class="rc-but"><span class="rc-but-l">但し　</span>'
        + '<span class="rc-but-b">' + esc(but) + '</span></div>'
        + '<div class="rc-ack">上記正に領収いたしました。</div>'
        + (rows ? '<div class="rc-sums">' + rows + '</div>' : '')
        + (gen ? '<div class="rc-way rc-gen">源泉徴収税額 ' + Math.round(gen).toLocaleString('ja-JP') + '円 差引</div>' : '')
        + (rc.method ? '<div class="rc-way">お支払方法　' + esc(rc.method) + '</div>' : '')
        + (memo ? '<div class="note"><div class="note-h">備考</div><div class="note-b">' + esc(memo).replace(/\n/g, '<br>') + '</div></div>' : '')
        + (stamp ? '<div class="rc-stamp">' + esc(stamp) + '</div>' : '');
    }

    /** 画面で 見せる 字体を 紙に 書き入れる（請求書も 領収書も ここ1つ・PDF は 外して 測る＝lib/kami-ji.js） */
    function jiWo(h) {
      if (typeof window === 'undefined' || !window.KamiJi) return h;
      return h.replace('</head>', function () { return window.KamiJi.faces(h) + '</head>'; });
    }
    if (isReceipt) {
      var rcHtml = '<div class="sheet">' + freeSealHtml() + headBlock(0, '') + grandBlock() + receiptBody() + '</div>';
      return {
        html: jiWo('<!DOCTYPE html>\n<html lang="ja"><head><meta charset="UTF-8">'
          + '<meta name="viewport" content="width=device-width, initial-scale=1">'
          + '<title>' + esc(docTitle) + '</title>'
          + '<style>' + css(TH, !!sealFree(g)) + '</style></head><body>' + rcHtml + '</body></html>'),
        title: docTitle, templateId: inv.template_id || TEMPLATE_ID,
        cols: spec, colWidths: colW, pages: 1, docKind: 'receipt',
      };
    }

    /** 紙に 直に貼る 印（自由な場所を決めた時だけ） */
    function freeSealHtml() {
      if (!g.sealDataUrl || !sealFree(g)) return '';
      return '<img class="seal seal-free" style="' + sealStyle(g) + '" src="'
        + esc(g.sealDataUrl) + '" alt="">';
    }

    /* ── 紙を組む ── */
    var sheets = pages.map(function (pageLines, idx) {
      var last = (idx === pages.length - 1);
      var offset = pages.slice(0, idx).reduce(function (a, x) { return a + x.length; }, 0);
      /* ★◯月分・挨拶・ご請求金額・繰越★は 自社の塊と 同じ表の中に入れる（下をそろえる為） */
      /* ★繰越は 表の中に 入れない★＝入れると 自社の塊が 繰越の下端まで 落ちる
         （実測 2026-08-31：87.3〜106.7mm＝明細のすぐ上まで 下がった）。
         ★そろえたいのは「ご請求金額」の下★なので、繰越は 表の外＝金額のすぐ下に 出す。 */
      var showMoney = ((idx === 0 && !multi) || (last && multi));
      var mid = ''
        + (idx === 0 ? periodBlock() : '')
        + (showMoney ? greetBlock() + grandBlock() : '');
      var body = ''
        + headBlock(idx, mid)
        + (showMoney ? carryBlock() : '')
        /* ★繰越は1ページ目の金額のすぐ下★（前回の残りを含む額なので、金額の根拠として先に見せる）
           ここに並べないと carryBlock() は作られるだけで紙に載らない
           （2026-08-11：関数はあるのに1度も呼ばれていなかった＝lib緑でも紙に出ない） */
        /* ★金額（と その根拠の繰越）は「客が振り込む時に見る紙」に置く★
           見本＝代行請求 invoice-pdf.js:777 は
             ★if (!multi) cy = drawGrandBox(page, cy); // 単ページのみ上部に御請求金額★
           ＝複数ページの時は ★1枚目に出さず★、最後の1枚（まとめ）にだけ出している。
           うちも同じにする：
             1枚で収まる紙 … 頭に「ご請求金額」（今までどおり）
             複数ページ    … ★最後の紙（振込先と同じ紙）にだけ★ 出す
           「◯月分＋挨拶」は 1枚目の頭のまま（紙の始まりの挨拶なので）。 */
        /* ★どの紙も同じ並び★（司さん 2026-08-16「統一感でるやろが」）
             ◯月分（1枚目だけ）
             下記の通り御請求申し上げます。 ← ★金額のすぐ上★
             ご請求金額（税込）             ← 1枚物は1枚目／複数ページは ★最後の紙★
             ◯ / ◯ ページ                  ← ★いつも明細のすぐ上★
             （明細） */
        + pagenoBlock(idx)
        /* ★2カラム★ 左＝①ご請求の内訳（明細）／右＝②差し引く＋③締め
             ★2段組みは表で作る★（flex だと文が1文字ずつ縦に割れる＝前科あり）。
             ★明細の枠が固定★なので、右の「請求額」は ★中身が1行でも28行でも同じ高さ★に来る。
             紙は A4 の幅で組むので ここは常に2カラム。★狭い画面の1カラムは 入力の画面の側★
             （①→②→③の順番は どちらも同じ＝探す場所が変わらない）。 */
        + (function () {
          /* ★① ご請求の内訳★（左／上）＝明細＋★このブロックの合計★
             見出しの下に線を引く＝★左右の1行目が同じ高さから始まる★（給料明細と同じ） */
          var pageSub = pageLines.reduce(function (a2, x) { return a2 + (Number(x.amount) || 0); }, 0);
          var pageTax = pageLines.reduce(function (a2, x) { return a2 + (Number(x.tax) || 0); }, 0);
          /* ★合計行は表の中★（列の真下に来る）。最後の紙は紙ぜんぶの合計、
             途中の紙は そのページの分（★どちらも同じ場所・同じ列★）。 */
          /* ★表の中の合計行は「そのページの合計」★（司さん 2026-08-16
             「そのページの合計やないと なぜ？ってなる」）
             ＝複数ページの時は ★最後の紙も「このページの小計」★（全体の合計は締めに出す）。
             1枚しかない紙は そのページ＝全体なので「明細の合計」と書く。

             ★★合計に出す数は「その列に刷った字を足した数」でなければならない★★
             （司さん 2026-08-17「検算は 描いた文字を1行ずつ足せ」）
             ＝★tax.subtotal を使ってはいけない★。
               ★税込で打つ紙★では 金額の列に ★税込の額★が刷られるのに、
               tax.subtotal は ★税抜★なので、
                 列を足すと 62,000 ／ その真下に 56,364
               という紙が出る（★実測 2026-08-17・936通り中 204通り★）。
               1枚物だけ tax.subtotal を使っていたので、★1枚物ほど狂っていた★。 */
          var footLabel = (last && !multi) ? '小計' : 'このページの小計';   /* ★実物に 合わせた（2026-09-03）★ */
          /* ★「項目の合計」は 控除の 有無に かかわらず 出す★
             （2026-09-08 司さん「赤丸の所に項目の合計は？」
               → 同じ日「は？控除なしのやつって言わんかったか？」）
             ★前は 控除ありの 紙にしか 出していなかった★＝控除なしの 普通の 紙は
               表の下に 何も 無く、空行の あと いきなり「小計」だった（実測・絵で 見た）。
             下の 締めの「小計」と ★同じ数★でも 役目が 違う＝
             ここは ★①の 塊の 合計★（控除ありの 紙の「中計」と 同じ役目）。 */
          if (last && !multi) footLabel = textOf(TH.itemSum) || '項目の合計';
          /* ★税込で打つ紙は「（税込）」と書く★
             ＝締めの「明細の合計」は税抜なので、★同じ言葉で違う数★にしない。 */
          if (inclusive) footLabel += '（税込）';
          /* ★1枚物の紙は 表の中に 合計行を 出さない★（指示役の裁定 2026-09-02＝案B）
             ★同じ「明細の合計」が 表の最終行と 締めの2か所に 出ていた★（絵で 見つかった）。
             ★実物45枚（16社）では「明細の合計」は 0回★＝実物の足元は 小計／消費税／合計 の3行だけで、
             ★表の中に 合計行を 持たない★（機械で 読んだ）。
             ★数字は 1つも 消えない★＝列の縦計と 同じ額を 締めが 持っている（この試験で 数を見る）。
             ★複数ページは そのまま★＝各ページの「このページの小計」は ★実物にも 在る形★
             （XEMOS 25.12＝2ページの紙は ページごとに 足元が 出ていた）。 */
          /* ★表の 合計行は いつも 出す★（2026-09-08 司さん
             「他のテンプレもできることはやって見せて（項目の合計など）」
             →「は？控除なしのやつって言わんかったか？」）
             ★前は 1枚物で 消していた★＝同じ「小計」が 表と 締めの 2か所に 出ていた為。
             ⇒ ★言葉を 分けたので もう 重ならない★（表＝項目の合計／締め＝小計）。
             ★複数ページは 今までどおり★「このページの小計」（実物にも 在る形）。 */
          var dropFoot = false;
          var foot = dropFoot ? '' : itemsFootHtml(pageLines, footLabel, pageSub, pageTax);
          /* ★明細の上に「件名」の行を出さない★（司さん 2026-08-16）
             紙の頭に「2026年6月分」と書いてあるのに、その下に「7月分 工事代金」と出ていて
             ★同じ紙に2つの「◯月分」★が並んでいた（しかも 前月と当月でズレて見える）。
             ＝★この行は出さない★（件名は控えとしてデータに残す・ファイル名では使う）。
             実物32枚も 明細の上は「項目／金額」の見出しから始まっている。 */
          /* ★締めだけの紙には 明細の表を出さない★（司さん 2026-08-16 の「賢くやれ」の裏側）
             控除が多い／区分が多い／ページが多い紙は、締めだけで A4 を使い切る。
             そこに ★中身0行の表と「このページの小計 ¥0」★ を出すと、
             「なぜ0円のページがあるのか」になる＝表ごと出さない。 */
          /* ★2026-09-10★ 前は「枠も 0 の時だけ」外していた（&& !frameOfPage(...)）。
             分け方を「前の紙から 順に いっぱいまで」に した ので、
             ★最後の紙に 明細が 1本も 来ない★事が ふつうに 起きる（明細17本＝1枚目に 全部）。
             その紙に 空の表を 出すと ★「明細がまだ1行もありません」「このページの小計 0」★
             が 出た（実測）。★中身が 0本なら 表ごと 出さない★＝
             最後の紙は ご請求金額・合計・お振込先だけの ★まとめの紙★に する
             （見本＝代行請求 daikou-seikyu.html:4560「複数ページは 最終に サマリーページを 足す」）。 */
          if (last && multi && !pageLines.length) return '' + deductBlock();
          var itemsBlk = '<div class="blk blk-items">'
            + '<table class="items"><thead><tr>' + headHtml + '</tr></thead>'
            + '<tbody>' + rowsHtmlOf(pageLines, offset, frameOfPage(idx, last)) + '</tbody>' + foot + '</table>'
            /* 金額の列も消費税の列も無い様式だけ、昔どおり表の外に出す（置き場所が無いため） */
            /* ★金額の列が 無い様式だけ 表の外に 出す★（置き場所が 無い為）。
               ★出さないと 決めた時（案B）は こちらも 出さない★＝
               ここを 直し忘れて ★表の外に 同じ言葉が 出た★（2026-09-03 実測・控除ありの紙で 2回のまま）。 */
            + ((foot || dropFoot) ? '' : (last ? blockSum('小計', yen(tax.subtotal)) : blockSum('このページの小計', yen(pageSub))))
            + '</div>';
          var rightBlk = last ? deductBlock() : '';
          if (layout === 'col1') {
            /* ★1カラム＝上から ①明細 → ②差し引く → ③締め★（順番は2カラムと同じ） */
            return itemsBlk + rightBlk;
          }
          return '<table class="cols2"><tbody><tr>'
            + '<td class="c2-l">' + itemsBlk + '</td>'
            + '<td class="c2-r">' + rightBlk + '</td>'
            + '</tr></tbody></table>';
        })()
        ;
      /* ★紙の下端に貼る物★＝締め（払う額）と 振込先。
         毎月おなじ場所に来る＝経理が探し直さない（実物のExcelも下に固定で置いてある）。 */
      /* ★複数ページの時は 最後の紙にも「ご請求金額」を出す★（司さん 2026-08-16
         「最後に振込先あるならそこにご請求金額のせるべきでは？」）
         ＝客は ★振込先が在る最後の紙★ を見て振り込む。金額が1枚目にしか無いと
         ★紙をめくり直す（そして間違える）★。
         ★1枚で収まる紙は 今までどおり頭に1回だけ★（同じ紙に2回は出さない）。 */
      var foot = ''
        + (last ? totalsBlock() : '')
        + (last
          ? footerBlock()
          /* ★同じ数字を2回 言わない★
             「このページの小計」は すぐ上の 明細の箱が すでに出している。
             ここで もう一度 出すと、同じ紙の同じ場所に同じ額が2つ並ぶ
             （2026-08-15 スクショで実際に ¥66,500 が2つ並んでいた）。
             ★ここは「続く」ことだけ言う。★ */
          : '<div class="cont"><div class="cont-n">次ページへ続く →</div></div>');
      /* ★1ページ ＝ A4の紙そのもの★（司さん 2026-08-16「中途半端に次のがのる」）
         見本＝代行請求 invoice-pdf.js:753 は ★doc.addPage([595.28, 841.89])★＝
         中身が少なくても ★紙の大きさは A4 固定★。足元（自社情報）は下端から測った位置に置く。
         うちは 中身なりの高さだったので、2枚目が ★1枚目の途中から★ 始まって見えた。
         ＝★上の中身は上から積み・足元は紙の下端に貼る★（表の2行で作る＝flex は使わない）。 */
      return '<div class="sheet">' + freeSealHtml() + '<table class="pg"><tbody>'
        + '<tr class="pg-b"><td>' + body + '</td></tr>'
        + '<tr class="pg-f"><td>' + foot + '</td></tr>'
        + '</tbody></table></div>';
    }).join('');

    var html = ''
      + '<!DOCTYPE html>\n<html lang="ja"><head><meta charset="UTF-8">'
      + '<meta name="viewport" content="width=device-width, initial-scale=1">'
      + '<title>' + esc(docTitle) + '</title>'
      + '<style>' + css(TH, !!sealFree(g)) + '</style></head><body>'
      + sheets
      + '</body></html>';

    return {
      html: jiWo(html), title: docTitle, templateId: inv.template_id || TEMPLATE_ID,
      cols: spec, colWidths: colW, pages: pages.length,
    };
  }

  /* ── 紙の見た目 ────────────────────────────────────────────
     ★文が入る所に flex/grid を使わない★（1文字ずつ縦に割れる事故を作らない）。
     ★枠で囲まない★（御請求金額・振込先・備考）＝うちの紙の作法。 */
  /* ★印を「紙のどこでも」置ける様にする為の 1点だけの違い★
     ・既定 … 社名の行を 基準にする（.from-name が position:relative）
     ・自由 … ★紙（.sheet）を 基準にする★＝社名の行を 基準にしない
     ＝どちらか一方だけが 基準になる（2つ在ると 印が 思った所へ行かない）。 */
  function css(t, free) {
    var TH = themeOf(t);
    var INK = TH.ink, SUB = TH.sub, LINE = TH.line, ACCENT = TH.accent;
    var rowsOnly = TH.rule !== 'all';
    var cellBorder = rowsOnly
      ? 'border:0;border-bottom:' + HAIR + ' solid ' + LINE + ';'
      : 'border:' + HAIR + ' solid ' + LINE + ';';
    return [
      '*{box-sizing:border-box;}',
      'html,body{margin:0;padding:0;background:#FFFFFF;color:' + INK + ';',
      /* ★字体は 紙に 1つ★（2026-12-24 司さん「印刷されるものと揃える」「もっと請求書らしいフォントに」）
         'Rk Kami'＝PDF が 測る時に 当てる 字（Noto Sans JP と 同じ形・同じ幅）／画面は Noto Sans JP（lib/kami-ji.js）。
         ★詰め（kerning・合字）は 使わない★＝幅が PDF と 同じ「1字ずつの 足し算」に なる。 */
      "font-family:'Rk Kami','Noto Sans JP','Hiragino Kaku Gothic ProN','Yu Gothic',sans-serif;",
      'font-kerning:none;font-variant-ligatures:none;font-feature-settings:"kern" 0,"palt" 0;',
      '-webkit-print-color-adjust:exact;print-color-adjust:exact;}',
      /* ★1ページ＝A4の紙そのもの★（中身が少なくても紙の大きさは変わらない）
         ＝2枚目が「1枚目の途中」から始まらない。見本＝代行請求 invoice-pdf.js（addPage([A4]）。 */
      '.sheet{position:relative;width:210mm;min-width:210mm;height:297mm;margin:0 auto;padding:10mm 10mm;',
      'position:relative;overflow:hidden;background:#FFFFFF;}',
      /* 上の中身は上から積み、足元は紙の下端に貼る（★表の2行で作る＝flex を使わない★） */
      '.pg{width:100%;height:100%;border-collapse:collapse;table-layout:fixed;}',
      '.pg>tbody>tr>td{padding:0;}',
      /* ★★足元を 紙の 下端に 貼るのを やめました★★（2026-09-10 司さん
           「なぜ ここが 余白 増えるんど」＝あて名の 余白と 行数を 詰めたのに、
             ★その分が そのまま 表と 足元の 間の 空白に 移っただけ★だった）
         ★前は★ 上の段が 残りの 高さを 全部 使い、足元を 下端に 貼っていた
           （2026-08-16・振込先を いつも 同じ高さに 出す為＝私が 決めた 事）。
         ★今は★ 上の段の 高さを 中身なりに して、足元を そのすぐ下へ 寄せる。
           ⇒ 明細が 少ない紙は ★下が 空く★（足元の 位置は 行数で 動く）。
         ★A4は 超えない★＝物理の 上限は 前と 同じ（測って 確かめた）。 */
      '.pg-b>td{vertical-align:top;height:1px;}',
      '.pg-f>td{vertical-align:top;height:auto;}',
      /* 画面で紙の切れ目が分かるように（印刷では出さない） */
      '.sheet + .sheet{border-top:' + HAIR + ' dashed ' + LINE + ';}',
      '@media print{.sheet{page-break-after:always;break-after:page;border-top:0;}',
      '.sheet:last-child{page-break-after:auto;break-after:auto;}}',

      /* ★日付・No. の塊は題名より上（実物と同じ並び）。題名を少し下げて場所を空ける★ */
      /* ★⑦ 頭を詰める★ 題名の上下を詰める（実測して行数に回す） */
      '.ttl{font-size:20pt;letter-spacing:' + TH.titleSpacing + ';text-align:center;color:' + INK + ';',
      'margin:6mm 0 5mm;font-weight:700;}',

      /* 日付・No.（右上）。★ラベルの後ろは全角スペース＝字間はそれで作る★ */
      '.meta{position:absolute;top:10mm;right:10mm;font-size:9pt;color:' + SUB + ';text-align:right;}',
      '.meta-l{display:block;white-space:nowrap;line-height:1.6;}',

      /* 宛名（左）／自社（右）。★表の2列＝幅が足りなくても文が縦に割れない★
         ★下線は引かない（うちの紙は引いていない）★ */
      '.party{width:100%;border-collapse:collapse;margin:0 0 4mm;table-layout:fixed;}',
      '.party td{vertical-align:top;padding:0;}',
      '.party-to{width:56%;min-width:80mm;}',
      /* ★自社の塊は 下寄せ★＝「ご請求金額」の下と そろう（司さん 2026-08-31）
         ・2段ぶん（rowspan=2）の高さを持ち、その ★下端★に 中身を置く
         ・繰越などで 金額の側が 伸びても ★下は いつも そろう★ */
      '.party-from{width:44%;min-width:60mm;text-align:right;}',
      /* ★下寄せは「.party td」より 強く書く★
         （.party td{vertical-align:top} の方が 強くて 効かなかった＝2026-08-31 実測） */
      '.party td.party-from{vertical-align:bottom;}',
      /* ★あて名の下〜「◯月分」の間の 余白は 元のまま★（司さん 2026-08-31
         「赤丸合わせろってゆうただけで 赤線の所の余白詰めろなんかゆうたか？ いらんことすんなや」）
         ＝表の中に入れた時に この15.3mmが 消えていた。★言われていない所は 変えない★。 */
      /* ★.party td{padding:0} の方が 強い★ので td を付けて 書く（2026-08-31 実測で 効かなかった） */
      '.party td.party-mid{vertical-align:top;padding-top:' + MID_PAD_MM + 'mm;}',
      /* ★中の最後の物の 下の余白を 0にする★＝箱の下端＝字の下端になり、
         右の自社と ★字どうしで そろう★（余白ぶんは 表の下の余白へ 移す） */
      '.party-mid > *:last-child{margin-bottom:0;}',
      '.to-subject{font-size:10.5pt;color:' + INK + ';display:block;line-height:1.5;margin-top:4px;}',
      '.to-name{font-size:14pt;font-weight:700;display:block;line-height:1.45;',
      'word-break:normal;overflow-wrap:break-word;}',
      '.to-sub{font-size:9.5pt;color:' + SUB + ';line-height:1.55;',
      'word-break:normal;overflow-wrap:break-word;}',
      '.from-name{font-size:11pt;font-weight:700;line-height:1.45;',
      'word-break:normal;overflow-wrap:break-word;}',
      '.from-sub{font-size:9pt;color:' + SUB + ';line-height:1.45;',
      'word-break:normal;overflow-wrap:break-word;}',
      /* ★角印は薄く重ねる（下の文字を隠し切らない）★
         大きさは会社が決める（10〜40mm・既定21mm）。文字の上に少しかかってよい。 */
      /* ★角印＝社名の右端に 重ねる★（ぶら下げない）。社名の行を 基準にする。 */
      (free ? '.from-name{}' : '.from-name{position:relative;}'),
      /* ★ほんの少し 透かす★（代行請求 invoice-pdf.js:775 と同じ opacity .95）
         ＝重なった字が 完全には 消えない（判子は 上に押す物だが 下の字も 読めるのが 実物） */
      /* ★場所（left/top/right）は 1つ1つの紙で 決める★＝ここには 書かない
         （会社ごとに 変えられる物を CSSに焼き付けない）
         ★既定★ … 社名の行の中で 右端に 重ねる（縦は 行の真ん中＝translateY で 半分 上げる）
         ★自由★ … 紙（.sheet）の左上からの mm＝行の真ん中に 合わせない（ずらさない） */
      '.seal{position:absolute;transform:translateY(-50%);opacity:.95;'
        + 'object-fit:contain;pointer-events:none;}',
      '.seal-free{transform:none;}',
      '.pageno{font-size:9.5pt;color:' + SUB + ';margin:0 0 2.4mm;}',
      '.lead-greet{margin:0 0 1.6mm;}',

      /* 挨拶。★block＋十分な幅＝1文字ずつ縦に割れない★ */
      /* ★「◯月分」と挨拶は ひと続きの文★＝間を空けない（司さん 2026-08-16）
         行を2つに分けた時に 両方へ下の余白（3mm）が付いて ★11px ずつ空いていた★。 */
      '.lead{margin:0 0 1mm;}',
      /* ★挨拶は小さく（毎月おなじ文）／「◯月分」は本文の大きさのまま★ */
      '.lead-p{font-size:9.5pt;color:' + INK + ';margin-right:4mm;}',
      '.lead-g{font-size:8.5pt;color:' + SUB + ';}',
      '.lead-l{display:block;width:100%;min-width:80mm;font-size:9.5pt;color:' + SUB + ';',
      'line-height:1.45;white-space:normal;word-break:normal;overflow-wrap:break-word;}',

      /* ★御請求金額＝枠なし。ラベル（小）＋金額（大）＋★金額の下だけ★に細い線★
         （司さん 2026-08-16「下線も金額の下までにしろ」）
         ★表で組む★＝ラベルと金額が離れても 線は金額の幅だけに付く。 */
      '.grand{margin:0 0 4mm;border-collapse:collapse;width:100%;table-layout:auto;}',
      /* ★ラベルと金額の間は td 側で決める★（.grand th,.grand td の一括指定の方が強いので、
         .grand-v だけに padding-left を書いても効かない＝2026-08-16 実測 0px だった） */
      '.grand th,.grand td{padding:0 0 1.5mm;vertical-align:baseline;white-space:nowrap;}',
      /* ★線は「ラベルの左端 → 金額の右端」まで1本★（司さん 2026-08-16）
         ★紙の幅いっぱいには引かない★（何に対する線か分からなくなる）／
         ★金額の下だけにもしない★（線が途中から始まって見える＝私の読み違い）。 */
      '.grand th.grand-l{font-size:12pt;font-weight:700;color:' + INK + ';text-align:left;width:1%;',
      'border-bottom:' + GRAND_SEN + ' solid ' + INK + ';}',
      '.grand td.grand-v{font-size:20pt;font-weight:700;color:' + TH.grandInk + ';',
      'padding:0 0 1.5mm 12mm;text-align:left;width:1%;',
      'border-bottom:' + GRAND_SEN + ' solid ' + INK + ';',
      "}",
      '.grand-x{width:98%;}',

      /* 表の上の小さなキャプション【…】 */
      '.cap{font-size:9pt;color:' + SUB + ';margin:0 0 2mm;',
      'white-space:normal;word-break:normal;overflow-wrap:break-word;}',

      /* 明細。★縦の罫は引かない・見出しは薄い地・表の下を1本で締める★ */
      /* ★② 線は「上」に統一★（司さん 2026-08-16）
         表そのものに下線を引くと、合計行だけ ★上にも下にも線★が付いて、
         締めの行（上線だけ）と作法が違って見える。★線の付け方は1か所★＝合計行の上線だけ。 */
      '.items{width:100%;table-layout:fixed;border-collapse:collapse;font-size:9.5pt;margin:0 0 4mm;}',
      /* ★見出しは切らずに折り返す★
         2カラムにして明細の幅が狭くなり、「数量」が ★「数…」と切れていた★（2026-08-15 実測）。
         ★列の名前は会社が決める＝長い名前も来る★ので、切るのではなく折り返して全部 見せる。 */
      '.items th{background:' + TH.headBg + ';color:' + TH.headInk + ';font-weight:700;font-size:8.5pt;',
      'border:0;padding:' + ROW_PAD + ';line-height:1.35;',
      'white-space:normal;word-break:normal;overflow-wrap:break-word;}',
      '.items td{' + cellBorder + 'padding:' + ROW_PAD + ';vertical-align:top;line-height:' + ROW_LH + ';height:' + ROW_H + ';}',
      '.items .c-left{text-align:left;}',
      '.items .c-center{text-align:center;}',
      '.items .c-right{text-align:right;white-space:nowrap;',
      "}",
      '.items .c-wrap{word-break:normal;overflow-wrap:break-word;}',
      '.items .c-nowrap{white-space:nowrap;}',
      /* ★消費税の 右に すきま★（2026-09-10 司さん「消費税を もう少し 金額側に 寄せて 間をもって」）
         ＝右寄せの 数字が 右へ 寄り切らない＝金額の 側に 寄る。 */
      '.items .c-gap-r,.items tfoot .r-sum td.c-gap-r{padding-right:5mm;}',
      (TH.kyuKao ? '' : ['.items', '.ded', '.sums', '.bsum', '.rates'].map(function (t) {
        return '.sheet ' + t + ' tr>:first-child:not(.c-empty){padding-left:' + HASHI_MM + 'mm;}'
          + '.sheet ' + t + ' tr>:last-child:last-child{padding-right:' + HASHI_MM + 'mm;}';
      }).join('') + '.sheet .bd .bd-h{padding-left:' + HASHI_MM + 'mm;}'
        + '.sheet .rates col.rc-k{width:27.8mm;}.sheet .rates col.rc-n{width:20.2mm;}.sheet .rates col.rc-n:last-child{width:22mm;}'
        /* 1千万円から 上は 決まった 幅に 入らない＝中身に 合わせる */
        + '.sheet .rates-f{table-layout:auto;}.sheet .rates-f col.rc-k,.sheet .rates-f col.rc-n,.sheet .rates-f col.rc-n:last-child{width:auto;}.sheet .rates-f th,.sheet .rates-f td{white-space:nowrap;}'
        /* 番号など 中央寄せの 列が 一番 左に 来た 時は 左の 線から */
        + '.sheet .items tr>.c-center:first-child,.sheet .items tr>[style*="align:center"]:first-child{text-align:left!important;}'
        + '.sheet .meta{right:' + (10 + HASHI_MM) + 'mm;}@media print{.sheet .meta{right:' + (12 + HASHI_MM) + 'mm;}}'
        + '.sheet .party td.party-to,.sheet .party td.party-mid,.sheet .st,.sheet .pageno,.sheet .rc-but,.sheet .rc-stamp,.sheet .rc-ack,.sheet .rc-way{padding-left:' + HASHI_MM + 'mm;box-sizing:border-box;}'
        /* 内側へ 寄せた 分は 反対側へ 伸ばす＝長い 名前の 折れを 増やさない */
        + '.sheet .from-box{margin-left:-' + HASHI_MM + 'mm;}.sheet .to-name,.sheet .to-sub,.sheet .to-subject{margin-right:-' + HASHI_MM + 'mm;}'
        + '.sheet .cont,.sheet .party td.party-from{padding-right:' + HASHI_MM + 'mm;}'
        + '.sheet .grand{margin-left:' + HASHI_MM + 'mm;width:calc(100% - ' + HASHI_MM + 'mm);}.sheet .party-mid .grand{margin-left:0;width:100%;}'),
      '.c-empty{text-align:center;color:' + SUB + ';padding:6mm 2mm;}',

      /* ★足元＝左に振込先／右に合計（表の2列＝文が縦に割れない）★ */
      /* ★2カラム（左＝①明細／右＝②控除＋③締め）★
         ★表で組む★（flex だと文が1文字ずつ縦に割れる）。上ぞろえ＝締めの位置が動かない。 */
      '.cols2{width:100%;border-collapse:collapse;table-layout:fixed;margin:0 0 4mm;}',
      '.cols2>tbody>tr>td{vertical-align:top;padding:0;}',
      '.c2-l{width:70%;padding-right:4mm;}',
      '.c2-r{width:30%;}',

      /* ★空の枠★ 罫線は残す（★白黒コピーでも見える濃さ★＝色ではなく濃さで作る） */
      '.r-blank td,.r-blank th{color:transparent;}',
      '.c-blank{background:transparent;}',

      /* ★ブロック（給料明細と同じ作法）★
         見出しの下に線 → 中身（足りない行は高さの決まった空行）→ ★このブロックの合計★（上に線）
         ★左右の行の高さを同じにする★＝同じ番号の行の上端が同じ位置に来る。 */
      '.blk{margin:0 0 4mm;}',
      /* ★詰めすぎない★（2026-09-10 司さん「詰めすぎ」）
         ＝足元を 下端に 貼るのを やめた分、★明細の 表と 締めが くっつきすぎた★。
         ★ここで 一息 入れる★（表の 下＝締めの 上）。
         前は 明細の 行数で 空白が 動いていた（多い時 270px・少ない時 0）。 */
      '.blk-items{margin-bottom:10mm;}',
      /* 箱の名前（控除）＝読ませる字なので ★薄い黒★（罫の色で書くと消えかける） */
      '.st{font-size:9.5pt;font-weight:700;color:' + INK + ';letter-spacing:.16em;',
      'padding:0 0 1.6mm;border-bottom:' + HAIR + ' solid ' + LINE + ';margin:0 0 0;}',
      /* ★② 表の中の合計行★（列の真下に来る＝上の行と縦に重なる）
         給料明細の「支給合計」と同じ役目だが、★列がある表では 表の中に置く★。 */
      /* ★見出しの地色を引き継がない★（th なので .items th の薄い地が乗って、
         合計行の左半分だけ塗られて見えた＝2026-08-15 スクショで発見） */
      '.items tfoot .r-sum th,.items tfoot .r-sum td{background:transparent;border-top:' + RULE_SUM + ' solid ' + LINE + ';',
      'border-bottom:0;padding:' + ROW_PAD + ';line-height:' + ROW_LH + ';font-weight:700;color:' + INK + ';}',
      '.items tfoot .r-sum td{' + "}",
      '.c-sumlabel{text-align:left;white-space:nowrap;}',
      '.bsum{width:100%;border-collapse:collapse;font-size:9.5pt;margin:0;}',
      '.bsum th{text-align:left;font-weight:700;color:' + INK + ';border:0;border-top:' + RULE_SUM + ' solid ' + LINE + ';',
      'padding:1.8mm ' + EDGE + ';white-space:nowrap;}',
      '.bsum td{text-align:right;font-weight:700;color:' + INK + ';border:0;border-top:' + RULE_SUM + ' solid ' + LINE + ';',
      'padding:1.8mm ' + EDGE + ';white-space:nowrap;' + "}",

      /* ★② 差し引く（控除）★ ★行の高さは明細と同じ★（左右の罫線をそろえる） */
      '.ded{width:100%;border-collapse:collapse;font-size:9.5pt;table-layout:fixed;}',
      '.ded th{text-align:left;font-weight:400;color:' + INK + ';' + cellBorder + 'padding:' + ROW_PAD + ';',
      'height:' + ROW_H + ';line-height:' + ROW_LH + ';',
      'white-space:normal;word-break:normal;overflow-wrap:break-word;}',
      '.ded td{text-align:right;white-space:nowrap;' + cellBorder + 'padding:' + ROW_PAD + ';',
      'height:' + ROW_H + ';line-height:' + ROW_LH + ';',
      "}",
      /* 右の見出しの行＝左の明細の見出しと同じ高さ・同じ見た目 */
      '.ded-hd th,.ded-hd td{background:' + TH.headBg + ';color:' + TH.headInk + ';font-weight:700;',
      'font-size:8.5pt;border:0;padding:' + ROW_PAD + ';line-height:1.35;height:auto;}',
      '.ded-hd td{text-align:right;font-family:inherit;}',
      '.ded .r-blank th,.ded .r-blank td{color:transparent;}',
      /* ★線を 2本 重ねない★＝控除の表の 最後の行の 下罫を 止める
         （すぐ下の .bsum が 自分で 上罫を 引く。重なると そこだけ 濃くなる）。 */
      '.ded tbody tr:last-child th,.ded tbody tr:last-child td{border-bottom:0;}',
      /* ★3つ目の 塊の 帯★（2026-09-08 司さん「項目とか内容みたいに 緑の枠つくれよ」）
         ★.ded-hd と 1文字も 違わない★＝新しい 見た目を 作らない。
         別の 名前に するのは ★.sums th の 字の色が 後から 上書きして しまう★為
         （どちらも 詳細度が 同じで、後に 書いた .sums th が 勝つ）。 */
      /* ★.sums th より 強く 書く★（2026-09-08 絵を 見て 分かった）
         同じ 強さ（0,1,1）だと ★後に 書いてある .sums th の 薄い字が 勝つ★＝
         ③の 帯だけ 字が 薄く 見えた（①②は 濃い黒）。
         ⇒ .sums を 前に 足して 強さを 上げる（値は .ded-hd と 同じまま）。 */
      /* ★締めの 見出しの 地★＝様式が 別に 決めていれば そちら（TH.sumsBg）。
         2026-09-09 司さん「なんで②だけ 下の合計金額のタブに 背景いれて 合わせてないんど」
         ＝地を 使わない 様式（elegant）では ★ここだけ 帯が 抜けて 見えた★。 */
      '.sums .sums-hd th,.sums .sums-hd td{background:' + (TH.sumsBg || TH.headBg) + ';color:' + TH.headInk + ';font-weight:700;',
      'font-size:8.5pt;border:0;padding:' + ROW_PAD + ';line-height:1.35;height:auto;}',
      '.sums .sums-hd td{text-align:right;font-family:inherit;}',

      /* ★内訳は 右端に 固定★（司さん 2026-10-12「振込先なかったらかってに左端に移動するし右端に固定してけや」）
         前は table-layout:auto＋右の 欄 width:1%＝WebKit（iPhone）は 左の 欄が 空だと 右の 欄を 紙の 幅いっぱいに 広げ、表が その 左端へ 寄った
         （振込先 無し＝表の 右端 421px／有り 880px・Chromium は 寄らない・測った）。しかも 有りの 時は 合計の 右端（859px）より 21px はみ出して いた。
         ⇒ 幅の 決まった 表に して 右の 欄の 幅を 決め、中の 内訳を 右寄せ＝振込先が 有っても 無くても 合計の 右端に そろう */
      '.foot{width:100%;border-collapse:collapse;table-layout:fixed;margin:0;}',
      '.foot td{vertical-align:top;padding:0;}',
      /* ★長い銀行名でも1行に収まる幅を左に回す★（司さん 2026-08-16）
         幅を % で固定すると ★長い銀行名が途中で折り返す★。
         ＝★（内訳）は中身なりの幅だけ取り、残りは全部 振込先に回す★（table-layout:auto）。
         紙の中身幅 718px のうち（内訳）は約200px＝★振込先に約500px★使える
         （「三菱UFJ銀行　丸の内中央支店　当座　1234567」で 224px＝倍以上の余裕）。
         ★2026-10-13 ここは 変わった★＝（内訳）は 74mm 固定（上の .foot の 覚書）・左は 残りの 438px。
         長い 銀行名は 欄を 広げず 地の 字を 縮める（bankChijimi）。
         ★padding-right:5mm は 効いて いない★（.foot td{padding:0} が 勝つ・taiketsu 10-13 測った）＝左右の 間は .bd の 左 4mm だけ。 */
      '.foot-l{width:auto;padding-right:5mm;}',
      '.foot-r{width:74mm;white-space:nowrap;}',
      '.foot-r .bd{width:100%;}',   /* ★外枠は 右の 欄 いっぱい★（border-box＝70mm に すると 中の 表が 余白の 分 はみ出した） */

      /* ★小計/消費税/合計＝右下・枠なし・合計の上に線★ */
      '.sums{border-collapse:collapse;font-size:9.5pt;width:100%;margin:0 0 4mm;}',
      '.sums th{text-align:left;color:' + SUB + ';font-weight:400;border:0;',
      'padding:1.4mm ' + EDGE + ';white-space:nowrap;}',
      '.sums td{text-align:right;border:0;padding:1.4mm ' + EDGE + ';white-space:nowrap;',
      "}",
      /* ★紙の中で一番 大きい金額は 頭の「ご請求金額」1つだけ★（給料明細の差引支給額と同じ）。
         締めの中は ★全部 小さく★＝どれを振り込むのか迷わせない。 */
      '.sums-g th{border-top:' + HAIR + ' solid ' + LINE + ';font-size:12pt;font-weight:700;color:' + INK + ';}',
      '.sums-g td{border-top:' + HAIR + ' solid ' + LINE + ';font-size:14pt;font-weight:700;color:' + TH.grandInk + ';}',
      /* ★途中の「合計」は途中★＝細い線だけ。ここを太くすると
         「合計＝太字／請求額＝細字」になり、★払う額の方が弱く見える★
         （2026-08-15 実物のスクショで見つけた。給料明細も最後の行が主役）。 */
      '.sums-mid th,.sums-mid td{border-top:' + RULE_SUM + ' solid ' + LINE + ';color:' + INK + ';}',
      /* 締めの中の枝（本文より少し小さく・罫は引かない） */
      '.sums-sub th,.sums-sub td{color:' + SUB + ';font-size:9pt;}',
      /* ★締めの最後の1行＝実際に払う額★ 大きさは変えず、線と太さで一番 強くする。 */
      '.sums-net th,.sums-net td{border-top:' + RULE_SUM + ' solid ' + LINE + ';font-weight:700;color:' + INK + ';}',
      '.sums-net td{color:' + TH.grandInk + ';}',

      /* （内訳）★枠で囲まない★ */
      /* ★（内訳）の周りにも余白★（右下にぴったり詰めない） */
      '.bd{margin:0 0 5mm;padding-left:4mm;}',
      '.bd-h{font-size:8.5pt;color:' + SUB + ';margin:0 0 1mm;padding-left:' + EDGE + ';}',
      /* ★出す時は 締めと同じ大きさで読ませる★（前は 9pt で右下に押し込んで小さかった） */
      /* ★（内訳）も 明細の表と同じ寸法で読ませる★（司さん 2026-08-16
         「ごちゃごちゃ小さくて見にくい／行がずれる／余白を取れ」）
         ・字 … 9pt → ★9.5pt（明細と同じ）★
         ・行の高さ・左右の余白 … ★明細と同じ（ROW_H / ROW_PAD）★
         ・★列の幅を決める（fixed）★＝見出しと本文が必ず同じ幅＝ずれて見えない
           （auto だと 見出しの字と中身の数字で列の取り合いになり、毎回 幅が動く） */
      /* ★幅は実寸で決める★（％にすると 親のマスが中身なりなので 50px まで潰れた＝2026-08-16 実測）
         ＝（内訳）は必ず ★70mm★ 取り、残りは全部 振込先に回る（長い銀行名も1行に収まる）。 */
      '.rates{border-collapse:collapse;font-size:9.5pt;width:70mm;table-layout:fixed;}',
      '.rates col.rc-k{width:26mm;}',
      '.rates col.rc-n{width:22mm;}',
      /* ★紙の中の表は 3つとも同じ作法★（司さん 2026-08-16「行がずれとる」の正体）
         明細・控除は「見出し＝薄い地・罫なし／本文＝下罫線」なのに、
         ★（内訳）だけ「見出しも本文と同じ下罫線」★で、見出し行だけ作りが違って見えていた。
         ＝★（内訳）の見出しも 明細の見出しと同じにする★（薄い地・罫なし・8.5pt）。
         ★同じ padding を使う★＝右端の位置が1か所で決まる（別々に書くとまたずれる） */
      '.rates thead th{background:' + TH.headBg + ';color:' + TH.headInk + ';font-weight:700;',
      'font-size:8.5pt;border:0;padding:' + ROW_PAD + ';line-height:1.35;white-space:nowrap;}',
      '.rates th{color:' + SUB + ';border:0;border-bottom:' + HAIR + ' solid ' + LINE + ';',
      'padding:' + ROW_PAD + ';height:' + ROW_H + ';line-height:' + ROW_LH + ';',
      'white-space:nowrap;font-weight:400;}',
      '.rates .rt-l{text-align:left;}',
      '.rates .rt-r{text-align:right;}',
      '.rates td{border:0;border-bottom:' + HAIR + ' solid ' + LINE + ';padding:' + ROW_PAD + ';',
      'height:' + ROW_H + ';line-height:' + ROW_LH + ';text-align:right;',
      "white-space:nowrap;}",
      /* ★中身の1列目も 見出しと同じ左そろえ★
         th は既定が中央寄せなので、指定を忘れると
         ★「区分」の下の「10% 対象」だけ 27.9px 右にずれる★（2026-08-16 実測・司さんの指摘⑦）。 */
      '.rates tbody th{color:' + INK + ';text-align:left;}',
      '.r-none{text-align:center;color:' + SUB + ';}',

      /* 振込先・備考。★箱で囲まない★（文の幅だけは確保する） */
      '.note{margin:0 0 3mm;}',
      /* ★⑧ 振込先＝客が一番 使う所★ 枠で囲って薄く塗る。
         ★色は うちの緑1色・薄く★／★枠は白黒コピーでも残る濃さ★（色ではなく濃さで作る）。 */
      /* ★塗りは字の幅に合わせる★（司さん 2026-08-16「余白がありすぎ」）
         前は 左の欄いっぱい（幅58%）に広げていたので、
         ★字の右に大きな空きがある箱★になっていた（実測 2026-08-16：右に 150px 以上の空き）。
         ＝★中身なりの幅（inline-block）★。長い名義は 左の欄の幅までで折り返す。 */
      /* ★塗った箱は 字の周りに余白を取る★（司さん 2026-08-16「余白が無いと逆に見にくい」）
         ★幅は中身なり（display:table）★＝字の右に大きな空きは作らない。
         ★border-collapse は継承する★＝足元の表（collapse）の中に display:table を置くと
         ★padding が丸ごと無視される★（実測 2026-08-16：枠と字の間が 1px しか無かった）。
         ＝separate に戻してから余白を付ける。 */
      /* ★備考の 箱は 振込先と 同じ 見た目★（2026-09-10）＝新しい 顔を 作らない。 */
      '.note-bank,.note-memo{display:table;border-collapse:separate;border:' + HAIR + ' solid ' + LINE + ';',
      'background:' + TH.headBg + ';border-radius:1.5mm;padding:2.4mm ' + (TH.kyuKao ? 4 : HASHI_MM) + 'mm' + ';margin:0 0 2.4mm;' + (TH.kyuKao ? '' : 'border-spacing:0 2px;') + '}',
      '.note-bank .note-h,.note-memo .note-h{margin-bottom:1.6mm;}',
      /* ★空の 備考の枠★＝手で 書き足せる 広さ（2行ぶん） */
      '.note-mb{min-height:40px;}',

      /* 箱の中の字は 中身なりの幅（★最低幅は残す＝1文字ずつ縦に割れない★）
         ※ .note-b とは別のクラスにしている＝「.note-b の決まり」を検査する所と混ざらないため */
      /* ★振込先の 箱は 口座の 数なりの 高さ★（2026-09-08 司さん
         「振込先の数に合わせて 背景の枠の高さを 自動で調整するべきでは？」）
         ★前は min-height:83px 固定★＝口座1つでも 2つでも 同じ高さで
           ★口座1つの 紙は 下が 無駄に 空いていた★（実測 中身83px／3口座で ようやく 103px）。
         ★元の 理由（2026-08-16）★は「名義が 長い会社と 短い会社で 足元の 高さが 変わると
           載る行数も 変わる」。⇒ ★行数の 側で 面倒を 見る★（maxRowsOf の bankRows）ので
           箱の 高さは 中身なりで よい。★1行ぶんだけ 最低を 残す★（1文字ずつ 縦に割れない為）。 */
      /* ★振込先だけ 字を 小さく★（2026-09-10・上の bankLines と 対）
         ＝1行に 収める為。★口座番号（.bank-no 13pt）は 触らない★＝いちばん 読み間違えたく ない所。
         ★実測★ いちばん長い 例で 441px なので 箱の 最大を 450px まで 許す。 */
      /* ★1口座＝1行★（2026-09-10 司さん「字を 少し 小さくしても 1行で 収めれないか」
           →「収まるなら ★口座番号は 目立つように★」）
         ★折り返させない★＝white-space:nowrap（親の .note-b は normal なので ここで 上書き）。
         ★字は 8pt／口座番号は 13pt のまま★＝いちばん 読み間違えたく ない所は 触らない。
         ★実測（左の列に 使える 幅＝約429px）★ 世の中の 長い 例で 8pt+13pt … 441px＝★3px 足りない★
           ⇒ 本文 7.5pt で 419px＝収まる。口座番号は 13pt のまま。 */
      /* ★.note-b より 後に 書かれても 勝つように 2つ重ねる★
         （同じ 詳しさだと ★後に 書いた .note-b が 勝つ★＝
           2026-09-08 に 締めの 帯の 字が 薄いままだったのと 同じ 穴）。 */
      /* ★箱の 幅は いつも 同じ★（2026-09-10 司さん
           「考えれる 長い 振込先も 1行で 入れる 幅に ★背景のボックスを デフォルトに しとけ★」）
         ★前は 中身なり★＝短い 口座だと 箱が 小さく、会社ごとに 顔が 変わっていた。
         ★実測（2026-09-10）★ 世の中で いちばん長い 部類
           「青森県信用組合 十和田支店 普通 1234567 カ）トウホクソウゴウケンセツコウギョウ」
           … 本文 7.5pt・口座番号 13pt で ★418px★
           使える 幅 … 罫線ありの 紙 455px／控除の 紙 556px
         ⇒ ★112mm（≒423px）★を 最低の 幅に する（418px＋少しの 余裕）。
         ★長い 時は そのまま 伸びる★（width:auto）＝切れない。 */
      /* ★2026-10-13 箱は 左の 欄いっぱい（どの 会社でも 同じ 幅＝09-10 の「背景の箱を 既定の 幅に」は そのまま）★
         前の 112mm は 欄（438px）より 広く、右に 固定した（内訳）に 21px 重なった（絵で 確かめた）。
         ★長い 1口座は 地の 字を 縮めて 1行に 収める★＝bankChijimi（口座番号の 13pt は 触らない）。 */
      '.foot-l .note-bank{width:100%;box-sizing:border-box;}',
      '.note-b.note-bb{width:auto;min-width:0;min-height:24px;font-size:7.5pt;white-space:nowrap;}',

      '.note-bank .note-h{color:' + TH.headInk + ';font-weight:700;}',
      /* 口座番号（続いた数字）だけ 大きく等幅＝読み間違いを減らす */
      /* 名義は次の行（★毎回おなじ形★＝中途半端な所で折れない） */
      '.bank-nm{display:inline-block;margin-top:.6mm;}',
      '.bank-no{font-size:13pt;font-weight:700;letter-spacing:.06em;',
      "}",
      '.note-h{font-size:8.5pt;color:' + SUB + ';margin-bottom:.8mm;}',
      '.note-b{display:block;width:100%;min-width:60mm;font-size:9.5pt;line-height:1.9;',
      'white-space:normal;word-break:normal;overflow-wrap:break-word;}',

      /* 次の紙へ送る時 */
      '.cont{margin:0 0 4mm;text-align:right;}',
      '.cont-l{display:block;font-size:9.5pt;color:' + SUB + ';white-space:nowrap;}',
      '.cont-v{margin-left:6mm;color:' + INK + ";}",
      '.cont-n{display:block;font-size:10pt;color:' + INK + ';margin-top:1.5mm;white-space:nowrap;}',

      /* ── 領収書だけの物 ──────────────────────────────────
         ★文が入る所に flex を使わない★（1文字ずつ縦に割れる事故を作らない）＝
         但し書きは「ラベル＋本文」を ★inline で並べ、本文は折り返せる★ 形にする。 */
      '.rc-but{margin:0 0 4mm;font-size:11pt;line-height:1.9;',
      'white-space:normal;word-break:normal;overflow-wrap:break-word;}',
      '.rc-but-l{color:' + SUB + ';white-space:nowrap;}',
      '.rc-but-b{border-bottom:' + HAIR + ' solid ' + LINE + ';padding:0 1mm .6mm;}',
      '.rc-ack{margin:0 0 6mm;font-size:11pt;color:' + INK + ';}',
      '.rc-sums{margin:0 0 4mm;}',
      '.rc-way{margin:0 0 3mm;font-size:9.5pt;color:' + SUB + ';}',
      '.rc-stamp{display:block;width:100%;min-width:60mm;margin:6mm 0 0;font-size:8.5pt;color:' + SUB + ';',
      'line-height:1.9;white-space:normal;word-break:normal;overflow-wrap:break-word;}',

      '@page{size:A4;margin:0;}',
      '@media print{.sheet{width:210mm;min-width:210mm;padding:14mm 12mm;}}',
    ].join('');
  }

  return {
    build: build, css: css, esc: esc, yen: yen, comma: comma, noDasu: noDasu, labelsOf: labelsOf,
    dateStr: dateStr, jpDate: jpDate, honorOf: honorOf, taxLabel: taxLabel,
    paginate: paginate, sealMm: sealMm, sealStyle: sealStyle, sealOverflowMm: sealOverflowMm,
    TEMPLATE_ID: TEMPLATE_ID,
    MID_PAD_MM: MID_PAD_MM,
    /* ★振込先の分け方は紙も Excel も同じ物を呼ぶ★ */
    bankLines: bankLines, bankKumi: bankKumi, bankRowsOf: bankRowsOf, banksFor: banksFor, BANK_ROWS_FREE: BANK_ROWS_FREE,
    ROWS_FIRST: ROWS_FIRST, ROWS_REST: ROWS_REST,
    /* ★画面が「2枚になります」を出すために呼ぶ（自前で数えない）★ */
    showDeductOf: showDeductOf, frameRowsOf: frameRowsOf, pagesOf: pagesOf,
    maxRowsOf: maxRowsOf, rateRowsOf: rateRowsOf, planPages: planPages, planOf: planOf, MID_ROWS: MID_ROWS,
    PAPER_ROWS: PAPER_ROWS, PAPER_ROWS_DED: PAPER_ROWS_DED, DEDUCT_ROWS: DEDUCT_ROWS,
  };
});
