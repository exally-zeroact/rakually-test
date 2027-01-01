// ui-smoke.mjs — ★②UI 全ボタン検証(永久テスト)★
//  本物の index.html + js/app.js を jsdom に読み込み、全タブ/全セグメント/全ボタン(＋/×/▲▼/詳細/確定 等)を
//  実際にクリックして「JS例外0・各画面が中身を描画」を保証する。手作業UI検証(2026-07-16)を回帰自動化。
//  ★破壊/DL/印刷/公開系(印刷・Excel・全銀・Web公開・従業員全削除)はデナイリストで除外(ダイアログ/DL/データ作成回避)。
//  この"全ボタンをクリックして例外0"の形は全アプリ共通の②ハーネス=各アプリはセレクタを差し替えて再利用する。
//  依存: jsdom。使い方: node tests/ui-smoke.mjs (jsdom未導入なら SKIP=exit0)。CIに組込。
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
let JSDOM; try { ({ JSDOM } = await import('jsdom')); }
catch { console.log('★jsdomが入っていません。この検証は飛ばせません（SKIPを緑と呼ばない）。npm install してください。'); process.exit(1); }

let pass = 0, fail = 0;
function T(name, fn) { try { fn(); pass++; console.log('  ✓ ' + name); } catch (e) { fail++; console.log('  ✗ ' + name + ' — ' + (e && e.message)); } }
async function TM(name, fn) { try { await fn(); pass++; console.log('  ✓ ' + name); } catch (e) { fail++; console.log('  ✗ ' + name + ' — ' + (e && e.message)); } }
function ok(c, m) { if (!c) throw new Error(m || 'expected truthy'); }

let html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const srcs = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map(m => m[1].replace(/\?.*$/, '')).filter(s => !/^https?:/.test(s) && !/supabase|supa-config|auth/.test(s));
const dom = new JSDOM(html.replace(/<script[\s\S]*?<\/script>/g, ''), { runScripts: 'dangerously', url: 'http://localhost/', pretendToBeVisual: true });
const win = dom.window, doc = win.document;
win.fetch = () => Promise.reject(new Error('no net'));
const errs = [];
win.addEventListener('error', e => errs.push('window.error: ' + (e.message || e)));
win.print = () => {}; // 印刷ダイアログ無効化(万一押されても安全)
for (const src of srcs) { const el = doc.createElement('script'); el.textContent = fs.readFileSync(path.join(ROOT, src), 'utf8'); doc.body.appendChild(el); }
const A = win.__PAYSLIP_TEST; ok(A, '__PAYSLIP_TEST 露出(init成功)');

// サンプルデータ(2名)を入れて画面に中身を持たせる
A.state.company.name = '株式会社テスト';
A.state.employees = [A.defEmp('山田 太郎'), A.defEmp('佐藤 花子')];
A.state.employees[0].base = '300000'; A.state.employees[1].payType = '時給'; A.state.employees[1].hourly = '1500';
A.state.month = '2026-06';

/* ★★押さない 物の 名簿（＝この 試験の 免除）★★（2026-09-18 に 正規表現 1本から 変えた）
   ★前★ … `const DENY = /b-print|b-xlsx|データ|…/i` ＝★1本の 字★
     ⇒ ★何本 外して いるか 数えられない★／★1つ 足しても 差分でしか 見えない★
     ⇒ ★訳が 1つも 書いて いない★＝「なぜ 押さないか」が 誰にも 分からない
   ★今★ … ★1行 1件・訳つき・本数を 決め打ち★（★黙って 増えない★）
     ＝ souko-mon.test.mjs／_souko-kazoeru.mjs（YUBI_MENJO）と ★同じ 形★。
   ★中身は 1つも 変えて いない★＝★同じ 物を 外し 続ける★（回帰を 入れない）。 */
const OSANAI_JI = [
  { ji: 'b-print',    naze: '印刷ダイアログが 開く（人の 手が 要る／止まる）' },
  { ji: 'b-xlsx',     naze: 'Excel を 書き出す（jsdom では 落ちる／ファイルが 出る）' },
  { ji: 'データ',      naze: 'データの 出し入れ（倉庫・ファイルに 触る）' },
  { ji: '全銀',        naze: '全銀ファイルを 書き出す（振込の 実物）' },
  { ji: 'Excel',      naze: 'Excel を 書き出す' },
  { ji: '印刷',        naze: '印刷ダイアログが 開く' },
  { ji: '公開',        naze: '★従業員の Web明細に 公開される★（客に 出る）' },
  { ji: 'webpub',     naze: '★Web明細の 公開★（同上・印の 側）' },
  { ji: '従業員を削除', naze: '★人が 消える★（戻せない）' },
  { ji: 'この従業員',   naze: '★人が 消える★（確認の 言い回し）' },
];
const OSANAI_SHIRUSHI = [
  { na: 'data-csvimport', naze: '★CSV を 取り込む＝中身が 書き換わる★'
    + '（2026-09-18 … 前は 字「csvimport」で 外して いたが ★実物は 印 `data-csvimport` で id も 字も 持たない★'
    + '＝★1個 在るのに 押されて いた★＝★守って いる つもりで 守れて いなかった★）' },
  { na: 'data-link',    naze: '外へ 出る リンク（★Web明細の リンクを 写す ボタン★＝app.js:5901）'
    + '／★実物は 在るが この 試験は まだ 届いて いない★＝★届いた 日に 効く★ので 残す' },
  { na: 'class m-del-emp/del-emp', naze: '★人が 消える★（札の 削除ボタン）' },
];
const OSANAI_HONSU = 10, OSANAI_SHIRUSHI_HONSU = 3;   /* ★超えたら 赤★ */
/* ★★外した 2本（`dl-`／`data-webpub`／`data-del-emp`）★★（2026-09-18 実測で 外した）
     `dl-`        … ★`datalist` の id★（app.js:229/234）＝★ボタンでは ない★／5画面・札を 開いた 状態で ★0個★
     `data-webpub`… ★アプリ全体に 0件★（実物は `#b-webpub`＝字「公開」で 当たって いる）
     `data-del-emp`… ★アプリ全体に 0件★（実物は `class="m-del-emp"`＝下の 印で 当たって いる）
   ⇒ ★当てずっぽうで 書いた 名前の 免除★＝★守って いる つもりで 何も 守って いない★
   ⇒ ★外して 同じ 結果が 出るかを 測ってから 外した★（[[feedback_menjo_no_wake_wa_hazushite_hakaru_made_mitate]]） */
/* ★どの 免除が 何回 効いたか★＝★使われて いない 免除★を 見つける為（黙って 残さない） */
const OSANAI_KAZU = {};
function atatta(k) { OSANAI_KAZU[k] = (OSANAI_KAZU[k] || 0) + 1; return true; }

function denied(el) {
  const t = (el.textContent || '').slice(0, 30);
  const id = el.id || '';
  for (const m of OSANAI_JI) {
    const j = m.ji.toLowerCase();
    if (id.toLowerCase().indexOf(j) >= 0 || t.toLowerCase().indexOf(j) >= 0) return atatta(m.ji);
  }
  if (el.hasAttribute('data-csvimport')) return atatta('data-csvimport');
  if (el.getAttribute('data-link')) return atatta('data-link');
  if (el.className && /m-del-emp|del-emp/.test(el.className)) return atatta('class m-del-emp/del-emp');
  return false;
}

console.log('\n[ui-smoke] 全ボタンUI検証(jsdom)');

/* ★★押す前に 札（従業員カード）を 開く★★（2026-09-18 に 足した）
   ★何が 分かったか★
     押す段（下の『全タブ→全ボタン』）は ★札が 畳まれた ままの DOM★を 数えて いた。
     札を 開く 字は ★ずっと 後ろ（別の 段）★に しか 無かった。
     ⇒ ★畳んだ 中の ボタンは そもそも DOM に 居ない★＝★押しても いないし 免除も 効かない★
     ⇒ 免除 16本の うち ★1回も 効かない 物が 9本★（うち ★削除まわり 3本★）
        ＝★『免除が 守って いる』のでは なく『届いて いない』★
     ⇒ 今日 追いかけた 欠陥は ★全部 削除の 周り★（鍵が 残る／紙が 道連れ／確定が 巻き込まれる）
        ＝★一番 危ない 所に 試験が 届いて いなかった★
   ★これを 入れると 押す 数が 変わります★＝★前の「押した 60／外した 6」は ★意味を 失います★★。 */
A.state.open = A.state.open || {};
let fudaAketa = 0;
A.state.employees.forEach(function (e) {
  A.state.open[e.id] = true;            // 札
  A.state.open['D' + e.id] = true;      // 詳細設定（削除ボタンは この 中）
  fudaAketa++;
});
/* ★分母つきで 出す★＝★「2枚」だけでは 全部か 一部か 決められない★（指示役1 2026-09-18） */
console.log('  ★札を 開いた … ' + fudaAketa + '枚／' + A.state.employees.length + '枚★'
  + '（前は 0枚＝畳んだ ままで 数えて いた／★この紙は 倉庫では なく 自分で 置いた 見本の 人を 使う★）');
T('★札は 全部 開いた（分母つき・開き残しが 無い）', function () {
  ok(fudaAketa === A.state.employees.length,
    '★開いた ' + fudaAketa + '枚／居る ' + A.state.employees.length + '枚★＝★開き残しが 在る＝まだ 届いて いない★');
});

/* ★★先に「免除が 効く」事を 1回 確かめる★★
   ★訳★＝札が 開くと ★削除の ボタンが 初めて DOM に 出る★。
     ★そこで 免除が 効かなければ ★本当に 押して しまう★★（人が 消える）。
   ⇒ ★全部を 押す 前に ここで 止める★。 */
T('★押す前の 門＝削除の ボタンが 出て いて、しかも 押さない 側に 入る', function () {
  const q = s => doc.querySelector(s), qa = s => [...doc.querySelectorAll(s)];
  q('.bn[data-scr="scr-settings"]').click();
  const seg = q('#set-seg .seg-b[data-set="emp"]'); if (seg) seg.click();
  const del = qa('#scr-settings button').filter(function (b) {
    return /m-del-emp|del-emp/.test(b.className || '') || /従業員を削除|この従業員/.test(b.textContent || '');
  });
  ok(del.length > 0, '★札を 開いても 削除の ボタンが 出て こない★＝開け方が 効いて いない');
  const nogare = del.filter(function (b) { return denied(b); });
  ok(nogare.length === del.length,
    '★削除の ボタンが 押される側に 居る★＝' + nogare.length + '/' + del.length
    + '＝★このまま 全部 押したら 人が 消えます★');
  console.log('     削除の ボタン ' + del.length + '個 … ★全部 押さない側★');
});

/* ★★危ない 印を 持つ ボタンは 全部 押さない側に 居る★★（2026-09-18 に 足した）
   ★訳★＝★守りを 外しても 赤に ならなかった★（実測）＝★黙って 押されるだけ★
     `data-csvimport` の 守りを 外して 走らせたら ★押した 65 → 66 に 増えて、それでも 47 passed★。
     ⇒ ★「押さない はず」が 破れた 事を 誰も 言わない★＝★守って いる つもり★の 出来上がり。
   ⇒ ★印を 名指しで 並べ、1個ずつ「押さない側か」を 見る★＝★外した 日に 赤に なる★。 */
const ABUNAI_SHIRUSHI = ['data-csvimport', 'data-link', 'data-webpub', 'data-del-emp'];
T('★危ない 印を 持つ ボタンは 全部 押さない側に 居る（守りを 外したら 赤）', function () {
  const qa = s => [...doc.querySelectorAll(s)];
  let mita = 0, more = 0;
  const dame = [];
  /* ★SCREENS は この 下で 作る★ので ここでは ★画面の 札を その場で 読む★（同じ 物・名前を 手で 並べない） */
  const gamen = qa('.bn[data-scr]').map(b => b.getAttribute('data-scr'));
  for (const scr of gamen) {
    const tab = doc.querySelector('.bn[data-scr="' + scr + '"]'); if (tab) tab.click();
    for (const b of qa('#' + scr + ' button')) {
      for (const sh of ABUNAI_SHIRUSHI) {
        if (!b.hasAttribute(sh)) continue;
        mita++;
        if (!denied(b)) dame.push(scr + ' ' + sh + ' 「' + (b.textContent || '').slice(0, 12) + '」');
      }
    }
    more++;
  }
  console.log('     危ない 印の ボタン … ★' + mita + '個★（見た 画面 ' + more + 'つ）'
    + (mita ? '' : '（★0個＝この回は 何も 守って いない★）'));
  ok(dame.length === 0, '★押される側に 居る★ … ' + dame.join(' / '));
});

// ── 各画面を開いて、その画面の全ボタンをクリック(例外0) ──
/* ★★画面は 5つ（4つでは 足りなかった）★★（2026-09-18 実測）
   ★『全ボタンUI検証』と 名乗って いて ★画面が 1つ 抜けて いた★★
     実物（kyuyo/index.html の `data-scr`）… scr-settings / scr-input / scr-list / scr-print / ★scr-furikomi★
     この紙        … ★4つ★（`scr-furikomi`＝振込 が 無い）
   ⇒ ★全銀（総合振込データ）の ボタンに 1度も 届いて いなかった★＝免除「全銀」が 0回だった 訳。
   ★見る 範囲を 先に 数えて 書く★（[[feedback_mihari_no_miru_hanni_wo_saki_ni_kazoero]]）
   ＝★名前を 手で 並べる のを やめ、★画面の 札から 読む★★＝★画面が 増えた 日に 勝手に 入る★。
   ★本数は 決め打つ★＝★黙って 減っても 気づく★。 */
const SCREENS = [...doc.querySelectorAll('.bn[data-scr]')].map(b => b.getAttribute('data-scr'));
const SCREENS_HONSU = 5;
let clicked = 0, skipped = 0;
console.log('  ★見る 画面 … ' + SCREENS.length + 'つ★（決め打ち ' + SCREENS_HONSU + '）… ' + SCREENS.join(' / '));
T('★見る 画面の 数が 決め打ちと 合う（画面が 増減したら 赤）', function () {
  ok(SCREENS.length === SCREENS_HONSU,
    '★画面 ' + SCREENS.length + 'つ／決め打ち ' + SCREENS_HONSU + 'つ★＝'
    + '★増えたなら この紙の 決め打ちも 直す（＝差分に 出る）／減ったなら 訳を 書く★ … ' + SCREENS.join(' '));
});
T('全タブ→全ボタンをクリックしても例外0・各画面が描画', function () {
  const q = s => doc.querySelector(s), qa = s => [...doc.querySelectorAll(s)];
  for (const scr of SCREENS) {
    const tab = q('.bn[data-scr="' + scr + '"]'); ok(tab, 'タブ ' + scr);
    tab.click();
    const el = doc.getElementById(scr);
    ok(el && el.classList.contains('active'), scr + ' がactive');
    ok(el.innerHTML.length > 500, scr + ' が中身を描画(' + el.innerHTML.length + ')');
    // 設定画面は3セグメントも回す
    if (scr === 'scr-settings') for (const s of ['company', 'emp', 'design']) { const b = q('#set-seg .seg-b[data-set="' + s + '"]'); if (b) b.click(); }
    if (scr === 'scr-list') for (const v of ['list', 'sum', 'cho', 'nen']) { const b = q('.seg-b[data-view="' + v + '"]'); if (b) b.click(); }
    // この画面の全ボタンを順にクリック(デナイリスト除外)
    const before = errs.length;
    qa('#' + scr + ' button').forEach(function (btn) {
      if (denied(btn)) { skipped++; return; }
      try { btn.click(); clicked++; } catch (e) { errs.push('click例外[' + scr + ' "' + (btn.textContent || '').slice(0, 12) + '"]: ' + e.message); }
    });
    ok(errs.length === before, scr + ' のボタンで例外: ' + errs.slice(before).join(' | '));
  }
});

T('入力→氏名/基本給を入力すると手取りが再計算される(配線)', function () {
  const q = s => doc.querySelector(s);
  q('.bn[data-scr="scr-input"]').click();
  const dt = q('#input-list [data-toggle]'); if (dt) dt.click();
  const otH = q('#input-list input[data-wk="otH"]');
  const netEl = () => (q('#input-list .acc-net') || {}).textContent;
  const before = netEl();
  if (otH) { otH.value = '45'; otH.dispatchEvent(new win.Event('input', { bubbles: true })); }
  ok(netEl() !== before, '割増入力で手取りが再計算された(' + before + '→' + netEl() + ')');
});

/* ★税・社保の決まりの字は 説明消しでも 残す★（2027-01-01・SETSUMEI-KESHI で消えて 本番前に戻した） */
T('税・社保の決まりの字: 51人以上（月で変わる）・納付の目安・従業員の画面', function () {
  const q = s => doc.querySelector(s), S = A.state, moto = S.month;
  try {
    for (const [m, n] of [['2026-12', 51], ['2027-10', 36]]) {
      S.month = m;
      q('.bn[data-scr="scr-settings"]').click(); q('#set-seg .seg-b[data-set="emp"]').click(); q('#set-seg .seg-b[data-set="company"]').click();
      const t = q('#scr-settings').textContent;
      ok(t.includes('常時' + n + '人以上') && t.includes((n - 1) + '人以下はチェック不要'), m + ' の人数が ' + n + '／' + (n - 1));
      ok(/パートも週20時間以上[^。]*で社保の対象/.test(t), m + ' パートの条件が出る');
    }
  } finally { S.month = moto; }
  q('.bn[data-scr="scr-list"]').click(); q('.seg-b[data-view="sum"]').click();
  const s = q('#scr-list').textContent;
  ['税務署へ・原則翌月10日', '市区町村へ・翌月10日', '会社負担は労働保険で年度精算'].forEach(w => ok(s.includes(w), '納付の目安に「' + w + '」'));
  const me = fs.readFileSync(new URL('../meisai.html', import.meta.url), 'utf8');
  ['控除証明書の金額を入力。', '分かる所まで入れて保存できます。'].forEach(w => ok(me.includes(w), '従業員の画面に「' + w + '」'));
});

T('退職金の計算モーダル: 帳票→退職金を計算→入力→結果表示・例外0', function () {
  const q = s => doc.querySelector(s);
  q('.bn[data-scr="scr-list"]').click();
  const cho = q('.seg-b[data-view="cho"]'); if (cho) cho.click();
  const btn = q('[data-taishoku-calc]'); ok(btn, '帳票に退職金ボタン');
  const before = errs.length;
  btn.click();
  ok(q('#ts-gross'), '退職金モーダルが開く');
  ok(/退職所得・分離課税。金額は毎月の入力欄に入れない/.test(doc.body.textContent), '税の区分と 入れない所が出る');
  const set = (sel, v) => { const e = q(sel); if (e) { e.value = v; e.dispatchEvent(new win.Event('input', { bubbles: true })); } };
  // ★実数(手計算検証)★ 退職金2000万・勤続21年(2005-04-01→2026-03-31)。控除870万・課税退職所得565万。
  set('#ts-gross', '20000000'); set('#ts-join', '2005-04-01'); set('#ts-ret', '2026-03-31');
  ok(errs.length === before, '退職金計算で例外: ' + errs.slice(before).join(' | '));
  // 申告書「未提出」(いいえ)=退職金×20.42%(退職所得控除/1/2なし)→手取り15,351,000
  const clickPill = (key, v) => { const p = [...doc.querySelectorAll('[data-tsyn="' + key + '"]')].find(x => x.dataset.v === v); if (p) p.click(); };
  clickPill('report', '0');
  ok(/15,351,000/.test(q('#ts-result').textContent), '未提出=×20.42%→手取り15,351,000: ' + (q('#ts-result').textContent.match(/手取り[^0-9]*([\d,]+)/) || [])[1]);
  // 申告書「提出」(はい)=控除870万→課税565万→所得税717,252・住民税565,000→手取り18,717,748
  clickPill('report', '1');
  ok(/18,717,748/.test(q('#ts-result').textContent), '提出=通常計算→手取り18,717,748: ' + (q('#ts-result').textContent.match(/手取り[^0-9]*([\d,]+)/) || [])[1]);
  // モーダルを閉じる
  const cl = [...doc.querySelectorAll('.ui-modal-btn')].find(b => /閉じる/.test(b.textContent)); if (cl) cl.click();
});

T('随時改定モード: 3か月+従前+固定給変動を入力すると該当/非該当が表示・例外0', function () {
  const q = s => doc.querySelector(s), qa = s => [...doc.querySelectorAll(s)];
  q('.bn[data-scr="scr-settings"]').click();
  const empSeg = q('#set-seg .seg-b[data-set="emp"]'); if (empSeg) empSeg.click();
  // 1人目のカードと社保「詳しく」を開く(state直接→再描画)
  const id0 = A.state.employees[0].id;
  A.state.open = A.state.open || {};
  A.state.open[id0] = true;            // カード
  A.state.open['D' + id0] = true;      // 詳細設定
  A.state.open['DS' + id0 + 'shaho'] = true; // 社会保険サブセクション
  A.state.open['SHD' + id0] = true;    // 社保「詳しく」
  empSeg.click();
  const before = errs.length;
  const zuiji = q('#emp-list .sh-mode[data-mode="zuiji"]'); ok(zuiji, '随時改定モードボタン');
  zuiji.click();
  // 3か月・日数・従前標準報酬・変動月を入力し固定給変動チップON
  const set = (el, v) => { if (el) { el.value = v; el.dispatchEvent(new win.Event('input', { bubbles: true })); } };
  qa('#emp-list .sh-pay').forEach((el, k) => set(el, [280000, 285000, 282000][k]));
  qa('#emp-list .sh-days').forEach(el => set(el, 20));
  set(q('#emp-list .sh-prevhyojun'), '200000');
  /* ★★変動があった月は ★change★ で 送る（2026-09-16 直した）★★
     ★前は `input` で 送って いた★＝アプリも `input` で 受けて いたので ★この試験だけ 緑★。
     ★実際の お客さんの 画面は 壊れて いた★（欄は `type=hidden`＋`data-ym`＝
       js/ym-picker.js が 隣に 作る select が ★`change` しか 出さない★）
     ⇒ ★試験が 間違った 合図で 通って いた＝欠陥を 隠して いた★
     ⇒ ★本物の 道（change）に 揃える★。見張り＝kyuyo/tests/ym-hozon.test.mjs */
  (function () {
    const el = q('#emp-list .sh-henko');
    if (el) { el.value = '2026-06'; el.dispatchEvent(new win.Event('change', { bubbles: true })); }
  })();
  const chip = q('#emp-list [data-shfixed]'); ok(chip, '固定給変動チップ'); chip.click();
  const box = q('#emp-list .zk-box'); ok(box, '随時改定 判定ボックス');
  ok(/該当します/.test(box.textContent), '該当表示（' + box.textContent.slice(0, 30) + '）');
  ok(/2026-09/.test(box.textContent), '適用月=2026-09');
  ok(errs.length === before, '随時改定操作で例外: ' + errs.slice(before).join(' | '));
});

T('対象月グローバル化: ヘッダーの対象月が入力/一覧で表示・設定で非表示・変更でstate同期', function () {
  const q = s => doc.querySelector(s);
  const am = q('#appbar-month'), at = q('#appbar-tab');
  ok(am, 'ヘッダーに対象月ピッカー');
  q('.bn[data-scr="scr-input"]').click();
  ok(am.style.display !== 'none', '入力でヘッダー対象月が表示');
  ok(at.style.display === 'none', '入力ではタブ名を隠す(排他)');
  q('.bn[data-scr="scr-settings"]').click();
  ok(am.style.display === 'none', '設定ではヘッダー対象月を隠す');
  // ヘッダーの対象月を変えると state.month が変わり全.scr-monthが同期
  q('.bn[data-scr="scr-input"]').click();
  const inp = q('#appbar-month input.scr-month'); ok(inp, 'ヘッダー対象月input');
  inp.value = '2026-08'; inp.dispatchEvent(new win.Event('change', { bubbles: true }));
  ok(A.state.month === '2026-08', 'ヘッダー変更でstate.month同期(' + A.state.month + ')');
  A.state.month = '2026-06'; // 後続テストのため戻す
});

T('本人の人的加算チップ(甲): ひとり親をタップ→state反映+甲欄税が下がる', function () {
  const q = s => doc.querySelector(s);
  const e0 = A.state.employees[0]; e0.base = '300000'; e0.fuyou = '0'; e0.taxClass = 'ko';
  e0.honninShogai = false; e0.honninKafuHitorioya = ''; e0.honninKinrou = false;
  const id0 = e0.id;
  A.state.open = A.state.open || {}; A.state.open[id0] = true; A.state.open['D' + id0] = true; A.state.open['DS' + id0 + 'zei'] = true;
  q('.bn[data-scr="scr-settings"]').click();
  const seg = q('#set-seg .seg-b[data-set="emp"]'); seg.click(); seg.click();
  const taxBefore = A.compute(e0).incomeTax;
  const chip = q('#emp-list [data-honnin="hitorioya"]'); ok(chip, 'ひとり親チップ(甲)');
  chip.click();
  ok(A.state.employees[0].honninKafuHitorioya === 'hitorioya', 'stateにひとり親が反映');
  ok(A.compute(A.state.employees[0]).incomeTax < taxBefore, '甲欄税が下がる(' + taxBefore + '→' + A.compute(A.state.employees[0]).incomeTax + ')');
});

/* 2027-01-01 ＝確定は「最新か」の確かめの返事の後に走る（KAKUTEI-FURUI）ので、返事を待ってから同じ事を見る */
await TM('個別「確認済」で当月スナップショットが保存される(確定前保存・データ欠落しない)', async function () {
  const q = s => doc.querySelector(s);
  // Storeをスタブして savePayslip の呼び出しを捕捉
  const saved = [];
  win.Store = { savePayslip: (ym, eid, data) => { saved.push({ ym, eid, data }); }, getPayslipsByYm: () => Promise.resolve([]), getPayslipsTashika: () => Promise.resolve([]) };
  A.state.month = '2026-06';
  A.state.confirmed = {}; // 未確定に戻す
  q('.bn[data-scr="scr-input"]').click();
  const cb = q('#input-list .econf'); ok(cb, '個別「確認済」チェックボックス');
  const eci = +cb.dataset.econf; const emp = A.state.employees[eci];
  /* ★県が未選択だと確認済みにできない（2026-08-09の守り）。ここで測りたいのは
     「確認を付けた時にスナップショットが保存されるか」なので、県は選んだ状態にしてから押す。 */
  if (!emp.pref) emp.pref = 'tokyo';
  ok(!cb.checked, '初期は未確認');
  cb.click(); // 確認ON → 確かめの返事の後に saveMonthlyPayslips が走るはず
  ok(!cb.checked, '確かめの返事までは箱を付けない');
  for (let i = 0; i < 40 && doc.querySelector('.kt-ooi'); i++) await new Promise((r) => setTimeout(r, 25));
  ok(!doc.querySelector('.kt-ooi'), '確かめの覆いが外れる');
  ok(saved.some(s => s.eid === emp.id && s.ym === '2026-06'), '確定した従業員の当月slipが保存された(' + saved.map(s => s.eid).join(',') + ')');
  ok(A.state.confirmed['2026-06'] && A.state.confirmed['2026-06'][emp.id], '確定フラグも立つ');
});

T('キーボードa11y: div/bトグルがfocus可能(tabindex/role)＋Enterで発火', function () {
  const q = s => doc.querySelector(s);
  q('.bn[data-scr="scr-input"]').click();
  A.labelInputsA11y(doc); // フォーカス可能属性を付与(通常はMutationObserverが実行)
  const imode = q('.imode:not(.on)'); ok(imode, '非選択の月次/賞与トグル');
  ok(imode.getAttribute('tabindex') === '0', 'トグルがtabindex=0');
  ok(imode.getAttribute('role') === 'button', 'トグルがrole=button');
  const before = A.state.inputMode;
  imode.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  ok(A.state.inputMode !== before, 'Enterでモードが切り替わる(' + before + '→' + A.state.inputMode + ')');
  // 元に戻す
  const back = q('.imode[data-imode="monthly"]'); if (back) back.click();
});

T('台帳/年調の確定ゲート: 下書き保存はconfirmed=false・確定でtrue・confirmedRecsが下書きを除外', function () {
  const q = s => doc.querySelector(s);
  const saved = [];
  win.Store = { savePayslip: (ym, eid, data) => { saved.push({ ym, eid, data }); }, getPayslipsByYm: () => Promise.resolve([]), getPayslipsTashika: () => Promise.resolve([]) };
  A.state.month = '2026-06'; A.state.confirmed = {};
  const emp = A.state.employees[0];
  // 未確定のまま自動保存(下書き) → confirmed=false
  saved.length = 0; A.saveMonthlyPayslips();
  const draft = saved.find(s => s.eid === emp.id);
  ok(draft && draft.data.confirmed === false, '下書き保存が confirmed=false (' + (draft && draft.data.confirmed) + ')');
  // 確定してforce保存 → confirmed=true
  A.setConfirm(emp.id, true); saved.length = 0; A.saveMonthlyPayslips(true);
  const conf = saved.find(s => s.eid === emp.id);
  ok(conf && conf.data.confirmed === true, '確定保存が confirmed=true');
  // confirmedRecs: 下書き(false)は除外・確定(true)と旧データ(無し)は集計対象
  const recs = [
    { ym: '2026-01', employee_id: 'x', data: { confirmed: true, net: 1 } },
    { ym: '2026-02', employee_id: 'x', data: { confirmed: false, net: 2 } },
    { ym: '2026-03', employee_id: 'x', data: { net: 3 } } // 旧データ(フラグ無し)
  ];
  const kept = A.confirmedRecs(recs);
  ok(kept.length === 2, 'confirmedRecsが下書きだけ除外(残' + kept.length + ')');
  ok(!kept.some(r => r.data.confirmed === false), '下書きが残っている');
});

await (async () => {
  let pass2 = 0;
  // 賞与ytd自動集計: 当年度(4-3月)の当月より前の賞与の標準賞与額を合計する
  const saved = [
    { ym: '2026-06', employee_id: 'E1', data: { kind: 'bonus', hyojun: 3000000 } }, // 同年度・前
    { ym: '2026-09', employee_id: 'E1', data: { kind: 'bonus', hyojun: 2000000 } }, // 同年度・前
    { ym: '2026-12', employee_id: 'E1', data: { kind: 'bonus', hyojun: 1000000 } }, // 当月=除外
    { ym: '2026-03', employee_id: 'E1', data: { kind: 'bonus', hyojun: 9000000 } }, // 前年度(3月)=除外
    { ym: '2026-07', employee_id: 'E1', data: { kind: 'monthly', kazei: 250000 } } // 月次=除外
  ];
  win.Store = { getPayslipsByYm: (from, to) => Promise.resolve(saved.filter(r => r.ym >= from && r.ym <= to)), getPayslipsTashika: (from, to) => Promise.resolve(saved.filter(r => r.ym >= from && r.ym <= to)), savePayslip: () => {} };
  A.state.bonus = { payYm: '2026-12', byEmp: {} }; A.state.inputMode = 'monthly';
  A.byMidoku(); await A.bonusYomu();
  await new Promise(r => setTimeout(r, 20));
  T('賞与ytd自動集計: 当年度の当月より前の賞与(標準賞与額)だけ合計(前年度/月次/当月は除外)', function () {
    const n = A.byNakami(); ok(n.k === 'ok' && n.ytd.E1 === 5000000, '既往合計=3,000,000+2,000,000=5,000,000 (' + n.k + '・' + n.ytd.E1 + ')');
  });
})();

T('表入力ビュー: 「今月を確定」ボタンが出る・"undefined"を表示しない(confirmBtn定義順バグ回帰)', function () {
  const q = s => doc.querySelector(s);
  // 2名いる前提(冒頭でemployees2名設定済)。入力→表ビュー
  q('.bn[data-scr="scr-input"]').click();
  const tv = q('[data-ivw="table"]'); ok(tv, '表ビュー切替(2名以上)');
  tv.click();
  const list = q('#input-list');
  ok(q('#input-list [data-confirm-month]'), '表ビューに「今月を確定」ボタンがある');
  ok(!/undefined/.test(list.innerHTML), '表ビューに "undefined" 文字列が出ていない');
  // カードビューに戻す
  const cv = q('[data-ivw="card"]'); if (cv) cv.click();
});

T('年調 平易ウィザード: 全申告項目に data-nf があり既存ハンドラで n.* に書ける(配線)', function () {
  const html = A.nenchoWizardHTML('E1', {});
  ok(html && html.length > 500, 'ウィザードHTMLが生成される');
  // 数値/選択は data-nf、はい/いいえ(bool)は data-nfbool として出ている
  ['seiGeneralNew', 'fuyoIppan', 'fuyoTokutei', 'shougai', 'jishinP', 'shokibo', 'jutakuLoan'].forEach(k => {
    ok(new RegExp('data-nf="' + k + '"').test(html), 'data-nf=' + k + ' がある');
  });
  ['haiEnabled', 'kafu', 'hitorioya', 'kinrou'].forEach(k => {
    ok(new RegExp('data-nfbool="' + k + '"').test(html), 'data-nfbool=' + k + ' がある(はい/いいえ)');
  });
  ok(/はい</.test(html) && /いいえ</.test(html), 'はい/いいえ の2択が出る');
  ok(/data-eid="E1"/.test(html), 'data-eid が付く');
  // 生活語の質問が入っている(暗号ラベルでない)
  ok(/配偶者（夫・妻）はいますか/.test(html) && /控除証明書/.test(html), '生活語の質問+補足');
  // 依存行(when:haiEnabled)は配偶者=いいえで隠れ、はいで出る
  ok(!/data-nfbool="haiRojin"/.test(html) && !/data-nf="haiShotoku"/.test(html), '配偶者いいえ→配偶者の所得/70歳行は隠れる');
  const htmlHai = A.nenchoWizardHTML('E1', { haiEnabled: true });
  ok(/data-nfbool="haiRojin"/.test(htmlHai) && /data-nf="haiShotoku"/.test(htmlHai), '配偶者はい→配偶者の所得/70歳行が出る');
  // 配偶者の所得は 画面の対象月の年で聞く（2026-12-25）
  const moto = A.state.month;
  try {
    A.state.month = '2026-12'; const h26 = A.nenchoWizardHTML('E1', { haiEnabled: true });
    ok(/配偶者の2026年（1〜12月）の合計所得の見込み/.test(h26) && /年収−74万円/.test(h26), '2026年の聞き方');
    A.state.month = '2025-12'; const h25 = A.nenchoWizardHTML('E1', { haiEnabled: true });
    ok(/配偶者の2025年（1〜12月）の合計所得の見込み/.test(h25) && !/年収−/.test(h25), '2025年は年だけ・数は出さない');
    ok(!/去年の合計所得|55万円/.test(h26 + h25), '古い字が残っている');
  } finally { A.state.month = moto; }
});

T('年調 平易ウィザード入力→ n.* に反映され控除に効く(実app compute)', function () {
  // nenStore に書く=既存ハンドラと同じ経路。生命保険料(新)8万→控除4万(令和8上限)が効く
  const n = A.nenStore('WZ1');
  n.seiGeneralNew = '80000';
  // nenCompute は nenAggregate + n から計算。ここでは applyToNencho 相当を直接検証: n に値が入ること
  ok(A.nenStore('WZ1').seiGeneralNew === '80000', 'nenStore に反映');
});

T('年調 従業員Web申告バナー: 提出があると要約+取り込みボタンが出る', function () {
  const decl = win.NenchoDecl.normalize({ haiEnabled: true, haiShotoku: 300000, fuyoIppan: 2, seiGeneralNew: 80000 });
  A.state._nenDecls = { WZ1: { decl, submittedAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z' } };
  const html = A.nenDeclBannerHTML('WZ1');
  ok(html && /data-nendecl-import="WZ1"/.test(html), '取り込むボタンがある');
  ok(/Webで年末調整の申告を提出/.test(html), '提出の見出し');
  ok(/配偶者/.test(html) && /扶養/.test(html), '申告内容の要約(生活語)が出る');
  ok(A.nenDeclBannerHTML('NOPE') === '', '提出が無い&未公開の従業員はバナー無し');
});

T('年調 Web申告の提出状況: 未提出(公開済)は「未提出」表示・未公開は無表示', function () {
  A.state._nenDecls = {}; // 誰も提出していない
  A.state._nenPubIds = { PUB1: true }; // PUB1はWeb明細配布済み(申告できる)
  const pub = A.nenDeclBannerHTML('PUB1');
  ok(/未提出/.test(pub), '公開済で未提出→「未提出」の目印が出る');
  ok(A.nenDeclBannerHTML('NOPUB') === '', '未公開の人は表示しない(手入力運用)');
  // 提出済なら未提出表示でなく取り込みバナー
  A.state._nenDecls = { PUB1: { decl: win.NenchoDecl.normalize({ fuyoIppan: 1 }), updatedAt: '2026-12-01T00:00:00Z' } };
  const sub = A.nenDeclBannerHTML('PUB1');
  ok(/data-nendecl-import="PUB1"/.test(sub) && !/未提出/.test(sub), '提出済は取り込みバナー(未提出表示は消える)');
});

T('給与パターン 一括適用(ロジック): 選んだ人だけに構造が反映・給与額は不変', function () {
  // emp0 を「時給・皆勤手当あり」に仕立ててパターン化
  const src = A.defEmp('原型'); src.payType = '時給'; src.hourly = '1500';
  src.shikyu = [{ label: '基本給', value: '0' }, { label: '皆勤手当', value: '8000' }];
  const pat = A.makePayPattern(src, 'バイト');
  ok(pat && pat.pay && /皆勤手当/.test((pat.pay.shikyuTpl || []).join(',')), 'パターンに皆勤手当ラベルが入る(値は含めない)');
  // 適用先2名(月給・別の額)。給与額は変わらない・構造だけ変わる
  const a = A.defEmp('田中'); a.payType = '月給'; a.base = '300000';
  const b = A.defEmp('鈴木'); b.payType = '月給'; b.base = '280000';
  A.applyPayPattern(a, pat); A.applyPayPattern(b, pat);
  ok(a.payType === '時給' && b.payType === '時給', '給与形態が反映');
  ok((a.shikyu || []).some(x => x.label === '皆勤手当'), '支給項目(皆勤手当)が反映');
  ok(a.base === '300000' && b.base === '280000', '基本給(人ごとの額)は不変');
  ok(!(pat.pay.base) && !(pat.pay.hourly), 'パターンに給与額は含まれない');
});

/* ★カスタム給の 部品の 金額・固定給を 入力中に 数字以外を 消していた★（2026-11-06＝前は replace(/[^0-9]/g) で "0.7"→"07"＝売上×率 0.7% が 入力中だけ 7%・
     全角「３０００００」は "" に なる。離れた 時（change）は num で 戻るが、離れずに 閉じると 保存は 07 の まま） */
T('カスタム給: 部品の 率「0.7」・全角の 固定給を 入力中も そのままの 値で 持つ（07 や 空に しない）', function () {
  const e = A.defEmp('率 太郎'); e.payType = 'カスタム';
  const pr = A.ensurePayRule(e); pr.variable.mode = 'one'; pr.variable.parts = [{ type: 'rate', amount: '' }];
  A.state.employees = [e]; A.state.open = A.state.open || {}; A.state.open[e.id] = true; A.renderEmpMaster();
  const amt = doc.querySelector('[data-pramt="0:0"]'), fx = doc.querySelector('[data-prfixed="0"]');
  ok(amt && fx, '部品の 金額欄と 固定給の 欄が 在る');
  amt.value = '0.7'; amt.dispatchEvent(new win.Event('input', { bubbles: true }));
  ok(Number(pr.variable.parts[0].amount) === 0.7, '率 0.7 → ' + pr.variable.parts[0].amount);
  fx.value = '３００，０００'; fx.dispatchEvent(new win.Event('input', { bubbles: true }));
  ok(Number(pr.fixed) === 300000, '固定給 全角 → ' + pr.fixed);
  ok(amt.getAttribute('inputmode') === 'decimal', '率の 欄は 小数点の 打てる 鍵盤（inputmode=decimal）→ ' + amt.getAttribute('inputmode'));
});

T('給与パターン 一括適用(モーダル): 全員チェックで選んだ人数に適用', function () {
  A.state.payPatterns = [A.makePayPattern((() => { const e = A.defEmp('原'); e.payType = '日給'; e.shikyu = [{ label: '基本給', value: '0' }, { label: '危険手当', value: '3000' }]; return e; })(), '現場')];
  A.state.employees = [A.defEmp('甲'), A.defEmp('乙'), A.defEmp('丙')];
  A.state.employees.forEach(e => { e.payType = '月給'; });
  A.renderEmpMaster();
  // 前テストの残りモーダルを閉じてから開く
  doc.querySelectorAll('.ui-modal-ov').forEach(m => m.remove());
  A.openBulkPatternApply();
  const ov = doc.querySelector('.ui-modal-ov'); ok(ov, 'モーダルが開く');
  ok(!/在籍中の従業員がいません/.test(ov.textContent), '在籍者ありで適用モーダルが出る(アラートでない)');
  const cks = ov.querySelectorAll('.bp-ck'); ok(cks.length === 3, '在籍3名分のチェックが出る: ' + cks.length);
  ok(ov.querySelector('#bp-pat'), 'パターン選択がある');
  // 「全員 ON/OFF」で一旦全解除→全選択(トグル配線)を確認
  const allBtn = ov.querySelector('#bp-all'); ok(allBtn, '全員ON/OFFボタン');
  allBtn.click(); ok([...ov.querySelectorAll('.bp-ck')].every(c => !c.checked), '一度で全解除');
  allBtn.click(); ok([...ov.querySelectorAll('.bp-ck')].every(c => c.checked), 'もう一度で全選択');
  // 「適用」を押すとモーダルが閉じる(実際の適用=applyPayPatternは上のロジックテスト+実機で担保)
  const applyBtn = [...ov.querySelectorAll('.ui-modal-btn')].find(b => /適用/.test(b.textContent));
  ok(applyBtn, '適用ボタンがある'); applyBtn.click();
  ok(!doc.querySelector('.ui-modal-ov'), '適用後モーダルは閉じる');
});

T('振込先 Web登録: 会社バナー＋取り込みで従業員マスタの振込先(furi*)に反映', function () {
  A.state.employees = [A.defEmp('田中'), A.defEmp('佐藤')];
  const t = A.state.employees[0];
  const data = { zip: '150-0001', address: '東京都渋谷区1-2-3', furiBankName: 'みずほ銀行', furiBankNo: '0001', furiBranchName: '本店', furiBranchNo: '001', furiYokin: '普通', furiAccount: '1234567', furiKana: 'ﾀﾅｶ ﾀﾛｳ' };
  A.state._empProfiles = { [t.id]: { employeeId: t.id, data, updatedAt: '2026-11-01T00:00:00Z' } };
  A.state._profImported = {};
  // バナーHTML
  const strip = A.empProfileStripHTML();
  ok(strip && new RegExp('data-profimport="' + t.id + '"').test(strip), '取り込むボタンがある');
  ok(/振込先を登録/.test(strip), '見出しが出る');
  // 取り込み前は空
  ok(!t.furiBankNo && !t.address, '取り込み前は未設定');
  // 取り込み実行
  ok(A.importEmpProfile(t.id) === true, '取り込み成功');
  ok(t.furiBankNo === '0001' && t.furiAccount === '1234567' && t.furiKana === 'ﾀﾅｶ ﾀﾛｳ', 'furi* に反映');
  ok(t.zip === '150-0001' && t.address === '東京都渋谷区1-2-3', '住所・郵便番号も反映');
  ok(/みずほ銀行/.test(t.bank || ''), '表示用bankも補完');
  // 取り込み済みはバナーから消える
  ok(A.empProfileStripHTML() === '', '取り込み後はバナーが消える');
  // applyEmpProfile: 空値は既存を消さない
  const e2 = A.defEmp('x'); e2.furiBankNo = '9999'; A.applyEmpProfile(e2, { furiBankNo: '', furiAccount: '111' });
  ok(e2.furiBankNo === '9999' && e2.furiAccount === '111', '空値は上書きしない・値ありは反映');
  // 源泉徴収票に住所が反映される(取り込んだ住所が票の住所欄に出る)
  A.state._nenRecs = [];
  const gensen = A.nenGensenHTML(t, 2026);
  ok(/東京都渋谷区1-2-3/.test(gensen) && /〒150-0001/.test(gensen), '源泉徴収票の住所欄に反映: ' + (gensen.match(/住所[^氏]*/) || [])[0]);
  const gensenNo = A.nenGensenHTML(A.defEmp('無住所'), 2026);
  ok(!/東京都渋谷区/.test(gensenNo), '住所未登録は空欄のまま(誤表示なし)');
});

T('Web明細QR: qrSvgがSVGを生成(空入力は空)', function () {
  ok(typeof win.qrcode === 'function' || typeof win.qrcode === 'object', 'lib/qr.js(qrcode)が読み込まれている');
  const svg = A.qrSvg('http://localhost/meisai.html?t=abc123', 200);
  ok(/^<svg[\s>]/.test(svg), 'svg要素で始まる');
  ok(/<rect /.test(svg) && (svg.match(/<rect /g) || []).length > 20, '黒モジュール(rect)が多数');
  ok(/shape-rendering="crispEdges"/.test(svg), '印刷向けcrispEdges');
  const m = svg.match(/width="(\d+)"/); ok(m && +m[1] >= 100, '実サイズを持つ: ' + (m && m[1]));
  ok(A.qrSvg('', 200) === '', '空入力は空文字');
});

T('カスタム項目名サジェスト: 過去に使った名前＋定番がdatalist候補に出る', function () {
  const a = A.defEmp('甲'); a.shikyu = [{ label: '基本給', value: '0' }, { label: '危険手当', value: '3000' }, { label: '通勤手当', value: '5000' }];
  a.extraKojo = [{ label: '寮費', value: '20000' }];
  A.state.employees = [a];
  const sup = A.itemSuggestOptions('shikyu');
  ok(sup.indexOf('危険手当') === 0, '実使用の項目名が先頭(MRU的): ' + sup.slice(0, 3));
  ok(sup.indexOf('資格手当') > 0, '定番も候補に含む');
  ok(sup.indexOf('基本給') < 0 && sup.indexOf('通勤手当') < 0, '自動項目(基本給/通勤手当)は候補に出さない');
  const koj = A.itemSuggestOptions('kojo');
  ok(koj.indexOf('寮費') === 0 && koj.indexOf('組合費') > 0, '控除も実使用＋定番');
  const html = A.itemSuggestHTML();
  ok(/<datalist id="dl-item-shikyu">/.test(html) && /<datalist id="dl-item-kojo">/.test(html), '2つのdatalistを生成');
  ok(/<option value="危険手当">/.test(html), 'option化される');
  // 実マスタ描画: datalistは常時出る＋カード/手当サブ節を開くと入力欄が datalist を参照
  A.state.open = { [a.id]: true, ['D' + a.id]: true, ['DS' + a.id + 'teate']: true };
  A.renderEmpMaster();
  const empList = doc.getElementById('emp-list');
  ok(/<datalist id="dl-item-shikyu">/.test(empList.innerHTML), 'datalistが常時描画される');
  ok(/list="dl-item-shikyu"/.test(empList.innerHTML) && /list="dl-item-kojo"/.test(empList.innerHTML), '追加入力欄が候補を参照');
});

T('★H1回帰★ 扶養控除: 累積入力(総数＋そのうち)を排他区分に分解=二重計上しない', function () {
  const fb = A.fuyoBuckets;
  // 20歳1人: 総数1・特定1 → 一般0/特定1(二重で38+63にしない)
  let b = fb({ fuyoIppan: 1, fuyoTokutei: 1 });
  ok(b.ippan === 0 && b.tokutei === 1 && b.total === 1, '20歳1人→特定1のみ: ' + JSON.stringify(b));
  // 72歳同居1人: 総数1・老人1・同居1 → 同居老親1のみ
  b = fb({ fuyoIppan: 1, fuyoRoujin: 1, fuyoDoukyo: 1 });
  ok(b.doukyo === 1 && b.roujin === 0 && b.ippan === 0 && b.total === 1, '72歳同居→同居老親1のみ: ' + JSON.stringify(b));
  // 総数3(特定1・老人1非同居・一般1)
  b = fb({ fuyoIppan: 3, fuyoTokutei: 1, fuyoRoujin: 1, fuyoDoukyo: 0 });
  ok(b.ippan === 1 && b.tokutei === 1 && b.roujin === 1 && b.total === 3, '3人の内訳: ' + JSON.stringify(b));
  // ★実数リテラルで扶養控除の全組み合わせを正解と突合(配線でなく金額を検証=H1再発防止)★
  //  令和8恒久額: 一般38万/特定63万/老人(非同居)48万/同居老親58万。累積入力→排他分解の増分で検証。
  const AGG = { shunyu: 5000000, genzen: 0, shaho: 0, months: 12 };
  const base = A.nenCompute(AGG, { fuyoIppan: 0 }).res.kojoGoukei;
  const inc = (n) => A.nenCompute(AGG, n).res.kojoGoukei - base;
  ok(inc({ fuyoIppan: 1 }) === 380000, '一般1人=38万: ' + inc({ fuyoIppan: 1 }));
  ok(inc({ fuyoIppan: 1, fuyoTokutei: 1 }) === 630000, '20歳(総数1+特定1)=63万・二重101万でない: ' + inc({ fuyoIppan: 1, fuyoTokutei: 1 }));
  ok(inc({ fuyoIppan: 1, fuyoRoujin: 1 }) === 480000, '70歳非同居(総数1+老人1)=48万: ' + inc({ fuyoIppan: 1, fuyoRoujin: 1 }));
  ok(inc({ fuyoIppan: 1, fuyoRoujin: 1, fuyoDoukyo: 1 }) === 580000, '72歳同居(総数1+老人1+同居1)=58万・二重144万でない: ' + inc({ fuyoIppan: 1, fuyoRoujin: 1, fuyoDoukyo: 1 }));
  ok(inc({ fuyoIppan: 2 }) === 760000, '一般2人=76万: ' + inc({ fuyoIppan: 2 }));
  ok(inc({ fuyoIppan: 3, fuyoTokutei: 1, fuyoRoujin: 1, fuyoDoukyo: 0 }) === 380000 + 630000 + 480000, '総数3(一般1+特定1+老人非同居1)=149万: ' + inc({ fuyoIppan: 3, fuyoTokutei: 1, fuyoRoujin: 1 }));
});

T('算定基礎届: 確定4-6月明細から標準報酬を決定しExcel列に配線', function () {
  const e = A.defEmp('山田'); e.birthYmd = '1990-01-01';
  A.state.employees = [e];
  const recs = [
    { ym: '2026-04', employee_id: e.id, data: { paymentDays: 30, shikyuTotal: 300000, kind: 'monthly' } },
    { ym: '2026-05', employee_id: e.id, data: { paymentDays: 31, shikyuTotal: 305000, kind: 'monthly' } },
    { ym: '2026-06', employee_id: e.id, data: { paymentDays: 30, shikyuTotal: 295000, kind: 'monthly' } },
  ];
  const rows = A.santeiRows(recs, 2026, A.state.employees);
  ok(rows.length === 1 && rows[0].hasData, '対象1名(4-6月データあり)');
  ok(rows[0].r.heikin === 300000, '平均30万: ' + rows[0].r.heikin);
  ok(rows[0].r.decPension === 300000 && rows[0].r.decHealth === 300000, '標準報酬30万(健保/厚年)');
  const aoa = A.santeiAoa(rows, 2026);
  ok(/氏名/.test(aoa[0].join(',')) && /決定 標準報酬\(健保\)/.test(aoa[0].join(',')), 'Excelヘッダに公式項目');
  ok(aoa[1].indexOf('山田') >= 0 && aoa[1].indexOf(300000) >= 0, 'データ行に氏名と標準報酬30万');
  // 17日未満は除外(4月15日)
  const recs2 = [
    { ym: '2026-04', employee_id: e.id, data: { paymentDays: 15, shikyuTotal: 200000, kind: 'monthly' } },
    { ym: '2026-05', employee_id: e.id, data: { paymentDays: 20, shikyuTotal: 305000, kind: 'monthly' } },
    { ym: '2026-06', employee_id: e.id, data: { paymentDays: 22, shikyuTotal: 295000, kind: 'monthly' } },
  ];
  ok(A.santeiRows(recs2, 2026, A.state.employees)[0].r.heikin === 300000, '4月17日未満を除外→平均30万');
});

T('月額変更届: 随時改定該当者を確定明細から判定→該当行がExcelに', function () {
  const e = A.defEmp('高橋'); e.birthYmd = '1985-03-10';
  e.shaho = Object.assign({}, e.shaho, { mode: 'zuiji', henkoYm: '2026-04', prevHyojun: '200000', fixedChanged: true });
  A.state.employees = [e];
  const recs = [
    { ym: '2026-04', employee_id: e.id, data: { paymentDays: 20, shikyuTotal: 300000, kind: 'monthly' } },
    { ym: '2026-05', employee_id: e.id, data: { paymentDays: 22, shikyuTotal: 300000, kind: 'monthly' } },
    { ym: '2026-06', employee_id: e.id, data: { paymentDays: 21, shikyuTotal: 300000, kind: 'monthly' } },
  ];
  const rows = A.gekkakuRows(recs, A.state.employees);
  ok(rows.length === 1 && rows[0].hasData, '対象1名(3か月データあり)');
  const z = rows[0].z;
  ok(z.avg === 300000, '3か月平均30万: ' + z.avg);
  ok(z.pension.prevHyojun === 200000 && z.pension.newHyojun === 300000, '厚年 従前20万→改定30万');
  ok(z.gradeDiff >= 2 && z.eligible, '2等級以上差＋固定給変動＋17日以上=該当');
  ok(z.applyYm === '2026-07', '適用月=変動月の4か月目(2026-07): ' + z.applyYm);
  const aoa = A.gekkakuAoa(rows);
  ok(/変動月/.test(aoa[0].join(',')) && /適用月/.test(aoa[0].join(',')) && /該当/.test(aoa[0].join(',')), 'Excelヘッダに公式項目(変動月/適用月/該当)');
  ok(aoa[1].indexOf('高橋') >= 0 && aoa[1].indexOf('該当') >= 0 && aoa[1].indexOf('2026-04') >= 0, 'データ行に氏名・変動月・該当');
  // 固定給変動なし=非該当(届出対象外)
  const e2 = A.defEmp('未変動'); e2.shaho = Object.assign({}, e2.shaho, { henkoYm: '2026-04', prevHyojun: '200000', fixedChanged: false });
  const rows2 = A.gekkakuRows(recs.map(r => ({ ym: r.ym, employee_id: e2.id, data: r.data })), [e2]);
  ok(rows2.length === 1 && !rows2[0].z.eligible, '固定給変動なし=非該当(候補には出るが届出対象外)');
  // 17日未満が混じる=非該当
  const recs3 = [
    { ym: '2026-04', employee_id: e.id, data: { paymentDays: 10, shikyuTotal: 300000, kind: 'monthly' } },
    { ym: '2026-05', employee_id: e.id, data: { paymentDays: 22, shikyuTotal: 300000, kind: 'monthly' } },
    { ym: '2026-06', employee_id: e.id, data: { paymentDays: 21, shikyuTotal: 300000, kind: 'monthly' } },
  ];
  ok(!A.gekkakuRows(recs3, A.state.employees)[0].z.eligible, '3か月17日以上でない=非該当');
});

T('賞与 項目名サジェスト: 賞与で使った名前＋賞与定番がdatalist候補に出る', function () {
  A.state.bonus = { payYm: '2026-06', payDay: '', byEmp: { E1: { addShikyu: [{ label: '決算賞与', value: '50000' }], addKojo: [{ label: '共済会費', value: '2000' }] } } };
  const sup = A.bonusItemSuggestOptions('shikyu');
  ok(sup.indexOf('決算賞与') === 0, '賞与で実使用の名前が先頭: ' + sup.slice(0, 3));
  ok(sup.indexOf('特別賞与') > 0 && sup.indexOf('寸志') > 0, '賞与定番(特別賞与/寸志)も候補');
  const koj = A.bonusItemSuggestOptions('kojo');
  ok(koj.indexOf('共済会費') === 0 && koj.indexOf('親睦会費') > 0, '控除も実使用＋定番');
  const html = A.bonusItemSuggestHTML();
  ok(/<datalist id="dl-bonus-shikyu">/.test(html) && /<datalist id="dl-bonus-kojo">/.test(html), '賞与用datalist2種');
  ok(/<option value="決算賞与">/.test(html), 'option化される');
});

T('源泉徴収票 Web交付: 単独HTML(自己完結)が氏名・見出し・CSSを含み iframe srcdoc で表示可能', function () {
  A.state._nenRecs = [];
  const e = A.defEmp('山田 太郎'); e.address = '東京都渋谷区1-2-3'; e.zip = '150-0001';
  const html = A.nenGensenDoc(e, 2026);
  ok(/^<!doctype html>/i.test(html), '完結したHTMLドキュメント');
  ok(/令和8年分　給与所得の源泉徴収票/.test(html), '公式見出し');
  ok(/山田 太郎/.test(html) && /東京都渋谷区1-2-3/.test(html), '氏名・住所が入る(住所Web登録の反映)');
  ok(/<style>[\s\S]*\.gtbl[\s\S]*<\/style>/.test(html), '票のCSSを内包(iframeで崩れず表示)');
  ok(!/<link|https?:\/\/|@import|url\(/i.test(html), '★外の物を読まない(外の字体の返事が来ないと従業員の画面が真っ白で止まる・2026-11-06)★');
  ok(/源泉徴収税額/.test(html) && /所得控除の額の合計額/.test(html), '主要な金額欄がある');
  ok(!/マイナンバー|個人番号/.test(html), '★本人交付用=マイナンバー(個人番号)を記載しない(平成28年〜)★');
});

T('給与支払報告書: 市区町村抽出＋源泉徴収票と同じ集計で総括表/個人別明細書を生成', function () {
  ok(A.extractCity('東京都渋谷区神南1-2-3') === '東京都渋谷区', '23区(都道府県付き): ' + A.extractCity('東京都渋谷区神南1-2-3'));
  ok(A.extractCity('神奈川県横浜市西区みなとみらい1-1') === '神奈川県横浜市', '政令市は市に寄る: ' + A.extractCity('神奈川県横浜市西区みなとみらい1-1'));
  ok(A.extractCity('千葉県市川市1-1') === '千葉県市川市', '名称内の市を誤らない(市川市): ' + A.extractCity('千葉県市川市1-1'));
  ok(A.extractCity('三重県四日市市西新地1') === '三重県四日市市', '★末尾の市が切れない(四日市市)★: ' + A.extractCity('三重県四日市市西新地1'));
  ok(A.extractCity('広島県廿日市市宮島町1') === '広島県廿日市市', '廿日市市: ' + A.extractCity('広島県廿日市市宮島町1'));
  ok(A.extractCity('東京都港区6-1') === '東京都港区', '港区: ' + A.extractCity('東京都港区6-1'));
  ok(A.extractCity('広島県安芸郡府中町1') === '広島県安芸郡府中町', '郡部の町(郡付き): ' + A.extractCity('広島県安芸郡府中町1'));
  // ★同名別自治体(東京都府中市 と 広島県府中市)を都道府県付きで区別=合算しない★
  ok(A.extractCity('東京都府中市1') !== A.extractCity('広島県府中市1'), '同名別自治体を区別: ' + A.extractCity('東京都府中市1') + ' vs ' + A.extractCity('広島県府中市1'));
  ok(A.extractCity('') === '（住所未登録）', '空は未登録');
  A.state.month = '2026-06';
  const e = A.defEmp('田中 一郎'); e.address = '東京都新宿区西新宿2-8-1'; e.birthYmd = '1990-04-01';
  A.state._nenEmps = [e]; A.state.nencho = {}; A.state._nenRecs = [];
  for (let m = 1; m <= 12; m++) A.state._nenRecs.push({ ym: '2026-' + ('0' + m).slice(-2), employee_id: e.id, data: { shikyuTotal: 300000, tax: 5000, si: { health: 15000, pension: 27000, employ: 1800 }, kind: 'monthly', confirmed: true } });
  const rows = A.gyoyoRows(A.state._nenRecs, 2026, A.state._nenEmps);
  ok(rows.length === 1, '対象1名');
  ok(rows[0].city === '東京都新宿区', '市区町村=東京都新宿区: ' + rows[0].city);
  ok(rows[0].shunyu === 3600000, '支払金額=360万(12×30万): ' + rows[0].shunyu);
  const mei = A.gyoyoMeisaiAoa(rows, 2026);
  ok(/個人別明細書/.test(mei[0].join('')) && mei[3].indexOf('提出先 市区町村') >= 0 && mei[3].indexOf('支払金額') >= 0, '個人別明細ヘッダ');
  const drow = mei.find(r => r.indexOf('田中 一郎') >= 0);
  ok(drow && drow.indexOf('東京都新宿区') >= 0 && drow.indexOf(3600000) >= 0, 'データ行に市区町村・支払金額');
  ok(!/個人番号|マイナンバー/.test(mei[3].join('|')), '★列ヘッダにマイナンバー欄なし★');
  const sou = A.gyoyoSoukatsuAoa(rows, 2026);
  ok(/総括表/.test(sou[0].join('')), '総括表見出し');
  const cityRow = sou.find(r => r[0] === '東京都新宿区');
  ok(cityRow && cityRow[1] === 1 && cityRow[4] === 3600000, '総括表: 東京都新宿区 1名 支払360万');
  const goukei = sou.find(r => r[0] === '合計');
  ok(goukei && goukei[1] === 1 && goukei[4] === 3600000, '総括表 合計行');
});
/* ★住宅ローン控除の 表示＝計算と 同じ 値★（2026-11-06 叩きの 止め1＝全角で 入れると 源泉徴収票・報告書が 0・Excel は 負や 小数が そのまま） */
/* ★行は 本物の 道（読み口 → renderNenView）で 入れる★（2027-01-02 YOMI-KARA-1＝読めた 印が 無いと Excel は 出ない） */
const jutakuHito = A.defEmp('住宅 太郎'); jutakuHito.address = '東京都新宿区西新宿2-8-1'; jutakuHito.birthYmd = '1990-04-01';
{
  const e = jutakuHito, recs = [], moto = A.state.employees, motoYomi = win.Store.getPayslipsTashika;
  for (let m = 1; m <= 12; m++) recs.push({ ym: '2026-' + ('0' + m).slice(-2), employee_id: e.id, data: { shikyuTotal: 500000, tax: 8000, si: { health: 25000, pension: 45000, employ: 3000 }, kind: 'monthly', confirmed: true } });
  A.state.month = '2026-06'; A.state.nencho = {}; A.state.employees = [e]; win.Store.getPayslipsTashika = () => Promise.resolve(recs);
  A.renderNenView(); await new Promise(r => setTimeout(r, 30));
  A.state.employees = moto; win.Store.getPayslipsTashika = motoYomi;
}
T('年調 住宅ローン控除: 全角・負・小数でも 源泉徴収票・報告書が 計算と 同じ 値（Excel は 同じ nenLoanKojo）', function () {
  const e = jutakuHito;
  ok(A.state._nenRecs && A.state._nenRecs.length === 12 && A.state._nenEmps.length === 1, '年調の 画面が 12行を 読めて いない');
  [['８３７４１', 83741], ['-50000', 0], ['83741.43', 83741]].forEach(function (c) {
    A.nenStore(e.id).jutakuLoan = c[0];
    const rows = A.gyoyoRows(A.state._nenRecs, 2026, A.state._nenEmps);
    ok(rows[0].jutaku === c[1], '報告書 ' + c[0] + ' → ' + rows[0].jutaku + '（正 ' + c[1] + '）');
    const g = A.nenGensenHTML(e, 2026), m = g.match(/住宅借入金等特別控除の額[\s\S]{0,200}?([¥￥]?[\d,]+)/);
    ok(m && Number(m[1].replace(/[¥￥,]/g, '')) === c[1], '源泉徴収票 ' + c[0] + ' → ' + (m && m[1]) + '（正 ' + c[1] + '）');
    /* Excel の 一覧（nenDownloadXlsx）の 住宅借入金等特別控除＝列 11（2026-11-06 叩きの 任意＝題だけで 守っていなかった） */
    let aoa = null; const keepX = win.PayslipXlsx;
    win.PayslipXlsx = Object.assign({}, keepX, { downloadSheets: function (sheets) { aoa = sheets[0].aoa; } });
    try { A.nenDownloadXlsx(); } finally { win.PayslipXlsx = keepX; }
    const xr = aoa && aoa.find(r => r[0] === '住宅 太郎');
    ok(xr && xr[11] === c[1], 'Excel ' + c[0] + ' → ' + (xr && xr[11]) + '（正 ' + c[1] + '）');
    /* 年税額にも 効いているか＝数字で 入れた 時と 同じ 年税額 */
    const agg = A.nenAggregate(A.state._nenRecs, e.id), zei = A.nenCompute(agg, A.nenStore(e.id)).res.nenchouNenzei;
    const s2 = Object.assign({}, A.nenStore(e.id), { jutakuLoan: c[1] }), zei2 = A.nenCompute(agg, s2).res.nenchouNenzei;
    ok(zei === zei2, '年税額 ' + c[0] + ' → ' + zei + '（数字で 入れた 時 ' + zei2 + '）');
  });
});

/* ★画面の「基本給（自動）」＝計算と 同じ 値★（2026-11-06＝前は 画面が Math.round(時給×(分/60)) で 計算と 順番違い＝整数でも 903円×130分 で 支給 1,957・画面 1,956。
     数えた＝時給 1〜3,000円（整数）×1〜2,400分の 720万組中 12,974組で 1円 ずれ（範囲で 変わる・1〜2,000円×1〜3,600分なら 10,971）。画面も lib の 同じ 関数から 出す。
     ★休業中（産休・休職 等）も★＝前は 注が 時給・日給の 式の まま（時給 1000円×100h・休職・休暇中の 支給額 5,000 で 注 ¥100,000・明細 5,000）＝lib の basePayAmt から 出す） */
T('基本給（自動）の 注: 時給・日給・休業中とも 計算の 基本給と 同じ 額（903円×130分＝1,957・1024.1円×105h＝107,531・日給 8192.22×25日＝204,806・休職 5,000・産休 0）', function () {
  A.state.month = '2026-06';
  [[{ payType: '時給', hourly: '903', workedH: '2', workedM: '10' }, 1957], [{ payType: '時給', hourly: '1024.1', workedH: '105' }, 107531],
   [{ payType: '日給', base: '8192.22', kintai: [{ label: '出勤日数', value: '25' }] }, 204806],
   [{ payType: '時給', hourly: '1000', workedH: '100', workStatus: 'byoukyu', leavePay: '5000' }, 5000],
   [{ payType: '日給', base: '10000', kintai: [{ label: '出勤日数', value: '20' }], workStatus: 'sankyu', leavePay: '' }, 0]].forEach(function (c) {
    const e = Object.assign(A.defEmp('自動 太郎'), c[0]);
    const r = A.compute(e), b = (r.shikyu.find(x => x.label === '基本給') || {}).value;
    const m = A.basePayNoteOnly(e).match(/<b>¥([\d,]+)<\/b>/);
    ok(b === c[1], '計算の 基本給 ' + b + '（正 ' + c[1] + '）');
    ok(m && Number(m[1].replace(/,/g, '')) === c[1], '画面の 注 ' + (m && m[1]) + '（正 ' + c[1] + '）');
  });
});

T('★給与支払報告書 完成度UP★ 16歳未満扶養/本人区分/徴収区分の内訳', function () {
  A.state.month = '2026-06';
  const e = A.defEmp('鈴木 花子'); e.id = 'E_gyoyo2'; e.address = '大阪府大阪市北区梅田1-1'; e.birthYmd = '1988-03-03';
  e.nenshoFuyo = '2'; e.honninShogai = true; e.honninKafuHitorioya = 'hitorioya'; e.juminCollect = 'ordinary'; // 16歳未満2人・障害者・ひとり親・普通徴収
  const f = A.defEmp('佐藤 太郎'); f.id = 'E_gyoyo3'; f.address = '大阪府大阪市北区中之島1-1'; f.birthYmd = '1980-01-01'; f.juminCollect = 'special';
  A.state._nenEmps = [e, f]; A.state.nencho = {}; A.state._nenRecs = [];
  [e, f].forEach(emp => { for (let m = 1; m <= 12; m++) A.state._nenRecs.push({ ym: '2026-' + ('0' + m).slice(-2), employee_id: emp.id, data: { shikyuTotal: 300000, tax: 5000, si: { health: 15000, pension: 27000, employ: 1800 }, kind: 'monthly', confirmed: true } }); });
  const rows = A.gyoyoRows(A.state._nenRecs, 2026, A.state._nenEmps);
  const r1 = rows.find(x => x.name === '鈴木 花子');
  ok(r1 && r1.city === '大阪府大阪市', '政令市は市に寄る(大阪市): ' + (r1 && r1.city));
  ok(r1 && r1.nensho === 2, '16歳未満扶養=2: ' + (r1 && r1.nensho));
  ok(r1 && /障害者/.test(r1.honnin) && /ひとり親/.test(r1.honnin), '本人区分=障害者・ひとり親: ' + (r1 && r1.honnin));
  ok(r1 && r1.collect === '普通徴収', '徴収区分=普通徴収');
  const mei = A.gyoyoMeisaiAoa(rows, 2026);
  ok(mei[3].indexOf('16歳未満扶養') >= 0 && mei[3].indexOf('本人区分') >= 0 && mei[3].indexOf('徴収区分') >= 0, 'ヘッダに新項目3つ');
  const drow = mei.find(r => r.indexOf('鈴木 花子') >= 0);
  ok(drow && drow.indexOf('普通徴収') >= 0 && drow.indexOf(2) >= 0 && drow.some(c => /障害者/.test(String(c))), 'データ行に徴収区分・16歳未満・本人区分');
  // 総括表: 特別徴収1名/普通徴収1名の内訳(同じ大阪市)
  const sou = A.gyoyoSoukatsuAoa(rows, 2026);
  const cityRow = sou.find(r => r[0] === '大阪府大阪市');
  ok(cityRow && cityRow[1] === 2 && cityRow[2] === 1 && cityRow[3] === 1, '総括表: 大阪市 2名(特別1/普通1)の内訳: ' + JSON.stringify(cityRow && cityRow.slice(1, 4)));
  const goukei = sou.find(r => r[0] === '合計');
  ok(goukei && goukei[2] === 1 && goukei[3] === 1, '合計行: 特別1/普通1');
});

T('労働保険 年度更新: 労災/雇用の賃金を年度集計＋雇用保険料は全体率で自動(役員/雇用オフ除外)', function () {
  const K = win.KoyoHoken;
  ok(Math.abs(K.fullRate('ippan', 2026) - 0.0135) < 1e-9, '令和8 一般 全体13.5‰(厚労省照合): ' + (K.fullRate('ippan', 2026) * 1000));
  ok(Math.abs(K.fullRate('kensetsu', 2026) - 0.0165) < 1e-9, '令和8 建設 全体16.5‰');
  ok(Math.abs(K.fullRate('ippan', 2025) - 0.0145) < 1e-9, '令和7 一般 全体14.5‰');
  ok(Math.abs(K.fullRate('ippan', 2024) - 0.0155) < 1e-9, '令和6 一般 全体15.5‰(厚労省 LL060215保01)');
  ok(K.fullRate('ippan', 2023) === null, '未収録年度=null(捏造しない)');
  A.state.month = '2026-07'; A.state.company.gyoshu = 'ippan'; A.state.company.rousaiRate = '3';
  const lab = A.defEmp('労働 太郎'), part = A.defEmp('パート 花子'), yaku = A.defEmp('役員 一郎');
  lab.id = 'E_lab'; part.id = 'E_part'; yaku.id = 'E_yaku'; // 明示id(uidは同一ミリ秒で衝突しうる)
  part.apply = { employ: false }; yaku.payType = '役員';
  A.state.employees = [lab, part, yaku];
  const recs = [];
  ['2026-04', '2026-05', '2026-06'].forEach(ym => { recs.push({ ym, employee_id: lab.id, data: { shikyuTotal: 300000, kind: 'monthly' } }); recs.push({ ym, employee_id: part.id, data: { shikyuTotal: 100000, kind: 'monthly' } }); recs.push({ ym, employee_id: yaku.id, data: { shikyuTotal: 500000, kind: 'monthly' } }); });
  const sum = A.roudouSummary(recs, 2026, A.state.employees);
  ok(sum.rousaiWageTotal === 1200000, '労災賃金=120万(役員除外・(30万+10万)×3): ' + sum.rousaiWageTotal);
  ok(sum.koyoWageTotal === 900000, '雇用保険賃金=90万(雇用オフのパート除外・30万×3): ' + sum.koyoWageTotal);
  ok(sum.koyoRyo === 12150, '雇用保険料=90万×13.5‰=12150: ' + sum.koyoRyo);
  ok(sum.rousaiRyo === 3600, '労災保険料=120万×3‰=3600: ' + sum.rousaiRyo);
  const aoa = A.roudouAoa(sum, 2026);
  ok(/算定基礎賃金集計表/.test(aoa[0].join('')) && aoa[3].indexOf('労災 賃金') >= 0 && aoa[3].indexOf('雇用保険 賃金') >= 0, '集計表ヘッダ');
  const totalRow = aoa.find(r => r[0] === '年度計');
  ok(totalRow && totalRow[2] === 1200000 && totalRow[4] === 900000, '年度計行に労災120万/雇用90万');
  ok(A.roudouFYof() === 2026, '労働保険年度=2026(7月起点)');
});

T('★総点検是正★ 労働保険料の端数=賃金1000円未満切捨→×率→1円未満切捨(徴収法)', function () {
  A.state.month = '2026-07'; A.state.company.gyoshu = 'ippan'; A.state.company.rousaiRate = '3';
  const e = A.defEmp('端数 太郎'); e.id = 'E_hasu';
  A.state.employees = [e];
  // 年度計 雇用保険賃金 = 12,345,678 になるよう1か月で投入
  const recs = [{ ym: '2026-04', employee_id: e.id, data: { shikyuTotal: 12345678, kind: 'monthly' } }];
  const sum = A.roudouSummary(recs, 2026, A.state.employees);
  ok(sum.koyoWageTotal === 12345678, '賃金総額=12,345,678: ' + sum.koyoWageTotal);
  // 公式: 12,345,000(1000円未満切捨) × 0.0135 = 166,657.5 → 1円未満切捨 = 166,657（旧round実装は166,667で+10円誤り）
  ok(sum.koyoRyo === 166657, '雇用保険料=Math.floor(12,345,000×0.0135)=166,657(旧round=166,667は誤り): ' + sum.koyoRyo);
  // 労災: 12,345,000 × 3‰ = 37,035 → 切捨 37,035
  ok(sum.rousaiRyo === 37035, '労災保険料=Math.floor(12,345,000×3‰)=37,035: ' + sum.rousaiRyo);
});

T('★総点検是正★ 被保険者判定を在籍単一ソースに統一(退職ボタンだけ/退職日だけの取りこぼし)', function () {
  A.state.month = '2026-07';
  // (a) 退職ボタンだけ押した人(retired=true・退職日未入力)は資格喪失届に「要入力」で必ず出る(静かに落とさない)
  const r1 = A.defEmp('退職ボタン 太郎'); r1.id = 'E_rb'; r1.retired = true; r1.taishokuYmd = '';
  ok(A.shikakuRows([r1]).some(x => x.kind === '喪失' && /退職日を入力/.test(x.note)), 'retiredだけ→喪失届に要入力で表示');
  // (b) 退職日だけ入れて退職フラグ無し(taishokuYmd過去)は算定基礎届から除外(過剰計上しない)
  const r2 = A.defEmp('退職日だけ 花子'); r2.id = 'E_td'; r2.retired = false; r2.taishokuYmd = '2026-05-31';
  A.state._santeiRecs = ['2026-04', '2026-05', '2026-06'].map(ym => ({ ym, employee_id: r2.id, data: { paymentDays: 30, shikyuTotal: 300000, kind: 'monthly' } }));
  const srows = A.santeiRows(A.state._santeiRecs, 2026, [r2]);
  ok(srows.length === 0, '7/1に被保険者でない(5月末退職)→算定基礎届から除外: ' + srows.length);
  // (c) 在籍中(日付なし)は従来どおり対象
  const act = A.defEmp('在籍 一郎'); act.id = 'E_act';
  const arows = A.santeiRows(['2026-04', '2026-05', '2026-06'].map(ym => ({ ym, employee_id: act.id, data: { paymentDays: 30, shikyuTotal: 300000, kind: 'monthly' } })), 2026, [act]);
  ok(arows.length === 1, '在籍中は算定基礎届の対象');
});

T('★総点検是正★ 役員も資格取得・喪失届の対象(健保・厚年 被保険者)＋備考「役員」', function () {
  A.state.month = '2026-07';
  const yaku = A.defEmp('役員 太郎'); yaku.id = 'E_yk'; yaku.payType = '役員'; yaku.joinYmd = '2026-04-01'; yaku.taishokuYmd = '';
  const rows = A.shikakuRows([yaku]);
  const acq = rows.find(x => x.kind === '取得');
  ok(acq && acq.name === '役員 太郎' && /役員/.test(acq.note), '役員の資格取得届が出る＋備考「役員」: ' + (acq && acq.note));
});

T('★総点検是正★ 賞与支払届の支払年月日=未入力なら空＋要入力(月だけの値を出さない)', function () {
  A.state.month = '2026-07';
  const e = A.defEmp('賞与 太郎'); e.id = 'E_bns'; e.base = '300000';
  A.state.employees = [e];
  A.state.bonus = { payYm: '2026-07', payDay: '', byEmp: { E_bns: { amount: '500000' } } };
  const rows = A.bonusHarauRows();
  ok(rows.length === 1, '賞与対象1名');
  ok(rows[0].payDate === '', '支払日未入力→支払年月日は空(月だけの値を出さない): "' + rows[0].payDate + '"');
  ok(/賞与支払日を入力/.test(rows[0].note), '要入力を備考で案内');
  // 入力すればその値
  A.state.bonus.payDay = '2026-07-10';
  ok(A.bonusHarauRows()[0].payDate === '2026-07-10', '入力すれば支払年月日に反映');
});

T('資格取得・喪失届: 入社日=取得/退職日翌日=喪失・標準報酬・喪失日の月末年末繰上げ', function () {
  ok(A.ymdPlus1('2026-05-15') === '2026-05-16', '翌日: ' + A.ymdPlus1('2026-05-15'));
  ok(A.ymdPlus1('2026-05-31') === '2026-06-01', '月末→翌月1日: ' + A.ymdPlus1('2026-05-31'));
  ok(A.ymdPlus1('2026-12-31') === '2027-01-01', '年末→翌年1/1: ' + A.ymdPlus1('2026-12-31'));
  ok(A.ymdPlus1('2028-02-29') === '2028-03-01', 'うるう2/29→3/1: ' + A.ymdPlus1('2028-02-29'));
  ok(A.ymdPlus1('') === '', '空は空');
  A.state.month = '2026-07';
  const join = A.defEmp('入社 太郎'); join.id = 'E_join'; join.joinYmd = '2026-04-01'; join.taishokuYmd = ''; join.birthYmd = '1990-01-01';
  join.shaho = { mode: 'manual', manual: '300000' }; // 取得時見込み=標準報酬30万
  const leave = A.defEmp('退職 花子'); leave.id = 'E_leave'; leave.joinYmd = ''; leave.taishokuYmd = '2026-06-30'; leave.birthYmd = '1985-01-01';
  const yaku = A.defEmp('役員 一郎'); yaku.id = 'E_yaku2'; yaku.payType = '役員'; yaku.joinYmd = '2026-04-01';
  A.state.employees = [join, leave, yaku];
  const rows = A.shikakuRows(A.state.employees);
  const acq = rows.find(r => r.kind === '取得' && r.name === '入社 太郎');
  const loss = rows.find(r => r.kind === '喪失' && r.name === '退職 花子');
  ok(acq && acq.date === '2026-04-01', '取得日=入社日: ' + (acq && acq.date));
  ok(acq && acq.decH === 300000 && acq.decP === 300000, '取得の標準報酬=30万(見込み)');
  ok(loss && loss.date === '2026-07-01', '喪失日=退職日6/30の翌日=7/1: ' + (loss && loss.date));
  ok(loss && loss.reason === '退職等', '喪失理由=退職等');
  ok(rows.some(r => r.name === '役員 一郎' && r.kind === '取得' && /役員/.test(r.note)), '役員も被保険者=取得届に出る＋備考「役員」');
  const aoa = A.shikakuAoa(rows);
  ok(/資格取得届／資格喪失届/.test(aoa[0].join('')) && aoa[3].indexOf('資格取得日／喪失日') >= 0, 'Excelヘッダ公式項目');
  const arow = aoa.find(r => r.indexOf('入社 太郎') >= 0);
  ok(arow && arow[0] === '取得' && arow.indexOf('2026-04-01') >= 0 && arow.indexOf(300000) >= 0, '取得行に日付・標準報酬');
  const lrow = aoa.find(r => r.indexOf('退職 花子') >= 0);
  ok(lrow && lrow[0] === '喪失' && lrow.indexOf('2026-07-01') >= 0, '喪失行に喪失日');
  ok(!/個人番号|マイナンバー/.test(aoa[3].join('|')), '★列ヘッダにマイナンバー(個人番号)欄なし★');
});

T('休業手当60%割れ警告(C): 月給kyugyoで leavePay<0.4×基本給→黄警告 / 以上→なし / 時給は対象外', function () {
  const q = s => doc.querySelector(s), qa = s => [...doc.querySelectorAll(s)];
  A.state.employees = [A.defEmp('休業 太郎')];
  const e = A.state.employees[0];
  e.payType = '月給'; e.base = '250000'; e.workStatus = 'kyugyo';
  A.state.empFilter = 'all';                                   // 休業者は在籍中フィルタで隠れるので全員表示
  const id0 = e.id;
  A.state.open = {}; A.state.open[id0] = true; A.state.open['D' + id0] = true; A.state.open['DS' + id0 + 'zaiseki'] = true;
  const render = () => { q('.bn[data-scr="scr-settings"]').click(); const seg = q('#set-seg .seg-b[data-set="emp"]'); if (seg) seg.click(); };
  const w60 = () => qa('.cr-warn').some(x => /下回っている可能性/.test(x.textContent));
  e.leavePay = '90000'; render(); ok(w60(), 'leavePay90000(<0.4×25万=10万)で60%割れ警告あり');
  e.leavePay = '120000'; render(); ok(!w60(), 'leavePay120000(>10万)は警告なし(誤警告しない)');
  e.payType = '時給'; e.hourly = '1500'; e.leavePay = '10000'; render(); ok(!w60(), '時給は対象外=警告なし');
});

T('36協定 複数月80h平均警告: 履歴(state._otHist)＋当月で入力タブに黄警告(配線)', function () {
  const q = s => doc.querySelector(s), qa = s => [...doc.querySelectorAll(s)];
  A.state.employees = [A.defEmp('残業 太郎')];
  const e = A.state.employees[0];
  e.payType = '月給'; e.base = '300000'; e.warimashi = { mode: 'easy', otH: '90', otM: '0' };
  A.state.inputView = 'card'; A.state.empFilter = 'active';
  A.state.open = {}; A.state.open[e.id] = true;
  const go = () => { const b = q('.bn[data-scr="scr-input"]'); if (b) b.click(); };
  const has80 = () => qa('.cr-warn').some(x => /80時間.*36条|複数月平均80/.test(x.textContent));
  A.state._otHist = {}; go(); ok(!has80(), '履歴なし(当月90hのみ)は複数月80h警告を出さない');
  A.state._otHist = { [e.id]: [{ ym: '2026-04', otMin: 90 * 60, holidayMin: 0 }, { ym: '2026-05', otMin: 90 * 60, holidayMin: 0 }] };
  go(); ok(has80(), '履歴2ヶ月@90h＋当月90h=平均90>80で複数月80h警告あり');
});

T('K1 雇用形態: 業務委託に切替=控除ゼロ+偽装請負警告・従業員に戻すと回帰・例外0', function () {
  const q = s => doc.querySelector(s), qa = s => [...doc.querySelectorAll(s)];
  q('.bn[data-scr="scr-settings"]').click();
  const empSeg = q('#set-seg .seg-b[data-set="emp"]'); if (empSeg) empSeg.click();
  const e = A.state.employees[0];
  e.base = '300000'; e.payType = '月給'; e.employmentType = 'employee';
  A.state.open = A.state.open || {}; A.state.open[e.id] = true; A.state.open['D' + e.id] = true; // カード+詳細設定を開く
  empSeg.click();
  ok(A.compute(e).kojoTotal > 0, '従業員(既定)は法定控除あり');
  // 業務委託チップをクリック
  const cBtn = q('#emp-list [data-emptype="contractor"]'); ok(cBtn, '業務委託チップが存在');
  cBtn.click();
  ok(e.employmentType === 'contractor', 'フラグ=contractor');
  const r = A.compute(e);
  ok(r.kojoTotal === 0 && r.net === r.shikyuTotal, '業務委託=控除ゼロ・支給=支払額');
  ok(qa('#emp-list .cr-warn').some(x => /偽装請負/.test(x.textContent)), '偽装請負の黄警告が出る');
  ok(!q('#emp-list [data-dsub$=":shaho"]'), '社会保険サブセクションが消える(情報パネルに差替)');
  // 従業員に戻すと回帰
  const eBtn = q('#emp-list [data-emptype="employee"]'); ok(eBtn, '従業員チップが存在');
  eBtn.click();
  ok(e.employmentType === 'employee', 'フラグ=employee');
  ok(A.compute(e).kojoTotal > 0, '従業員に戻すとフル控除に回帰(回帰ゼロ)');
  ok(!qa('#emp-list .cr-warn').some(x => /偽装請負/.test(x.textContent)), '偽装請負警告が消える');
  ok(!!q('#emp-list [data-dsub$=":shaho"]'), '社会保険サブセクションが戻る');
});

/* ★前月の給与・累計を 読めた 状態を 作ってから★（YOMI-KARA-2A） */
A.state.bonus = { payYm: '2026-06', byEmp: {} }; await A.bonusYomu();
T('K1 業務委託は賞与でも控除ゼロ(社保0・源泉0=支給が手取り)', function () {
  const e = A.state.employees[0];
  A.state.bonus = { payYm: '2026-06', byEmp: {} };
  A.state.bonus.byEmp[e.id] = { amount: '500000' };
  e.employmentType = 'employee';
  ok(A.computeBonus(e).si.total > 0, '従業員の賞与は社保あり');
  e.employmentType = 'contractor';
  const r = A.computeBonus(e);
  ok(r.si.total === 0 && r.taxAmt === 0, '業務委託の賞与=社保0・源泉0');
  ok(r.net === r.totalGross - r.addKojoTotal, '手取り=総支給(控除ゼロ)');
  e.employmentType = 'employee'; // 後片付け
});

T('K2 期間分割: 10日締めで3期間・各期間の報酬明細・業務委託=控除ゼロ', function () {
  A.state.company.shimeMethod = 'ten'; A.state.month = '2026-06';
  const e = A.state.employees[0]; e.employmentType = 'contractor';
  e.dailyEntries = [
    { ymd: '2026-06-05', hm: '8:00', amount: '12000' }, { ymd: '2026-06-10', hm: '8:00', amount: '10000' }, // P1=22000
    { ymd: '2026-06-15', hm: '8:00', amount: '9000' },  // P2=9000
    { ymd: '2026-06-25', hm: '8:00', amount: '11000' }   // P3=11000
  ];
  ok(A.shimeSplit(), '締め方=分割あり');
  const ps = A.shimePeriods('2026-06'); ok(ps.length === 3, '10日締め=3期間');
  const p1 = A.buildDailyData(e, ps[0]);
  ok(p1.totalAmount === 22000 && p1.tax === 0 && p1.net === 22000, 'P1=控除ゼロ22000(支給=手取り)');
  ok(p1.periodMode && p1.contractor, '期間モード・業務委託フラグ');
  ok(A.buildDailyData(e, ps[1]).totalAmount === 9000, 'P2=9000');
  ok(A.buildDailyData(e, ps[2]).totalAmount === 11000, 'P3=11000');
  const doc = A.dailySlipDoc([p1, A.buildDailyData(e, ps[1]), A.buildDailyData(e, ps[2])].filter(d => d && d.days && d.days.length), '1col');
  ok((doc.match(/class="sheet"/g) || []).length === 3, '3期間の明細シート');
  ok(/業務委託/.test(doc) && /控除なし/.test(doc), '業務委託=控除なし表記');
  A.state.company.shimeMethod = 'monthly'; e.dailyEntries = []; e.employmentType = 'employee';
});

T('K2 期間分割: 従業員は概算の黄警告・業務委託は警告なし', function () {
  A.state.company.shimeMethod = 'ten'; A.state.month = '2026-06';
  const e = A.state.employees[0];
  e.employmentType = 'employee'; e.dailyEntries = [{ ymd: '2026-06-05', hm: '8:00', amount: '12000' }];
  const docE = A.dailySlipDoc([A.buildDailyData(e, A.shimePeriods()[0])], '1col');
  ok(/概算/.test(docE), '従業員=概算の注記');
  ok(/報\s*酬\s*明\s*細（概算）/.test(docE), '従業員=タイトルに（概算）で公式給与明細と区別(誤用防止)');
  ok(/月額でまとめて|月次/.test(docE), '社保/所得税は月次の説明');
  e.employmentType = 'contractor';
  const docC = A.dailySlipDoc([A.buildDailyData(e, A.shimePeriods()[0])], '1col');
  ok(!/概算/.test(docC), '業務委託=概算表記なし(正式な報酬明細)');
  A.state.company.shimeMethod = 'monthly'; e.dailyEntries = []; e.employmentType = 'employee';
});

/* ★日払いの 最後の 日に 翌年の 日付を 打って そのまま 印刷へ＝古い表の 黄警告が 印刷の 画面に 見える★（2026-11-04 候補③ taiketsu 止め1）
   日別の 欄は 打っても 描き直さない＝前は 印刷へ 来ても 一度も 見えなかった。社保・最賃の 古さを 外して 所得税の 年だけで 判じる。 */
T('印刷の画面：日払い 2027-12 の紙に 2028-01 の日（所得税の表が未収録）→黄警告・月次/同じ年/賞与の紙は出ない', function () {
  const zl = win.eval("Math.max.apply(null,Object.keys(ShotokuzeiDensan.PARAMS).filter(function(k){return /^\\d{4}$/.test(k);}).map(Number))");
  const q = s => doc.querySelector(s);
  ok(zl === 2027, '前提：所得税の 収録の 最新＝2027（変わったら 年を 直す）＝' + zl);
  win.eval("window.__keepStale={k:SHAKAIHOKEN_HYO.getKenko,g:SHAKAIHOKEN_HYO.getKaigo,s:SAITEI_CHINGIN.saiteiStale,e:KoyoHoken.employStale};"
    + "SHAKAIHOKEN_HYO.getKenko=function(){return Object.assign({},__keepStale.k.apply(this,arguments),{stale:false});};"
    + "SHAKAIHOKEN_HYO.getKaigo=function(){return Object.assign({},__keepStale.g.apply(this,arguments),{stale:false});};"
    + "SAITEI_CHINGIN.saiteiStale=function(){return false;};KoyoHoken.employStale=function(){return false;};"); // 雇用保険（11-06 候補⑥）も 古くない 事に＝所得税の 字だけを 見る
  const co = A.state.company, keepCyc = co.payCycle, keepRel = co.paydayRel, keepMon = A.state.month, keepMode = A.state.printMode, keepB = A.state.bonus;
  const e = A.state.employees[0];
  try {
    co.payCycle = 'daily'; co.paydayRel = 'current'; A.state.month = '2027-12'; A.state.printMode = 'monthly';
    A.state.bonus = { payYm: '2027-12', payDay: '2027-12-10', byEmp: {} }; // 支給日は 同じ 月で 入れる（空だと「支給日が 空」の 黄色が 出る・2026-11-04 深夜）。賞与の 紙で 出ない 訳を 明示（支給 2027-12＝収録済み・前の 試験の 残りに 頼らない＝設計前 taiketsu N6）
    e.dailyEntries = [{ ymd: '2027-12-27', hm: '8:00', amount: '12000' }, { ymd: '', hm: '', amount: '' }];
    const ins = () => [...doc.querySelectorAll('[data-dl$=":ymd"]')];
    const toPrint = () => { q('.bn[data-scr="scr-settings"]').click(); q('.bn[data-scr="scr-print"]').click(); return (q('#p-stale') || {}).innerHTML || ''; };
    ok(toPrint() === '', '前提：同じ年の 日だけ＝出ない');
    // 入力の 画面で 最後の 欄に 打つ（描き直さない 道）→ そのまま 印刷へ
    q('.bn[data-scr="scr-input"]').click();
    const box = ins().pop(); ok(box, '日別の 日付の 欄');
    // 金額と 時間も 打つ＝その日は 本当に 税で 表を 引く 行（金額0の 行で 出る 出しすぎ（taiketsu 任意A）に 頼らない）
    const put = (sel, v) => { const el = [...doc.querySelectorAll(sel)].pop(); ok(el, sel); el.value = v; el.dispatchEvent(new win.Event('input', { bubbles: true })); };
    put('[data-dl$=":hm"]', '8:00'); put('[data-dl$=":amount"]', '12000');
    box.value = '2028-01-04'; box.dispatchEvent(new win.Event('input', { bubbles: true }));
    ok(e.dailyEntries[1].ymd === '2028-01-04' && e.dailyEntries[1].amount === '12000' && e.dailyEntries[1].hm === '8:00', '打った 日付・金額・時間が 入った');
    ok(A.buildDailyData(e).days.length === 2, '2028-01-04 の 日も 税の 紙に 載る（＝表を 引く 行）');
    q('.bn[data-scr="scr-print"]').click();
    ok(/所得税額表/.test((q('#p-stale') || {}).innerHTML || ''), '印刷の 画面に 黄警告が 出ない');
    q('.pmode[data-pmode="bonus"]').click(); ok(q('#p-stale').innerHTML === '', '賞与の 紙では 出さない（賞与の 年は 支給月 2027-12＝収録済み・日払いの 日の 年は 見ない）');
    q('.pmode[data-pmode="monthly"]').click(); ok(/所得税額表/.test(q('#p-stale').innerHTML), '月次に 戻すと また 出る');
    e.dailyEntries[1].ymd = '2062-01-01'; ok(toPrint() === '', '対象月の 年±1 の 外＝打ち間違い＝表も 動かない＝出ない');
    e.dailyEntries[1].ymd = '2028-01-04'; co.payCycle = 'monthly'; ok(toPrint() === '', '月次の 会社は 日の 年を 見ない');
  } finally {
    co.payCycle = keepCyc; co.paydayRel = keepRel; A.state.month = keepMon; A.state.printMode = keepMode; A.state.bonus = keepB; e.dailyEntries = [];
    win.eval("SHAKAIHOKEN_HYO.getKenko=__keepStale.k;SHAKAIHOKEN_HYO.getKaigo=__keepStale.g;SAITEI_CHINGIN.saiteiStale=__keepStale.s;KoyoHoken.employStale=__keepStale.e;delete window.__keepStale;");
  }
});

/* ★賞与の 古い表の 黄警告＝支給月（payYm）で 見て 賞与の 画面と 印刷の 賞与の 紙に 出す★（2026-11-04 夜）
   前は 賞与の 画面は #input-list ごと 隠れて 警告が 一つも 出ず、印刷の 賞与の 紙は #p-stale 空＝
   対象月 2027-12・支給 2028-01 で 賞与の 所得税は 黙って 令和9の 表。社保・最賃の 古さを 外して 賞与の 税の 年だけで 判じる。 */
T('賞与の画面と印刷：支給 2028-01（賞与の所得税の表が未収録）→黄警告・支給 2027-12 と月次の紙は出ない', function () {
  const q = s => doc.querySelector(s);
  ok(win.eval("Math.max.apply(null,Object.keys(ShoyoZei.KOU_BY_YEAR).map(Number))") === 2027, '前提：賞与の 表の 収録の 最新＝2027（変わったら 年を 直す）');
  win.eval("window.__keepStale={k:SHAKAIHOKEN_HYO.getKenko,g:SHAKAIHOKEN_HYO.getKaigo,s:SAITEI_CHINGIN.saiteiStale,e:KoyoHoken.employStale};"
    + "SHAKAIHOKEN_HYO.getKenko=function(){return Object.assign({},__keepStale.k.apply(this,arguments),{stale:false});};"
    + "SHAKAIHOKEN_HYO.getKaigo=function(){return Object.assign({},__keepStale.g.apply(this,arguments),{stale:false});};"
    + "SAITEI_CHINGIN.saiteiStale=function(){return false;};KoyoHoken.employStale=function(){return false;};"); // 雇用保険（11-06 候補⑥）も 古くない 事に＝所得税の 字だけを 見る
  const co = A.state.company, keepRel = co.paydayRel, keepCyc = co.payCycle, keepMon = A.state.month, keepMode = A.state.printMode, keepIn = A.state.inputMode, keepB = A.state.bonus;
  const ji = (sel) => String((q(sel) || {}).innerHTML || '').replace(/<[^>]+>/g, '');
  try {
    co.payCycle = 'monthly'; co.paydayRel = 'current'; A.state.month = '2027-12'; A.state.printMode = 'monthly';
    A.state.bonus = { payYm: '2028-01', payDay: '', byEmp: {} };
    q('.bn[data-scr="scr-input"]').click(); q('.imode[data-imode="bonus"]').click();
    ok(A.state.inputMode === 'bonus', '賞与の 入力に 切り替わった');
    ok(/賞与の所得税の表の 2028年分（支給月の年）/.test(ji('#bonus-view')), '賞与の 画面に 黄警告が 出ない＝' + ji('#bonus-view').slice(0, 120));
    q('.bn[data-scr="scr-print"]').click(); q('.pmode[data-pmode="bonus"]').click();
    ok(/賞与の所得税の表の 2028年分（支給月の年）/.test(ji('#p-stale')), '印刷の 賞与の 紙に 黄警告が 出ない＝' + ji('#p-stale'));
    q('.pmode[data-pmode="monthly"]').click(); ok(ji('#p-stale') === '', '月次の 紙（対象月 2027-12 当月払い＝収録済み）は 出ない＝' + ji('#p-stale'));
    A.state.bonus.payYm = '2027-12'; A.state.bonus.payDay = '2027-12-10'; // 同じ 月の 支給日（空の 黄色を 混ぜない）
    q('.pmode[data-pmode="bonus"]').click(); ok(ji('#p-stale') === '', '支給 2027-12（収録済み）の 賞与の 紙は 出ない');
    q('.bn[data-scr="scr-input"]').click(); ok(!/未収録/.test(ji('#bonus-view')), '支給 2027-12 の 賞与の 画面は 出ない');
    // 支給日の 欄に 翌年の 日を 打つ（支給月の 箱は 触らない）＝ずれの 黄警告が 賞与の 画面と 印刷の 賞与の 紙に 出る（設計前 taiketsu S2）
    const pd = q('#bonus-view [data-bn="payDay"]'); ok(pd, '支給日の 欄');
    pd.value = '2028-01-08'; pd.dispatchEvent(new win.Event('change', { bubbles: true })); // 賞与の 欄は change で 描き直す（app.js inScr の change）
    ok(A.state.bonus.payDay === '2028-01-08', '打った 支給日が 入った');
    ok(/支給日（2028-01-08）と 賞与支給月（2027-12）の 月が 違います/.test(ji('#bonus-view')), '賞与の 画面に ずれの 黄警告が 出ない');
    q('.bn[data-scr="scr-print"]').click(); q('.pmode[data-pmode="bonus"]').click();
    ok(/支給日（2028-01-08）と 賞与支給月（2027-12）の 月が 違います/.test(ji('#p-stale')), '印刷の 賞与の 紙に ずれの 黄警告が 出ない');
  } finally {
    co.paydayRel = keepRel; co.payCycle = keepCyc; A.state.month = keepMon; A.state.printMode = keepMode; A.state.bonus = keepB;
    const mb = q('.imode[data-imode="' + (keepIn || 'monthly') + '"]'); if (mb) mb.click();
    const pm = q('.pmode[data-pmode="' + (keepMode || 'monthly') + '"]'); if (pm) pm.click();
    win.eval("SHAKAIHOKEN_HYO.getKenko=__keepStale.k;SHAKAIHOKEN_HYO.getKaigo=__keepStale.g;SAITEI_CHINGIN.saiteiStale=__keepStale.s;KoyoHoken.employStale=__keepStale.e;delete window.__keepStale;");
  }
});

/* ★賞与の 支給日が 空＝紙の 支給日は 空・黄色で 入れてもらう★（2026-11-04 深夜）
   前は 空だと 月次の 対象月の 支払日（令和8年11月25日 等）が 賞与の 紙・Excel・Web明細に 出ていた（shoyo-kami-hizuke ③）。
   紙を 空に した 代わりに、賞与の 画面と 印刷の 賞与の 紙で 気づけるように する（設計前 taiketsu 任意2）。 */
T('賞与の画面と印刷：支給日が空→黄色「賞与の支給日が空です」・金額0の月は出ない・入れたら消える・月次の紙は出ない', function () {
  const q = s => doc.querySelector(s);
  const ji = (sel) => String((q(sel) || {}).innerHTML || '').replace(/<[^>]+>/g, '');
  const keepMon = A.state.month, keepMode = A.state.printMode, keepIn = A.state.inputMode, keepB = A.state.bonus;
  const JI = /賞与の 支給日が 空です/;
  try {
    A.state.month = '2026-06'; A.state.bonus = { payYm: '2026-06', payDay: '', byEmp: {} };
    /* ★賞与を 払わない 月（金額が 1人も 無い）は 出さない★（差分 taiketsu 任意1・司さん 11-04「いちいち出すなや」）＝作りたての 支給日は 空 */
    q('.bn[data-scr="scr-input"]').click(); q('.imode[data-imode="bonus"]').click();
    ok(!JI.test(ji('#bonus-view')), '金額が 1人も 無いのに 賞与の 画面に 空の 黄色が 出た');
    q('.bn[data-scr="scr-print"]').click(); q('.pmode[data-pmode="bonus"]').click();
    ok(!JI.test(ji('#p-stale')), '金額が 1人も 無いのに 印刷の 賞与の 紙に 空の 黄色が 出た');
    A.state.bonus.byEmp[A.state.employees[0].id] = { amount: '300000', prevAfter: '', ytd: '', addShikyu: [], addKojo: [] };
    q('.bn[data-scr="scr-input"]').click(); q('.imode[data-imode="monthly"]').click(); q('.imode[data-imode="bonus"]').click();
    ok(JI.test(ji('#bonus-view')), '賞与の 画面に 空の 黄色が 出ない＝' + ji('#bonus-view').slice(0, 120));
    q('.bn[data-scr="scr-print"]').click(); q('.pmode[data-pmode="bonus"]').click();
    ok(JI.test(ji('#p-stale')), '印刷の 賞与の 紙に 空の 黄色が 出ない＝' + ji('#p-stale'));
    ok(A.buildBonusPeople(A.state.employees)[0].payDate === '', '紙の 支給日は 空');
    q('.pmode[data-pmode="monthly"]').click(); ok(!JI.test(ji('#p-stale')), '月次の 紙には 出さない');
    A.state.bonus.payDay = '2026-06-30';
    q('.pmode[data-pmode="bonus"]').click(); ok(!JI.test(ji('#p-stale')), '入れたら 印刷の 黄色は 消える');
    q('.bn[data-scr="scr-input"]').click(); ok(!JI.test(ji('#bonus-view')), '入れたら 画面の 黄色は 消える');
  } finally {
    A.state.month = keepMon; A.state.printMode = keepMode; A.state.bonus = keepB;
    const mb = q('.imode[data-imode="' + (keepIn || 'monthly') + '"]'); if (mb) mb.click();
    const pm = q('.pmode[data-pmode="' + (keepMode || 'monthly') + '"]'); if (pm) pm.click();
  }
});

/* ★賞与の 印刷・Excel・人の 選びは 支給月（payYm）の 在籍で 選ぶ★（2026-11-06 止め5）
   前は 対象月（state.month）で 選んでいた＝対象月 2026-11・支給 2026-12 だと、12月入社の 人の 賞与の 紙が 出ず、
   11月退職の 人の 賞与の 紙が 出た（Web明細・振込・賞与の 画面は 前から 支給月）。 */
await TM('賞与の印刷・Excel・人の選び：支給月の在籍で選ぶ（12月入社は出る・11月退職は出ない）・月次は対象月のまま', async function () {
  const q = s => doc.querySelector(s);
  const e0 = A.defEmp('支給月 入社'), e1 = A.defEmp('対象月 退職'); e0.base = '300000'; e1.base = '300000';
  e0.id = 'sk5-nyusha'; e1.id = 'sk5-taishoku'; // ★uid は 同じ ミリ秒だと 重なる（別の 件）＝試験では 分けて 置く★
  const keep = { mon: A.state.month, mode: A.state.printMode, b: A.state.bonus, emps: A.state.employees, x: win.PayslipXlsx, pid: A.state._printEmpId };
  const opts = () => Array.from(q('#p-emp').options).map(o => o.textContent);
  const frame = () => String(q('#frame').srcdoc || '');
  let xl = null;
  try {
    A.state.employees = [e0, e1]; A.state.month = '2026-11'; A.state._printEmpId = null;
    e0.joinYmd = '2026-12-01'; e1.taishokuYmd = '2026-11-20';
    A.state.bonus = { payYm: '2026-12', payDay: '2026-12-10', byEmp: {} };
    A.state.bonus.byEmp[e0.id] = { amount: '300000', prevAfter: '', ytd: '', addShikyu: [], addKojo: [] };
    A.state.bonus.byEmp[e1.id] = { amount: '200000', prevAfter: '', ytd: '', addShikyu: [], addKojo: [] };
    win.PayslipXlsx = { download: function (people) { xl = people.map(p => p.name); } };
    q('.bn[data-scr="scr-print"]').click(); q('.pmode[data-pmode="bonus"]').click(); await A.bonusYomu();   // 前月の給与・累計を 読めた 状態（YOMI-KARA-2A）
    ok(opts().includes(e0.name) && !opts().includes(e1.name), '賞与の 人の 選びが 支給月の 在籍で ない＝' + opts().join('/'));
    ok(!q('#b-webpub').disabled, '賞与に 切り替えても「Web明細で公開」が 月次の 未確定の まま 押せない＝' + q('#b-webpub').textContent); // 差分 taiketsu 任意1＝切り替えで 描き直さない 同じ形
    ok(frame().includes(e0.name) && !frame().includes(e1.name), '賞与の 紙が 支給月の 在籍で ない（12月入社が 出る・11月退職が 出ない）');
    q('#b-xlsx').click();
    ok(xl && xl.includes(e0.name) && !xl.includes(e1.name), '賞与の Excel が 支給月の 在籍で ない＝' + JSON.stringify(xl));
    q('.pmode[data-pmode="monthly"]').click();
    ok(!opts().includes(e0.name) && opts().includes(e1.name), '月次の 人の 選びは 対象月の 在籍＝' + opts().join('/'));
    ok(q('#b-webpub').disabled && /先に今月を確定/.test(q('#b-webpub').textContent), '月次に 戻すと 未確定の 月は 公開を 押せない＝' + q('#b-webpub').textContent);
    ok(!frame().includes(e0.name) && frame().includes(e1.name), '月次の 紙は 対象月の 在籍');
    /* 1人を 選んだまま 切り替える（taiketsu 任意2）＝支給月に 居ない 人なら「全員」に 落ちて 覚えを 捨てる（黙って 別の人に ならない） */
    const sel = q('#p-emp'); sel.value = '1'; sel.dispatchEvent(new win.Event('change', { bubbles: true }));
    ok(A.state._printEmpId === e1.id && frame().includes(e1.name), '月次で 11月退職の 人を 選べた');
    q('.pmode[data-pmode="bonus"]').click();
    ok(sel.value === '__all' && A.state._printEmpId === null, '支給月に 居ない 人の 選びが 残った＝' + sel.value + '/' + A.state._printEmpId);
    ok(frame().includes(e0.name) && !frame().includes(e1.name), '切り替えた 後の 賞与の 紙が 支給月の 在籍で ない');
    /* 0枚の 門（taiketsu 任意1）＝支給月に 誰も 居ない 賞与は「対象者なし」（対象月に 居ても） */
    A.state.bonus.payYm = '2026-10'; e0.joinYmd = '2027-06-01'; A.state.bonus.byEmp = {}; // 支給 2026-10＝入社 2027-06 も 9月退職も 居ない（対象月 2026-09 には 9月退職が 居る）
    e1.taishokuYmd = '2026-09-30'; A.state.month = '2026-09';
    q('.pmode[data-pmode="bonus"]').click(); q('.bn[data-scr="scr-input"]').click(); q('.bn[data-scr="scr-print"]').click(); // 印刷の 画面を 描き直す（ボタンの 字は ここで 同期に 決まる）
    ok(/対象者なし/.test(q('#b-print').textContent), '支給月に 誰も 居ない 賞与の 印刷の 理由＝' + q('#b-print').textContent);
  } finally {
    A.state.month = keep.mon; A.state.printMode = keep.mode; A.state.bonus = keep.b; A.state._printEmpId = keep.pid;
    A.state.employees = keep.emps; win.PayslipXlsx = keep.x;
    const pm = q('.pmode[data-pmode="' + (keep.mode || 'monthly') + '"]'); if (pm) pm.click();
  }
});

/* ★人の id は 続けて 作っても 重ならない★（2026-11-06）
   前は uid が 時刻（ミリ秒）だけ＝CSV の 一括取込（applyMigrationRows）で 何人 入れても 全員 同じ id（chromium で 2・5・30行 とも 1通り）。
   賞与（bonus.byEmp）・確定（confirmed）・明細の employee_id が 人ごとに 分かれず、倉庫の upsert（id が キー）も 同じ キーが 重なる。 */
T('CSV の一括取込：30人を入れても id は30通り・給与パターンの id も重ならない', function () {
  const keep = A.state.employees, keepP = A.state.payPatterns;
  try {
    A.state.employees = [];
    const rows = []; for (let i = 0; i < 30; i++) rows.push({ name: '取込 ' + i, no: '', birthYmd: '', fuyou: '', hourly: '', base: '200000', commute: '', residentTax: '', pref: '', shikyu: [], prev: null });
    A.applyMigrationRows(rows);
    const ids = A.state.employees.map(e => e.id);
    ok(ids.length === 30 && new Set(ids).size === 30, '取り込んだ 30人の id が ' + new Set(ids).size + '通り');
    const many = []; for (let i = 0; i < 50; i++) many.push(A.defEmp('x').id);
    ok(new Set(many).size === 50, 'defEmp を 続けて 50回＝id ' + new Set(many).size + '通り');
    const pats = []; for (let i = 0; i < 20; i++) pats.push(A.makePayPattern(A.defEmp('p'), 'パ' + i).id);
    ok(new Set(pats).size === 20, '給与パターンを 続けて 20回＝id ' + new Set(pats).size + '通り');
  } finally { A.state.employees = keep; A.state.payPatterns = keepP; }
  /* ★お金の 道★＝先月つきの 行を 取り込むと 先月の 明細を 保存する（行キー ps_年月_id）＝id が 重なると 倉庫で 1行に 上書き（taiketsu 11-06 で 測った） */
  const keepE = A.state.employees, keepS = win.Store, rec = [];
  try {
    A.state.employees = [];
    win.Store = { savePayslip: (ym, eid, d) => { rec.push('ps_' + ym + '_' + eid); return Promise.resolve(); } };
    A.applyMigrationRows([0, 1, 2].map(i => ({ name: '先月 ' + i, no: '', birthYmd: '', fuyou: '', hourly: '', base: '200000', commute: '', residentTax: '', pref: '', shikyu: [], prev: { net: String(100000 + i * 1111), gross: '0', kojoTotal: '0', kojo: [] } })));
    ok(rec.length === 3 && new Set(rec).size === 3, '先月の 明細の 行キーが ' + new Set(rec).size + '通り（' + rec.length + '回）');
  } finally { A.state.employees = keepE; win.Store = keepS; }
});

T('K3 源泉区分の配線: 業務委託で該当区分=明細に源泉・非該当(代行)=控除ゼロ', function () {
  const e = A.state.employees[0];
  e.employmentType = 'contractor'; e.houshuKubun = 'none'; A.state.month = '2026-06';
  ok(A.compute(e).kojoTotal === 0, '非該当(代行)=控除ゼロ(支給=支払額)');
  e.houshuKubun = 'ippan';
  const r = A.compute(e);
  ok(r.kojo.some(k => /源泉/.test(k.label) && k.value > 0), '一般/士業=源泉徴収税が控除に載る');
  ok(r.net === r.shikyuTotal - r.kojoTotal, '手取り=支給−源泉');
  e.houshuKubun = 'none'; e.employmentType = 'employee'; // 後片付け
});

T('修正A 新規従業員ひな型=決めつけ金額なし(基本給/時給/通勤/住民税/住宅手当が空・骨組みは維持)', function () {
  const e = A.defEmp('テスト');
  ok(e.base === '' && e.hourly === '' && e.commute === '' && e.residentTax === '', '金額既定(基本給/時給/通勤/住民税)が空');
  ok(e.shikyu.length === 1 && e.shikyu[0].label === '基本給' && e.shikyu[0].value === '', 'shikyu=基本給(空)のみ・住宅手当なし');
  /* ★2026-08-09 変更: pref(都道府県)は骨組みから外した★
     県が最初から入っていると「東京」で黙って計算が通る（健保率は県ごとに違い、
     空だと最賃の判定も動かない＝実測）。だから ★県は「未選択」で始めて、選ぶまで確定させない★
     形にした（黄色＋確定ボタンを止める）。ここを 'tokyo' に戻すと守りが効かない状態に逆戻りする。 */
  ok(e.payType === '月給' && e.taxClass === 'ko' && e.fuyou === '1', '骨組み(payType/taxClass/fuyou)維持');
  ok(e.pref === '', '★県は未選択で始める（勝手に東京にしない）');
  ok(Array.isArray(e.kintai) && e.kintai.length === 3, 'kintai骨組み維持');
});

T('修正C 業務委託の源泉=課税支給のみ(非課税通勤を除外・住宅手当は対象)', function () {
  const e = A.defEmp('委託C');
  e.employmentType = 'contractor'; e.houshuKubun = 'ippan';
  e.shikyu = [{ label: '報酬', value: '500000' }, { label: '住宅手当', value: '50000' }, { label: '通勤手当', value: '20000', hikazei: true }];
  A.state.employees.push(e); A.state.month = '2026-06';
  const r = A.compute(e);
  const g = r.kojo.filter(k => /源泉/.test(k.label)).reduce((a, k) => a + k.value, 0);
  ok(g === 56155, '源泉=課税支給55万(報酬50万+住宅5万・通勤2万は除外)×10.21%=56,155 (got ' + g + ')');
  A.state.employees.pop();
});

T('UI操作を通してJS例外・window.error が0', function () {
  ok(errs.length === 0, '例外あり: ' + errs.join(' | '));
});

console.log('  (クリックしたボタン ' + clicked + ' / 除外(破壊DL印刷公開) ' + skipped + ')');
/* ★★免除は 黙って 増えない／黙って 残らない★★（2026-09-18）
   ⑴ ★本数が 決め打ちと 合う★＝1つ 足したら 赤（訳を 書いて 決め打ちも 直す）
   ⑵ ★どの 免除が 何回 効いたか を 毎回 出す★＝★0回の 免除＝もう 要らないかも しれない★
      （★赤には しない★＝画面が 変われば 0回に なる事は 在る／ただし ★黙らせない★） */
T('★押さない 物の 名簿が 決め打ちと 合う（免除は 黙って 増えない）', function () {
  ok(OSANAI_JI.length === OSANAI_HONSU,
    '★字の 免除 ' + OSANAI_JI.length + '本／決め打ち ' + OSANAI_HONSU + '本★＝増やすなら 訳を 書いて 決め打ちも 直す');
  ok(OSANAI_SHIRUSHI.length === OSANAI_SHIRUSHI_HONSU,
    '★印の 免除 ' + OSANAI_SHIRUSHI.length + '本／決め打ち ' + OSANAI_SHIRUSHI_HONSU + '本★');
  ok(OSANAI_JI.every(function (m) { return m.naze && m.naze.length > 3; }), '★訳の 無い 免除が 在る★');
  ok(OSANAI_SHIRUSHI.every(function (m) { return m.naze && m.naze.length > 3; }), '★訳の 無い 免除が 在る（印）★');
});
{
  const zen = OSANAI_JI.map(function (m) { return m.ji; }).concat(OSANAI_SHIRUSHI.map(function (m) { return m.na; }));
  const kiita = zen.filter(function (k) { return OSANAI_KAZU[k]; });
  const kikanai = zen.filter(function (k) { return !OSANAI_KAZU[k]; });
  console.log('  ★免除 ' + zen.length + '本／効いた ' + kiita.length + '本★ … '
    + kiita.map(function (k) { return k + ' ' + OSANAI_KAZU[k] + '回'; }).join(' / '));
  /* ★★『0回』の 訳は 4つ 在る★★（2026-09-19 に 割り切った）
       ①効いた ②順番に 食われた（先の 印が 当たる） ③届いて いなかった（畳み・画面）
       ★④倉庫から 描く 物★＝★この 紙では 原理的に 出ない★（21行 … `win.fetch` を わざと 断る）
     ⇒ ★『ここでは 見ない』だけだと『どこでも 見て いない』と 区別が 付かない★ので
        ★どこで 見て いるかも 一緒に 書く★。 */
  console.log('  ★この 紙では 出ない 物★ … ★倉庫から 描く 物★（通信を 切って います・21行）'
    + '＝★実ブラウザの 測り（kyuyo/tests/*-ui.mjs）で 見て います★'
    + '（例＝`data-link`＝Web明細の リンクを 写す … 2026-09-19 に `scr-print` で 押して 確かめた）');
  console.log('  ★1回も 効かなかった 免除 ' + kikanai.length + '本★ … ' + (kikanai.join(' / ') || '（無し）')
    + '（★赤には しません／要らないかを 見る 材料★）');
}
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
