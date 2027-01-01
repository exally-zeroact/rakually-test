/* ci-coverage.test.mjs — ★CIから黙って外れているテストが無いか見張る★
 *
 * なぜ必要か: 2026-08-01 の統合で、対象機能がこのツリーに無いテストを1本だけCIから外した。
 *   CIから外れたテストは、放っておけば誰も気づかないまま永久に死んだファイルになる。
 *   「外す」こと自体は時にあってよいが、【外れている物の一覧が明示され、戻す条件が書かれている】
 *   状態でなければならない。それを機械で強制する。
 *
 * 判定:
 *   テストらしきファイル（*.test.js / *.test.mjs / 既知のハーネス）は、次のいずれかであること
 *     ① .github/workflows/ci.yml が直接 node で回している
 *     ② tests/run.js または kyuyo/tests/run.js が回している
 *     ③ 下の EXCLUDED に「理由」と「戻す条件」つきで載っている
 *   どれにも当てはまらない物が1つでもあれば赤。
 *
 * 使い方: node tests/ci-coverage.test.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

// ★CIから外しているテスト（ここに載っていない除外は赤になる）
const EXCLUDED = {
  'kyuyo/tests/shoyo-gensen-mitei.mjs': {
    reason: '★実ブラウザで 賞与を 打って「源泉が 決まっていない時に 確定させない」を 数える★。'
      + 'DB-test の 倉庫へ 実接続して ログインする（★賞与の 画面は ログイン後にしか 描かれない★）。'
      + '★手元では 4本とも 緑・わざと壊して 2件=赤2件★。'
      + '★この試験が 見つけた 中身（2026-09-06 実測）★＝源泉が「前月給与の入力待ち」なのに'
      + ' ★差引支給額 ¥253,500 を 確定的に 出し・「この賞与を確定（年調・台帳に反映）」も 押せた★。'
      + 'そのまま 振り込むと 会社が 源泉徴収を していない事に なり、確定すると'
      + ' ★源泉0の 賞与が 年末調整と 賃金台帳に 入る★。'
      + '★同じ中身を 倉庫なしで 見る 見張りは まだ 作れていません★（未測定＝0件では ない）。',
    restoreWhen: '★ログイン無しで 賞与の 画面を 描ける 測り台を 作った日★'
      + '（または CI に DB-test の 鍵を 置いた日）。その時 webkit の 仕事へ 入れる。',
    owner: 'Rakunally',
  },
  'kyuyo/tests/rakunally-login.test.mjs': {
    reason: 'item C（メール確認ON前提のsignup分岐）は payslip-app のテスト線のみの機能。'
      + '本番の js/rakunally-login.js には意図的に未展開で、統合時に本番のログイン挙動を変えないため'
      + '共通部品は本番版を据え置いた。よって対象機能がこのツリーに存在しない。',
    restoreWhen: 'item C を本番へ展開する時＝SMTP（確認メール送信）を設定してメール確認をONにする時。'
      + 'その時に js/rakunally-login.js を item C 版へ差し替え、このテストをCIへ戻す。',
    owner: '司さん（SMTP設定）＋ 実装セッション',
  },
  'kyuyo/tests/yameta-hito-mieru.mjs': {
    reason: '★辞めた 人が 自分の 給与明細を ★本人の 合言葉で 開けるか★を 実ブラウザで 見る 道具★'
      + '（司さん 2026-09-24「1 見れた方がええやろが」の 直しの 門）。'
      + '★支度で 倉庫に 合言葉(crypt)を 置き、後始末で 鍵を 消す★＝★倉庫の 管理の 鍵が 要る★。'
      + '★CI には その 鍵が 無い★ので、載せても ★毎回 未測定で 通るだけ★＝'
      + '★★「在るのに 0回」＝見張りでは ない★★（webkit.yml の 頭に 在る 決めと 同じ）。'
      + '★更に 悪い★＝後始末の `delete` が CI では 出来ず ★走る たび 鍵と 紙が 増える★'
      + '（★鍵は CASCADE で 紙を 道連れに するので 消せない★＝2026-09-22 の 決め）。'
      + '★手元では 緑★＝5 passed 0 failed／★--waza（前の 形に 戻す）で 赤に なる事も 確かめた★。',
    restoreWhen: '★CI に 倉庫の 管理の 鍵を 置いた日★、または ★倉庫を 触らずに 同じ 事を 測る 台を 作った日★。'
      + 'その時 webkit の 仕事へ 入れる。',
    owner: '司さん（鍵を CI に置く判断）＋ 給与セッション',
  },
      'kyuyo/tests/load-before-delete-live.mjs': {
    reason: '★DB-test の 倉庫へ 実接続して「まっさらな端末で 何回 開いたら 従業員が 減るか」を 数える道具★。'
      + '鍵（テスト用の ログイン）と ブラウザが 要り、CIには 鍵が 無い。'
      + '★同じ中身を 倉庫なしで 見る 見張りは CIに 在る★＝kyuyo/tests/load-before-delete.test.mjs（作りを見る）と '
      + 'kyuyo/tests/cloud-sync.mjs の P0-race①②③（読み込みを 遅らせる/落として 数える）。',
    restoreWhen: 'CI に DB-test の鍵を置いた日。その時 webkit の仕事へ 入れる。',
    owner: '司さん（鍵を CI に置く判断）＋ 給与セッション',
  },
};

// テストではない道具（実行されなくてよい物）。ここも理由つきで明示する。
const NOT_TESTS = {
  'seikyu/tests/fixtures/nyukin-souko.mjs': '★入金の 試験の 偽の 倉庫と 支度★（12-22）。jido-hakko が 読む 部品で 単体では 走らない（テストではない）',
  'tests/run.js': 'ランナー本体',
  'tests/_hairu.mjs': '★ブラウザの見張りが アプリに入る（ログイン・覆いを閉じる・押す）手順★。3本に写していた物を1か所にした部品（テストではない）',
  'kyuyo/tests/run.js': 'ランナー本体',
  'tests/fake-supa.js': 'テスト用のSupabaseモック（他テストが読む部品）',
  'kyuyo/tests/_kyaku_no_michi_de_katazukeru.mjs': '★試験が 足した 人を「客の 道」で 片づける 手順★（確定を取り消す→札を開く→詳細設定→削除・全部 本物のclick）。5本の 実ブラウザ試験が 読む 部品で、単体では 走らない（ブラウザが 要る）。★中身は 5本が 走るたび 実際に 使われる＝走っていない 紙では ない★。_hairu.mjs と 同じ扱い。',
  'seikyu/tests/fixtures/tpl-kumi-osu.mjs': '★設定 ▸ 紙の様式で 型と［No.］［備考］［控除］の 釦を 押して 様式を 選ぶ 手順★（TPL-KIRIKAE・12-21）。tpl-ask-ui／tpl-kiku-ui／seikyu-ui／settei-wake-ui が 読む 部品で 単体では 走らない（テストではない）',
  'seikyu/tests/fixtures/nyukin-souko.mjs': '★入金の 試験の 偽の 倉庫と 支度★（12-22）。nyukin-ichiran／nyukin-2do／kuri-egaki／yomi-jun／hakko-tome／shuukei-tome／hakko-gyou／kouza-utsushi／hito-kae／kami-mon／settei-2dai が 読む 部品で 単体では 走らない（テストではない）',
  'tests/_mikire-miru.mjs': '★見切れの 物差し（MIRU）★。mikire-zen と 従業員の 画面の meisai-haba が 読む 部品（テストではない・01-01）',
  'tests/_takasa.mjs': '★押す物の 決めた 高さと 押せる所の 物差し★（botan-takasa と 請求書の 試験3本が 読む 部品・テストではない・11-20）',
  'tests/repo-supa.mjs': 'このリポジトリの接続先(js/supa-config.js)を返す部品。実DBに触る道具が読む（テストではない）',
  'tests/dbtest-seed.mjs': 'DB-testに種データを入れる手動ツール（CIから叩かない）',
  'tests/live-seed.mjs': '実DBに種を入れる手動ツール（CIから叩かない）',
  'tests/live-roundtrip.mjs': '実DBに触る手動確認ツール（CIから叩かない）',
  'tests/xlsx-harness/build-libre-input.mjs': 'LibreOffice入力を作る手動ツール',
  'tests/xlsx-harness/collect-libre.mjs': 'LibreOfficeの結果を集める手動ツール',
  'tests/xlsx-harness/run-exally.mjs': 'ハーネスの実行部品（compare.mjs から使う）',
  'seikyu/tests/live-seikyu.mjs': '請求書の棚へ本物のログインで往復する手動確認ツール（鍵が要る・CIから叩かない）',
};

let pass = 0, fail = 0;
function T(n, fn) { try { fn(); pass++; console.log('  ✓ ' + n); } catch (e) { fail++; console.log('  ✗ ' + n + ' — ' + (e && e.message)); } }

function listTestFiles() {
  const out = [];
  const walk = (rel) => {
    const dir = path.join(ROOT, rel);
    if (!fs.existsSync(dir)) return;
    for (const f of fs.readdirSync(dir)) {
      const p = path.join(dir, f);
      if (fs.statSync(p).isDirectory()) { walk(path.posix.join(rel, f)); continue; }
      if (/\.(m?js)$/.test(f)) out.push(path.posix.join(rel, f));
    }
  };
  walk('tests');
  walk('kyuyo/tests');
  // ★2026-08-10 追加。足すまで seikyu/tests は【この見張りの視界の外】にあり、
  //   「宙に浮いているテスト 0本」と出ながら請求書のテストを1本も数えていなかった。
  //   ＝テストを足してもCIに載らず、誰も気づけない状態だった（指示役が発見）。
  walk('seikyu/tests');
  return out.sort();
}

/* ★走らせている所は ci.yml だけではない★（2026-08-29 に踏んだ）
   見た目の検査は ★本物のブラウザが要る★ので .github/workflows/webkit.yml で走らせている。
   ここで ci.yml しか読まないと ★ちゃんと走っている物を「宙に浮いている」と言う★＝嘘の赤。
   ⇒ ★.github/workflows/ の yml を 全部 読む★（増えても 自動で入る）。 */
const WF_DIR = path.join(ROOT, '.github/workflows');
const ci = fs.readdirSync(WF_DIR).filter((f) => /\.ya?ml$/.test(f))
  .map((f) => fs.readFileSync(path.join(WF_DIR, f), 'utf8')).join('\n');
const ciRuns = new Set((ci.match(/node\s+([A-Za-z0-9/._-]+)/g) || []).map(s => s.replace(/^node\s+/, '')));

function runnerList(runnerRel) {
  const p = path.join(ROOT, runnerRel);
  if (!fs.existsSync(p)) return [];
  const src = fs.readFileSync(p, 'utf8');
  const base = path.posix.dirname(runnerRel);
  return (src.match(/'\.?\/?[A-Za-z0-9/._-]+\.(?:test\.)?m?js'/g) || [])
    .map(s => s.replace(/'/g, '').replace(/^\.\//, ''))
    .map(f => path.posix.join(base, f));
}
const viaRunner = new Set([...runnerList('tests/run.js'), ...runnerList('kyuyo/tests/run.js')]);

console.log('\n[ci-coverage] CIから黙って外れているテストが無いか');

const files = listTestFiles();
const covered = [], excluded = [], orphan = [];
for (const f of files) {
  if (NOT_TESTS[f]) continue;
  if (ciRuns.has(f) || viaRunner.has(f)) covered.push(f);
  else if (EXCLUDED[f]) excluded.push(f);
  else orphan.push(f);
}

T('★CIからも各ランナーからも呼ばれていないテストが無い（除外リストに載っていない物）', function () {
  if (orphan.length) throw new Error('宙に浮いているテスト:\n   - ' + orphan.join('\n   - '));
});
T('★除外リストの各項目に「理由」と「戻す条件」が書かれている', function () {
  for (const [f, e] of Object.entries(EXCLUDED)) {
    if (!e.reason || e.reason.length < 20) throw new Error(f + ': reason が不十分');
    if (!e.restoreWhen || e.restoreWhen.length < 10) throw new Error(f + ': restoreWhen（戻す条件）が無い');
    if (!fs.existsSync(path.join(ROOT, f))) throw new Error(f + ': 除外リストにあるがファイルが無い（消したなら除外リストからも消す）');
  }
});
/* ★★本数は 手で 書く＝★増やす 時に 必ず ここを 通る★★（意図を 示す 為）
   ★3 → 4（2026-09-24）★ … ★倉庫の 管理の 鍵が 要る 道具を 1本 足した★
     `kyuyo/tests/yameta-hito-mieru.mjs`
   ★訳★
     ・★CI に 管理の 鍵が 無い★ ⇒ 載せても ★毎回 未測定★＝★「在るのに 0回」＝見張りでは ない★
     ・★後始末の delete が CI では 出来ない★ ⇒ ★走る たび 鍵と 紙が 増える★
       （★鍵は CASCADE で 紙を 道連れに するので 消せない★）
     ⇒ ★★自分で 決めた「CI に ゴミを 作らせない」を 自分で 破らない★★ */
T('★除外は4本だけ（増えていたら、ここが赤になって気づける）', function () {
  const n = Object.keys(EXCLUDED).length;
  if (n !== 4) throw new Error(`除外が ${n} 本あります。増やすなら、この本数もここで更新して意図を示すこと: ` + Object.keys(EXCLUDED).join(', '));
});
T('検査が空振りしていない（テストファイルを実際に数えている）', function () {
  if (covered.length < 50) throw new Error('CIが回しているテストが少なすぎます: ' + covered.length);
});

console.log(`\n── 実測 ──`);
console.log(`  テストファイル: ${files.length}本（うち道具 ${Object.keys(NOT_TESTS).length}本は対象外）`);
console.log(`  CI/ランナーが回している: ${covered.length}本`);
console.log(`  明示的にCIから外している: ${excluded.length}本`);
excluded.forEach(f => {
  console.log(`   - ${f}`);
  console.log(`     理由    : ${EXCLUDED[f].reason}`);
  console.log(`     戻す条件: ${EXCLUDED[f].restoreWhen}`);
});
console.log(`  宙に浮いている: ${orphan.length}本` + (orphan.length ? '\n   - ' + orphan.join('\n   - ') : ''));
console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
