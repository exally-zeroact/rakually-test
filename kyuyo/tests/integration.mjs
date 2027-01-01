// integration.mjs — ★RC1対策★ app.js層(配線/UI/状態/描画)の自動統合テスト。
//  本物の index.html + 全lib + js/app.js を jsdom に読み込み、__PAYSLIP_TEST API を通して
//  「lib緑では捕まらない配線バグ(未配線/二重実装/凍結/マージ)」を回帰テストする。
//  依存: jsdom(devDependency)。使い方: node tests/integration.mjs (jsdom未導入なら SKIP=exit0)
//  ※これは tests/run.js(依存なし・lib単体)とは別ランナー。両方をCIで回す。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');

let JSDOM;
try { ({ JSDOM } = await import('jsdom')); }
catch { console.log('★jsdomが入っていません。この検証は飛ばせません（SKIPを緑と呼ばない）。npm install してください。'); process.exit(1); }

let pass = 0, fail = 0;
function T(name, fn) { try { fn(); pass++; console.log('  ✓ ' + name); } catch (e) { fail++; console.log('  ✗ ' + name + ' — ' + (e && e.message)); } }
function eq(a, b, m) { if (a !== b) throw new Error((m ? m + ': ' : '') + 'expected ' + JSON.stringify(b) + ' got ' + JSON.stringify(a)); }
function ok(c, m) { if (!c) throw new Error(m || 'expected truthy'); }

// ── 本物のアプリを jsdom に読み込む ──
function loadApp() {
  let html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  // ローカルscriptの順序を index.html から取得(外部CDN/supabase/認証は除外=ログイン無しローカルモード)
  const srcs = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map(m => m[1].replace(/\?.*$/, ''))
    .filter(s => !/^https?:/.test(s) && !/supabase|supa-config|auth/.test(s));
  // 全script除去したDOMだけのHTMLを作る
  const domHtml = html.replace(/<script[\s\S]*?<\/script>/g, '');
  const dom = new JSDOM(domHtml, { runScripts: 'dangerously', url: 'http://localhost/', pretendToBeVisual: true });
  const win = dom.window;
  win.fetch = () => Promise.reject(new Error('no network in test')); // hydrateStatutoryは.catchで握る
  ok(/jsdom/i.test(win.navigator.userAgent), 'jsdom UA (テストAPI露出条件)');
  for (const src of srcs) {
    const code = fs.readFileSync(path.join(ROOT, src), 'utf8');
    const el = win.document.createElement('script');
    el.textContent = code;
    win.document.body.appendChild(el); // 実行(app.jsは末尾で即init)
  }
  ok(win.__PAYSLIP_TEST, '__PAYSLIP_TEST API が露出している(app.js init成功)');
  return win;
}

const win = loadApp();
const A = win.__PAYSLIP_TEST;
const num = v => { const n = Number(String(v == null ? 0 : v).replace(/[, ]/g, '')); return isNaN(n) ? 0 : n; };

console.log('\n[integration] app.js層 統合テスト');

// ── compute配線: 全給与形態で 差引=支給-控除・NaNなし ──
T('compute配線: 月給/時給/日給/歩合/役員/カスタム で差引=支給-控除・有限値', function () {
  const cases = [
    { payType: '月給', base: '250000' },
    { payType: '時給', hourly: '1200' },
    { payType: '日給', base: '12000' },
    { payType: '歩合', commissionAmt: '300000', hourlyGuarantee: '1200' },
    { payType: '役員', base: '500000' },
    { payType: 'カスタム', payRule: { fixed: '180000', variable: { mode: 'max', parts: [{ type: 'rate', amount: '35' }, { type: 'hourly', amount: '1200' }] } }, salesAmt: '1000000' },
  ];
  cases.forEach(function (c) {
    const e = Object.assign(A.defEmp('T'), c);
    const r = A.compute(e);
    ok(isFinite(r.net) && isFinite(r.shikyuTotal) && isFinite(r.kojoTotal), c.payType + ' 有限値');
    ok(Math.abs(r.net - (r.shikyuTotal - r.kojoTotal)) <= 2, c.payType + ' 差引一致');
    ok(r.kojoTotal >= 0, c.payType + ' 控除非負');
  });
});

// ── D1: 確定=凍結。自動保存は確定済をスキップ・確定ボタン(force)は書く ──
T('D1: 確定済みは自動保存で凍結・force保存は書く', function () {
  const st = A.state;
  const writes = [];
  win.Store = win.Store || {};
  win.Store.savePayslip = function (ym, id) { writes.push(id); };
  const e0 = A.defEmp('確定'); e0.id = 'z1'; const e1 = A.defEmp('未確定'); e1.id = 'z2';
  st.employees = [e0, e1]; st.month = '2026-04'; st.confirmed = {};
  A.setConfirm('z1', true); e0.base = '999999'; // 昇給
  writes.length = 0; A.saveMonthlyPayslips(false); // 自動保存
  ok(writes.indexOf('z1') < 0 && writes.indexOf('z2') >= 0, '確定z1は凍結・未確定z2は保存: ' + writes.join(','));
  writes.length = 0; A.saveMonthlyPayslips(true); // 確定ボタン
  ok(writes.indexOf('z1') >= 0 && writes.indexOf('z2') >= 0, 'forceは両方保存');
});

// ── D2: 旧形式従業員(新項目欠落)を mergeEmp してもクラッシュせず計算成立 ──
T('D2: 旧形式従業員を既定マージ→compute成立', function () {
  const merged = A.mergeEmp({ id: 'o1', name: '旧', payType: 'カスタム', base: '200000' });
  ok(merged.warimashi && merged.warimashi.detail, 'warimashi.detail補完');
  ok(Array.isArray(merged.shaho.months) && Array.isArray(merged.kintai), 'shaho.months/kintai補完');
  const r = A.compute(merged); ok(isFinite(r.net), 'compute有限値');
});

// ── M2: 日払い全員=複数シート・空データは除外 ──
T('M2: 日払いスリップ 複数人=ページ分割・空データ除外', function () {
  const st = A.state; st.company.payCycle = 'weekly';
  const eA = A.defEmp('A'); eA.dailyEntries = [{ ymd: '2026-06-08', hm: '8:00', amount: '12000' }];
  const eB = A.defEmp('B'); eB.dailyEntries = [{ ymd: '2026-06-09', hm: '7:00', amount: '10000' }];
  const eC = A.defEmp('C空'); eC.dailyEntries = [];
  const list = [eA, eB, eC].map(A.buildDailyData).filter(d => d && d.days && d.days.length);
  const doc = A.dailySlipDoc(list, '1col');
  const m = doc.match(/class="sheet"/g);
  eq(m ? m.length : 0, 2, '2人分のシート(空Cは除外)');
  st.company.payCycle = 'monthly';
});

// ── B3/B4: 表の歩合欄(max構成で両方)・役員は割増欄なし ──
T('B3/B4: 表でmax(売上,歩合)は両欄・役員は割増欄なし', function () {
  const st = A.state;
  const e0 = A.defEmp('売上歩合'); e0.payType = 'カスタム'; e0.payRule = { fixed: '0', variable: { mode: 'max', parts: [{ type: 'rate', amount: '35' }, { type: 'commission' }] } }; e0.salesAmt = '1000000'; e0.commissionAmt = '300000';
  const e1 = A.defEmp('役員'); e1.payType = '役員';
  st.employees = [e0, e1]; st.month = '2026-06';
  const htmlT = A.renderInputTableHTML(false);
  const dom2 = new (win.DOMParser)();
  const doc = dom2.parseFromString('<table>' + htmlT.replace(/^[\s\S]*?<tbody>/, '<tbody>').replace(/<\/tbody>[\s\S]*$/, '</tbody>') + '</table>', 'text/html');
  const row0 = doc.querySelector('.trow[data-i="0"]');
  const cmfs = [...row0.querySelectorAll('[data-cmf]')].map(x => x.getAttribute('data-cmf'));
  ok(cmfs.indexOf('salesAmt') >= 0 && cmfs.indexOf('commissionAmt') >= 0, 'B3: 売上と歩合の両欄: ' + cmfs.join(','));
  const row1 = doc.querySelector('.trow[data-i="1"]');
  eq(row1.querySelectorAll('[data-wk]').length, 0, 'B4: 役員は割増入力なし');
});

// ── はじめかたガイド(ライブToDo): 各ステップの達成判定 ──
T('オンボーディング: 達成判定(会社名✓/サンプルemp未/確定で入力✓/出力flag✓)', function () {
  const st = A.state;
  /* ★見本の名前は app.js が持ち主★（2026-08-19 に見本を 合同会社Rakunally へ変えた時、
     ここに書き写していたので テストだけ古い名前で残った）＝★取りに行く★ */
  st.company = Object.assign(st.company, { name: A.defCompany().name }); // 既定の見本のまま
  st.employees = [A.defEmp('山田 太郎')]; st.month = '2026-06'; st.confirmed = {}; st.onboardOutput = false;
  let s = A.onboardSteps();
  eq(s[0].done, false, '既定サンプル会社名→①未完(従業員と対称)');
  eq(s[1].done, false, 'サンプルのみ→②未完');
  eq(s[2].done, false, '未確定→③未完');
  eq(s[3].done, false, '未出力→④未完');
  // 自社名に変更→①完了
  st.company.name = '有限会社サンプル商店';
  eq(A.onboardSteps()[0].done, true, '実名に変更→①完了');
  // 本物の従業員を追加→②完了
  st.employees.push(A.defEmp('佐藤 花子'));
  eq(A.onboardSteps()[1].done, true, '本物emp追加→②完了');
  // 当月を確認→③完了
  A.setConfirm(st.employees[0].id, true);
  eq(A.onboardSteps()[2].done, true, '確認済→③完了');
  // 出力→④完了
  st.onboardOutput = true;
  eq(A.onboardSteps()[3].done, true, '出力flag→④完了');
});

// ── UX#8 空状態: 在籍0名で「次の一手」CTAが出る ──
T('UX#8: 入力タブ 在籍0名→従業員追加CTA', function () {
  const st = A.state; st.employees = []; st.month = '2026-06';
  A.renderInput();
  const host = win.document.querySelector('#input-list');
  ok(/data-goto-empmaster/.test(host.innerHTML), '従業員追加CTAが出る');
  ok(/従業員がいません/.test(host.textContent), '空状態の文言');
});

// ── UX#7 月の状態バッジ: 全員確認で「確定済」、未確認で「下書き」 ──
T('UX#7: 月の状態バッジ 下書き↔確定済', function () {
  const st = A.state; const e = A.defEmp('状態'); e.id = 'ms1'; st.employees = [e]; st.month = '2026-06'; st.confirmed = {};
  A.renderInput();
  ok(/mstate-draft/.test(win.document.querySelector('#input-list').innerHTML), '未確認→下書き');
  A.setConfirm('ms1', true);
  A.renderInput();
  ok(/mstate-fixed/.test(win.document.querySelector('#input-list').innerHTML), '全員確認→確定済');
});

// ── UX#9 氏名検索: 一致しない従業員カードを隠す ──
T('UX#9: 氏名検索でカードを絞り込む', function () {
  const st = A.state; st.employees = [A.defEmp('山田 太郎'), A.defEmp('佐藤 花子'), A.defEmp('鈴木 次郎')]; st.empFilter = 'all';
  A.renderEmpMaster();
  const search = win.document.querySelector('#emp-search'); search.value = '佐藤';
  A.filterEmpSearch();
  const cards = [...win.document.querySelectorAll('#emp-list .mco')];
  const visible = cards.filter(c => c.style.display !== 'none');
  eq(visible.length, 1, '佐藤のみ表示');
  ok(/佐藤/.test(visible[0].querySelector('.mco-nm').textContent), '佐藤が残る');
  search.value = ''; A.filterEmpSearch(); // クリアで全表示に戻る
  eq([...win.document.querySelectorAll('#emp-list .mco')].filter(c => c.style.display !== 'none').length, 3, 'クリアで全員');
});

// ── UX#10 最賃割れ警告に「直す→」ジャンプ導線が出る ──
T('UX#10: 最賃割れの入力カード警告に data-fix-emp(直すリンク)', function () {
  const st = A.state; const e = A.defEmp('低賃金'); e.payType = '時給'; e.hourly = '300'; e.pref = 'tokyo';
  st.employees = [e]; st.month = '2026-06'; st.inputView = 'card'; st.confirmed = {};
  A.renderInput();
  const html = win.document.querySelector('#input-list').innerHTML;
  ok(/最低賃金/.test(html), '最賃警告が出る');
  ok(/data-fix-emp/.test(html) && /を直す/.test(html), '該当従業員へのジャンプ導線がある');
});

// ── 出勤クランプ: 出勤マイナスで負支給にならない ──
T('出勤クランプ: 日給 出勤-5 → effShukkin=0・支給非負', function () {
  const e = A.defEmp('日給'); e.payType = '日給'; e.base = '12000';
  e.kintai = [{ label: '出勤日数', value: '-5' }, { label: '欠勤日数', value: '0' }, { label: '有給取得', value: '0' }];
  eq(A.effShukkin(e), 0, 'effShukkin=0');
  ok(A.compute(e).shikyuTotal >= 0, '支給非負');
});

// ── A11y: 見た目ラベルが入力の aria-label に伝播する(SR読み上げ用) ──
T('A11y: 従業員マスタの入力に見た目ラベル由来のaria-labelが付く', function () {
  const st = A.state; const e = A.defEmp('山田 太郎'); st.employees = [e]; st.empFilter = 'all';
  st.open = st.open || {}; st.open[e.id] = true; // カードを開いて基本フィールドを描画
  A.renderEmpMaster();
  A.labelInputsA11y(win.document);
  const host = win.document.querySelector('#emp-list') || win.document;
  const q = sel => host.querySelector(sel);
  eq(q('input[data-f="name"]').getAttribute('aria-label'), '氏名', '氏名フィールド');
  eq(q('select[data-f="pref"]').getAttribute('aria-label'), '都道府県', '都道府県セレクト(hint2除外)');
  eq(q('input[data-f="commute"]').getAttribute('aria-label'), '通勤手当', '通勤手当(hint2/💡除外)');
  // .frow>.flabel を持つ入力はその見た目ラベルを名前に(placeholderより優先)
  const parse = q('input.parse-in');
  eq(parse && parse.getAttribute('aria-label'), '雑に書いて作る', '雑入力欄は見出しラベル由来の名前');
  // 数字のみplaceholderの入力に「数字だけ」の無意味なaria-labelを付けない
  const allInputs = [...host.querySelectorAll('input[aria-label]')];
  ok(allInputs.every(el => !/^[\s0-9%.,＋+\-〜()円]*$/.test(el.getAttribute('aria-label'))), '無意味な数字ラベルを付けない');
});

// ── A11y: 既存ボタンの aria-label を入力用ヘルパーが壊さない ──
T('A11y: ボタンのaria-labelは維持(labelInputsA11yはinput/selectのみ対象)', function () {
  const st = A.state; st.employees = [A.defEmp('山田 太郎'), A.defEmp('佐藤 花子')]; st.empFilter = 'all';
  A.renderEmpMaster();
  A.labelInputsA11y(win.document);
  const up = win.document.querySelector('button[data-moveup]');
  ok(!up || up.getAttribute('aria-label') === '上へ移動', '並べ替えボタンのaria-label不変');
});

// ── 警告一貫性: 表ビューの最賃⚠ tooltip がカードと同じ情報(県/時給/下回り)を持つ ──
T('警告一貫性: 表ビューの最賃⚠は「素っ気ない一言」でなく具体的な内容を伝える', function () {
  const st = A.state; const e = A.defEmp('低賃金'); e.payType = '時給'; e.hourly = '300'; e.pref = 'tokyo';
  st.employees = [e]; st.month = '2026-06'; st.confirmed = {};
  const htmlT = A.renderInputTableHTML(false);
  const dom3 = new (win.DOMParser)();
  const doc = dom3.parseFromString('<table>' + htmlT.replace(/^[\s\S]*?<tbody>/, '<tbody>').replace(/<\/tbody>[\s\S]*$/, '</tbody>') + '</table>', 'text/html');
  const mw = doc.querySelector('.tmw');
  ok(mw, '最賃⚠(.tmw)が表示される');
  const title = mw.getAttribute('title') || '';
  ok(/最低賃金/.test(title), 'tooltipに「最低賃金」');
  ok(/下回/.test(title), 'tooltipに「下回っています」(具体的説明・素っ気ない一言でない)');
  ok(/円/.test(title), 'tooltipに金額(円)');
});

// ── 他ソフトから一括移行(CSV/Excel→従業員マスタ＋先月突合) ──
T('移行: MigrateMapがアプリに読み込まれ、テストAPIに露出', function () {
  ok(win.MigrateMap && typeof win.MigrateMap.parseCsv === 'function', 'window.MigrateMap.parseCsv');
  ok(typeof A.applyMigrationRows === 'function', 'applyMigrationRows露出');
  ok(typeof A.buildEmpFromRow === 'function', 'buildEmpFromRow露出');
});
T('移行: CSV1ファイルで複数名を一括追加・列自動マッピング・突合を実施', function () {
  const before = A.state.employees.length;
  const csv = '氏名,従業員番号,生年月日,基本給,住宅手当,通勤手当,扶養,総支給,差引支給額\n'
    + '移行 一郎,2001,1985/4/1,240000,15000,10000,2,265000,205000\n'
    + '移行 二郎,2002,1992/11/20,180000,0,5000,0,185000,150000';
  const r = win.MigrateMap.parseCsv(csv);
  eq(r.rows.length, 2, '2行パース');
  const savedMonth = A.state.month;
  const s = A.applyMigrationRows(r.rows);
  eq(s.added, 2, '2名追加');
  eq(A.state.employees.length, before + 2, 'employeesが2増える');
  eq(A.state.month, savedMonth, '突合後も state.month が復元されている(一時swapの副作用なし)');
  const e = A.state.employees[A.state.employees.length - 2]; // 移行 一郎
  eq(e.name, '移行 一郎'); eq(e.no, '2001'); eq(e.birthYmd, '1985-04-01'); eq(e.fuyou, '2'); eq(e.base, '240000');
  const labels = e.shikyu.map(x => x.label);
  ok(labels.indexOf('基本給') >= 0 && labels.indexOf('住宅手当') >= 0 && labels.indexOf('通勤手当') >= 0, '支給行=基本給/住宅手当/通勤手当');
  // 都道府県・住民税の列が無いCSV → 既定値での偽の突合をせず「要入力」に分類(監査(c)修正)
  eq(s.match + s.mismatch + s.needInput, 2, '全員を 突合 or 要入力 に分類(例外なく完了)');
  eq(s.needInput, 2, '都道府県・住民税が無いCSVは要入力(既定tokyo/12500で偽の突合をしない)');
});
T('移行: ★捏造禁止★ 読めない項目はサンプル値(山田太郎)を継承せず空にする', function () {
  const e = A.buildEmpFromRow({ name: '空 太郎', no: '', birthYmd: '', fuyou: '', hourly: '', base: '', commute: '', residentTax: '', pref: '', shikyu: [] });
  eq(e.name, '空 太郎');
  eq(e.birthYmd, '', '生年月日は空(サンプル1980-05-15を継承しない)');
  eq(e.base, '', '基本給は空(サンプル250000を継承しない)');
  eq(e.pref, '', '都道府県は空(tokyoを継承しない)');
  eq(e.residentTax, '', '住民税は空(12500を継承しない)');
  eq(e.shikyu.length, 0, '支給行は空(サンプル基本給/住宅手当を継承しない)');
});
T('移行: 都道府県・住民税・生年月日が揃えば実際に突合が走る', function () {
  const csv = '氏名,生年月日,都道府県,基本給,住民税,差引支給額\n突合 太郎,1980/1/1,東京都,250000,12500,190000';
  const r = win.MigrateMap.parseCsv(csv);
  const s = A.applyMigrationRows(r.rows);
  eq(s.needInput, 0, '必要項目が揃えば要入力にならない');
  eq(s.match + s.mismatch, 1, '実データが揃えば再計算して突合(一致 or 要確認)');
});

// ── K4: 台帳(pay_ledger)→明細 二度手間ゼロ。台帳ctxが compute の基本給まで通り、単一ソースで倍にならない ──
T('K4: 台帳取り込みで代行の基本給が売上×0.35 に置き換わる(ctx→basePay→compute)', function () {
  // 代行: 固定0 + max(売上35%, 時給1200保障)。従業員フィールドには売上を入れない=台帳から来ることを証明。
  const e = Object.assign(A.defEmp('代行太郎'), { id: 'led-e1', payType: 'カスタム',
    payRule: { fixed: '0', variable: { mode: 'max', parts: [{ type: 'rate', amount: '35' }, { type: 'hourly', amount: '1200' }] } },
    salesAmt: '', dailyEntries: [] });
  // 台帳: 当月に売上30万ぶんの行(uriage合計=300000・分は0) → max(30万×0.35=105,000, 時給1200×0h=0)=105,000
  const rows = [
    { employee_id: 'led-e1', ymd: '2026-07-03', data: { uriage: 150000 } },
    { employee_id: 'led-e1', ymd: '2026-07-20', data: { uriage: 150000 } }
  ];
  const r = A.applyLedgerToEmployees([e], rows);
  eq(r.matched, 1, '1人取り込み');
  eq(A.payRuleCtx(e).sales, 300000, '★ctx.sales が台帳の売上合計=300000(フィールドは空)');
  eq(A.payRuleCtx(e).workMin, 0, '★分は台帳由来=0(単一ソース。フィールドの標準160hを混ぜない)');
  eq(win.PayRule.basePay(e.payRule, A.payRuleCtx(e)).base, 105000, '★基本給=売上×0.35=105,000(ctx→basePay)');
  const after = A.compute(e);
  ok(isFinite(after.net) && Math.abs(after.net - (after.shikyuTotal - after.kojoTotal)) <= 2, 'compute整合(差引=支給-控除)');
});

T('K4 ★§5-2: 台帳と同じ日の dailyEntries を二重計上しない(commission)', function () {
  // commission型: 変動=commission(amount合計をそのまま基本給に)。
  const e = Object.assign(A.defEmp('歩合花子'), { id: 'led-e2', payType: 'カスタム',
    payRule: { fixed: '0', variable: { mode: 'max', parts: [{ type: 'commission', amount: '', label: '歩合' }] } },
    // dailyEntries: 台帳と同じ 2026-07-03 に 9999(★捨てられるべき)
    dailyEntries: [{ ymd: '2026-07-03', hm: '', amount: '9999' }] });
  const rows = [
    { employee_id: 'led-e2', ymd: '2026-07-03', data: { amount: 5000 } },
    { employee_id: 'led-e2', ymd: '2026-07-03', data: { amount: 3000 } }
  ];
  A.applyLedgerToEmployees([e], rows);
  eq(A.payRuleCtx(e).commission, 8000, '★台帳のみ=8000(9999を足して17999にしない=単一ソース)');
});

T('K4 §3: 台帳の非課税分(hikazei)は総支給・手取りに入り、課税(源泉)には入らない', function () {
  const e = Object.assign(A.defEmp('実費太郎'), { id: 'led-h1', payType: 'カスタム',
    payRule: { fixed: '200000', variable: { mode: 'none', parts: [] } }, dailyEntries: [] });
  const before = A.compute(e);
  // 台帳: 課税amount 0・非課税(実費)amount 3000 の行
  A.applyLedgerToEmployees([e], [{ employee_id: 'led-h1', ymd: '2026-07-03', data: { amount: 3000, hikazei: true } }]);
  const after = A.compute(e);
  eq(after.shikyuTotal - before.shikyuTotal, 3000, '★総支給が非課税3000ぶん増える');
  // ★核心(§3): 課税に混ぜない → 所得税は据え置き。
  eq(after.tax, before.tax, '★所得税は非課税3000では増えない(課税に混ぜない)');
  // 非課税でも社保/雇用保険は対象(通勤手当と同じ既存仕様) → 手取り増=3000−(増えた控除ぶん)。支給保存則で確認。
  const netD = after.net - before.net, kojoD = after.kojoTotal - before.kojoTotal;
  eq(netD + kojoD, 3000, '★支給保存: 手取り増+控除増=3000(非課税ぶんは所得税以外の社保/雇用のみ増)');
  ok(kojoD >= 0 && kojoD < 200, '控除増は雇用保険/社保ぶんの少額のみ(所得税は増えていない): kojoD=' + kojoD);
});

T('K4: 最賃判定の時給も台帳workMinを使う(基本給と同じソース=一貫性)', function () {
  const e = Object.assign(A.defEmp('最賃太郎'), { id: 'led-mw', payType: 'カスタム', pref: 'tokyo',
    payRule: { fixed: '200000', variable: { mode: 'none', parts: [] } }, dailyEntries: [] });
  // 台帳: 当月 100時間(6000分)を計上 → 最賃時給 = 200000 ÷ 100h = 2000円/h
  A.applyLedgerToEmployees([e], [
    { employee_id: 'led-mw', ymd: '2026-07-03', data: { minutes: 3000 } },
    { employee_id: 'led-mw', ymd: '2026-07-20', data: { minutes: 3000 } }
  ]);
  const mw = A.minWageInfo(e);
  ok(mw && mw.hourly === 2000, '★最賃時給=200000/100h=2000(台帳の分を分母に。before=' + (mw && mw.hourly) + ')');
});

T('K4: 台帳から外れた人の _ledgerCtx は次の取り込みで消える(stale防止)', function () {
  const e = Object.assign(A.defEmp('元太郎'), { id: 'led-e3', payType: 'カスタム',
    payRule: { fixed: '0', variable: { mode: 'max', parts: [{ type: 'rate', amount: '35' }] } } });
  A.applyLedgerToEmployees([e], [{ employee_id: 'led-e3', ymd: '2026-07-03', data: { uriage: 100000 } }]);
  ok(A.payRuleCtx(e).sales === 100000, '1回目=台帳ctx');
  A.applyLedgerToEmployees([e], []); // 台帳が空(この人の行が無くなった)
  ok(!e._ledgerCtx, '★_ledgerCtxが消える → フィールド由来ctxに戻る(stale売上を残さない)');
});

T('K4: 月範囲 monthYmdRange が月初〜月末を返す(うるう/月末差)', function () {
  eq(A.monthYmdRange('2026-07').from, '2026-07-01'); eq(A.monthYmdRange('2026-07').to, '2026-07-31', '7月=31日');
  eq(A.monthYmdRange('2026-02').to, '2026-02-28', '2026年2月=28日'); eq(A.monthYmdRange('2024-02').to, '2024-02-29', 'うるう年2月=29日');
  eq(A.monthYmdRange('2026-11').to, '2026-11-30', '11月=30日');
});

// ── ② 社保 加入判定（誤警告ゼロ最優先）: app.js配線（週所定→判定→警告HTML） ──
function empShaho(over) {
  // 健保・厚年をオフにしたパート(時給)を作る。over で上書き。
  return Object.assign(A.defEmp('パート'), { payType: '時給', hourly: '1500', weeklyScheduledH: '', honninKinrou: false,
    apply: { health: false, pension: false } }, over || {});
}
T('② 3/4基準: 週30h(=正社員40h×3/4)で社保オフ → 加入対象の警告が出る(規模不問)', function () {
  A.state.company.dailyWorkH = '8'; A.state.company.dailyWorkM = '0'; A.state.company.holidays = [0, 6]; // 週40h(月-金)
  A.state.company.shakaTokutei = false; // 小さい会社でも3/4は出る
  eq(A.fullTimeWeeklyH(), 40, '正社員週所定=8h×5日=40h');
  const w = A.shahoKanyuWarn(empShaho({ weeklyScheduledH: '30' }));
  ok(/加入対象の可能性/.test(w) && /3\/4/.test(w), '3/4警告が出る: ' + w.slice(0, 40));
});
T('★② 誤警告ゼロ: 特定適用OFF(小さい会社)は週25h・高月収でも適用拡大を出さない', function () {
  A.state.company.dailyWorkH = '8'; A.state.company.holidays = [0, 6]; A.state.company.shakaTokutei = false;
  // 週25h=3/4(30h)未満 → 3/4非該当。トグルOFF → 適用拡大も出さない → 警告なし。
  const w = A.shahoKanyuWarn(empShaho({ weeklyScheduledH: '25', hourly: '2000' }));
  eq(w, '', '★小さい会社では出さない(入らなくていいパートに誤警告しない)');
});
T('② 適用拡大: 特定適用ON+週25h(3/4未満)+月8.8万以上+非学生 → 加入対象の警告', function () {
  A.state.company.dailyWorkH = '8'; A.state.company.holidays = [0, 6]; A.state.company.shakaTokutei = true;
  // 時給2000×週25h×52/12 ≈ 216,666 ≥ 88,000
  const w = A.shahoKanyuWarn(empShaho({ weeklyScheduledH: '25', hourly: '2000' }));
  ok(/加入対象の可能性/.test(w) && /適用拡大/.test(w), '適用拡大警告: ' + w.slice(0, 40));
});
T('★② 学生は除外: 特定適用ON+週25h+高月収でも勤労学生なら出さない', function () {
  A.state.company.shakaTokutei = true; A.state.company.holidays = [0, 6];
  const w = A.shahoKanyuWarn(empShaho({ weeklyScheduledH: '25', hourly: '2000', honninKinrou: true }));
  eq(w, '', '学生→適用拡大は出さない');
});
T('② 月88,000円未満: 2026-09 は適用拡大を出さない／2026-10 から出す(特定適用ON・週20h・低時給)', function () {
  const maeM = A.state.month;
  A.state.company.shakaTokutei = true; A.state.company.holidays = [0, 6];
  try {
    // 時給1000×週20h×52/12 ≈ 86,667 < 88,000
    A.state.month = '2026-09';
    eq(A.shahoKanyuWarn(empShaho({ weeklyScheduledH: '20', hourly: '1000' })), '', '2026-09＝賃金要件あり→出さない');
    A.state.month = '2026-10';
    ok(/加入対象の可能性/.test(A.shahoKanyuWarn(empShaho({ weeklyScheduledH: '20', hourly: '1000' }))), '★2026-10＝賃金要件なし→出す');
  } finally { A.state.month = maeM; }
});

/* ── 賃金要件(月88,000円)の撤廃 2026-10〜（WAGE88K・番号は 定めの 試験の 番号）。期待は手の数 ── */
function w88(month, over, co) { // 週25h・月給80,000円・社保なし・特定適用の会社（正社員 週40h）
  const mae = { m: A.state.month, c: A.state.company };
  A.state.company = Object.assign({}, mae.c, { dailyWorkH: '8', dailyWorkM: '0', holidays: [0, 6], shakaTokutei: true }, co || {});
  A.state.month = month;
  try {
    return A.shahoKanyuWarn(Object.assign(A.defEmp('八万'), { payType: '月給', base: '80000', shikyu: [], weeklyScheduledH: '25',
      honninKinrou: false, birthYmd: '', minWageReduce: '', apply: { health: false, pension: false } }, over || {}));
  } finally { A.state.month = mae.m; A.state.company = mae.c; }
}
const ari = (w, m) => ok(/加入対象の可能性/.test(w), m + '＝在るはず: ' + JSON.stringify(w));
const nashi = (w, m) => eq(w, '', m + '＝無いはず');
const teate = (v) => [{ label: '職務手当', value: v }];

T('W88-1 月80,000円: 2026-09 無し／2026-10 在り／2027-01 在り', function () {
  nashi(w88('2026-09'), '09'); ari(w88('2026-10'), '10'); ari(w88('2027-01'), '2027-01');
});
T('W88-2 月88,000円: 09・10 とも在り（87,999円は 09 だけ無し）', function () {
  ari(w88('2026-09', { base: '88000' }), '09'); ari(w88('2026-10', { base: '88000' }), '10');
  nashi(w88('2026-09', { base: '87999' }), '09 87,999'); ari(w88('2026-10', { base: '87999' }), '10 87,999');
});
T('W88-3 減額特例 率10 の10月: 80,000円・87,999円 無し／88,000円 在り。率が 空・0・字 は 在り', function () {
  nashi(w88('2026-10', { minWageReduce: '10' }), '80,000'); nashi(w88('2026-10', { minWageReduce: '10', base: '87999' }), '87,999');
  ari(w88('2026-10', { minWageReduce: '10', base: '88000' }), '88,000');
  ['', '0', 'あり'].forEach((r) => ari(w88('2026-10', { minWageReduce: r }), '率「' + r + '」'));
  nashi(w88('2026-09', { minWageReduce: '10' }), '09 80,000'); ari(w88('2026-09', { minWageReduce: '10', base: '88000' }), '09 88,000');
});
T('W88-4 週32h(3/4以上)・80,000円・率10: 09・10 とも在り', function () {
  ['2026-09', '2026-10'].forEach((m) => ari(w88(m, { weeklyScheduledH: '32', minWageReduce: '10' }), m));
});
T('W88-5 学生／週19h／50人以下 は 10月も無し（週20h は 在り）', function () {
  nashi(w88('2026-10', { honninKinrou: true }), '学生'); nashi(w88('2026-10', { weeklyScheduledH: '19' }), '週19h');
  nashi(w88('2026-10', {}, { shakaTokutei: false }), '50人以下'); ari(w88('2026-10', { weeklyScheduledH: '20' }), '週20h');
});
T('W88-6 会社設定の字: 2026-09 は 88,000 在り／2026-10 は 無し', function () {
  const host = win.document.getElementById('rule-host'), maeM = A.state.month, maeO = A.state._ruleOpen;
  const kaku = (m) => { // 会社設定を その月で 描き直させて 字を 読む
    A.state.month = m; host.innerHTML = '<span data-rule-toggle="w88"></span>';
    host.firstChild.dispatchEvent(new win.Event('click', { bubbles: true })); return host.textContent;
  };
  try {
    const a = kaku('2026-09'), b = kaku('2026-10');
    ok(a.indexOf('週20時間以上・月88,000円以上・学生でない・2か月超の雇用見込み') >= 0, '09: ' + a.slice(0, 120));
    ok(b.indexOf('週20時間以上・学生でない・2か月超の雇用見込み') >= 0 && !/88,000/.test(b), '10: ' + b.slice(0, 120));
  } finally { A.state.month = maeM; A.state._ruleOpen = maeO; }
});
T('W88-9 減額特例 率10 の10月: 形ごと（歩合・カスタム・額が読めない形は 出す）', function () {
  ['10', '１０'].forEach((r) => {
    const w = (o) => w88('2026-10', Object.assign({ minWageReduce: r, base: '', hourly: '' }, o));
    ari(w({ payType: '歩合', commissionAmt: '200000' }), '歩合20万円');
    ari(w({ payType: '歩合', commissionAmt: '200000', shikyu: teate('10000') }), '歩合＋手当1万円');
    ari(w({ payType: '歩合', commissionAmt: '200000', base: '80000' }), '歩合で古い base 8万円');
    ari(w({ payType: 'カスタム', shikyu: teate('10000') }), 'カスタム＋手当1万円');
    ari(w({ payType: '時給', shikyu: teate('10000') }), '時給の単価が空＋手当');
    ari(w({ payType: '日給', base: '3000', dailyWorkH: '0', dailyWorkM: '0', shikyu: teate('10000') }), '日給の所定時間0＋手当');
    ari(w({ payType: '月給', shikyu: teate('10000') }), '月給の基本給が空＋手当');
    ari(w({ payType: '時給', hourly: '1000', weeklyScheduledH: '20', shikyu: teate('10000') }), '時給1,000円×20h＋手当1万円＝96,667円');
    nashi(w({ payType: '時給', hourly: '1000', weeklyScheduledH: '20' }), '時給1,000円×20h＝86,667円');
    nashi(w({ payType: '月給', base: '80000', shikyu: teate('5000') }), '月給80,000円＋手当5,000円');
    nashi(w({ payType: '日給', base: '3000', dailyWorkH: '8', dailyWorkM: '0' }), '日給3,000円×月13.5日＝40,625円');
    ari(w({ payType: '日給', base: '3000', dailyWorkH: '8', dailyWorkM: '0', shikyu: teate('50000') }), '日給＋手当5万円＝90,625円');
  });
});
T('W88-10 年齢と 保険の名: 足りない 物だけを 書く・両方なら 字は 前と 同じ', function () {
  const AP = (h, p) => ({ health: h, pension: p });
  ['2026-09', '2026-10'].forEach((m) => {
    nashi(w88(m, { birthYmd: '1950-01-01', base: '100000' }), m + ' 76歳・両方切');
    nashi(w88(m, { birthYmd: '1954-01-01', base: '100000', apply: AP(true, false) }), m + ' 72歳・健保入・厚年切');
  });
  const k = w88('2026-10', { birthYmd: '1954-01-01' });
  ok(k.indexOf('社会保険（健康保険）の加入対象の可能性') >= 0 && k.indexOf('健保をオフにしています') >= 0 && k.indexOf('厚') < 0, '72歳・両方切: ' + k);
  const p = w88('2026-10', { birthYmd: '1986-01-01', apply: AP(true, false) });
  ok(p.indexOf('社会保険（厚生年金）の加入対象の可能性') >= 0 && p.indexOf('厚年をオフにしています') >= 0 && p.indexOf('健') < 0, '40歳・厚年切: ' + p);
  const atama = '<div class="cr-warn" style="margin:6px 2px 0">⚠ この方は<b>社会保険（健康保険・厚生年金）の加入対象の可能性</b>があります（適用拡大（';
  const shippo = '学生でない・2か月超の見込み／特定適用事業所））。健保・厚年をオフにしています。最終判断は会社・年金事務所でご確認ください。</div>';
  eq(w88('2026-09', { birthYmd: '1986-01-01', base: '88000' }), atama + '週20時間以上・月88,000円以上・' + shippo, '40歳・両方切 2026-09（直す前の 全文）');
  eq(w88('2026-10', { birthYmd: '1986-01-01', base: '88000' }), atama + '週20時間以上・' + shippo, '40歳・両方切 2026-10');
});
T('② 週所定 未入力なら判定しない(誤警告防止)', function () {
  A.state.company.shakaTokutei = true;
  eq(A.shahoKanyuWarn(empShaho({ weeklyScheduledH: '' })), '', '週所定空=出さない');
});
T('② 既に健保・厚年オンの人には注意を出さない(加入済み)', function () {
  A.state.company.shakaTokutei = true; A.state.company.holidays = [0, 6];
  const e = empShaho({ weeklyScheduledH: '30', apply: { health: true, pension: true } });
  eq(A.shahoKanyuWarn(e), '', '社保オン=加入済み→注意不要');
});
T('② 業務委託・役員には出さない', function () {
  A.state.company.shakaTokutei = true;
  eq(A.shahoKanyuWarn(empShaho({ weeklyScheduledH: '40', employmentType: 'contractor' })), '', '業務委託は対象外');
  eq(A.shahoKanyuWarn(empShaho({ weeklyScheduledH: '40', payType: '役員' })), '', '役員は対象外');
});
T('② 回帰: 従来の逆向き警告(社保オフ→加入かも)は残っている(月給・常用)', function () {
  const e = Object.assign(A.defEmp('常用'), { payType: '月給', base: '300000', apply: { health: false, pension: false } });
  // shahoKanyuWarnは週所定空で出ないが、既存のshahoOffWarnはcompute経由の別警告。ここでは共存(クラッシュしない)を確認。
  ok(typeof A.shahoKanyuWarn(e) === 'string', 'shahoKanyuWarnは文字列を返す(週所定空=空文字)');
  eq(A.shahoKanyuWarn(e), '', '週所定空なら②は出さない(逆向き警告は別途shahoOffWarnが担当)');
});

/* ★画面の説明文が lib の値から組み立てられているか（2026-08-02）
   計算は lib から取れているのに、ヘルプの文だけ「令和8は引下げ：一般0.50%…」と数字が固定されていた。
   計算が正しいまま【説明文だけ】翌年度に取り残される形。客が読むのはこの文なので、計算と同じ重さがある。
   ここでは「文に今の実数が出るか」だけでなく、★libの値をわざと変えて文が追随するか★まで見る。
   （文字列を書き写しただけの実装は、この2本目で必ず落ちる） */
T('★雇用保険の説明文が lib から組み立てられている（実数＋わざと変えて追随するか）', () => {
  const A = win.__PAYSLIP_TEST, KH = win.KoyoHoken;
  ok(typeof A.koyoRateNote === 'function', 'koyoRateNote が露出している');
  const y = KH.LATEST;
  eq(A.koyoRateNote(), '令和' + (y - 2018) + 'は引下げ：一般0.50%・建設/農林0.60%', '令和8年度の実数（一般5.0/1000・建設農林6.0/1000）');
  const keep = KH.RATES[y];
  try {
    KH.RATES[y] = { ippan: 0.0075, kensetsu: 0.0085, norin: 0.0095 };   // ★わざと別の値にする
    eq(A.koyoRateNote(), '令和' + (y - 2018) + 'は引上げ：一般0.75%・建設0.85%・農林0.95%',
      'libを変えたら文も変わる＝文が数字を持っていない');
  } finally { KH.RATES[y] = keep; }
  eq(A.koyoRateNote(), '令和' + (y - 2018) + 'は引下げ：一般0.50%・建設/農林0.60%', '戻したら元に戻る');
});

T('★介護保険料率は lib からしか取らない（app側にフォールバックの数字を持たない）', () => {
  const A = win.__PAYSLIP_TEST;
  ok(typeof A.kaigoRateOf === 'function', 'kaigoRateOf が露出している');
  eq(A.kaigoRateOf('2026-08'), 0.0081, '令和8年度 1.62%の折半');
  eq(A.kaigoRateOf('2025-08'), 0.00795, '令和7年度 1.59%の折半');
  // ★「libが読めない時に古い率へ黙って落ちない」は、ここでは確かめられない。
  //   lib が `const SHAKAIHOKEN_HYO` でscriptスコープに束縛されるため、テストから外せないため
  //   （window に付いていない＝差し替えられない）。
  //   代わりに tests/no-hardcoded-statutory.test.mjs が「app側に率の数字が書かれていたら赤」で守る。
});

/* ★契約(オペレーション)経由の配線（2026-08-03・docs/SPEC_engine_grid_contract_v0.md）
   lib が緑でも「ボタンがそこを通っているか」は別。実際に #b-xlsx を押して確かめる。 */
T('★「Excelに保存(月次)」が契約経由で通る（registry→engine→cells が実際にファイルへ）', () => {
  ok(win.OpRegistry, 'OpRegistry が読めている');
  ok(win.OpPayrollMonthly, 'OpPayrollMonthly が読めている');
  const A = win.__PAYSLIP_TEST;
  // 既定のサンプル状態で押す（客が最初に触る形）
  A.state.month = A.state.month || '2026-06';
  const calls = [];
  const alerts = [];
  const realDl = win.PayslipXlsx.downloadSheets;
  const realAlert = win.alert;
  win.PayslipXlsx.downloadSheets = (sheets, opts) => { calls.push({ sheets, opts }); return true; };
  win.alert = (m) => alerts.push(String(m));
  try {
    const btn = win.document.getElementById('b-xlsx');
    ok(btn, '#b-xlsx がある');
    btn.click();
  } finally { win.PayslipXlsx.downloadSheets = realDl; win.alert = realAlert; }
  if (alerts.length) throw new Error('検証で弾かれました（既定の状態が契約を通らない）: ' + alerts[0].slice(0, 200));
  eq(calls.length, 1, 'ファイル書き出しが1回呼ばれた');
  // ★ファイル名に日時(YYYYMMDD_HHmm)が入る＝毎回違う名前＝古いダウンロードと見分けがつく
  ok(/^給与明細_\d{4}-\d{2}_\d{8}_\d{4}\.xlsx$/.test(calls[0].opts.filename), 'ファイル名: ' + calls[0].opts.filename);
  ok(calls[0].sheets.length >= 2, 'シートが集計＋人数ぶんある: ' + calls[0].sheets.length);
  eq(calls[0].sheets[0].name, '集計', '1枚目は集計');
  // ★レジストリに実際に登録された＝契約を通った証拠
  ok(win.OpRegistry.has('payroll.monthly'), 'レジストリに payroll.monthly が登録されている');
});

T('★検証NGなら【ファイルを作らず】どこが悪いか言う（0円の明細を出さない）', () => {
  const A = win.__PAYSLIP_TEST;
  const calls = [];
  const realDl = win.PayslipXlsx.downloadSheets;
  const keepPref = A.state.employees[0].pref;
  win.PayslipXlsx.downloadSheets = (s, o) => { calls.push(o); return true; };
  let shown = '';
  try {
    A.state.employees[0].pref = 'atlantis';        // ★契約が弾く値（都道府県のenum外）
    win.document.getElementById('b-xlsx').click();
    // uiAlert は window.alert ではなく自前のモーダル。実際に画面へ出た文を読む。
    const body = win.document.querySelector('.ui-modal-ov .ui-modal-b');
    shown = body ? body.textContent : '';
    const ov = win.document.querySelector('.ui-modal-ov');
    if (ov && ov.parentNode) ov.parentNode.removeChild(ov);   // 後のテストに残さない
  } finally {
    A.state.employees[0].pref = keepPref;
    win.PayslipXlsx.downloadSheets = realDl;
  }
  eq(calls.length, 0, '★ファイルを作っていない');
  ok(shown, '理由を画面に出している');
  // ★客に向けた文であること（内部の名前を見せない）
  ok(/都道府県/.test(shown), '何が悪いかを客の言葉で言っている: ' + shown.slice(0, 140));
  ok(/設定/.test(shown), 'どこで直すかを書いている');
  for (const bad of ['employees[', 'employmentType', 'payType', 'taxClass', 'enum', 'ENUM', 'null', 'undefined']) {
    ok(shown.indexOf(bad) < 0, '★内部の名前が出ている: ' + bad + ' / ' + shown.slice(0, 160));
  }
});

T('★provenance が出典と確認日を持つ（オフラインの内蔵値でも空にしない）', () => {
  const op = win.OpRegistry.get('payroll.monthly');
  const A = win.__PAYSLIP_TEST;
  const res = op.engine({ month: A.state.month, company: A.state.company, employees: A.state.employees, otHistory: {}, options: {} });
  const st = res.provenance.statutory;
  for (const k of ['kenko', 'kaigo', 'kosei', 'koyo', 'saitei']) {
    ok(st[k], k + ' が provenance に無い');
    eq(st[k].origin, 'builtin', k + ': 中央から取っていないので builtin');
    ok(st[k].source_url, '★' + k + ': 出典URLが空');
    ok(st[k].verified_at || st[k].note, '★' + k + ': 確認日も理由も無い（黙って空にしない）');
  }
  // ★確認日は【中央 statutory が唯一の正】。lib は中央から作った写しを返す（手書きしない）。
  eq(st.kenko.verified_at, '2026-08-03', '健保: 中央が持つ確認日');
  eq(st.koyo.verified_at, '2026-08-03', '雇用保険: 中央が持つ確認日');
  // ★最賃は 2026-08-03 に47県すべてを一次情報(厚労省PDF)と突き合わせたので確認日が入る
  eq(st.saitei.verified_at, '2026-08-03', '最賃: 中央が持つ確認日（指示役が2026-08-03に更新）');
  ok(/47県/.test(st.saitei.note || ''), '最賃: 何をどこまで確かめたかが note に書いてある');
});

T('★中央から取り込んでも発効日・前年額を落とさない（和暦→ISOに直して入る）', () => {
  // const 定義の lib は window に付かない＝bare参照で取る（payslip の決まり）
  const SAI = win.eval('typeof SAITEI_CHINGIN !== "undefined" ? SAITEI_CHINGIN : null');
  ok(SAI, 'SAITEI_CHINGIN が読めている');
  const keep = JSON.parse(JSON.stringify(SAI.todofuken));
  try {
    // 中央が返す形（発効日は和暦）で流し込む
    const central = {};
    Object.keys(keep).forEach(k => {
      const p = keep[k];
      central[k] = { name: p.name, chingin: p.chingin, prev: p.prev, hatsuko: SAI.toWarekiHatsuko(p.hatsuko) };
    });
    /* ★2026-09-12＝期待値を 打ち込まない★
       ここに '2026-03-31'/951/1031 と 令和7の数字を 打ち込んで あった為、
       令和8へ 進めた途端 落ちた（★今日6つ目の 同じ形★）。
       ⇒ ★流し込む前の lib の 実物を そのまま 期待値に する★＝
          「和暦で 出して ISOで 戻る」「落ちない」を 見る のが この試験の 狙いなので、
          ★どの年度でも 成り立つ★ 書き方に する。 */
    const mae = JSON.parse(JSON.stringify(keep.akita));
    SAI.hydrate({ todofuken: central, zenkoku_heikin: SAI.ZENKOKU_HEIKIN }, SAI.NENDO_YEAR);
    eq(SAI.todofuken.akita.hatsuko, mae.hatsuko, '★発効日がISOで入る（和暦のままだと日付比較が壊れる）');
    eq(SAI.todofuken.akita.prev, mae.prev, '★前年額が落ちていない');
    eq(SAI.todofuken.akita.chingin, mae.chingin, '額が落ちていない');
    /* ★発効日が 月の途中の 県で「月内で 分かれる」事を 見る（秋田は 令和8も 10/14＝途中） */
    const ym = mae.hatsuko.slice(0, 7);
    eq(SAI.monthSplit('akita', ym).split, /-01$/.test(mae.hatsuko) ? false : true,
       '取り込み後も月内で分かれる判定が効く（' + mae.hatsuko + '）');
  } finally { SAI.todofuken = keep; }
});

T('★中央(statutory)から取れた時は、中央の出典・確認日で上書きされる', () => {
  const op = win.OpRegistry.get('payroll.monthly');
  const A = win.__PAYSLIP_TEST;
  const src = { 'koyo:2026': { source_url: 'https://example.gov/central', verified_at: '2026-07-31' } };
  const res = op.engine({ month: '2026-06', company: A.state.company, employees: A.state.employees, otHistory: {}, options: { statutorySource: src } });
  const k = res.provenance.statutory.koyo;
  eq(k.origin, 'central', '中央由来と分かる');
  eq(k.source_url, 'https://example.gov/central', '中央の出典');
  eq(k.verified_at, '2026-07-31', '中央の確認日');
});

/* ★失敗した時に、客が必ず気づけること（2026-08-04）
   lib は画面に触らない＝符号(code)を返すだけ。日本語にして見せるのは面の仕事。
   ★「押したのに何も起きない」が一番悪い。だからここで固定する。 */
T('★渡し口が居ない時、Excelボタンは【黙って終わらない】（画面に理由が出る）', () => {
  const A = win.__PAYSLIP_TEST;
  const X = win.PayslipXlsx;
  ok(X && X.setFileOut, 'setFileOut がある（面から渡す形になっている）');
  const keep = win.FileOut;
  let shown = '';
  try {
    X.setFileOut(null);                                  // ★渡し口が読み込めなかった状態を作る
    win.document.getElementById('b-xlsx').click();
    const body = win.document.querySelector('.ui-modal-ov .ui-modal-b');
    shown = body ? body.textContent : '';
    const ov = win.document.querySelector('.ui-modal-ov');
    if (ov && ov.parentNode) ov.parentNode.removeChild(ov);
  } finally { X.setFileOut(keep); }
  ok(shown, '★画面に何か出ている（黙って終わっていない）');
  ok(/ファイルを渡す部品/.test(shown), '面が決めた日本語が出ている: ' + shown.slice(0, 80));
});

T('★lib は文言を持たない（符号だけを返す）', () => {
  const X = win.PayslipXlsx;
  const got = [];
  const keepFo = win.FileOut, keepRep = null;
  X.setErrorReporter(function (e) { got.push(e); });
  try {
    X.setFileOut(null);
    X.downloadSheets([{ name: 'A', aoa: [[1]] }], { filename: 'a.xlsx' });   // ★投げない＝catch不要
  } finally { X.setFileOut(keepFo); }
  eq(got.length, 1, '1回だけ知らせた');
  eq(got[0].code, 'NO_FILE_OUT', '★符号で知らせている');
  ok(!/ファイル|読み込め/.test(JSON.stringify(got[0])), '★lib が日本語の文言を持っていない: ' + JSON.stringify(got[0]));
  // 面の受け口を戻す（他のテストに影響させない）
  X.setErrorReporter(function (err) {
    const code = (err && err.code) || 'DELIVER_FAILED';
    win.__PAYSLIP_TEST && null;
    return code;
  });
});

/* ★全銀ファイルの改行コード（銀行ごとに違う）が【実物の画面のボタン】まで届いているか（2026-08-08）
   lib(zengin.js)の単体が緑でも、面が設定を渡していなければ ★銀行では弾かれる★。
   だから jsdom で 振込タブを開き、実際に「全銀ファイル」ボタンを押して、
   ★渡し口(FileOut)に届いたバイト列そのもの★ を数える。 */
function pressZengin(newlineSetting, bankSetting) {
  const A = win.__PAYSLIP_TEST;
  const st = A.state;
  const keepEmps = st.employees.slice(), keepCo = Object.assign({}, st.company), keepMode = st.printMode;
  const keepDeliver = win.FileOut.deliver;
  let got = null;
  try {
    st.printMode = 'monthly';
    st.company = Object.assign({}, st.company, {
      furiCode: '0123456789', furiName: 'ｶ)ｾﾞﾛｱｸﾄ', furiBankNo: '0001', furiBankName: 'ﾐｽﾞﾎ',
      furiBranchNo: '001', furiBranchName: 'ﾎﾝﾃﾝ', furiYokin: '普通', furiAccount: '1234567',
      furiDate: '2026-08-25', furiNewline: newlineSetting, furiBank: bankSetting,
    });
    const e = Object.assign(A.defEmp('振込太郎'), {
      payType: '月給', base: '250000', joinYmd: '2020-04-01',
      furiBankNo: '0005', furiBankName: 'ﾐﾂﾋﾞｼ', furiBranchNo: '012', furiBranchName: 'ｼﾌﾞﾔ',
      furiYokin: '普通', furiAccount: '7654321', furiKana: 'ﾌﾘｺﾐ ﾀﾛｳ',
    });
    st.employees = [e];
    win.FileOut.deliver = function (bytes, filename) { got = { bytes: bytes, filename: filename }; return Promise.resolve(); };
    win.document.querySelector('[data-scr="scr-furikomi"]').click();   // ★実物のタブを押す
    const btn = win.document.getElementById('b-zengin');
    ok(btn && !btn.disabled, '全銀ファイルのボタンが押せる状態で出ている');
    btn.click();                                                       // ★実物のボタンを押す
  } finally {
    win.FileOut.deliver = keepDeliver;
    st.employees = keepEmps; st.company = keepCo; st.printMode = keepMode;
  }
  ok(got, '★ボタンを押したのにファイルが渡されていない');
  return got;
}
const nlBytes = (b) => Array.from(b).filter(x => x === 0x0D || x === 0x0A).length;

T('★振込: 既定(設定なし)は今までどおりCRLF＝1バイトも変わらない（実UIのボタンで測る）', () => {
  const r = pressZengin(undefined);
  eq(r.filename.slice(-4), '.txt', 'ファイル名');
  eq(r.bytes.length % 122, 0, '★120バイト＋CRLF の倍数');
  eq(nlBytes(r.bytes), (r.bytes.length / 122) * 2, 'CRLFが行数ぶん');
  eq(r.bytes[120], 0x0D); eq(r.bytes[121], 0x0A, '1行目の後ろがCRLF');
});
T('★振込: 「改行なし」を選ぶと、押したファイルに改行が1バイトも入らない（楽天型）', () => {
  const r = pressZengin('NONE');
  eq(r.bytes.length % 120, 0, '★120の倍数ちょうど');
  eq(nlBytes(r.bytes), 0, '★改行バイト0本');
});
T('★振込: 「LF」を選ぶと LF だけ・CRが1バイトも混ざらない', () => {
  const r = pressZengin('LF');
  eq(r.bytes.length % 121, 0, '120＋LF の倍数');
  eq(Array.from(r.bytes).filter(x => x === 0x0D).length, 0, '★CRが0本');
});
T('★振込: 知らない値が設定に入っていても【既定CRLF】に倒れる（黙ってLFにしない）', () => {
  const r = pressZengin('えるえふ');
  eq(r.bytes.length % 122, 0, '★既定のCRLFで出ている');
});
/* ★★ここが一番効く★★ 折りたたみを一度も開かずに押したファイルが、
   今まで（＝この機能を入れる前）と1バイトも変わらないこと。 */
T('★★振込: 「銀行に取り込めなかった時」を開かずに押したら、今までと1バイトも同じ★★', () => {
  const r = pressZengin(undefined, undefined);
  eq(r.filename.slice(-4), '.txt', 'ファイル名');
  eq(r.bytes.length % 122, 0, '★120バイト＋CRLF の倍数');
  eq(nlBytes(r.bytes), (r.bytes.length / 122) * 2, 'CRLFが行数ぶん');
  eq(r.bytes[120], 0x0D); eq(r.bytes[121], 0x0A, '1行目の後ろがCRLF');
  // 折りたたみは閉じたまま＝中の選択は画面に出ていない
  win.document.querySelector('[data-scr="scr-furikomi"]').click();
  const body = win.document.getElementById('furi-foldbody');
  ok(body, '折りたたみが無い');
  eq(body.style.display, 'none', '★普段は閉じている（改行コードが目に入らない）');
});

T('★振込: 銀行を選ぶと機械が形を決める（楽天=改行なし／伊予=CR+LF）', () => {
  eq(nlBytes(pressZengin(undefined, 'rakuten').bytes), 0, '★楽天=改行が1バイトも無い');
  const iyo = pressZengin(undefined, 'iyo');
  eq(iyo.bytes.length % 122, 0, '伊予=120+CRLF');
});
T('★振込: ★未確認の銀行（みずほ等）を選んでも CR+LF のまま★', () => {
  for (const k of ['mizuho', 'smbc', 'yucho', 'ehime']) {
    eq(pressZengin(undefined, k).bytes.length % 122, 0, k + ': 既定のまま');
  }
});
T('★振込: 手で「行の終わり」を選べばそれが勝つ（銀行に縛られない逃げ道）', () => {
  eq(nlBytes(pressZengin('CRLF', 'rakuten').bytes) > 0, true, '楽天でもCR+LFにできる');
  eq(pressZengin('LF', 'iyo').bytes.length % 121, 0, '伊予でもLFにできる');
});

T('★振込: 折りたたみを開くと 銀行と行の終わりが出る。選択肢は lib の表と同じ（面に作り直していない）', () => {
  win.document.querySelector('[data-scr="scr-furikomi"]').click();
  const hd = win.document.getElementById('furi-fold');
  ok(hd, '「銀行に取り込めなかった時」の見出しが無い');
  ok(/取り込めなかった/.test(hd.textContent), '見出しが「いつ使うか」になっていない: ' + hd.textContent);
  hd.click();                                                   // ★実際に開く
  eq(win.document.getElementById('furi-foldbody').style.display, '', '開かない');

  const bank = win.document.querySelector('[data-fc="furiBank"]');
  ok(bank, '銀行の選択が無い');
  eq(bank.options[0].value, '', '先頭は「選んでいません」');
  ok(/CR\+LF/.test(bank.options[0].text), '選ばない時どうなるかが書かれていない: ' + bank.options[0].text);
  // ★選ぶ前に 確認済み／未確認 が分かること（群で分かれている）
  const groups = [...bank.querySelectorAll('optgroup')].map(g => g.label);
  ok(groups.some(g => /確認済み/.test(g)), '「確認済み」の群が無い: ' + groups.join('/'));
  ok(groups.some(g => /未確認/.test(g)), '★「未確認」の群が無い（選んで初めて分かる形になっている）: ' + groups.join('/'));
  const inGroup = (label) => [...bank.querySelectorAll('optgroup')].filter(g => label.test(g.label))
    .flatMap(g => [...g.querySelectorAll('option')].map(o => o.value));
  const okKeys = inGroup(/確認済み/), ngKeys = inGroup(/未確認/);
  for (const b of win.Zengin.BANKS) {
    const where = b.confirmed ? okKeys : ngKeys;
    ok(where.indexOf(b.key) >= 0, b.name + ' が正しい群に入っていない');
  }
  eq(okKeys[0], 'iyo', '★確認済みの1行目が伊予銀行（客が使う順）');

  const nl = win.document.querySelector('[data-fc="furiNewline"]');
  ok(nl, '行の終わりの選択が無い');
  eq(nl.options[0].value, '', '先頭は「銀行に合わせる」');
  const vals = [...nl.options].map(o => o.value).filter(Boolean);
  for (const k of Object.keys(win.Zengin.NEWLINES)) ok(vals.indexOf(k) >= 0, '★選択肢を減らしている: ' + k);
});

T('★振込: 銀行を選ぶと、その場で1行（確認済みなら出典・未確認なら未確認）が出る', () => {
  win.document.querySelector('[data-scr="scr-furikomi"]').click();
  win.document.getElementById('furi-fold').click();
  const bank = win.document.querySelector('[data-fc="furiBank"]');
  const note = () => win.document.getElementById('furi-banknote').innerHTML;
  bank.value = 'rakuten'; bank.dispatchEvent(new win.Event('change', { bubbles: true }));
  ok(/楽天銀行/.test(note()) && /改行なし/.test(note()), '楽天の1行が出ない: ' + note());
  ok(/rakuten-bank\.co\.jp/.test(note()), '★出典が出ていない: ' + note());
  ok(/target="_blank"/.test(note()), '★出典のリンクが同じ窓で開く（ホーム画面アプリで戻れなくなる）');
  bank.value = 'mizuho'; bank.dispatchEvent(new win.Event('change', { bubbles: true }));
  ok(/未確認/.test(note()), '★未確認と言っていない: ' + note());
  ok(/CR\+LF で試して/.test(note()), 'どうすればいいかが無い: ' + note());
  bank.value = ''; bank.dispatchEvent(new win.Event('change', { bubbles: true }));
});

T('★振込: 押せない理由がボタンの【中】に出る（下まで読ませない）', () => {
  const A = win.__PAYSLIP_TEST, st = A.state;
  const keep = st.employees.slice();
  try {
    st.employees = [];                                        // 対象者なし
    win.document.querySelector('[data-scr="scr-furikomi"]').click();
    const b = win.document.getElementById('b-zengin');
    ok(b.disabled, '0件なのに押せる');
    ok(/対象者なし/.test(b.textContent), '★理由がボタンの中に無い: ' + b.textContent);
    const hints = [...win.document.querySelectorAll('#furi-box .hint')].map(p => p.textContent);
    ok(!hints.some(t => /^全銀ファイル：/.test(t)), '★下の説明行が残っている');
  } finally { st.employees = keep; win.document.querySelector('[data-scr="scr-furikomi"]').click(); }
});

T('★振込: 委託者情報が空なら、奥の設定より先に「まず埋めて」と出る（埋める順番）', () => {
  const A = win.__PAYSLIP_TEST, st = A.state;
  const keep = Object.assign({}, st.company);
  try {
    st.company = Object.assign({}, st.company, { furiCode: '', furiBankNo: '', furiBranchNo: '', furiAccount: '' });
    win.document.querySelector('[data-scr="scr-furikomi"]').click();
    const first = win.document.querySelector('#furi-box').firstElementChild;
    ok(/まず/.test(first.textContent) && /委託者情報/.test(first.textContent), '★一番上に案内が出ていない: ' + first.textContent);
    st.company = Object.assign({}, st.company, { furiCode: '1', furiBankNo: '2', furiBranchNo: '3', furiAccount: '4' });
    win.document.querySelector('[data-scr="scr-furikomi"]').click();
    const f2 = win.document.querySelector('#furi-box').firstElementChild;
    ok(!/まず下の/.test(f2.textContent), '★埋めたのに案内が残っている: ' + f2.textContent);
  } finally { st.company = keep; }
});

T('★振込: 振込先が未入力の人の警告が1行（3行にしない）', () => {
  const A = win.__PAYSLIP_TEST, st = A.state;
  const keep = st.employees.slice();
  try {
    st.employees = ['甲', '乙', '丙'].map(n => Object.assign(A.defEmp(n), { payType: '月給', base: '250000', joinYmd: '2020-04-01' }));
    win.document.querySelector('[data-scr="scr-furikomi"]').click();
    const w = [...win.document.querySelectorAll('#furi-box .cr-warn')].find(e => /振込先が未入力/.test(e.textContent));
    ok(w, '警告が出ていない');
    ok(/ほか2名/.test(w.textContent), '★3人以上を「ほか○名」に縮めていない: ' + w.textContent);
    ok(w.textContent.length <= 40, '★1行に収まっていない(' + w.textContent.length + '字): ' + w.textContent);
  } finally { st.employees = keep; win.document.querySelector('[data-scr="scr-furikomi"]').click(); }
});

/* ★振込先の 番号の 字が 違う人は ready に しない＋名指しで 理由を 出す★（2026-11-06）
   前は「空でない」だけ 見て ready＝全角の 番号は 銀行 0000 で 書き出し、口座「765-4321」は 押してから 中で 止まった。 */
T('★振込: 番号の 字が 違う人は ファイルに 入れず 名指しで 理由（全角の 番号は 入れる）', () => {
  const A = win.__PAYSLIP_TEST, st = A.state;
  const keep = st.employees.slice();
  try {
    const mk = (n, o) => Object.assign(A.defEmp(n), { payType: '月給', base: '250000', joinYmd: '2020-04-01', furiKana: 'ｺｳ', furiBankNo: '0001', furiBranchNo: '001', furiAccount: '1234567' }, o);
    st.employees = [mk('甲', { furiBankNo: '０００５', furiBranchNo: '０１２', furiAccount: '７６５４３２１' }), mk('乙', { furiAccount: '765-4321' }), mk('丙', { furiBankNo: '00051' })];
    const tr = A.buildTransfers('monthly');
    const by = n => tr.find(t => t.emp.name === n);
    ok(by('甲') && by('甲').ready === true, '★全角の 番号の 人が 入らない: ' + JSON.stringify(by('甲') && by('甲').bangoNg));
    ok(by('乙') && by('乙').ready === false, '★字の 違う 口座の 人が ready のまま（押してから 止まる）');
    ok(by('丙') && by('丙').ready === false, '★5桁の 銀行の 人が ready のまま');
    win.document.querySelector('[data-scr="scr-furikomi"]').click();
    const w = [...win.document.querySelectorAll('#furi-box .cr-warn')].find(e => /番号/.test(e.textContent) && /乙/.test(e.textContent));
    ok(w, '★字の 違う人の 案内が 出ていない');
    ok(w && /丙/.test(w.textContent) && !/甲/.test(w.textContent), '★案内の 名前が 違う: ' + (w && w.textContent));
    ok(w && w.querySelector('[data-fix-emp-id]'), '★案内が 押せない（その人の 欄へ 行けない）');
    ok(![...win.document.querySelectorAll('#furi-box .cr-warn')].some(e => /振込先が未入力/.test(e.textContent) && /乙/.test(e.textContent)), '★入れてあるのに「未入力」と 言う');
  } finally { st.employees = keep; win.document.querySelector('[data-scr="scr-furikomi"]').click(); }
});

/* ★振込先に 直す所が 在る人が 1人でも 居れば 全銀は 作らない★（2026-11-06 92b730e の 叩きの 止め1・止め2）
   ★委託者情報と 支給日を 埋めた 会社で 見る★＝空の 会社だと「委託者コードなし」で 元から 押せない＝門を 外しても 緑（空振り＝止め1）。
   見る所は 2つ＝①ボタンが 押せない（短い字つき） ②押す所（downloadZengin）を 直に 呼んでも ファイルが 1回も 渡らない＋名指し。
   ★対照★＝直す所を 直すと 押せて 1回 渡る（同じ 会社・同じ 人数）＝止まるのが 委託者や 日付の せいでない 事を 確かめる。 */
function furiTomaru(emps) {
  const A = win.__PAYSLIP_TEST, st = A.state;
  const keepEmps = st.employees.slice(), keepCo = st.company, keepMode = st.printMode, keepDeliver = win.FileOut.deliver;
  let n = 0, btnTxt = '', disabled = null, shown = '', warns = '';
  try {
    st.printMode = 'monthly';
    st.company = Object.assign({}, keepCo, { furiCode: '0123456789', furiName: 'ｶ)ｾﾞﾛｱｸﾄ', furiBankNo: '0001', furiBankName: 'ﾐｽﾞﾎ', furiBranchNo: '001', furiBranchName: 'ﾎﾝﾃﾝ', furiYokin: '普通', furiAccount: '1234567', furiDate: '2026-08-25' });
    st.employees = emps;
    win.FileOut.deliver = function () { n++; return Promise.resolve(); };
    win.document.querySelector('[data-scr="scr-furikomi"]').click();
    const b = win.document.getElementById('b-zengin');
    disabled = !!(b && b.disabled); btnTxt = b ? b.textContent : '';
    warns = [...win.document.querySelectorAll('#furi-box .cr-warn')].map(e => e.textContent).join('｜');
    A.downloadZengin();                                    // ★ボタンが 押せなくても 押す所を 直に 呼ぶ（門と 押す所を 別々に 確かめる）
    const body = win.document.querySelector('.ui-modal-ov .ui-modal-b'); shown = body ? body.textContent : '';
    const ov = win.document.querySelector('.ui-modal-ov'); if (ov && ov.parentNode) ov.parentNode.removeChild(ov);
  } finally {
    win.FileOut.deliver = keepDeliver; st.employees = keepEmps; st.company = keepCo; st.printMode = keepMode;
    win.document.querySelector('[data-scr="scr-furikomi"]').click();
  }
  return { n, btnTxt, disabled, shown, warns };
}
const furiMk = (n, o) => Object.assign(win.__PAYSLIP_TEST.defEmp(n), { payType: '月給', base: '250000', joinYmd: '2020-04-01', furiKana: 'ｺｳ', furiBankNo: '0001', furiBranchNo: '001', furiAccount: '1234567' }, o);
T('★振込: 番号の 字が 違う人が 1人でも 居れば 全銀は 押せない＋押す所でも 作らない（委託者と 支給日を 埋めた 会社で）', () => {
  const r0 = furiTomaru([furiMk('甲', { furiBankNo: '０００５', furiBranchNo: '０１２', furiAccount: '７６５４３２１' }), furiMk('乙'), furiMk('丙')]);
  ok(!r0.disabled && r0.n === 1, '★対照が 崩れた（直した 3人で 押せない／渡らない）: ' + r0.btnTxt + ' n=' + r0.n + ' ' + r0.shown);
  const r = furiTomaru([furiMk('甲', { furiBankNo: '０００５', furiBranchNo: '０１２', furiAccount: '７６５４３２１' }), furiMk('乙', { furiAccount: '765-4321' }), furiMk('丙', { furiBankNo: '00051' })]);
  ok(r.disabled && /2名の番号の字が違う/.test(r.btnTxt), '★字の 違う人を 抜いて 全銀が 押せる: ' + r.btnTxt);
  eq(r.n, 0, '★押す所で 字の 違う人を 抜いた ファイルが 渡った');
  ok(/乙/.test(r.shown) && /丙/.test(r.shown) && !/甲/.test(r.shown), '★押す所の 名指しが 違う: ' + r.shown);
});
T('★振込: 振込先を 途中まで 入れた人（口座だけ空・銀行が空で 口座が 字違い・カナが 出せない）が 居れば 全銀は 作らない', () => {
  [[{ furiAccount: '' }, /口座番号が空/],
   [{ furiBankNo: '', furiAccount: '765-4321' }, /銀行コードが空/],
   [{ furiKana: '', name: '乙山' }, /受取人名\(半角ｶﾅ\)が空/]].forEach(([o, ji]) => {
    const r = furiTomaru([furiMk('甲'), furiMk('乙', o)]);
    const who = o.name || '乙';
    ok(r.disabled && /1名の振込先が途中/.test(r.btnTxt), '★' + JSON.stringify(o) + ' の人を 抜いて 全銀が 押せる: ' + r.btnTxt);
    eq(r.n, 0, '★' + JSON.stringify(o) + ' の人を 抜いた ファイルが 押す所で 渡った');
    ok(r.shown.indexOf(who) >= 0 && ji.test(r.shown), '★押す所の 名指し／何が 空かが 違う: ' + r.shown);
    ok(r.warns.indexOf(who) >= 0 && ji.test(r.warns) && !/振込先が未入力/.test(r.warns), '★画面の 案内が「未入力」のまま／何が 空か 言わない: ' + r.warns);
  });
  /* ★3つとも 空の 人（現金払いかも）は 今まで 通り＝その人を 除いて 作れる・案内は「未入力」（止めるかは 司さんの 決め待ち） */
  const r = furiTomaru([furiMk('甲'), furiMk('乙', { furiBankNo: '', furiBranchNo: '', furiAccount: '', furiKana: '' })]);
  ok(!r.disabled && r.n === 1 && /振込先が未入力/.test(r.warns), '★全部 空の 人の 扱いが 変わった（司さんの 決め待ち）: ' + r.btnTxt + ' n=' + r.n + ' ' + r.warns);
});
T('★振込: 自社の 口座の 番号が 空・字違いなら 全銀は 押せない＋ボタンに 理由（0000 の 見出しを 出さない）', () => {
  const A = win.__PAYSLIP_TEST, st = A.state;
  const keep = st.employees.slice(), keepCo = st.company;
  try {
    st.employees = [Object.assign(A.defEmp('甲'), { payType: '月給', base: '250000', joinYmd: '2020-04-01', furiKana: 'ｺｳ', furiBankNo: '0005', furiBranchNo: '012', furiAccount: '7654321' })];
    const base = { furiCode: '0123456789', furiName: 'ｶ)ｾﾞﾛｱｸﾄ', furiBankNo: '0001', furiBranchNo: '001', furiAccount: '1234567', furiDate: '2026-08-25' };
    const btnOf = (o) => { st.company = Object.assign({}, keepCo, base, o); win.document.querySelector('[data-scr="scr-furikomi"]').click(); return win.document.getElementById('b-zengin'); };
    const b0 = btnOf({});
    ok(b0 && !b0.disabled, '★番号が 揃っているのに 押せない: ' + (b0 && b0.textContent));
    [[{ furiBankNo: '' }, '自社の銀行コードなし'], [{ furiAccount: '123-4567' }, '自社の口座番号の字が違う'], [{ furiBranchNo: '0012' }, '自社の支店コードの桁が違う']].forEach(([o, ji]) => {
      const b = btnOf(o);
      ok(b && b.disabled && b.textContent.indexOf(ji) >= 0, '★' + JSON.stringify(o) + ' で 止まらない／理由が 違う: ' + (b && b.textContent));
    });
    const b1 = btnOf({ furiBankNo: '０００１', furiBranchNo: '００１', furiAccount: '１２３４５６７' });
    ok(b1 && !b1.disabled, '★全角の 自社の 番号で 止まる（読めるのに）: ' + (b1 && b1.textContent));
  } finally { st.employees = keep; st.company = keepCo; win.document.querySelector('[data-scr="scr-furikomi"]').click(); }
});

/* ★都道府県の未選択を、わざと作って画面で確かめる（2026-08-09）
   県が空だと 健保が黙って東京の率になり、最賃の判定も動かない（lib側で実測済み）。
   だから ①黄色が出る ②「今月を確定」が押せない ③選んだら押せる を実物の画面で見る。 */
function withEmployees(emps, fn) {
  const A = win.__PAYSLIP_TEST, st = A.state;
  const keep = st.employees.slice(), keepConf = st.confirmed;
  try { st.employees = emps; st.confirmed = {}; win.document.querySelector('[data-scr="scr-input"]').click(); return fn(); }
  finally { st.employees = keep; st.confirmed = keepConf; win.document.querySelector('[data-scr="scr-input"]').click(); }
}
const mkEmp = (name, pref) => {
  const A = win.__PAYSLIP_TEST;
  return Object.assign(A.defEmp(name), { payType: '月給', base: '250000', joinYmd: '2020-04-01', pref: pref });
};

T('★新しく足した人の県は「未選択」（勝手に東京にしない）', () => {
  const e = win.__PAYSLIP_TEST.defEmp('新人');
  eq(e.pref, '', '★既定が空でない＝黙って東京の率で計算される');
});

T('★★県が未選択のまま回すと 黄色が出て「今月を確定」が押せない★★', () => {
  withEmployees([mkEmp('未選択さん', ''), mkEmp('選んださん', 'ehime')], () => {
    const box = win.document.querySelector('#input-list, #scr-input');
    const t = box.textContent;
    ok(/都道府県が未選択/.test(t), '★黄色が出ていない');
    ok(/選ぶまで正しい額になりません/.test(t), '理由が出ていない');
    ok(/最低賃金の判定もできません/.test(t), '最賃が止まることを言っていない');
    const b = win.document.querySelector('[data-confirm-month]');
    ok(b, '確定ボタンが無い');
    eq(b.disabled, true, '★未選択なのに確定が押せてしまう');
    ok(/県が未選択1名/.test(b.textContent), '★理由がボタンの中に無い: ' + b.textContent);
  });
});

T('★全員が県を選んでいれば、黄色は消えて確定が押せる（誤って止めない）', () => {
  withEmployees([mkEmp('甲', 'ehime'), mkEmp('乙', 'tokyo')], () => {
    const t = win.document.querySelector('#scr-input').textContent;
    eq(/都道府県が未選択/.test(t), false, '選んでいるのに黄色が出ている');
    const b = win.document.querySelector('[data-confirm-month]');
    eq(b.disabled, false, '★選んでいるのに押せない（誤って止めている）');
    ok(/台帳・年調に反映/.test(b.textContent), 'ボタンの文が戻っていない: ' + b.textContent);
  });
});

T('★県の選択肢の先頭が「未選択」で、選べば消える（画面の実物）', () => {
  withEmployees([mkEmp('未選択さん', '')], () => {
    const A = win.__PAYSLIP_TEST;
    win.document.querySelector('[data-scr="scr-settings"]').click();
    [...win.document.querySelectorAll('button.seg-b')].find(b => /従業員マスタ/.test(b.textContent)).click();
    A.state.open[A.state.employees[0].id] = true;
    A.renderEmpMaster();
    const sel = win.document.querySelector('#emp-list [data-f="pref"]');
    ok(sel, '県の選択が無い');
    eq(sel.options[0].value, '', '先頭が未選択でない');
    eq(sel.options[0].text, '未選択');
    eq(sel.value, '', '★新しい人が最初から東京になっている');
    ok([...sel.options].some(o => o.value === 'ehime'), '47県が並んでいない');
    // 従業員マスタにも黄色が出る（直す場所に出す）
    ok(/都道府県が未選択/.test(win.document.querySelector('#emp-list').parentNode.textContent), '★直す画面に黄色が出ていない');
  });
});

T('★東京のままの人数は「知らせるだけ」＝黄色にしないし、書き換えない', () => {
  withEmployees([mkEmp('甲', 'tokyo'), mkEmp('乙', 'tokyo')], () => {
    win.document.querySelector('[data-scr="scr-settings"]').click();
    [...win.document.querySelectorAll('button.seg-b')].find(b => /従業員マスタ/.test(b.textContent)).click();
    win.__PAYSLIP_TEST.renderEmpMaster();
    const host = win.document.querySelector('#emp-list');
    ok(/東京都.*2名|2名/.test(host.textContent), '人数が出ていない');
    eq(win.__PAYSLIP_TEST.state.employees[0].pref, 'tokyo', '★勝手に書き換えている');
  });
});

/* ★従業員の削除の歯止め（2026-08-09）★
   実測: 削除すると 倉庫には給与の記録が残るのに、一覧・集計・賃金台帳の★どこからも出てこない★。
   賃金台帳は労基法108条で保存が要る＝★取り出せない＝無いのと同じ★。
   だから「確定した給与明細が1件でもある人」は削除できない。作り間違いを消す用途だけに絞る。
   ここは★実際にボタンを押して★確かめる（歯止めを外せば、この検査が赤になる）。 */
function openEmpCard(idx) {
  const A = win.__PAYSLIP_TEST;
  const e = A.state.employees[idx];
  A.state.open[e.id] = true; A.state.open['D' + e.id] = true;
  A.renderEmpMaster();
  return win.document.querySelectorAll('#emp-list .mco')[idx];
}
function withRoster(emps, confirmed, fn) {
  const A = win.__PAYSLIP_TEST, st = A.state;
  const keepE = st.employees.slice(), keepC = st.confirmed, keepO = st.open;
  try { st.employees = emps; st.confirmed = confirmed || {}; st.open = {}; return fn(); }
  finally { st.employees = keepE; st.confirmed = keepC; st.open = keepO; }
}

/* ★2026-10-20 改め（司さん「消せんのもいかん」）＝確定が 在る人も 削除を 押せる。押すと「削除した人（法定の保存中）」へ＝行と 確定の 明細は 残る★
   前は「押せない」を ここで 守っていた（08-09）。今は ★押せる・何が 残るかを 先に 言う・門 3つ・残る 物が 本当に 残る★ を 守る。 */
T('★確定した月がある人も 削除が押せる＋何が残るか（法律で保存）を先に言う', () => {
  const a = mkEmp('確定あり', 'ehime'), b = mkEmp('確定なし', 'ehime');
  withRoster([a, b], { '2026-07': { [a.id]: true }, '2026-08': { [a.id]: true } }, () => {
    const card = openEmpCard(0);
    const del = card.querySelector('.m-del-emp');
    ok(del, '削除ボタンが無い');
    eq(del.disabled, false, '★確定があると押せない（前の形のまま）');
    ok(/2か月分/.test(card.textContent), '★何か月分あるのかが出ていない');
    ok(/法律で保存/.test(card.textContent), '★残る事（法律で保存）を先に言っていない');
    ok(/退職日/.test(card.textContent), '★退職日が要る事を先に言っていない');
    ok(del.textContent.trim().length <= 8, '★削除ボタンの文が長い（折り返す）: ' + del.textContent);
  });
});

/* uiConfirm は Promise なので、OKを押した後の処理は次の順番で起きる＝待ってから数える。
   名簿の後片付けも、待ってからでないと「消えていない」を見誤る（実際に一度 見誤った）。 */
const TA = async (n, fn) => { try { await fn(); pass++; console.log('  ✓ ' + n); } catch (e) { fail++; console.log('  ✗ ' + n + ' — ' + (e && e.message)); } };
const tick = () => new Promise(r => setTimeout(r, 0));
async function withRosterA(emps, confirmed, fn) {
  const A = win.__PAYSLIP_TEST, st = A.state;
  const keepE = st.employees.slice(), keepC = st.confirmed, keepO = st.open;
  try { st.employees = emps; st.confirmed = confirmed || {}; st.open = {}; return await fn(); }
  finally { st.employees = keepE; st.confirmed = keepC; st.open = keepO; }
}

await TA('★確定が1つも無い人は 確認が出て、OKで消える／キャンセルで残る', async () => {
  const a = mkEmp('間違えて作った人', 'ehime'), b = mkEmp('相方', 'ehime');
  await withRosterA([a, b], {}, async () => {
    const A = win.__PAYSLIP_TEST;
    let card = openEmpCard(0);
    const del = card.querySelector('.m-del-emp');
    eq(del.disabled, false, '確定が無いのに押せない（誤って止めている）');
    ok(/この従業員を削除/.test(del.textContent), 'ボタンの文: ' + del.textContent);
    /* 12-25 DAICHO-KIE＝窓の 前と OK の 後に 確定の 記録を 読む ⇒ ★出る・消えるまで 待つだけ★（判じは 同じ） */
    const madeMatsu = async (f) => { for (let k = 0; k < 100 && !f(); k++) await new Promise((r) => setTimeout(r, 10)); };
    const madoMatsu = async () => { await madeMatsu(() => win.document.querySelector('.ui-modal-ov')); return win.document.querySelector('.ui-modal-ov'); };
    // ① キャンセル → 残る
    del.click();
    let ov = await madoMatsu();
    ok(ov, '★確認が出ない（戻せない操作なのに）');
    ok(/元に戻せません/.test(ov.textContent), '戻せないことを言っていない: ' + ov.textContent.slice(0, 80));
    // ★の記号は私たちの覚え書き用。客の画面に出さない（押して気づいた）
    eq(/★/.test(ov.textContent), false, '★画面に「★」が出ている: ' + ov.textContent.slice(0, 80));
    [...ov.querySelectorAll('button')].find(x => /キャンセル/.test(x.textContent)).click();
    await tick();
    eq(A.state.employees.length, 2, 'キャンセルしたのに消えた');
    // ② OK → 消える
    card = openEmpCard(0);
    card.querySelector('.m-del-emp').click();
    ov = await madoMatsu();
    [...ov.querySelectorAll('button')].find(x => /OK|削除/.test(x.textContent)).click();
    await madeMatsu(() => A.state.employees.length < 2);
    eq(A.state.employees.length, 1, '★OKなのに消えていない');
    eq(A.state.employees[0].name, '相方', '違う人が消えた');
  });
});

/* ★確定が 在る人の 削除の 門 3つ（どれも 止まって 何も 変わらない）★ */
const kesuOse = async (A) => { openEmpCard(0).querySelector('.m-del-emp').click(); await tick(); return win.document.querySelector('.ui-modal-ov'); };
const ovToji = async (ov) => { [...ov.querySelectorAll('button')].pop().click(); await tick(); };
await TA('★確定あり・削除の門＝①退職日が無い ②退職月が最後の確定月より前 ②の2 退職月が未確定 ③退職月が今日の月以降 は止まり、何も変わらない', async () => {
  const A = win.__PAYSLIP_TEST;
  const cf = (id) => ({ '2026-07': { [id]: true }, '2026-08': { [id]: true } });
  const ima = A.todayYm ? A.todayYm() : (new Date().getFullYear() + '-' + ('0' + (new Date().getMonth() + 1)).slice(-2));
  /* ②'＝taiketsu 3回目：確定は 07・08 だけ・退職日 09-30 で 通ってしまい、9月の 振込から 黙って 落ちた */
  const KATA = [
    ['①退職日 無し', '', /退職日を入れて/, null],
    ['②最後の確定月より前', '2026-07-31', /より前です/, null],
    ["②'退職月が 未確定（振込から 落ちる形）", '2026-09-30', /確定してから削除/, null],
    ['③今日の月', ima + '-15', /終わってから/, ima],
  ];
  for (const [na, t, ji, tasu] of KATA) {
    const a = mkEmp('確定あり', 'ehime'), b = mkEmp('相方', 'ehime');
    a.taishokuYmd = t; if (t) a.retired = true;
    const c0 = cf(a.id); if (tasu) c0[tasu] = { [a.id]: true };
    await withRosterA([a, b], c0, async () => {
      const ov = await kesuOse(A);
      ok(ov, na + '：何も出ずに進んだ');
      ok(ji.test(ov.textContent), na + '：止める字が違う: ' + ov.textContent.slice(0, 80));
      eq(/★/.test(ov.textContent), false, na + '：画面に★');
      await ovToji(ov);
      eq(A.state.employees.length, 2, na + '：★人が消えた');
      eq(!!A.state.employees[0].kesita, false, na + '：★止めたのに 削除した人に なった');
      eq(Object.keys(A.state.confirmed).length, tasu ? 3 : 2, na + '：★確定が 変わった');
    });
  }
});
/* ★④ 退職月の 給与を 払う日が まだ 来ていない（翌月払い）＝止まる★（taiketsu 10-23 本番前＝払う前に 消すと その 給与の 振込から 黙って 落ちた）
   今日に よらない 様に：退職は 先月末・給料日は「翌月 末日」＝払う日は 今月末＝今日は 必ず その日 以前 */
await TA('★確定あり・削除の門④＝退職月の給与を払う日（翌月払い）がまだなら止まり、振込にも残る', async () => {
  const A = win.__PAYSLIP_TEST;
  const ima = A.todayYm ? A.todayYm() : (new Date().getFullYear() + '-' + ('0' + (new Date().getMonth() + 1)).slice(-2));
  const [yy, mm] = ima.split('-').map(Number);
  const mae = mm === 1 ? (yy - 1) + '-12' : yy + '-' + ('0' + (mm - 1)).slice(-2);
  const sue = new Date(Number(mae.slice(0, 4)), Number(mae.slice(5, 7)), 0).getDate();
  const comp = A.state.company, keepRel = comp.paydayRel, keepDay = comp.paydayDay;
  comp.paydayRel = 'next'; comp.paydayDay = '末';
  try {
    const a = mkEmp('払う前の人', 'ehime'), b = mkEmp('相方', 'ehime');
    a.taishokuYmd = mae + '-' + sue; a.retired = false;
    await withRosterA([a, b], { [mae]: { [a.id]: true, [b.id]: true } }, async () => {
      const ov = await kesuOse(A);
      ok(ov, '★何も出ずに進んだ');
      ok(/払う日/.test(ov.textContent) && /過ぎてから/.test(ov.textContent), '★止める字が違う: ' + ov.textContent.slice(0, 80));
      eq(/★/.test(ov.textContent), false, '画面に★');
      await ovToji(ov);
      eq(!!A.state.employees[0].kesita, false, '★払う前なのに 削除した人に なった');
      eq(A.state.employees[0].retired, false, '★払う前なのに 退職に 変わった（振込から 落ちる）');
    });
  } finally { comp.paydayRel = keepRel; comp.paydayDay = keepDay; }
});

/* ★④の 続き（taiketsu 10-23）：支給日が 読めない／その月だけ 振込日を 後ろへ 決めた／払う日の 当日＝止まる・翌日＝通る★ */
await TA('★確定あり・削除の門④の続き＝支給日が読めない・その月の振込日が後ろ・払う日の当日 は止まり、払う日の翌日は通る', async () => {
  const A = win.__PAYSLIP_TEST;
  const d = new Date(); const p2 = (n) => ('0' + n).slice(-2);
  const kyo = d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
  const ima = kyo.slice(0, 7), [yy, mm] = ima.split('-').map(Number);
  const mae = mm === 1 ? (yy - 1) + '-12' : yy + '-' + p2(mm - 1);
  const sue = new Date(Number(mae.slice(0, 4)), Number(mae.slice(5, 7)), 0).getDate();
  const comp = A.state.company, keep = JSON.stringify({ r: comp.paydayRel, d: comp.paydayDay, s: comp.paydayShift, b: comp.furiDateBy });
  const KATA = [
    ['支給日が 全角', { paydayRel: 'next', paydayDay: '３０' }, true],
    ['支給日が 空', { paydayRel: 'next', paydayDay: '' }, true],
    ['その月だけ 振込日を 後ろへ', { paydayRel: 'next', paydayDay: '1', furiDateBy: { [mae]: (mm === 12 ? (yy + 1) + '-01' : yy + '-' + p2(mm + 1)) + '-05' } }, true],
    ['払う日の 当日', { paydayRel: 'next', paydayDay: String(d.getDate()), paydayShift: 'prev' }, true],
  ];
  if (d.getDate() > 1) KATA.push(['払う日の 翌日（通る）', { paydayRel: 'next', paydayDay: String(d.getDate() - 1), paydayShift: 'prev' }, false]);
  try {
    for (const [na, set, tomaru] of KATA) {
      Object.assign(comp, { paydayShift: 'prev', furiDateBy: {} }, set);
      const a = mkEmp('払う日の人', 'ehime'), b = mkEmp('相方', 'ehime');
      a.taishokuYmd = mae + '-' + sue; a.retired = false;
      await withRosterA([a, b], { [mae]: { [a.id]: true, [b.id]: true } }, async () => {
        const ov = await kesuOse(A);
        ok(ov, na + '：何も出ずに進んだ');
        if (tomaru) {
          ok(/払う日/.test(ov.textContent) && /過ぎてから/.test(ov.textContent), na + '：★止まらない／字が違う: ' + ov.textContent.slice(0, 80));
          await ovToji(ov);
          eq(!!A.state.employees[0].kesita, false, na + '：★払う前なのに 削除した人に なった');
        } else {
          ok(/一覧から削除します/.test(ov.textContent), na + '：★払った後なのに 止まった: ' + ov.textContent.slice(0, 80));
          await ovToji(ov);
        }
      });
    }
  } finally { const k = JSON.parse(keep); comp.paydayRel = k.r; comp.paydayDay = k.d; comp.paydayShift = k.s; comp.furiDateBy = k.b; }
});

await TA('★確定あり・退職日が過去の月＝OKで「削除した人」へ＝行と確定は残る／どの絞り込みにも出ない／退職者の下に畳まれ「戻す」で戻る', async () => {
  const A = win.__PAYSLIP_TEST;
  const a = mkEmp('確定ありの辞めた人', 'ehime'), b = mkEmp('相方', 'ehime');
  a.taishokuYmd = '2026-08-31'; a.retired = true;
  const cf = { '2026-07': { [a.id]: true }, '2026-08': { [a.id]: true } };
  await withRosterA([a, b], cf, async () => {
    const ov = await kesuOse(A);
    ok(ov, '確認が出ない');
    ok(/法律で保存/.test(ov.textContent) && /台帳・源泉徴収票には出ます/.test(ov.textContent), '★残る事を言っていない: ' + ov.textContent.slice(0, 120));
    ok(/戻せます/.test(ov.textContent), '★戻せる事を言っていない');
    [...ov.querySelectorAll('button')].find(x => /OK|削除/.test(x.textContent)).click();
    await tick(); await tick();
    eq(A.state.employees.length, 2, '★人の行が 消えた（台帳に 要る）');
    ok(A.state.employees[0].kesita, '★削除した人の 印が 無い');
    eq(A.state.employees[0].retired, true, '退職のまま で ない');
    eq(JSON.stringify(A.state.confirmed), JSON.stringify(cf), '★確定が 変わった');
    for (const f of ['active', 'leave', 'retired', 'all']) {
      A.state.empFilter = f; A.renderEmpMaster();
      const nm = [...win.document.querySelectorAll('#emp-list .mco-nm')].map((x) => x.textContent);
      const card = [...win.document.querySelectorAll('#emp-list .mco[data-i]')].map((x) => x.textContent);
      eq(card.some((t) => /確定ありの辞めた人/.test(t)), false, '★絞り込み ' + f + ' に カードが 出ている');
      if (f !== 'retired') eq(nm.some((t) => /確定ありの辞めた人/.test(t)), false, '★絞り込み ' + f + ' に 名前が 出ている');
    }
    /* ★絞り込みの 件数にも 数えない★（退職者 0・全員 1＝相方だけ） */
    const kensu = () => Object.fromEntries([...win.document.querySelectorAll('#emp-list [data-empfilter]')].map((x) => [x.dataset.empfilter, +(x.querySelector('.ef-n') || {}).textContent]));
    const k1 = kensu();
    eq(k1.retired, 0, '★退職者の 件数に 削除した人を 数えている');
    eq(k1.all, 1, '★全員の 件数に 削除した人を 数えている');
    A.state.empFilter = 'retired'; A.renderEmpMaster();
    const hd = win.document.querySelector('#emp-list [data-kesita-tgl]');
    ok(hd && /削除した人/.test(hd.textContent) && /1名/.test(hd.textContent), '★退職者の 下に 畳みが 無い');
    hd.click(); await tick();
    const row = win.document.querySelector('#emp-list [data-kesita-i]');
    ok(row && /確定ありの辞めた人/.test(row.textContent), '★畳みを 開いても 名前が 無い');
    eq(!!row.querySelector('.m-del-emp'), false, '★畳みの 中に 削除の ボタン（完全に 消す道）が 在る');
    row.querySelector('[data-kesita-modosu]').click();
    await tick(); await tick();
    eq(!!A.state.employees[0].kesita, false, '★戻すで 戻らない');
    eq(A.state.employees[0].retired, true, '戻すで 退職まで 外れた');
    A.state.empFilter = 'active';
  });
});

/* ★保存が 落ちた 時（taiketsu 3回目＝試験の 中では いつも 手元で 成功して いた＝戻しが 一度も 走って いなかった）★
   クラウドの 保存を「落ちる」に 差し替え、①印が 戻る ②もう一度 保存する（先に 届いた 印つきを 戻した 中身で 上書き）③客の 字に 中の 言葉を 出さない ④閉じるまで 残る 箱で 言う */
await TA('★確定あり・削除／戻す の保存が落ちたら 元に戻し・保存し直し・客の言葉で言う', async () => {
  const A = win.__PAYSLIP_TEST;
  const keepCS = win.Store.cloudSaveState;
  let kai = 0, okuru = [];
  win.Store.cloudSaveState = (snap) => { kai++; okuru.push(JSON.stringify(snap).indexOf('"kesita"') >= 0); return Promise.resolve({ ok: false, reason: 'network' }); };
  try {
    const a = mkEmp('落ちる時の人', 'ehime'), b = mkEmp('相方', 'ehime');
    a.taishokuYmd = '2026-08-31'; a.retired = false;
    await withRosterA([a, b], { '2026-07': { [a.id]: true }, '2026-08': { [a.id]: true } }, async () => {
      const ov = await kesuOse(A);
      [...ov.querySelectorAll('button')].find(x => /OK|削除/.test(x.textContent)).click();
      for (let n = 0; n < 6; n++) await tick();
      eq(!!A.state.employees[0].kesita, false, '★保存が 落ちたのに 削除した人の 印が 残った');
      eq(A.state.employees[0].retired, false, '★保存が 落ちたのに 退職の 印が 戻らない');
      ok(kai >= 2, '★戻した 後に 保存し直して いない（' + kai + '回）');
      eq(okuru[okuru.length - 1], false, '★最後に 送った 中身に まだ 削除の 印が 在る');
      const ov2 = win.document.querySelector('.ui-modal-ov');
      ok(ov2 && /削除できませんでした/.test(ov2.textContent), '★閉じるまで 残る 箱で 言っていない');
      eq(/network|conflict|no-user|保存が 落ちました|届いて いません/.test(ov2.textContent), false, '★中の 言葉が 客に 出た: ' + ov2.textContent.slice(0, 100));
      eq(/★/.test(ov2.textContent), false, '★画面に★');
      [...ov2.querySelectorAll('button')].pop().click(); await tick();
      /* 戻す 側 */
      a.kesita = '2026-10-01'; a.retired = true; kai = 0; okuru = [];
      A.state.empFilter = 'retired'; A.state.open['__kesita'] = true; A.renderEmpMaster();
      win.document.querySelector('#emp-list [data-kesita-modosu]').click();
      for (let n = 0; n < 6; n++) await tick();
      eq(A.state.employees[0].kesita, '2026-10-01', '★戻すの 保存が 落ちたのに 印が 戻らない');
      ok(kai >= 2, '★戻すが 落ちた 後に 保存し直して いない');
      const ov3 = win.document.querySelector('.ui-modal-ov');
      ok(ov3 && /戻せませんでした/.test(ov3.textContent), '★戻すの 失敗を 箱で 言っていない');
      [...ov3.querySelectorAll('button')].pop().click(); await tick();
      A.state.empFilter = 'active';
    });
  } finally { if (keepCS) win.Store.cloudSaveState = keepCS; else delete win.Store.cloudSaveState; win.document.querySelectorAll('.ui-modal-ov').forEach((x) => x.remove()); }
});

T('confirmedMonthsOf: 確定した月だけを数える（他人の月・空を数えない）', () => {
  const A = win.__PAYSLIP_TEST;
  const keep = A.state.confirmed;
  try {
    A.state.confirmed = { '2026-06': { x: true }, '2026-07': { x: true, y: true }, '2026-08': { y: true }, '2026-09': {} };
    eq(A.confirmedMonthsOf({ id: 'x' }).join(','), '2026-06,2026-07');
    eq(A.confirmedMonthsOf({ id: 'y' }).join(','), '2026-07,2026-08');
    eq(A.confirmedMonthsOf({ id: 'z' }).length, 0, '確定していない人は0');
    eq(A.confirmedMonthsOf({}).length, 0, 'idが無ければ0');
  } finally { A.state.confirmed = keep; }
});

/* ★①② 従業員への公開は取り返しがつかない（月ごとに取り消す道が無い＝実測）★
   ①「今月を確定」は押した瞬間に公開される → 確認を1枚。取り消せないことを正直に書く
   ②「Web明細で公開」は未確定の月でも押せた → 押せなくし、理由をボタンの中に */
await TA('★① 今月を確定：確認が出る／キャンセルなら確定も公開もしない', async () => {
  const A = win.__PAYSLIP_TEST;
  const a = mkEmp('甲', 'ehime'), b = mkEmp('乙', 'ehime');
  const keepPub = win.Store && win.Store.publishMeisai;
  let published = 0;
  await withRosterA([a, b], {}, async () => {
    if (win.Store) win.Store.publishMeisai = () => { published++; return Promise.resolve(); };
    try {
      win.document.querySelector('[data-scr="scr-input"]').click();
      const btn = win.document.querySelector('[data-confirm-month]');
      ok(btn && !btn.disabled, '確定ボタンが押せる状態でない');
      btn.click();
      const ov = win.document.querySelector('.ui-modal-ov');
      ok(ov, '★確認が出ない（取り消せない操作なのに）');
      ok(/Web明細に公開/.test(ov.textContent), '公開されることを言っていない: ' + ov.textContent.slice(0, 60));
      /* ★2026-09-07 事実が 変わった★＝「取り消す方法は ありません」は もう 嘘。
         「この月の確定を取り消す」を 足したので、★確認の 文も それに 合わせた★。
         ここで 見るのは ★取り消しの 道が 在る事を 先に 言っている★事。 */
      ok(/取り消/.test(ov.textContent), '★取り消しについて 何も 言っていない');
      ok(!/取り消す方法はありません/.test(ov.textContent), '★古い（嘘の）文が 出ている');
      /* ★前は「個人ごとに『確認済』を外せるが 公開は 消えない」と 断っていた。
         ★今は 月ごと まるごと 下げられる★ので、断るべきは そちら＝
         「あとから この月の確定を取り消せる」事を 言っているか を 見る。 */
      ok(/この月の確定を取り消す/.test(ov.textContent), '★あとから 取り消せる事を 言っていない');
      eq(/★/.test(ov.textContent), false, '画面に「★」が出ている');
      [...ov.querySelectorAll('button')].find(x => /キャンセル/.test(x.textContent)).click();
      await tick();
      eq(Object.keys(A.state.confirmed[A.state.month] || {}).length, 0, '★キャンセルしたのに確定された');
      eq(published, 0, '★キャンセルしたのに公開された');
    } finally { if (win.Store && keepPub) win.Store.publishMeisai = keepPub; }
  });
});

await TA('★① OKなら確定される（機能は止めていない）', async () => {
  const A = win.__PAYSLIP_TEST;
  const a = mkEmp('甲', 'ehime');
  const keepPub = win.Store && win.Store.publishMeisai;
  await withRosterA([a], {}, async () => {
    if (win.Store) win.Store.publishMeisai = () => Promise.resolve();
    try {
      win.document.querySelector('[data-scr="scr-input"]').click();
      win.document.querySelector('[data-confirm-month]').click();
      const ov = win.document.querySelector('.ui-modal-ov');
      [...ov.querySelectorAll('button')].find(x => x.textContent.trim() === 'OK').click();
      await tick();
      eq(!!(A.state.confirmed[A.state.month] || {})[a.id], true, 'OKなのに確定されていない');
    } finally { if (win.Store && keepPub) win.Store.publishMeisai = keepPub; }
  });
});

T('★確定ボタンの行がスマホ幅で崩れない（説明が縦帯にならない）', () => {
  const a = mkEmp('甲', 'ehime');
  withRoster([a], {}, () => {
    win.document.querySelector('[data-scr="scr-input"]').click();
    const row = win.document.querySelector('[data-confirm-month]').parentNode;
    ok(/flex-wrap\s*:\s*wrap/.test(row.getAttribute('style') || ''), '★折り返さない指定のまま（幅390で1文字ずつの縦帯になる）');
    const note = [...row.children].pop();
    ok(/flex\s*:\s*1 0 100%/.test(note.getAttribute('style') || ''), '★説明文が行いっぱいに置かれていない');
  });
});

T('★② 未確定の月では「Web明細で公開」が押せない＋理由がボタンの中', () => {
  const a = mkEmp('甲', 'ehime'), b = mkEmp('乙', 'ehime');
  withRoster([a, b], {}, () => {
    win.document.querySelector('[data-scr="scr-print"]').click();
    const wp = win.document.getElementById('b-webpub');
    ok(wp, '公開ボタンが無い');
    eq(wp.disabled, true, '★1人も確認していないのに押せてしまう');
    ok(/先に今月を確定/.test(wp.textContent), '★理由がボタンの中に無い: ' + wp.textContent);
    /* ★理由を足すとボタンが長くなり、幅390で行から横にはみ出した（実測）。
       button-wrap の検査は index.html の【静的な文字】しか見ないので、
       実行時に付け替えるこの文は見えない＝この行がその穴を塞ぐ。
       収まらない時は折り返す指定にした（横に隠れて押せない物を作らない）。 */
    const css = fs.readFileSync(path.join(ROOT, 'css/app.css'), 'utf8');
    ok(/\.btn-row\{[^}]*flex-wrap:\s*wrap/.test(css), '★ボタン行が折り返さない指定に戻っている（長い文が横に隠れる）');
  });
});

T('★② 全員 確認済みなら押せる（誤って止めない）', () => {
  const a = mkEmp('甲', 'ehime'), b = mkEmp('乙', 'ehime');
  const A = win.__PAYSLIP_TEST;
  withRoster([a, b], { [A.state.month]: { [a.id]: true, [b.id]: true } }, () => {
    win.document.querySelector('[data-scr="scr-print"]').click();
    const wp = win.document.getElementById('b-webpub');
    eq(wp.disabled, false, '★確定済みなのに押せない');
    eq(wp.textContent.trim(), 'Web明細で公開', 'ボタンの文: ' + wp.textContent);
  });
});

/* ★実UIで踏んだ食い違い（2026-08-10・テスト線 2026-07）★
   入力画面は「下書き」なのに「確認 2/2名 ✓ 全員確認済」と出る（前月と手取りが同じ人は
   自動で確認済み扱いだから）。その月の公開ボタンが「2名が未確認」と言っていた＝
   ★同じアプリの中で言う事が食い違う★。可否も理由も monthFixedInfo() 1か所に寄せて直した。
   この検査は「自動で確認済み扱い」の状態を作って、両方の画面の言い分を突き合わせる。 */
T('★② 前月と同じで自動確認済みの月＝「全員確認済」と「未確認」を同時に言わない', () => {
  const a = mkEmp('甲', 'ehime'), b = mkEmp('乙', 'ehime');
  const A = win.__PAYSLIP_TEST, st = A.state;
  const keepPrev = st._prev;
  try {
    withRoster([a, b], {}, () => {
      st._prev = { [a.id]: A.compute(a).net, [b.id]: A.compute(b).net }; // 前月と変動なし=自動済扱い
      win.document.querySelector('[data-scr="scr-input"]').click();
      const inTxt = win.document.getElementById('scr-input').textContent;
      ok(/全員確認済/.test(inTxt), '前提が作れていない（自動で確認済み扱いになっていない）');
      ok(/下書き/.test(inTxt), '前提が作れていない（人が確定を押していないのに確定済みになっている）');

      win.document.querySelector('[data-scr="scr-print"]').click();
      const wp = win.document.getElementById('b-webpub');
      eq(wp.disabled, true, '★人が確定を押していない月なのに公開できてしまう');
      eq(/名が未確認/.test(wp.textContent), false,
        '★入力画面が「全員確認済」と言っている月に「◯名が未確認」と出ている: ' + wp.textContent);
      ok(/先に今月を確定/.test(wp.textContent), '★何をすれば押せるのかが書いていない: ' + wp.textContent);
    });
  } finally { st._prev = keepPrev; }
});

/* 在籍0名の月＝公開する物が無い。前は素通りで押せた（押しても何も起きない黙ったボタン）。 */
T('★② その月に誰も在籍していないなら押せない＋理由がボタンの中', () => {
  withRoster([], {}, () => {
    win.document.querySelector('[data-scr="scr-print"]').click();
    const wp = win.document.getElementById('b-webpub');
    eq(wp.disabled, true, '★対象者が0名なのに押せてしまう');
    ok(/対象者なし/.test(wp.textContent), '★理由がボタンの中に無い: ' + wp.textContent);
  });
});

/* ★指示役の環境が「印刷の所を押したら固まった」件の切り分け（2026-08-10・実UIで再現した）★
   （★2026-11-06★ この「保険の道」（部品が無い時の print）は 抜いた＝今は 止めて字で言う。kyuyo/tests/print-nigenai.mjs が見張る）
   実測: 下絵(iframe)が0枚のときに「印刷 / PDF保存」を押すと、保険の道に落ちて
   iframe.contentWindow.print() ＝★白紙のままブラウザの印刷ダイアログが開く★。
   ダイアログは画面を全部ふさぐので「固まった」ようにしか見えない。
   （下絵が2枚あるときは jsPDF の道を通り 46ms で返って blob を別窓で開く＝固まらない。これも実測）
   だから★0枚なら押させない★。「押せない見た目」と「押しても進まないこと」の両方を見る。 */
T('★印刷: 刷る物が0枚なら「印刷 / PDF保存」は押せない＋理由がボタンの中', () => {
  const A = win.__PAYSLIP_TEST;
  const a = mkEmp('甲', 'ehime');
  withRoster([a], {}, () => {
    win.document.querySelector('[data-scr="scr-print"]').click();
    A.updatePrintBtn();                       // 下絵は jsdom では入らない＝0枚の状態
    const b = win.document.getElementById('b-print');
    ok(b, '印刷ボタンが無い');
    eq(b.disabled, true, '★0枚なのに押せてしまう（押すと白紙の印刷ダイアログが開く）');
    ok(/（.+）/.test(b.textContent), '★理由がボタンの中に無い: ' + b.textContent);
  });
});

T('★印刷: 0枚の理由は状況で言い分ける（対象者なし／日別の入力がありません／刷る物がありません）', () => {
  const A = win.__PAYSLIP_TEST, st = A.state;
  const a = mkEmp('甲', 'ehime');
  const keepCompany = st.company;
  try {
    withRoster([], {}, () => {
      eq(A.printGate(0).short, '対象者なし', '★在籍0名の月に別の理由が出ている');
      eq(A.printGate(0).enabled, false, '★在籍0名なのに押せる');
    });
    withRoster([a], {}, () => {
      st.company = Object.assign({}, keepCompany, { payCycle: 'monthly', shimeMethod: 'monthly' });
      eq(A.printGate(0).short, '刷る物がありません', '普通の月の理由: ' + A.printGate(0).short);
      // ★テスト線で実際に踏んだ形＝10日締め(期間分割)なのに日別の入力が無い
      st.company = Object.assign({}, keepCompany, { payCycle: 'monthly', shimeMethod: 'ten' });
      eq(A.printGate(0).short, '日別の入力がありません', '★期間分割の月に「何を入れれば出るか」が出ていない: ' + A.printGate(0).short);
      st.company = Object.assign({}, keepCompany, { payCycle: 'daily', shimeMethod: 'monthly' });
      eq(A.printGate(0).short, '日別の入力がありません', '日払いの理由: ' + A.printGate(0).short);
    });
  } finally { st.company = keepCompany; }
});

T('★印刷: 1枚でもあれば押せる（誤って止めない）', () => {
  const A = win.__PAYSLIP_TEST;
  const g = A.printGate(2);
  eq(g.enabled, true, '★刷る物があるのに押せない');
  eq(g.short, '', '押せる時に理由を出している: ' + g.short);
});

await TA('★★印刷: 0枚で押しても【印刷ダイアログを開かない】（押せない見た目が壊れても最後で止める）★★', async () => {
  const a = mkEmp('甲', 'ehime');
  await withRosterA([a], {}, async () => {
    win.document.querySelector('[data-scr="scr-print"]').click();
    const f = win.document.getElementById('frame');
    let printed = 0;
    const keepPrint = win.print;
    win.print = () => { printed++; };
    try { if (f && f.contentWindow) f.contentWindow.print = () => { printed++; }; } catch (_) {}
    try {
      const b = win.document.getElementById('b-print');
      b.disabled = false;                      // ★見た目の歯止めを壊してから押す
      b.click();
      await tick();
      eq(printed, 0, '★白紙のまま印刷ダイアログを開いた（＝固まる道に入った）');
      const ov = win.document.querySelector('.ui-modal-ov');
      ok(ov && /刷る物がまだありません/.test(ov.textContent), '★黙って何も起きない（理由が出ていない）');
      [...ov.querySelectorAll('button')].pop().click();
    } finally { win.print = keepPrint; }
  });
});

await TA('★② 押せる時も 公開の前に確認が出る（取り消せないので）', async () => {
  const a = mkEmp('甲', 'ehime');
  const A = win.__PAYSLIP_TEST;
  const keepPub = win.Store && win.Store.publishMeisai;
  let published = 0;
  await withRosterA([a], { [A.state.month]: { [a.id]: true } }, async () => {
    if (win.Store) win.Store.publishMeisai = () => { published++; return Promise.resolve(); };
    try {
      win.document.querySelector('[data-scr="scr-print"]').click();
      win.document.getElementById('b-webpub').click();
      const ov = win.document.querySelector('.ui-modal-ov');
      ok(ov, '★確認なしで公開された');
      ok(/取り消/.test(ov.textContent), '取り消しについて 何も 言っていない');
      ok(!/取り消す方法はありません/.test(ov.textContent), '★古い（嘘の）文が 出ている');
      [...ov.querySelectorAll('button')].find(x => /キャンセル/.test(x.textContent)).click();
      await tick();
      eq(published, 0, '★キャンセルしたのに公開された');
    } finally { if (win.Store && keepPub) win.Store.publishMeisai = keepPub; }
  });
});

/* ══ 月額変更届の 電子申請 CSV の ★配線★（2026-09-04）════════════════════
   ★lib が 緑でも、画面から 渡っていなければ 1バイトも 出ない★
   ⇒★app.js の 中身を 実際に 動かして★ 確かめる（ソースを 読むだけの 試験に しない）。 */
T('★月額変更届の CSV が 画面から 本当に 作れる（配線）', () => {
  const A = win.__PAYSLIP_TEST, TD = win.TodokedeCsv;
  ok(A && A.gekkakuRows && A.gekkakuCsvInput && A.gekkakuCsvBox, '★試験の 口が 無い★');
  ok(TD && TD.gekkakuRow, '★TodokedeCsv が 読めていない★');
  const st = A.state;
  const keep = { c: st.company, e: st.employees, m: st.month };
  try {
    st.company = Object.assign({}, st.company, {
      name: '株式会社テスト', pref: 'tokyo', seiriKigou: '01-ｹｲﾄ', jigyoshoNo: '12345',
      zip: '100-0001', addr: '東京都千代田区1-1', nushi: '試験　太郎', tel: '03-1234-5678', baitaiTsuban: 0
    });
    st.month = '2026-07';
    const hito = (id, name, kana, stype) => ({
      id: id, name: name, kana: kana, birthYmd: '1985-05-05', hokenshaNo: String(id),
      shortTimeType: stype || '', zenzenKaiteiYmd: '2025-09-01', joinYmd: '2015-04-01',
      shaho: { henkoYm: '2026-04', fixedChanged: true, prevHyojun: 260000 }
    });
    /* 1＝20日（出せる）／2＝16日（★3か月とも 17日以上でない＝出せない★） */
    st.employees = [hito(1, '年金　太郎', 'ﾈﾝｷﾝ ﾀﾛｳ'), hito(2, '年金　次郎', 'ﾈﾝｷﾝ ｼﾞﾛｳ')];
    const recs = [];
    [1, 2].forEach((id) => ['2026-04', '2026-05', '2026-06'].forEach((ym, i) => {
      recs.push({ employee_id: id, ym: ym, data: { kind: 'monthly',
        paymentDays: id === 1 ? 20 : 16, shikyuTotal: 300000 + i * 10000, genbutsuTotal: 0 } });
    }));
    const rows = A.gekkakuRows(recs, st.employees);
    eq(rows.length, 2, '★対象者が 拾えていない★');

    /* ★渡す物が 揃っているか（渡し忘れが 一番 怖い）★ */
    const inp = A.gekkakuCsvInput(rows[0]);
    eq(inp.henkoYm, '2026-04', '変動月');
    eq(inp.zenzen.kaiteiYmd, '2025-09-01', '★従前の 改定月を 渡していない★');
    eq(inp.jimusho.todofuken, '21', '★都道府県コード（東京＝21）を 渡していない★');
    eq(inp.months.length, 3, '3か月');
    eq(inp.months[0].days, 20, '日数');
    ok('genbutsu' in inp.months[0], '★現物を 渡していない★');

    /* ★出せる／出せないの 振り分け★ */
    eq(TD.dasuKaGekkaku(A.gekkakuCsvInput(rows[0])), true, '★20日の人を 外している★');
    eq(TD.dasuKaGekkaku(A.gekkakuCsvInput(rows[1])), false, '★16日の人を 入れている★');

    /* ★画面の 箱＝ボタンの 札と 警告が 実物と 合う★ */
    const html = A.gekkakuCsvBox(rows);
    ok(/id="b-gekkaku-csv"/.test(html), '★ボタンが 出ていない★');
    ok(/1人・SHFD0006\.CSV/.test(html), '★札が 実際に 出せる 人数（1人）に なっていない★ … ' + (/CSVを作る（[^<]*）/.exec(html) || [])[0]);
    ok(/年金　次郎/.test(html) && /支払基礎日数が 17〜\d+日の 外/.test(html), '★出せない人の 名前と 理由を 出していない★');

    /* ★本当に 作れるか（1バイトも 出ないのが 一番 多い 失敗）★ */
    const deru = rows.filter((x) => TD.dasuKaGekkaku(A.gekkakuCsvInput(x)));
    const f = TD.gekkakuCsv({ jimusho: A.gekkakuCsvInput(deru[0]).jimusho,
      baitai: { tsuban: '001', ymd: '2026-07-01' },
      rows: deru.map((x) => TD.gekkakuRow(A.gekkakuCsvInput(x))) });
    ok(f.bytes.length > 0, '★0バイト★');
    eq(f.name, 'SHFD0006.CSV', 'ファイル名');
    const lines = f.text.split(TD.CRLF).filter((x) => x.length);
    const data = lines[lines.length - 1].split(',');
    eq(data.length, 49, '★項目数★');
    eq(data[0], '2221700', '★様式コード★');
    eq(data[9] + '/' + data[10] + '/' + data[11], '9/08/07', '★改定年月（令和8年7月）★');
    eq(data[36], '0930000', '★総計（30万+31万+32万）★');
    eq(data[37], '0310000', '★平均額（93万÷3）★');
    console.log('     実物 … ' + f.bytes.length + 'バイト／' + lines.length + '行／49項目／総計 ' + data[36] + '／平均 ' + data[37]);
  } finally { st.company = keep.c; st.employees = keep.e; st.month = keep.m; }
});

/* ══ 算定基礎届の 配線（2026-09-04）════════════════════════════════════
   ★月変の 配線を 壊すと 赤に なったのに、算定を 同じ様に 壊しても 緑のままだった★
   ＝★算定の 配線を 実際に 動かして 見ている 試験が 無かった★（見張りが ソースを 読むだけ だった）。 */
T('★算定基礎届の CSV が 画面から 本当に 作れる（配線）', () => {
  const A = win.__PAYSLIP_TEST, TD = win.TodokedeCsv;
  ok(A && A.santeiRows && A.santeiCsvInput, '★試験の 口が 無い★');
  const st = A.state;
  const keep = { c: st.company, e: st.employees, m: st.month };
  try {
    st.company = Object.assign({}, st.company, {
      name: '株式会社テスト', pref: 'tokyo', seiriKigou: '01-ｹｲﾄ', jigyoshoNo: '12345',
      zip: '100-0001', addr: '東京都千代田区1-1', nushi: '試験　太郎', tel: '03-1234-5678', baitaiTsuban: 0
    });
    st.month = '2026-07';
    const hito = (id, name, kana, stype, umare) => ({
      id: id, name: name, kana: kana, birthYmd: umare || '1985-05-05', hokenshaNo: String(id),
      shortTimeType: stype || '', zenzenKaiteiYmd: '2025-09-01', joinYmd: '2015-04-01', shaho: {}
    });
    st.employees = [hito(1, '年金　太郎', 'ﾈﾝｷﾝ ﾀﾛｳ'), hito(2, '年金　花子', 'ﾈﾝｷﾝ ﾊﾅｺ', 'part')];
    const recs = [];
    [1, 2].forEach((id) => ['2026-04', '2026-05', '2026-06'].forEach((ym, i) => {
      recs.push({ employee_id: id, ym: ym, data: { kind: 'monthly',
        paymentDays: id === 1 ? (i === 1 ? 16 : 17 + i) : 16,
        shikyuTotal: id === 1 ? [300000, 200000, 310000][i] : 100000, genbutsuTotal: 0 } });
    }));
    const rows = A.santeiRows(recs, 2026, st.employees);
    eq(rows.length, 2, '★対象者が 拾えていない★');

    const inp = A.santeiCsvInput(rows[0], 2026);
    eq(inp.jimusho.todofuken, '21', '★都道府県コード（東京＝21）を 渡していない★');
    ok(inp.rule && inp.rule.primary === 17, '★日数の 線（santeiRule）を 渡していない★');
    ok(inp.bikou && 'over70' in inp.bikou, '★備考を 渡していない★');

    /* ★一般＝17/16/18 ⇒ 対象は 4月と6月だけ（★5月の 20万を 足さない★） */
    const r1 = TD.santeiRow(inp);
    eq(r1[36], '0610000', '★総計★（61万 のはず／81万なら 3か月 全部を 足している）');
    eq(r1[37], '0305000', '★平均額★（61万÷2）');

    /* ★パート＝16日×3 ⇒ 15日の 特例で 出せる＋★備考欄項目7（パート）に 1★ */
    const inp2 = A.santeiCsvInput(rows[1], 2026);
    ok(inp2.rule.fallback === 15, '★パートの 15日を 渡していない★');
    eq(TD.dasuKa(inp2), true, '★パートを 外している★');
    eq(TD.santeiRow(inp2)[49], '1', '★備考欄項目7（パート）に 印が 付いていない★');
    console.log('     算定 … 総計 ' + r1[36] + '／平均 ' + r1[37] + '／パートの印 ' + TD.santeiRow(inp2)[49]);
  } finally { st.company = keep.c; st.employees = keep.e; st.month = keep.m; }
});

/* ══ 労働保険料の 端数（2026-09-04 一次情報で 見つけた）════════════════════
   ★厚生労働省「令和８年度 労働保険年度更新申告書の書き方（継続事業用）」Ｑ３ 原文★
     「保険料（一般拠出金）の計算をしたら小数点以下が発生しました。切り捨てですか、切り上げですか？
       Ａ．★切り捨て★になります。
       　なお、労災保険と雇用保険の算定基礎額が★同額の場合★は、
       　★別々に計算して切り捨てるのではなく、両保険の算定基礎額を両保険の料率の合計に乗じ、
       　　その後切り捨てて★ください。（記入例４（P.27）をご参照ください。）」
   ★うちは 別々に 切り捨てて 足していた★＝実測で ★1円 ずれる★
     算定基礎額 1,233,400 → 千円未満切捨 1,233,000／労災 2.5‰・雇用 15.5‰
       別々に 切り捨て … 3,082＋19,111＝★22,193★
       合計率に 乗じてから … 1,233,000×18.0‰＝★22,194★
   ★申告書に 書く 数字が 1円 違う★＝差額の やりとりに なる。 */
T('★労働保険料＝算定基礎額が 同額なら 合計率に 乗じてから 切り捨てる（厚労省 Q3）', () => {
  const A = win.__PAYSLIP_TEST;
  ok(A && A.roudouGokei, '★roudouGokei が 無い★＝合計の 出し方が 1か所に なっていない');
  /* ★同額の 組★＝合計率に 乗じてから 1回 切り捨て */
  const r1 = A.roudouGokei(1233400, 1233400, 2.5 / 1000, 15.5 / 1000);
  eq(r1.gokei, 22194, '★同額なのに 別々に 切り捨てている★');
  eq(r1.awaseta, true, '★合わせて 計算した 印が 立っていない★');
  /* ★違う額の 組★＝別々に 切り捨てる（原文の「同額の場合」に 当たらない） */
  const r2 = A.roudouGokei(1233400, 1000400, 2.5 / 1000, 15.5 / 1000);
  eq(r2.awaseta, false, '★違う額なのに 合わせている★');
  eq(r2.gokei, Math.floor(1233000 * 2.5 / 1000) + Math.floor(1000000 * 15.5 / 1000), '★別々の 足し算が 合わない★');
  /* ★率が 分からない時は 数字を 作らない★ */
  eq(A.roudouGokei(1233400, 1233400, null, 15.5 / 1000).gokei, null, '★労災率が 無いのに 合計を 出している★');
  eq(A.roudouGokei(1233400, 1233400, 2.5 / 1000, null).gokei, null, '★雇用率が 無いのに 合計を 出している★');
  console.log('     労働保険料 … 同額 ' + r1.gokei + '円（合わせた）／違う額 ' + r2.gokei + '円（別々）');
});

T('★画面（集計表）が その合計を 使っている（2か所で 別々に 計算しない）', () => {
  const A = win.__PAYSLIP_TEST;
  const st = A.state;
  const keep = { c: st.company, e: st.employees, m: st.month };
  try {
    st.company = Object.assign({}, st.company, { name: '株式会社テスト', gyoshu: 'ippan', rousaiRate: 2.5 });
    st.month = '2026-07';
    st.employees = [];
    const sum = A.roudouSummary([], A.roudouFYof(), []);
    ok('gokeiRyo' in sum, '★集計に 合計（gokeiRyo）が 無い★＝申告書に 書く 数字が 出ていない');
    ok('awaseta' in sum, '★合わせて 計算したかどうかが 出ていない★');
  } finally { st.company = keep.c; st.employees = keep.e; st.month = keep.m; }
});

/* ══ 労災保険率＝手入力を やめる（2026-09-04）════════════════════════════
   ★2026-09-04 まで 労災率は 会社が ‰ を 手で 打ち込む だけ★＝★間違えても 誰も 気づけない★。
   （app.js の 古い 注記にも「労災率…部品も 一次情報も 無い」と 書いてあった＝★もう 嘘★）
   ★出どころが 見つかった★＝労働保険の保険料の徴収等に関する法律施行規則 別表第１（e-Gov 法令検索）
     ⇒ kyuyo/lib/rousai-ritsu.js（★53業種★）／法令との 突き合わせは 週1（check-rousai-ritsu.mjs）
   ★ここでは「画面が その表から 率を 出しているか」を 実際に 動かして 見る★ */
T('★労災保険率＝業種を 選べば 率が 出る（手で 打たせない）', () => {
  const A = win.__PAYSLIP_TEST, RR = win.RousaiRitsu;
  ok(RR && RR.COUNT === 53, '★労災保険率表（53業種）が 読めていない★');
  ok(A && A.rousaiPermilOf, '★rousaiPermilOf が 無い★＝率の 出どころが 1か所に なっていない');
  eq(A.rousaiPermilOf({ rousaiShurui: '林業' }), 52, '★選んだ 業種から 率が 出ない★');
  eq(A.rousaiPermilOf({ rousaiShurui: 'その他の各種事業' }), 3, '★その他の各種事業★');
  eq(A.rousaiPermilOf({ rousaiShurui: '船舶所有者の事業' }), 42, '★船舶所有者（別表に 無い・第十六条 本文）★');
  /* ★一覧に 無い時だけ 手入力★（2か所から 別々に 決めない） */
  eq(A.rousaiPermilOf({ rousaiShurui: '', rousaiRate: '2.5' }), 2.5, '★一覧に 無い時の 手入力が 効かない★');
  /* ★選んだら 手入力より 業種が 勝つ★（同じ物を 2か所で 決めない） */
  eq(A.rousaiPermilOf({ rousaiShurui: '林業', rousaiRate: '99' }), 52, '★手入力が 業種を 上書きしている★');
  /* ★どちらも 無ければ 0では なく null★ */
  eq(A.rousaiPermilOf({}), null, '★何も 無いのに 数字を 出している★');
  console.log('     労災率 … 林業 ' + A.rousaiPermilOf({ rousaiShurui: '林業' }) + '‰／表 ' + RR.COUNT + '業種');
});

T('★画面に 業種を 選ぶ所が 出ている（打ち込ませない）', () => {
  const A = win.__PAYSLIP_TEST;
  const st = A.state;
  const keep = { c: st.company, e: st.employees, m: st.month };
  try {
    st.company = Object.assign({}, st.company, { name: '株式会社テスト', gyoshu: 'ippan', rousaiShurui: '林業' });
    st.month = '2026-07';
    /* ★材料が 無いと 表ごと 出ない★（2026-09-04＝空で 測って 空振りした） */
    st.employees = [{ id: 1, name: '年金　太郎', kana: 'ﾈﾝｷﾝ ﾀﾛｳ', birthYmd: '1985-05-05', payType: '月給' }];
    const fy = A.roudouFYof();
    const recs = [];
    for (let m = 0; m < 12; m++) {
      const mm = 4 + m, yy = fy + (mm > 12 ? 1 : 0), m2 = mm > 12 ? mm - 12 : mm;
      recs.push({ employee_id: 1, ym: yy + '-' + ('0' + m2).slice(-2), data: { kind: 'monthly', shikyuTotal: 300000 } });
    }
    const sum = A.roudouSummary(recs, fy, st.employees);
    ok(sum.rousaiWageTotal === 3600000, '★賃金計が ' + sum.rousaiWageTotal + '★（360万 のはず）');
    ok(sum.rousaiPermil === 52, '★選んだ 林業（52‰）が 効いていない★ … ' + sum.rousaiPermil);
    const html = A.roudouHTML(sum, fy);
    ok(/data-rousai-shurui/.test(html), '★業種を 選ぶ所が 無い★');
    ok(/その他の各種事業/.test(html), '★一覧の 中身が 出ていない★');
    ok(/林業/.test(html), '★選んだ 業種が 出ていない★');
  } finally { st.company = keep.c; st.employees = keep.e; st.month = keep.m; }
});

/* ══ 申告書に 書く 数字が 画面から 出るか（2026-09-04）══════════════════
   ★lib が 緑でも、画面が 呼んでいなければ 1つも 出ない★ */
T('★申告書の 数字（一般拠出金・概算・延納・期別）が 集計から 出る', () => {
  const A = win.__PAYSLIP_TEST;
  const st = A.state;
  const keep = { c: st.company, e: st.employees, m: st.month };
  try {
    st.company = Object.assign({}, st.company, { name: '株式会社テスト', gyoshu: 'ippan', rousaiShurui: '林業' });
    st.month = '2026-03';   /* ★fy2025＝概算（fy+1＝2026）の 率が 在る 年★（2026-11-06＝概算は fy+1 の 率・fy2026 だと 2027 が 未収録で 概算が 出ない） */
    st.employees = [{ id: 1, name: '年金　太郎', kana: 'ﾈﾝｷﾝ ﾀﾛｳ', birthYmd: '1985-05-05', payType: '月給' }];
    const fy = A.roudouFYof();
    const recs = [];
    for (let m = 0; m < 12; m++) {
      const mm = 4 + m, yy = fy + (mm > 12 ? 1 : 0), m2 = mm > 12 ? mm - 12 : mm;
      /* ★わざと 3で 割り切れない 額に する★（端数を 1期に 寄せる所を 配線でも 捕まえる為） */
      recs.push({ employee_id: 1, ym: yy + '-' + ('0' + m2).slice(-2), data: { kind: 'monthly', shikyuTotal: m === 11 ? 998000 : 1000000 } });
    }
    const sum = A.roudouSummary(recs, fy, st.employees);
    eq(sum.rousaiWageTotal, 11998000, '賃金計');
    ok(sum.ippan, '★一般拠出金が 出ていない★');
    eq(sum.ippan.gaku, 239, '★一般拠出金（11,998,000×0.02/1000＝239.96→239）★');
    eq(sum.ippan.gaisanNashi, true, '★概算払いは 無い★');
    eq(sum.awaseta, true, '★算定基礎額が 同額なのに 合わせていない★');
    ok(sum.gokeiRyo > 600000, '★確定保険料が 小さすぎる★ … ' + sum.gokeiRyo);
    eq(sum.gokeiRyo, 797867, '★確定＝11,998,000×(林業52‰＋令和7 雇用14.5‰)★');
    eq(sum.gaisan && sum.gaisan.gaku, 785869, '★概算＝11,998,000×(林業52‰＋令和8 雇用13.5‰)＝fy+1 の 率★');
    ok(sum.gaisan.gaku !== sum.gokeiRyo, '★概算が 確定と 同じ 額（確定の 率で 出している）★');
    ok(sum.enno && sum.enno.ok === true, '★延納できるはずが できない★ … ' + (sum.enno && sum.enno.riyu));
    ok(sum.kibetsu && sum.kibetsu.ki.length === 3, '★3期に 分けていない★');
    eq(sum.kibetsu.ki[0] + sum.kibetsu.ki[1] + sum.kibetsu.ki[2], sum.gaisan.gaku, '★分けた 合計が 元と 違う★');
    ok(sum.kibetsu.amari > 0, '★端数が 出ない 材料で 測っている★（寄せ先を 確かめられない）');
    eq(sum.kibetsu.ki[0] - sum.kibetsu.ki[1], sum.kibetsu.amari, '★端数を 第1期に 合算していない★');
    eq(sum.kibetsu.ki[1], sum.kibetsu.ki[2], '★2期と 3期は 同じ★');
    const moji = JSON.stringify(A.roudouAoa(sum, fy));
    ok(/一般拠出金/.test(moji), '★Excel に 一般拠出金が 無い★');
    /* ★未測定は 画面にも 出す★（2026-09-04 指示役）
       ＝★Excel を 開かない 人には 伝わらない★／紙を 見る人と 画面を 見る人は 別 */
    const gamen = A.roudouHTML(sum, fy);
    ok(/一般拠出金/.test(gamen), '★画面に 一般拠出金が 出ていない★');
    ok(/確かめられていません|未測定/.test(gamen),
      '★画面に「まだ 原文で 確かめられていない」と 書いていない★＝Excelだけでは 伝わらない');
    ok(/概算保険料/.test(moji), '★Excel に 概算保険料が 無い★');
    ok(/第1期/.test(moji), '★Excel に 期別が 無い★');
    ok(/端数計算に関する法律/.test(moji), '★端数の 出どころを 書いていない★');
    console.log('     申告書 … 確定 ' + sum.gokeiRyo + '円／一般拠出金 ' + sum.ippan.gaku
      + '円／概算 ' + sum.gaisan.gaku + '円／期別 ' + sum.kibetsu.ki.join('・'));
  } finally { st.company = keep.c; st.employees = keep.e; st.month = keep.m; }
});

/* ══ 精算（充当・還付）＝前年度に 納めた 概算を 聞いて 出す（2026-09-04）══════
   ★計算は 出来ていたのに「額を 聞く所」が 無くて 出せなかった★＝聞く所を 作った。
   ★[[feedback_ask_dont_fill_all_apps]]★＝聞いてあげる（埋めさせない）。 */
T('★精算＝前年度に 納めた 概算を 入れると 不足／充当が 出る', () => {
  const A = win.__PAYSLIP_TEST;
  const st = A.state;
  const keep = { c: st.company, e: st.employees, m: st.month };
  try {
    st.company = Object.assign({}, st.company, { name: '株式会社テスト', gyoshu: 'ippan', rousaiShurui: '林業', zennendoGaisan: '700000' });
    st.month = '2026-07';
    st.employees = [{ id: 1, name: '年金　太郎', kana: 'ﾈﾝｷﾝ ﾀﾛｳ', birthYmd: '1985-05-05', payType: '月給' }];
    const fy = A.roudouFYof();
    const recs = [];
    for (let m = 0; m < 12; m++) {
      const mm = 4 + m, yy = fy + (mm > 12 ? 1 : 0), m2 = mm > 12 ? mm - 12 : mm;
      recs.push({ employee_id: 1, ym: yy + '-' + ('0' + m2).slice(-2), data: { kind: 'monthly', shikyuTotal: m === 11 ? 998000 : 1000000 } });
    }
    const sum = A.roudouSummary(recs, fy, st.employees);
    ok(sum.seisan && sum.seisan.measured, '★精算が 出ていない★');
    eq(sum.seisan.kubun, 'fusoku', '★確定 785,869 ＞ 概算 700,000＝不足★');
    eq(sum.seisan.gaku, 85869, '★不足額★');
    /* ★多く 納めていた 組★ */
    st.company.zennendoGaisan = '900000';
    const s2 = A.roudouSummary(recs, fy, st.employees);
    eq(s2.seisan.kubun, 'amari', '★確定 785,869 ＜ 概算 900,000＝余り★');
    eq(s2.seisan.gaku, 114131, '★余りの 額★');
    /* ★入れていない時は 数字を 作らない★ */
    st.company.zennendoGaisan = '';
    eq(A.roudouSummary(recs, fy, st.employees).seisan.measured, false, '★入れていないのに 数字を 出している★');
    /* ★画面に 聞く所が 在る★ */
    st.company.zennendoGaisan = '700000';
    const html = A.roudouHTML(sum, fy);
    ok(/data-zennendo-gaisan/.test(html), '★前年度の 概算を 聞く所が 無い★');
    /* ★Excel に 出る★（★不足の 組★と ★多く 納めた 組★は 別の 文） */
    const m1 = JSON.stringify(A.roudouAoa(A.roudouSummary(recs, fy, st.employees), fy));
    ok(/不足/.test(m1), '★Excel に 精算（不足）が 無い★');
    ok(!/還付請求書/.test(m1), '★不足なのに 還付の 話を 出している★');
    st.company.zennendoGaisan = '900000';
    const m2 = JSON.stringify(A.roudouAoa(A.roudouSummary(recs, fy, st.employees), fy));
    ok(/多く 納めています/.test(m2), '★Excel に 精算（余り）が 無い★');
    ok(/還付請求書/.test(m2), '★還付は 申告書だけでは 戻らない事を 書いていない★');
    st.company.zennendoGaisan = '700000';
    console.log('     精算 … 不足 ' + sum.seisan.gaku + '円／多く 納めた時 ' + s2.seisan.gaku + '円');
  } finally { st.company = keep.c; st.employees = keep.e; st.month = keep.m; }
});

/* ══ 賞与支払届の CSV が 画面から 出るか（2026-09-05）══════════════════
   ★lib が 緑でも、画面が 呼んでいなければ 1バイトも 出ない★
   ★画面が 元から 持っていた 穴★
     bonusHarauRows … genbutsu:0 打ち込み／goukei:tsuka（★1,000円未満を 切り捨てていない★） */
T('★賞与支払届の CSV が 画面から 本当に 作れる（配線）', () => {
  const A = win.__PAYSLIP_TEST, TD = win.TodokedeCsv;
  ok(A && A.bonusHarauRows && A.shoyoCsvInput, '★試験の 口が 無い★（shoyoCsvInput）');
  const st = A.state;
  const keep = { c: st.company, e: st.employees, m: st.month, b: st.bonus };
  try {
    st.company = Object.assign({}, st.company, {
      name: '株式会社テスト', pref: 'tokyo', seiriKigou: '01-ｹｲﾄ', jigyoshoNo: '123',
      zip: '100-0000', addr: '東京都千代田区霞が関１－２－２', nushi: '試験　太郎',
      tel: '03-1234-5678', baitaiTsuban: 0
    });
    st.month = '2026-07';
    st.employees = [{ id: 1, name: '年金　太郎', kana: 'ﾈﾝｷﾝ ﾀﾛｳ', birthYmd: '1975-01-11',
      hokenshaNo: '1', payType: '月給', joinYmd: '2015-04-01' }];
    /* ★1,000円未満が 出る 額★＝切り捨てを 配線でも 捕まえる */
    st.bonus = { payYm: '2026-07', payDay: '2026-07-10', byEmp: { 1: { amount: '500500', addShikyu: [], addKojo: [] } } };
    const rows = A.bonusHarauRows();
    eq(rows.length, 1, '★対象者が 拾えていない★');
    const inp = A.shoyoCsvInput(rows[0]);
    eq(inp.harauYmd, '2026-07-10', '★払った 日を 渡していない★');
    eq(inp.jimusho.todofuken, '21', '★都道府県コード★');
    ok('genbutsu' in inp, '★現物を 渡していない★');
    ok(TD.dasuKaShoyo(inp) === true, '★出せる人を 外している★');
    const r = TD.shoyoRow(inp);
    eq(r[0], '2265700', '★様式コード★');
    eq(r.length, 21, '★項目数★');
    eq(r[11], '0500500', '★通貨は そのまま★');
    eq(r[13], '0500000', '★合計＝1,000円未満 切り捨て★（500,500 → 500,000）');
    const f = TD.shoyoCsv({ jimusho: inp.jimusho, baitai: { tsuban: '001', ymd: '2026-07-15' }, rows: [r] });
    ok(f.bytes.length > 0 && f.kensa.errors.length === 0, '★0バイト／検査で 落ちた★ … ' + JSON.stringify(f.kensa.errors));
    const html = A.bonusHarauHTML ? A.bonusHarauHTML(rows) : '';
    console.log('     賞与 … ' + f.bytes.length + 'バイト／通貨 ' + r[11] + '／合計 ' + r[13]);
  } finally { st.company = keep.c; st.employees = keep.e; st.month = keep.m; st.bonus = keep.b; }
});

/* ══ 何が 出せるかの 表（2026-09-05 指示役）══════════════════════════
   ★お客さんが「何が 出せるか」を 見て 分かる★／★出来ていない 物の ボタンは 出さない★
   ★一番 大事★＝★「出せる」を 手書きに しない★
     ＝実物（TodokedeCsv に 作る 関数が 在るか）から 出す
     ＝★手で 書くと 画面が 嘘に なる★（2026-09-04 の「◯つ」と 同じ 型） */
T('★何が出せるかの表＝「出せる」を実物から出している（手書きでない）', () => {
  const A = win.__PAYSLIP_TEST, TD = win.TodokedeCsv;
  ok(A && A.todokedeIchiran, '★todokedeIchiran が 無い★');
  const list = A.todokedeIchiran();
  ok(list.length >= 8, '★' + list.length + '件★（8件 以上 のはず）');
  /* ★出せる＝実物に 作る 関数が 在る★ */
  const dekiru = list.filter((x) => x.dekiru);
  /* ★2026-09-05 3件→4件★（資格取得届 2200700 を 足した）
     ★手書きの 数では ない★＝TodokedeCsv に 作る 関数が 在るかで 決まるので、
     lib に 足した その日に ★この行が 自分で 赤に なった★（3のはずが 4）。
     ⇒★表が 実物から 出ている 証拠★。数を 上げる時は 名前も 一緒に 確かめる。 */
  /* ★2026-09-05 4件→5件★（司さん「競合がやりよることはやれ」＝基礎年金番号を お預かりする と 決めた）
     ★戻す条件の とおりに なった★＝lib に soshitsuRow を 足した その日に
     ★この行が 自分で 赤に なった（4のはずが 5）★＝★手書きの 数では ない 証拠★。 */
  /* ★ 2026-09-08 5件→6件★（被扶養者(異動)届 2202700 を 足した）
     土台だけでは なく ★家族を 入れる 画面と 保管と 見張り★が 揃った日に 上げた。
     実ブラウザで SHFD0006.CSV を 落として 139項目を 数えている。 */
  eq(dekiru.length, 6, '★出せるのが ' + dekiru.length + '件★（算定・月変・賞与・資格取得・資格喪失・被扶養者 の 6件 のはず）');
  ok(dekiru.some((x) => /被扶養者/.test(x.nm)), '★被扶養者(異動)届が「出せます」に なっていない★');
  ok(dekiru.some((x) => x.nm === '資格喪失届'), '★資格喪失届が「出せます」に なっていない★');
  ok(dekiru.some((x) => x.nm === '資格取得届'), '★資格取得届が「出せます」に なっていない★');
  ok(!list.some((x) => x.nm === '資格取得届' && x.riyu), '★資格取得届に まだ「これから 作ります」が 付いている★');
  ok(dekiru.every((x) => typeof TD[x.tsukuru] === 'function'), '★出せると 書いてあるのに 作る 関数が 無い★');
  /* ★まだ＝①作る 関数が 無い か ②材料が まだ 揃っていない★（2026-09-08 足した）
     被扶養者(異動)届は ★土台(fuyoRow)を 先に 作った★が、★家族を 入れる 画面と 保管が まだ★＝
     アプリは 扶養の「人数」しか 持っていない。土台だけで「出せます」と 出すと
     ★押しても 空の紙が 出る＝出せない物の ボタンを 見せる★。
     ⇒ iru（いる材料）が 付いている 物は「まだ」で 正しい。 */
  const mada = list.filter((x) => !x.dekiru);
  ok(mada.every((x) => !x.tsukuru || typeof TD[x.tsukuru] !== 'function' || x.iru),
    '★出せるのに「まだ」と 書いている★');
  /* ★材料待ちの 物は 土台が 在る事も 確かめる★（iru を 言い訳に 使わせない） */
  const zairyoMachi = list.filter((x) => x.iru);
  ok(zairyoMachi.every((x) => typeof TD[x.tsukuru] === 'function'),
    '★材料待ちと 書いてあるのに 土台すら 無い★');
  /* ★「まだ」の 理由は 2つに 分かれる★ */
  /* ★uchi（うちが 作っていない）は 2026-09-08 に 0本に なった★
     ＝最後の 1本だった 被扶養者(異動)届が 出せるように なった。
     ★段そのものは 残す★（azukari と 同じ扱い）＝また 同じ形が 出た時に すぐ 使える。
     ★残る「まだ」は 全部 nenkin★（年金機構の 検査が 対応していない）。 */
  eq(mada.filter((x) => x.riyu === 'uchi').length, 0,
    '★うちが 作っていない 物が 残っている★（被扶養者届を 作ったので 0本のはず）');
  ok(mada.some((x) => x.riyu === 'nenkin'), '★年金機構の 検査が 対応していない 物が 無い★');
  /* ★3段目（azukari＝預かっていない 物が 要る）は 今 0本★
     ＝資格喪失届が 出せるように なったので 消えた（2026-09-05）。
     ★段そのものは 残す★＝また 同じ形が 出た時に すぐ 使える（画面の 出し分けも 残っている）。 */
  eq(mada.filter((x) => x.riyu === 'azukari').length, 0,
    '★預かっていない物が要る が 残っている★（基礎年金番号を 預かる と 決めたので 0本のはず）');
  /* ★お客さんの 言葉が 先・様式の 番号は 添えるだけ★ */
  ok(list.every((x) => x.itsu && x.itsu.length >= 3), '★「いつ 出すか」が 書いていない★');
  ok(list.every((x) => /^2[0-9]{6}$/.test(x.yoshiki)), '★様式コードが 無い★');
  console.log('     届出 ' + list.length + '件 … 出せる ' + dekiru.length + '／まだ ' + mada.length
    + '（うちが作っていない ' + mada.filter((x) => x.riyu === 'uchi').length
    + '／年金機構が対応していない ' + mada.filter((x) => x.riyu === 'nenkin').length
    + '／預かっていない物が要る ' + mada.filter((x) => x.riyu === 'azukari').length + '）');
});

T('★表が 画面に 出る（お客さんの 言葉で）', () => {
  const A = win.__PAYSLIP_TEST;
  ok(A.todokedeIchiranHTML, '★todokedeIchiranHTML が 無い★');
  const html = A.todokedeIchiranHTML();
  ok(/入社した/.test(html), '★お客さんの 言葉（入社した 時）が 無い★');
  ok(/算定基礎届/.test(html) && /賞与支払届/.test(html), '★届出の 名前が 無い★');
  ok(/年金機構/.test(html), '★年金機構の 検査が 対応していない 事を 書いていない★');
  ok(!/資格喪失届[\s\S]{0,120}(これから 作ります|基礎年金番号が 要ります)/.test(html),
    '★資格喪失届に 古い 理由が 残っている★（出せるように なったのに 待てと 読める）');
  ok(!/未対応|準備中|開発中/.test(html), '★出来ていない物の 言葉を 出している★');
});

T('★資格取得届に 要る 2つの 欄が 従業員マスタに 出ている（性別・住所カナ）', () => {
  const A = win.__PAYSLIP_TEST;
  const mae = A.state.employees;
  try {
    const e = A.defEmp('山田　太郎'); e.birthYmd = '1985-05-15';
    A.state.employees = [e];
    A.state.open = A.state.open || {}; A.state.open[e.id] = true;   /* 札を 開いた 姿 */
    A.state.open['D' + e.id] = true;              /* 「詳細設定」も 開いた 姿 */
    A.state.open['DS' + e.id + 'teate'] = true;   /* 中の「通勤・手当…」も 開いた 姿 */
    A.renderEmpMaster();
    const host = win.document.getElementById("emp-list");
    ok(host && host.innerHTML.length > 500, '★従業員マスタが 描けていない★');
    const f = Array.from(host.querySelectorAll('[data-f]')).map((x) => x.getAttribute('data-f'));
    ok(f.indexOf('seibetsu') >= 0, '★性別の 欄が 無い★（資格取得届の「種別」に 要る）');
    ok(f.indexOf('jushoKana') >= 0, '★住所（カナ）の 欄が 無い★（マイナンバーを 持たないので 要る）');
    ok(f.indexOf('zip') >= 0 && f.indexOf('address') >= 0, '★郵便番号・住所の 欄が 無い★');
    /* ★選ぶ物は 3つ（男性・女性・坑内員）＋「選んでください」★ */
    const sel = host.querySelector('[data-f="seibetsu"]');
    ok(sel && sel.tagName.toLowerCase() === 'select', '★性別が 選ぶ形に なっていない★');
    eq(sel.querySelectorAll('option').length, 4, '★性別の 選択肢の 数★');
  } finally { A.state.employees = mae; }
});

T('★資格喪失届＝画面の 配線（退職日の翌日・基礎年金番号が無い人は出さない）', () => {
  const A = win.__PAYSLIP_TEST, TD = win.TodokedeCsv;
  ok(A.soshitsuCsvInput && A.soshitsuCsvBox, '★画面の 口が 無い★');
  const mae = A.state.employees, maeC = A.state.company;
  try {
    const a = A.defEmp('山田　太郎');
    a.kana = 'ﾔﾏﾀﾞ ﾀﾛｳ'; a.birthYmd = '1985-05-15'; a.taishokuYmd = '2026-08-31';
    a.kisoNenkin = '1234-567890'; a.pref = 'ehime';
    const b2 = A.defEmp('佐藤　花子');                      /* ★基礎年金番号を 入れていない人★ */
    b2.kana = 'ｻﾄｳ ﾊﾅｺ'; b2.birthYmd = '1990-01-20'; b2.taishokuYmd = '2026-08-31'; b2.pref = 'ehime';
    A.state.employees = [a, b2];
    A.state.company = Object.assign(A.defCompany(), { pref: 'ehime', seiriKigou: '01-ｱｲ', jigyoshoNo: '12345',
      name: '株式会社テスト', addr: '東京都架空区見本台1-2-3', nushi: '健保　良一', zip: '790-0001', tel: '089-123-4567' });
    const rows = A.shikakuRows(A.state.employees).filter((x) => x.kind === '喪失');
    eq(rows.length, 2, '喪失の 行が 2件 でない');
    /* ★喪失日＝退職日の 翌日★（原文 項番14） */
    eq(rows[0].date, '2026-09-01', '★喪失日が 退職日の 翌日で ない★');
    const deru = rows.filter((x) => TD.dasuKaSoshitsu(A.soshitsuCsvInput(x)));
    eq(deru.length, 1, '★出せるのが ' + deru.length + '人★（基礎年金番号が 揃った 1人 のはず）');
    const kensa = win.TodokedeCheck.soshitsu(TD.soshitsuRow(A.soshitsuCsvInput(deru[0])), '2026-09-05');
    eq(kensa.length, 0, '出せる人なのに 赤が 出た: ' + JSON.stringify(kensa));
    const warn = rows.map((x) => TD.soshitsuWarn(A.soshitsuCsvInput(x)).join('／')).join('／');
    ok(/佐藤/.test(warn) && /基礎年金番号/.test(warn), '★入れていない人と 理由を 出していない★');
    ok(!/山田/.test(warn), '★出せる人まで 注意に 出している★');
    const html = A.soshitsuCsvBox(A.shikakuRows(A.state.employees));
    ok(/b-soshitsu-csv/.test(html), '★ボタンが 無い★');
    ok(html.indexOf('CSVを作る（1人・SHFD0006.CSV）') >= 0, '★人数が 出ていない★');
    ok(/健康保険組合/.test(html), '★健保組合には 出せない 但し書きが 無い★');
  } finally { A.state.employees = mae; A.state.company = maeC; }
});

T('★資格取得届＝画面の 配線（出せる人だけ CSVに 入れる・足りない人は 名前を 挙げる）', () => {
  const A = win.__PAYSLIP_TEST, TD = win.TodokedeCsv;
  ok(A.shutokuCsvInput && A.shutokuCsvBox, '★画面の 口が 無い★');
  const mae = A.state.employees, maeC = A.state.company;
  try {
    const a = A.defEmp('山田　太郎');
    a.kana = 'ﾔﾏﾀﾞ ﾀﾛｳ'; a.birthYmd = '1985-05-15'; a.joinYmd = '2026-04-01';
    a.seibetsu = 'male'; a.zip = '790-0001'; a.jushoKana = 'ｴﾋﾒｹﾝ ﾏﾂﾔﾏｼ 1-2-3';
    a.address = '東京都架空区見本台1-2-3'; a.base = '260000'; a.pref = 'ehime';
    a.shaho = Object.assign({}, a.shaho, { mode: 'shutoku', mikomi: '260000' });   /* 入社時の 見込み報酬月額 */
    if (a.shikyu && a.shikyu[0]) a.shikyu[0].value = '260000';
    const b = A.defEmp('佐藤　花子');                       /* ★性別も 住所カナも 入れていない人★ */
    b.kana = 'ｻﾄｳ ﾊﾅｺ'; b.birthYmd = '1990-01-20'; b.joinYmd = '2026-05-01';
    b.base = '220000'; b.pref = 'ehime';
    if (b.shikyu && b.shikyu[0]) b.shikyu[0].value = '220000';
    A.state.employees = [a, b];
    /* ★事業所の 中身は 門（checkHeader）が 見る物を ぜんぶ 入れる★
       （2026-09-05＝画面が 門に 聞くように なったので、材料も 本物と 同じ形に する） */
    A.state.company = Object.assign(A.defCompany(), { pref: 'ehime', seiriKigou: '01-ｱｲ', jigyoshoNo: '12345',
      name: '株式会社テスト', addr: '東京都架空区見本台1-2-3', nushi: '健保　良一', zip: '790-0001', tel: '089-123-4567' });
    const rows = A.shikakuRows(A.state.employees).filter((x) => x.kind === '取得');
    eq(rows.length, 2, '取得の 行が 2件 でない');
    /* ★出せる／出せないは 実物の lib が 決める★（画面が 手で 決めない） */
    const deru = rows.filter((x) => TD.dasuKaShutoku(A.shutokuCsvInput(x)));
    eq(deru.length, 1, '★出せるのが ' + deru.length + '人★（住所カナ等が 揃った 1人 のはず）');
    /* ★出せる人の 行は 公式の 検査を 1件も 出さずに 通る★ */
    const kensa = win.TodokedeCheck.shutoku(TD.shutokuRow(A.shutokuCsvInput(deru[0])), '2026-09-05');
    eq(kensa.length, 0, '出せる人なのに 赤が 出た: ' + JSON.stringify(kensa));
    /* ★足りない人は 名前を 挙げて 知らせる★ */
    const warn = rows.map((x) => TD.shutokuWarn(A.shutokuCsvInput(x)).join('／')).join('／');
    ok(/佐藤/.test(warn), '★入れていない人の 名前を 出していない★');
    ok(/住所（カナ）/.test(warn) && /性別/.test(warn), '★理由を 言っていない★');
    ok(!/山田/.test(warn), '★出せる人まで 注意に 出している★');
    /* ★画面の 箱★＝ボタンの 札に 人数が 出る */
    const html = A.shutokuCsvBox(A.shikakuRows(A.state.employees));
    ok(/b-shutoku-csv/.test(html), '★ボタンが 無い★');
    ok(html.indexOf('CSVを作る（1人・SHFD0006.CSV）') >= 0, '★人数が 出ていない★');
    ok(/佐藤/.test(html), '★入れていない人を 画面に 出していない★');
  } finally { A.state.employees = mae; A.state.company = maeC; }
});

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
