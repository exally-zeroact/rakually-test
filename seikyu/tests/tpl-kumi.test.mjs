/* tpl-kumi.test.mjs — ★型3つ＋［No.］［備考］［控除］（TPL-KIRIKAE・2026-12-21 司さん）★
 * 期待値で 確かめる：
 *   ① 6つの 様式は 組 → id → 組 で 戻る（前からの id が 迷子に ならない）
 *   ② 24通りの 列が 期待の 並び（No. は 先頭の '#'・備考は 最後・控除は dedHead）
 *   ③ 24通りとも 選べる id が 返る＝6つに 当たれば 前からの id・残り 18組は k- の 名（TPL24-B）
 *   ④ 列の 幅は どの組も 横 600 か 当たる様式と 同じ（6つは 様式そのもの）
 *   ⑤ 残り 18組は k- の 名で 読める（TPL24-A1）＝正解は 下の 手書きの 24行（様式の 部品から 作らない）
 *   ⑥ 前からの 7つ（6つ＋elegant）は 画面の 名（label）の 他は 1文字も 動いていない（指紋）・TEMPLATES と 一覧に k- が 混ざらない
 *   ⑦ k- の 発行済みの 紙（写しの 列 あり・なし）の 見出し・額・税・登録番号・2枚目・0行
 * 使い方: node seikyu/tests/tpl-kumi.test.mjs [--self-test]
 */
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const require_ = createRequire(path.join(ROOT, 'package.json'));
const TPL0 = require_(path.join(ROOT, 'seikyu/lib/seikyu-templates.js'));

const [PAPER, TAX, COLS] = ['paper', 'tax', 'cols'].map((n) => require_(path.join(ROOT, 'seikyu/lib/seikyu-' + n + '.js')));

const SELF = process.argv.includes('--self-test');

const KATA_ITEMS = {
  hin: ['項目', '数量', '単位', '単価', '金額', '消費税'],
  kou: ['項目', '数量', '単位', '金額', '消費税'],
  kin: ['項目', '金額'],
};
const ATARU = {
  'hin|1|0|0': 'std1', 'hin|1|1|0': 'std1memo', 'kin|0|0|1': 'koujo',
  'kou|0|1|1': 'koujomemo', 'kou|0|0|0': 'genbanashi', 'kou|0|1|0': 'genba',
};

function run(TPL) {
  const bad = [];
  // ①
  for (const id of ['std1', 'std1memo', 'koujo', 'koujomemo', 'genbanashi', 'genba']) {
    const back = TPL.kumiId(TPL.kumiOf(id));
    if (back !== id) bad.push('① ' + id + ' → ' + back);
  }
  if (TPL.kumiId(TPL.kumiOf('elegant')) !== 'std1') bad.push('① elegant は std1 の組');
  // ②③④
  let kN = 0;
  for (const kata of ['hin', 'kou', 'kin']) for (const no of [1, 0]) for (const memo of [1, 0]) for (const koujo of [1, 0]) {
    const c = { kata, no: !!no, memo: !!memo, koujo: !!koujo };
    const key = [kata, no, memo, koujo].join('|');
    const id = TPL.kumiId(c);
    const want = ATARU[key] || 'k-' + [kata, no, memo, koujo].join('-');
    if (id !== want) bad.push('③ ' + key + ' id ' + id + ' ≠ ' + want);
    if (String(id).startsWith('k-')) kN++;
    const t = TPL.kumiTemplate(c);
    const items = t.cols.items;
    const wantItems = (no ? ['#'] : []).concat(KATA_ITEMS[kata], memo ? ['備考'] : []);
    if (JSON.stringify(items) !== JSON.stringify(wantItems)) bad.push('② ' + key + ' 列 ' + items.join(','));
    if (!!(t.theme && t.theme.dedHead) !== !!koujo) bad.push('② ' + key + ' 控除 ' + (t.theme && t.theme.dedHead));
    const w = t.cols.widths || {};
    const miss = items.filter((k) => !(w[k] > 0));
    if (miss.length) bad.push('④ ' + key + ' 幅なし ' + miss.join(','));
    const sum = items.reduce((a, k) => a + (w[k] || 0), 0);
    if (ATARU[key] && id) {
      const real = TPL.get(id);
      if (JSON.stringify(real.cols) !== JSON.stringify(t.cols)) bad.push('④ ' + key + ' 様式と 列が ずれる');
    } else if (sum !== 600 && !(kata === 'kin' && !memo && sum === 480)) bad.push('④ ' + key + ' 横 ' + sum);
  }
  if (kN !== 18) bad.push('③ k- の 組 ' + kN + ' ≠ 18');
  return bad;
}

/* ★手書きの 24行★＝名｜型 No. 備考 控除｜列:幅｜見た目の 指紋（紙の 色・罫線・控除の 見出し）
   出した後は 変えない＝ここが 赤に なったら 出した紙の 顔が 変わる。 */
const TH = { std1: 'a00633997d0e1f2c', koujo: '7958594c5a6538ea', genba: 'e24ff05f03839a15' };
const HYOU = `
std1        |hin 1 0 0|#:28 項目:220 数量:56 単位:44 単価:80 金額:100 消費税:72|std1
std1memo    |hin 1 1 0|#:22 項目:158 数量:34 単位:28 単価:56 金額:62 消費税:66 備考:174|std1
k-hin-1-0-1 |hin 1 0 1|#:28 項目:220 数量:56 単位:44 単価:80 金額:100 消費税:72|koujo
k-hin-1-1-1 |hin 1 1 1|#:22 項目:158 数量:34 単位:28 単価:56 金額:62 消費税:66 備考:174|koujo
k-hin-0-0-0 |hin 0 0 0|項目:248 数量:56 単位:44 単価:80 金額:100 消費税:72|std1
k-hin-0-0-1 |hin 0 0 1|項目:248 数量:56 単位:44 単価:80 金額:100 消費税:72|koujo
k-hin-0-1-0 |hin 0 1 0|項目:180 数量:34 単位:28 単価:56 金額:62 消費税:66 備考:174|std1
k-hin-0-1-1 |hin 0 1 1|項目:180 数量:34 単位:28 単価:56 金額:62 消費税:66 備考:174|koujo
genbanashi  |kou 0 0 0|項目:404 数量:34 単位:28 金額:68 消費税:66|genba
genba       |kou 0 1 0|項目:176 数量:34 単位:28 金額:68 消費税:66 備考:228|genba
koujomemo   |kou 0 1 1|項目:176 数量:34 単位:28 金額:68 消費税:66 備考:228|koujo
k-kou-0-0-1 |kou 0 0 1|項目:404 数量:34 単位:28 金額:68 消費税:66|koujo
k-kou-1-0-0 |kou 1 0 0|#:22 項目:382 数量:34 単位:28 金額:68 消費税:66|genba
k-kou-1-0-1 |kou 1 0 1|#:22 項目:382 数量:34 単位:28 金額:68 消費税:66|koujo
k-kou-1-1-0 |kou 1 1 0|#:22 項目:154 数量:34 単位:28 金額:68 消費税:66 備考:228|genba
k-kou-1-1-1 |kou 1 1 1|#:22 項目:154 数量:34 単位:28 金額:68 消費税:66 備考:228|koujo
koujo       |kin 0 0 1|項目:340 金額:140|koujo
k-kin-0-0-0 |kin 0 0 0|項目:340 金額:140|genba
k-kin-0-1-0 |kin 0 1 0|項目:240 金額:140 備考:220|genba
k-kin-0-1-1 |kin 0 1 1|項目:240 金額:140 備考:220|koujo
k-kin-1-0-0 |kin 1 0 0|#:28 項目:312 金額:140|genba
k-kin-1-0-1 |kin 1 0 1|#:28 項目:312 金額:140|koujo
k-kin-1-1-0 |kin 1 1 0|#:22 項目:218 金額:140 備考:220|genba
k-kin-1-1-1 |kin 1 1 1|#:22 項目:218 金額:140 備考:220|koujo`.trim().split('\n').map((g) => {
  const [id, kumi, retsu, th] = g.split('|').map((x) => x.trim());
  const [kata, no, memo, koujo] = kumi.split(' ');
  const cols = retsu.split(' ').map((x) => x.split(':'));
  return { id, kumi: { kata, no: no === '1', memo: memo === '1', koujo: koujo === '1' },
    items: cols.map((x) => x[0]), haba: cols.map((x) => +x[1]), th };
});
const yubi = (o) => crypto.createHash('sha256').update(JSON.stringify(o)).digest('hex').slice(0, 16);
/* 前からの 7つ＝[様式の まるごと（画面の 名 label は 除く＝紙に 出ない）, 前の 列（写しの 無い 発行済みが 使う）] の 指紋（9a62f7fc で 測った） */
const MAE7 = {
  std1: ['bdce4f9b45e62b66', 'd8a724a0f2bd74e6'], elegant: ['de084a7b7fde8687', '189d6ed650a5c39f'],
  koujo: ['24bedc89cd0326b9', '9ae048411665a353'], genba: ['f6ba7d1d8071d972', '890a8836ad3d1599'],
  std1memo: ['b101f187df014bd7', 'fcee112f67c44939'], koujomemo: ['5e8989402e5520f7', '890a8836ad3d1599'],
  genbanashi: ['06e41385fcfc78a1', 'f4d77ef186688506'],
};
/* 40行＝10% 5,000円×20・8% 2,500円×20（外税）→ 小計 150,000・税 10,000＋4,000・合計 164,000（控除 1,000 なら 163,000） */
const L40 = Array.from({ length: 40 }, (_, i) => ({ name: '品目' + i, qty: '1', unit: '式',
  price: i % 2 ? '2500' : '5000', amount: i % 2 ? '2500' : '5000', rate: i % 2 ? 8 : 10, memo: '長い備考'.repeat(12) + i }));

/** 発行済みの 紙を アプリと 同じ 呼び方で 描く（写しの 列が 在れば それ・無ければ colsMaeOf） */
function kami(TPL, id, lines, koujo, utsushi) {
  const tax = TAX.compute({ lines, taxMode: 'exclusive', rounding: 'floor' }), t = TPL.getOrDefault(id);
  const html = PAPER.build(Object.assign({
    inv: { no: 'A-1', issue_ymd: '2026-12-01', kind: 'invoice', status: 'issued', lines, template_id: id,
      totals: { grandTotal: tax.grandTotal }, data: {} },
    tax, partner: { name: '例野工業株式会社', honor: '御中' },
    org: { yago: '合同会社見本', invoiceNo: 'T9000000000009', bank: '見本銀行' },
    template: t, templateId: id, theme: t.theme, cols: COLS.normalizeSpec(utsushi || TPL.colsMaeOf(id)),
  }, koujo ? { deduct: 1000, deductLines: [{ name: '弁当代', amount: 1000 }] } : {})).html.replace(/<style[\s\S]*?<\/style>/g, '');
  const heads = (html.match(/<thead><tr><th class="c-col[\s\S]*?<\/thead>/g) || [])
    .map((h) => [...h.matchAll(/<th[^>]*>([^<]*)<\/th>/g)].map((m) => m[1]).join(','));
  return { heads, ji: html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ') };
}

function run24(TPL) {
  const bad = [];
  if (HYOU.length !== 24 || new Set(HYOU.map((h) => h.id)).size !== 24) bad.push('⑤ 手書きの 表が 24行で ない');
  for (const h of HYOU) {
    const t = TPL.get(h.id);
    if (!t) { bad.push('⑤ ' + h.id + ' が 読めない'); continue; }
    if (t.id !== h.id || !t.label) bad.push('⑤ ' + h.id + ' id・画面の名 ' + t.id + '／' + t.label);
    if (t.cols.items.join() !== h.items.join()) bad.push('⑤ ' + h.id + ' 列 ' + t.cols.items);
    if (h.items.map((k) => t.cols.widths[k]).join() !== h.haba.join()) bad.push('⑤ ' + h.id + ' 幅 ' + JSON.stringify(t.cols.widths));
    if (yubi(t.theme) !== TH[h.th]) bad.push('⑤ ' + h.id + ' 見た目が ' + h.th + ' で ない');
    if (JSON.stringify(TPL.kumiOf(h.id)) !== JSON.stringify(h.kumi)) bad.push('⑤ ' + h.id + ' 組 ' + JSON.stringify(TPL.kumiOf(h.id)));
    if (TPL.usesDeduction(h.id) !== h.kumi.koujo) bad.push('⑤ ' + h.id + ' 控除の欄');
    if (!h.id.startsWith('k-')) continue;
    if (TPL.colsMaeOf(h.id).items.join() !== h.items.join()) bad.push('⑤ ' + h.id + ' 出した紙の 列 ' + TPL.colsMaeOf(h.id).items);
    // ⑦
    for (const u of [null, { items: h.items, widths: {}, aligns: {} }]) {
      const nm = '⑦ ' + h.id + (u ? '（写しあり）' : '（写しなし）');
      const k = kami(TPL, h.id, L40, h.kumi.koujo, u);
      if (k.heads.length < 2 || k.heads.some((x) => x !== h.items.join())) bad.push(nm + ' 見出し ' + k.heads.join(' / '));
      const hoshii = ['10% 対象 ¥100,000 ¥10,000', '8% 対象 ¥50,000 ¥4,000', '登録番号 T9000000000009', '¥150,000', '¥14,000',
        h.kumi.koujo ? '¥163,000' : '¥164,000'].concat(h.kumi.koujo ? ['控除明細', '弁当代 ¥1,000'] : []);
      for (const w of hoshii) if (!k.ji.includes(w)) bad.push(nm + ' 紙に「' + w + '」が 無い');
      for (const l of L40) if (!k.ji.includes(' ' + l.name + ' ')) { bad.push(nm + ' ' + l.name + ' が 落ちた'); break; }
      if (k.ji.includes(L40[39].memo) !== h.kumi.memo) bad.push(nm + ' 備考の 字');
    }
    const z = kami(TPL, h.id, [], h.kumi.koujo, null);
    if (z.heads.join('/') !== h.items.join()) bad.push('⑦ ' + h.id + ' 0行の 見出し ' + z.heads);
  }
  // 知らない 名＝今まで通り std1（6つに 当たる 組の k- の名も 作らない）
  for (const id of ['k-hin-1-0-0', 'k-kin-0-0-1', 'k-kin-0-0', 'k-', 'nai-yo', '']) {
    if (TPL.get(id)) bad.push('⑤ 知らない名「' + id + '」が 読めてしまう');
    if (TPL.getOrDefault(id).id !== 'std1' || TPL.colsMaeOf(id).items[1] !== '品名・内容') bad.push('⑤ 知らない名「' + id + '」が std1 で ない');
  }
  // ⑥
  if (Object.keys(TPL.TEMPLATES).sort().join() !== Object.keys(MAE7).sort().join()) bad.push('⑥ TEMPLATES ' + Object.keys(TPL.TEMPLATES));
  if (TPL.list().map((x) => x.id).join() !== 'std1,std1memo,koujo,koujomemo,genbanashi,genba') bad.push('⑥ 一覧 ' + TPL.list().map((x) => x.id));
  for (const id of Object.keys(MAE7)) {
    const y7 = TPL.get(id); delete y7.label;
    if (yubi(y7) !== MAE7[id][0]) bad.push('⑥ ' + id + ' の 様式が 動いた');
    if (yubi(TPL.colsMaeOf(id)) !== MAE7[id][1]) bad.push('⑥ ' + id + ' の 前の 列が 動いた');
  }
  // 返りを 書き換えても 箱は 汚れない
  const y = TPL.get('k-kin-0-0-0'); if (y) { y.cols.items.push('x'); y.theme.ink = 'x'; TPL.colsMaeOf('k-kin-0-0-0').items.push('x'); }
  if (y && TPL.get('k-kin-0-0-0').cols.items.join() !== '項目,金額') bad.push('⑤ 箱が 汚れた');
  return bad;
}

const bad = run(TPL0).concat(run24(TPL0));
if (SELF) {
  // わざと 壊す：kumiId が いつも null／No. を 無視
  const b1 = run(Object.assign({}, TPL0, { kumiId: () => null }));
  const b2 = run(Object.assign({}, TPL0, { kumiTemplate: (c) => TPL0.kumiTemplate(Object.assign({}, c, { no: false })) }));
  const b3 = run(Object.assign({}, TPL0, { kumiTemplate: (c) => TPL0.kumiTemplate(Object.assign({}, c, { koujo: false })) }));
  // ⑤〜⑦：k- を 混ぜる・組を 既定へ 落とす・出した紙の 列を std1 へ 落とす・k- を 読めなくする
  const k = 'k-kin-0-0-0', K = (id) => String(id).startsWith('k-');
  const b4 = run24(Object.assign({}, TPL0, { TEMPLATES: Object.assign({}, TPL0.TEMPLATES, { [k]: TPL0.get(k) }) }));
  const b5 = run24(Object.assign({}, TPL0, { kumiOf: (id) => TPL0.kumiOf(K(id) ? 'std1' : id) }));
  const b6 = run24(Object.assign({}, TPL0, { colsMaeOf: (id) => TPL0.colsMaeOf(K(id) ? 'std1' : id) }));
  const b7 = run24(Object.assign({}, TPL0, { get: (id) => (K(id) ? null : TPL0.get(id)) }));
  console.log('自己確認 k- の 壊した4つ … 赤 ' + [b4, b5, b6, b7].map((x) => x.length).join(' / '));
  const ok = [b1, b2, b3, b4, b5, b6, b7].every((x) => x.length > 0);
  console.log('自己確認 壊した3つ … 赤 ' + [b1, b2, b3].map((x) => x.length).join(' / '));
  if (!ok || bad.length) { console.error('NG'); process.exit(1); }
  console.log('ok ちゃんと赤になる');
  process.exit(0);
}
if (bad.length) { console.error('赤 ' + bad.length + '\n  ' + bad.join('\n  ')); process.exit(1); }
console.log('tpl-kumi 24通り 赤0（6つ戻る・24通りとも 選べる・k- の 18組 読める・前からの 7つ そのまま）');
