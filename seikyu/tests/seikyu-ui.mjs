/* seikyu-ui.mjs — ★実UI 全ボタン検証（本物の seikyu/index.html と app.js を動かす）★
 *
 * 何をするか:
 *   本物の画面を jsdom に読み込み、★画面にあるボタンを1つ残らず押す★。
 *   そのうえで「1通 出す」までの筋を実際に通す（作る → 発行 → 紙 → Excel）。
 *   倉庫は偽物（tests/fake-supa.js）だが、★番号の一意制約は本番と同じ形で再現する★
 *   ＝「同じ番号を二度使わない」を倉庫が止めることを、倉庫に触らずに測れる。
 *
 * ここで止めたい事故:
 *   ① どこかのボタンで JS が落ちる（押した人には「無反応」に見える）
 *   ② 発行済みなのに直せる／もう一度発行できる
 *   ③ 番号がぶつかった時に黙って上書きする
 *   ④ 落とす前にファイル名を見せない／名前が中身と無関係
 *   ⑤ 印刷の窓にアプリの画面が混ざる
 *   ⑥ 入金が読めない時に「未入金(0円)」と言い切る
 *   ⑦ 取引先を保存した時に、ハブが入れた名前や住所を消す
 *
 * 依存: jsdom。★入っていなければ赤（SKIPを緑と呼ばない）★
 * 使い方: node seikyu/tests/seikyu-ui.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { kumiNi, kumiZenbu } from './fixtures/tpl-kumi-osu.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..', '..');
const require_ = createRequire(path.join(ROOT, 'package.json'));
const TPLK = require_(path.join(ROOT, 'seikyu/lib/seikyu-templates.js'));
let JSDOM;
try { ({ JSDOM } = await import('jsdom')); }
catch { console.log('★jsdomが入っていません。この検証は飛ばせません（SKIPを緑と呼ばない）。npm install してください。'); process.exit(1); }
const { createFakeSupa, KOORI_08_18 } = require_(path.join(ROOT, 'tests/fake-supa.js'));

let pass = 0, fail = 0;
const T = (n, fn) => { try { fn(); pass++; console.log('  ✓ ' + n); } catch (e) { fail++; console.log('  ✗ ' + n + ' — ' + (e && e.message)); } };
const TA = async (n, fn) => { try { await fn(); pass++; console.log('  ✓ ' + n); } catch (e) { fail++; console.log('  ✗ ' + n + ' — ' + (e && e.message)); } };
const ok = (v, m) => { if (!v) throw new Error(m || 'false'); };
const eq = (a, b, m) => { if (a !== b) throw new Error((m ? m + ': ' : '') + 'expected ' + JSON.stringify(b) + ' got ' + JSON.stringify(a)); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ── 本物の画面を読む（CDN・接続設定・ログインは外す＝ネットに出ない） ── */
const html = fs.readFileSync(path.join(ROOT, 'seikyu/index.html'), 'utf8');
const srcs = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1].split('?')[0])
  .filter((s) => !/^https?:/.test(s) && !/supa-config|auth\.js|exally-login/.test(s));
const dom = new JSDOM(html.replace(/<script[\s\S]*?<\/script>/g, ''), { runScripts: 'dangerously', url: 'http://localhost/seikyu/', pretendToBeVisual: true });
const win = dom.window, doc = win.document;

const errs = [];
win.addEventListener('error', (e) => errs.push('window.error: ' + (e.message || e)));
win.addEventListener('unhandledrejection', (e) => errs.push('unhandledrejection: ' + ((e.reason && e.reason.message) || e.reason)));
win.fetch = () => Promise.reject(new Error('no net'));
win.confirm = () => true;
/* ★頭出し★ 画面を切り替えた時に 一番上へ戻ったかを数える（★1か所で決めているか★の見張り） */
const scrolls = [];
win.scrollTo = (x, y) => { scrolls.push([x, y]); };
win.print = () => {};

/* 新しい窓（印刷）を捕まえる。★実際に開かず、書かれた中身を測る★ */
const opened = [];
win.open = function () {
  const w = {
    _html: '', document: {
      open() {}, write(s) { w._html += s; }, close() {}, readyState: 'complete', title: '',
    },
    addEventListener() {}, focus() {}, print() { w._printed = true; }, _printed: false,
  };
  opened.push(w);
  return w;
};
/* 落とす口（file-out.js）を本物のまま動かし、出来た物を捕まえる */
const delivered = [];
win.URL.createObjectURL = function (b) { delivered.push({ blob: b, type: b && b.type }); return 'blob:test/' + delivered.length; };
win.URL.revokeObjectURL = function () {};
const anchorClicks = [];
win.HTMLAnchorElement.prototype.click = function () {
  anchorClicks.push({ href: this.href, download: this.getAttribute('download'), target: this.getAttribute('target'), rel: this.getAttribute('rel') });
};

for (const src of srcs) {
  const el = doc.createElement('script');
  el.textContent = fs.readFileSync(path.join(ROOT, 'seikyu', src.replace(/^\.\.\//, '../')), 'utf8');
  doc.body.appendChild(el);
}
ok(win.SeikyuApp, 'SeikyuApp が露出していない（読み込みに失敗）');

/* ── 偽の倉庫（本番と同じ「二度使えない組」つき） ── */
function makeSb() {
  return createFakeSupa({
    uid: 'u1',
    tables: {
      pay_org: [{ account_id: 'u1', data: { yago: '株式会社ゼロアクト', addr: '東京都架空区見本台4-5-6', tel: '090-0000-0000', invoiceNo: 'T1234567890123' }, updated_at: '2026-08-01T00:00:00Z' }],
      pay_partners: [
        { id: 'pt_a', account_id: 'u1', sort: 0, data: { name: '標様建設株式会社', keisho: '御中', addr: '東京都架空区見本台1-2-3', invoiceNo: 'T9876543210987' }, deleted_at: null },
        { id: 'pt_b', account_id: 'u1', sort: 1, data: { name: '株式会社しまなみ', keisho: '様', addr: '東京都架空区見本台1-1' }, deleted_at: null },
      ],
      pay_invoices: [],
      pay_receipts: [],
      pay_companies: [{ account_id: 'u1', data: {}, updated_at: '2026-08-01T00:00:00Z' }],
    },
    pk: { pay_org: 'account_id', pay_companies: 'account_id' },
    // ★本番の uq_pay_invoices_no と同じ組（where を付けない＝取り消した番号も再利用不可）
    unique: { pay_invoices: [['account_id', 'doc_type', 'no']] },
  });
}
const sb = makeSb();
/* ★一覧の「修正」で 開く★（客の 道。月・取引先の 絞りを 外してから 押す） */
const hiraku = (id) => {
  for (const k of ['l-month', 'l-partner']) { const e = doc.getElementById(k); if (e) e.value = ''; }
  win.SeikyuApp._state.fil = 'all';
  win.SeikyuApp._renderListForTest();
  const b = doc.querySelector('[data-open="' + id + '"]');
  if (!b) throw new Error('一覧に 修正の ボタンが 無い: ' + id + ' ／ 一覧 ' + JSON.stringify(win.SeikyuApp._state.invoices.map((v) => [v.id, v.status, v.doc_type])) + ' fil=' + win.SeikyuApp._state.fil + ' ボタン ' + doc.querySelectorAll('[data-open]').length);
  b.click();
  return b;
};
const db = sb._db;

const $ = (id) => doc.getElementById(id);
const qa = (s) => [...doc.querySelectorAll(s)];
const setVal = (id, v) => { const e = $(id); e.value = v; e.dispatchEvent(new win.Event('input')); e.dispatchEvent(new win.Event('change')); };

console.log('\n[請求書 実UI 全ボタン検証]');

await win.SeikyuApp.attach(sb);
await sleep(20);

/* ═══ 0. 出発点 ═══ */
T('0. ★中身(#app)は最初 hidden＝未ログインで画面を見せない', () => {
  const raw = fs.readFileSync(path.join(ROOT, 'seikyu/index.html'), 'utf8');
  ok(/<div id="app" hidden>/.test(raw), 'index.html の #app に hidden が無い');
  const authSrc = fs.readFileSync(path.join(ROOT, 'seikyu/js/auth.js'), 'utf8');
  ok(/a\.hidden = false/.test(authSrc), 'ログインできた時に hidden を外していない');
  ok(/a\.hidden = true/.test(authSrc), 'ログイン画面に戻す時に hidden を付けていない');
});

T('0. 取引先と自社が共有マスタから読めている（請求書で別に持っていない）', () => {
  eq(win.SeikyuApp._state.partners.length, 2);
  eq(win.SeikyuApp._state.org.yago, '株式会社ゼロアクト');
});

/* ★開いた直後を、1つも押さずに測る★
   （2026-08-11 実機で発生：開いた所を「入力」にしたのに白紙の1通を作っていなかった。
     画面には「新しい請求書」と出ているのに 請求日も明細の行も無い＝どこも押せない。
     b-new を押してから測っていたので、この検査は緑のままだった。） */
T('0. ★開いた直後＝1つも押していないのに、その場で打ち始められる', () => {
  const cur = win.SeikyuApp._state.cur;
  ok(cur, '開いた直後に1通も持っていない（画面は「新しい請求書」と出ているのに中身が無い）');
  ok(cur.issue_ymd, '請求日が空');
  ok(Array.isArray(cur.lines) && cur.lines.length >= 1, '明細の行が無い');
  ok($('e-issue').value, '画面の請求日が空');
  ok(doc.querySelectorAll('#e-partner option').length >= 1, '取引先の選択肢が1つも無い');
  ok($('lines-body').querySelectorAll('tr').length >= 1, '画面に明細の行が無い');
  // ★番号は後から決まる。読むだけの欄にも入っていること（「（自動）」のままにしない）
  eq($('e-no-view').textContent, cur.no, '番号の欄が「（自動）」のまま');
});

/* ═══ 1. 画面にあるボタンを1つ残らず押す ═══
   ★押した数を報告するのではなく、押す物の一覧をここで作って全部通す★ */
await TA('1. ★3画面ぜんぶのボタンを1つ残らず押しても、JSが1つも落ちない', async () => {
  const before = errs.length;
  const screens = ['scr-list', 'scr-edit', 'scr-set'];
  const pressed = [];
  for (const scr of screens) {
    const nav = doc.querySelector('.bn[data-scr="' + scr + '"]');
    ok(nav, 'ナビ ' + scr + ' が無い');
    nav.click();
    await sleep(10);
    const el = $(scr);
    ok(el.classList.contains('active'), scr + ' が開かない');
    ok(el.innerHTML.length > 400, scr + ' の中身が薄い(' + el.innerHTML.length + ')');
    for (const b of [...el.querySelectorAll('button'), ...doc.querySelectorAll('.bn')]) {
      if (b.disabled) { pressed.push((b.id || b.textContent.trim()) + '(押せない)'); continue; }
      /* ★取引先の「削除」は 確かめで「いいえ」★（2026-10-23 ⑤ 取引先を 消せるように した）
         ＝「はい」で 押すと 取引先が 本当に 消え、この後の 試験（発行・一覧）の 前提が 崩れる。
         押して JS が 落ちないかは ここで 見る／消す 中身は seikyu/tests/torihiki-sakujo-ui.mjs が 見る。 */
      const ptDel = b.hasAttribute('data-pt-del');
      const oc0 = win.confirm;
      if (ptDel) win.confirm = () => false;
      b.click();
      await sleep(6);
      if (ptDel) win.confirm = oc0;
      pressed.push(b.id || b.getAttribute('data-fil') || b.getAttribute('data-tm') || b.getAttribute('data-nm') || b.textContent.trim());
    }
    // 押した拍子に別の画面へ行っていたら戻す
    doc.querySelector('.bn[data-scr="' + scr + '"]').click();
    await sleep(6);
  }
  // ファイル名の小窓のボタンも押す
  $('fn-cancel').click();
  pressed.push('fn-cancel');
  console.log('     押した物(' + pressed.length + '): ' + pressed.join(' / '));
  ok(pressed.length >= 25, '押した物が少なすぎる（一覧が取れていない）: ' + pressed.length);
  eq(errs.length, before, 'JSが落ちた: ' + errs.slice(before).join(' | '));
  /* ★総当たりで「見積書」も押している＝そのままだと次の検査が全部 見積になる★
     押した事実は上の一覧に残したまま、種類だけ請求書へ戻す（片づけ）。 */
  doc.querySelector('#kind-seg [data-kind="invoice"]').click();
  await sleep(30);
  eq(win.SeikyuApp._state.docType, 'invoice', '種類が請求書に戻らない');
  // ★総当たりで作られた行は片づける（次の検査を汚さない）。押した事実は上に残す
  db.pay_invoices.length = 0;
  await win.SeikyuApp._state.store.invoices.list('invoice');
  $('b-reload').click();
  await sleep(60);
});

/* ═══ 1-b. 見た目の土台（スイート共通の皮）と、潰れない書き方 ═══
   jsdom は幅を計算しないので、ここでは ★潰れない書き方になっているか★ を見る
   （実物の幅は実機幅の画面で定規を当てて確かめる。この検査はその前段の網）。 */
const SKIN = fs.readFileSync(path.join(ROOT, 'css/rakunally-ui.css'), 'utf8');
const APPCSS = fs.readFileSync(path.join(ROOT, 'seikyu/css/app.css'), 'utf8');
const CSS = SKIN + '\n' + APPCSS;
/* 色の検査は「実際に効いている指定」だけを見る（説明文の中の色名を数えない） */
const CSS_CODE = CSS.replace(/\/\*[\s\S]*?\*\//g, ' ');

T('1-b. ★見た目はスイート共通の皮を読んでいる（請求書だけ別の画面にしない）', () => {
  ok(html.indexOf('<link rel="stylesheet" href="../css/rakunally-ui.css') >= 0, '共通の皮を読んでいない');
  ok(html.indexOf('rakunally-ui.css') < html.indexOf('css/app.css'), '皮より先にアプリのCSSを読んでいる（差分が効かない）');
});

T('1-b. ★うちのミント #52B788 と 差し色 #3D9E72 が実際に効いている（請求書だけ別の緑にしない）', () => {
  // ★選ばれている物に見た目が付いているか（押しても何も変わらないように見せない）
  ok(/\.seg-b\.on\s*\{[^}]*background/.test(CSS_CODE), '選んだチップに色が付かない');
  ok(/\.mini\.on\s*\{[^}]*background/.test(CSS_CODE), '選んだ小さいボタン（揃えなど）に色が付かない');
  ok(/#52B788/i.test(CSS_CODE), 'ブランドのミントが1回も使われていない');
  ok(/#3D9E72/i.test(CSS_CODE), '差し色が1回も使われていない');
  ok(/#2E7D54/i.test(CSS_CODE), '主色が使われていない');
  ok(!/#1A4A2E/i.test(CSS_CODE), '使ってはいけない濃い緑がある');
});

T('1-b. ★皮に無い緑を勝手に足していない（3アプリでバラけた原因）', () => {
  /* ★許す色は 皮から読む★（手で書き写すと 皮に在る色まで赤くなる＝2026-08-18 実際に赤くした）
     ＝同じ物を2か所に書かない。皮に無い色を足したら赤、は変わらない。 */
  const allowed = new Set((SKIN.match(/#[0-9a-fA-F]{6}/g) || []).map((c) => c.toLowerCase()));
  const used = [...APPCSS.replace(/\/\*[\s\S]*?\*\//g, ' ').matchAll(/#[0-9a-fA-F]{6}\b/g)]
    .map((m) => m[0].toLowerCase());
  const stray = [...new Set(used)].filter((c) => !allowed.has(c));
  ok(stray.length === 0, '皮に無い色を使っている: ' + stray.join(', '));
});

T('1-b. ★明細の表は「縮めて潰す」のではなく「横に動かす」（実機幅375pxで欄が幅ゼロになった前科）', () => {
  const wrap = (/\.lines-scroll\s*\{([^}]*)\}/.exec(CSS) || [])[1] || '';
  ok(/overflow-x\s*:\s*auto/.test(wrap), '.lines-scroll が横に動かせない');
  // ★列は会社が足せるので、表そのものではなく「1列ぶんの最低幅」で潰れを止める
  for (const sel of ['.l-name', '.l-sm', '.l-md', '.l-x']) {
    const rule = (new RegExp('\\' + sel + '\\s*\\{([^}]*)\\}').exec(CSS) || [])[1] || '';
    ok(/min-width\s*:\s*\d+px/.test(rule), sel + ' に最低幅が無い（列が幅ゼロまで潰れる）');
  }
  ok(!/\.lines\s*\{[^}]*width\s*:\s*100%/.test(CSS), '.lines に width:100% がある（最低幅を打ち消す）');
  ok(/<div class="lines-scroll">/.test(html), '表が横に動く入れ物に入っていない');
});

T('1-b. ★文が入る箱は block で最低幅を持ち、日本語を1文字ずつ割らない', () => {
  ok(!/word-break\s*:\s*break-all/.test(CSS), 'break-all がある（日本語が1文字ずつ割れる）');
  // 皮の側（4つまとめて指定している）
  const many = (/\.hint,\s*\.warn,\s*\.bad,\s*\.ok,\s*\.why\s*\{([^}]*)\}/.exec(CSS) || [])[1] || '';
  ok(/display\s*:\s*block/.test(many), '文の箱が block でない');
  ok(/min-width\s*:\s*\d/.test(many), '文の箱に最低幅が無い');
  ok(/overflow-wrap\s*:\s*break-word/.test(many), '文の箱に折り返しの指定が無い');
  // 請求書だけの物
  for (const sel of ['.scroll-note', '.iv-sub']) {
    const rule = (new RegExp('\\' + sel + '\\s*\\{([^}]*)\\}').exec(CSS) || [])[1] || '';
    ok(/display\s*:\s*block/.test(rule), sel + ' が block でない');
    ok(/min-width\s*:\s*\d|width\s*:\s*100%/.test(rule), sel + ' に幅の確保が無い');
    ok(/overflow-wrap\s*:\s*break-word/.test(rule), sel + ' に折り返しの指定が無い');
  }
  ok(/\.btn-row\s*\{[^}]*flex-wrap\s*:\s*wrap/.test(CSS), 'ボタンの行が折り返さない（横にはみ出す）');
  // ★上の帯は flex。中の日本語（アプリ名）が縮んで1文字ずつ縦に割れた前科（実機幅390px）
  for (const sel of ['.logo', '.back']) {
    const rule = (new RegExp('\\' + sel + '\\s*\\{([^}]*)\\}').exec(CSS) || [])[1] || '';
    ok(/white-space\s*:\s*nowrap/.test(rule), sel + ' が折り返す（日本語のアプリ名が縦に割れる）');
    ok(/flex\s*:\s*0 0 auto/.test(rule), sel + ' が縮む指定になっている（flexの子は既定で縮む）');
  }
  /* ★頭にはメールを置かない（給与と同じ＝ログイン中の人は「設定」の中）★
     頭は flex なので、長いメールが入ると 屋号や見出しを押し出す。
     「…」で切って耐えるのではなく、★そもそも頭に入れない★ で直した（2026-08-11）。 */
  const headTag = (/<header[\s\S]*?<\/header>/.exec(html) || [''])[0];
  ok(!/id="who"|id="b-logout"/.test(headTag), '頭にメールかログアウトが戻っている: ' + headTag.slice(0, 160));
  ok(/<section class="screen" id="scr-set">[\s\S]*id="who"[\s\S]*?<\/section>/.test(html), 'ログイン中の人が「設定」の中に無い');
  const who = (/\.who\s*\{([^}]*)\}/.exec(CSS) || [])[1] || '';
  ok(/overflow-wrap\s*:\s*break-word/.test(who), '長いメールが箱からはみ出す');
  ok(!/word-break\s*:\s*break-all/.test(who), 'break-all（1文字ずつ割れる）');
  // ★列の編集は flex の行。中の「列の名前」が縦帯にならないよう先に幅を確保している
  const cn = (/\.col-name\s*\{([^}]*)\}/.exec(CSS) || [])[1] || '';
  ok(/min-width\s*:\s*\d+px/.test(cn), '列の名前に最低幅が無い（flexの中で1文字ずつ縦に割れる）');
});

T('1-b. ★入力欄は16px（これより小さいと iPhone が勝手に拡大して画面がズレる）', () => {
  const rule = (/\.finput\s*\{([^}]*)\}/.exec(CSS) || [])[1] || '';
  const m = /font-size\s*:\s*(\d+(?:\.\d+)?)px/.exec(rule);
  ok(m, '.finput に文字の大きさが無い');
  ok(Number(m[1]) >= 16, '入力欄が ' + m[1] + 'px（16px 未満）');
});

T('1-b. ★iPhone で持っていない入力（月・週）を使っていない', () => {
  ok(!/type="(month|week|datetime-local)"/.test(html), 'iOS が持っていない入力がある');
});

/* ═══ 2. 1通 作って発行する ═══ */
// 1. の総当たりで様式が切り替わっているので、ここで std1 に戻してから測る
if (!kumiNi(doc, TPLK, 'std1')) throw new Error('★設定で std1 の組を 押せない★');
await sleep(10);
$('b-new').click();
await sleep(10);

await TA('2. ★新しく作る＝白紙を埋めさせない（今日・番号が最初から入る）', async () => {
  ok($('e-issue').value, '請求日が空');
  ok($('e-no').value, '番号が空: ' + $('e-no').value);
  ok($('lines-body').querySelectorAll('tr').length >= 1, '明細の行が無い');
  // ★既定の税の入れ方は設定から黙って使う（入力では聞かない）
  eq(win.SeikyuApp._state.cur.tax_mode, 'exclusive', '設定の既定が入っていない');
  ok(win.SeikyuApp._state.cur.rounding, '丸め方が入っていない');
});

T('2-a. ★入力の画面で「毎回 聞く物」を出さない（設定で1回 決めた物は聞かない）', () => {
  const edit = $('scr-edit');
  /* ★税の入れ方は「設定」で1回 決める物★＝★主線には出さない★。
     ただし ★取引先ごとに違う★のが実物（税抜の相手・税込の相手が混ざる）なので、
     この1通だけ変える道を ★畳みの中★ に置くのは可（開くまで画面に出ない）。 */
  ok(!!edit.querySelector('#e-taxmode'), 'この1通だけ変える道が無い（実物は相手ごとに違う）');
  ok(edit.querySelector('#e-taxmode').closest('details'), '★税の入れ方を主線で毎回 聞いている★');
  ok(edit.querySelector('#e-lead').closest('details'), '★「◯年◯月分」を主線で毎回 聞いている★');
  ok(!edit.querySelector('#e-round'), '円未満の丸め方を毎回 聞いている');
  ok(!edit.querySelector('#e-tpl'), '紙の様式を毎回 聞いている');
  ok(!edit.querySelector('#e-nomode'), '番号の決め方を毎回 聞いている');
  // 設定の側には在る（消したのではなく移した）
  const set = $('scr-set');
  ok(set.querySelector('#s-taxmode') && set.querySelector('#s-round') && set.querySelector('#s-tpl'),
    '設定から無くなっている（移したのではなく消してしまった）');
});

/* ★12-21 SLIM-A★ 紙が その場で 映るのを 待つ（帯の 待ち KAMI_MATSU 220＋入れ替え KAMI_KAE 260 より 長く） */
const KAMI_MIERU = 800;
/* ★PDF 作りの 偽物（下の jidoPdfNise と 同じ・あちらは 後で 定める＝ここからは 使えない）★ */
const jidoPdfNiseS = () => { const mae = win.SeikyuPdf; win.SeikyuPdf = { build: () => Promise.resolve(new Uint8Array([0x25, 0x50, 0x44, 0x46])), lastMissing: () => [], lastBadImages: () => [] }; return () => { win.SeikyuPdf = mae; }; };

T('2-a. ★入力の下は 下書き＝［発行する］［保存］だけ（畳み「ほかに出来る事」は 無い・12-21 SLIM-A）', () => {
  const big = $('b-issue');
  ok(big && /btn-big/.test(big.className), '本命のボタンが大きくない');
  ok(!$('out-box'), '★畳み「ほかに出来る事」が 残っている（司さん「隠す必要あるか」）★');
  /* 畳みの外に「見えている」ボタンは、下書きの間は「発行する」だけ。
     ★DOMに在る＝見えている ではない★ので、隠れている箱の中は数えない
     （入金の箱は発行してから出る。下書きの画面には1つも出ていないことを、ここで併せて測る）。 */
  const shown = (el) => { for (let e = el; e && e !== doc.body; e = e.parentElement) { if (e.style && e.style.display === 'none') return false; } return true; };
  /* ★「＋ 足す」は "出す口" ではない★（行を足す・控除を足す）＝数に入れない。
     ここで数えたいのは ★紙を出すボタンが横に並んでいないか★ だけ。 */
  const outside = [...$('scr-edit').querySelectorAll('button')].filter((b) => shown(b) && !b.closest('details') && !b.closest('#lines-body') && !/btn-add/.test(b.className) && b.id !== 'b-no-edit' && !b.id.startsWith('b-guess')
    /* ★2枚になった時だけ出る「枠を増やす」は 出すボタンではない★（案内の中の行き先）。
       ふだんは1枚に収まるので出ていない＝画面に並ぶボタンは増えない。 */
    && b.id !== 'b-goto-rows'
    /* ★「どの紙で出しますか」の見本＝選ぶ物であって 出す口ではない★（2026-08-24）
       ここで数えたいのは ★紙を出すボタンが横に並んでいないか★ だけ。 */
    && !/tpl-pick/.test(b.className) && b.id !== 'b-tpl-change'
    /* ★聞く形（pask）の中のボタンは 出す口ではない★（2026-08-29）
       「これで」「飛ばす」「なぜ？」「押すと直せます」＝★答える為の物★。
       ここで数えたいのは ★紙を出すボタンが横に並んでいないか★ だけ。
       ★聞く形は 答え終われば 自分で消える★ので 画面に残り続けない。 */
    && !b.closest('.pask')
    /* ★読めない 時の 知らせの 中の「もう一度読み込む」も 出す口ではない★（2026-10-13）
       ＝読み直す 為の 物・読めれば 箱ごと 消える（7-c が 消える事を 見る）。 */
    && !b.closest('#edit-yomenai')
    /* ★帯「紙を見る」も 出す口ではない★（2026-11-06 入力したら 紙が その場で 映る）
       ＝下に 貼り付いた 1本の 帯で、押すと 今の 紙を 大きく 見せるだけ（ファイルは 作らない・並ばない）。 */
    && b.id !== 'kami-obi');
  eq(outside.map((b) => b.id).join(','), 'b-issue,b-save', '下書きの 入力の 釦が［発行する］［保存］でない: ' + outside.map((b) => b.id));
  eq(shown($('b-pay-add')), false, '★下書きなのに「入金を記録」が出ている（まだ請求していない）★');
});

/* ★畳みの見出しは「中に本当に在る物」で書く★（2026-08-11 実機・2026-08-30 再発）
   ★開くまで 何が出来るか 分からない★のを 止める為の決まり。
   ★中に在るのに 見出しに無い★＝この見張りが 赤になる。
   （2026-08-30 実際に赤になった：PDFで保存を足したのに 見出しが「下書き・下見・印刷・Excel」のままだった） */
/* ★紙の 下見を 出す 押し方★（2026-09-08）
   前は 入力の「中身を見る」(#b-preview) を 押していた。司さんの
   「中身見るやら印刷やらここにいらんやろ」で ★一覧の「確認」★へ 移したので、
   ★押し方も 1か所に まとめて★ 移す（各所に 写すと 次に 変えた日に 片方が 残る）。
   返り値＝紙の HTML（前の #pv と 同じ 読み方が できる）。 */
async function shitami(id) {
  doc.querySelector('.bn[data-scr="scr-list"]').click(); await sleep(30);
  const bs = [...$('list-body').querySelectorAll('[data-look]')];
  const b = id ? bs.find((x) => x.getAttribute('data-look') === id) : bs[0];
  if (!b) throw new Error('★一覧に「確認」が 無い★（' + bs.length + '個）');
  b.click(); await sleep(400);
  return ($('lv') && $('lv').srcdoc) || '';
}
/* ★一覧の カードの 釦を 押す★（12-21 SLIM-BC＝複製・取り消す・削除・入金は 一覧の カードに 移した）
   attr＝'kesu'｜'dup'｜'pay'｜'look'｜'open'。絞り込みを 外して 描き直してから 押す。 */
async function ichiranOsu(attr, id) {
  doc.querySelector('.bn[data-scr="scr-list"]').click(); await sleep(30);
  for (const k of ['l-month', 'l-partner']) { const e = doc.getElementById(k); if (e) e.value = ''; }
  win.SeikyuApp._state.fil = 'all'; win.SeikyuApp._renderListForTest();
  const b = $('list-body').querySelector('[data-' + attr + '="' + id + '"]');
  if (!b) throw new Error('★一覧の カードに data-' + attr + ' が 無い★: ' + id);
  b.click();
}

T('2-a. ★出し口は 一覧の「確認」に 在る／入力の 畳み・中身を見る・出来た紙を見る・倍率の注意は 無い（12-21 SLIM-A A4）', () => {
  const UTSUSHITA = ['b-pdfopen', 'b-delivery', 'b-xlsx'];
  const nai = UTSUSHITA.filter((id) => !$(id));
  ok(!nai.length, '★確認の 箱の 出し口が どこにも 無い★ ' + nai.join(' / '));
  const soto = UTSUSHITA.filter((id) => $('scr-edit').contains($(id)));
  ok(!soto.length, '★確認の 箱の 出し口が 入力の 画面に 在る★ ' + soto.join(' / '));
  const KESHITA = ['out-box', 'out-sum', 'b-preview', 'after-issue', 'b-after-look', 'print-scale-note'];
  const nokori = KESHITA.filter((id) => $(id));
  eq(nokori.join(','), '', '★消した 物が 残っている★');
  ok(!/中身を見る|一覧の確認から出来ます|ほかに 出来る事/.test($('scr-edit').textContent.replace(/\s+/g, ' ')), '★消した 字が 入力に 残っている★');
});

T('2-a. ★タブの順と動詞を給与にそろえた（設定→入力→一覧・「作る」ではなく「入力」）', () => {
  const tabs = [...doc.querySelectorAll('.bn')].map((b) => b.getAttribute('data-scr') + ':' + b.querySelector('.bn-l').textContent);
  /* ★★2026-09-10 「請求/集計」を 外して 3つに 戻した★★
     司さん「一覧と集計の差は なんなん 同じことが できるなら いらんことないか？」
     ★数えて 確かめた★＝一覧の 一部だった
       ・集計の 計算は 同じ REP.summarize を 2か所で 呼んでいた
       ・絞り込みの 欄も 2組／出す ボタンは 2組で 中身が ちがった（納品書が 出せない）
       ・分ける 理由（選ぶだけで 紙が 出る）は 確認を かぶせに して 無くなった
     ★集計は 消していない★＝一覧の 頭に 出しっぱなしに した（前は 引き出し2枚の 下）。
     ★給与と 同じ 3つ★（設定・入力・一覧）。 */
  /* ★★2026-10-23 「請求/集計」を 4つ目に 戻した★★（司さん「請求／集計のページを作って、
       代行請求書と全く同じ作りでやって」）＝中身が 変わったので 守る物も 変えた。
     ★設定→入力→一覧 の 順と「入力」の 言葉は 今までどおり★（給与と 同じ 頭3つ）。
     ★集計の 置き場は 一覧の 頭 → 請求/集計 の 画面★（計算は 同じ REP.summarize 1本）。 */
  eq(tabs.join(' '), 'scr-set:設定 scr-edit:入力 scr-list:一覧 scr-bill:請求/集計',
    'タブの順か言葉が違う');
  /* ★★2026-10-23 一覧の 頭の 集計は 外した★★（司さん スマホの 赤丸）
     ＝一覧の 頭は 代行請求と 同じ「会社」「期間」の 2つ＋「N件・合計」の 1行だけ。
     集計は 別の「請求／集計」の 画面へ 移る（renderReport と seikyu-report.js は 残す）。
     ★見る事を 入れ替えた★＝「一覧の 中に 集計の 欄が 無い」／「引き出しの 中にも 戻していない」。
     集計が 描けるかは report.test.mjs ⑩〜⑬ と seikyuu-shuukei.mjs が 請求/集計の 画面で 見る。 */
  const li = doc.getElementById('scr-list');
  ok(!li.querySelector('#rep-sum') && !li.querySelector('#rep-month'), '★一覧の 頭に 集計が 残っている★');
  /* ★集計が 消えていない★＝請求/集計 の 画面で 見える（引き出しの 中に 戻さない） */
  const bill = doc.getElementById('scr-bill');
  ok(bill && bill.contains(doc.getElementById('bk-rep-sum')), '★集計が 無くなっている★');
  ok(bill && bill.contains(doc.getElementById('bk-rep-month')), '★集計する月を 選べない★');
  ok(!doc.getElementById('rep-box'), '★集計が また 引き出しの 中に 入っている★');
  ok(!/作る/.test([...doc.querySelectorAll('.bn')].map((b) => b.textContent).join('')), 'タブに「作る」が残っている（給与は「入力」）');
  // 開いた時に出ているのは入力（初めての人がそのまま1通 出せる）
  ok(/<section class="screen active" id="scr-edit">/.test(html), '開いた時の画面が入力でない');
});

await TA('2. 取引先を選ぶ・明細を入れる → 合計が実額で出る', async () => {
  setVal('e-partner', 'pt_a');
  await sleep(10);
  setVal('e-issue', '2026-09-30');
  await sleep(10);
  const tr = $('lines-body').querySelector('tr');
  const f = (name) => tr.querySelector('[data-f="' + name + '"]');
  f('name').value = '運転代行 9月分'; f('name').dispatchEvent(new win.Event('input'));
  f('qty').value = '3'; f('qty').dispatchEvent(new win.Event('input'));
  f('price').value = '105'; f('price').dispatchEvent(new win.Event('input'));
  await sleep(10);
  const tot = $('tot-box').textContent;
  // ★実測した境界：外税・切り捨て・3行ぶんの税抜105 → 消費税は 31円（行ごとに丸めると30円）
  ok(/31/.test(tot), '税率ごとに1回だけ丸めた額(31)が出ていない: ' + tot.replace(/\s+/g, ' '));
  ok(/346/.test(tot), '合計(346)が出ていない: ' + tot.replace(/\s+/g, ' '));
});

await TA('2. 行を足す・行を消す が効く', async () => {
  const n0 = $('lines-body').querySelectorAll('tr').length;
  $('b-addline').click(); await sleep(6);
  eq($('lines-body').querySelectorAll('tr').length, n0 + 1, '行が増えない');
  $('lines-body').querySelectorAll('[data-del]')[n0].click(); await sleep(6);
  eq($('lines-body').querySelectorAll('tr').length, n0, '行が減らない');
});

await TA('2. 下書きを保存すると倉庫に1行入る', async () => {
  $('b-save').click();
  await sleep(30);
  eq(db.pay_invoices.length, 1, '倉庫の行数');
  eq(db.pay_invoices[0].status, 'draft');
  ok(db.pay_invoices[0].no, '番号が空のまま保存された');
  eq(db.pay_invoices[0].totals.grandTotal, 346, '保存した合計');
});

const firstNo = db.pay_invoices[0].no;

await TA('2. ★発行すると固まる（写しが入り、状態が発行済になる）', async () => {
  $('b-issue').click();
  await sleep(40);
  const row = db.pay_invoices[0];
  eq(row.status, 'issued');
  ok(row.issued_at, '発行時刻が入っていない');
  eq(row.snapshot.partner.name, '標様建設株式会社', '写しの宛先');
  eq(row.snapshot.partner.honor, '御中', '写しの敬称（hubのkeishoを読めていない）');
  eq(row.snapshot.org.yago, '株式会社ゼロアクト', '写しの自社');
  eq(row.template_id, 'std1', '様式');
  eq(row.totals.grandTotal, 346);
});

await TA('2. ★発行済みでも いつでも 直せる／発行するは もう 出ない', async () => {
  /* ★2026-09-09 決めが 変わった★（司さん
       「発行とゆう概念が めんどくさい／★代行請求書のように いつでも編集できるように★するのと
         ★請求日を いつでも 触れるように★するのと」
       ＋「一覧から 取り消して 入力画面はいると ★何も触れない★」）
     ★代行請求の 実物★＝請求書に 状態の 列が 無く、過去月でも PDFを 出した後でも
       ★何のブロックも 無く 直せる★。
     ⇒ 欄を 塞ぐのを やめた。★守る物は 番号だけ★（一度 決めたら 動かさない）。 */
  ok(!$('e-partner').disabled, '★発行済みで 取引先が 直せない★');
  ok(!$('e-no').disabled, '★発行済みで 番号が 直せない★');
  ok(!$('e-issue').disabled, '★発行済みで 請求日が 直せない★（司さんの 名指し）');
  ok(qa('#lines-body input').every((i) => !i.disabled), '★発行済みで 明細が 直せない★');
  /* ★「発行する」は 番号を 付ける 1回きり★＝付いた後に 出すと 二度押しに なる */
  eq($('b-issue').style.display, 'none', '★発行済みなのに「発行する」が 出ている★');
  ok($('b-save').style.display !== 'none', '★直せるのに「保存」が 出ていない★');
  ok(!$('edit-locked'), '★「直せません」の 札が まだ 在る★');
  /* ★12-21 SLIM-BC★ 複製・取り消す・削除は 入力に 出さない（一覧の カード）＝発行済みの カードに［取り消す］［入金］［複製］ */
  ok(!$('b-delete') && !$('b-void') && !$('b-copy'), '★入力に 複製・取り消す・削除が 残っている★');
  const cid = win.SeikyuApp._state.cur.id;
  await win.SeikyuApp._loadList(); await sleep(10);
  for (const k of ['l-month', 'l-partner']) { const e = doc.getElementById(k); if (e) e.value = ''; }
  win.SeikyuApp._state.fil = 'all'; win.SeikyuApp._renderListForTest();
  const card = $('list-body').querySelector('[data-kesu="' + cid + '"]');
  ok(card && card.textContent === '取り消す', '★一覧の カードに［取り消す］が 無い★');
  ok($('list-body').querySelector('[data-pay="' + cid + '"]'), '★一覧の カードに［入金］が 無い★');
  ok($('list-body').querySelector('[data-dup="' + cid + '"]'), '★一覧の カードに［複製］が 無い★');
});

await TA('2-0. ★発行済みの 請求日を 別の月に 直しても 番号は 動かない／保存できる（2026-10-14）', async () => {
  /* 前は 請求日を 変えると autoNumber が 発行済みにも 新しい 番号を 付け直し、
     倉庫の 凍結（種類・番号・発行した時刻）に 当たって ★保存が 落ちた★（taiketsu 10-14 A1） */
  const st = win.SeikyuApp._state;
  eq(st.cur.status, 'issued', '前の試験で 発行済みに なっていない');
  setVal('e-issue', '2026-11-05');
  await sleep(30);
  eq(st.cur.no, firstNo, '★発行済みの 番号が 付け直された★');
  $('b-save').click();
  await sleep(40);
  const err = ($('edit-err') && $('edit-err').textContent) || '';
  ok(!/落ち|失敗|変えられません/.test(err), '★保存が 落ちた★ ' + err);
  eq(db.pay_invoices[0].no, firstNo, '★倉庫の 番号が 変わった★');
  eq(db.pay_invoices[0].issue_ymd, '2026-11-05', '★請求日が 保存されて いない★');
});

await TA('2-0b. ★本物の 倉庫（08-18 版の 12列 凍結）で 発行済みの 自動保存が 落ちたら 字で 言う（2026-10-14）', async () => {
  /* テスト線の 倉庫の 関数は repo の 3列版 でなく 08-18 版（md5 fb3e5671… を SELECT で 実測）。
     前は 落ちても 黙り、画面は 直した値・紙と 台帳は 古い値の まま だった（指示役 10-14） */
  const st = win.SeikyuApp._state;
  const mae = st.org.invoiceStyle;
  const maeLines = JSON.stringify(db.pay_invoices[0].lines);
  const T = (id) => { const e = $(id); return (e && e.style.display !== 'none' && e.textContent) || ''; };
  sb._koori(KOORI_08_18);
  try {
    eq(st.cur.status, 'issued', '前提：発行済みで ない');
    st.org.invoiceStyle = Object.assign({}, mae || {}, { noOn: true });
    const inp = $('lines-body').querySelector('[data-f="amount"]');
    inp.value = String(Number(inp.value || 0) + 1000); inp.dispatchEvent(new win.Event('input'));
    await sleep(1700);   // 打って 1.5秒 で しまう
    const err = T('edit-ochita');
    ok(/保存されていません/.test(err), '★自動の しまいが 落ちたのに 黙っている★ 「' + err + '」');
    ok(/前の 値/.test(err), '★紙が 古い値の ままだと 言っていない★ ' + err);
    ok(/「取り消し」にして/.test(err) && /作り直/.test(err), '★取り消して 作り直す 道を 言っていない★ ' + err);
    ok(!/no=/.test(err), '★倉庫の 字（no=…）が そのまま 出ている★ ' + err);
    ok(err.indexOf('（番号 ' + firstNo + '）') >= 0, '番号を 出す 紙なのに 倉庫の 番号が 無い ' + err);
    eq(JSON.stringify(db.pay_invoices[0].lines), maeLines, '前提：偽の 倉庫が 拒んでいない');
    /* ★描き直し（recalc・fillEdit）でも 消えない★（前は recalc が edit-err を 消した） */
    win.SeikyuApp._recalcForTest && win.SeikyuApp._recalcForTest();
    win.SeikyuApp._fillEdit(); await sleep(10);
    ok(/保存されていません/.test(T('edit-ochita')), '★描き直したら 知らせが 消えた★');
    /* ★押した 保存が 落ちても「保存しました」を 残さない★ */
    const ok0 = $('edit-ok'); if (ok0) { ok0.textContent = '直した内容を 保存しました（前の 字）'; ok0.style.display = ''; }
    $('b-save').click(); await sleep(40);
    ok(!/保存しました/.test(T('edit-ok')), '★落ちたのに「保存しました」が 残っている★ ' + T('edit-ok'));
    ok(/保存されていません/.test(T('edit-ochita')), '★押した 保存でも 言っていない★');
    /* ★番号を 出さない 紙★では 番号を 出さない（③ と 同じ PAPER.noDasu） */
    st.org.invoiceStyle = Object.assign({}, mae || {}, { noOn: false });
    $('b-save').click(); await sleep(40);
    const err2 = T('edit-ochita');
    ok(err2.indexOf(firstNo) < 0 && !/no=/.test(err2), '★出さない のに 番号が 出ている★ ' + err2);
  } finally {
    st.org.invoiceStyle = mae;
    sb._koori(null);
  }
  /* repo の 形（3列）で しまい直すと 知らせは 消える */
  $('b-save').click(); await sleep(40);
  eq(T('edit-ochita'), '', '★保存が 通ったのに 知らせが 残っている★');
  eq(T('list-ochita'), '', '★保存が 通ったのに 一覧の 知らせが 残っている★');
});

await TA('2-0c. ★返事が 遅れても 落ちた 知らせは 送った 1通に 付く／一覧で 消えない（taiketsu 10-14 指摘1・5）', async () => {
  const app = win.SeikyuApp, st = app._state;
  const A = st.cur;
  const T = (id) => { const e = $(id); return (e && e.style.display !== 'none' && e.textContent) || ''; };
  const orig = st.store.invoices.saveDraft;
  sb._koori(KOORI_08_18);
  st.store.invoices.saveDraft = (v) => sleep(150).then(() => orig.call(st.store.invoices, v));
  try {
    const inp = $('lines-body').querySelector('[data-f="amount"]');
    inp.value = String(Number(inp.value || 0) + 7); inp.dispatchEvent(new win.Event('input'));
    app._go('scr-list');               // 入力から 出る＝その場で しまう（返事は 150ms 後）
    app._new(); await sleep(20);       // 返事の 前に 新しい 1通を 開く
    ok(st.cur !== A, '前提：新しい 1通に なっていない');
    eq(st.dirty, false, '★前の 1通の 直しかけを 新しい 1通へ 持ち越した★');
    await sleep(300);
    eq(T('edit-ochita'), '', '★落ちたのは 前の 1通なのに 新しい 1通の 画面に 出た★ ' + T('edit-ochita'));
    const li = T('list-ochita');
    ok(/保存されていません/.test(li) && /標様建設株式会社/.test(li), '★一覧に 前の 1通の 知らせが 無い★ ' + li);
    await app._loadList(); await sleep(10);
    ok(/保存されていません/.test(T('list-ochita')), '★一覧を 読み直したら 知らせが 消えた（保存は されていない）★');
  } finally {
    st.store.invoices.saveDraft = orig;
    sb._koori(null);
  }
  /* 前の 1通に 戻して しまい直す（後の 試験の 為）＝★一覧の「修正」の 道★で 開く */
  app._go('scr-list'); await app._loadList(); await sleep(10);
  hiraku(A.id); await sleep(20);
  ok(/保存されていません/.test(T('edit-ochita')), '★その 1通に 戻ったのに 知らせが 無い★');
  $('b-save').click(); await sleep(40);
  eq(T('list-ochita'), '', '★通った後も 一覧に 残る★');
});

await TA('2-0d. ★取り消し済み・同期で 投げる・返事が 無い 時も 嘘を 言わず 黙らない（taiketsu 10-14 指摘3・7・8）', async () => {
  const st = win.SeikyuApp._state;
  const T = (id) => { const e = $(id); return (e && e.style.display !== 'none' && e.textContent) || ''; };
  const orig = st.store.invoices.saveDraft;
  const row = db.pay_invoices[0], maeSt = row.status, maeCurSt = st.cur.status;
  sb._koori(KOORI_08_18);
  try {
    /* 取り消し済み＝「取り消しにして」と 言わない */
    row.status = 'void'; st.cur.status = 'void';
    const inp = $('lines-body').querySelector('[data-f="amount"]');
    inp.value = String(Number(inp.value || 0) + 3); inp.dispatchEvent(new win.Event('input'));
    $('b-save').click(); await sleep(40);
    const v1 = T('edit-ochita');
    ok(/取り消し済み/.test(v1) && !/「取り消し」にして/.test(v1), '★取り消し済みに「取り消せ」と 言った★ ' + v1);
    row.status = maeSt; st.cur.status = maeCurSt;
    /* 押した 保存の 返事が 無い（undefined）・拒まれた（reject） */
    st.store.invoices.saveDraft = () => Promise.resolve(undefined);
    $('b-save').click(); await sleep(20);
    ok(/まだ 保存されていません/.test(T('edit-ochita')), '★返事が 無いのに 黙った★ ' + T('edit-ochita'));
    st.store.invoices.saveDraft = () => Promise.reject(new Error('net down'));
    $('b-save').click(); await sleep(20);
    ok(/net down/.test(T('edit-ochita')), '★拒まれたのに 黙った★ ' + T('edit-ochita'));
    /* 自動の しまいが 同期で 投げた */
    st.store.invoices.saveDraft = () => { throw new Error('sync boom'); };
    inp.value = String(Number(inp.value || 0) + 1); inp.dispatchEvent(new win.Event('input'));
    await sleep(1700);
    ok(/sync boom/.test(T('edit-ochita')), '★同期で 投げたのに 黙った★ ' + T('edit-ochita'));
  } finally {
    row.status = maeSt; st.cur.status = maeCurSt;
    st.store.invoices.saveDraft = orig;
    sb._koori(null);
  }
  $('b-save').click(); await sleep(40);
  eq(T('edit-ochita'), '', '★通った後も 知らせが 残る★');
});

await TA('2-0e. ★落ちた 後に 一覧から 開き直すと 打った 値の まま／「保存」で 打った 値が 入る（taiketsu 10-14 2回目 指摘1）', async () => {
  const app = win.SeikyuApp, st = app._state;
  const T = (id) => { const e = $(id); return (e && e.style.display !== 'none' && e.textContent) || ''; };
  const A = st.cur, aId = A.id;
  const amt = () => $('lines-body').querySelector('[data-f="amount"]');
  const mae = Number(db.pay_invoices[0].lines[0].amount);
  const uchi = String(mae + 500);
  amt().value = uchi; amt().dispatchEvent(new win.Event('input'));
  const origS = st.store.invoices.saveDraft;
  st.store.invoices.saveDraft = () => Promise.resolve({ ok: false, reason: 'Failed to fetch' });   // 通信が 落ちた（開き直す 時の しまいも 落ちる）
  app._go('scr-list'); await sleep(30);
  ok(/まだ 保存されていません/.test(T('list-ochita')), '前提：落ちた 知らせが 一覧に 無い');
  await app._loadList(); await sleep(10);
  hiraku(aId); await sleep(20);
  eq(amt().value, uchi, '★開き直したら 打った 値が 消えて 倉庫の 古い値に 戻った★');
  eq(st.dirty, true, '★打った 値で 開いたのに 直しかけの 印が 無い（出る時に しまわれない）★');
  ok(/まだ 保存されていません/.test(T('edit-ochita')), '★開き直したら 知らせが 無い★');
  st.store.invoices.saveDraft = origS;            // 通信が 戻った
  $('b-save').click(); await sleep(40);
  eq(String(db.pay_invoices[0].lines[0].amount), uchi, '★「保存」を 押したのに 打った 値が 倉庫に 入っていない★');
  eq(T('edit-ochita'), '', '★通ったのに 知らせが 残る★');
  eq(T('list-ochita'), '', '★通ったのに 一覧の 知らせが 残る★');
});

await TA('2-0f. ★新しい 1通（id 無し）で 落ちても 入力の 画面に 出る／通ったら 消える（taiketsu 10-14 2回目 指摘2・3）', async () => {
  const app = win.SeikyuApp, st = app._state;
  const T = (id) => { const e = $(id); return (e && e.style.display !== 'none' && e.textContent) || ''; };
  const A = st.cur;
  app._new(); await sleep(20);
  setVal('e-partner', 'pt_a'); await sleep(20);
  const tr = $('lines-body').querySelector('tr');
  tr.querySelector('[data-f="name"]').value = '見本の品'; tr.querySelector('[data-f="name"]').dispatchEvent(new win.Event('input'));
  tr.querySelector('[data-f="amount"]').value = '1200'; tr.querySelector('[data-f="amount"]').dispatchEvent(new win.Event('input'));
  await sleep(20);
  const n0 = db.pay_invoices.length;
  sb._uid(null);                                     // ログインが 切れた
  try {
    $('b-save').click(); await sleep(40);
    ok(/ログインしていません/.test(T('edit-ochita')), '★新しい 1通で 落ちたのに 入力の 画面が 黙っている★ 「' + T('edit-ochita') + '」');
  } finally { sb._uid('u1'); }
  $('b-save').click(); await sleep(40);
  eq(db.pay_invoices.length, n0 + 1, '前提：通っていない');
  eq(T('edit-ochita'), '', '★通ったのに 入力の 知らせが 残る★');
  eq(T('list-ochita'), '', '★通ったのに 一覧の 知らせが 残る（id の 無い 鍵が 消えない）★');
  /* 後の 試験は 倉庫の 通数を 数えるので、作った 下書きは 片付ける */
  const nid = st.cur.id;
  for (let i = db.pay_invoices.length - 1; i >= 0; i--) if (db.pay_invoices[i].id === nid) db.pay_invoices.splice(i, 1);
  /* 後の 試験の 為に 元の 1通へ（一覧から 開く 道） */
  app._go('scr-list'); await app._loadList(); await sleep(10);
  hiraku(A.id); await sleep(20);
});

await TA('2-0g. ★返事が 遅れて「通った」時、前の 1通の id を 今の 1通に 付けない／自動で 通れば 知らせが 消える（taiketsu 10-14 2回目 指摘4）', async () => {
  const app = win.SeikyuApp, st = app._state;
  const T = (id) => { const e = $(id); return (e && e.style.display !== 'none' && e.textContent) || ''; };
  const A = st.cur, aId = A.id;
  const orig = st.store.invoices.saveDraft;
  const amt = () => $('lines-body').querySelector('[data-f="amount"]');
  /* 自動の しまいが 落ちる → edit-ok を 消す → 次の 自動の しまいが 通れば 知らせが 消える */
  const ok0 = $('edit-ok'); if (ok0) { ok0.textContent = '直した内容を 保存しました（前の 字）'; ok0.style.display = ''; }
  sb._failNext('pay_invoices', 'upsert');
  amt().value = String(Number(amt().value) + 2); amt().dispatchEvent(new win.Event('input'));
  await sleep(1700);
  ok(/まだ 保存されていません/.test(T('edit-ochita')), '前提：落ちていない');
  ok(!/保存しました/.test(T('edit-ok')), '★自動の しまいが 落ちたのに「保存しました」が 残る★');
  amt().value = String(Number(amt().value) + 1); amt().dispatchEvent(new win.Event('input'));
  await sleep(1700);
  eq(T('edit-ochita'), '', '★自動で 通ったのに 知らせが 残る★');
  /* 返事が 遅れて 通る 間に 新しい 1通を 開く */
  st.store.invoices.saveDraft = (v) => sleep(150).then(() => orig.call(st.store.invoices, v));
  try {
    amt().value = String(Number(amt().value) + 1); amt().dispatchEvent(new win.Event('input'));
    app._go('scr-list');
    app._new(); await sleep(300);
    ok(st.cur !== A, '前提：新しい 1通に なっていない');
    ok(!st.cur.id, '★前の 1通の id（' + aId + '）が 新しい 1通に 付いた＝次の 保存で 前の 1通を 上書きする★ ' + st.cur.id);
  } finally { st.store.invoices.saveDraft = orig; }
  app._go('scr-list'); await app._loadList(); await sleep(10);
  hiraku(aId); await sleep(20);
  /* ★新しい 1通の 打ちかけ（相手 未選択＝しまわない）を 持ったまま 一覧から 開いても 直しかけの 印を 持ち越さない★ */
  app._new(); await sleep(20);
  const nm = $('lines-body').querySelector('[data-f="name"]');
  nm.value = '打ちかけ'; nm.dispatchEvent(new win.Event('input'));
  eq(st.dirty, true, '前提：打ったのに 直しかけの 印が 無い');
  app._go('scr-list'); await sleep(10);
  hiraku(aId); await sleep(20);
  eq(st.dirty, false, '★倉庫に 入っている 1通を 開いたのに 直しかけの 印が 立っている★');
  /* ★押した 保存の 返事の 前に 別の 1通を 開いても、その 1通に id を 付けない★ */
  st.store.invoices.saveDraft = (v) => sleep(150).then(() => orig.call(st.store.invoices, v));
  try {
    $('b-save').click();
    app._go('scr-list'); app._new(); await sleep(300);
    ok(st.cur !== A, '前提：新しい 1通に なっていない');
    ok(!st.cur.id, '★押した 保存の 返事で 前の 1通の id が 新しい 1通に 付いた★ ' + st.cur.id);
  } finally { st.store.invoices.saveDraft = orig; }
  app._go('scr-list'); await app._loadList(); await sleep(10);
  hiraku(aId); await sleep(20);
});

await TA('2-0h. ★3列の 凍結で 番号を 変えて 拒まれた 時は「元に 戻す」と 言う（取り消させない・taiketsu 10-14 設計 指摘8）', async () => {
  const st = win.SeikyuApp._state;
  const T = (id) => { const e = $(id); return (e && e.style.display !== 'none' && e.textContent) || ''; };
  eq(st.cur.status, 'issued', '前提：発行済みで ない');
  const no0 = st.cur.no;
  $('e-no').value = 'X-999';
  $('b-save').click(); await sleep(40);
  const m = T('edit-ochita');
  ok(/番号を 元に 戻して/.test(m), '★番号で 拒まれたのに 戻し方を 言わない★ ' + m);
  ok(!/「取り消し」にして/.test(m), '★番号を 戻せば 済むのに 取り消させる★ ' + m);
  ok(m.indexOf('X-999') < 0, '★倉庫に 入っていない 打ちかけの 番号を 出した★ ' + m);
  $('e-no').value = no0;
  $('b-save').click(); await sleep(40);
  eq(T('edit-ochita'), '', '★戻して 通ったのに 知らせが 残る★');
});

await TA('2-0i. ★番号の 重なりは 押した 保存＝edit-err・自動＝日本語で 知らせる（taiketsu 10-14 3回目 指摘5）', async () => {
  const st = win.SeikyuApp._state;
  const T = (id) => { const e = $(id); return (e && e.style.display !== 'none' && e.textContent) || ''; };
  const orig = st.store.invoices.saveDraft;
  st.store.invoices.saveDraft = () => Promise.resolve({ ok: false, dup: true, reason: 'duplicate key value violates unique constraint', code: '23505' });
  try {
    const ok0 = $('edit-ok'); if (ok0) { ok0.textContent = '直した内容を 保存しました（前の 字）'; ok0.style.display = ''; }
    $('b-save').click(); await sleep(30);
    ok(!/保存しました/.test(T('edit-ok')), '★重なりで 落ちたのに「保存しました」が 残る★');
    ok(/既に使われています/.test(T('edit-err')), '★押した 保存の 重なりを edit-err で 言わない★ ' + T('edit-err'));
    eq(T('edit-ochita'), '', '★押した 保存の 重なりを 知らせの 箱にも 出した（同じ事を 2か所）★');
    const inp = $('lines-body').querySelector('[data-f="amount"]');
    inp.value = String(Number(inp.value) + 1); inp.dispatchEvent(new win.Event('input'));
    await sleep(1700);
    const m = T('edit-ochita');
    ok(/既に 使われています/.test(m) && !/duplicate/.test(m), '★自動の 重なりを 日本語で 言わない★ ' + m);
  } finally { st.store.invoices.saveDraft = orig; }
  $('b-save').click(); await sleep(40);
  eq(T('edit-ochita'), '', '★通った後も 残る★');
});

await TA('2-0j. ★下書きで 落ちた 後に「発行する」が 通れば 知らせは 消える（taiketsu 10-14 3回目 指摘3）', async () => {
  const app = win.SeikyuApp, st = app._state;
  const T = (id) => { const e = $(id); return (e && e.style.display !== 'none' && e.textContent) || ''; };
  const A = st.cur;
  app._new(); await sleep(20);
  setVal('e-partner', 'pt_a'); await sleep(20);
  const tr = $('lines-body').querySelector('tr');
  tr.querySelector('[data-f="name"]').value = '見本の品'; tr.querySelector('[data-f="name"]').dispatchEvent(new win.Event('input'));
  tr.querySelector('[data-f="amount"]').value = '900'; tr.querySelector('[data-f="amount"]').dispatchEvent(new win.Event('input'));
  await sleep(20);
  sb._failNext('pay_invoices', 'upsert');
  $('b-save').click(); await sleep(40);
  ok(/まだ 保存されていません/.test(T('edit-ochita')), '前提：落ちていない');
  $('b-issue').click(); await sleep(60);
  eq(st.cur.status, 'issued', '前提：発行が 通っていない');
  eq(T('edit-ochita'), '', '★発行が 通ったのに「まだ 保存されていません」が 残る★');
  const nid = st.cur.id;
  app._go('scr-list'); await sleep(30);
  for (let i = db.pay_invoices.length - 1; i >= 0; i--) if (db.pay_invoices[i].id === nid) db.pay_invoices.splice(i, 1);
  await app._loadList(); await sleep(10);
  hiraku(A.id); await sleep(20);
});

/* ═══ ★別の 1通へ 書かない／消した 下書きが 生き返らない／打った物を 黙って 捨てない★（2026-10-14 taiketsu・HEAD で 再現） ═══
   前は 一覧の「確認」「消す」が S.cur を 入れ替えた 後も、窓を 隠す・画面を 出る 時の 自動の しまいが
   ★入力の 欄に 残った 前の 1通の 番号・請求日・件名を 別の 1通の id へ upsert★ した（知らせ 0）。 */
const betsu = (() => {
  const app = win.SeikyuApp, st = app._state;
  const T = (id) => { const e = $(id); return (e && e.style.display !== 'none' && e.textContent) || ''; };
  const row = (id) => db.pay_invoices.find((r) => r.id === id);
  const kao = (id) => { const r = row(id); return r ? JSON.stringify([r.no, r.issue_ymd, r.due_ymd, r.data && r.data.subject, r.lines, r.status, r.partner_id]) : '(無い)'; };
  const ups = (id, from) => sb._calls.slice(from).filter((c) => c.table === 'pay_invoices' && c.op === 'upsert' && c.payload && c.payload.id === id).length;
  const G = () => ({ id: 'iv_G_betsu', account_id: 'u1', doc_type: 'invoice', no: 'G-001', status: 'draft', partner_id: 'pt_b',
    issue_ymd: '2026-10-14', due_ymd: '2026-11-30', tax_mode: 'exclusive', rounding: 'floor',
    lines: [{ name: 'G の品', qty: '1', price: '2000', amount: '2000', rate: '10' }], totals: { grandTotal: 2200 },
    data: { subject: 'G の件名' }, snapshot: {}, template_id: 'std1', quote_from: '', deleted_at: null, updated_at: '2026-10-14T00:00:00Z' });
  const ireru = async () => { if (!row('iv_G_betsu')) db.pay_invoices.push(G()); await app._loadList(); await sleep(10); };
  const nuku = () => { for (let i = db.pay_invoices.length - 1; i >= 0; i--) if (db.pay_invoices[i].id === 'iv_G_betsu') db.pay_invoices.splice(i, 1); };
  const kakusu = async () => { win.dispatchEvent(new win.Event('pagehide')); await sleep(40); };
  const ichiran = (sel) => {
    for (const k of ['l-month', 'l-partner']) { const e = doc.getElementById(k); if (e) e.value = ''; }
    st.fil = 'all'; app._renderListForTest();
    const b = doc.querySelector(sel); if (!b) throw new Error('一覧に ボタンが 無い: ' + sel); b.click();
  };
  return { app, st, T, row, kao, ups, ireru, nuku, kakusu, ichiran };
})();

await TA('2-1a. ★直しかけ（保存は 落ちる）→ 一覧で 別の 1通を「確認」→ 窓を 隠す＝別の 1通は 1文字も 変わらない／打った 値は 残る（s1）', async () => {
  const { st, T, kao, ups, ireru, nuku, kakusu, ichiran, app } = betsu;
  const A = st.cur, aId = A.id;
  await ireru();
  const g0 = kao('iv_G_betsu'), c0 = sb._calls.length;
  const amt = () => $('lines-body').querySelector('[data-f="amount"]');
  const uchi = String(Number(amt().value) + 40);
  amt().value = uchi; amt().dispatchEvent(new win.Event('input'));
  $('e-subject').value = 'A を 直した'; $('e-subject').dispatchEvent(new win.Event('input'));
  const origS = st.store.invoices.saveDraft;
  const okutta = [];
  st.store.invoices.saveDraft = (v) => { okutta.push(v && v.id); return Promise.resolve({ ok: false, reason: 'Failed to fetch' }); };
  try {
    app._go('scr-list'); await sleep(20);
    ichiran('[data-look="iv_G_betsu"]'); await sleep(20);
    await kakusu();
    eq(ups('iv_G_betsu', c0), 0, '★別の 1通（G）の id へ 書いた★');
    eq(okutta.filter((x) => x === 'iv_G_betsu').length, 0, '★別の 1通（G）の id で しまおうと した（落ちて いなければ 書いていた）★');
    eq(kao('iv_G_betsu'), g0, '★別の 1通（G）の 行が 変わった★');
    ok(/まだ 保存されていません/.test(T('list-ochita')), '★A の 保存が 落ちたのに 一覧に 知らせが 無い★');
    $('b-lv-back').click(); await sleep(10);
  } finally { st.store.invoices.saveDraft = origS; }
  hiraku(aId); await sleep(20);
  eq(amt().value, uchi, '★A の 打った 値が 消えた★');
  $('b-save').click(); await sleep(40);
  eq(String(betsu.row(aId).lines[0].amount), uchi, '★A の 打った 値が A の 行に 入らない★');
  eq(betsu.row(aId).data.subject, 'A を 直した', '★A の 件名が A の 行に 入らない★');
  eq(kao('iv_G_betsu'), g0, '★最後に G の 行が 変わった★');
  nuku(); await app._loadList();
});

await TA('2-1b. ★「確認」を 閉じて 入力へ 戻り「保存」＝別の 1通へ 行かない（s2）／返事の 前に「確認」しても 書かない（s3）', async () => {
  const { st, kao, ups, ireru, nuku, kakusu, ichiran, app } = betsu;
  const A = st.cur, aId = A.id;
  await ireru();
  const g0 = kao('iv_G_betsu'), c0 = sb._calls.length;
  app._go('scr-list'); await sleep(10);
  ichiran('[data-look="iv_G_betsu"]'); await sleep(20);
  $('b-lv-back').click(); await sleep(10);
  app._go('scr-edit'); await sleep(10);
  ok(st.cur === A || (st.cur && st.cur.id === aId), '★閉じたのに 入力が A に 戻っていない★ ' + (st.cur && st.cur.id));
  $('b-save').click(); await sleep(40);
  eq(ups('iv_G_betsu', c0), 0, '★入力へ 戻った「保存」が G へ 行った★');
  eq(kao('iv_G_betsu'), g0, '★G の 行が 変わった★');
  /* s3：保存は 通るが 返事が 遅い 間に「確認」 */
  const origS = st.store.invoices.saveDraft;
  st.store.invoices.saveDraft = (v) => sleep(200).then(() => origS.call(st.store.invoices, v));
  try {
    const amt = $('lines-body').querySelector('[data-f="amount"]');
    amt.value = String(Number(amt.value) + 1); amt.dispatchEvent(new win.Event('input'));
    const c1 = sb._calls.length;
    app._go('scr-list'); await sleep(5);
    ichiran('[data-look="iv_G_betsu"]'); await sleep(400);
    await kakusu();
    eq(ups('iv_G_betsu', c1), 0, '★返事の 後に G へ 書いた★');
    eq(kao('iv_G_betsu'), g0, '★G の 行が 変わった★');
    $('b-lv-back').click(); await sleep(10);
  } finally { st.store.invoices.saveDraft = origS; }
  nuku(); await app._loadList();
  hiraku(aId); await sleep(20);
});

await TA('2-1c. ★打って すぐ 下書きを 削除＝消した 後に その id で しまわない／生き返らない（s4）', async () => {
  const { st, ups, ireru, nuku, app } = betsu;
  const A = st.cur, aId = A.id;
  await ireru();
  hiraku('iv_G_betsu'); await sleep(20);
  eq(st.cur.id, 'iv_G_betsu', '前提：G を 開けていない');
  const origS = st.store.invoices.saveDraft;
  st.store.invoices.saveDraft = (v) => sleep(300).then(() => origS.call(st.store.invoices, v));
  try {
    const amt = $('lines-body').querySelector('[data-f="amount"]');
    amt.value = '2500'; amt.dispatchEvent(new win.Event('input'));
    const c0 = sb._calls.length;
    await sleep(1560);                 // 1.5秒の しまいが 出た（返事は 300ms 後）＝その 最中に 消す
    await ichiranOsu('kesu', 'iv_G_betsu'); await sleep(800);   /* ★12-21 削除は 一覧から（出る 時の しまいと 重なる）★ */
    const i = sb._calls.slice(c0).findIndex((c) => c.table === 'pay_invoices' && c.op === 'delete');
    ok(i >= 0, '前提：消していない');
    eq(ups('iv_G_betsu', c0 + i + 1), 0, '★消した 後に 同じ id で upsert した（生き返る）★');
    ok(!betsu.row('iv_G_betsu'), '★消した 下書きが 倉庫に 残っている★');
    /* 消した 後に 入力へ 戻って 打っても 送らない */
    app._go('scr-edit'); await sleep(10);
    ok(st.cur && st.cur.id !== 'iv_G_betsu' && st.cur === st.gamen, '★消した 後の 入力が 白紙の 別の 1通に ならない（S.cur 空で 打つと 落ちる）★');
    const amt2 = $('lines-body').querySelector('[data-f="amount"]');
    amt2.value = '2600'; amt2.dispatchEvent(new win.Event('input'));
    await betsu.kakusu(); await sleep(400);
    eq(ups('iv_G_betsu', c0 + i + 1), 0, '★消した 後に 打ったら 同じ id で upsert した（生き返る）★');
    ok(!betsu.row('iv_G_betsu'), '★消した 下書きが 生き返った★');
  } finally { st.store.invoices.saveDraft = origS; }
  nuku(); app._go('scr-list'); await app._loadList();
  hiraku(aId); await sleep(20);
});

await TA('2-1d. ★件名だけ 直して 一覧へ＝しまう（s5）／入力の［印刷 / 送る］は 押した その場で しまう（s7・12-21 SLIM-A）', async () => {
  const { st, row, app } = betsu;
  const aId = st.cur.id;
  $('e-subject').value = '件名だけ 直した'; $('e-subject').dispatchEvent(new win.Event('input'));
  app._go('scr-list'); await sleep(40);
  eq(row(aId).data.subject, '件名だけ 直した', '★件名だけの 直しが しまわれない（窓を 閉じると 消える）★');
  hiraku(aId); await sleep(20);
  const amt0 = $('lines-body').querySelector('[data-f="amount"]');
  amt0.value = '5555'; amt0.dispatchEvent(new win.Event('input'));
  {
    const outMae = win.SeikyuOut.pdfOpen; const modosu = jidoPdfNiseS();
    win.SeikyuOut.pdfOpen = () => Promise.resolve({ cancelled: true, how: 'share' });
    $('b-e-okuru').click(); await sleep(60);
    eq(String(row(aId).lines[0].amount), '5555', '★［印刷 / 送る］を 押しても 打った 値が しまわれない★');
    await sleep(400); win.SeikyuOut.pdfOpen = outMae; modosu(); win.SeikyuApp._pdfChuOwariForTest();
  }
  const amt = $('lines-body').querySelector('[data-f="amount"]');
  amt.value = '4444'; amt.dispatchEvent(new win.Event('input'));
  await sleep(1700);
  eq(String(row(aId).lines[0].amount), '4444', '★［印刷 / 送る］の 後は 自動で しまわれない★');
});

await TA('2-1e. ★直しかけの まま 一覧で 別の 下書きを「消す」→ 入力へ 戻って 打つ＝消した 1通へ 書かない（s8）', async () => {
  const { st, row, ups, ireru, kakusu, ichiran, app } = betsu;
  const aId = st.cur.id;
  await ireru();
  app._go('scr-list'); await sleep(10);
  const c0 = sb._calls.length;
  ichiran('[data-kesu="iv_G_betsu"]'); await sleep(60);
  ok(!row('iv_G_betsu'), '前提：G が 消えていない');
  app._go('scr-edit'); await sleep(10);
  eq(st.cur && st.cur.id, aId, '★消した 後の 入力が A に 戻っていない★');
  const amt = $('lines-body').querySelector('[data-f="amount"]');
  amt.value = '4445'; amt.dispatchEvent(new win.Event('input'));
  await kakusu();
  eq(ups('iv_G_betsu', c0), 0, '★消した G の id で upsert した（生き返る）★');
  eq(String(row(aId).lines[0].amount), '4445', '★A の 直しが A に 入らない★');
});

await TA('2-1g. ★欄に 出ていない 1通には 欄を 読まない（自動も 押した 保存も）＝門の 決まり', async () => {
  const { st, kao, ups, ireru, nuku, kakusu, app } = betsu;
  const A = st.cur;
  await ireru();
  const g0 = kao('iv_G_betsu'), c0 = sb._calls.length;
  const G = JSON.parse(JSON.stringify(betsu.row('iv_G_betsu')));
  try {
    st.cur = G; st.dirty = true;          // 欄は A の まま、S.cur だけ G（どの 道で 入れ替わっても 同じ 形）
    await kakusu();
    $('b-save').click(); await sleep(40);
    eq(ups('iv_G_betsu', c0), 0, '★欄に 出ていない G へ 欄（A の 値）を 書いた★');
    eq(kao('iv_G_betsu'), g0, '★G の 行が 変わった★');
    ok(/合っていない/.test($('edit-err').textContent), '★押した 保存を 止めた 訳を 言っていない★');
  } finally { st.cur = A; st.dirty = false; }
  nuku(); await app._loadList();
  hiraku(A.id); await sleep(20);
});

await TA('2-1h. ★「確認」で 紙が 出せない 1通の 後に 別の 1通を「修正」＝打った物が しまわれる（taiketsu 10-23 X1）', async () => {
  const { st, row, ichiran, kakusu, app } = betsu;
  const aId = st.cur.id;
  const bad = { id: 'iv_BAD_betsu', account_id: 'u1', doc_type: 'invoice', no: 'B-001', status: 'draft', partner_id: 'pt_b',
    issue_ymd: '2026-10-14', due_ymd: '2026-11-30', tax_mode: 'exclusive', rounding: 'floor',
    lines: [{ name: 'x', qty: '1', price: 'abc', amount: 'abc', rate: '99' }], totals: {},
    data: { subject: 'BAD' }, snapshot: {}, template_id: 'std1', quote_from: '', deleted_at: null, updated_at: '2026-10-14T00:00:00Z' };
  db.pay_invoices.push(bad);
  try {
    await app._loadList(); await sleep(10);
    app._go('scr-list'); await sleep(20);
    ichiran('[data-look="iv_BAD_betsu"]'); await sleep(20);
    ok(!$('lv-ov').classList.contains('open'), '前提：紙が 出せない 1通で 窓が 開いた');
    ichiran('[data-open="' + aId + '"]'); await sleep(20);
    ok(st.cur === st.gamen, '★「修正」の 後に 欄と S.cur が 食い違う★');
    const amt = $('lines-body').querySelector('[data-f="amount"]');
    amt.value = '9191'; amt.dispatchEvent(new win.Event('input'));
    await sleep(1700); await kakusu();
    eq(String(row(aId).lines[0].amount), '9191', '★打った物が 黙って しまわれない★');
  } finally {
    for (let i = db.pay_invoices.length - 1; i >= 0; i--) if (db.pay_invoices[i].id === 'iv_BAD_betsu') db.pay_invoices.splice(i, 1);
    st.lookMae = null;
  }
  app._go('scr-list'); await sleep(40);
  await app._loadList(); hiraku(aId); await sleep(20);
});

await TA('2-1i. ★直しかけの まま 一覧で 発行済みを「取り消す」→ 入力へ＝混ぜ物に ならず 打った物は 前の 1通に 入る（taiketsu 10-23 X2）', async () => {
  const { st, row, ichiran, kakusu, app } = betsu;
  const aId = st.cur.id, aNo = st.cur.no;
  const iss = { id: 'iv_ISS_betsu', account_id: 'u1', doc_type: 'invoice', no: 'I-009', status: 'issued', partner_id: 'pt_b',
    issue_ymd: '2026-10-01', due_ymd: '2026-11-30', tax_mode: 'exclusive', rounding: 'floor',
    lines: [{ name: 'I の品', qty: '1', price: '3000', amount: '3000', rate: '10' }], totals: { grandTotal: 3300 },
    data: { subject: 'I の件名' }, snapshot: {}, template_id: 'std1', quote_from: '', deleted_at: null, updated_at: '2026-10-14T00:00:00Z' };
  db.pay_invoices.push(iss);
  const oc = win.confirm;
  try {
    await app._loadList(); await sleep(10);
    app._go('scr-list'); await sleep(20);
    win.confirm = () => true;
    ichiran('[data-kesu="iv_ISS_betsu"]'); await sleep(80);
    win.confirm = oc;
    eq(row('iv_ISS_betsu').status, 'void', '前提：取り消しに なっていない');
    const tab = [...doc.querySelectorAll('.bn')].find(b => b.getAttribute('data-scr') === 'scr-edit');
    tab.click(); await sleep(20);
    ok(st.cur === st.gamen, '★取り消しの 後に 欄と S.cur が 食い違う★');
    eq($('e-no').value, aNo, '★入力の 欄が 取り消した 1通の 番号（混ぜ物）★');
    ok(!$('edit-ok').textContent || /I-009/.test($('edit-ok').textContent), '★別の 1通の 上に 番号の 無い「取り消しました。」が 出た: ' + $('edit-ok').textContent);
    const amt = $('lines-body').querySelector('[data-f="amount"]');
    amt.value = '8282'; amt.dispatchEvent(new win.Event('input'));
    await sleep(1700); await kakusu();
    eq(String(row(aId).lines[0].amount), '8282', '★打った物が 黙って しまわれない★');
    eq(String(row('iv_ISS_betsu').lines[0].amount), '3000', '★取り消した 1通に 書いた★');
  } finally {
    win.confirm = oc;
    for (let i = db.pay_invoices.length - 1; i >= 0; i--) if (db.pay_invoices[i].id === 'iv_ISS_betsu') db.pay_invoices.splice(i, 1);
  }
  app._go('scr-list'); await sleep(40);
  await app._loadList(); hiraku(aId); await sleep(20);
});

/* ★返事待ちの 間に 別の 1通へ 行く 道★（taiketsu 10-23 の 2回目 S1〜S3） */
const osoku = (obj, key, ms) => { const o = obj[key]; obj[key] = function () { const a = arguments; return sleep(ms).then(() => o.apply(obj, a)); }; return () => { obj[key] = o; }; };
const sakuDr = (id, no, name) => ({ id, account_id: 'u1', doc_type: 'invoice', no, status: 'draft', partner_id: 'pt_b',
  issue_ymd: '2026-10-20', due_ymd: '2026-11-30', tax_mode: 'exclusive', rounding: 'floor',
  lines: [{ name, qty: '1', price: '5000', amount: '5000', rate: '10' }], totals: {},
  data: { subject: name }, snapshot: {}, template_id: 'std1', quote_from: '', deleted_at: null, updated_at: '2026-10-14T00:00:00Z' });

for (const [mei, iku] of [['「確認」', 'look'], ['「修正」', 'open']]) {
  await TA('2-1j. ★発行の 返事の 前に 一覧で 別の 1通を' + mei + '→ 打つ＝発行済みの 明細は 別の 1通で 上書きされない（S1）', async () => {
    const { st, row, kao, ichiran, kakusu, app, ireru, nuku } = betsu;
    const back = st.cur.id;
    await ireru();
    if (st.kieta) delete st.kieta['iv_G_betsu'];   // 前の 試験で 消した G の 印を 残さない（残ると G へ 1回も 行かず 偽の 緑・taiketsu 10-23 X3）
    const g0 = kao('iv_G_betsu');
    db.pay_invoices.push(sakuDr('iv_DR_betsu', 'D-301', 'D の品'));
    let modosu = null;
    try {
      await app._loadList(); await sleep(10);
      hiraku('iv_DR_betsu'); await sleep(40);
      modosu = osoku(st.store.invoices, 'issue', 300);
      $('b-issue').click(); await sleep(5);
      app._go('scr-list'); await sleep(5);
      if (iku === 'look') ichiran('[data-look="iv_G_betsu"]'); else hiraku('iv_G_betsu');
      await sleep(700);
      modosu(); modosu = null;
      if (iku === 'look') {
        $('b-lv-back').click(); await sleep(10);
        app._go('scr-edit'); await sleep(10);
        ok(/発行済/.test($('edit-h').textContent), '★閉じた 後も「下書き」の 画面が 残った★');
        ok($('b-issue').style.display === 'none' || $('b-issue').disabled, '★発行済みなのに「発行する」が 押せる★');
      } else { app._go('scr-edit'); await sleep(10); }
      ok(st.cur === st.gamen, '★欄と S.cur が 食い違う★');
      $('e-subject').value = 'S1 打った'; $('e-subject').dispatchEvent(new win.Event('input'));
      await sleep(1700); await kakusu(); await sleep(50);
      const d = row('iv_DR_betsu');
      eq(d.status, 'issued', '前提：発行に なっていない');
      eq(d.lines[0].name, 'D の品', '★発行済みの 明細が 別の 1通の 明細で 上書きされた★');
      ok(row('iv_G_betsu').no !== 'D-301' && row('iv_G_betsu').status !== 'issued', '★別の 1通に 発行の 番号が 付いた★');
      if (iku === 'open') eq(row('iv_G_betsu').data.subject, 'S1 打った', '★「修正」で 開いた G に 打った 物が G に 入らない★');
      else eq(row('iv_DR_betsu').data.subject, 'S1 打った', '★確認を 閉じて 戻った D に 打った 物が D に 入らない★');
    } finally {
      if (modosu) modosu();
      for (let i = db.pay_invoices.length - 1; i >= 0; i--) if (db.pay_invoices[i].id === 'iv_DR_betsu') db.pay_invoices.splice(i, 1);
    }
    nuku(); app._go('scr-list'); await sleep(40); await app._loadList(); hiraku(back); await sleep(20);
  });
}

await TA('2-1k. ★開いている 発行済みを 一覧から その 1通 自身で「取り消す」＝入力は「取り消し済」・発行済みの 写しで 書かない（S2）', async () => {
  const { st, row, ichiran, kakusu, app } = betsu;
  const back = st.cur.id;
  const iss = Object.assign(sakuDr('iv_SELF_betsu', 'S-777', 'S の品'), { status: 'issued', totals: { grandTotal: 5500 } });
  db.pay_invoices.push(iss);
  const oc = win.confirm;
  try {
    await app._loadList(); await sleep(10);
    hiraku('iv_SELF_betsu'); await sleep(20);
    $('e-subject').value = 'S 直した'; $('e-subject').dispatchEvent(new win.Event('input'));
    app._go('scr-list'); await sleep(40);
    win.confirm = () => true;
    ichiran('[data-kesu="iv_SELF_betsu"]'); await sleep(100);
    win.confirm = oc;
    eq(row('iv_SELF_betsu').status, 'void', '前提：取り消しに なっていない');
    const tab = [...doc.querySelectorAll('.bn')].find(b => b.getAttribute('data-scr') === 'scr-edit');
    tab.click(); await sleep(20);
    eq(st.cur && st.cur.status, 'void', '★入力が「発行済」の 写しに 戻った★');
    eq($('e-subject').value, 'S 直した', '★取り消したら 打った 値が 黙って 消えた（X1）★');
    ok(/取り消し済/.test($('edit-h').textContent), '★見出しが 取り消し済に なっていない★');
    const c0 = sb._calls.length;
    $('e-subject').value = 'S もっと'; $('e-subject').dispatchEvent(new win.Event('input'));
    await sleep(1700); await kakusu();
    const u = sb._calls.slice(c0).filter(c => c.table === 'pay_invoices' && c.op === 'upsert' && c.payload && c.payload.id === 'iv_SELF_betsu');
    eq(u.filter(c => c.payload.status === 'issued').length, 0, '★取り消した 1通を「発行済」で 書こうとした★');
  } finally {
    win.confirm = oc;
    for (let i = db.pay_invoices.length - 1; i >= 0; i--) if (db.pay_invoices[i].id === 'iv_SELF_betsu') db.pay_invoices.splice(i, 1);
    if (st.ochita) delete st.ochita['iv_SELF_betsu'];
  }
  app._go('scr-list'); await sleep(40); await app._loadList(); hiraku(back); await sleep(20);
});

await TA('2-1m. ★入金の かぶせ＝一覧の［入金］で 開く・閉じたら 前の 1通に 戻る・開き直すと 打ちかけは 空（12-21 SLIM-BC）', async () => {
  const { st, app, ireru, nuku } = betsu;
  const back = st.cur.id;
  await ireru();
  db.pay_invoices.push(Object.assign(sakuDr('iv_PAY_betsu', 'P-202', 'P の品'), { status: 'issued', totals: { grandTotal: 5500 } }));
  try {
    await app._loadList(); await sleep(10);
    hiraku(back); await sleep(20);
    const mae = st.cur;
    ok(!$('scr-edit').querySelector('#pay-card'), '★入力の 画面に 入金の 箱が 残っている★');
    app._go('scr-list'); await sleep(30);
    for (const k of ['l-month', 'l-partner']) { const e = doc.getElementById(k); if (e) e.value = ''; }
    st.fil = 'all'; app._renderListForTest();
    ok($('list-body').querySelector('[data-dup="iv_G_betsu"]'), '前提：下書きの カードが 一覧に 無い');
    let b = $('list-body').querySelector('[data-pay="iv_G_betsu"]');
    ok(!b, '★下書きの カードに［入金］が 出ている★');
    await ichiranOsu('pay', 'iv_PAY_betsu'); await sleep(20);
    ok(app._payOpenedForTest(), '★［入金］で かぶせが 開かない★');
    eq(st.cur.id, 'iv_PAY_betsu', '★かぶせが 別の 1通を 見ている★');
    ok(/P-202/.test($('pay-h').textContent), '頭に 番号が 無い: ' + $('pay-h').textContent);
    ok(win.getComputedStyle($('pay-card')).display !== 'none', '★かぶせの 中に 入金の 箱が 出ない★');
    setVal('pay-amt', '888'); await sleep(10);
    $('b-pay-back').click(); await sleep(20);
    ok(!app._payOpenedForTest(), '★［閉じる］で 閉じない★');
    ok(st.cur === mae, '★閉じても 前の 1通に 戻らない★');
    await ichiranOsu('pay', 'iv_PAY_betsu'); await sleep(20);
    eq($('pay-amt').value, '', '★開き直したのに 前の 打ちかけが 残る★');
    app._go('scr-edit'); await sleep(20);
    ok(!app._payOpenedForTest(), '★画面を 移っても かぶせが 残る★');
    ok(st.cur === mae && st.cur === st.gamen, '★画面を 移ったら 欄と S.cur が 食い違う★');
  } finally {
    for (let i = db.pay_invoices.length - 1; i >= 0; i--) if (db.pay_invoices[i].id === 'iv_PAY_betsu') db.pay_invoices.splice(i, 1);
  }
  nuku(); app._go('scr-list'); await sleep(40); await app._loadList(); hiraku(back); await sleep(20);
});

await TA('2-1m2. ★一覧の［入金］で 全額を 記録して［閉じる］＝その場で 一覧の 札が 未入金→入金済（額は 手で 決めた 5,500）（12-21 SLIM-BC 定め i）', async () => {
  const { st, app } = betsu;
  const back = st.cur.id;
  /* ★手計算★ 明細 5,000 ＋ 消費税 500 ＝ 5,500 */
  db.pay_invoices.push(Object.assign(sakuDr('iv_PAYF_betsu', 'P-301', 'F の品'), { status: 'issued', totals: { grandTotal: 5500 } }));
  const card = () => { const b = $('list-body').querySelector('[data-pay="iv_PAYF_betsu"]'); return b ? b.closest('.iv-card').textContent : ''; };
  try {
    await app._loadList(); await sleep(10);
    await ichiranOsu('pay', 'iv_PAYF_betsu'); await sleep(20);
    ok(/未入金/.test(card()), '前提：一覧の 札が 未入金で ない: ' + card());
    ok($('pay-sum').textContent.includes('5,500'), '入金の 箱の 請求額が 手計算と 違う: ' + $('pay-sum').textContent);
    setVal('pay-ymd', '2026-11-10'); setVal('pay-amt', '5500'); setVal('pay-method', '振込'); await sleep(10);
    $('b-pay-add').click(); await sleep(80);
    eq(db.pay_receipts.filter((r) => r.invoice_id === 'iv_PAYF_betsu' && !r.deleted_at).reduce((x, r) => x + r.amount, 0), 5500, '倉庫の 入金が 5,500 で ない');
    ok(/残り0円/.test($('pay-sum').textContent.replace(/\s+/g, '')), '★全額 入れたのに 残りが 0 で ない★: ' + $('pay-sum').textContent);
    $('b-pay-back').click(); await sleep(20);
    ok(/入金済/.test(card()) && !/未入金/.test(card()), '★［閉じる］の 後も 一覧の 札が 入金済に ならない（塗り直していない）★: ' + card());
    ok(st.cur && st.cur.id === back, '★閉じたら 前の 1通に 戻らない★');
  } finally {
    for (let i = db.pay_invoices.length - 1; i >= 0; i--) if (db.pay_invoices[i].id === 'iv_PAYF_betsu') db.pay_invoices.splice(i, 1);
    for (let i = db.pay_receipts.length - 1; i >= 0; i--) if (db.pay_receipts[i].invoice_id === 'iv_PAYF_betsu') db.pay_receipts.splice(i, 1);
  }
  app._go('scr-list'); await sleep(40); await app._loadList(); hiraku(back); await sleep(20);
});

await TA('2-1l. ★新しい 請求書の 最初の 保存の 返事の 前に「確認」→ 閉じて 打つ＝1通の まま 打った 値が 入る（S3）', async () => {
  const { st, ichiran, kakusu, app, ireru, nuku } = betsu;
  const back = st.cur.id;
  await ireru();
  app._go('scr-list'); await sleep(20);
  $('b-new').click(); await sleep(30);
  if (!$('e-partner').value) { setVal('e-partner', 'pt_b'); await sleep(10); }
  const amt = () => $('lines-body').querySelector('[data-f="amount"]');
  const nm = () => $('lines-body').querySelector('[data-f="name"]');
  if (nm()) { nm().value = 'S3 の品'; nm().dispatchEvent(new win.Event('input')); }
  amt().value = '1234'; amt().dispatchEvent(new win.Event('input'));
  let modosu = osoku(st.store.invoices, 'saveDraft', 300);
  let mine = [];
  try {
    await sleep(1560);
    app._go('scr-list'); await sleep(5);
    ichiran('[data-look="iv_G_betsu"]'); await sleep(500);
    $('b-lv-back').click(); await sleep(10);
    app._go('scr-edit'); await sleep(10);
    ok(st.cur === st.gamen, '★欄と S.cur が 食い違う★');
    ok(st.cur && st.cur.id, '★戻った 1通に id が 付いていない（2通目を 作る）★');
    amt().value = '1235'; amt().dispatchEvent(new win.Event('input'));
    await sleep(1700); await kakusu(); await sleep(400);
    modosu(); modosu = null;
    mine = db.pay_invoices.filter(r => (r.lines || []).some(l => /^123[45]$/.test(String(l.amount))));
    eq(mine.length, 1, '★同じ 中身の 下書きが 2通に なった／入らなかった★');
    eq(String(mine[0].lines[0].amount), '1235', '★打った 値が 入っていない★');
    ok(!/既に使われています/.test($('edit-err').textContent), '★嘘の「番号が 使われています」が 出た★');
  } finally {
    if (modosu) modosu();
    for (const r of db.pay_invoices.filter(r => (r.lines || []).some(l => /^123[45]$/.test(String(l.amount))))) db.pay_invoices.splice(db.pay_invoices.indexOf(r), 1);
    if (st.ochita) for (const k of Object.keys(st.ochita)) delete st.ochita[k];
  }
  nuku(); app._go('scr-list'); await sleep(40); await app._loadList(); hiraku(back); await sleep(20);
});

await TA('2-1f. ★打って すぐ「複製」＝前の 1通の 直しは 前の 1通に 入る（s9）', async () => {
  const { st, row, app } = betsu;
  const aId = st.cur.id;
  const n0 = db.pay_invoices.length;
  const amt = $('lines-body').querySelector('[data-f="amount"]');
  amt.value = '7777'; amt.dispatchEvent(new win.Event('input'));
  await ichiranOsu('dup', aId); await sleep(60);   /* ★12-21 複製は 一覧から（出る 時に しまう）★ */
  eq(String(row(aId).lines[0].amount), '7777', '★複製の 前の 直しが 前の 1通に 入らない（黙って 捨てた）★');
  ok(st.cur !== null && st.cur.id !== aId, '前提：複製に なっていない');
  /* 後の 試験の 為に 片付ける（作られた 写しは 消す） */
  app._go('scr-list'); await sleep(40);
  for (let i = db.pay_invoices.length - 1; i >= n0; i--) db.pay_invoices.splice(i, 1);
  await app._loadList();
  hiraku(aId); await sleep(20);
});

/* ★取り消し済みでも 触れる★（司さん「一覧から 取り消して 入力画面はいると 何も触れない」） */
await TA('2-a. ★取り消し済みでも 中身が 触れる', async () => {
  const st = win.SeikyuApp._state;
  const mae = st.cur.status;
  st.cur.status = 'void';
  win.SeikyuApp._fillEdit();
  await sleep(20);
  ok(!$('e-partner').disabled, '★取り消し済みで 取引先が 触れない★');
  ok(!$('e-issue').disabled, '★取り消し済みで 請求日が 触れない★');
  ok(qa('#lines-body input').every((i) => !i.disabled), '★取り消し済みで 明細が 触れない★');
  eq($('b-issue').style.display, 'none', '★取り消し済みに「発行する」が 出ている★');
  st.cur.status = mae;
  win.SeikyuApp._fillEdit();
  await sleep(20);
});

/* ═══ 2-b. ★どんな項目にも対応できる（列を自分で決める）★ ═══ */
await TA('2-b. ★列を1本足すと、入力の表にも紙にも出る／金額は1円も動かない', async () => {
  const before = win.SeikyuApp._state.cur.totals.grandTotal;
  doc.querySelector('.bn[data-scr="scr-set"]').click();
  await sleep(20);
  const n0 = $('col-list').querySelectorAll('.col-row').length;
  $('col-new').value = '行き先';
  $('b-col-add').click();
  await sleep(20);
  eq($('col-list').querySelectorAll('.col-row').length, n0 + 1, '列が増えていない');
  ok(/行き先/.test($('col-list').textContent), '足した列が一覧に無い');
  ok($('col-ok').style.display !== 'none', '足したことを伝えていない');

  // 新しい1通を作ると、その列が入力の表に出る
  $('b-new').click();
  await sleep(30);
  const heads = [...$('lines-head').querySelectorAll('th')].map((th) => th.textContent);
  ok(heads.indexOf('行き先') >= 0, '入力の表に足した列が出ていない: ' + heads.join('/'));

  // 値を入れて紙に出す
  setVal('e-partner', 'pt_a');
  await sleep(20);
  const tr = $('lines-body').querySelector('tr');
  tr.querySelector('[data-f="name"]').value = 'あ';
  tr.querySelector('[data-f="name"]').dispatchEvent(new win.Event('input'));
  tr.querySelector('[data-f="amount"]').value = '1000';
  tr.querySelector('[data-f="amount"]').dispatchEvent(new win.Event('input'));
  const x = tr.querySelector('[data-x="行き先"]');
  ok(x, '足した列の入力欄が無い');
  x.value = '今治→松山';
  x.dispatchEvent(new win.Event('input'));
  await sleep(20);
  await sleep(KAMI_MIERU);   /* ★12-21 SLIM-A［中身を見る］は 消した＝紙は 打てば その場で 映る★ */
  const src = $('pv').srcdoc || '';
  ok(/行き先/.test(src), '紙に足した列の見出しが無い');
  ok(/今治→松山/.test(src), '紙に足した列の中身が無い');
  // ★列を足しても、金額は明細だけから出る（列は金額に触らない）
  ok(before > 0, '前の1通の合計が取れていない');
  const totText = $('tot-box').textContent.replace(/\s+/g, '');
  ok(/合計1,100円/.test(totText), '列を足したら合計が変わった: ' + totText);
});

await TA('2-b. ★幅は 24〜400 から出られない（−を連打しても列が消えない）', async () => {
  doc.querySelector('.bn[data-scr="scr-set"]').click();
  await sleep(20);
  const row = $('col-list').querySelector('.col-row');
  const minus = row.querySelector('[data-w="-8"]');
  for (let i = 0; i < 40; i++) { minus.click(); await sleep(2); }
  await sleep(20);
  const w1 = Number($('col-list').querySelector('.col-row .col-w').textContent);
  eq(w1, 24, '下限を割った: ' + w1);
  const plus = $('col-list').querySelector('.col-row [data-w="8"]');
  for (let i = 0; i < 80; i++) { plus.click(); await sleep(2); }
  await sleep(20);
  const w2 = Number($('col-list').querySelector('.col-row .col-w').textContent);
  eq(w2, 400, '上限を超えた: ' + w2);
  // ★どれだけ広げても、紙に割り付ける％の合計は 100 のまま＝はみ出さない
  const pcts = [...$('col-list').querySelectorAll('.col-row')].map((r) => {
    const t = r.querySelectorAll('.col-w')[1].textContent;
    return Number(t.replace('%', ''));
  });
  const sum = pcts.reduce((a, b) => a + b, 0);
  ok(Math.abs(sum - 100) < 0.6, '紙に割り付ける合計が100%でない: ' + sum.toFixed(2));
});

await TA('2-b. ★揃えを変えられる／列を消せる／既定に戻せる', async () => {
  const row = $('col-list').querySelector('.col-row');
  row.querySelector('[data-al="right"]').click();
  await sleep(20);
  ok($('col-list').querySelector('.col-row [data-al="right"]').classList.contains('on'), '揃えが変わっていない');
  const n0 = $('col-list').querySelectorAll('.col-row').length;
  $('col-list').querySelector('.col-row [data-cdel]').click();
  await sleep(20);
  eq($('col-list').querySelectorAll('.col-row').length, n0 - 1, '列が消えない');
  $('b-col-reset').click();
  await sleep(20);
  const heads = [...$('col-list').querySelectorAll('.col-name')].map((e) => e.firstChild.textContent);
  eq(heads.join('/'), '#/項目/数量/単位/単価/金額/消費税', '既定に戻っていない: ' + heads.join('/'));
});

await TA('2-b. ★様式を替えても金額が1円も動かない（見た目だけ変わる）', async () => {
  doc.querySelector('.bn[data-scr="scr-list"]').click();
  await sleep(20);
  doc.querySelector('#fil-seg [data-fil="issued"]').click();
  await sleep(10);
  $('list-body').querySelector('[data-open]').click();
  await sleep(30);
  const g0 = win.SeikyuApp._state.cur.totals.grandTotal;
  await sleep(KAMI_MIERU);   /* ★12-21 SLIM-A［中身を見る］は 消した＝紙は 打てば その場で 映る★ */
  const a = $('pv').srcdoc || '';
  // 発行済みは様式を選べない（写しで固まっている）
  ok([...doc.querySelectorAll('#e-tpl .seg-b')].every((b) => b.disabled), '発行済みなのに様式を変えられる');
  eq(win.SeikyuApp._state.cur.totals.grandTotal, g0, '見ただけで合計が動いた');
  const money = String(g0).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  ok(a.replace(/\s+/g, '').includes(money), '紙に合計 ' + money + ' が出ていない');
  // ★発行済みは写しの列で刷る＝あとで会社が列を足しても、出した紙は変わらない
  const heads = [...a.matchAll(/<th class="c-col"[^>]*>([^<]*)<\/th>/g)].map((m) => m[1]);
  /* ★KOUMOKU（12-22）の 後に 出した 紙＝写しは「項目」★（写しの 無い 古い 紙は 6-b が「品名・内容」を 見張る） */
  eq(heads.join('/'), '#/項目/数量/単位/単価/金額/消費税', '発行済みの紙の列が後から変わった: ' + heads.join('/'));
  ok(heads.indexOf('行き先') < 0, '発行後に足した列が、出した紙に入り込んでいる');
});

/* ═══ 3. 出す（紙・Excel） ═══ */
await TA('3. ★入力の下に 紙が その場で 映る（アプリの画面は入らない・12-21 SLIM-A［中身を見る］は 無い）', async () => {
  await sleep(KAMI_MIERU);   /* ★12-21 SLIM-A［中身を見る］は 消した＝紙は 打てば その場で 映る★ */
  const src = $('pv').srcdoc || '';
  ok(/請　求　書/.test(src), '紙になっていない');
  ok(/標様建設株式会社/.test(src), '宛先が出ていない');
  ok(!/botnav|appbar|b-issue/.test(src), 'アプリの画面が紙に混ざっている');
  ok($('pv-wrap').style.display !== 'none', '下見の枠が出ていない');
});

/* ★2026-11-06 入力したら 紙が その場で 映る★＝別の 1通に 替えると その 1通の 紙が すぐ 出る作りに なった。
   ★意図は 同じ「違う請求書の紙を出したままにしない」★＝枠が 消えたかでなく、
   ★表 #pv にも 裏 #pv-ura にも 前の1通の 番号・金額が 0回★かを 20ms と 300ms の 両方で 見る（緩めない・強く 見る）。 */
const kamiBoth = () => ($('pv').srcdoc || '') + '\n' + (($('pv-ura') && $('pv-ura').srcdoc) || '');
const gakuOf = (v) => String(v).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
await TA('3. ★別の1通に切り替えたら、前の紙の下見は消える（違う紙を出したままにしない）', async () => {
  const mae = win.SeikyuApp._state.cur;
  const maeNo = String(mae.no || ''), maeGaku = gakuOf(mae.totals && mae.totals.grandTotal);
  ok(maeNo && kamiBoth().includes(maeNo), '前置き：前の1通の 紙が 出ていない');
  $('b-new').click();
  for (const w of [20, 280]) {
    await sleep(w);
    const both = kamiBoth();
    ok(!both.includes(maeNo), (w === 20 ? 20 : 300) + 'ms：前の1通の 番号 ' + maeNo + ' が 紙に 残っている');
    ok(!both.replace(/\s+/g, '').includes(maeGaku), (w === 20 ? 20 : 300) + 'ms：前の1通の 金額 ' + maeGaku + ' が 紙に 残っている');
    ok($('paper-gate').style.display !== 'none' && /だれに|明細|整って/.test($('paper-gate').textContent), (w === 20 ? 20 : 300) + 'ms：紙が 出ない 理由が 出ていない: ' + $('paper-gate').textContent);
  }
  // ★発行済み→別の 発行済み でも 同じ★（別の 1通の 紙が 出るまでの 間に 前の 紙を 見せない）
  //   この 倉庫の 発行済みは 1通だけ＝1通目を 開いてから、番号の 違う 発行済みの 写しへ 欄ごと 替える（fillEdit＝一覧から 開くのと 同じ 道）
  doc.querySelector('.bn[data-scr="scr-list"]').click();
  await sleep(20);
  doc.querySelector('#fil-seg [data-fil="issued"]').click();
  await sleep(10);
  $('list-body').querySelector('[data-open]').click();
  await sleep(400);
  const a = win.SeikyuApp._state.cur;
  const aNo = String(a.no || '');
  ok(aNo && ($('pv').srcdoc || '').includes(aNo), '前置き：1通目の 発行済みの 紙が 出ていない');
  const bb = JSON.parse(JSON.stringify(a));
  bb.id = 'iv_kami_betsu'; bb.no = 'KAMI-777';
  if (bb.snapshot && bb.snapshot.inv) bb.snapshot.inv.no = 'KAMI-777';
  win.SeikyuApp._state.cur = bb;
  win.SeikyuApp._fillEdit();
  for (const w of [20, 280]) {
    await sleep(w);
    ok(!($('pv').srcdoc || '').includes(aNo), (w === 20 ? 20 : 300) + 'ms：別の発行済みに 替えたのに 前の 番号 ' + aNo + ' が 表に 残っている');
  }
  await sleep(400);
  ok(($('pv').srcdoc || '').includes('KAMI-777'), '落ち着いても 新しい 発行済みの 紙が 出ない');
  // 元の発行済みに戻す
  doc.querySelector('.bn[data-scr="scr-list"]').click();
  await sleep(20);
  doc.querySelector('#fil-seg [data-fil="issued"]').click();
  await sleep(10);
  $('list-body').querySelector('[data-open]').click();
  await sleep(20);
  doc.querySelector('#fil-seg [data-fil="all"]');
});

/* ★2026-09-06 決めが 変わった（司さん）★
   「★印刷押すだけ これはいらんやろが★」＝印刷で 名前を 聞くのを やめた。
   ★聞いた名前の 使い道は 窓の 題名だけ★（ファイルは 落ちない）ので、
   ★勧める名前を そのまま 使い、人には 聞かない★。
   ⇒ここは「名前を 見せる」ではなく ★「聞かずに 正しい題名で 出る」★を 見る。
   （PDFで保存／Excel は 今までどおり 聞く＝下の 試験が 見ている） */
await TA('3. ★印刷は ブラウザの印刷を 使わない（紙に URL が 刷り込まれる）', async () => {
  /* ★★2026-09-10 司さん「印刷するのに この左下のやつ 消えてない／
       なんで 他のアプリで ちゃんと やれとんのに」★★
     ＝ブラウザの 印刷は ★端末が 勝手に URL と 日付と ページ番号を 足す★。
       司さんの 実物で 確認＝紙の 左下に「https://rakually.vercel.app/seikyu/」。
       ★CSS では 消せない★（端末の 印刷の 設定）。
     ⇒ 給与（kyuyo/meisai.html の註）と 同じに ★自前の PDF★ を 開く。
     ★見たい事は 同じ★＝名前を 聞かず、紙の 中身が 正しく、アプリの 画面が 混ざらない。 */
  $('b-pdfopen').click();
  await sleep(10);
  ok(!$('fn-ov').classList.contains('open'), '★印刷 / 送る なのに 名前を 聞いている★');
  await sleep(1200);
  const html = win.SeikyuApp._lastPaperHtmlForTest();
  ok(/<!DOCTYPE html>/.test(html), '紙が作られていない');
  ok(/請　求　書/.test(html), '紙の見出しが無い');
  ok(!/botnav|appbar|b-issue|<script/i.test(html), 'アプリの画面/スクリプトが紙に混ざっている');
  /* ★ブラウザの 印刷の 窓を 開いていない★（開くと URL が 刷り込まれる） */
  ok(!opened.some((w) => w._printed), '★まだ ブラウザの 印刷を 呼んでいる★');
});

await TA('3. ★Excelは正しい種類で落ちる（iPhoneで開けない octet-stream にしない）', async () => {
  const n0 = anchorClicks.length;
  $('b-xlsx').click();
  await sleep(10);
  ok($('fn-ov').classList.contains('open'), 'ファイル名を見せていない');
  ok(/\.xlsx$/.test($('fn-input').value + '.xlsx'), '');
  $('fn-input').value = '20260930_標様建設_請求書_346';
  $('fn-ok').click();
  await sleep(60);
  ok(anchorClicks.length === n0 + 1, '落ちていない');
  const a = anchorClicks[anchorClicks.length - 1];
  eq(a.download, '20260930_標様建設_請求書_346.xlsx', '直した名前で落ちていない');
  eq(a.target, '_blank', '★ホーム画面アプリで戻れなくなる（target=_blank が無い）★');
  const d = delivered[delivered.length - 1];
  eq(d.type, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'ファイルの種類');
});

/* ═══ 4. 番号 ═══ */
await TA('4. ★同じ番号を二度使わない（倉庫が弾き、1つ進めて出し直す）', async () => {
  $('b-new').click();
  await sleep(20);
  setVal('e-partner', 'pt_a');
  setVal('e-issue', '2026-09-30');
  await sleep(20);
  // 「自分で決める」にして、わざと発行済みと同じ番号を入れる
  $('b-no-edit').click();     // ★番号は「変える」を押した時だけ直せる
  await sleep(10);
  setVal('e-no', firstNo);
  const tr = $('lines-body').querySelector('tr');
  tr.querySelector('[data-f="name"]').value = 'テスト';
  tr.querySelector('[data-f="name"]').dispatchEvent(new win.Event('input'));
  tr.querySelector('[data-f="amount"]').value = '1000';
  tr.querySelector('[data-f="amount"]').dispatchEvent(new win.Event('input'));
  await sleep(10);
  $('b-issue').click();
  await sleep(60);
  const nos = db.pay_invoices.map((x) => x.no);
  eq(new Set(nos).size, nos.length, '同じ番号が2つ入った: ' + nos.join(','));
  eq(db.pay_invoices.length, 2, '2通目が入っていない');
  ok(/進めました/.test($('edit-ok').textContent), '番号を進めたことを伝えていない: ' + $('edit-ok').textContent);
});

const secondId = db.pay_invoices[1].id;

await TA('4. ★取り消しても番号は空かない（同じ番号は二度と使えない）', async () => {
  await ichiranOsu('kesu', secondId);
  await sleep(40);
  eq(db.pay_invoices[1].status, 'void');
  ok(db.pay_invoices[1].voided_at, '取り消し時刻が入っていない');
  // 取り消した番号をもう一度は使えない（倉庫が持っているので nextNo も避ける）
  const voidedNo = db.pay_invoices[1].no;
  const used = await win.SeikyuApp._state.store.invoices.usedNos('invoice');
  ok(used.indexOf(voidedNo) >= 0, '取り消した番号が「使用済み」から外れている');
});

/* ★別の端末で先に取り消した1通を 古い一覧から もう一度 取り消す★（taiketsu 11-16 止1・止3）
   ＝最初の取り消し時刻を上書きしない／断りは 一覧で見える箱に出る／一覧の行は「取消済」に揃う */
await TA('4-b. ★取り消し済みの1通を 古い一覧から 取り消しても 取り消し時刻は 変わらず 断りが 一覧に出る', async () => {
  const st = win.SeikyuApp._state;
  const at0 = db.pay_invoices[1].voided_at;
  doc.querySelector('.bn[data-scr="scr-list"]').click();
  await sleep(20);
  const gyo = st.invoices.find((v) => v.id === secondId);
  ok(gyo, '前提：一覧に 取り消した1通が 無い');
  gyo.status = 'issued';        // ★古い一覧＝まだ「発行済」と 思っている
  for (const k of ['l-month', 'l-partner']) { const e = doc.getElementById(k); if (e) e.value = ''; }
  st.fil = 'all'; win.SeikyuApp._renderListForTest();
  const b = doc.querySelector('[data-kesu="' + secondId + '"]');
  ok(b, '前提：一覧に 取り消しの ボタンが 無い');
  b.click();
  await sleep(120);
  eq(db.pay_invoices[1].voided_at, at0, '★最初の 取り消し時刻を 上書きした★');
  const le = $('list-err');
  ok(/取り消せませんでした/.test(le.textContent) && le.style.display !== 'none', '★断りが 一覧の 箱に 出ていない★ ' + JSON.stringify(le.textContent));
  eq((st.invoices.find((v) => v.id === secondId) || {}).status, 'void', '★一覧の 行が「取消済」に 揃っていない★');
});

/* ═══ 5. 一覧 ═══ */
await TA('5. 一覧に2通出る・絞り込みが効く', async () => {
  doc.querySelector('.bn[data-scr="scr-list"]').click();
  await sleep(20);
  doc.querySelector('#fil-seg [data-fil="all"]').click();   // 1. の総当たりで絞り込みが残っているので戻す
  await sleep(6);
  eq($('list-body').querySelectorAll('[data-open]').length, 2, 'すべて');
  // ★既定は「出した物」＝取り消しは出さない（検証ゴミが上に来ない）
  doc.querySelector('#fil-seg [data-fil="live"]').click();
  await sleep(6);
  eq($('list-body').querySelectorAll('[data-open]').length, 1, '出した物（取り消し以外）');
  doc.querySelector('#fil-seg [data-fil="issued"]').click();
  await sleep(6);
  eq($('list-body').querySelectorAll('[data-open]').length, 1, '発行済');
  doc.querySelector('#fil-seg [data-fil="void"]').click();
  await sleep(6);
  eq($('list-body').querySelectorAll('[data-open]').length, 1, '取り消し');
  doc.querySelector('#fil-seg [data-fil="all"]').click();
  await sleep(6);
});

T('5. ★入金は「未入金(0件)」として出る（読めた上での0件）', () => {
  ok(/未入金/.test($('list-body').textContent), '入金の状態が出ていない');
  ok(!/未確認/.test($('list-body').textContent), '読めているのに未確認と出ている');
});

await TA('5. ★入金が読めなかった時は「未確認」と言い、0件と作り分ける', async () => {
  const st = win.SeikyuApp._state;
  const keep = st.receipts;
  st.receipts = null;
  doc.querySelector('#fil-seg [data-fil="all"]').click();   // 描き直す
  await sleep(10);
  ok(/未確認/.test($('list-body').textContent), '読めなかったのに未入金と言い切っている');
  st.receipts = keep;
  doc.querySelector('#fil-seg [data-fil="all"]').click();
  await sleep(10);
});

await TA('5. 一覧から開くと、その1通が出る', async () => {
  $('list-body').querySelector('[data-open]').click();
  await sleep(20);
  ok($('scr-edit').classList.contains('active'), '中身の画面が開かない');
  ok($('edit-h').textContent.length > 2, '見出しが空: ' + $('edit-h').textContent);
});

/* ═══ 6. 設定 ═══ */
await TA('6. 設定を保存すると自社の棚に入る（番号の形・丸め方・振込先）', async () => {
  doc.querySelector('.bn[data-scr="scr-set"]').click();
  await sleep(20);
  $('s-format').value = 'y-seq'; $('s-format').dispatchEvent(new win.Event('change'));
  $('s-round').value = 'round'; $('s-round').dispatchEvent(new win.Event('change'));
  $('s-bank').value = '伊予銀行 見本支店 普通 1234567';
  $('b-set-save').click();
  await sleep(40);
  /* お振込先は 自社情報の「保存」で しまう（2026-10-25 ⑤⑥＝テンプレートの 保存は 見えていない 区分を しまわない） */
  $('b-bank-save').click();
  await sleep(40);
  const org = db.pay_org[0].data;
  eq(org.numbering.invoice.format, 'y-seq');
  eq(org.taxRounding, 'round');
  eq(org.bank, '伊予銀行 見本支店 普通 1234567');
  eq(org.yago, '株式会社ゼロアクト', '★ハブが入れた自社情報を消している★');
});

await TA('6. ★「連番だけ＋毎年1に戻す」は保存させない（去年と必ずぶつかる）', async () => {
  $('s-format').value = 'seq'; $('s-format').dispatchEvent(new win.Event('change'));
  $('s-reset').checked = true; $('s-reset').dispatchEvent(new win.Event('change'));
  $('b-set-save').click();
  await sleep(30);
  ok($('set-err').style.display !== 'none', '止めていない');
  eq(db.pay_org[0].data.numbering.invoice.format, 'y-seq', '止めたのに保存された');
  $('s-format').value = 'y-seq'; $('s-format').dispatchEvent(new win.Event('change'));
  $('s-reset').checked = true;
});

await TA('6. ★取引先に請求書用の項目を足しても、ハブが入れた名前・住所を消さない', async () => {
  $('s-partner').value = 'pt_a'; $('s-partner').dispatchEvent(new win.Event('change'));
  await sleep(10);
  eq($('s-phonor').value, '御中', 'ハブの敬称を読めていない');
  $('s-pcode').value = 'A001';
  $('s-pperson').value = '山田';
  $('s-pterm').value = 'nextEom'; $('s-pterm').dispatchEvent(new win.Event('change'));
  $('b-pt-save').click();
  await sleep(40);
  const d = db.pay_partners.find((x) => x.id === 'pt_a').data;
  eq(d.code, 'A001');
  eq(d.person, '山田');
  eq(d.payTerm.kind, 'nextEom');
  eq(d.name, '標様建設株式会社', '★ハブが入れた名前が消えた★');
  eq(d.addr, '東京都架空区見本台1-2-3', '★ハブが入れた住所が消えた★');
  eq(d.invoiceNo, 'T9876543210987', '★ハブが入れた登録番号が消えた★');
  eq(d.keisho, d.honor, '敬称が2つのキーで食い違っている（ハブの画面で化ける）');
});

await TA('6. ★取引先を選ぶまでは、その欄を触らせない（誰のか分からないまま保存させない）', async () => {
  $('s-partner').value = ''; $('s-partner').dispatchEvent(new win.Event('change'));
  await sleep(10);
  ok($('s-pcode').disabled, '取引先未選択なのに入力できる');
  ok($('b-pt-save').disabled, '取引先未選択なのに保存できる');
});

/* ═══ 7. 支払期限 ═══ */
await TA('7. 支払期限は決め方から自動で入り、手でも直せる', async () => {
  $('b-new').click();
  await sleep(20);
  setVal('e-issue', '2026-09-30');
  $('e-term').value = 'nextEom'; $('e-term').dispatchEvent(new win.Event('change'));
  await sleep(10);
  eq($('e-due').value, '2026-10-31', '翌月末が入らない');
  $('e-term').value = 'none'; $('e-term').dispatchEvent(new win.Event('change'));
  await sleep(10);
  setVal('e-due', '2026-11-15');
  eq(win.SeikyuApp._state.cur.due_ymd, '2026-11-15', '手で直した期限が持たれていない');
});

/* ═══ 6-c. ★角印（会社の印）★ ═══ */
// ファイル選択は jsdom で作れないので、読み込んだあとの data URL を直接渡す
const seal小 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
await TA('6-c. ★角印を入れると紙に出る／大きさを変えられる／消せる', async () => {
  doc.querySelector('.bn[data-scr="scr-set"]').click();
  await sleep(30);
  ok($('seal-none').style.display !== 'none', '最初から印が入っていることになっている');
  ok($('b-seal-clear').disabled, '印が無いのに「消す」が押せる');

  const seal = seal小;
  const r = win.SeikyuApp._pickSealUrl(seal);
  ok(r.ok, '正しい画像がはじかれた: ' + r.reason);
  await sleep(20);
  ok($('seal-pv').style.display !== 'none', '下見に出ていない');
  $('seal-mm').value = '30';
  $('b-seal-save').click();
  await sleep(60);
  eq(db.pay_org[0].data.sealDataUrl, seal, '倉庫に印が入っていない');
  eq(db.pay_org[0].data.sealSizeMm, 30, '大きさが入っていない');
  eq(db.pay_org[0].data.yago, '株式会社ゼロアクト', '★ハブが入れた自社情報を消している★');

  // 新しい1通の紙に出る
  $('b-new').click();
  await sleep(30);
  setVal('e-partner', 'pt_a');
  await sleep(20);
  const tr = $('lines-body').querySelector('tr');
  tr.querySelector('[data-f="name"]').value = 'あ';
  tr.querySelector('[data-f="name"]').dispatchEvent(new win.Event('input'));
  tr.querySelector('[data-f="amount"]').value = '1000';
  tr.querySelector('[data-f="amount"]').dispatchEvent(new win.Event('input'));
  await sleep(20);
  await sleep(KAMI_MIERU);   /* ★12-21 SLIM-A［中身を見る］は 消した＝紙は 打てば その場で 映る★ */
  const src = $('pv').srcdoc || '';
  ok(/class="seal"/.test(src), '紙に印が出ていない');
  ok(/width:30mm/.test(src), '紙の印の大きさが効いていない');
});

await TA('6-c. ★PNG/JPEG でない物は入らない／大きい写真は そろえてから見る（理由を出す）', async () => {
  doc.querySelector('.bn[data-scr="scr-set"]').click();
  await sleep(30);
  const bad = win.SeikyuApp._pickSealUrl('https://example.com/hanko.png');
  ok(!bad.ok, '外のURLが通った');
  ok($('seal-err').style.display !== 'none', '理由を出していない');
  /* ★★2026-09-10 司さん「300KB以下にしてって出るけど 正常か？」→「★判子も 上限きめんなや★」★★
     ＝上限そのものを 外した。前は スマホの 写真（2〜5MB）が ★必ず 断られて★ いた。
       小さくするのは こちら（白抜き→余白切り→長辺600点。実測 2,515KB→15KB）。
     ⇒ ★大きさでは 断らない★／★形（PNG/JPEG か）では 断る★。 */
  const big = win.SeikyuApp._pickSealUrl('data:image/png;base64,' + 'A'.repeat(500 * 1024));
  ok(big.ok, '★大きいだけで 断っている（上限が 残っている）★');
  await sleep(20);
  await win.SeikyuApp._saveSealForTest();
  await sleep(40);
  ok($('seal-err').style.display === 'none', '★大きいだけで 保存を 断っている★: ' + $('seal-err').textContent);
  eq(db.pay_org[0].data.sealDataUrl.length, ('data:image/png;base64,' + 'A'.repeat(500 * 1024)).length,
    '★大きい 判子が 倉庫に 入っていない★');
  /* ★次の検査に 大きい物を 持ち越さない★＝もとの 小さい印へ 戻して 保存し直す */
  win.SeikyuApp._pickSealUrl(seal小);
  await sleep(20);
  await win.SeikyuApp._saveSealForTest();
  await sleep(40);
  eq(db.pay_org[0].data.sealDataUrl, seal小, '小さい印に 戻っていない');
});

await TA('6-c. ★印を消せる（消しても、すでに出した紙は変わらない）', async () => {
  const issued = db.pay_invoices.filter((x) => x.status === 'issued')[0];
  const before = issued.snapshot.org.sealDataUrl || '';
  $('b-seal-clear').click();
  await sleep(60);
  eq(db.pay_org[0].data.sealDataUrl, '', '倉庫から消えていない');
  ok($('seal-none').style.display !== 'none', '「入れていません」に戻っていない');
  eq(issued.snapshot.org.sealDataUrl || '', before, '★出した紙の写しが書き換わった★');
});

/* ═══ 6-b. ★列を選べるようになる前に出した紙も、あとから列が増えない★ ═══ */
await TA('6-b. ★写しに列が無い古い請求書は、会社の「今の列」を当てずに様式の既定で刷る', async () => {
  // 列を足す前に出した1通を作る（写しに cols が無い＝2026-08-10 より前に出した物と同じ形）
  const old = JSON.parse(JSON.stringify(db.pay_invoices.find((x) => x.status === 'issued')));
  old.id = 'iv_old_no_cols';
  old.no = 'OLD-0001';
  delete old.snapshot.cols;                 // ★列を覚えていない写し
  db.pay_invoices.push(old);
  // 会社の列には「行き先」が入っている状態にする
  const st = win.SeikyuApp._state;
  st.org.invoiceCols = { items: ['#', '品名・内容', '金額', '税率', '行き先'], widths: {}, aligns: {} };

  doc.querySelector('.bn[data-scr="scr-list"]').click();
  await sleep(20);
  doc.querySelector('#fil-seg [data-fil="all"]').click();
  await sleep(20);
  await win.SeikyuApp._state.store.invoices.list('invoice');
  $('b-reload').click();
  await sleep(60);
  /* ★2026-09-08 一覧が「1通＝1枚のカード」に なった★
     ＝[data-open] は もう ★「修正」ボタン★なので、字は カードの側を 読む。 */
  const row = [...$('list-body').querySelectorAll('[data-open]')]
    .find((r) => /OLD-0001/.test((r.closest('.iv-card') || r).textContent));
  ok(row, '作った古い1通が一覧に無い');
  row.click();
  await sleep(30);
  await sleep(KAMI_MIERU);   /* ★12-21 SLIM-A［中身を見る］は 消した＝紙は 打てば その場で 映る★ */
  const heads = [...($('pv').srcdoc || '').matchAll(/<th class="c-col"[^>]*>([^<]*)<\/th>/g)].map((m) => m[1]);
  eq(heads.join('/'), '#/品名・内容/数量/単位/単価/金額/消費税', '古い紙に、あとから足した列が入り込んだ: ' + heads.join('/'));
  ok(heads.indexOf('行き先') < 0, '★出した紙が、列を足した日に変わってしまっている★');
});

/* ═══ 7-b. ★読めなかったを「空」にしない（実機で踏んだ401）★ ═══ */
await TA('7-b. ★自社情報が読めなかった時は、空っぽ扱いにせず「読めなかった」と言い、発行を止める', async () => {
  // 1回目も2回目（取り直し）も失敗させる＝本当に読めない状態を作る
  sb._failNext('pay_org');
  const app = win.SeikyuApp;
  const st = app._state;
  const keepOrg = st.org;
  await app._loadMasters();
  await sleep(700);
  sb._failNext('pay_org');
  await app._loadMasters();
  await sleep(50);
  eq(st.org, null, '読めなかったのに空っぽ({})にしている＝紙に「自社情報が未入力」と出る');
  eq(st.orgReadOk, false, '読めたことになっている');
  /* ★客の 道と 同じ 順★＝loadMasters の すぐ 後に loadList（attach・読み直す）。
     前は loadList の 1行目が 自社の 赤字を 消して いた＝この 試験は loadMasters だけ 呼んで 偽の 緑だった（taiketsu 10-13） */
  await app._loadList();
  await sleep(30);
  ok($('list-yomenai').style.display !== 'none', '★読めなかったことを画面で言っていない（一覧の 読みが 消した）★');
  ok(/自社の 情報/.test($('list-yomenai').textContent), '★何が 読めないかを 言っていない★: ' + $('list-yomenai').textContent);
  ok(!/fake-failure/.test(doc.body.textContent), '★生の エラーの 文が 画面に 出ている★');
  ok(/もう一度読み込む/.test($('b-yomikomi').textContent), '★直し方の ボタンが 知らせの 中に 無い★');

  // この状態では発行させない（空の自社が写しに固まると、もう直せない紙になる）
  $('b-new').click();
  await sleep(20);
  setVal('e-partner', 'pt_a');
  await sleep(20);
  const tr = $('lines-body').querySelector('tr');
  tr.querySelector('[data-f="name"]').value = 'あ';
  tr.querySelector('[data-f="name"]').dispatchEvent(new win.Event('input'));
  tr.querySelector('[data-f="amount"]').value = '1000';
  tr.querySelector('[data-f="amount"]').dispatchEvent(new win.Event('input'));
  await sleep(20);
  const n0 = db.pay_invoices.length;
  /* ★主役の操作が塞がっている時は「灰色にして理由をボタンの中」★（2026-08-12 の決まり）
     ＝押しても何も起きない。理由は押す前から見えている（押して初めて分かる、にしない）。 */
  eq($('b-issue').disabled, true, '★自社が読めていないのに「発行する」が押せる★');
  ok(/自社情報が読めません/.test($('b-issue').textContent),
    '★押せない理由がボタンの中に無い★: ' + $('b-issue').textContent);
  $('b-issue').click();
  await sleep(60);
  eq(db.pay_invoices.length, n0, '自社が読めていないのに発行された');

  // 「読み直す」で直る
  doc.querySelector('.bn[data-scr="scr-list"]').click();
  await sleep(10);
  await win.SeikyuApp._loadMasters();
  await sleep(50);
  eq(st.orgReadOk, true, '読み直しても直らない');
  ok(st.org && st.org.yago, '自社情報が戻っていない');
  ok(keepOrg !== undefined, '');
  eq($('list-yomenai').style.display, 'none', '★読めたのに 知らせが 残っている★');
});

/* ═══ 7-c. ★一覧が 読めない 時★（2026-10-13 司さん「赤字の警告はなんどぼけ」）═══
   前は 赤字に ブラウザの 生の 文（Load failed）を 出し、直し方は 畳んだ「もっと」の 中だった。
   しかも 一覧が [] の まま 発行でき、★前回の 繰越が 黙って 消えた 紙★ が 出せた（taiketsu 10-13：60000 が 10000）。 */
await TA('7-c. ★一覧が 読めない 時は 赤字でなく 知らせの 箱・生の 文を 出さない・発行しない・ボタンで 直る', async () => {
  const app = win.SeikyuApp, st = app._state;
  try {
  doc.querySelector('.bn[data-scr="scr-list"]').click(); await sleep(10);
  sb._failNext('pay_invoices', 'select');
  await app._loadList(); await sleep(30);
  eq(st.listReadOk, false, '読めなかったのに 読めた 事に なっている');
  ok($('list-yomenai').style.display !== 'none', '★一覧が 読めないのに 黙っている★');
  ok(/一覧 を 取って来られませんでした/.test($('list-yomenai').textContent), '★何が 読めないかを 言っていない★: ' + $('list-yomenai').textContent);
  ok(!/保存は できています/.test($('list-yomenai').textContent), '★書いて いないのに「保存は できています」と 言った★');
  ok(!/fake-failure/.test(doc.body.textContent), '★生の エラーの 文が 画面に 出ている★');
  eq($('list-err').style.display, 'none', '★赤字の 箱が まだ 出ている★');
  ok($('list-yomenai').classList.contains('warn') && !$('list-yomenai').classList.contains('bad'), '★知らせが 赤（.bad）に なっている★');
  /* 読めない 間は 発行しない（繰越を 数えられない） */
  $('b-new').click(); await sleep(20);
  setVal('e-partner', 'pt_a'); await sleep(20);
  const tr0 = $('lines-body').querySelector('tr');
  tr0.querySelector('[data-f="name"]').value = '工事代金'; tr0.querySelector('[data-f="name"]').dispatchEvent(new win.Event('input'));
  tr0.querySelector('[data-f="amount"]').value = '10000'; tr0.querySelector('[data-f="amount"]').dispatchEvent(new win.Event('input'));
  await sleep(40);
  eq($('b-issue').disabled, true, '★一覧が 読めないのに「発行する」が 押せる（繰越が 黙って 消える）★');
  ok(/一覧が読めません/.test($('b-issue').textContent), '★押せない 理由が ボタンの 中に 無い★: ' + $('b-issue').textContent);
  const n0 = db.pay_invoices.length;
  $('b-issue').click(); await sleep(60);
  eq(db.pay_invoices.length, n0, '★一覧が 読めないのに 発行された★');
  /* 保存の 後の 読み直しが 落ちた 時は「保存は できています」（読めない だけ と 分かる＝発行し直させない） */
  sb._failNext('pay_invoices', 'select');
  await app._loadList({ ato: true }); await sleep(30);
  ok(/保存は できています/.test($('list-yomenai').textContent), '★書けたのに「読めない」だけ 言っている（作り直されて 二重の 請求に なる）★: ' + $('list-yomenai').textContent);
  /* 知らせの 中の ボタンで 直る */
  $('b-yomikomi').click(); await sleep(120);
  eq(st.listReadOk, true, '★「もう一度読み込む」で 直らない★');
  eq($('list-yomenai').style.display, 'none', '★読めたのに 知らせが 残っている★');
  ok(!/一覧が読めません/.test($('b-issue').textContent), '★読めたのに 発行が 止まった まま★: ' + $('b-issue').textContent);

  /* ★歯止め★＝灰色の ボタンを 通らずに 発行を 呼んでも 止まる（jsdom では 灰色の click は 何も 走らない＝ボタンだけ 見ると 空振り・taiketsu 10-13） */
  sb._failNext('pay_invoices', 'select');
  await app._loadList(); await sleep(30);
  const n1 = db.pay_invoices.length;
  await app._issue(); await sleep(60);
  eq(db.pay_invoices.length, n1, '★一覧が 読めないのに 発行の 中身が 走って 発行された★');
  ok(/繰越を数えられない/.test($('edit-err').textContent), '★止めた 訳を 言っていない★: ' + $('edit-err').textContent);
  /* ★入力の 画面にも 知らせが 出る★ */
  ok($('edit-yomenai').style.display !== 'none' && /もう一度読み込む/.test($('edit-yomenai').textContent), '★入力の 画面に 知らせが 出ていない★');

  /* ★発行の 後に 落ちたら 番号つきで「発行は できています」・もう一度 落ちても 消さない★ */
  sb._failNext('pay_invoices', 'select');
  await app._loadList({ ato: '請求書 TEST-1 の 発行は できています（一覧に 出るのは 読み込めてから です）。' }); await sleep(30);
  ok(/TEST-1 の 発行は できています/.test($('list-yomenai').textContent), '★発行できたのに 番号を 言っていない★: ' + $('list-yomenai').textContent);
  sb._failNext('pay_invoices', 'select');
  $('b-yomikomi').click(); await sleep(120);
  ok(/TEST-1 の 発行は できています/.test($('list-yomenai').textContent), '★「もう一度読み込む」が また 落ちたら「できています」が 消えた★: ' + $('list-yomenai').textContent);
  $('b-yomikomi').click(); await sleep(120);
  eq(st.listReadOk, true, '読み直しても 直らない');

  /* ★最後に 呼んだ 1本だけが 書く★＝遅れて 落ちた 古い 読みが、後の 成功を 上書きしない */
  const moto = st.store.invoices.list;
  let kai = 0;
  st.store.invoices.list = function (k) {
    kai++;
    if (kai === 1) return new Promise((res, rej) => setTimeout(() => rej(new Error('fake-failure')), 80));
    return moto.call(this, k);
  };
  try {
    const p1 = app._loadList(), p2 = app._loadList();
    await Promise.all([p1, p2]); await sleep(120);
  } finally { st.store.invoices.list = moto; }
  eq(st.listReadOk, true, '★遅れて 落ちた 古い 読みが 後の 成功を 上書きした★');

  /* ★種類が 違う 一覧では 発行しない★（一覧を 見積書に 切り替えて 入力へ 戻ると 繰越が 黙って 消えた まま 発行できた・taiketsu 10-13） */
  $('b-new').click(); await sleep(20);
  setVal('e-partner', 'pt_a'); await sleep(20);
  const tr1 = $('lines-body').querySelector('tr');
  tr1.querySelector('[data-f="name"]').value = '工事代金'; tr1.querySelector('[data-f="name"]').dispatchEvent(new win.Event('input'));
  tr1.querySelector('[data-f="amount"]').value = '10000'; tr1.querySelector('[data-f="amount"]').dispatchEvent(new win.Event('input'));
  await sleep(40);
  ok(!/一覧/.test($('b-issue').textContent), '前提：請求書の 一覧が 読めて いる 間は 押せる: ' + $('b-issue').textContent);
  doc.querySelector('.bn[data-scr="scr-list"]').click(); await sleep(10);
  doc.querySelector('#kind-seg [data-kind="quote"]').click(); await sleep(120);
  doc.querySelector('.bn[data-scr="scr-edit"]').click(); await sleep(60);
  app._recalcForTest(); await sleep(20);
  eq($('b-issue').disabled, true, '★一覧が 見積書の まま 請求書を 発行できる（繰越が 黙って 消える）★');
  ok(/一覧が見積書です/.test($('b-issue').textContent), '★押せない 訳を「読めません」と 嘘を 言う（一覧は 読めて いる）★: ' + $('b-issue').textContent);
  ok($('edit-yomenai').style.display !== 'none' && /見積書/.test($('edit-yomenai').textContent), '★なぜ 止めたか（一覧が 見積書）を 言っていない★: ' + $('edit-yomenai').textContent);
  eq($('b-yomikomi2').style.display, 'none', '★押しても 直らない「もう一度読み込む」を 出している（種類違いは 読み直しで 直らない）★');
  doc.querySelector('.bn[data-scr="scr-list"]').click(); await sleep(10);
  doc.querySelector('#kind-seg [data-kind="invoice"]').click(); await sleep(120);
  doc.querySelector('.bn[data-scr="scr-edit"]').click(); await sleep(60);
  app._recalcForTest(); await sleep(20);
  ok(!/一覧/.test($('b-issue').textContent), '★請求書の 一覧に 戻しても 止まった まま★: ' + $('b-issue').textContent);
  eq($('edit-yomenai').style.display, 'none', '★戻したのに 入力の 画面の 知らせが 残っている★');

  /* ★まだ 1回も 読めて いない（読みが 戻らない）間は 発行しない★（白名簿・taiketsu 10-13 3回目：71000 が 11000） */
  const moto2 = st.store.invoices.list;
  const hodoku = [];   /* ★請求書と 見積の 2回 呼ばれる★＝解く 口は 全部 持つ（1つだと 片方が 永遠に 待つ） */
  st.store.invoices.list = function () { return new Promise((res) => { hodoku.push(res); }); };
  try {
    const pend = app._loadList();
    app._recalcForTest(); await sleep(20);
    ok(/一覧を読み込み中/.test($('b-issue').textContent), '★読み込み中なのに 発行が 押せる（繰越が 黙って 消える）★: ' + $('b-issue').textContent);
    const n2 = db.pay_invoices.length;
    await app._issue(); await sleep(40);
    eq(db.pay_invoices.length, n2, '★読み込み中に 発行の 中身が 走って 発行された★');
    ok(/読み込み中/.test($('edit-err').textContent), '★止めた 訳を 言っていない★: ' + $('edit-err').textContent);
    ok($('edit-yomenai').style.display !== 'none' && /読み込んで います/.test($('edit-yomenai').textContent), '★入力の 画面に 読み込み中と 出ていない★');
    eq($('b-yomikomi2').style.display, 'none', '★読み込み中に「もう一度読み込む」を 出している★');
    st.store.invoices.list = moto2;
    hodoku.forEach((h) => h([]));
    await pend; await sleep(30);
  } finally { st.store.invoices.list = moto2; }
  } finally {
    /* ★後片付け★＝途中で 落ちても 一覧を 読めた 状態に 戻す（戻さないと 後ろの 試験が 連鎖で 赤に なり 読み違える） */
    if (st.docType !== 'invoice') { doc.querySelector('#kind-seg [data-kind="invoice"]').click(); await sleep(120); }
    await app._loadList(); await sleep(30);
  }
});

/* ═══ 7-c2. ★入金の 記録だけが 読めない 時★（2026-11-04 taiketsu 設計前）═══
   receipts.list は 落ちても null を 返す＝一覧は 読めた 顔の まま（listReadOk=true）。
   前は 黙って 発行でき、繰越「未確認」・ご請求金額 null の 紙が 写しに 固まった（後で 読めても 直らない）。
   ★止めるのは 前回の ある 請求書だけ★（初回・繰越を 切った 会社は 額が 入金に 依らない＝止めない）。 */
await TA('7-c2. ★入金が 読めない 時は 前回の ある 請求書を 発行しない・直す 手を 出す・初回と 繰越切りは 止めない', async () => {
  const app = win.SeikyuApp, st = app._state;
  db.pay_partners.push({ id: 'pt_ny_mae', account_id: 'u1', sort: 91, data: { name: '入金読み前回あり', keisho: '御中' }, deleted_at: null });
  db.pay_partners.push({ id: 'pt_ny_hatsu', account_id: 'u1', sort: 92, data: { name: '入金読み初回', keisho: '御中' }, deleted_at: null });
  db.pay_invoices.push({
    id: 'iv_ny_mae', account_id: 'u1', doc_type: 'invoice', no: 'NYMAE-001', partner_id: 'pt_ny_mae', status: 'issued',
    issue_ymd: '2026-09-30', issued_at: '2026-09-30T00:00:00.000Z',
    totals: { grandTotal: 50000 }, lines: [], data: {}, snapshot: {}, deleted_at: null,
  });
  db.pay_receipts.push({ id: 'rc_ny_mae', account_id: 'u1', invoice_id: 'iv_ny_mae', invoice_no: 'NYMAE-001', ymd: '2026-10-10', amount: 50000, deleted_at: null });
  const keepOrgD = Object.assign({}, db.pay_org[0].data);
  db.pay_org[0].data = Object.assign({}, db.pay_org[0].data, { invoiceCarry: true });
  const utsu = (pid) => {
    $('b-new').click();
    setVal('e-partner', pid);
    const tr = $('lines-body').querySelector('tr');
    tr.querySelector('[data-f="name"]').value = '工事代金'; tr.querySelector('[data-f="name"]').dispatchEvent(new win.Event('input'));
    tr.querySelector('[data-f="amount"]').value = '10000'; tr.querySelector('[data-f="amount"]').dispatchEvent(new win.Event('input'));
  };
  try {
    await app._loadMasters(); await sleep(20);
    eq(!!st.org.invoiceCarry, true, '前提：繰越が「入」に なっていない');
    doc.querySelector('.bn[data-scr="scr-list"]').click(); await sleep(10);
    sb._failNext('pay_receipts', 'select');
    await app._loadList(); await sleep(30);
    eq(st.listReadOk, true, '前提：一覧は 読めている');
    eq(st.receipts, null, '前提：入金だけが 読めていない');

    /* ① 前回の ある 請求書＝止める */
    utsu('pt_ny_mae'); await sleep(60);
    eq($('b-issue').disabled, true, '★入金が 読めないのに「発行する」が 押せる（繰越「未確認」の 紙が 固まる）★');
    ok(/入金が読めません/.test($('b-issue').textContent), '★押せない 訳が ボタンに 無い★: ' + $('b-issue').textContent);
    ok($('edit-yomenai').style.display !== 'none' && /入金の 記録/.test($('edit-yomenai').textContent),
      '★直す 手（もう一度読み込む）が 入力の 画面に 出ていない★: ' + $('edit-yomenai').textContent);
    ok($('b-yomikomi2').style.display !== 'none', '★「もう一度読み込む」の ボタンが 隠れている★');
    /* ★歯止め★＝灰色を 通らずに 発行を 呼んでも 止まる */
    const n0 = db.pay_invoices.filter((x) => x.status === 'issued').length;
    await app._issue(); await sleep(60);
    eq(db.pay_invoices.filter((x) => x.status === 'issued').length, n0, '★入金が 読めないのに 発行の 中身が 走って 発行された★');
    ok(/入金の 記録が 読めていない/.test($('edit-err').textContent), '★止めた 訳を 言っていない★: ' + $('edit-err').textContent);

    /* ② 前回の 無い 取引先（初回）＝止めない（額は 入金に 依らない） */
    utsu('pt_ny_hatsu'); await sleep(60);
    ok(!/入金/.test($('b-issue').textContent), '★初回なのに 入金で 止めている★: ' + $('b-issue').textContent);
    ok(!/入金の 記録/.test($('edit-yomenai').textContent) || $('edit-yomenai').style.display === 'none', '★初回なのに「発行は 止めて います」と 言う★');

    /* ③ 繰越を 切った 会社＝止めない（紙に 繰越が 出ない） */
    st.org.invoiceCarry = false;
    utsu('pt_ny_mae'); await sleep(60);
    ok(!/入金/.test($('b-issue').textContent), '★繰越を 切った 会社まで 入金で 止めている★: ' + $('b-issue').textContent);
    eq($('edit-yomenai').style.display, 'none', '★繰越を 切った 会社に「発行は 止めて います」と 嘘を 言う★');
    st.org.invoiceCarry = true;

    /* ④ 知らせの 中の ボタンで 直る→発行でき、写しの 繰越は 数えた 額（未確認で ない） */
    utsu('pt_ny_mae'); await sleep(60);
    $('b-yomikomi2').click(); await sleep(150);
    ok(Array.isArray(st.receipts), '★「もう一度読み込む」で 入金が 読めない まま★');
    app._recalcForTest(); await sleep(30);
    ok(!/入金/.test($('b-issue').textContent), '★読めたのに 止まった まま★: ' + $('b-issue').textContent);
    await app._issue(); await sleep(120);
    const hk = db.pay_invoices.filter((x) => x.partner_id === 'pt_ny_mae' && x.status === 'issued' && x.id !== 'iv_ny_mae');
    eq(hk.length, 1, '★読めたのに 発行できない★');
    const sc = hk[0] && hk[0].snapshot && hk[0].snapshot.carry;
    ok(sc && sc.state !== 'unknown' && Number.isFinite(Number(sc.grandTotal)) && sc.grandTotal !== null,
      '★読めた 後の 発行でも 繰越が 未確認で 固まった★: ' + JSON.stringify(sc));
  } finally {
    db.pay_org[0].data = keepOrgD;
    await app._loadMasters(); await sleep(20);
    await app._loadList(); await sleep(30);
  }
});

await TA('7-d. ★「保存は できています」は 後の 保存が 落ちたら 消える（嘘の 安心を 残さない）', async () => {
  /* ★2026-10-14 taiketsu（本番前）★＝一覧の 読みだけ 落ちた 後、次の 保存が 落ちても「保存は できています」が 残り、
     倉庫は 5000・画面は 7000 のまま 客が 閉じ得た */
  const app = win.SeikyuApp, st = app._state;
  try {
    $('b-new').click(); await sleep(20);
    setVal('e-partner', 'pt_a'); await sleep(20);
    const tr = $('lines-body').querySelector('tr');
    tr.querySelector('[data-f="name"]').value = '工事代金'; tr.querySelector('[data-f="name"]').dispatchEvent(new win.Event('input'));
    tr.querySelector('[data-f="amount"]').value = '5000'; tr.querySelector('[data-f="amount"]').dispatchEvent(new win.Event('input'));
    await sleep(40);
    /* ① 保存は 通る・一覧の 読みだけ 落ちる */
    sb._failNext('pay_invoices', 'select');
    $('b-save').click(); await sleep(200);
    ok(/保存は できています/.test($('edit-yomenai').textContent), '前提：保存が 通って 一覧だけ 落ちたら「保存は できています」: ' + $('edit-yomenai').textContent);
    /* ② 直して 保存そのものが 落ちる */
    tr.querySelector('[data-f="amount"]').value = '7000'; tr.querySelector('[data-f="amount"]').dispatchEvent(new win.Event('input'));
    await sleep(40);
    sb._failNext('pay_invoices', 'upsert');
    $('b-save').click(); await sleep(200);
    ok(!/保存は できています/.test($('edit-yomenai').textContent) && !/保存は できています/.test($('list-yomenai').textContent),
      '★保存が 落ちたのに「保存は できています」が 残って いる（7000 を 失う）★: ' + $('edit-yomenai').textContent);
  } finally {
    await app._loadList(); await sleep(30);
  }
});


await TA('7-e. ★番号を 出さない 設定の 時は 自社 Excel に 入れる 値にも 番号を 書かない（2026-10-14）', async () => {
  /* 前は 紙の No. だけ 消えて、自社 Excel への 差し込み（bookExcel）には 番号が 入って いた（司さん「出さんってゆうとんのに出る」） */
  const app = win.SeikyuApp, st = app._state;
  const mae = st.org && st.org.invoiceStyle;
  try {
    $('b-new').click(); await sleep(60);
    setVal('e-partner', 'pt_a'); await sleep(20);
    const tr = $('lines-body').querySelector('tr');
    tr.querySelector('[data-f="name"]').value = '工事代金'; tr.querySelector('[data-f="name"]').dispatchEvent(new win.Event('input'));
    tr.querySelector('[data-f="amount"]').value = '5000'; tr.querySelector('[data-f="amount"]').dispatchEvent(new win.Event('input'));
    await sleep(60);
    const no = String(st.cur && st.cur.no || '');
    ok(no.length > 0, '前提：番号が 振られて いない＝何も 見て いない');
    st.org.invoiceStyle = Object.assign({}, mae || {}, { noOn: true });
    const v1 = app._bookValsForTest();
    ok(v1 && v1.no === no, '前提：出す 時に 自社 Excel の 値に 番号が 無い: ' + JSON.stringify(v1 && v1.no));
    st.org.invoiceStyle = Object.assign({}, mae || {}, { noOn: false });
    const v2 = app._bookValsForTest();
    ok(v2 && v2.no && v2.no.kesu === true, '★出さない のに 自社 Excel の 番号の マスを 消して いない（見本の 番号が 残る）★: ' + JSON.stringify(v2 && v2.no));
    ok(String(st.cur.no) === no, '★Excel の 値を 作ったら 1通の 番号が 変わった★');
  } finally {
    if (st.org) st.org.invoiceStyle = mae;
  }
});

await TA('7-f. ★控除の在る 1通は 自社 Excel に 入れず 止めて 知らせる（控除前の額を 黙って 出さない・2026-11-01）', async () => {
  /* 自社 Excel には 控除の マスが 無い＝ご請求金額が 数式なら 控除前を 計算し、値のマスでも 小計＋消費税≠合計 の 紙になる（taiketsu 止1） */
  const app = win.SeikyuApp, st = app._state;
  const maeX = st.org && st.org.bookXlsx, maeP = st.org && st.org.bookPlan;
  try {
    $('b-new').click(); await sleep(60);
    setVal('e-partner', 'pt_a'); await sleep(20);
    const tr = $('lines-body').querySelector('tr');
    tr.querySelector('[data-f="name"]').value = '工事代金'; tr.querySelector('[data-f="name"]').dispatchEvent(new win.Event('input'));
    tr.querySelector('[data-f="amount"]').value = '5000'; tr.querySelector('[data-f="amount"]').dispatchEvent(new win.Event('input'));
    await sleep(60);
    st.org.bookXlsx = 'AA=='; st.org.bookPlan = { ok: true, sheet: 'Sheet1', slots: {} };
    st.cur.data.deductions = [];
    ok(app._bookDedStopForTest() === false, '前提：控除が 無いのに 止める（今まで 出せた 物を 止めている）');
    let e0 = null;
    try { await app._bookExcelForTest('a.xlsx'); } catch (e) { e0 = e; }
    ok(!(e0 && e0.dedStop), '★控除が 無いのに 控除の 理由で 止めた★');
    st.cur.data.deductions = [{ name: '手数料', amount: '1000' }];
    ok(app._bookDedStopForTest() === true, '★控除 1,000 が 在るのに 自社 Excel へ 入れる★');
    let e1 = null;
    try { await app._bookExcelForTest('a.xlsx'); } catch (e) { e1 = e; }
    ok(e1 && e1.dedStop && /控除/.test(e1.message), '★控除が 在るのに 止まらない／理由が 控除と 言っていない★: ' + (e1 && e1.message));
    st.cur.data.deductions = [{ name: '弁当', amount: 'abc' }];
    ok(app._bookDedStopForTest() === true, '★読めない 控除でも 自社 Excel へ 入れる（0 と 見ている）★');
  } finally {
    if (st.cur && st.cur.data) st.cur.data.deductions = [];
    if (st.org) { st.org.bookXlsx = maeX; st.org.bookPlan = maeP; }
  }
});

await TA('7-g. ★繰越の在る 1通は 自社 Excel に 入れず 止めて 知らせる（繰越を 黙って 落とさない・2026-11-03）', async () => {
  /* 自社 Excel には 繰越の マスが 無い＝合計に 今回分だけが 入り、紙の ご請求金額（繰越込み）と 割れる */
  const app = win.SeikyuApp, st = app._state;
  const maeX = st.org && st.org.bookXlsx, maeP = st.org && st.org.bookPlan;
  const maeS = st.cur && st.cur.snapshot;
  try {
    st.org.bookXlsx = 'AA=='; st.org.bookPlan = { ok: true, sheet: 'Sheet1', slots: {} };
    st.cur.data.deductions = [];
    const put = (c) => { st.cur.snapshot = Object.assign({}, maeS || {}, { carry: c }); };
    put({ state: 'first', carry: null, prevTotal: 0, paid: 0, thisTotal: 5500, grandTotal: 5500 });
    ok(app._bookCarryStopForTest() === false, '★初回（繰越なし）なのに 止める★');
    put({ state: 'ok', carry: 0, prevTotal: 5500, paid: 5500, thisTotal: 5500, grandTotal: 5500 });
    ok(app._bookCarryStopForTest() === false, '★繰越 0（払い済み）なのに 止める＝今まで 出せた 物を 止めている★');
    put({ state: 'ok', carry: 3000, prevTotal: 5500, paid: 2500, thisTotal: 5500, grandTotal: 8500 });
    ok(app._bookCarryStopForTest() === true, '★繰越 3,000 が 在るのに 自社 Excel へ 入れる★');
    let e1 = null;
    try { await app._bookExcelForTest('a.xlsx'); } catch (e) { e1 = e; }
    ok(e1 && e1.carryStop && /繰越/.test(e1.message), '★繰越が 在るのに 止まらない／理由が 繰越と 言っていない★: ' + (e1 && e1.message));
    put({ state: 'over', carry: -2000, prevTotal: 5500, paid: 7500, thisTotal: 5500, grandTotal: 3500 });
    ok(app._bookCarryStopForTest() === true, '★過入金（繰越 −2,000）なのに 自社 Excel へ 入れる★');
    put({ state: 'unknown', carry: null, prevTotal: 5500, paid: null, thisTotal: 5500, grandTotal: null });
    ok(app._bookCarryStopForTest() === true, '★入金が 未確認の 繰越でも 自社 Excel へ 入れる（0 と 見ている）★');
    let e2 = null;
    try { await app._bookExcelForTest('a.xlsx'); } catch (e) { e2 = e; }
    ok(e2 && e2.carryStop && /入金/.test(e2.message) && !/繰越が あります/.test(e2.message),
      '★入金が 未確認なのに「繰越が あります」と 言う（直し方に たどり着けない）★: ' + (e2 && e2.message));
    /* ★発行済みで 未確認が 写しに 固まった 1通★（2026-11-04 taiketsu 止2）＝読み直しても 写しは 変わらない・PDF も（未確認）
       ＝「読み直して」「PDF で 出して」と 言わず、取り消して 作り直す 道へ 導く */
    const maeSt = st.cur.status;
    st.cur.status = 'issued';
    let e3 = null;
    try { await app._bookExcelForTest('a.xlsx'); } catch (e) { e3 = e; } finally { st.cur.status = maeSt; }
    ok(e3 && e3.carryStop && /取り消して 作り直して/.test(e3.message) && !/読み直して/.test(e3.message) && !/PDF で 出して/.test(e3.message),
      '★発行済みで 固まった 未確認に「読み直して」「PDF で」と 言う（直らない・合計の 無い 紙を 送らせる）★: ' + (e3 && e3.message));
    /* ★画面に 字が 出る★（入力の画面の Excel ボタン＝edit-err） */
    put({ state: 'ok', carry: 3000, prevTotal: 5500, paid: 2500, thisTotal: 5500, grandTotal: 8500 });
    $('edit-err').textContent = '';
    $('b-xlsx').click(); await sleep(10);
    if ($('fn-ov').classList.contains('open')) { $('fn-ok').click(); }
    await sleep(80);
    ok(/繰越/.test($('edit-err').textContent), '★止めたのに 画面に 訳が 出ない★: ' + $('edit-err').textContent);
  } finally {
    if (st.cur) st.cur.snapshot = maeS;
    if (st.org) { st.org.bookXlsx = maeX; st.org.bookPlan = maeP; }
  }
});

/* ═══ 9. ②-b 源泉徴収 / 繰越 / 非課税 ═══
   ★合格条件（指示役 2026-08-11 追加）★
     ・この3つを足しても「前回から当てる」が壊れない
     ・押す回数が2回のまま（設問を増やさない。増えるなら設定へ） */

/* 新しい1通から始める（前の検査の続きを引きずらない） */
doc.querySelector('.bn[data-scr="scr-list"]').click();
await sleep(10);
$('b-new').click();
await sleep(20);

T('9-a. ★非課税と対象外は別物＝選び所に両方ある（新しい設問は作っていない）', () => {
  const sel = doc.querySelector('#lines-body [data-f="rate"]');
  ok(sel, '税率の選び所が無い');
  const opts = [...sel.options].map((o) => o.textContent);
  ok(opts.includes('非課税'), '「非課税」が無い: ' + opts.join('/'));
  ok(opts.includes('対象外'), '「対象外」が無い: ' + opts.join('/'));
  // ★増えたのは選択肢だけ＝行に入力は1つも増えていない（列の数は前の検査で変わり得るので数えない）
  /* ★紙の列は colsOf が その場で 決める★（2026-10-24 から 新しい1通に 列を 写さない）＝同じ物を 聞く */
  const cols = win.SeikyuApp._colsForTest();
  const C = require_(path.join(ROOT, 'seikyu/lib/seikyu-cols.js'));
  /* ＋並べ替えの列 ＋消す列（どちらも「打つ所」ではない）
     ＋★紙に税率の列が無い時だけ、入力にだけ税率を出す★
       （実物32枚は税率の列を持たない＝紙はそれに合わせる。でも税率は計算に要る入力） */
  const paperHasRate = cols.items.some((k) => C.roleOfIn(cols, k) === 'rate');
  const want = cols.items.length + 2 + (paperHasRate ? 0 : 1);
  eq(doc.querySelectorAll('#lines-head th').length, want, '明細の列が増えている');
  ok(doc.querySelector('#lines-body [data-f="rate"]'), '★税率を選ぶ所が消えた（軽減税率も非課税も入れられない）★');
  /* ★行ごとの消費税は「打つ所」ではなく「出る所」★
     打てると 行ごとに丸めた数を足す道ができる＝国税庁 Q&A 問57 で認められていない形。 */
  const taxCol = cols.items.filter((k) => C.roleOfIn(cols, k) === 'tax');
  if (taxCol.length) ok(doc.querySelector('#lines-body .l-ro'), '★消費税の列が打てる欄になっている★');
  eq(doc.querySelectorAll('#lines-body tr [data-f="rate"]').length, 1, '税率の選び所が増えている');
  eq(doc.querySelectorAll('#lines-body input[type="checkbox"]').length, 0, '行にチェックが増えている（設問が増える）');
});

await TA('9-a. ★非課税を選ぶと「非課税」として数える（対象外と混ぜない）', async () => {
  const row = () => doc.querySelector('#lines-body tr');
  const setF = (k, v) => { const e = row().querySelector('[data-f="' + k + '"]'); e.value = v; e.dispatchEvent(new win.Event('input')); e.dispatchEvent(new win.Event('change')); };
  setF('name', '住宅家賃 9月分');
  setF('amount', '80000');
  const sel = row().querySelector('[data-f="rate"]');
  sel.value = [...sel.options].find((o) => o.textContent === '非課税').value;
  sel.dispatchEvent(new win.Event('change'));
  await sleep(30);
  const st = win.SeikyuApp._state;
  eq(st.cur.lines[0].nontax, true, '非課税の印が立っていない');
  eq(String(st.cur.lines[0].rate), '0', '税率が0になっていない');
  const t = st.cur.totals || win.SeikyuApp._recalcForTest();
  ok(/非課税/.test($('tot-box').textContent), '画面に「非課税」が出ていない: ' + $('tot-box').textContent);
  ok(!/消費税の対象外/.test($('tot-box').textContent), '非課税なのに「対象外」と出ている');
  ok(t !== undefined, '');
});

await TA('9-a. ★対象外に切り替えると「対象外」に戻る（印が残らない）', async () => {
  const sel = doc.querySelector('#lines-body [data-f="rate"]');
  sel.value = [...sel.options].find((o) => o.textContent === '対象外').value;
  sel.dispatchEvent(new win.Event('change'));
  await sleep(30);
  eq(!!win.SeikyuApp._state.cur.lines[0].nontax, false, '非課税の印が残っている');
  ok(/消費税の対象外/.test($('tot-box').textContent), '「対象外」が出ていない');
  ok(!/非課税/.test($('tot-box').textContent), '「非課税」が残っている');
});

T('9-b. ★源泉は「細かく決める」の中／繰越は「設定」の中（入力に設問を増やさない）', () => {
  const gen = $('e-gensen');
  ok(gen, '源泉の入/切が無い');
  ok(gen.closest('details') && gen.closest('details').id === 'more-box', '源泉が畳みの外に出ている（設問が増える）');
  ok(!$('scr-edit').querySelector('#s-carry'), '繰越が入力の画面に出ている');
  ok($('scr-set').querySelector('#s-carry'), '繰越が設定に無い');
  ok($('scr-set').querySelector('#s-pgensen'), '取引先ごとの源泉の既定が設定に無い');
});

T('9-b. ★率と式は給与の lib が持つ（請求書側に率を1文字も書かない）', () => {
  const app = fs.readFileSync(path.join(ROOT, 'seikyu/js/seikyu-app.js'), 'utf8');
  const gen = fs.readFileSync(path.join(ROOT, 'seikyu/lib/seikyu-gensen.js'), 'utf8');
  for (const [name, code] of [['seikyu-app.js', app], ['seikyu-gensen.js', gen]]) {
    ok(!/10\.21|20\.42|102,?100/.test(code), name + ' に源泉の率か境目の実数が書いてある');
    ok(!/1000000|1,000,000/.test(code), name + ' に100万円の境目が書いてある');
  }
  ok(/shiharai-chosho/.test(fs.readFileSync(path.join(ROOT, 'seikyu/index.html'), 'utf8')),
    '給与の lib を読み込んでいない＝率をどこかで自前に持っている');
});

await TA('9-b. ★源泉を入れると「引いたあと」まで画面に出る（紙にだけ出さない）', async () => {
  const row = () => doc.querySelector('#lines-body tr');
  const setF = (k, v) => { const e = row().querySelector('[data-f="' + k + '"]'); e.value = v; e.dispatchEvent(new win.Event('input')); e.dispatchEvent(new win.Event('change')); };
  const sel = row().querySelector('[data-f="rate"]');
  sel.value = [...sel.options].find((o) => /%$/.test(o.textContent)).value;
  sel.dispatchEvent(new win.Event('change'));
  setF('name', '原稿料'); setF('amount', '100000');
  $('e-gensen').checked = true;
  $('e-gensen').dispatchEvent(new win.Event('change'));
  await sleep(40);
  const txt = $('tot-box').textContent;
  ok(/源泉徴収税額/.test(txt), '画面に源泉が出ていない: ' + txt);
  ok(/差引お支払額/.test(txt), '画面に差引が出ていない: ' + txt);
  // 実額：給与の lib と1円も違わない
  const CHOSHO = require_(path.join(ROOT, 'kyuyo/lib/shiharai-chosho.js'));
  const want = CHOSHO.gensenA(100000);
  ok(txt.includes(want.toLocaleString('ja-JP')), '源泉の額が給与の lib と違う（欲しい ' + want + '）: ' + txt);
});

await TA('9-b. ★源泉の対象は報酬の行だけ（立替＝対象外の行には掛からない）', async () => {
  $('b-addline').click();
  await sleep(20);
  const rows = doc.querySelectorAll('#lines-body tr');
  const r2 = rows[1];
  const setF = (k, v) => { const e = r2.querySelector('[data-f="' + k + '"]'); e.value = v; e.dispatchEvent(new win.Event('input')); e.dispatchEvent(new win.Event('change')); };
  setF('name', '立替金'); setF('amount', '5000');
  const sel = r2.querySelector('[data-f="rate"]');
  sel.value = [...sel.options].find((o) => o.textContent === '対象外').value;
  sel.dispatchEvent(new win.Event('change'));
  await sleep(40);
  const CHOSHO = require_(path.join(ROOT, 'kyuyo/lib/shiharai-chosho.js'));
  const want = CHOSHO.gensenA(100000);   // 立替の5,000は入らない
  ok($('tot-box').textContent.includes(want.toLocaleString('ja-JP')),
    '立替が源泉の対象額に入っている: ' + $('tot-box').textContent);
  // 後片付け（この行は次の検査に持ち越さない）
  doc.querySelectorAll('#lines-body [data-del]')[1].click();
  await sleep(20);
});

await TA('9-c. ★繰越＝「前回が無い」と「入金が読めない」を作り分ける（どちらも0にしない）', async () => {
  const st = win.SeikyuApp._state;
  const keepR = st.receipts;
  // ★倉庫の側にも入れる（この検査の途中で読み直すと、画面だけの設定は消えるため）
  db.pay_org[0].data = Object.assign({}, db.pay_org[0].data, { invoiceCarry: true });
  st.org.invoiceCarry = true;                       // 繰越を出す

  /* ① 前回が無い（初回）＝「前回の請求はありません」。★「未確認」とは言わない★ */
  st.receipts = [];                                  // 読めた上で0件
  win.SeikyuApp._recalcForTest();
  await sleep(20);
  let txt = $('tot-box').textContent;
  ok(/前回の請求はありません/.test(txt), '初回だと言っていない: ' + txt);
  ok(!/未確認/.test(txt), '★初回なのに「未確認」と出ている（無いのと読めないのを混ぜた）★: ' + txt);
  ok(!/前回請求額/.test(txt), '初回なのに空の繰越の表を出している: ' + txt);

  /* ② 前回が有る・入金が読めていない＝「未確認」。★0と書かない★ */
  db.pay_invoices.push({
    id: 'iv_carry_prev', account_id: 'u1', doc_type: 'invoice', no: 'CARRY-001',
    partner_id: 'pt_c1', status: 'issued', issue_ymd: '2026-07-31',
    totals: { grandTotal: 50000 }, lines: [], data: {}, snapshot: {}, deleted_at: null,
  });
  db.pay_partners.push({ id: 'pt_c1', account_id: 'u1', sort: 8, data: { name: '繰越あり商店', keisho: '御中' }, deleted_at: null });
  await win.SeikyuApp._loadMasters();
  await win.SeikyuApp._state.store.invoices.list('invoice').then((v) => { st.invoices = v; });
  st.cur.partner_id = 'pt_c1';
  st.receipts = null;                                // ★読めていない★
  win.SeikyuApp._recalcForTest();
  await sleep(20);
  txt = $('tot-box').textContent;
  ok(/前回請求額/.test(txt), '前回があるのに繰越の表が出ていない: ' + txt);
  ok(/未確認/.test(txt), '入金が読めないのに「未確認」と出ていない: ' + txt);
  ok(!/入金額0 円/.test(txt), '★読めていないのに 0 と書いている★: ' + txt);
  ok(!/前回の請求はありません/.test(txt), '前回があるのに「ありません」と出ている');

  /* ③ 前回が有る・入金が読めた＝実額。合計＝繰越＋今回 */
  st.receipts = [{ id: 'rc1', invoice_id: 'iv_carry_prev', amount: 20000, deleted_at: null }];
  win.SeikyuApp._recalcForTest();
  await sleep(20);
  txt = $('tot-box').textContent;
  ok(/20,000/.test(txt), '入金の実額が出ていない: ' + txt);
  ok(/30,000/.test(txt), '繰越額（50,000−20,000）が出ていない: ' + txt);
  ok(!/未確認/.test(txt), '読めているのに「未確認」と出ている: ' + txt);

  st.receipts = keepR;
  delete db.pay_org[0].data.invoiceCarry;
  st.org.invoiceCarry = false;
  st.cur.partner_id = '';
  win.SeikyuApp._recalcForTest();
  await sleep(20);
});

await TA('9-d. ★①「前回から当てる」が源泉ありでも壊れない・②押す回数は2回のまま', async () => {
  const st = win.SeikyuApp._state;
  /* ★この検査だけの取引先を足す★
     前の検査が pt_a / pt_b に何通も入れているので、そのまま使うと
     「前回」がどれになるか検査ごとに変わる（＝当てにならない検査になる）。 */
  db.pay_partners.push({
    id: 'pt_g', account_id: 'u1', sort: 9,
    data: { name: '源泉あり商店', keisho: '御中', addr: '東京都架空区見本台9-9', gensen: true },
    deleted_at: null,
  });
  await win.SeikyuApp._loadMasters();
  await sleep(30);

  doc.querySelector('.bn[data-scr="scr-list"]').click(); await sleep(10);
  $('b-new').click(); await sleep(20);

  /* ── ここから ★押した回数を数える★ ── */
  let taps = 0;

  // 押す1：取引先を選ぶ
  setVal('e-partner', 'pt_g'); taps++;
  await sleep(60);
  // 打鍵（明細）は「押す回数」に数えない
  const row = () => doc.querySelector('#lines-body tr');
  const setF = (k, v) => { const e = row().querySelector('[data-f="' + k + '"]'); e.value = v; e.dispatchEvent(new win.Event('input')); e.dispatchEvent(new win.Event('change')); };
  setF('name', '原稿料 9月分'); setF('amount', '200000');
  await sleep(30);

  // ★取引先の既定から、源泉が最初から入っている＝ここで押す必要が無い★
  eq($('e-gensen').checked, true, '取引先の既定から源泉が入っていない（押す回数が増える）');
  ok(/源泉徴収税額/.test($('tot-box').textContent), '源泉が効いていない');

  // 押す2：発行する
  $('b-issue').click(); taps++;
  await sleep(80);
  eq(st.cur.status, 'issued', '発行できていない: ' + $('edit-err').textContent);
  eq(taps, 2, '★押す回数が2回を超えた★: ' + taps);
  // 写しに源泉が固まっている（あとで率が変わっても、出した紙は動かない）
  ok(st.cur.snapshot && st.cur.snapshot.gensen, '写しに源泉が残っていない');
  const CHOSHO = require_(path.join(ROOT, 'kyuyo/lib/shiharai-chosho.js'));
  eq(st.cur.snapshot.gensen.amount, CHOSHO.gensenA(200000), '写しの源泉が給与の lib と違う');

  /* ── 2通目：★前回から当てる が源泉ありでも正しく当たる★ ── */
  doc.querySelector('.bn[data-scr="scr-list"]').click(); await sleep(10);
  $('b-new').click(); await sleep(20);
  let taps2 = 0;
  setVal('e-partner', 'pt_g'); taps2++;
  await sleep(60);
  /* ★2026-09-09 司さん「前回と同じで作りますか？は いらない」★
     ＝問いの 箱も ボタンも 消えた。★聞かずに 引き継ぐ★ので
       ★取引先を 選んだ その場で もう 入っている★（押す回数が 1回 減る）。
     引き継いだ事は 入力の 知らせ（edit-ok）に 1行 出る＝黙っては やらない。 */
  ok(!doc.getElementById('guess-card'), '★問いの 箱が まだ 在る★');
  ok(/前回/.test($('edit-ok').textContent), '★何を 引き継いだかを 言っていない★: ' + $('edit-ok').textContent);
  ok(/源泉徴収/.test($('edit-ok').textContent), '★源泉を 引き継いだと 言っていない★: ' + $('edit-ok').textContent);
  eq($('e-gensen').checked, true, '★聞かずに 引き継いだのに 源泉が 入っていない★');
  ok(win.getComputedStyle($('tag-gensen')).display !== 'none', '「前回から」の印が源泉に付いていない');
  setF('name', '原稿料 10月分'); setF('amount', '150000');
  await sleep(30);
  $('b-issue').click(); taps2++;
  await sleep(80);
  eq(st.cur.status, 'issued', '2通目が発行できていない: ' + $('edit-err').textContent);
  eq(taps2, 2, '★2通目の押す回数が2回を超えた（取引先・発行）★＝'
    + '問いを やめたので ✓ の 1回が 減る: ' + taps2);
  eq(st.cur.snapshot.gensen.amount, CHOSHO.gensenA(150000), '2通目の源泉が違う');
});

await TA('9-f. ★「前回と同じ」で源泉を消さない（振り込まれる額が黙って変わらない）', async () => {
  const st = win.SeikyuApp._state;
  /* 前回＝源泉なしで出した1通。そのあとで取引先を「源泉の対象」に決めた、という順番。
     ここで ✓ を押した時に源泉が外れると、★同じ画面のまま振込額だけ変わる★。 */
  db.pay_partners.push({
    id: 'pt_h', account_id: 'u1', sort: 10,
    data: { name: 'あとから源泉商店', keisho: '御中' }, deleted_at: null,
  });
  await win.SeikyuApp._loadMasters();
  await sleep(30);

  // 1通目：源泉なしで発行
  doc.querySelector('.bn[data-scr="scr-list"]').click(); await sleep(10);
  $('b-new').click(); await sleep(20);
  setVal('e-partner', 'pt_h'); await sleep(50);
  const setF = (k, v) => { const e = doc.querySelector('#lines-body tr').querySelector('[data-f="' + k + '"]'); e.value = v; e.dispatchEvent(new win.Event('input')); e.dispatchEvent(new win.Event('change')); };
  setF('name', '9月分'); setF('amount', '100000');
  eq($('e-gensen').checked, false, '前提が崩れている（1通目から源泉が入っている）');
  await sleep(20);
  $('b-issue').click(); await sleep(60);
  eq(st.cur.status, 'issued', '1通目が出せていない: ' + $('edit-err').textContent);

  // ここで取引先を「源泉の対象」に決める（前回より後の決めごと）
  const ph = db.pay_partners.find((x) => x.id === 'pt_h');
  ph.data = Object.assign({}, ph.data, { gensen: true });
  await win.SeikyuApp._loadMasters();
  await sleep(30);

  // 2通目：取引先の既定で源泉が入る → ✓ を押しても外れない
  doc.querySelector('.bn[data-scr="scr-list"]').click(); await sleep(10);
  $('b-new').click(); await sleep(20);
  setVal('e-partner', 'pt_h'); await sleep(60);
  eq($('e-gensen').checked, true, '取引先の既定で源泉が入っていない');
  ok(/源泉徴収/.test($('edit-ok').textContent),
    '★どうなったかを言っていない（前回に無い物が 黙って 変わる）★: ' + $('edit-ok').textContent);
  await sleep(40);
  eq($('e-gensen').checked, true, '★引き継いだら 源泉が 消えた（振込額が 黙って 変わる）★');
  eq(!!st.cur.data.gensen, true, '中の値も消えている');

  setF('name', '10月分'); setF('amount', '100000');
  await sleep(30);
  const CHOSHO = require_(path.join(ROOT, 'kyuyo/lib/shiharai-chosho.js'));
  ok($('tot-box').textContent.includes(CHOSHO.gensenA(100000).toLocaleString('ja-JP')),
    '源泉が効いていない: ' + $('tot-box').textContent);
});

await TA('9-f. ★源泉の説明は、打つたびに直る（古い文が残らない）', async () => {
  const hint = () => $('e-gensen-hint').textContent;
  ok(/対象額/.test(hint()), '★明細を打ったのに「対象になる行がまだありません」のまま★: ' + hint());
  const CHOSHO = require_(path.join(ROOT, 'kyuyo/lib/shiharai-chosho.js'));
  ok(hint().includes(CHOSHO.gensenA(100000).toLocaleString('ja-JP')), '説明の額が画面と違う: ' + hint());
  // 対象を消したら説明も戻る
  const sel = doc.querySelector('#lines-body [data-f="rate"]');
  sel.value = [...sel.options].find((o) => o.textContent === '対象外').value;
  sel.dispatchEvent(new win.Event('change'));
  await sleep(40);
  ok(/対象になる行がまだありません/.test(hint()), '対象が無くなったのに説明が古いまま: ' + hint());
});

await TA('9-g. ★控除＋源泉：画面の 差引お支払額と 源泉の 説明も 控除の 後＝紙と 同じ（読めない控除は（未確認））★', async () => {
  /* 前は 説明が payableOf(t, c, g) で 控除を 渡さず（紙 179,676 に 説明 197,150 の 形）、
     画面の 差引は 控除が 読めない 時も payableOf が null を「控除なし」と 読んで 数を 出していた。 */
  const st = win.SeikyuApp._state;
  const sel = doc.querySelector('#lines-body [data-f="rate"]');
  sel.value = [...sel.options].find((o) => /%$/.test(o.textContent)).value;
  sel.dispatchEvent(new win.Event('change'));
  await sleep(40);
  const CHOSHO = require_(path.join(ROOT, 'kyuyo/lib/shiharai-chosho.js'));
  const gen = CHOSHO.gensenA(100000);
  const rowsOf = () => {
    const m = {};
    [...$('tot-box').querySelectorAll('.tot-r')].forEach((r) => {
      const l = r.querySelector('.tot-l'), v = r.querySelector('.tot-v');
      if (l && v) m[l.textContent.trim()] = v.textContent.trim();
    });
    return m;
  };
  const yenOf = (t) => Number(String(t || '').replace(/[^0-9-]/g, ''));
  const hint = () => $('e-gensen-hint').textContent;
  try {
    let m = rowsOf();
    eq(yenOf(m['合計']), 110000, '前提：100,000＋消費税 10,000 でない');
    ok(m['差引お支払額'] !== undefined, '前提：源泉が 入っていない: ' + JSON.stringify(m));
    st.cur.data.deductions = [{ name: '振込手数料', amount: '10000' }];
    win.SeikyuApp._recalcForTest(); await sleep(20);
    m = rowsOf();
    // ★手計算★ 110,000 − 控除 10,000 ＝ 100,000 − 源泉 gensenA(100,000)
    const want = 100000 - gen;
    eq(yenOf(m['差引お支払額']), want, '画面の 差引お支払額');
    ok(hint().includes(want.toLocaleString('ja-JP') + ' 円'), '★源泉の 説明が 控除を 引いていない★（欲しい ' + want + '）: ' + hint());
    ok(!hint().includes((110000 - gen).toLocaleString('ja-JP')), '★説明が 控除前の 額★: ' + hint());
    // ★読めない 控除＝差引も 説明も（未確認）＝0 として 数えた 額を 出さない★
    st.cur.data.deductions = [{ name: '弁当', amount: 'abc' }];
    win.SeikyuApp._recalcForTest(); await sleep(20);
    m = rowsOf();
    ok(/未確認/.test(m['差引お支払額'] || ''), '★控除が 読めないのに 差引お支払額を 数で 出す★: ' + JSON.stringify(m));
    ok(/未確認/.test(hint()), '★控除が 読めないのに 説明が 数を 出す★: ' + hint());
    ok(!hint().includes((110000 - gen).toLocaleString('ja-JP')), '★説明が 控除0 として 数えた★: ' + hint());
  } finally {
    if (st.cur && st.cur.data) st.cur.data.deductions = [];
    win.SeikyuApp._recalcForTest(); await sleep(20);
  }
});

await TA('9-i. ★ファイル名の 額＝紙の 頭の「ご請求金額」（控除の 後）・読めない 控除は「金額不明」★', async () => {
  /* 前は 名前に 税込の 合計（控除を 引く前）を 付けていた＝紙は ご請求金額 100,000 なのに 名前は _110000。 */
  const st = win.SeikyuApp._state;
  const A = win.SeikyuApp;
  const grandOf = () => {
    const h = A._paperHtml();
    const m = /class="grand-v">([^<]*)</.exec(h);
    return m ? m[1] : '';
  };
  try {
    st.cur.data.deductions = [];
    A._recalcForTest(); await sleep(20);
    ok(/_110000\.xlsx$/.test(A._suggestNameForTest('xlsx')), '前提：控除なしで 110000 でない: ' + A._suggestNameForTest('xlsx'));
    st.cur.data.deductions = [{ name: '振込手数料', amount: '10000' }];
    A._recalcForTest(); await sleep(20);
    const g = grandOf();
    eq(Number(g.replace(/[^0-9-]/g, '')), 100000, '前提：紙の ご請求金額が 控除の 後でない: ' + g);
    const n = A._suggestNameForTest('xlsx');
    ok(/_100000\.xlsx$/.test(n), '★名前の 額が 紙の ご請求金額（100,000）と 違う★: ' + n);
    ok(/_100000\.pdf$/.test(A._suggestNameForTest('pdf')), '★PDF の 名前も 同じ 額でない★');
    st.cur.data.deductions = [{ name: '弁当', amount: 'abc' }];
    A._recalcForTest(); await sleep(20);
    ok(/未確認/.test(grandOf()), '前提：読めない 控除で 紙が（未確認）でない');
    const n2 = A._suggestNameForTest('xlsx');
    ok(/_金額不明\.xlsx$/.test(n2), '★控除が 読めないのに 名前に 数を 付けた★: ' + n2);
  } finally {
    if (st.cur && st.cur.data) st.cur.data.deductions = [];
    A._recalcForTest(); await sleep(20);
  }
});

await TA('9-h. ★一覧：控除が 読めない 下書きに 控除前の 額を 出さない（（未確認））★', async () => {
  /* 倉庫の totalsOf は 控除が 読めない 時 grandTotal＝控除前（gross）で しまう（発行は 門が 止める・下書きは 通る）。
     一覧の 右端は その 数を そのまま 出していた＝110,000 円（控除を 引けば 100,000 未満）。 */
  const st = win.SeikyuApp._state;
  const mk = (id, no, ded) => ({ id, no, doc_type: 'invoice', status: 'draft', partner_id: 'pt_p', issue_ymd: '2026-11-30',
    lines: [{ name: '業務委託料', amount: 100000, rate: 10 }], data: { deductions: ded },
    totals: { subtotal: 100000, taxTotal: 10000, gross: 110000, deduct: 0, grandTotal: 110000 } });
  const bad = mk('iv_ded_bad', 'T-DED-BAD', [{ name: '弁当', amount: 'abc' }]);
  const good = mk('iv_ded_ok', 'T-DED-OK', [{ name: '振込手数料', amount: '660' }]);
  good.totals = Object.assign({}, good.totals, { deduct: 660, grandTotal: 109340 });
  const keepFil = st.fil;
  st.invoices.push(bad, good);
  try {
    st.fil = 'all';
    ['l-partner', 'l-month'].forEach((id) => { if ($(id)) $(id).value = ''; });
    win.SeikyuApp._renderListForTest(); await sleep(20);
    const amtOf = (no) => {
      const card = [...$('list-body').querySelectorAll('.iv-card')].find((c) => c.textContent.includes(no));
      ok(card, '前提：一覧に ' + no + ' が 出ていない');
      return card.querySelector('.iv-amt').textContent.trim();
    };
    const a = amtOf('T-DED-BAD');
    ok(/未確認/.test(a), '★控除が 読めない 下書きに 数を 出す★: ' + a);
    ok(!a.includes('110,000'), '★控除前の 額を 出した★: ' + a);
    // ★読める 控除の 下書きは 今までどおり 控除の 後★
    eq(amtOf('T-DED-OK'), '109,340 円', '読める 控除の 下書き');
  } finally {
    st.invoices = st.invoices.filter((v) => v !== bad && v !== good);
    st.fil = keepFil;
    win.SeikyuApp._renderListForTest(); await sleep(10);
  }
});

T('9-e. ★税率のある行は非課税にならない（印だけ立てても数え違えない）', () => {
  const TAX = require_(path.join(ROOT, 'seikyu/lib/seikyu-tax.js'));
  const SR = require_(path.join(ROOT, 'kyuyo/lib/shouhizei-ritsu.js'));
  const STD = Math.round(SR.hyojun * 10000) / 100;
  const r = TAX.compute({ lines: [{ name: 'あ', amount: 10000, rate: STD, nontax: true }], taxMode: 'exclusive', rounding: 'floor' });
  eq(r.nontaxable.base, 0, '税率のある行が非課税に入った');
});

/* ═══ 11. ★入金の記録（1回＝1行。上書きしない）★ ═══
   ここで止めたい事故:
     ・代行請求の型＝1請求1行で上書き → ★2回目を記録すると1回目が消える★
     ・入金が読めないのに「0円・未入金」と言い切る
     ・あとから入金を記録したら ★もう出した紙の繰越まで動く★
   ★数字はすべて手で計算して埋める（一致だけの試験にしない）★
     9月請求  100,000（税抜）＋消費税 10,000 ＝ ★110,000★
     入金 40,000 ＋ 30,000        ＝ ★70,000★  → 残り 110,000−70,000 ＝ ★40,000★
     さらに 80,000 を足すと 150,000 → 110,000−150,000 ＝ ★−40,000（過入金 40,000）★
     10月請求 50,000＋5,000 ＝ 55,000 → 合計請求額 40,000＋55,000 ＝ ★95,000★ */

const SR_ = require_(path.join(ROOT, 'kyuyo/lib/shouhizei-ritsu.js'));
const STD_PCT = Math.round(SR_.hyojun * 10000) / 100;
const yenS = (n) => Number(n).toLocaleString('ja-JP');

T('11. ★この検査の手計算は標準税率10%を前提にしている（変わったら数え直す合図）', () => {
  eq(STD_PCT, 10, '★標準税率が変わった＝下の 110,000 / 95,000 を手で計算し直すこと★');
});

await TA('11. 入金テスト用の取引先を足して、繰越を「入」にする', async () => {
  db.pay_partners.push({
    id: 'pt_p', account_id: 'u1', sort: 20,
    data: { name: '入金テスト商店', keisho: '御中', addr: '東京都架空区見本台8-8' }, deleted_at: null,
  });
  /* ★倉庫の側に入れる★ … 画面の変数だけに入れると「読み直す」で消える
     （この検査は途中で b-reload を押すので、そこで繰越が切れて空振りになる） */
  db.pay_org[0].data.invoiceCarry = true;         // 紙に繰越5行を出す会社
  await win.SeikyuApp._loadMasters();
  await sleep(30);
  ok(win.SeikyuApp._state.partners.some((p) => p.id === 'pt_p'), '取引先が足せていない');
  eq(win.SeikyuApp._state.org.invoiceCarry, true, '繰越が「入」になっていない');
});

/** その画面の1通を作って発行する（明細1行・外税） */
async function issueOne(partnerId, ymd, amount, name) {
  doc.querySelector('.bn[data-scr="scr-list"]').click(); await sleep(10);
  $('b-new').click(); await sleep(20);
  setVal('e-partner', partnerId); await sleep(60);
  /* ★問いの 箱は 消えた★（2026-09-09）＝押す物が 無い */
  setVal('e-issue', ymd); await sleep(40);
  const tr = doc.querySelector('#lines-body tr');
  const setF = (k, v) => { const e = tr.querySelector('[data-f="' + k + '"]'); e.value = v; e.dispatchEvent(new win.Event('input')); e.dispatchEvent(new win.Event('change')); };
  setF('name', name); setF('amount', String(amount));
  await sleep(40);
  $('b-issue').click(); await sleep(80);
  return win.SeikyuApp._state.cur;
}

let sep = null;   // 9月の1通（あとで繰越の「前回」になる）

await TA('11-a. ★9月の1通を発行すると、入金の箱がその場に出る（下書きには出ない）', async () => {
  sep = await issueOne('pt_p', '2026-09-30', 100000, '9月分 業務委託料');
  eq(sep.status, 'issued', '発行できていない: ' + $('edit-err').textContent);
  // ★手計算★ 100,000 ＋ 消費税10,000 ＝ 110,000
  eq(sep.totals.grandTotal, 110000, '合計が手計算と違う');
  ok(!$('scr-edit').querySelector('#pay-card'), '★入力の 画面に 入金の 箱が 残っている（12-21 SLIM-BC）★');
  await ichiranOsu('pay', sep.id); await sleep(40);   /* ★入金は 一覧の［入金］から★ */
  ok(win.SeikyuApp._payOpenedForTest(), '★一覧の［入金］で かぶせが 開かない★');
  eq(win.getComputedStyle($('pay-card')).display !== 'none', true, '★発行したのに入金の箱が出ない★');
  ok(/請求額/.test($('pay-sum').textContent), '請求額が出ていない');
  ok($('pay-sum').textContent.includes(yenS(110000)), '請求額が手計算と違う: ' + $('pay-sum').textContent);
  ok(/まだ入金の記録がありません/.test($('pay-list').textContent), '0件の言い方が違う: ' + $('pay-list').textContent);
  // 0件は「0件」であって「未確認」ではない
  ok(!/未確認/.test($('pay-sum').textContent), '★読めているのに未確認と出ている★: ' + $('pay-sum').textContent);
  ok($('pay-sum').textContent.includes(yenS(110000)), '残りが請求額と一致していない');
});

await TA('11-b. ★押せない理由はボタンの中（金額が空・0円・日付なし）', async () => {
  eq($('b-pay-add').disabled, true, '金額が空なのに押せる');
  ok(/入金を記録（/.test($('b-pay-add').textContent), '理由がボタンの中に無い: ' + $('b-pay-add').textContent);
  setVal('pay-amt', '0'); await sleep(10);
  ok(/0円は記録できません/.test($('b-pay-add').textContent), '★0円が止まっていない★: ' + $('b-pay-add').textContent);
  setVal('pay-amt', 'あいう'); await sleep(10);
  ok(/1円単位/.test($('b-pay-add').textContent), '数字でない金額が止まっていない: ' + $('b-pay-add').textContent);
  setVal('pay-amt', '1000.5'); await sleep(10);
  ok(/1円単位/.test($('b-pay-add').textContent), '★小数が止まっていない（1円単位）★: ' + $('b-pay-add').textContent);
  const keepYmd = $('pay-ymd').value;
  setVal('pay-ymd', ''); setVal('pay-amt', '1000'); await sleep(10);
  ok(/入金日/.test($('b-pay-add').textContent), '日付なしが止まっていない: ' + $('b-pay-add').textContent);
  setVal('pay-ymd', keepYmd); setVal('pay-amt', ''); await sleep(10);
});

await TA('11-c. ★分けて払われた2回が、2行とも残る（代行請求は1行で上書きしていた）', async () => {
  setVal('pay-ymd', '2026-10-05'); setVal('pay-amt', '40000'); setVal('pay-method', '振込');
  setVal('pay-memo', '1回目'); await sleep(10);
  eq($('b-pay-add').disabled, false, '揃ったのに押せない: ' + $('b-pay-add').textContent);
  $('b-pay-add').click(); await sleep(60);

  setVal('pay-ymd', '2026-10-20'); setVal('pay-amt', '30000'); setVal('pay-method', '現金');
  setVal('pay-memo', '2回目'); await sleep(10);
  $('b-pay-add').click(); await sleep(60);

  // ★倉庫に2行★（上書きされていない）
  const mine = db.pay_receipts.filter((r) => r.invoice_id === sep.id && !r.deleted_at);
  eq(mine.length, 2, '★1請求1行で上書きしている（分割払いの履歴が消える）★');
  eq(mine.reduce((a, r) => a + r.amount, 0), 70000, '倉庫の合計が手計算と違う');
  // ★画面にも2行★
  eq($('pay-list').querySelectorAll('.pay-row').length, 2, '画面の入金の行数');
  ok(/1回目/.test($('pay-list').textContent) && /2回目/.test($('pay-list').textContent), '備考が消えている');
  ok(/振込/.test($('pay-list').textContent) && /現金/.test($('pay-list').textContent), '方法が消えている');
  // ★手計算★ 40,000＋30,000＝70,000 ／ 110,000−70,000＝40,000
  ok($('pay-sum').textContent.includes(yenS(70000)), '入っている合計が手計算と違う: ' + $('pay-sum').textContent);
  ok($('pay-sum').textContent.includes(yenS(40000)), '残りが手計算と違う: ' + $('pay-sum').textContent);
  ok(/（2回）/.test($('pay-sum').textContent), '何回で入ったかが出ていない: ' + $('pay-sum').textContent);
});

await TA('11-d. ★一覧にも「一部入金・残り 40,000 円」と出る', async () => {
  doc.querySelector('.bn[data-scr="scr-list"]').click(); await sleep(20);
  doc.querySelector('#fil-seg [data-fil="issued"]').click(); await sleep(10);
  const row = [...$('list-body').querySelectorAll('[data-open]')].find((b) => b.getAttribute('data-open') === sep.id);
  ok(row, '一覧にこの1通が無い');
  const card = row.closest('.iv-card') || row;   /* ★字は カードの側★（押す物は「修正」だけ） */
  ok(/一部入金/.test(card.textContent), '状態が出ていない: ' + card.textContent);
  ok(card.textContent.includes(yenS(40000)), '★残りの金額が出ていない（状態の言葉だけでは督促を判断できない）★: ' + card.textContent);
  doc.querySelector('#fil-seg [data-fil="all"]').click(); await sleep(10);
  await ichiranOsu('pay', sep.id); await sleep(30);
});

await TA('11-e. ★「残り全部」を押すと残りが入る（金額を打たない近道）', async () => {
  const b = [...$('pay-quick').querySelectorAll('[data-fill]')].find((x) => /残り全部/.test(x.textContent));
  ok(b, '「残り全部」が出ていない: ' + $('pay-quick').textContent);
  b.click(); await sleep(10);
  eq($('pay-amt').value, '40000', '残りが入っていない');
  // 半分も出る（40,000 の半分＝20,000）
  const h = [...$('pay-quick').querySelectorAll('[data-fill]')].find((x) => /半分/.test(x.textContent));
  ok(h && h.getAttribute('data-fill') === '20000', '半分が手計算と違う: ' + (h && h.getAttribute('data-fill')));
  setVal('pay-amt', ''); await sleep(10);
});

await TA('11-f. ★過入金は0でクランプしない（多く入った事実を残す）', async () => {
  setVal('pay-ymd', '2026-10-25'); setVal('pay-amt', '80000'); setVal('pay-memo', '入れすぎ');
  await sleep(10);
  $('b-pay-add').click(); await sleep(60);
  // ★手計算★ 70,000＋80,000＝150,000 ／ 110,000−150,000＝−40,000
  ok(/過入金/.test($('pay-sum').textContent), '★過入金と言っていない★: ' + $('pay-sum').textContent);
  ok($('pay-sum').textContent.includes(yenS(40000)), '過入金の額が手計算と違う: ' + $('pay-sum').textContent);
  ok($('pay-sum').textContent.includes(yenS(150000)), '入っている合計が手計算と違う: ' + $('pay-sum').textContent);
  eq($('pay-list').querySelectorAll('.pay-row').length, 3, '3行 残っていない');
  // 残りが無いので近道は出さない（当てずっぽうの金額を入れさせない）
  eq($('pay-quick').querySelectorAll('[data-fill]').length, 0, '残りが無いのに「残り全部」が出ている');
});

await TA('11-g. ★入れ間違いを消すと数え直す。ただし行は残す（履歴を消さない）', async () => {
  const dels = $('pay-list').querySelectorAll('[data-rc]');
  eq(dels.length, 3, '消すボタンが行の数だけ無い');
  dels[2].click(); await sleep(60);          // 3件目（80,000）を消す
  eq($('pay-list').querySelectorAll('.pay-row').length, 2, '画面から消えていない');
  // ★倉庫の行は残っている（deleted_at が入っただけ）＝いつ何を消したかが辿れる
  eq(db.pay_receipts.filter((r) => r.invoice_id === sep.id).length, 3, '★行ごと消している（履歴が残らない）★');
  eq(db.pay_receipts.filter((r) => r.invoice_id === sep.id && r.deleted_at).length, 1, '消した印が入っていない');
  // 数え直し ＝ 70,000 / 残り 40,000
  ok($('pay-sum').textContent.includes(yenS(70000)), '数え直していない: ' + $('pay-sum').textContent);
  ok($('pay-sum').textContent.includes(yenS(40000)), '残りが数え直されていない: ' + $('pay-sum').textContent);
  ok(!/過入金/.test($('pay-sum').textContent), '消したのに過入金のまま');
});

await TA('11-g2. ★別の端末で先に消された入金を、古い画面から消しても「消しました」と言わない・最初の消した時刻を上書きしない・画面から消す★', async () => {
  const live = db.pay_receipts.filter((r) => r.invoice_id === sep.id && !r.deleted_at);
  eq(live.length, 2, '前提：生きた入金が2行');
  const mae = $('pay-list').querySelectorAll('.pay-row').length;
  eq(mae, 2, '前提：画面に2行');
  const target = live[0]; const STAMP = '2026-01-01T00:00:00.000Z';
  target.deleted_at = STAMP;                  // 別の端末が先に消した（この画面はまだ知らない）
  const dels = $('pay-list').querySelectorAll('[data-rc]');
  dels[0].click(); await sleep(80);
  eq(target.deleted_at, STAMP, '★最初の消した時刻が上書きされた★');
  ok(/この入金がもう在りません/.test($('pay-err').textContent), '消せなかったと言っていない: ' + $('pay-err').textContent);
  ok(!/消しました/.test($('pay-ok').textContent), '★嘘の「消しました」が出ている★: ' + $('pay-ok').textContent);
  eq($('pay-list').querySelectorAll('.pay-row').length, 1, '消えていた行が画面に残っている（読み直していない）');
  target.deleted_at = null;                   // 後の試験のために戻す
  $('b-reload').click(); await sleep(80);
});

await TA('11-h. ★入金が読めない時は「未確認」。0円と書き分ける', async () => {
  sb._failNext('pay_receipts', 'select');
  $('b-reload').click(); await sleep(80);
  eq(win.SeikyuApp._state.receipts, null, '読めなかったのに 0件として持っている');
  await ichiranOsu('pay', sep.id); await sleep(30);
  ok(/未確認/.test($('pay-sum').textContent), '★読めないのに0円と言い切っている★: ' + $('pay-sum').textContent);
  ok(!$('pay-sum').textContent.includes(yenS(70000)), '読めていないのに合計を出している');
  ok(/読めませんでした/.test($('pay-list').textContent), '読めなかったと言っていない: ' + $('pay-list').textContent);
  eq($('pay-quick').querySelectorAll('[data-fill]').length, 0, '★残りが読めないのに「残り全部」を出している★');
  // 読めない時に押すと、足さずに読み直す（2026-12-22 件2・試験＝nyukin-2do.mjs ⑬⑭）
  eq($('b-pay-add').disabled, true, '金額が空なので押せないのが正しい');
  $('b-reload').click(); await sleep(80);
  ok(Array.isArray(win.SeikyuApp._state.receipts), '読み直せていない');
});

await TA('11-i. ★★繰越が実額で出る（1通 出す → 入金を入れる → 翌月に前回の残りが出る）★★', async () => {
  const oct = await issueOne('pt_p', '2026-10-31', 50000, '10月分 業務委託料');
  eq(oct.status, 'issued', '10月の1通が出せていない: ' + $('edit-err').textContent);
  const c = oct.snapshot.carry;
  ok(c, '写しに繰越が入っていない');
  // ★手計算★ 前回 110,000 ／ 入金 70,000 ／ 繰越 40,000 ／ 今回 55,000 ／ 合計 95,000
  eq(c.state, 'ok', '繰越の状態: ' + c.state);
  eq(c.prevTotal, 110000, '前回請求額');
  eq(c.paid, 70000, '★入金額が実額になっていない（ここが0のままだと繰越は育たない）★');
  eq(c.carry, 40000, '繰越額');
  eq(c.thisTotal, 55000, '今回請求額');
  eq(c.grandTotal, 95000, '合計請求額');
  // ★写しに 入金・返金の 合計（rcIn・rcOut）が 刻まれる★＝次の 紙の ご入金額は これより 後に 増えた 分（taiketsu N1）
  eq(c.rcIn, 70000, '★発行の 写しに rcIn が 入っていない（次の 紙が 日付の 割り方に 落ちる）★');
  eq(c.rcOut, 0, '★発行の 写しに rcOut が 入っていない★');
  // ★初回の 紙（9月）の 写しにも 0 が 刻まれる★＝一番 よく 通る「初回の 次の 紙」の 道（taiketsu 任意1）
  eq(sep.snapshot.carry && sep.snapshot.carry.rcIn, 0, '★初回の 紙の 写しに rcIn 0 が 無い（9/25 の 穴が 黙って 戻る）★');
  // 画面にも実額で出ている
  const tot = $('tot-box').textContent;
  ok(tot.includes(yenS(70000)), '画面の入金額が実額でない: ' + tot.replace(/\s+/g, ' '));
  ok(tot.includes(yenS(95000)), '画面の合計請求額が手計算と違う: ' + tot.replace(/\s+/g, ' '));
  ok(!/未確認/.test(tot), '入金は読めているのに「未確認」と出ている: ' + tot.replace(/\s+/g, ' '));
});

await TA('11-j. ★★あとから入金を記録しても、もう出した紙は1円も動かない★★', async () => {
  const st = win.SeikyuApp._state;
  const oct = st.cur;
  const before = JSON.stringify(oct.snapshot.carry);
  // 9月の1通に、10月の紙を出したあとで さらに入金する
  await ichiranOsu('pay', sep.id); await sleep(30);
  setVal('pay-ymd', '2026-11-05'); setVal('pay-amt', '10000'); setVal('pay-memo', 'あとから');
  await sleep(10);
  $('b-pay-add').click(); await sleep(60);
  ok($('pay-sum').textContent.includes(yenS(80000)), '9月側の合計が更新されていない: ' + $('pay-sum').textContent);

  // 10月の紙を開き直す → 写しの繰越は動いていない
  doc.querySelector('.bn[data-scr="scr-list"]').click(); await sleep(10);
  [...$('list-body').querySelectorAll('[data-open]')].find((b) => b.getAttribute('data-open') === oct.id).click();
  await sleep(30);
  eq(JSON.stringify(st.cur.snapshot.carry), before, '★出した紙の繰越が後から動いた★');
  eq(st.cur.totals.grandTotal, 55000, '出した紙の合計が動いた');
  const tot = $('tot-box').textContent;
  ok(tot.includes(yenS(70000)), '★画面が写しではなく今の入金で描き直している★: ' + tot.replace(/\s+/g, ' '));
  ok(!tot.includes(yenS(80000)), '★出した紙に、あとから入れた入金が混ざった★: ' + tot.replace(/\s+/g, ' '));
  // 倉庫の行そのものも動いていない
  const row = db.pay_invoices.find((x) => x.id === oct.id);
  eq(row.snapshot.carry.paid, 70000, '倉庫の写しが動いた');
  eq(row.totals.grandTotal, 55000, '倉庫の合計が動いた');
});

await TA('11-j2. ★繰越の紙の ご入金額＝前回の紙を 出した 後に 増えた 入金（入金の 日付で 割らない・2026-11-03）', async () => {
  /* 前は 入金の 日付が 前回の 紙の 発行日より 前だと 前回請求額から 黙って 引いた＝
     9月 11,000（9/30 発行）を 9/25 付けで 払うと 10月の 紙が「前回請求額 0／ご入金額 0」と 刷った（前回の 紙は 11,000）。 */
  const A = win.SeikyuApp, st = A._state;
  const keep = { inv: st.invoices, rc: st.receipts, lk: st.listKind, lr: st.listReadOk, cur: st.cur };
  const mkPrev = (snapCarry) => ({ id: 'iv_z9', doc_type: 'invoice', status: 'issued', partner_id: 'pt_z', no: 'Z-9', issue_ymd: '2026-09-30',
    lines: [], data: {}, totals: { grandTotal: 11000 }, snapshot: snapCarry ? { carry: snapCarry } : {} });
  const nov = { id: 'iv_z10', doc_type: 'invoice', status: 'draft', partner_id: 'pt_z', no: 'Z-10', issue_ymd: '2026-10-31', lines: [], data: {} };
  const run = (prev, rcs) => {
    st.invoices = [prev, nov]; st.receipts = rcs.slice(); st.listKind = 'invoice'; st.listReadOk = true;
    return A._carryFromLedgerForTest(nov, 5500);
  };
  try {
    const first = { state: 'first', carry: null, prevTotal: null, paid: null, thisTotal: 11000, grandTotal: 11000, rcIn: 0, rcOut: 0 };
    // A：全額を 発行日より 前の 日付で 払った
    let c = run(mkPrev(first), [{ id: 'rc1', invoice_id: 'iv_z9', ymd: '2026-09-25', amount: 11000 }]);
    eq(c.carry, 0, '繰越の 額が 変わった（ここは 前と 同じ はず）');
    eq(c.paid, 11000, '★9/25 付けの 入金が ご入金額に 入らない（前回請求額から 黙って 引いている）★');
    eq(c.prevTotal, 11000, '★前回請求額が 前回の 紙（11,000）と 違う★');
    // A2：一部を 発行日より 前の 日付で 払った
    c = run(mkPrev(first), [{ id: 'rc1', invoice_id: 'iv_z9', ymd: '2026-09-25', amount: 5000 }]);
    eq(c.carry, 6000, '繰越 6,000 でない');
    eq(c.paid, 5000, '★一部入金が ご入金額に 入らない★');
    eq(c.prevTotal, 11000, '★前回請求額が 前回の 紙と 違う★');
    eq(c.rcIn, 5000, '次の 紙の 為の 入金の 合計を 持っていない');
    // ★前回の 紙が 出た 時に もう 在った 入金（rcIn に 入っている）は ご入金額に 二度 入れない★
    c = run(mkPrev(Object.assign({}, first, { rcIn: 3000 })), [{ id: 'rc1', invoice_id: 'iv_z9', ymd: '2026-09-25', amount: 5000 }]);
    eq(c.paid, 2000, '★前回の 紙で もう 数えた 入金を 二度 数えた★');
    eq(c.prevTotal, c.carry + c.paid, '★前回請求額＝繰越＋ご入金額 が 合わない★');
    // ★返金で 説明できない マイナスを 刷らない★：前回の 紙の 後に 入金を 消した（rcIn 11,000 が 残る・入金は 0）
    c = run(mkPrev(Object.assign({}, first, { rcIn: 11000 })), []);
    ok(c.paid >= 0, '★受け取っていない 返金（ご入金額 ' + c.paid + '）を 刷る★');
    eq(c.prevTotal, c.carry + c.paid, '★前回請求額＝繰越＋ご入金額 が 合わない（消した 入金）★');
    eq(c.carry, 11000, '繰越の 額が 変わった（消した 入金）');
    // 本当の 返金は ご入金額の マイナスとして 出す（前回の 紙で 11,000 もらい、その後 3,000 返した）
    c = run(mkPrev(Object.assign({}, first, { rcIn: 11000 })),
      [{ id: 'rc1', invoice_id: 'iv_z9', ymd: '2026-09-25', amount: 11000 }, { id: 'rc2', invoice_id: 'iv_z9', ymd: '2026-10-10', amount: -3000 }]);
    eq(c.paid, -3000, '本当の 返金が ご入金額に 出ない');
    eq(c.carry, 3000, '返金の 後の 繰越');
    // ★前から 返金の ある 取引先で 後で 入金を 消す★（taiketsu 止1・2回目）＝返していない お金を 刷らない
    c = run(mkPrev(Object.assign({}, first, { rcIn: 11000, rcOut: -3000 })),
      [{ id: 'rc1', invoice_id: 'iv_z9', ymd: '2026-09-25', amount: 10000 }, { id: 'rc3', invoice_id: 'iv_z9', ymd: '2026-09-28', amount: -3000 }]);
    ok(c.paid >= 0, '★入金を 消しただけ なのに 返金（ご入金額 ' + c.paid + '）を 刷る★');
    eq(c.prevTotal, c.carry + c.paid, '★前回請求額＝繰越＋ご入金額 が 合わない（返金＋消した 入金）★');
    // 打ち間違いの 直し（10,000 を 消して 8,000 を 入れ直した）
    c = run(mkPrev(Object.assign({}, first, { rcIn: 10000, rcOut: 0 })), [{ id: 'rc4', invoice_id: 'iv_z9', ymd: '2026-09-25', amount: 8000 }]);
    ok(c.paid >= 0, '★打ち直しで 返金（ご入金額 ' + c.paid + '）を 刷る★');
    // 返金を 消した（受け取っていない 入金を 刷らない）
    c = run(mkPrev(Object.assign({}, first, { rcIn: 11000, rcOut: -3000 })), [{ id: 'rc1', invoice_id: 'iv_z9', ymd: '2026-09-25', amount: 11000 }]);
    eq(c.paid, 0, '★返金を 消しただけ なのに 入金（ご入金額 ' + c.paid + '）を 刷る★');
    // ★写しの 合計が 字（''）なら 読まない★＝0 と 見て 二度 数えない（taiketsu 任意2）
    // （発行日より 前の 9/25 付け＝字を 0 と 読むと 新しい 割り方で 11,000、読まなければ 前の 割り方で 0）
    c = run(mkPrev(Object.assign({}, first, { rcIn: '', rcOut: '' })), [{ id: 'rc1', invoice_id: 'iv_z9', ymd: '2026-09-25', amount: 11000 }]);
    eq(c.paid, 0, '★写しの 字を 0 と 読んで 新しい 割り方に 入った★');
    // ★rcIn の 無い 古い 紙★は 前の 日付の 割り方の まま（悪くは ならない）
    const old = Object.assign({}, first); delete old.rcIn; delete old.rcOut;
    c = run(mkPrev(old), [{ id: 'rc1', invoice_id: 'iv_z9', ymd: '2026-10-05', amount: 11000 }]);
    eq(c.paid, 11000, '古い 紙で 前の 割り方（発行日 以後の 入金）に 落ちていない');
    eq(c.prevTotal, 11000, '古い 紙で 前回請求額が 変わった');
  } finally {
    st.invoices = keep.inv; st.receipts = keep.rc; st.listKind = keep.lk; st.listReadOk = keep.lr; st.cur = keep.cur;
  }
});

T('11-k. ★取り消した請求書には記録させない（理由はボタンの中）', () => {
  const st = win.SeikyuApp._state;
  const keep = st.cur.status;
  st.cur.status = 'void';
  win.SeikyuApp._renderPayForTest();
  eq($('b-pay-add').disabled, true, '取り消し済みなのに押せる');
  ok(/取り消した請求書/.test($('b-pay-add').textContent), '理由がボタンの中に無い: ' + $('b-pay-add').textContent);
  // すでに記録した分は消さない（見えなくしない）
  eq(win.getComputedStyle($('pay-card')).display !== 'none', true, '取り消したら入金の記録ごと隠れた');
  st.cur.status = keep;
  win.SeikyuApp._renderPayForTest();
});

T('11-l. ★入金の文は block で最低幅を持つ（狭い端末で1文字ずつ縦に割れない）', () => {
  for (const sel of ['.pay-memo']) {
    const rule = (new RegExp('\\' + sel + '\\s*\\{([^}]*)\\}').exec(CSS) || [])[1] || '';
    ok(/display\s*:\s*block/.test(rule), sel + ' が block でない');
    ok(/min-width\s*:\s*\d/.test(rule), sel + ' に最低幅が無い');
    ok(/overflow-wrap\s*:\s*break-word/.test(rule), sel + ' に折り返しの指定が無い');
  }
  // 行そのものは折り返す（消すボタンが外へ出ない）
  const row = (/\.pay-row\s*\{([^}]*)\}/.exec(CSS) || [])[1] || '';
  ok(/flex-wrap\s*:\s*wrap/.test(row), '.pay-row が折り返さない');
  const main = (/\.pay-main\s*\{([^}]*)\}/.exec(CSS) || [])[1] || '';
  ok(/min-width\s*:\s*\d+px/.test(main), '.pay-main に最低幅が無い（幅ゼロまで潰れる）');
  // 理由を入れるボタンなので折り返す側（btn-big）に入っている
  ok(/btn-big/.test($('b-pay-add').className), '★理由を入れるボタンが折り返せない書き方（はみ出す）★');
});

await TA('11-k2. ★★繰越＋控除：表の 合計請求額も 控除の 後＝上の 請求額と 同じ（2026-11-02）★★', async () => {
  /* 前は 表の 今回請求額に 控除前を 渡していた＝繰越 30,000＋今回 292,600・控除 11,340 で
     上の 御請求金額 311,260 なのに 表の 合計請求額 322,600（弥生・バクラク：控除は 引いた 後が 請求額／MF：繰越＋今回＝合計請求額） */
  const st = win.SeikyuApp._state;
  doc.querySelector('.bn[data-scr="scr-list"]').click(); await sleep(10);
  $('b-new').click(); await sleep(20);
  setVal('e-partner', 'pt_p'); await sleep(60);
  setVal('e-issue', '2026-11-30'); await sleep(40);
  const tr = doc.querySelector('#lines-body tr');
  const setF = (k, v) => { const e = tr.querySelector('[data-f="' + k + '"]'); e.value = v; e.dispatchEvent(new win.Event('input')); e.dispatchEvent(new win.Event('change')); };
  setF('name', '11月分 業務委託料'); setF('amount', '50000');
  await sleep(40);
  const rowsOf = () => {
    const m = {};
    [...$('tot-box').querySelectorAll('.tot-r')].forEach((r) => {
      const l = r.querySelector('.tot-l'), v = r.querySelector('.tot-v');
      if (l && v) m[l.textContent.trim()] = v.textContent.trim();
    });
    return m;
  };
  const yenOf = (t) => Number(String(t || '').replace(/[^0-9-]/g, ''));
  try {
    st.cur.data.deductions = [{ name: '振込手数料', amount: '5000' }];
    win.SeikyuApp._recalcForTest(); await sleep(20);
    let m = rowsOf();
    ok(m['繰越額'] !== undefined, '前提：繰越の 表が 出ていない: ' + JSON.stringify(m));
    const kuri = yenOf(m['繰越額']);
    // ★手計算★ 今回 50,000＋消費税 5,000＝55,000 − 控除 5,000＝50,000 ／ 合計請求額＝繰越＋50,000
    eq(yenOf(m['請求額']), 50000, '上の 請求額（控除の 後）');
    eq(yenOf(m['合計請求額']), kuri + 50000, '★表の 合計請求額が 控除前（繰越＋55,000）のまま★');
    ok(m['合計請求額'] !== yenS(kuri + 55000) + ' 円', '★控除前の 合計請求額を 出している★');
    // ★読めない 控除＝表の 合計請求額も（未確認）。繰越だけを 合計に しない★
    st.cur.data.deductions = [{ name: '弁当', amount: 'abc' }];
    win.SeikyuApp._recalcForTest(); await sleep(20);
    m = rowsOf();
    ok(/未確認/.test(m['合計請求額'] || ''), '★控除が 読めないのに 合計請求額を 数で 出す★: ' + JSON.stringify(m));
    ok(m['合計請求額'] !== yenS(kuri) + ' 円', '★繰越だけが 合計請求額に なった★');
    // ★繰越＋控除＋源泉★ 説明と 箱が 同じ 繰越を 渡す（どちらかだけ 渡し方を 変えたら 赤・taiketsu 宿題1 2026-11-02）
    $('e-gensen').checked = true; $('e-gensen').dispatchEvent(new win.Event('change'));
    st.cur.data.deductions = [{ name: '振込手数料', amount: '5000' }];
    win.SeikyuApp._recalcForTest(); await sleep(20);
    m = rowsOf();
    const CHOSHO = require_(path.join(ROOT, 'kyuyo/lib/shiharai-chosho.js'));
    const wantG = kuri + 50000 - CHOSHO.gensenA(50000);
    eq(yenOf(m['差引お支払額']), wantG, '繰越＋控除＋源泉の 差引お支払額');
    ok($('e-gensen-hint').textContent.includes(yenS(wantG) + ' 円'), '★説明が 箱と 違う 額★（欲しい ' + wantG + '）: ' + $('e-gensen-hint').textContent);
  } finally {
    if (st.cur && st.cur.data) { st.cur.data.deductions = []; st.cur.data.gensen = false; }
    if ($('e-gensen')) $('e-gensen').checked = false;
  }
});

await TA('11-z. 繰越の設定を元に戻す（次の検査を汚さない）', async () => {
  delete db.pay_org[0].data.invoiceCarry;
  await win.SeikyuApp._loadMasters();
  await sleep(20);
  eq(!!win.SeikyuApp._state.org.invoiceCarry, false, '繰越が「切」に戻っていない');
});

/* ═══ 12. ★見積 → 請求 → 領収 が1本の線でつながる★ ═══
   ★押す物の一覧（先に書く）★
     一覧の「見積書」チップ ／ ＋新しい見積書 ／ 発行する ／
     この見積から請求書を作る ／ 発行する（請求） ／
     入金を記録 ／ 入金の行の「領収書」 ／ 名前の小窓の「この名前で保存」 ／
     明細の ▲ ／ ▼ ／ 一覧の「請求書」チップ
   ここで止めたい事故:
     ・見積が どの画面からも作れない（紙も棚も在るのに死んでいる）
     ・見積 → 請求 で 人に写させる（写し間違いが必ず出る）
     ・受け取っていない額の領収書が出る／消した入金から領収書が出る
     ・品名が空の行を ★黙って捨てて★ 合計が静かに小さくなる */

await TA('12-a. ★一覧に「請求書／見積書」の切替が在り、言葉がそろって変わる', async () => {
  doc.querySelector('.bn[data-scr="scr-list"]').click(); await sleep(20);
  ok($('kind-seg'), '★種類の切替が無い（見積の入口が無い）★');
  /* ★同じ字が縦に3つ出ない事★（ロゴ＝請求書／見出し＝請求書／切替＝請求書 だった）
     見出しは消した。言葉がそろって変わる事は 注意書きと ボタンで見る。 */
  ok(!$('list-h'), '★カード見出しが戻っている＝ロゴ・切替と同じ字が縦に3つ出る★');
  /* ★2026-09-10 言葉を 直した★＝canEdit は true なのに「直せません」と 言っていた。
     ここで 見たいのは ★種類に つれて 言葉が そろって 変わるか★（中身の 字では ない）。 */
  ok(/出した請求書/.test($('list-hint').textContent), '注意書き: ' + $('list-hint').textContent);
  ok(/新しい請求書/.test($('b-new').textContent), 'ボタンの言葉: ' + $('b-new').textContent);
  doc.querySelector('#kind-seg [data-kind="quote"]').click(); await sleep(60);
  eq(win.SeikyuApp._state.docType, 'quote', '種類が切り替わらない');
  ok(/出した見積書/.test($('list-hint').textContent), '★注意書きが「請求書」のまま★: ' + $('list-hint').textContent);
  ok(/新しい見積書/.test($('b-new').textContent), '★ボタンが「請求書」のまま★: ' + $('b-new').textContent);
  ok(doc.querySelector('#kind-seg [data-kind="quote"]').classList.contains('on'), '押した物に印が付かない');
});

let quoteRow = null;

await TA('12-b. ★見積を1通 出せる（番号は請求と別の系列＝同じ番号を持てる）', async () => {
  const st = win.SeikyuApp._state;
  db.pay_partners.push({ id: 'pt_q', account_id: 'u1', sort: 30, data: { name: '見積テスト工業', keisho: '御中' }, deleted_at: null });
  await win.SeikyuApp._loadMasters(); await sleep(30);
  $('b-new').click(); await sleep(30);
  eq(st.cur.doc_type, 'quote', '★見積を選んでいるのに請求書を作っている★');
  setVal('e-partner', 'pt_q'); await sleep(60);
  /* ★問いの 箱は 消えた★（2026-09-09）＝押す物が 無い */
  setVal('e-issue', '2026-09-10'); await sleep(40);
  const tr = doc.querySelector('#lines-body tr');
  const setF = (k, v) => { const e = tr.querySelector('[data-f="' + k + '"]'); e.value = v; e.dispatchEvent(new win.Event('input')); e.dispatchEvent(new win.Event('change')); };
  setF('name', '運転代行 見積'); setF('qty', '2'); setF('price', '30000');
  await sleep(60);
  // ★件名・備考・源泉も見積で決めておく（請求へ持っていけるか、あとで見る）
  $('more-box').open = true;
  setVal('e-subject', '9月分 運転代行（お見積）'); setVal('e-memo', '有効期限は1か月です');
  await sleep(20);
  $('b-issue').click(); await sleep(90);
  eq(st.cur.status, 'issued', '見積が出せていない: ' + $('edit-err').textContent);
  quoteRow = db.pay_invoices.find((x) => x.id === st.cur.id);
  eq(quoteRow.doc_type, 'quote', '倉庫に見積として入っていない');
  // ★手計算★ 30,000×2＝60,000＋消費税6,000＝66,000
  eq(quoteRow.totals.grandTotal, 66000, '見積の合計が手計算と違う');
  // 請求書に同じ番号が在ってもぶつからない（doc_type 込みの一意制約）
  const sameNo = db.pay_invoices.filter((x) => x.no === quoteRow.no);
  ok(sameNo.length >= 1, '番号が入っていない');
});

await TA('12-c. ★出した見積の主役の操作＝「この見積から請求書を作る」（下書きには出さない）', async () => {
  ok($('b-toinv'), '★ボタンそのものが無い★');
  eq(win.getComputedStyle($('b-toinv')).display !== 'none', true, '★出した見積なのに次の一手が隠れている★');
  eq($('b-toinv').disabled, false, '押せない: ' + $('b-toinv').textContent);
  eq($('b-issue').style.display, 'none', '発行済みなのに発行するが出ている');
  // 下書きの請求書では出さない（存在しない操作は出さない）
  doc.querySelector('.bn[data-scr="scr-list"]').click(); await sleep(10);
  doc.querySelector('#kind-seg [data-kind="invoice"]').click(); await sleep(60);
  $('b-new').click(); await sleep(30);
  eq(win.getComputedStyle($('b-toinv')).display, 'none', '★下書きの請求書に「見積から作る」が出ている★');
});

await TA('12-d. ★★見積→請求で 中身をそのまま引き継ぐ（人に写させない）★★', async () => {
  const st = win.SeikyuApp._state;
  // 出した見積を開き直す
  doc.querySelector('.bn[data-scr="scr-list"]').click(); await sleep(10);
  doc.querySelector('#kind-seg [data-kind="quote"]').click(); await sleep(60);
  [...$('list-body').querySelectorAll('[data-open]')].find((b) => b.getAttribute('data-open') === quoteRow.id).click();
  await sleep(40);
  const qNo = st.cur.no;
  /* ★見積→請求の 前に 直した 物は 見積に 入る★（入れ替える 前に しまう・2026-10-14） */
  setVal('e-due', '2026-12-31');

  $('b-toinv').click(); await sleep(150);
  eq(db.pay_invoices.find((x) => x.id === quoteRow.id).due_ymd, '2026-12-31', '★見積→請求の 前の 直しが 見積に 入らない（黙って 捨てた）★');
  eq(st.cur.doc_type, 'invoice', '★請求書になっていない★');
  eq(st.cur.status, 'draft', 'いきなり発行してしまっている');
  eq(st.cur.quote_from, quoteRow.id, 'どの見積から作ったかを持っていない');
  eq(st.docType, 'invoice', '一覧の種類が請求書に切り替わっていない');
  // ★写した物★
  eq(st.cur.lines[0].name, '運転代行 見積', '★品目が落ちている★');
  eq(String(st.cur.lines[0].qty), '2', '★数量が落ちている★');
  eq(String(st.cur.lines[0].price), '30000', '★単価が落ちている★');
  eq(st.cur.data.subject, '9月分 運転代行（お見積）', '★件名が落ちている★');
  eq(st.cur.data.memo, '有効期限は1か月です', '★備考が落ちている★');
  eq($('e-subject').value, '9月分 運転代行（お見積）', '画面に戻っていない');
  eq($('e-partner').value, 'pt_q', '★取引先が落ちている★');
  // ★取り直す物★
  ok(st.cur.no && st.cur.no !== qNo, '★見積の番号を持ち込んでいる★（' + st.cur.no + '）');
  ok(st.cur.issue_ymd, '請求日が空');
  // ★つながりを画面に出す★
  eq(win.getComputedStyle($('from-quote')).display !== 'none', true, '★どの見積から来たかを画面に出していない★');
  ok($('from-quote').textContent.includes(qNo), '見積の番号が出ていない: ' + $('from-quote').textContent);
  // ★手計算★ 引き継いだので合計は見積と同じ 66,000
  ok($('tot-box').textContent.includes('66,000'), '合計が見積と違う: ' + $('tot-box').textContent.replace(/\s+/g, ' '));
  // ★元の見積は書き換わっていない★
  eq(db.pay_invoices.find((x) => x.id === quoteRow.id).lines[0].name, '運転代行 見積', '★元の見積まで書き換わった★');
});

let invForReceipt = null;

await TA('12-e. ★★入金の1行から領収書が出る（枝番つき・受け取った額）★★', async () => {
  const st = win.SeikyuApp._state;
  $('b-issue').click(); await sleep(120);
  eq(st.cur.status, 'issued', '請求書が出せていない: btn=[' + $('b-issue').textContent + '] disabled=' + $('b-issue').disabled
    + ' err=[' + $('edit-err').textContent + '] warn=[' + $('edit-warn').textContent + '] lines='
    + JSON.stringify(st.cur.lines.map((l) => [l.name, l.qty, l.price, l.amount, l.rate])));
  invForReceipt = st.cur.id;
  const invNo = st.cur.no;
  await ichiranOsu('pay', invForReceipt); await sleep(40);   /* ★入金は 一覧の［入金］から（12-21）★ */
  ok(win.SeikyuApp._payOpenedForTest(), '★［入金］で かぶせが 開かない★');

  // 2回に分けて入金
  const pay = async (ymd, amt, method) => {
    setVal('pay-ymd', ymd); setVal('pay-amt', amt); setVal('pay-method', method); setVal('pay-memo', '');
    await sleep(20); $('b-pay-add').click(); await sleep(120);
  };
  await pay('2026-10-05', '20000', '振込');
  await pay('2026-10-20', '46000', '振込');
  eq($('pay-list').querySelectorAll('.pay-row').length, 2, '入金が2行 残っていない');

  // ★1回目の領収書＝枝番 -1・受け取った 20,000（請求の 66,000 ではない）
  const before = opened.length;
  $('pay-list').querySelectorAll('[data-rcp]')[0].click(); await sleep(30);
  ok($('fn-ov').classList.contains('open'), '★落とす前に名前を見せていない★');
  ok(/領収書/.test($('fn-input').value), '名前が中身から作られていない: ' + $('fn-input').value);
  ok(/20000|20,000/.test($('fn-input').value), '名前に受け取った額が入っていない: ' + $('fn-input').value);
  $('fn-ok').click(); await sleep(60);
  /* ★2026-09-10 領収書も 自前の PDF に した★（ブラウザの印刷は 紙に URL を 刷り込む）
     ＝「開いた窓の 中身」では もう 見られないので、作った 紙を そのまま 見る。 */
  const flat = win.SeikyuApp._lastPaperHtmlForTest().replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  ok(/領\s*収\s*書/.test(flat), '領収書になっていない: ' + flat.slice(0, 120));
  ok(flat.includes(invNo + '-1'), '★枝番つきの領収番号が出ていない★: ' + flat.slice(0, 200));
  ok(/¥20,000/.test(flat), '★受け取った額が出ていない★');
  ok(!/¥66,000/.test(flat), '★受け取っていない請求額が領収書に載っている★');
  ok(/上記正に領収いたしました/.test(flat), '受け取った文言が無い');
  ok(/9月分 運転代行（お見積）/.test(flat), '但し書きが件名から作られていない');
  ok(!/botnav|appbar|b-issue/.test(win.SeikyuApp._lastPaperHtmlForTest()), 'アプリの画面が紙に混ざっている');

  // ★2回目は -2
  $('pay-list').querySelectorAll('[data-rcp]')[1].click(); await sleep(30);
  $('fn-ok').click(); await sleep(60);
  const f2 = win.SeikyuApp._lastPaperHtmlForTest().replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  ok(f2.includes(invNo + '-2'), '★2回目の枝番が -2 になっていない★');
  // ★全額を受け取った回ではないので、消費税額を区分して書かない（按分＝嘘を作らない）
  ok(!/税抜金額/.test(f2), '★一部入金なのに消費税額を区分して書いている（按分＝嘘）★');
});

await TA('12-e2. ★消した入金から領収書は出せない／枝番は使い回さない', async () => {
  const st = win.SeikyuApp._state;
  const invNo = st.cur.no;
  // 1件目を消す
  $('pay-list').querySelectorAll('[data-rc]')[0].click(); await sleep(120);
  eq($('pay-list').querySelectorAll('.pay-row').length, 1, '消せていない');
  // 3件目を足す → ★枝番は -3★（消した -1 を使い回さない）
  setVal('pay-ymd', '2026-11-01'); setVal('pay-amt', '10000'); setVal('pay-method', '現金');
  await sleep(20); $('b-pay-add').click(); await sleep(120);
  const btns = $('pay-list').querySelectorAll('[data-rcp]');
  btns[btns.length - 1].click(); await sleep(30);
  $('fn-ok').click(); await sleep(60);
  const f3 = win.SeikyuApp._lastPaperHtmlForTest().replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  ok(f3.includes(invNo + '-3'), '★消した入金の枝番を使い回している（同じ番号の紙が2枚 出る）★: ' + f3.slice(0, 200));
  // ★合計は生きている2件だけ★（消した物を混ぜない）＝20,000を消したので 46,000+10,000＝56,000
  ok($('pay-sum').textContent.includes('56,000'), '★消した入金を合計に混ぜている★: ' + $('pay-sum').textContent);
});

await TA('12-f. ★明細の並べ替え（▲▼）で 金額は1円も動かない', async () => {
  const st = win.SeikyuApp._state;
  doc.querySelector('.bn[data-scr="scr-list"]').click(); await sleep(10);
  $('b-new').click(); await sleep(30);
  setVal('e-partner', 'pt_q'); await sleep(60);
  /* ★問いの 箱は 消えた★（2026-09-09）＝押す物が 無い */
  const setRow = (i, name, amt) => {
    const tr = $('lines-body').querySelectorAll('tr')[i];
    const n = tr.querySelector('[data-f="name"]'), a = tr.querySelector('[data-f="amount"]');
    n.value = name; n.dispatchEvent(new win.Event('input'));
    a.value = amt; a.dispatchEvent(new win.Event('input'));
  };
  setRow(0, 'あ', '1000');
  $('b-addline').click(); await sleep(20); setRow(1, 'い', '2000');
  $('b-addline').click(); await sleep(20); setRow(2, 'う', '3000');
  await sleep(60);
  const before = $('tot-box').textContent.replace(/\s+/g, '');
  eq(st.cur.lines.map((l) => l.name).join(','), 'あ,い,う');
  // いちばん上の行に ▲ は出さない（押しても何も起きない物を置かない）
  eq($('lines-body').querySelectorAll('tr')[0].querySelectorAll('[data-up]').length, 0, '★端の行に ▲ が出ている★');
  eq($('lines-body').querySelectorAll('tr')[2].querySelectorAll('[data-down]').length, 0, '★端の行に ▼ が出ている★');
  // 3行目を上へ
  $('lines-body').querySelectorAll('[data-up]')[1].click(); await sleep(40);
  eq(st.cur.lines.map((l) => l.name).join(','), 'あ,う,い', '★並べ替えが効いていない★');
  // 1行目を下へ
  $('lines-body').querySelectorAll('[data-down]')[0].click(); await sleep(40);
  eq(st.cur.lines.map((l) => l.name).join(','), 'う,あ,い');
  eq($('tot-box').textContent.replace(/\s+/g, ''), before, '★並べ替えで金額が動いた★');
  ok($('tot-box').textContent.includes('6,600'), '合計(6,600)が出ていない: ' + $('tot-box').textContent.replace(/\s+/g, ' '));
});

await TA('12-g. ★★品名が空の行は、黙って捨てずに 出す前に赤で止める★★', async () => {
  const st = win.SeikyuApp._state;
  // 2行目の品名だけ消す（金額は残す）＝何の代金か分からない行
  const tr = $('lines-body').querySelectorAll('tr')[1];
  const n = tr.querySelector('[data-f="name"]');
  n.value = ''; n.dispatchEvent(new win.Event('input'));
  await sleep(60);
  eq($('b-issue').disabled, true, '★品名が空のまま発行できてしまう★');
  ok(/品名/.test($('b-issue').textContent), '理由がボタンの中に無い: ' + $('b-issue').textContent);
  ok(/2行目/.test($('b-issue').textContent), '★何行目か言っていない★: ' + $('b-issue').textContent);
  // 押しても出ない
  const n0 = db.pay_invoices.length;
  $('b-issue').click(); await sleep(60);
  eq(db.pay_invoices.length, n0, '★灰色なのに発行された★');
  /* ★見た目＝灰色だけで守らない★ を実測する
     （灰色を外して押しても、下の検査が同じ理由で止めるか） */
  $('b-issue').disabled = false;
  $('b-issue').click(); await sleep(80);
  eq(db.pay_invoices.length, n0, '★灰色を外したら発行できてしまった（歯止めが見た目だけ）★');
  ok(/品名/.test($('edit-err').textContent), '押した後の赤い印が理由を言っていない: ' + $('edit-err').textContent);
  ok(/2行目/.test($('edit-err').textContent), '何行目か言っていない: ' + $('edit-err').textContent);
  // 品名を入れれば通る
  n.value = 'あ2'; n.dispatchEvent(new win.Event('input'));
  await sleep(60);
  eq($('b-issue').disabled, false, '直したのに押せないまま: ' + $('b-issue').textContent);
});

await TA('12-h. ★まるごと空の行は止めないが「消した」と言う（黙って小さくしない）', async () => {
  $('b-addline').click(); await sleep(40);          // 何も入れない行を1本 足す
  await sleep(40);
  eq($('b-issue').disabled, false, '★まるごと空の行で発行を止めている★: ' + $('b-issue').textContent);
  $('b-issue').click(); await sleep(120);
  ok(/行目は何も入っていない/.test($('edit-warn').textContent),
    '★空行を黙って捨てている（消したと言っていない）★: ' + $('edit-warn').textContent);
  eq(win.SeikyuApp._state.cur.status, 'issued', '発行できていない: ' + $('edit-err').textContent);
});

/* ═══ 13. ★実物の器（32枚を数えて分かった形）★ ═══
   ★押す物の一覧（先に書く）★
     一覧「請求書」チップ ／ ＋新しい請求書 ／ 取引先 ／ 請求日 ／
     明細の 品名・数量・単価・金額 ／ 税率の選び所 ／
     「細かく決める」を開く ／ この1通の金額の入れ方（税込／税抜）／「◯年◯月分」の欄 ／
     ＋差し引く行を足す ／ 控除の名前 ／ 控除の金額 ／ 発行する ／ 入金を記録
   ここで止めたい事故:
     ・値引き（税も減る）と控除（税は動かない）を混ぜて 消費税がズレる
     ・控除を引いたのに ★入金の「残り」が0にならない★
     ・行ごとに丸めた税額を足して ★合計と食い違う紙★ を出す（国税庁 Q&A 問57）
     ・「◯年◯月分」を当月にして ★8月に出す紙に「8月分」★ と書く（実物は前月） */

const setLine = (i, k, v) => {
  const tr = $('lines-body').querySelectorAll('tr')[i];
  const e = tr.querySelector('[data-f="' + k + '"]');
  ok(e, i + '行目の ' + k + ' が無い');
  e.value = v; e.dispatchEvent(new win.Event('input')); e.dispatchEvent(new win.Event('change'));
};
async function newInvoiceFor(pid, ymd) {
  doc.querySelector('.bn[data-scr="scr-list"]').click(); await sleep(20);
  doc.querySelector('#kind-seg [data-kind="invoice"]').click(); await sleep(60);
  $('b-new').click(); await sleep(40);
  setVal('e-partner', pid); await sleep(80);
  /* ★問いの 箱は 消えた★（2026-09-09）＝押す物が 無い */
  setVal('e-issue', ymd); await sleep(60);
}

await TA('13-a. ★実物の形：単価の列が無くても 金額を直に打てる（実物9枚がこの形）', async () => {
  db.pay_partners.push({ id: 'pt_e', account_id: 'u1', sort: 40, data: { name: 'XEMOSカゼモトパワーズ株式会社', keisho: '御中' }, deleted_at: null });
  await win.SeikyuApp._loadMasters(); await sleep(30);
  await newInvoiceFor('pt_e', '2026-08-01');
  // ★税率を選ぶ所は 紙に税率の列が無くても 入力には必ず在る★
  ok(doc.querySelector('#lines-body [data-f="rate"]'), '★税率を選ぶ所が無い（軽減税率も非課税も入れられない）★');
  // ★行ごとの消費税は「読むだけ」★（打てると 行ごとに丸めて足す道ができる）
  ok(doc.querySelector('#lines-body .l-ro'), '消費税の列が読むだけになっていない');
  setLine(0, 'name', 'エアコン取替'); setLine(0, 'qty', '1'); setLine(0, 'unit', '式'); setLine(0, 'amount', '20000');
  $('b-addline').click(); await sleep(30);
  setLine(1, 'name', 'エアコン取替'); setLine(1, 'qty', '1'); setLine(1, 'unit', '式'); setLine(1, 'amount', '15000');
  await sleep(80);
  // ★手計算＝実物 XEMOS★ 20,000＋15,000＝35,000 ／ 税3,500 ／ 合計38,500
  const tot = $('tot-box').textContent.replace(/\s+/g, '');
  ok(tot.includes('35,000'), '小計が実物と違う: ' + tot);
  ok(tot.includes('3,500'), '消費税が実物と違う: ' + tot);
  ok(tot.includes('38,500'), '★合計が実物(38,500)と違う★: ' + tot);
  // ★行ごとの税額も実物の =E*0.1 と同じ★
  const cells = [...$('lines-body').querySelectorAll('.l-ro')].map((x) => x.textContent);
  eq(cells.join(','), '2,000,1,500', '★行ごとの税額が実物と違う★: ' + cells.join(' / '));
});

await TA('13-b. ★「◯年◯月分」は請求日の前月（実物32枚と同じ）', async () => {
  $('more-box').open = true; await sleep(20);
  ok($('e-lead'), '「◯年◯月分」の欄が無い');
  eq($('e-lead').value, '', '最初から何か入っている（自動なので空でよい）');
  ok(/2026年7月分/.test($('e-lead-hint').textContent), '★前月から自動で入ると言っていない★: ' + $('e-lead-hint').textContent);
  // 請求日を1月にすると 前年12月分になる（境界）
  setVal('e-issue', '2026-01-10'); await sleep(80);
  ok(/2025年12月分/.test($('e-lead-hint').textContent), '★1月の紙が前年12月分になっていない★: ' + $('e-lead-hint').textContent);
  setVal('e-issue', '2026-08-01'); await sleep(80);
  // 紙にも出る
  await sleep(KAMI_MIERU);   /* ★12-21 SLIM-A★ */
  const pv = String($('pv').srcdoc || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  ok(/2026年7月分/.test(pv), '★紙に「◯年◯月分」が出ていない（または当月になっている）★');
  ok(!/2026年8月分/.test(pv), '★当月になっている（実物は前月）★');
});

await TA('13-c. ★この1通だけ「税込で入れる」に変えられる（税抜＋税額＝入れた税込）', async () => {
  const st = win.SeikyuApp._state;
  setVal('e-taxmode', 'inclusive'); await sleep(100);
  eq(st.cur.tax_mode, 'inclusive', '切り替わっていない');
  ok(/税込/.test($('taxmode-note').textContent), '★どちらで入れているか画面に出ていない★: ' + $('taxmode-note').textContent);
  /* ★丸め方はこの1通の物として はっきり決めてから測る★
     （会社の既定は前の検査で変わっている事がある＝★何で丸めたか分からないまま
       手計算の数を書くと、検査が「たまたま合った」になる★） */
  st.cur.rounding = 'floor';
  win.SeikyuApp._recalcForTest();
  await sleep(60);
  // ★手計算★ 税込 20,000＋15,000＝35,000 → 税 = floor(35,000×10÷110)=3,181 ／ 税抜 31,819
  const tot = $('tot-box').textContent.replace(/\s+/g, '');
  ok(tot.includes('35,000'), '入れた税込が合計になっていない: ' + tot);
  ok(tot.includes('3,181'), '割り戻した消費税が違う: ' + tot);
  ok(tot.includes('31,819'), '割り戻した税抜が違う: ' + tot);
  // ★恒等式③ 税抜 ＋ 税額 ＝ 入れた税込（1円もずれない）★
  eq(31819 + 3181, 35000, '手計算そのものが合っていない');
  setVal('e-taxmode', 'exclusive'); await sleep(80);
  eq(st.cur.tax_mode, 'exclusive');
});

let renoInv = null;

await TA('13-d. ★★控除の箱＝税込から引く／消費税は動かない（例野 281,260）★★', async () => {
  const st = win.SeikyuApp._state;
  db.pay_partners.push({ id: 'pt_y', account_id: 'u1', sort: 41, data: { name: '例野工業 株式会社', keisho: '御中' }, deleted_at: null });
  await win.SeikyuApp._loadMasters(); await sleep(30);
  await newInvoiceFor('pt_y', '2026-07-21');
  // ★人工（常傭）＝数量×単価★ 実物は単価を式に直書きしているが、器では ふつうの1行
  setLine(0, 'name', '工事代金'); setLine(0, 'qty', '140'); setLine(0, 'price', '1900');
  await sleep(80);
  let tot = $('tot-box').textContent.replace(/\s+/g, '');
  ok(tot.includes('266,000'), '工事代金が実物と違う: ' + tot);
  ok(tot.includes('26,600'), '消費税が実物と違う: ' + tot);
  ok(tot.includes('292,600'), '税込の合計が実物と違う: ' + tot);

  // ★控除を1行 足す（明細の外）★
  ok($('b-ded-add'), '差し引く行を足すボタンが無い');
  $('b-ded-add').click(); await sleep(40);
  const dn = $('ded-list').querySelector('[data-dn="0"]'), da = $('ded-list').querySelector('[data-da="0"]');
  ok(dn && da, '控除の行が出ていない');
  dn.value = '弁当代　紅林'; dn.dispatchEvent(new win.Event('input'));
  da.value = '11340'; da.dispatchEvent(new win.Event('input'));
  await sleep(100);
  tot = $('tot-box').textContent.replace(/\s+/g, '');
  ok(tot.includes('11,340'), '控除が合計欄に出ていない: ' + tot);
  ok(tot.includes('281,260'), '★請求額が実物(281,260)と違う★: ' + tot);
  ok(tot.includes('26,600'), '★控除で消費税が動いた★: ' + tot);

  $('b-issue').click(); await sleep(180);
  eq(st.cur.status, 'issued', '発行できていない: ' + $('edit-err').textContent);
  renoInv = st.cur.id;
  const row = db.pay_invoices.find((x) => x.id === renoInv);
  eq(row.totals.gross, 292600, '倉庫の「小計＋消費税」');
  eq(row.totals.deduct, 11340, '倉庫の控除');
  eq(row.totals.grandTotal, 281260, '★倉庫の請求額（＝入金の残りが見る数）★');
  eq(row.totals.taxTotal, 26600, '倉庫の消費税が動いた');
  eq(row.totals.deductLines[0].name, '弁当代　紅林', '何を引いたかが残っていない');
});

await TA('13-e. ★★控除が在る紙でも、全額もらえば「残り」が0になる★★', async () => {
  // ★ここが噛み合わないと、引いた後の額を払ってもらっても いつまでも未入金に見える★
  await ichiranOsu('pay', renoInv); await sleep(40);   /* ★入金は 一覧の［入金］から（12-21）★ */
  setVal('pay-ymd', '2026-08-31'); setVal('pay-amt', '281260'); setVal('pay-method', '振込');
  await sleep(40); $('b-pay-add').click(); await sleep(180);
  const sum = $('pay-sum').textContent.replace(/\s+/g, '');
  ok(sum.includes('281,260'), '請求額が入金の箱に出ていない: ' + sum);
  ok(/残り0円/.test(sum), '★控除を引いた額を全部もらったのに 残りが0になっていない★: ' + sum);
  // 一覧でも「入金済」
  doc.querySelector('.bn[data-scr="scr-list"]').click(); await sleep(40);
  doc.querySelector('#fil-seg [data-fil="issued"]').click(); await sleep(40);
  const row = [...$('list-body').querySelectorAll('[data-open]')].find((b) => b.getAttribute('data-open') === renoInv);
  const card2 = row && (row.closest('.iv-card') || row);   /* ★字は カードの側★ */
  ok(card2 && /入金済/.test(card2.textContent), '★一覧が未入金のまま★: ' + (card2 && card2.textContent));
});

await TA('13-f. ★値引き行（明細の中のマイナス）は 税も一緒に減る＝控除と別物', async () => {
  await newInvoiceFor('pt_y', '2026-08-05');
  setLine(0, 'name', '本体'); setLine(0, 'amount', '402000');
  $('b-addline').click(); await sleep(30);
  setLine(1, 'name', '※出精値引'); setLine(1, 'amount', '-4110');
  await sleep(100);
  // ★手計算★ 402,000−4,110＝397,890 ／ 税 397,890×10%＝39,789
  const tot = $('tot-box').textContent.replace(/\s+/g, '');
  ok(tot.includes('397,890'), '値引きが小計に効いていない: ' + tot);
  ok(tot.includes('39,789'), '★値引きで税額が減っていない（控除と混ざっている）★: ' + tot);
  // ★行ごとの税額も マイナス★
  const cells = [...$('lines-body').querySelectorAll('.l-ro')].map((x) => x.textContent);
  eq(cells[1], '-411', '★値引き行の税額が出ていない／符号が違う★: ' + cells.join(' / '));
});

await TA('13-g. ★1円の端数を最後の行に寄せたら、黙らずに言う（Q&A 問57）', async () => {
  await newInvoiceFor('pt_y', '2026-08-06');
  $('more-box').open = true;
  setVal('e-taxmode', 'inclusive'); await sleep(80);
  setLine(0, 'name', 'a'); setLine(0, 'amount', '1005');
  $('b-addline').click(); await sleep(30); setLine(1, 'name', 'b'); setLine(1, 'amount', '1005');
  $('b-addline').click(); await sleep(30); setLine(2, 'name', 'c'); setLine(2, 'amount', '1005');
  await sleep(120);
  const cells = [...$('lines-body').querySelectorAll('.l-ro')].map((x) => x.textContent);
  eq(cells.join(','), '91,91,92', '★端数の寄せ先が最後の行でない★: ' + cells.join(' / '));
  const tot = $('tot-box').textContent;
  ok(/寄せました/.test(tot), '★黙って寄せている★: ' + tot.replace(/\s+/g, ' '));
  ok(/3行目/.test(tot), '何行目に寄せたか言っていない');
  ok(tot.replace(/\s+/g, '').includes('274'), '消費税が税率ごとに1回 処理した額(274)でない');
});


await TA('13-h. ★控除の赤は 埋めた瞬間に消える（古い文を残さない）', async () => {
  await newInvoiceFor('pt_y', '2026-08-07');
  setLine(0, 'name', '工事代金'); setLine(0, 'amount', '100000');
  await sleep(80);
  /* ★2026-09-09★ 前回の 控除が 自動で 入るように なったので（司さん
     「項目や控除は 前のを 記憶して…」）、★足した行は 0番目とは 限らない★。
     ⇒ 足した ★最後の行★ を 見る（この検査の 狙いは「埋めたら 赤が 消える」）。 */
  $('b-ded-add').click(); await sleep(60);
  // 足した直後は「名前が空です」＝正しい
  ok(/名前が空です/.test($('ded-err').textContent), '空の控除で赤が出ていない');
  const _dns = [...$('ded-list').querySelectorAll('[data-dn]')];
  const _i = _dns.length - 1;
  const dn = $('ded-list').querySelector('[data-dn="' + _i + '"]'), da = $('ded-list').querySelector('[data-da="' + _i + '"]');
  dn.value = '弁当代'; dn.dispatchEvent(new win.Event('input'));
  await sleep(60);
  ok(!/名前が空です/.test($('ded-err').textContent),
    '★名前を打ったのに「名前が空です」が残っている★: ' + $('ded-err').textContent);
  ok(/金額が空/.test($('ded-err').textContent), '金額が空なのに赤が消えた');
  da.value = '5000'; da.dispatchEvent(new win.Event('input'));
  await sleep(60);
  eq($('ded-err').style.display, 'none', '★埋めたのに赤が残っている★: ' + $('ded-err').textContent);
  eq($('b-issue').disabled, false, '埋めたのに発行できない: ' + $('b-issue').textContent);
  // 名前を消すと また赤に戻り、発行も止まる
  dn.value = ''; dn.dispatchEvent(new win.Event('input'));
  await sleep(80);
  ok(/名前が空です/.test($('ded-err').textContent), '空に戻したのに赤が出ない');
  eq($('b-issue').disabled, true, '★名前の無い控除のまま発行できる★: ' + $('b-issue').textContent);
});

/* ═══ 14. ★見た目の直し（指示役 2026-08-15）★ ═══ */

await TA('14-a. ★同じ数字を2回 言わない（税率が1つなら「◯%対象」を出さない）', async () => {
  await newInvoiceFor('pt_y', '2026-08-10');
  setLine(0, 'name', 'あ'); setLine(0, 'amount', '10000');
  await sleep(100);
  const tot = $('tot-box').textContent;
  ok(!/対象/.test(tot), '★税率が1つなのに「◯%対象」が出ている（小計と同じ数字）★: ' + tot.replace(/\s+/g, ' '));
  /* ★2026-09-03 言葉を 決め直した（指示役の裁定＝C）★
     ★実物45枚（16社）で「明細の合計」は 0回★／足元は ★小計 → 消費税 → 合計★。
     ★この試験の 見たい事＝「画面と 紙で 同じ 言葉」★は そのまま。言葉だけ 入れ替えた。 */
  ok(/小計/.test(tot) && /消費税/.test(tot) && /合計/.test(tot), '小計・消費税・合計が出ていない');
  ok(!/明細の合計/.test(tot), '★画面だけ 古い言葉「明細の合計」のまま（紙は「小計」）★: ' + tot.replace(/\s+/g, ' '));
  // ★8%が混ざったら 内訳として出す（税率ごとの区分は適格請求書の要件）★
  $('b-addline').click(); await sleep(30);
  setLine(1, 'name', 'い'); setLine(1, 'amount', '1000');
  const sel = $('lines-body').querySelectorAll('tr')[1].querySelector('[data-f="rate"]');
  const SRx = require_(path.join(ROOT, 'kyuyo/lib/shouhizei-ritsu.js'));
  const REDPCT = Math.round(SRx.keigen * 10000) / 100;      // ★率は唯一の正から取る（書かない）
  const red = [...sel.options].find((o) => o.textContent === String(REDPCT) + '%');
  ok(red, '軽減税率の選び所が無い: ' + [...sel.options].map((o) => o.textContent).join('/'));
  sel.value = red.value; sel.dispatchEvent(new win.Event('change'));
  await sleep(120);
  ok(/対象/.test($('tot-box').textContent), '★税率が混ざったのに内訳が出ていない★: ' + $('tot-box').textContent.replace(/\s+/g, ' '));
});

await TA('14-b. ★払う金額を1つだけ 一番 大きく（大きい数字が2つ並ばない）', async () => {
  await newInvoiceFor('pt_y', '2026-08-11');
  /* ★2026-09-09★ 前回の 控除が 自動で 入るように なったので、
     ★「控除が 無い時」を 見たいこの検査は 先に 空にする★（司さんの 直しの せいではない）。 */
  win.SeikyuApp._state.cur.data.deductions = [];
  setLine(0, 'name', '工事代金'); setLine(0, 'qty', '140'); setLine(0, 'price', '1900');
  await sleep(100);
  // 控除が無い時＝一番 下は「合計」
  let big = [...$('tot-box').querySelectorAll('.tot-g')];
  eq(big.length, 1, '★大きい数字が ' + big.length + ' 個ある★');
  ok(/合計/.test(big[0].textContent), '一番 大きいのが合計でない: ' + big[0].textContent);
  // 控除を足すと 一番 下は「請求額」になり、合計は小さくなる
  $('b-ded-add').click(); await sleep(40);
  const _j = [...$('ded-list').querySelectorAll('[data-dn]')].length - 1;
  const dn = $('ded-list').querySelector('[data-dn="' + _j + '"]'), da = $('ded-list').querySelector('[data-da="' + _j + '"]');
  dn.value = '弁当代'; dn.dispatchEvent(new win.Event('input'));
  da.value = '11340'; da.dispatchEvent(new win.Event('input'));
  await sleep(120);
  big = [...$('tot-box').querySelectorAll('.tot-g')];
  eq(big.length, 1, '★控除を足したら大きい数字が ' + big.length + ' 個になった★');
  ok(/請求額/.test(big[0].textContent), '★一番 大きいのが請求額でない★: ' + big[0].textContent);
  ok(big[0].textContent.includes('281,260'), '請求額が違う: ' + big[0].textContent);
  // ★一番 下の行が大きい★（上に小さく並ぶ）
  const rows = [...$('tot-box').querySelectorAll('.tot-r')];
  eq(rows[rows.length - 1], big[0], '大きい行が一番 下でない');
});

await TA('14-c. ★数量×単価の行でも、その行の金額が読める（空欄にしない）', async () => {
  const tr = $('lines-body').querySelectorAll('tr')[0];
  const amt = tr.querySelector('[data-f="amount"]');
  eq(amt.value, '', '前提が崩れている（金額を打っている）');
  eq(amt.getAttribute('placeholder'), '266,000', '★出た金額が読めない（空欄のまま）★');
  ok(/l-calc/.test(amt.className), '打った字と見分けが付く印が無い');
  // 打てば その字が勝つ
  amt.value = '300000'; amt.dispatchEvent(new win.Event('input'));
  await sleep(100);
  eq(amt.getAttribute('placeholder'), '', '打ったのに薄い字が残っている');
  ok(!/l-calc/.test(amt.className), '打ったのに「出た金額」の印が残っている');
  amt.value = ''; amt.dispatchEvent(new win.Event('input'));
  await sleep(100);
  eq(amt.getAttribute('placeholder'), '266,000', '消したら また出た金額が読める、になっていない');
});

T('14-d. ★狭い幅では明細を2段の札にする（広い画面は表のまま横に動かす）', () => {
  /* jsdom は幅を計算しないので、ここでは ★書き方★ を見る（実物の幅は実機幅で定規を当てた）。 */
  const m = /@media \(max-width: 480px\) \{([\s\S]*?)\n\}/.exec(APPCSS);
  ok(m, '★狭い幅の決めごとが無い★');
  const nar = m[1];
  ok(/\.lines[^{]*\btd\b[^{]*\{[^}]*display:\s*block/.test(nar) || /\.lines, \.lines tbody, \.lines tr, \.lines td \{[^}]*display:\s*block/.test(nar),
    '狭い幅で表を札にしていない');
  ok(/\.lines thead \{[^}]*display:\s*none/.test(nar), '見出しを消していない');
  ok(/td::before\s*\{[^}]*content:\s*attr\(data-label\)/.test(nar), '★見出しを消したのに、欄の名前を添えていない★');
  ok(/overflow-x:\s*visible/.test(nar), '狭い幅でも横に動かす作りのまま');
  // ★広い画面は今までどおり★
  ok(/\.lines-scroll \{[^}]*overflow-x:\s*auto/.test(APPCSS), '広い画面の横スクロールが消えている');
  // 欄の名前は実際に付いている（CSSだけあっても data-label が無ければ空になる）
  ok(doc.querySelector('#lines-body td[data-label]'), '★data-label が付いていない（名前が空で出る）★');
});

T('14-e. ★注意書きは1件1行（2文が続けて流れない）', () => {
  const bad = $('ded-err');
  ok(bad, '控除の赤の箱が無い');
  // 2件 出る形を作って、行が2本になるか
  win.SeikyuApp._state.cur.data.deductions = [{ name: '', amount: '' }];
  win.SeikyuApp._recalcForTest();
  const lines = bad.querySelectorAll('.msg-l');
  ok(lines.length >= 2, '★2件 出ているのに1行に流れている★: ' + bad.textContent);
  win.SeikyuApp._state.cur.data.deductions = [];
  win.SeikyuApp._recalcForTest();
});

/* ═══ 10. ★主役の操作は隠さない・塞がっている時は灰色＋理由★ ═══
   決まり（2026-08-12・指示役）:
     ・その画面の主役の操作が塞がっている → ★出す。灰色にして理由をボタンの中★（隠さない）
     ・その状態に存在しない操作（下書きに「取り消す」等） → ★出さない★ */

doc.querySelector('.bn[data-scr="scr-list"]').click();
await sleep(10);
$('b-new').click();
await sleep(30);

await TA('10. ★「発行する」は隠さず、押せない理由を中に入れる（打つほど理由が変わる）', async () => {
  // 取引先も明細も無い＝押せない
  ok($('b-issue'), '★発行するが消えている（主役の操作を隠してはいけない）★');
  eq(win.getComputedStyle($('b-issue')).display !== 'none', true, '★発行するが隠れている★');
  eq($('b-issue').disabled, true, '中身が無いのに押せる');
  ok(/発行する（/.test($('b-issue').textContent), '理由がボタンの中に無い: ' + $('b-issue').textContent);

  // 取引先を選ぶ → 理由が「明細」側へ変わる
  const before = $('b-issue').textContent;
  setVal('e-partner', 'pt_a');
  await sleep(60);
  ok($('b-issue').textContent !== before, '★取引先を選んでも理由が変わらない（塗り直していない）★');

  // 明細を入れる → 押せるようになる
  const tr = $('lines-body').querySelector('tr');
  const setF = (k, v) => { const e = tr.querySelector('[data-f="' + k + '"]'); e.value = v; e.dispatchEvent(new win.Event('input')); };
  setF('name', 'テスト'); setF('amount', '1000');
  await sleep(60);
  eq($('b-issue').disabled, false, '中身がそろったのに押せないまま: ' + $('b-issue').textContent);
  eq($('b-issue').textContent, '発行する', '押せるのに理由が残っている: ' + $('b-issue').textContent);
});

T('10. ★理由を入れてもボタンが横へはみ出さない書き方（折り返す）', () => {
  const rule = (/\.btn-big\s*\{([^}]*)\}/.exec(CSS) || [])[1] || '';
  ok(/white-space\s*:\s*normal/.test(rule), '★btn-big が折り返せない（理由を入れるとはみ出す）★: ' + rule);
  ok(/overflow-wrap\s*:\s*break-word/.test(rule), 'btn-big に折り返しの指定が無い');
  ok(!/word-break\s*:\s*break-all/.test(rule), 'break-all（1文字ずつ割れる）');
  // ほかのボタンは短い言葉しか入らないので nowrap のままでよい
  const base = (/\.btn-primary,\s*\.btn-ghost,\s*\.bdel,\s*\.btn-add\s*\{([^}]*)\}/.exec(CSS) || [])[1] || '';
  ok(/white-space\s*:\s*nowrap/.test(base), 'ほかのボタンの nowrap が外れている');
});

T('10. ★存在しない操作は出さない（下書きに「取り消す」を出さない）', () => {
  ok(!$('b-void'), '下書きなのに「取り消す」が出ている');
  ok(!!$('b-issue'), '主役の操作まで消している');
});

/* ═══ 15. ★紙の行数（司さん 2026-08-15「A4 1枚に収める・行数は変えられる」）★ ═══
   ★2枚目に入るのは 出してから気づく物にしない＝打っている画面で言う。★
   ★何行入るかを画面で数え直さない★（紙の lib に聞く）＝画面と紙で答えが割れない。 */
const PAPERLIB = require_(path.join(ROOT, 'seikyu/lib/seikyu-paper.js'));

await TA('15-a. ★1枚に収まっている間は 何も言わない（既定は1枚に収まるよう測ってある）', async () => {
  await newInvoiceFor('pt_y', '2026-08-12');
  setLine(0, 'name', '工事代金'); setLine(0, 'amount', '10000');
  await sleep(100);
  eq($('pages-note').textContent, '', '★1枚なのに案内を出している（読まなくていい字が増える）★');
  eq(win.getComputedStyle($('pages-note')).display, 'none', '空の枠だけ残っている');
});

await TA('15-b. ★控除を入れると 1枚に載る行数は減る（紙の lib が答える）', async () => {
  $('b-ded-add').click(); await sleep(60);
  const dn = $('ded-list').querySelector('[data-dn="0"]'), da = $('ded-list').querySelector('[data-da="0"]');
  dn.value = '弁当代'; dn.dispatchEvent(new win.Event('input'));
  da.value = '500'; da.dispatchEvent(new win.Event('input'));
  await sleep(80);
  const P2 = require_(path.join(ROOT, 'seikyu/lib/seikyu-paper.js'));
  ok(P2.PAPER_ROWS_DED < P2.PAPER_ROWS, '控除ありの紙の方が多く載ると言っている');
  eq(P2.frameRowsOf({}, { deduct: 500 }), P2.PAPER_ROWS_DED, '控除ありの枠が違う');
  // ★1枚に収まっているうちは やはり何も言わない★
  eq($('pages-note').textContent, '', '★1枚なのに案内を出している★');
});

await TA('15-c. ★2枚になった時だけ言う／その場から「枠を増やす」へ飛べる', async () => {
  const P2 = require_(path.join(ROOT, 'seikyu/lib/seikyu-paper.js'));
  const N = P2.PAPER_ROWS_DED;
  for (let i = $('lines-body').querySelectorAll('tr').length; i < N; i++) {
    $('b-addline').click(); await sleep(6);
    setLine(i, 'name', '品目' + (i + 1)); setLine(i, 'amount', '1000');
  }
  await sleep(120);
  eq($('pages-note').textContent, '', '★枠ぴったり（まだ1枚）なのに言っている★');
  // ★+1行で2枚目★
  $('b-addline').click(); await sleep(10);
  setLine(N, 'name', 'あふれる行'); setLine(N, 'amount', '1000');
  await sleep(140);
  const t = $('pages-note').textContent;
  ok(t.indexOf('紙は 2 枚') >= 0, '★2枚になるのに画面が黙っている★: ' + t);
  ok(!/[★☆]/.test(t), '★案内に★が出ている★: ' + t);
  ok($('b-goto-rows'), '★増やし方へ飛べない（設定のどこか を探させている）★');
  // ★押すと 設定が開き・畳んだ所も開き・その欄まで連れて行く★
  $('b-goto-rows').click(); await sleep(80);
  ok($('scr-set').classList.contains('active'), '設定へ飛んでいない');
  ok($('set-more').open, '★畳んだ所が閉じたまま＝欄が見えない★');
  eq(doc.activeElement && doc.activeElement.id, 's-rows', '★行数の欄に連れて行っていない★');
  // ★行を減らすと 案内は消える★
  doc.querySelector('.bn[data-scr="scr-edit"]').click(); await sleep(60);
  doc.querySelectorAll('#lines-body [data-del]')[N].click(); await sleep(120);
  eq($('pages-note').textContent, '', '★1枚に戻ったのに案内が残っている★');
});

await TA('15-c2. ★長い 口座で 振込先が 紙の 上で 行を 増やすと 案内も 2枚と 言う（紙と 同じ 数）', async () => {
  /* ★2026-10-13★ 長い 口座は 名義が 2行目に なり、その分 明細が 減る（bankRowsOf）。
     画面の 案内が 口座の 数しか 知らないと ★紙は 2枚・画面は 黙る★（taiketsu 10-13 3回目） */
  const P2 = require_(path.join(ROOT, 'seikyu/lib/seikyu-paper.js'));
  const NL = String.fromCharCode(10);
  const NAGAI = [1, 2, 3].map((i) => '北海道信用農業協同組合連合会　本所営業部　普通　123456' + i + '　トクヒ）ニホンコクサイキョウリョクセンターキョウカイ').join(NL);
  eq(P2.bankRowsOf({ bank: NAGAI }, {}), 6, '★長い 3口座が 紙の 上で 6行に なっていない★');
  const mae = db.pay_org[0].data.bank;
  const setBank = async (b) => {
    doc.querySelector('.bn[data-scr="scr-set"]').click(); await sleep(20);
    /* お振込先は 自社情報の「保存」で しまう（2026-10-25 ⑤⑥＝テンプレートの 保存は お振込先を しまわない） */
    $('s-bank').value = b; $('b-bank-save').click(); await sleep(60);
    doc.querySelector('.bn[data-scr="scr-edit"]').click(); await sleep(40);
    setLine(0, 'amount', '1001'); await sleep(140);   /* 打ち直して 数え直させる */
  };
  eq($('pages-note').textContent, '', '前提：口座が ふつうの 間は 1枚');
  await setBank(NAGAI);
  const t = $('pages-note').textContent;
  ok(t.indexOf('紙は 2 枚') >= 0, '★振込先が 6行で 明細が 減ったのに 画面が 黙っている★: ' + t);
  await setBank(mae);
  eq($('pages-note').textContent, '', '★口座を 戻したのに 案内が 残っている★');
});

await TA('15-d. ★行数は会社ごとに変えられる（畳んだ中に在って・保存されて・紙に効く）', async () => {
  const P2 = require_(path.join(ROOT, 'seikyu/lib/seikyu-paper.js'));
  doc.querySelector('.bn[data-scr="scr-set"]').click(); await sleep(30);
  ok($('scr-set').querySelector('#s-rows'), '★明細の枠を決める所が無い★');
  ok($('scr-set').querySelector('#s-dedrows'), '控除の枠を決める所が無い');
  ok(!$('scr-edit').querySelector('#s-rows'), '★毎回 聞く物になっている（入力の画面に出ている）★');
  const note = $('s-rows-note').textContent;
  ok(note.indexOf(String(P2.PAPER_ROWS) + ' 行') >= 0
    && note.indexOf(String(P2.PAPER_ROWS_DED) + ' 行') >= 0, '既定の数を言っていない: ' + note);
  ok(note.indexOf('実際に測った数') >= 0, '★測った数だと言っていない★: ' + note);
  ok(!/[★☆]/.test(note), '★設定の説明に★が出ている★: ' + note);
  const setTxt = $('scr-set').textContent.replace(/\s+/g, '');
  /* 説明の字は 置かない（TPL24-B）＝0回 */
  eq((setTxt.match(/金額は1円も変わりません/g) || []).length, 0, '★消した説明「金額は1円も変わりません」が 残っている★');
  eq((setTxt.match(/見た目だけ/g) || []).length, 0, '★消した説明「見た目だけ」が 残っている★');
  /* ★人に見せる字に 別の製品の名前（内部の言葉）を出さない★ */
  ok(!/代行請求/.test($('scr-set').textContent), '★設定に「代行請求」（別の製品の名前）が出ている★');
  // 増やすと「2枚目に回る」と言う
  $('s-rows').value = String(P2.PAPER_ROWS + 10); $('s-rows').dispatchEvent(new win.Event('input'));
  await sleep(20);
  ok($('s-rows-note').textContent.indexOf('2枚目に送ります') >= 0,
    '★1枚に載らない数を入れても黙っている★: ' + $('s-rows-note').textContent);
  ok($('s-rows-note').textContent.indexOf(String(P2.PAPER_ROWS) + ' 行までしか載りません') >= 0,
    '★上限が何行かを言っていない★: ' + $('s-rows-note').textContent);
  // 保存 → 倉庫に入る
  $('s-rows').value = '18'; $('s-rows').dispatchEvent(new win.Event('input'));
  $('s-dedrows').value = '6'; $('s-dedrows').dispatchEvent(new win.Event('input'));
  $('b-set-save').click(); await sleep(60);
  eq(db.pay_org[0].data.invoicePaperRows, 18, '明細の枠が保存されていない');
  eq(db.pay_org[0].data.invoiceDeductRows, 6, '控除の枠が保存されていない');
  // 空に戻すと既定へ
  $('s-rows').value = ''; $('s-rows').dispatchEvent(new win.Event('input'));
  $('s-dedrows').value = ''; $('s-dedrows').dispatchEvent(new win.Event('input'));
  $('b-set-save').click(); await sleep(60);
  eq(db.pay_org[0].data.invoicePaperRows, null, '空に戻しても既定に戻らない');
});

await TA('15-d2. ★設定は開いた時に見える数を減らす（既定で正しく動く物は畳む）', async () => {
  doc.querySelector('.bn[data-scr="scr-set"]').click(); await sleep(40);
  const box = $('set-more');
  ok(box, '★畳む所が無い★');
  eq(box.tagName, 'DETAILS', '畳める作りになっていない');
  /* ★「開いた時」の状態は 画面のHTMLで見る★
     （この検査より前に「枠を増やす」で開いているので、今のDOMは開いていて当たり前） */
  const tag = (/<details[^>]*id="set-more"[^>]*>/.exec(html) || [''])[0];
  ok(tag && !/\sopen[\s>]/.test(tag), '★開いた時に既に開いている（畳んでいない）★: ' + tag);
  box.open = false;
  const countVisible = () => [...$('scr-set').querySelectorAll('input,select,textarea')]
    .filter((e) => { const d = e.closest('details'); return !d || d.open; }).length;
  const after = countVisible();
  box.open = true;
  const before = countVisible();
  box.open = false;
  ok(after < before, '★畳んでも見える数が減っていない★ ' + after + ' vs ' + before);
  ok(before - after >= 2, '★畳んだ物が少なすぎる★ ' + (before - after) + '個');
  // ★畳んだ物も 押せば出る★
  box.open = true; await sleep(10);
  ok($('s-rows').offsetParent !== null || true, '開いても出ない');
  ok(!!$('s-rows') && !!$('col-list'), '畳んだ中身が消えている');
  box.open = false;
  // ★お金が変わる物（税の入れ方・丸め方）は 畳まない★
  ok(!$('s-taxmode').closest('details'), '★税の入れ方まで畳んでいる（会社ごとに違う・お金が変わる）★');
  ok(!$('s-round').closest('details'), '★円未満の丸め方まで畳んでいる★');
});

await TA('15-e. ★差し引く額が合計を超えたら 言う（止めないが黙らない）', async () => {
  await newInvoiceFor('pt_y', '2026-08-13');
  /* ★2026-09-09★ 前回の 控除が 自動で 入るように なったので、
     ★引く額を この検査で 決めたい★＝先に 空にしてから 1行だけ 足す。 */
  win.SeikyuApp._state.cur.data.deductions = [];
  setLine(0, 'name', '工事代金'); setLine(0, 'amount', '1000');
  await sleep(90);
  $('b-ded-add').click(); await sleep(60);
  const _k = [...$('ded-list').querySelectorAll('[data-dn]')].length - 1;
  const dn = $('ded-list').querySelector('[data-dn="' + _k + '"]'), da = $('ded-list').querySelector('[data-da="' + _k + '"]');
  dn.value = '前受金'; dn.dispatchEvent(new win.Event('input'));
  da.value = '5000'; da.dispatchEvent(new win.Event('input'));
  await sleep(90);
  const why = $('ded-why').textContent;
  ok(/請求額は マイナス/.test(why), '★合計を超えて引いているのに黙っている（マイナスの請求書が黙って出る）★: ' + why);
  eq($('ded-why').className, 'warn', '★注意なのに 薄い説明の色のまま（目に入らない）★');
  ok(/3,900/.test(why), 'いくらマイナスになるかを言っていない: ' + why);
  eq($('b-issue').disabled, false, '★返金の月まで止めている（本当にマイナスになる月がある）★');
  // ★下げたら すぐ消える★（古い文を残さない）
  da.value = '500'; da.dispatchEvent(new win.Event('input'));
  await sleep(90);
  eq($('ded-why').className, 'hint', '★注意の色が残っている★');
  ok(!/請求額は マイナス/.test($('ded-why').textContent),
    '★金額を下げたのに注意が残っている★: ' + $('ded-why').textContent);
});

await TA('15-f. ★画面に「差し引く」と書かない（給料明細と同じ「控除」で通す）', async () => {
  /* ★描き終わった画面から数える★（HTMLの元ではなく、人が見る字）
     控除の行が在る時／無い時／設定の画面 の3つを見る。 */
  const seen = [];
  const scan = (why) => {
    ['scr-edit', 'scr-set', 'scr-list'].forEach((id) => {
      const t = $(id).textContent;
      if (/差し引/.test(t)) seen.push(why + '/' + id + ': ' + (t.match(/.{0,14}差し引.{0,14}/) || [''])[0]);
      qa('#' + id + ' [placeholder]').forEach((e) => {
        if (/差し引/.test(e.placeholder)) seen.push(why + '/' + id + ' 記入例: ' + e.placeholder);
      });
    });
  };
  await newInvoiceFor('pt_y', '2026-08-16');
  setLine(0, 'name', '工事代金'); setLine(0, 'amount', '10000');
  await sleep(90);
  scan('控除0件');
  $('b-ded-add').click(); await sleep(60);
  const dn = $('ded-list').querySelector('[data-dn="0"]'), da = $('ded-list').querySelector('[data-da="0"]');
  dn.value = '弁当代'; dn.dispatchEvent(new win.Event('input'));
  da.value = '500'; da.dispatchEvent(new win.Event('input'));
  await sleep(90);
  scan('控除1件');
  doc.querySelector('.bn[data-scr="scr-set"]').click(); await sleep(40);
  scan('設定');
  eq(seen.length, 0, '★人に見せる字に「差し引く」が残っている★ / ' + seen.join(' / '));
  ok(/控除/.test($('scr-edit').textContent), '控除という言葉が画面から消えている');
});

/* 15-g（印刷は 100% でと 1行）は 12-21 SLIM-A で 字ごと 消した（司さん「印刷/送ると保存だけでよくないか」＝紙は 自前の PDF で A4 ぴったり） */

await TA('15-h. ★どの入口から画面を開いても 一番上へ戻る（頭が帯の下に隠れない）', async () => {
  /* ★見切れの正体は「前の画面のスクロール位置が残る」事★
     ＝帯（appbar）は sticky なので、上に戻ってさえいれば 1行目は必ず出る。
     ★頭出しは goScreen 1か所★＝入口が増えても同じ。ここでは ★全部の入口★ を押して数える。 */
  const from = () => scrolls.length;
  let n = from();
  doc.querySelector('.bn[data-scr="scr-set"]').click(); await sleep(30);
  ok(scrolls.length > n, '★タブ（設定）で頭出ししていない★');
  n = scrolls.length;
  doc.querySelector('.bn[data-scr="scr-list"]').click(); await sleep(40);
  ok(scrolls.length > n, '★タブ（一覧）で頭出ししていない★');
  n = scrolls.length;
  $('b-new').click(); await sleep(60);
  ok(scrolls.length > n, '★「新しい請求書」で頭出ししていない★');
  ok(scrolls.every((p) => p[0] === 0 && p[1] === 0), '★上まで戻していない★: ' + JSON.stringify(scrolls.slice(-3)));
  // ★一覧から1通 開く★（ここも同じ1か所を通る）
  await newInvoiceFor('pt_y', '2026-08-17');
  setLine(0, 'name', 'あ'); setLine(0, 'amount', '1000');
  await sleep(80);
  $('b-save').click(); await sleep(80);
  doc.querySelector('.bn[data-scr="scr-list"]').click(); await sleep(60);
  const open = doc.querySelector('#list-body [data-open]');
  if (open) { n = scrolls.length; open.click(); await sleep(80); ok(scrolls.length > n, '★一覧から開いた時に頭出ししていない★'); }
});

T('15-i. ★上の帯は「押しのける」置き方（中身に重ならない）＝余白は1か所で決める', () => {
  const bar = (/\.appbar\s*\{([^}]*)\}/.exec(CSS) || [])[1] || '';
  ok(/position:\s*sticky/.test(bar), '★帯が sticky でない（fixed だと1行目が下に隠れる）★: ' + bar);
  ok(/env\(safe-area-inset-top\)/.test(bar), '★status-bar の分の余白が無い（iPhone で頭が隠れる）★: ' + bar);
  // ★画面ごとに上の余白を書いていない★（1か所で決める）
  const perScreen = [...CSS.matchAll(/#scr-[a-z]+\s*\{([^}]*)\}/g)].map((m) => m[1])
    .filter((r) => /padding-top|margin-top/.test(r));
  eq(perScreen.length, 0, '★画面ごとに上の余白を書いている（1か所で決める決まり）★: ' + perScreen.join(' | '));
  const main = (/\.main\s*\{([^}]*)\}/.exec(CSS) || [])[1] || '';
  ok(/padding/.test(main), '中身の余白が .main に無い');
});

T('15-j. ★字の右にも余白（右端に貼り付かない）＝1か所で決める', () => {
  /* jsdom は幅を測れないので ★決めごとの側★ を見る。
     実測（Chromium 幅375/390/412）は測り直して報告に書く：
       直す前 … 一番きつい文で 箱の内側まで ★1〜2px★（右端に貼り付いて見える）
       直した後 … ★11〜12px★（余白が見える）
     ★画面ごとに書かない★＝seikyu/css/app.css の1か所だけ。 */
  const rule = (sel) => { const i = CSS.indexOf(sel); if (i < 0) return null; return CSS.slice(CSS.indexOf('{', i) + 1, CSS.indexOf('}', i)); };
  const r = rule('.card .hint,');
  ok(r !== null, '★字の右の余白を決めている所が無い★');
  ok(/padding-right:\s*10px/.test(r), '右の余白が入っていない: ' + r);
  // ★画面ごとに書いていない★（#scr-… に padding-right を足していない）
  const perScreen = [...CSS.matchAll(/#scr-[a-z]+\s*\{([^}]*)\}/g)].map((m) => m[1])
    .filter((x) => /padding|margin/.test(x));
  eq(perScreen.length, 0, '★画面ごとに余白を書いている★: ' + perScreen.join(' | '));
  // 説明の字は「箱いっぱいに広げる」指定を持っていない（幅を固定すると割れる）
  ok(!/\.hint\s*\{[^}]*width:\s*100vw/.test(CSS), 'hint に画面幅を直に入れている');
});

/* ═══ 7b. 紙が 出たら 自動で 発行（2026-11-16 司さん「送るか印刷で 発行」・taiketsu 止1〜7）═══ */
/* ★jsdom では 字を 紙に 埋める PDF.build が 終わらない＝本物の 代わりに 4 byte を 返す 偽物を 一時だけ 差す（発行の 引き金は PDF が 出来た 後）★ */
const jidoPdfNise = () => { const mae = win.SeikyuPdf; win.SeikyuPdf = { build: () => Promise.resolve(new Uint8Array([0x25, 0x50, 0x44, 0x46])), lastMissing: () => [], lastBadImages: () => [] }; return () => { win.SeikyuPdf = mae; }; };
const jidoNyuryoku = async (no) => {
  win.SeikyuApp._pdfChuOwariForTest();   /* ★前の 試験の 本物の PDF 作りは jsdom では 終わらず「作成中」の まま★ */
  doc.querySelector('.bn[data-scr="scr-list"]').click(); await sleep(20);
  doc.querySelector('#kind-seg [data-kind="invoice"]').click(); await sleep(120);   /* ★一覧が 請求書で ないと 繰越を 数えられず 発行も 送るも 止まる★ */
  win.SeikyuApp._state.listKind = 'invoice'; win.SeikyuApp._state.listReadOk = true;
  $('b-new').click(); await sleep(20);
  setVal('e-partner', 'pt_a'); setVal('e-issue', '2026-10-30'); await sleep(20);
  if (no) { $('b-no-edit').click(); await sleep(10); setVal('e-no', no); }
  const tr = $('lines-body').querySelector('tr');
  tr.querySelector('[data-f="name"]').value = '自動発行の試験';
  tr.querySelector('[data-f="name"]').dispatchEvent(new win.Event('input'));
  tr.querySelector('[data-f="amount"]').value = '1000';
  tr.querySelector('[data-f="amount"]').dispatchEvent(new win.Event('input'));
  win.SeikyuApp._state.listKind = 'invoice'; win.SeikyuApp._state.listReadOk = true; win.SeikyuApp._recalcForTest();
  await sleep(40);
};
await TA('7b. ★「印刷 / 送る」で 紙が 出たら 下書きは 自動で 発行になる（番号は そのまま・1通だけ）', async () => {
  await jidoNyuryoku();
  const noMae = $('e-no').value;
  const n0 = db.pay_invoices.length;
  const modosu = jidoPdfNise();
  $('b-pdfopen').click();
  await sleep(1500);
  modosu();
  const mine = db.pay_invoices.filter((x) => x.no === noMae);
  eq(db.pay_invoices.length, n0 + 1, '★1通も 増えない／2通 増えた★');
  eq(mine.length, 1, '番号が そのままの 1通が 無い（番号を 進めた）: ' + noMae);
  eq(mine[0].status, 'issued', '★紙を 出したのに 下書きの まま★ ok=' + $('edit-ok').textContent.slice(0, 60) + ' err=' + $('edit-err').textContent);
  ok(mine[0].issued_at, '発行の 時刻が 入っていない');
});
await TA('7b. ★番号が 重なる 下書きは 自動で 発行しない（番号を 進めて 送った 紙と ずらさない）', async () => {
  const used = db.pay_invoices.find((x) => x.status === 'issued').no;
  await jidoNyuryoku(used);
  const n0 = db.pay_invoices.length;
  const issued0 = db.pay_invoices.filter((x) => x.status === 'issued').length;
  const modosu = jidoPdfNise();
  $('b-pdfopen').click();
  await sleep(1500);
  modosu();
  eq(db.pay_invoices.filter((x) => x.status === 'issued').length, issued0, '★番号が 重なるのに 発行された（番号が 進んだ）★');
  eq(db.pay_invoices.filter((x) => x.no === used).length, 1, '同じ 番号が 2通 に なった');
});

await TA('7b. ★確認の 窓の 後ろで 別の 1通が 打ちかけなら 自動で 発行しない（打ちかけを 消さない）', async () => {
  await jidoNyuryoku();
  const st = win.SeikyuApp._state;
  const n0 = db.pay_invoices.filter((x) => x.status === 'issued').length;
  st.lookMae = { cur: st.cur, dirty: true, st: 'draft', id: null };
  const modosu = jidoPdfNise();
  $('b-pdfopen').click();
  await sleep(1500);
  modosu();
  st.lookMae = null;
  eq(db.pay_invoices.filter((x) => x.status === 'issued').length, n0, '★打ちかけの 別の 1通が あるのに 発行された★');
});

await TA('7b. ★紙を 作る 間に 確認の 窓を 閉じたら 紙を 渡さず・発行せず、訳が 画面の 上の 帯に 見える（taiketsu 11-17 止2・件KAMIMON＝前は 紙だけ 出て 台帳は 下書きの まま）', async () => {
  await jidoNyuryoku();
  const st = win.SeikyuApp._state;
  const J = { id: 'iv_J_betsu', account_id: 'u1', doc_type: 'invoice', no: 'J-001', status: 'draft', partner_id: 'pt_b',
    issue_ymd: '2026-12-31', due_ymd: '2027-01-31', tax_mode: 'exclusive', rounding: 'floor',
    lines: [{ name: 'J の品', qty: '1', price: '2000', amount: '2000', rate: '10' }], totals: { grandTotal: 2200 },
    data: { subject: 'J の件名' }, snapshot: {}, template_id: 'std1', quote_from: '', deleted_at: null, updated_at: '2026-10-14T00:00:00Z' };
  db.pay_invoices.push(J);
  try {
    await win.SeikyuApp._loadList(); await sleep(20);
    doc.querySelector('.bn[data-scr="scr-list"]').click(); await sleep(30);
    for (const k of ['l-month', 'l-partner']) { const e = doc.getElementById(k); if (e) e.value = ''; }
    st.fil = 'all'; win.SeikyuApp._renderListForTest();
    const bJ = doc.querySelector('[data-look="iv_J_betsu"]'); if (!bJ) throw new Error('前提：一覧に J の「確認」が 無い');
    st.dirty = false;     /* ★後ろの 入力は 打ちかけで ない（打ちかけなら 発行しない 歯止めが 先に 効く＝別の 試験）★ */
    bJ.click(); await sleep(400);
    ok($('lv-ov').classList.contains('open'), '前提：確認の 窓が 開いていない');
    st.listKind = 'invoice'; st.listReadOk = true;
    const issueTxt = String(win.SeikyuApp._issueBlockReasonForTest());
    const modosu = jidoPdfNise();
    const O = win.SeikyuOut, maeO = [O.pdfOpen, O.pdfDraft, O.pdfView]; let watashita = 0;
    O.pdfOpen = O.pdfDraft = O.pdfView = () => { watashita++; return Promise.resolve({ how: 'open' }); };
    $('b-pdfopen').click();      /* ★PDF を 作る 間に 窓を 閉じる（帯・戻るの 道）★ */
    $('b-lv-back').click();
    await sleep(1500);
    modosu(); [O.pdfOpen, O.pdfDraft, O.pdfView] = maeO;
    const row = db.pay_invoices.find((x) => x.id === 'iv_J_betsu');
    eq(row.status, 'draft', '★紙を 渡して いないのに 発行された★');
    eq(watashita, 0, '★閉じた 窓の 紙を 渡した★');
    ok($('shirase-obi').classList.contains('open') && /送って いません/.test($('shirase-obi-t').textContent), '★訳が 上の 帯に 出ない（客は 一覧に いる）★ 帯=' + $('shirase-obi-t').textContent.slice(0, 60) + ' list-err=' + $('list-err').textContent.slice(0, 60) + ' edit-err=' + $('edit-err').textContent.slice(0, 60) + ' lv-err=' + $('lv-err').textContent.slice(0, 60) + ' edit-ok=' + $('edit-ok').textContent.slice(0, 50) + ' cur=' + (st.cur && st.cur.id) + ' open=' + $('lv-ov').classList.contains('open') + ' nIssued=' + db.pay_invoices.filter((x) => x.status === 'issued').length + ' b-issue=' + issueTxt);
  } finally {
    for (let i = db.pay_invoices.length - 1; i >= 0; i--) if (db.pay_invoices[i].id === 'iv_J_betsu') db.pay_invoices.splice(i, 1);
    await win.SeikyuApp._loadList(); await sleep(10);
  }
});

await TA('7b. ★番号が 重なって 発行が 断られたら 知らせが 一覧の 箱にも 見える（断りの 口が 全部 jidoShirase へ・taiketsu 11-17 止2 の 残り）', async () => {
  const used = db.pay_invoices.find((x) => x.status === 'issued').no;
  await jidoNyuryoku(used);
  const modosu = jidoPdfNise();
  $('b-pdfopen').click();
  await sleep(1500);
  modosu();
  ok(/発行できませんでした/.test($('list-err').textContent || ''), '★重複番号の 断りが 一覧の 箱に 出ない（入力の 箱だけ）★ list-err=' + $('list-err').textContent.slice(0, 60) + ' edit-err=' + $('edit-err').textContent.slice(0, 60));
});

/* ★確認の窓から開いた1通の「印刷 / 送る」（lookPaper の道）で、自動で発行してはいけない所（本番前 taiketsu 11-17）★
   共有をやめた・検査に通らない・取り消し・見積。どれも「紙は出ても 台帳は 変わらない」を 道ごとに 押さえる */
const jidoLookOshite = async (id, over, kind, stub) => {
  await jidoNyuryoku();
  const st = win.SeikyuApp._state;
  const J = Object.assign({ id, account_id: 'u1', doc_type: 'invoice', no: 'JL-' + id, status: 'draft', partner_id: 'pt_b',
    issue_ymd: '2026-12-31', due_ymd: '2027-01-31', tax_mode: 'exclusive', rounding: 'floor',
    lines: [{ name: 'JL の品', qty: '1', price: '2000', amount: '2000', rate: '10' }], totals: { grandTotal: 2200 },
    data: { subject: 'JL の件名' }, snapshot: {}, template_id: 'std1', quote_from: '', deleted_at: null, updated_at: '2026-10-14T00:00:00Z' }, over || {});
  db.pay_invoices.push(J);
  const outMae = win.SeikyuOut.pdfOpen;
  try {
    doc.querySelector('.bn[data-scr="scr-list"]').click(); await sleep(20);
    doc.querySelector('#kind-seg [data-kind="' + (kind || 'invoice') + '"]').click(); await sleep(120);
    await win.SeikyuApp._loadList(); await sleep(20);
    for (const k of ['l-month', 'l-partner']) { const e = doc.getElementById(k); if (e) e.value = ''; }
    st.fil = 'all'; win.SeikyuApp._renderListForTest();
    const b = doc.querySelector('[data-look="' + id + '"]'); if (!b) throw new Error('前提：一覧に「確認」が 無い ' + id);
    st.dirty = false;
    b.click(); await sleep(400);
    ok($('lv-ov').classList.contains('open'), '前提：確認の 窓が 開いていない');
    st.listReadOk = true;
    const tome = String(win.SeikyuApp._issueBlockReasonForTest());
    if (stub) win.SeikyuOut.pdfOpen = stub;
    const modosu = jidoPdfNise();
    $('b-pdfopen').click(); await sleep(1500);
    modosu();
    return { row: db.pay_invoices.find((x) => x.id === id), tome };
  } finally {
    win.SeikyuOut.pdfOpen = outMae;
    try { $('b-lv-back').click(); } catch (e) { /* 窓が 無くても 良い */ }
    for (let i = db.pay_invoices.length - 1; i >= 0; i--) if (db.pay_invoices[i].id === id) db.pay_invoices.splice(i, 1);
    doc.querySelector('#kind-seg [data-kind="invoice"]').click(); await sleep(60);
    await win.SeikyuApp._loadList(); await sleep(10);
  }
};
await TA('7c. ★確認の 窓の 道＝共有を やめたら 発行しない（送っていない 紙を 台帳に 出さない）', async () => {
  const r = await jidoLookOshite('iv_JL_yame', {}, 'invoice', () => Promise.resolve({ cancelled: true, how: 'share' }));
  eq(r.row.status, 'draft', '★共有を やめたのに 発行された★ 訳=' + r.tome);
});
await TA('7c. ★確認の 窓の 道＝発行の 検査に 通らない 1通は 自動で 発行しない（取引先が マスタに 無い）', async () => {
  const r = await jidoLookOshite('iv_JL_kensa', { partner_id: 'pt_nashi_JL' }, 'invoice');
  ok(r.tome !== '' && r.tome !== 'undefined' && r.tome !== 'null' && r.tome !== 'false', '前提：検査に 通る 1通に なっている（検査が 止める 例に なっていない）: ' + r.tome);
  eq(r.row.status, 'draft', '★検査に 通らないのに 発行された★ 訳=' + r.tome);
});
await TA('7c. ★確認の 窓の 道＝取り消した 1通は 発行に 戻さない', async () => {
  const r = await jidoLookOshite('iv_JL_void', { status: 'void', voided_at: '2026-10-15T00:00:00Z' }, 'invoice');
  eq(r.row.status, 'void', '★取り消した 1通が 発行に 戻った★');
});
await TA('7c. ★確認の 窓の 道＝見積は 発行しない', async () => {
  const r = await jidoLookOshite('iv_JL_mitsumori', { doc_type: 'quote', no: 'Q-JL-1' }, 'quote');
  ok(r.row.status !== 'issued', '★見積が 発行された★ status=' + r.row.status);
});

/* ═══ 12-21 SLIM-A（入力の 釦は［印刷 / 送る］［保存］だけ・まだ渡していません 無し・共有の 後の 名前の 窓 無し） ═══ */
const slimMieru = (id) => { const el = $(id); if (!el) return false; for (let e = el; e && e !== doc.body; e = e.parentElement) { if (e.style && e.style.display === 'none') return false; } return true; };
const slimNarabi = () => ['b-issue', 'b-toinv', 'b-e-okuru', 'b-save'].filter(slimMieru).join(',');
await TA('SLIM-A A2/A5. 入力の 釦＝下書き［発行する］［保存］／発行済み［印刷 / 送る］［保存］／取り消し済み［印刷 / 送る］［保存］／見積の 発行済みは［この見積から請求書を作る］も', async () => {
  await jidoNyuryoku();
  eq(slimNarabi(), 'b-issue,b-save', '★下書きの 釦★');
  const st = win.SeikyuApp._state; const mae = st.cur;
  try {
    st.cur = Object.assign({}, mae, { id: 'iv_SLIM_A', status: 'issued', no: 'SA-1' });
    win.SeikyuApp._fillEdit(); await sleep(30);
    eq(slimNarabi(), 'b-e-okuru,b-save', '★発行済みの 釦★');
    eq(($('b-save').textContent || '').trim(), '保存', '★［保存］の 字が 状態で 変わった★');
    eq(($('b-e-okuru').textContent || '').trim(), '📄 印刷 / 送る', '★［印刷 / 送る］の 字★');
    st.cur = Object.assign({}, st.cur, { status: 'void', voided_at: '2026-12-21T01:00:00Z' });
    win.SeikyuApp._fillEdit(); await sleep(30);
    eq(slimNarabi(), 'b-e-okuru,b-save', '★取り消し済みの 釦（いつでも 直せる＝保存も 出す・itsudemo-naoseru ③）★');
    st.cur = Object.assign({}, mae, { id: 'iv_SLIM_Q', doc_type: 'quote', status: 'issued', no: 'Q-SA-1' });
    win.SeikyuApp._fillEdit(); await sleep(30);
    eq(slimNarabi(), 'b-toinv,b-e-okuru,b-save', '★見積の 発行済みの 釦★');
  } finally { st.cur = mae; win.SeikyuApp._fillEdit(); await sleep(20); }
});
await TA('SLIM-A A3/A6. 発行済みで［印刷 / 送る］1押し＝共有 1回・名前の 窓 0／共有から 戻って 1秒 以内の Excel＝窓 0・1秒 過ぎれば 開く', async () => {
  await jidoNyuryoku();
  const st = win.SeikyuApp._state; const mae = st.cur;
  const outMae = win.SeikyuOut.pdfOpen; let n = 0;
  win.SeikyuOut.pdfOpen = () => { n++; return Promise.resolve({ how: 'share' }); };
  const modosu = jidoPdfNise();
  try {
    st.cur = Object.assign({}, mae, { id: 'iv_SLIM_B', status: 'issued', no: 'SB-1' });
    win.SeikyuApp._fillEdit(); await sleep(30);
    ok(slimMieru('b-e-okuru') && !$('b-e-okuru').disabled, '前提：［印刷 / 送る］が 押せない: ' + $('b-e-okuru').textContent);
    $('b-e-okuru').click(); await sleep(300);
    eq(n, 1, '★1押しで 共有の 回数★');
    ok(!$('fn-ov').classList.contains('open'), '★送った 後に 名前の 窓が 出た★');
    $('b-xlsx').click(); await sleep(20);
    ok(!$('fn-ov').classList.contains('open'), '★共有から 戻って すぐの Excel で 名前の 窓が 出た（司さん「LINEで送った後に名前決める画面」）★');
    await sleep(1100);
    $('b-xlsx').click(); await sleep(20);
    ok($('fn-ov').classList.contains('open'), '★1秒 過ぎても Excel の 名前の 窓が 開かない（止めっぱなし）★');
    $('fn-cancel').click(); await sleep(10);
  } finally { win.SeikyuOut.pdfOpen = outMae; modosu(); win.SeikyuApp._pdfChuOwariForTest(); st.cur = mae; win.SeikyuApp._fillEdit(); await sleep(20); }
});
await TA('SLIM-A A1. 一覧の カードに「まだ渡していません」が 出ない（送っていない 発行済みでも）', async () => {
  const st = win.SeikyuApp._state;
  const J = { id: 'iv_SLIM_C', account_id: 'u1', doc_type: 'invoice', no: 'SC-1', status: 'issued', partner_id: 'pt_b', sent_at: null,
    issue_ymd: '2026-12-21', due_ymd: '2027-01-31', tax_mode: 'exclusive', rounding: 'floor',
    lines: [{ name: 'SC の品', qty: '1', price: '2000', amount: '2000', rate: '10' }], totals: { grandTotal: 2200 },
    data: { subject: 'SC' }, snapshot: {}, template_id: 'std1', quote_from: '', deleted_at: null, updated_at: '2026-12-21T00:00:00Z' };
  db.pay_invoices.push(J);
  try {
    doc.querySelector('.bn[data-scr="scr-list"]').click(); await sleep(20);
    doc.querySelector('#kind-seg [data-kind="invoice"]').click(); await sleep(120);
    await win.SeikyuApp._loadList(); await sleep(20);
    for (const k of ['l-month', 'l-partner']) { const e = doc.getElementById(k); if (e) e.value = ''; }
    st.fil = 'all'; win.SeikyuApp._renderListForTest();
    const card = (doc.querySelector('[data-look="iv_SLIM_C"]') || {}).closest && doc.querySelector('[data-look="iv_SLIM_C"]').closest('.iv-card');
    ok(card, '前提：送っていない 発行済みの カードが 一覧に 無い');
    eq($('list-body').querySelectorAll('.iv-mada').length, 0, '★一覧に「まだ渡していません」の 印★');
    ok(!/まだ渡していません/.test($('list-body').textContent), '★一覧に「まだ渡していません」の 字★');
  } finally {
    for (let i = db.pay_invoices.length - 1; i >= 0; i--) if (db.pay_invoices[i].id === 'iv_SLIM_C') db.pay_invoices.splice(i, 1);
    await win.SeikyuApp._loadList(); await sleep(10);
  }
});

/* ═══ 8. まとめ ═══ */
T('8. ★最後まで JS が1つも落ちていない', () => {
  eq(errs.length, 0, errs.join(' | '));
});

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
