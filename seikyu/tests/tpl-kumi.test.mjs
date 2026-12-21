/* tpl-kumi.test.mjs — ★型3つ＋［No.］［備考］［控除］（TPL-KIRIKAE・2026-12-21 司さん）★
 * 期待値で 確かめる：
 *   ① 6つの 様式は 組 → id → 組 で 戻る（前からの id が 迷子に ならない）
 *   ② 24通りの 列が 期待の 並び（No. は 先頭の '#'・備考は 最後・控除は dedHead）
 *   ③ 6つに 当たらない 18通りは id が null（＝今は 見本だけ・保存しない）
 *   ④ 列の 幅は どの組も 横 600 か 当たる様式と 同じ（6つは 様式そのもの）
 * 使い方: node seikyu/tests/tpl-kumi.test.mjs [--self-test]
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const require_ = createRequire(path.join(ROOT, 'package.json'));
const TPL0 = require_(path.join(ROOT, 'seikyu/lib/seikyu-templates.js'));

const SELF = process.argv.includes('--self-test');

const KATA_ITEMS = {
  hin: ['品名・内容', '数量', '単位', '単価', '金額', '消費税'],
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
  let nullN = 0;
  for (const kata of ['hin', 'kou', 'kin']) for (const no of [1, 0]) for (const memo of [1, 0]) for (const koujo of [1, 0]) {
    const c = { kata, no: !!no, memo: !!memo, koujo: !!koujo };
    const key = [kata, no, memo, koujo].join('|');
    const id = TPL.kumiId(c);
    const want = ATARU[key] || null;
    if (id !== want) bad.push('③ ' + key + ' id ' + id + ' ≠ ' + want);
    if (!id) nullN++;
    const t = TPL.kumiTemplate(c);
    const items = t.cols.items;
    const wantItems = (no ? ['#'] : []).concat(KATA_ITEMS[kata], memo ? ['備考'] : []);
    if (JSON.stringify(items) !== JSON.stringify(wantItems)) bad.push('② ' + key + ' 列 ' + items.join(','));
    if (!!(t.theme && t.theme.dedHead) !== !!koujo) bad.push('② ' + key + ' 控除 ' + (t.theme && t.theme.dedHead));
    const w = t.cols.widths || {};
    const miss = items.filter((k) => !(w[k] > 0));
    if (miss.length) bad.push('④ ' + key + ' 幅なし ' + miss.join(','));
    const sum = items.reduce((a, k) => a + (w[k] || 0), 0);
    if (id) {
      const real = TPL.get(id);
      if (JSON.stringify(real.cols) !== JSON.stringify(t.cols)) bad.push('④ ' + key + ' 様式と 列が ずれる');
    } else if (sum !== 600 && !(kata === 'kin' && !memo && sum === 480)) bad.push('④ ' + key + ' 横 ' + sum);
  }
  if (nullN !== 18) bad.push('③ 見本だけの組 ' + nullN + ' ≠ 18');
  return bad;
}

const bad = run(TPL0);
if (SELF) {
  // わざと 壊す：kumiId が いつも null／No. を 無視
  const b1 = run(Object.assign({}, TPL0, { kumiId: () => null }));
  const b2 = run(Object.assign({}, TPL0, { kumiTemplate: (c) => TPL0.kumiTemplate(Object.assign({}, c, { no: false })) }));
  const b3 = run(Object.assign({}, TPL0, { kumiTemplate: (c) => TPL0.kumiTemplate(Object.assign({}, c, { koujo: false })) }));
  const ok = [b1, b2, b3].every((x) => x.length > 0);
  console.log('自己確認 壊した3つ … 赤 ' + [b1, b2, b3].map((x) => x.length).join(' / '));
  if (!ok || bad.length) { console.error('NG'); process.exit(1); }
  console.log('ok ちゃんと赤になる');
  process.exit(0);
}
if (bad.length) { console.error('赤 ' + bad.length + '\n  ' + bad.join('\n  ')); process.exit(1); }
console.log('tpl-kumi 24通り 赤0（6つ戻る・18通り 見本だけ）');
