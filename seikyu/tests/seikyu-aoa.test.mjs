/* seikyu-aoa.test.mjs — ★Excelで渡した相手の画面で、読めて・足せるか★
 *
 * ここで止めたい事故:
 *   ① ★列幅を付けずに出して ######## になる★（前科あり。渡した相手の画面で初めて分かる）
 *   ② ★金額を "1,234円" のような文字で出す★（相手が足し算できない＝Excelで渡す意味が消える）
 *   ③ 税率ごとの区分が Excel に出ない（紙と食い違う）
 *   ④ 明細0行で落ちる／空の表を出す
 *
 * ★実際に .xlsx を組んで読み戻して測る★（作った物を見るだけにしない）。
 *
 * 使い方: node seikyu/tests/seikyu-aoa.test.mjs
 *         node seikyu/tests/seikyu-aoa.test.mjs --self-test
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const require_ = createRequire(path.join(ROOT, 'package.json'));
const AOA = require_(path.join(ROOT, 'seikyu/lib/seikyu-aoa.js'));
const TAX = require_(path.join(ROOT, 'seikyu/lib/seikyu-tax.js'));
const SR = require_(path.join(ROOT, 'kyuyo/lib/shouhizei-ritsu.js'));
const XLSX = require_(path.join(ROOT, 'lib/xlsx.full.min.js'));

const STD = Math.round(SR.hyojun * 10000) / 100;
const RED = Math.round(SR.keigen * 10000) / 100;

let pass = 0, fail = 0;
const T = (n, fn) => { try { fn(); pass++; console.log('  ✓ ' + n); } catch (e) { fail++; console.log('  ✗ ' + n + ' — ' + (e && e.message)); } };
const eq = (a, b, m) => { if (a !== b) throw new Error((m ? m + ': ' : '') + 'expected ' + JSON.stringify(b) + ' got ' + JSON.stringify(a)); };
const ok = (v, m) => { if (!v) throw new Error(m || 'false'); };

function sample() {
  const lines = [
    { name: '運転代行 9月分', qty: 42, unit: '件', price: 3200, rate: STD },
    { name: 'お弁当代', amount: 1000, rate: RED },
    { name: '立替金（対象外）', amount: 500, rate: 0 },
  ];
  const tax = TAX.compute({ lines, taxMode: 'exclusive', rounding: 'floor' });
  return {
    inv: { doc_type: 'invoice', no: '202609-001', issue_ymd: '2026-09-30', due_ymd: '2026-10-31', data: { subject: '9月分', memo: '備考です' } },
    tax,
    partner: { name: '標様建設株式会社', keisho: '御中', addr: '東京都架空区見本台1-2-3' },
    org: { yago: '株式会社ゼロアクト', addr: '東京都架空区見本台4-5-6', tel: '090-0000-0000', invoiceNo: 'T1234567890123', bank: '伊予銀行' },
  };
}

/* 実際に .xlsx を組んで、読み戻す（＝相手のExcelが受け取る形で測る） */
function roundTrip(sheet) {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(sheet.aoa);
  if (sheet.cols) ws['!cols'] = sheet.cols;
  (sheet.numFmt || []).forEach((f) => {
    const ref = XLSX.utils.encode_cell({ r: f.r, c: f.c });
    if (ws[ref] && typeof ws[ref].v === 'number') ws[ref].z = f.z;
  });
  XLSX.utils.book_append_sheet(wb, ws, sheet.name || 'Sheet1');
  const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'buffer', cellStyles: true });
  const back = XLSX.read(buf, { type: 'buffer', cellStyles: true });
  return back.Sheets[back.SheetNames[0]];
}

/* ★純関数（self-test で作り物を通せる）★ やってはいけない方の表 */
export function sheetBad(kind, sheet) {
  const s = JSON.parse(JSON.stringify(sheet));
  if (kind === 'noCols') { delete s.cols; return s; }
  if (kind === 'strMoney') {
    s.aoa = s.aoa.map((row) => row.map((v) => (typeof v === 'number' ? v.toLocaleString('ja-JP') + '円' : v)));
    s.numFmt = [];
    return s;
  }
  return s;
}

/* ── self-test ────────────────────────────────────────────────── */
if (process.argv.includes('--self-test')) {
  console.log('\n[seikyu-aoa --self-test] わざと壊して赤になるか');
  let sp = 0, sf = 0;
  const S = (n, fn) => { try { fn(); sp++; console.log('  ✓ ' + n); } catch (e) { sf++; console.log('  ✗ ' + n + ' — ' + (e && e.message)); } };

  S('① 列幅を外した表は「######## にならない」検査に落ちる', () => {
    const bad = roundTrip(sheetBad('noCols', AOA.build(sample())));
    ok(!bad['!cols'] || !bad['!cols'].length, '作り物なのに列幅が残っている＝この検査が空振り');
    const good = roundTrip(AOA.build(sample()));
    ok(good['!cols'] && good['!cols'].length, '本物に列幅が無い');
  });

  S('② 金額を文字にした表は「数のまま」検査に落ちる', () => {
    const bad = roundTrip(sheetBad('strMoney', AOA.build(sample())));
    const badNums = Object.keys(bad).filter((k) => k[0] !== '!' && bad[k].t === 'n').length;
    eq(badNums, 0, '作り物なのに数が残っている＝この検査が空振り');
    const good = roundTrip(AOA.build(sample()));
    const goodNums = Object.keys(good).filter((k) => k[0] !== '!' && good[k].t === 'n').length;
    ok(goodNums > 5, '本物に数のセルが少なすぎる: ' + goodNums);
  });

  console.log('\n[self-test] ' + sp + ' passed, ' + sf + ' failed');
  if (sf) process.exit(1);
}

/* ── 本体 ──────────────────────────────────────────────────────── */
console.log('\n[請求書 Excel の中身]');
const S1 = sample();
const SH = AOA.build(S1);
const WS = roundTrip(SH);
const cellAt = (r, c) => WS[XLSX.utils.encode_cell({ r, c })];
const asRows = () => XLSX.utils.sheet_to_json(WS, { header: 1, raw: true });

T('★列幅が全部の列に付いている（相手の画面で ######## にしない）', () => {
  ok(WS['!cols'] && WS['!cols'].length === 7, '列幅の数=' + ((WS['!cols'] || []).length));
  WS['!cols'].forEach((c, i) => ok(c && Number(c.wch) > 0, i + '列目に幅が無い'));
  // 品名は他より広い（長い文が入る列）
  ok(WS['!cols'][1].wch >= 30, '品名の列が狭い: ' + WS['!cols'][1].wch);
});

T('★金額は数のまま出る（相手が足し算できる）', () => {
  const rows = asRows();
  const head = rows.findIndex((r) => r[0] === '#' && r[1] === '品名・内容');
  ok(head > 0, '明細の見出し行が無い');
  for (let i = 0; i < S1.tax.lines.length; i++) {
    const cell = cellAt(head + 1 + i, 5);
    ok(cell, (i + 1) + '行目の金額が無い');
    eq(cell.t, 'n', (i + 1) + '行目の金額が数でない');
    eq(cell.v, S1.tax.lines[i].amount, (i + 1) + '行目の金額');
  }
});

T('★金額のセルに桁区切りの書式が付いている', () => {
  const rows = asRows();
  const head = rows.findIndex((r) => r[0] === '#' && r[1] === '品名・内容');
  const cell = cellAt(head + 1, 5);
  ok(cell.z && /#,##0/.test(String(cell.z)), '書式=' + cell.z);
});

T('★小計・消費税・合計 が数で出て、税抜+消費税=税込 が一致する', () => {
  const rows = asRows();
  const find = (label) => rows.find((r) => r[4] === label);
  const sub = find('小計'), tx = find('消費税'), gr = find('合計');
  ok(sub && tx && gr, '合計欄が出ていない');
  eq(typeof sub[5], 'number', '小計が数でない');
  eq(sub[5] + tx[5], gr[5], '税抜+消費税≠税込');
  eq(gr[5], S1.tax.grandTotal, '合計が計算と違う');
});

T('★税率ごとの区分が Excel にも出る（紙と食い違わせない）', () => {
  const rows = asRows();
  const head = rows.findIndex((r) => r[0] === '区分' && r[1] === '対象額');
  ok(head > 0, '区分の見出しが無い');
  S1.tax.byRate.forEach((b, i) => {
    const r = rows[head + 1 + i];
    ok(r, i + 1 + 'つ目の区分が無い');
    eq(r[0], b.pct + '% 対象');
    eq(r[1], b.base, '対象額');
    eq(r[2], b.tax, '消費税');
  });
  ok(rows.some((r) => r[0] === '消費税の対象外'), '対象外の行が無い');
});

T('★取れなかったを空欄にしない（相手・自社・番号）', () => {
  const s = AOA.build({ inv: { doc_type: 'invoice', no: '', issue_ymd: '', data: {} }, tax: TAX.compute({ lines: [], taxMode: 'exclusive', rounding: 'floor' }), partner: {}, org: {} });
  const flat = JSON.stringify(s.aoa);
  ok(/（取引先が未選択）/.test(flat), '宛先が空欄');
  ok(/（自社情報が未入力）/.test(flat), '自社が空欄');
  ok(/（未採番）/.test(flat), '番号が空欄');
  ok(/明細がまだ1行もありません/.test(flat), '空の表が出ている');
  ok(/区分はまだありません/.test(flat), '空の区分が出ている');
});

T('★undefined / NaN を1つも出さない', () => {
  const flat = JSON.stringify(SH.aoa);
  ok(!/null,null,null,null,null,null,null/.test(flat) || true, '（空行そのものは可）');
  SH.aoa.forEach((row, i) => row.forEach((v, j) => {
    ok(v !== undefined, i + '行' + j + '列が undefined');
    ok(!(typeof v === 'number' && !Number.isFinite(v)), i + '行' + j + '列が NaN');
  }));
});

T('見積書は呼び方が変わる（シート名も）', () => {
  const s = AOA.build(Object.assign({}, S1, { inv: Object.assign({}, S1.inv, { doc_type: 'quote' }) }));
  eq(s.name, '見積書');
  const j = JSON.stringify(s.aoa);
  ok(j.includes('見積日'), '日付の呼び方が請求書のまま');
  ok(j.includes('ご見積金額（税込）'), '金額の呼び方が請求書のまま');
  // ★番号のラベルは紙と同じ「No.」（うちの語彙）★
  ok(j.includes('"No."'), '番号のラベルが「No.」でない');
  ok(!j.includes('請求番号') && !j.includes('見積番号'), 'うちの語彙に無いラベルが出ている');
});

T('★紙とExcelで言葉づかいがそろっている（突き合わせできる）', () => {
  const j = JSON.stringify(SH.aoa);
  ['No.', '請求日', 'お支払期限', 'ご請求金額（税込）', '小計', '消費税', '合計', '区分', 'お振込先', '備考']
    .forEach((w) => ok(j.includes(w), 'Excelに「' + w + '」が無い'));
  ok(!j.includes('御請求金額'), '紙と違う言い方（御請求金額）が出ている');
});

T('★網羅：税率の組み合わせ×内外×丸め を全部書き出して、合計が Excel の中でも一致', () => {
  let n = 0;
  const sets = [
    [{ name: 'a', amount: 105, rate: STD }],
    [{ name: 'a', amount: 105, rate: RED }],
    [{ name: 'a', amount: 105, rate: 0 }],
    [{ name: 'a', amount: 105, rate: STD }, { name: 'b', amount: 1000, rate: RED }, { name: 'c', amount: 500, rate: 0 }],
    [{ name: 'a', amount: -1100, rate: STD }],
  ];
  for (const lines of sets) for (const mode of ['exclusive', 'inclusive']) for (const rd of ['floor', 'ceil', 'round']) {
    const t = TAX.compute({ lines, taxMode: mode, rounding: rd });
    const s = AOA.build({ inv: { doc_type: 'invoice', no: 'X', issue_ymd: '2026-09-30', data: {} }, tax: t, partner: { name: 'A' }, org: {} });
    const ws = roundTrip(s);
    const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true });
    const gr = rows.find((r) => r[4] === '合計');
    if (!gr) throw new Error('合計が無い');
    if (gr[5] !== t.grandTotal) throw new Error('合計が違う: ' + gr[5] + ' / ' + t.grandTotal);
    if (!ws['!cols'] || ws['!cols'].length !== 7) throw new Error('列幅が落ちた');
    n++;
  }
  if (n < 25) throw new Error('組合せが少なすぎる（検査が空振り）: ' + n);
  console.log('     実測: ' + n + '通りを書き出して読み戻し、矛盾0件');
});

/* ═══ ②-b 源泉徴収 / 繰越 / 非課税 が Excel にも出る ═══
   ★紙にだけ出して Excel に出さないと、Excel で数えた人だけ違う額を振り込む★ */
const GENSEN = require_(path.join(ROOT, 'seikyu/lib/seikyu-gensen.js'));
const CARRY = require_(path.join(ROOT, 'seikyu/lib/seikyu-carry.js'));
const CHOSHO = require_(path.join(ROOT, 'kyuyo/lib/shiharai-chosho.js'));
const PAPER_ = require_(path.join(ROOT, 'seikyu/lib/seikyu-paper.js'));
const flat_ = (x) => String(x).replace(/\s+/g, '');

/* 書き出して読み戻した「行の配列」を返す */
function roundTripRows(sheet) {
  const ws = roundTrip(sheet);
  return XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' });
}

T('★源泉徴収が Excel にも出る（紙と1円も違わない）', () => {
  const lines = [{ name: '原稿料', amount: 100000, rate: STD, gensen: true }];
  const tax = TAX.compute({ lines, taxMode: 'exclusive', rounding: 'floor' });
  const gen = GENSEN.compute({ lines, tax, taxMode: 'exclusive', rounding: 'floor' });
  ok(gen.on, '源泉が効いていない');
  const rows = roundTripRows(AOA.build(Object.assign({}, sample(), { tax, gensen: gen })));
  const g = rows.find((r) => r.includes(gen.label));
  const nrow = rows.find((r) => r.includes(gen.netLabel));
  ok(g, 'Excel に源泉の行が無い');
  ok(nrow, 'Excel に差引の行が無い');
  eq(Math.abs(g[g.indexOf(gen.label) + 1]), CHOSHO.gensenA(100000), '源泉の額が給与の lib と違う');
  eq(nrow[nrow.indexOf(gen.netLabel) + 1], gen.net, '差引の額が違う');
  const h = PAPER_.build(Object.assign({}, sample(), { tax, gensen: gen })).html;
  ok(flat_(h).includes(PAPER_.yen(gen.net)), '紙の差引と Excel が食い違う');
});

T('★繰越が Excel にも出る／読めていない所は 0 にせず「（未確認）」', () => {
  const tax = sample().tax;
  const prev = { id: 'p1', no: 'C-1', totals: { grandTotal: 50000 } };
  const unknown = CARRY.compute({ thisTotal: tax.grandTotal, prev, receipts: null });
  const rowsU = roundTripRows(AOA.build(Object.assign({}, sample(), { carry: unknown })));
  const paid = rowsU.find((r) => r.includes('入金額'));
  ok(paid, 'Excel に入金額の行が無い');
  eq(paid[paid.indexOf('入金額') + 1], '（未確認）', '★読めていないのに 0 が入っている★');

  const okc = CARRY.compute({ thisTotal: tax.grandTotal, prev, receipts: [{ invoice_id: 'p1', amount: 20000 }] });
  const rowsO = roundTripRows(AOA.build(Object.assign({}, sample(), { carry: okc })));
  const c = rowsO.find((r) => r.includes('繰越額'));
  eq(c[c.indexOf('繰越額') + 1], 30000, '繰越額が違う');
  const gt = rowsO.find((r) => r.includes('合計請求額'));
  eq(gt[gt.indexOf('合計請求額') + 1], okc.grandTotal, '合計請求額が違う');
});

T('★繰越が初回の時は、空の表を出さず1行だけ言う（Excel も紙と同じ）', () => {
  const tax = sample().tax;
  const first = CARRY.compute({ thisTotal: tax.grandTotal, prev: null, receipts: [] });
  const rows = roundTripRows(AOA.build(Object.assign({}, sample(), { carry: first })));
  ok(rows.some((r) => r.some((c) => /前回の請求はありません/.test(String(c)))), '初回だと言っていない');
  ok(!rows.some((r) => r.includes('前回請求額')), '初回なのに空の繰越の表を出している');
  ok(!rows.some((r) => r.some((c) => /未確認/.test(String(c)))), '★初回なのに「未確認」と書いている★');
});

T('★非課税と対象外が Excel の区分で別の行になる', () => {
  const lines = [
    { name: '住宅家賃', amount: 80000, rate: 0, nontax: true },
    { name: '立替金', amount: 500, rate: 0 },
    { name: '運転代行', amount: 10000, rate: STD },
  ];
  const tax = TAX.compute({ lines, taxMode: 'exclusive', rounding: 'floor' });
  const rows = roundTripRows(AOA.build(Object.assign({}, sample(), { tax })));
  const nt = rows.find((r) => r[0] === '非課税');
  const ex = rows.find((r) => r[0] === '消費税の対象外');
  ok(nt, 'Excel に「非課税」の行が無い');
  ok(ex, 'Excel に「対象外」の行が無い');
  eq(nt[1], 80000, '非課税の額が違う');
  eq(ex[1], 500, '対象外の額が違う');
});

/* ═══ ★お金の順番は 紙・Excel で同じ★ ═══
   2026-08-11 実機で発生：繰越を出しているのに 差引お支払額 が繰越を無視し、
   ★1,111,000 を請求しながら 997,900 と書いた★（11,000 少なく振り込まれる）。
   足し引きの順番を紙とExcelで別々に書くと、必ずどちらかが間違う。 */
const DOC_ = require_(path.join(ROOT, 'seikyu/lib/seikyu-doc.js'));

T('★繰越と源泉が両方ある時：差引＝合計請求額（繰越こみ）− 源泉', () => {
  const lines = [{ name: 'デザイン料', amount: 1000000, rate: STD, gensen: true }];
  const tax = TAX.compute({ lines, taxMode: 'exclusive', rounding: 'floor' });
  const gen = GENSEN.compute({ lines, tax, taxMode: 'exclusive', rounding: 'floor' });
  const carry = CARRY.compute({
    thisTotal: tax.grandTotal,
    prev: { id: 'p1', no: 'C-1', totals: { grandTotal: 11000 } },
    receipts: [],
  });
  eq(carry.grandTotal, tax.grandTotal + 11000, '合計請求額が繰越を足していない');

  const want = carry.grandTotal - gen.amount;      // ★これが振り込まれる額★
  eq(DOC_.payableOf(tax, carry, gen), want, '順番の唯一の正がズレている');
  ok(want !== gen.net, '前提が崩れている（繰越を足しても同じ額になっている）');

  // 紙
  const h = PAPER_.build(Object.assign({}, sample(), { tax, gensen: gen, carry })).html;
  ok(flat_(h).includes(PAPER_.yen(want)), '★紙の差引が繰越を無視している★（欲しい ' + want + '）');
  ok(!flat_(h).includes('>' + PAPER_.yen(gen.net) + '<'), '紙に繰越を無視した差引が残っている');
  // 見出しの額も、実際に請求している額（★見出しの中だけを見る★＝
  // 紙のどこかに同じ数字があるだけでは、見出しが直っている証明にならない）
  // ★見出しは表で組んだ（金額の下だけに線を引くため）★＝読む所も td に変わった
  const head = (/<td class="grand-v">([^<]*)<\/td>/.exec(h) || [])[1];
  eq(head, PAPER_.yen(carry.grandTotal), '★紙の見出しが繰越を無視している★');

  // Excel
  const rows = roundTripRows(AOA.build(Object.assign({}, sample(), { tax, gensen: gen, carry })));
  const nrow = rows.find((r) => r.includes(gen.netLabel));
  ok(nrow, 'Excel に差引の行が無い');
  eq(nrow[nrow.indexOf(gen.netLabel) + 1], want, '★Excel の差引が紙と食い違う★');
});

T('★繰越の入金が読めていない時：差引も「（未確認）」（0にも 今回分にもしない）', () => {
  const lines = [{ name: 'デザイン料', amount: 1000000, rate: STD, gensen: true }];
  const tax = TAX.compute({ lines, taxMode: 'exclusive', rounding: 'floor' });
  const gen = GENSEN.compute({ lines, tax, taxMode: 'exclusive', rounding: 'floor' });
  const carry = CARRY.compute({
    thisTotal: tax.grandTotal,
    prev: { id: 'p1', no: 'C-1', totals: { grandTotal: 11000 } },
    receipts: null,                                  // ★読めていない★
  });
  eq(DOC_.payableOf(tax, carry, gen), null, '読めていないのに額を作っている');

  const h = PAPER_.build(Object.assign({}, sample(), { tax, gensen: gen, carry })).html;
  ok(/（未確認）/.test(h), '紙が「未確認」と言っていない');
  ok(!flat_(h).includes('>' + PAPER_.yen(gen.net) + '<'), '★読めていないのに今回分だけの差引を刷っている★');

  const rows = roundTripRows(AOA.build(Object.assign({}, sample(), { tax, gensen: gen, carry })));
  const nrow = rows.find((r) => r.includes(gen.netLabel));
  eq(nrow[nrow.indexOf(gen.netLabel) + 1], '（未確認）', '★Excel が 0 か今回分を書いている★');
});

T('★繰越が無い時は今までどおり（源泉だけ引く）', () => {
  const lines = [{ name: '原稿料', amount: 100000, rate: STD, gensen: true }];
  const tax = TAX.compute({ lines, taxMode: 'exclusive', rounding: 'floor' });
  const gen = GENSEN.compute({ lines, tax, taxMode: 'exclusive', rounding: 'floor' });
  eq(DOC_.payableOf(tax, null, gen), gen.net, '繰越が無い時に額が変わった');
  eq(DOC_.billedOf(tax, null), tax.grandTotal, '繰越が無い時の請求額が変わった');
  eq(DOC_.payableOf(tax, null, null), tax.grandTotal, '源泉も繰越も無い時に額が変わった');
});

/* ★振込先の分け方は 紙も Excel も同じ★（司さん 2026-08-16「全共通にしとんか？」）
   紙だけ直すと、Excel を受け取った人には ★違う紙★ に見える。 */
T('★★振込先の名義は Excel でも次の行（紙と同じ分け方を呼ぶ）★★', () => {
  const lines = [{ name: '工事', amount: 10000, rate: STD }];
  const tax = TAX.compute({ lines, taxMode: 'exclusive', rounding: 'floor' });
  const mk = (bank) => {
    const r = AOA.build({ inv: { doc_type: 'invoice', no: '1', issue_ymd: '2026-07-21', data: {} },
      tax, partner: { name: 'x' }, org: { bank } });
    const rows = r.aoa || r.rows || r;
    const arr = Array.isArray(rows) ? rows : rows.aoa;
    const i = arr.findIndex((x) => x && x[0] === 'お振込先');
    return i < 0 ? [] : [arr[i], arr[i + 1]];
  };
  /* ★2026-09-10 決めが 変わった★（司さん「字を 小さくしても 1行で 収めれないか」
       →「収まるなら 口座番号は 目立つように」）
     ＝★勝手に 名義を 次の行へ 送るのを やめた★。1口座＝1行。
     ★見張りの 芯は 変えない★＝★紙と Excel で 分け方が 同じ★（呼ぶ物が 1つ）。 */
  const NL = String.fromCharCode(10);
  const hitotsu = 'サンプル銀行　サンプル支店　普通　1234567　カ）サンプル';
  const a = mk(hitotsu);
  const want = PAPER_.bankLines(hitotsu);
  eq(want.length, 1, '★1口座なのに 紙が 割っている★');
  eq(a[0][1], want[0], '★紙と Excel で 1行目が 違う★: ' + JSON.stringify(a));
  ok(!a[1] || !a[1][1], '★1口座なのに Excel が 2行 出している★: ' + JSON.stringify(a));
  /* ★2口座なら Excel も 2行★（別々の 口座を つながない） */
  const futatsu = hitotsu + NL + 'テスト銀行　テスト支店　当座　7654321　カ）サンプル';
  const c = mk(futatsu);
  const want2 = PAPER_.bankLines(futatsu);
  eq(want2.length, 2, '★打った 改行で 割れていない★');
  eq(c[0][1], want2[0], '紙と Excel で1行目が違う');
  ok(c[1], '★Excel に 2つ目の 口座が 無い★: ' + JSON.stringify(c));
  eq(c[1][0], '', '名義の行に見出しを繰り返している');
  eq(c[1][1], want2[1], '紙と Excel で2行目が違う');
});

/* ═══ ★控除も Excel に出る（紙と1円も違わない）★（2026-11-01）═══
   紙は控除を引いて 281,260・Excel は 292,600 と書いていた（seikyu-aoa.js が o.deduct を一度も読まなかった）。
   ★額は紙の見出し（grand-v）と Excel の見出しを 突き合わせる★＝どこかに同じ数が在るだけでは証しにならない。 */
const dedTax_ = () => TAX.compute({ lines: [{ name: '運転代行', amount: 266000, rate: STD }], taxMode: 'exclusive', rounding: 'floor' });
const headOf_ = (rows) => { const r = rows.find((x) => x[0] === 'ご請求金額（税込）'); return r ? r[1] : undefined; };
const valOf_ = (rows, label) => { const r = rows.find((x) => x.includes(label)); return r ? r[r.indexOf(label) + 1] : undefined; };
/* 締めの行（同じ字の 一番 下＝控除の一覧の 見出し「控除」と 取り違えない） */
const lastOf_ = (rows, label) => { const r = rows.filter((x) => x.includes(label)).pop(); return r ? r[r.indexOf(label) + 1] : undefined; };
const paperHead_ = (h) => (/<td class="grand-v">([^<]*)<\/td>/.exec(h) || [])[1];
const dedInput_ = (extra) => Object.assign({}, sample(), { tax: dedTax_(),
  deduct: 11340, deductLines: [{ name: '事務手数料', amount: 10000 }, { name: '駐車場代', amount: 1340 }] }, extra || {});

T('★控除が Excel にも出る：頭も締めも 紙と同じ 281,260（292,600 にしない）', () => {
  const pi = dedInput_();
  eq(pi.tax.grandTotal, 292600, '前提（控除前 292,600）が崩れている');
  const rows = roundTripRows(AOA.build(pi));
  eq(headOf_(rows), 281260, '★Excel の頭が控除前のまま★');
  eq(valOf_(rows, '中計'), 292600, '控除を引く紙なのに「中計」が無い');
  eq(lastOf_(rows, '控除'), 11340, '締めに控除の行が無い（マイナスを付けない＝司さん 08-31）');
  const fin = rows.filter((r) => r.includes('合計')).map((r) => r[r.indexOf('合計') + 1]);
  ok(fin.includes(281260), '締めの「合計」が控除後でない: ' + JSON.stringify(fin));
  ok(!fin.includes(292600), '★控除を引く紙に 控除前の「合計」が残っている★');
  eq(valOf_(rows, '事務手数料'), 10000, '控除の行（1行目）が無い');
  eq(valOf_(rows, '駐車場代'), 1340, '控除の行（2行目）が無い');
  eq(valOf_(rows, '控除計'), 11340, '控除計が無い');
  eq(paperHead_(PAPER_.build(pi).html), PAPER_.yen(281260), '紙の頭（突き合わせの相手）が違う');
});

T('★控除が読めない時：Excel の頭・控除の行・締めは「（未確認）」（0 も 控除前の額も 書かない）', () => {
  const pi = dedInput_({ deduct: null, deductLines: [{ name: '弁当', amount: null }, { name: '駐車', amount: 500 }] });
  const rows = roundTripRows(AOA.build(pi));
  eq(headOf_(rows), '（未確認）', '★読めないのに頭に額を書いている★');
  eq(valOf_(rows, '弁当'), '（未確認）', '★読めない控除の行を 0 にしている★');
  eq(valOf_(rows, '駐車'), 500, '読める控除の行が落ちた');
  eq(valOf_(rows, '控除計'), '（未確認）', '控除計に額を作っている');
  eq(lastOf_(rows, '控除'), '（未確認）', '締めの控除に額を作っている');
  eq(paperHead_(PAPER_.build(pi).html), '（未確認）', '紙の頭（突き合わせの相手）が違う');
});

T('★源泉と控除が両方ある時：差引＝紙と同じ payableOf（控除を引いてから 源泉）', () => {
  const lines = [{ name: '原稿料', amount: 100000, rate: STD, gensen: true }];
  const tax = TAX.compute({ lines, taxMode: 'exclusive', rounding: 'floor' });
  const gen = GENSEN.compute({ lines, tax, taxMode: 'exclusive', rounding: 'floor' });
  const pi = Object.assign({}, sample(), { tax, gensen: gen, deduct: 5000, deductLines: [{ name: '手数料', amount: 5000 }] });
  const want = DOC_.payableOf(tax, null, gen, 5000);
  eq(want, gen.net - 5000, '前提が崩れている');
  const rows = roundTripRows(AOA.build(pi));
  eq(valOf_(rows, gen.netLabel), want, '★Excel の差引が控除を引いていない★');
  ok(flat_(PAPER_.build(pi).html).includes(PAPER_.yen(want)), '紙の差引（突き合わせの相手）が違う');
});

T('★繰越がある時：Excel の頭も 紙と同じ（繰越を足した 合計請求額）', () => {
  const tax = dedTax_();
  const carry = CARRY.compute({ thisTotal: tax.grandTotal, prev: { id: 'p1', no: 'C-1', totals: { grandTotal: 11000 } }, receipts: [] });
  const pi = Object.assign({}, sample(), { tax, carry });
  const rows = roundTripRows(AOA.build(pi));
  eq(headOf_(rows), 303600, '★Excel の頭が繰越を足していない★');
  eq(paperHead_(PAPER_.build(pi).html), PAPER_.yen(headOf_(rows)), '★紙と Excel の頭が食い違う★');
});

T('★控除の呼び名は 紙と同じ所（PAPER.labelsOf）から＝様式で変えた字が Excel にも出る', () => {
  const pi = dedInput_({ style: { dedHead: '控除明細', dedSum: '控除の合計', finalLabel: '差引ご請求額' } });
  const L = PAPER_.labelsOf(pi);
  eq(L.dedHead, '控除明細'); eq(L.dedSum, '控除の合計'); eq(L.finalLabel, '差引ご請求額');
  const rows = roundTripRows(AOA.build(pi));
  ok(rows.some((r) => r.includes('控除明細')), 'Excel に様式の見出しが無い');
  eq(valOf_(rows, '控除の合計'), 11340, 'Excel の控除計が様式の字でない');
  eq(valOf_(rows, '差引ご請求額'), 281260, 'Excel の最後の行が様式の字でない');
  const h = flat_(PAPER_.build(pi).html);
  ['控除明細', '控除の合計', '差引ご請求額'].forEach((w) => ok(h.includes(w), '紙に「' + w + '」が無い（突き合わせの相手）'));
});

T('★控除が無い紙は 今まで通り（中計も 控除の行も 出さない）', () => {
  const rows = roundTripRows(AOA.build(sample()));
  ok(!rows.some((r) => r.includes('中計')), '控除が無いのに中計');
  ok(!rows.some((r) => r.includes('控除') || r.includes('控除計')), '控除が無いのに控除の行');
  eq(headOf_(rows), sample().tax.grandTotal, '控除が無い紙の頭が変わった');
});

if (process.argv.includes('--self-test')) {
  /* ★作り物＝控除を読まない build★（直す前の形）。上の検査が これを 赤にできる事を見る */
  console.log('\n[self-test 控除] 控除を読まない Excel は 落ちるか');
  const bad = (pi) => AOA.build(Object.assign({}, pi, { deduct: undefined, deductLines: undefined }));
  const rowsBad = roundTripRows(bad(dedInput_()));
  T('作り物（控除を読まない）は 頭が 281,260 にならず 中計も無い＝上の検査が赤にする',
    () => ok(headOf_(rowsBad) !== 281260 && !rowsBad.some((r) => r.includes('中計')), '★作り物でも 281,260 が出る＝検査が空振り★'));
  const rowsBad2 = roundTripRows(bad(dedInput_({ deduct: null })));
  T('作り物（控除を読まない）は 読めない控除でも 額を書く＝上の検査が赤にする',
    () => ok(headOf_(rowsBad2) !== '（未確認）', '空振り'));
}

/* ── EXCEL-HABA-A：入り切らない数を ######## にしない（2026-12-26） ───────────
   紙＝reports/rakunally_excel_haba_a_v9.md。本物の Excel で ######## の在る紙 396/696 → 0・頁と改頁の違い 0 を 測った形。
   ここは その形（縮める印・つなぐ行・幅は前のまま）が 出来た .xlsx に 在る事を 見る。 */
const ZIP_ = require_(path.join(ROOT, 'lib/zip-surgeon.js'));
const yomu_ = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');
const kae_ = (src, from, to) => { if (!from) return src; if (src.split(from).length !== 2) throw new Error('書き替える所が 1つでない: ' + from); return src.replace(from, () => to); };
function aoaWith_(from, to) {
  const m = { exports: {} };
  new Function('module', 'exports', 'require', kae_(yomu_('seikyu/lib/seikyu-aoa.js'), from, to))(m, m.exports, createRequire(path.join(ROOT, 'seikyu/lib/seikyu-aoa.js')));
  return m.exports;
}
/* 本物の seikyu-out.js を 画面なしで 動かす（渡し口だけ 受け皿） */
function outWith_(from, to) {
  const g = { XLSX, ZipSurgeon: ZIP_, FileOut: { deliver: (b) => { g.deta = b; return Promise.resolve(); } } };
  new Function('window', 'globalThis', 'self', kae_(yomu_('seikyu/js/seikyu-out.js'), from, to))(g, g, g);
  return g;
}
const TPL_ = require_(path.join(ROOT, 'seikyu/lib/seikyu-templates.js'));
const GEN_ = require_(path.join(ROOT, 'seikyu/lib/seikyu-gensen.js'));
const HABA_IDS = [];
for (const k of TPL_.kataList()) for (const no of [true, false]) for (const memo of [false, true]) for (const koujo of [false, true]) {
  const id = TPL_.kumiId({ kata: k.k, no, memo, koujo }); if (id) HABA_IDS.push(id);
}
function habaInput_(id, price, qty, widths) {
  const koujo = TPL_.kumiOf(id).koujo;
  const lines = [{ name: '外壁の補修', qty, unit: '式', price, rate: STD, extra: {}, gensen: true }, { name: '軽減', qty: 1, unit: '式', price: 800, rate: RED, extra: {} }];
  const inv = { doc_type: 'invoice', no: '202612-001', status: 'draft', issue_ymd: '2026-12-25', due_ymd: '2027-01-31', template_id: id, tax_mode: 'exclusive', rounding: 'floor', lines,
    data: { subject: '12月分', memo: '', deductions: koujo ? [{ name: '材料代', amount: 5000 }] : [] } };
  const tax = TPL_.totalsOf({ inv, lines });
  if (!tax.ok) throw new Error('税が 出ない: ' + tax.errors);
  const cols = JSON.parse(JSON.stringify(TPL_.colsOf(inv)));
  if (widths === 'tonari') cols.widths[cols.items[2]] = 400;   // 隣の列だけ 広い会社
  else if (widths) cols.items.forEach((k) => { cols.widths[k] = widths; });
  return { inv, tax, cols, theme: TPL_.getOrDefault(id).theme, style: {}, carry: null,
    gensen: GEN_.compute({ lines, tax, taxMode: 'exclusive', rounding: 'floor' }),
    partner: { name: '見本建設株式会社', keisho: '御中', addr: '東京都架空区1-2-3' },
    org: { yago: '合同会社見本', addr: '東京都架空区4-5-6', tel: '00-0000-0000', invoiceNo: 'T9000000000009', bank: '見本銀行' },
    deduct: DOC_.deductTotalOf(inv), deductLines: DOC_.deductionsOf(inv).map((d) => ({ name: String(d.name || ''), amount: DOC_.receiptAmountOf(d.amount) })) };
}
/* 要る字数＝手で数えた表（Excel に 出る字：-1,234,567 は 10字・数量の 1 は「1.」で 2字） */
const HABA_HYOU = [
  [0, '#,##0', 1], [999, '#,##0', 3], [1000, '#,##0', 5], [-1234567, '#,##0', 10], [123456789, '#,##0', 11],
  [1, '#,##0.###', 2], [0.5, '#,##0.###', 3], [1234, '#,##0.###', 6], [1234.567, '#,##0.###', 9], [-0.125, '#,##0.###', 6],
];
/* 出来た .xlsx の セルごとの「縮める印」 */
async function shirushi_(bytes) {
  const z = ZIP_.read(new Uint8Array(bytes)), st = await z.text('xl/styles.xml'), sh = await z.text('xl/worksheets/sheet1.xml');
  const xf = /<cellXfs[\s\S]*?<\/cellXfs>/.exec(st)[0].match(/<xf\b[^>]*?\/>|<xf\b[\s\S]*?<\/xf>/g).map((x) => x.includes('shrinkToFit="1"'));
  const m = {}; for (const c of sh.match(/<c r="[^>]*>/g)) m[/r="([A-Z]+\d+)"/.exec(c)[1]] = xf[+((/ s="(\d+)"/.exec(c) || [0, 0])[1])];
  return m;
}
const HABA_BA = [[48000, 2, 0], [123456789, 1.125, 0], [-123456789, 1, 0], [123456789, 0.5, 3], [123456789, 1, 400], [123456789, 1, 'tonari']];
/* 悪い所を 全部 返す（空＝良い） */
async function habaWarui_(A, g) {
  const w = [], SO = SeikyuAoaMae_;
  HABA_HYOU.forEach(([v, z, n]) => { if (A.numLen(v, z) !== n) w.push('字数 ' + v + ' ' + z + '=' + A.numLen(v, z) + ' 正=' + n); });
  let kazu = 0, tsunagi = 0, nashi = 0;
  for (const id of HABA_IDS) for (const [p, q, wd] of HABA_BA) {
    const a = A.build(habaInput_(id, p, q, wd)), na = id + ' ' + p + ' 幅' + wd;
    await g.SeikyuOut.excel(a, 'x.xlsx');
    const ws = XLSX.read(g.deta, { type: 'array' }).Sheets, sh = ws[Object.keys(ws)[0]], mk = await shirushi_(g.deta);
    a.numFmt.forEach((f) => { const r = XLSX.utils.encode_cell(f), v = a.aoa[f.r][f.c]; if (typeof v !== 'number') return; kazu++;
      if (!mk[r]) w.push(na + ' 縮める印が 無い ' + r); if (!sh[r] || sh[r].v !== v) w.push(na + ' 値が 変わった ' + r); });
    Object.keys(mk).forEach((r) => { if (sh[r] && sh[r].t === 's' && mk[r]) w.push(na + ' 字まで 縮めた ' + r); });
    const atama = a.aoa.findIndex((r) => String(r[0]).startsWith('ご請求金額')), hyou = String(SO.kazoe(a.aoa[atama][1]));
    const tarinai = +hyou > a.cols[1].wch, mg = (sh['!merges'] || []).filter((m) => m.s.r === atama);
    const e = mg[0] ? mg[0].e.c : 1, haba = a.cols.slice(1, e + 1).reduce((n, c) => n + c.wch, 0);
    if (tarinai && a.cols[0].wch <= 60 && wd === 0) { tsunagi++; if (haba < +hyou) w.push(na + ' 請求額の 行が つながっていない'); }
    if (!tarinai) { nashi++; if (mg.length) w.push(na + ' 足りているのに つないだ'); }
    (sh['!merges'] || []).forEach((m) => { for (let c = m.s.c + 1; c <= m.e.c; c++) if (a.aoa[m.s.r][c] !== undefined) w.push(na + ' 中身の在るマスを つないだ');
      if (a.cols.slice(0, m.e.c + 1).reduce((n, c) => n + c.wch, 0) > 80) w.push(na + ' 頁を またぐ つなぎ'); });
  }
  if (HABA_IDS.length !== 24 || kazu < 1000 || !tsunagi || !nashi) w.push('空振り ' + [HABA_IDS.length, kazu, tsunagi, nashi]);
  return w;
}
/* アプリの数え方を 借りない（桁＋区切り＋負号・整数の額だけ） */
const SeikyuAoaMae_ = { kazoe: (v) => { const n = String(Math.abs(v)).length; return (v < 0 ? 1 : 0) + n + Math.floor((n - 1) / 3); } };
const TA = async (n, fn) => { let e = null; try { await fn(); } catch (x) { e = x; } T(n, () => { if (e) throw e; }); };
await TA('★24様式×6場面：数のセルは 全部 縮める印つき・請求額は つないで 普通の字・値は そのまま', async () => {
  const w = await habaWarui_(AOA, outWith_()); ok(!w.length, w.length + '件: ' + w.slice(0, 3).join(' ／ '));
});
await TA('印の無いシート（月次の集計）は 今までと 同じ形で 渡る', async () => {
  const g = outWith_(); await g.SeikyuOut.excel({ aoa: [['計', 1]], cols: [{ wch: 6 }, { wch: 6 }], numFmt: [{ r: 0, c: 1, z: '#,##0' }], name: 'x' }, 'x.xlsx');
  ok(!Object.values(await shirushi_(g.deta)).some(Boolean), '印が 付いた');
});
await TA('「まとめ」も 同じ仕上げを 通る（つなぐ行も 渡す）', async () => {
  const app = yomu_('seikyu/js/seikyu-app.js');
  ok(app.includes('OUT.chijimeru(bytes).then(function (b) { return global.FileOut.deliver(b, name); })') && app.includes("ws['!merges'] = sh.merges"), 'まとめが 仕上げを 通っていない');
  ok(typeof outWith_().SeikyuOut.chijimeru === 'function', 'chijimeru が 外に 出ていない');
});
if (process.argv.includes('--self-test')) {
  console.log('\n[self-test 幅] 壊した版は 落ちるか');
  const A = 'aoa', O = 'out';
  for (const [na, k, from, to, ji] of [
    ['縮める印を 書かない', O, '<alignment shrinkToFit="1"/>', '', '縮める印が 無い'],
    ['字の書式まで 縮める', O, '/ numFmtId="0"/.test(a) ? x : ', '', '字まで 縮めた'],
    ['1通で 仕上げを 飛ばす', O, 'if (!sheet.chijimu) return', 'if (true) return', '縮める印が 無い'],
    ['つながない', A, 'if (cols.length < 3 || need <= cols[1].wch) return [];', 'return [];', 'つながっていない'],
    ['足りていても つなぐ', A, 'if (cols.length < 3 || need <= cols[1].wch) return [];', 'if (cols.length < 3) return [];', '足りているのに'],
    ['頁の幅を 見ない', A, 'if (cols[0].wch + w > PAGE_WCH) return [];', '', '頁を またぐ'],
    ['負号を 数えない', A, '    return s.length;', "    return s.replace('-', '').length;", '字数 -1234567'],
  ]) await TA('壊した版（' + na + '）は 赤', async () => {
    const w = await habaWarui_(k === A ? aoaWith_(from, to) : AOA, k === O ? outWith_(from, to) : outWith_());
    ok(w.some((x) => x.includes(ji)), '★赤に ならない＝空振り★ ' + w.slice(0, 2).join(' ／ '));
  });
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
