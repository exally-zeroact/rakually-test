/* law-switchpoints.test.mjs — ★版(年度)の切替点が正しく効くか★
 *
 * この設計の肝。法令は領域ごとに年度の起算が違う:
 *   健保/介護 = 社保年度(3月起算) / 雇用保険 = 労働保険年度(4月起算)
 *   子ども・子育て支援金 = 2026-04 から / 最低賃金 = 最賃年度(10月起算)
 * 境界の【前後】を両方見る。期待値は公式一次情報の実数リテラル（自分の出力から作らない）。
 *
 * 出典（後で誰でも検算できるようにURLまで残す）:
 *  健保R8 都道府県別 / 介護1.62% … https://www.kyoukaikenpo.or.jp/about/business/insurance_rate/rate_prefectures/r08/index.html
 *  厚年 18.3%(H29.9〜固定)      … https://www.kyoukaikenpo.or.jp/assets/R8_13tokyo.pdf
 *  子ども・子育て支援金 0.23%    … https://www.cfa.go.jp/policies/kodomokosodateshienkinseido
 *  雇用保険 R8 一般 5/1000       … https://jsite.mhlw.go.jp/yamagata-roudoukyoku/koyouhoken-20260316.html
 *  最低賃金 R7 東京1,226円       … https://www.mhlw.go.jp/content/11200000/001571192.pdf
 *  R8最賃 47県の実額(2026-09-03 答申) … https://www.mhlw.go.jp/content/11302000/001745621.pdf
 *  適用拡大の要件・撤廃予定      … https://www.nenkin.go.jp/service/kounen/tekiyo/jigyosho/tanjikan.html
 */
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(path.join(ROOT, 'package.json'));
const op = require(path.join(ROOT, 'ops/payroll.monthly.js'));
const SHH = require(path.join(ROOT, 'lib/shakaihoken-hyo.js'));
const KOYO = require(path.join(ROOT, 'lib/koyo-hoken.js'));
const SAI = require(path.join(ROOT, 'lib/saitei-chingin.js'));
const SK = require(path.join(ROOT, 'lib/shaho-kanyu.js'));

let pass = 0, fail = 0;
function T(n, fn) { try { fn(); pass++; console.log('  ✓ ' + n); } catch (e) { fail++; console.log('  ✗ ' + n + ' — ' + (e && e.message)); } }
function eq(a, b, m) { if (a !== b) throw new Error((m ? m + ': ' : '') + `expected ${b} got ${a}`); }
function near(a, b, tol, m) { if (Math.abs(a - b) > tol) throw new Error((m ? m + ': ' : '') + `expected≈${b} got ${a}`); }

const CO = { name: 'S', annualHolidays: '120', dailyWorkH: '8', dailyWorkM: '0', gyoshu: 'ippan', holidays: [0], ruleOn: {} };
const EMP = { id: 'b01', name: 'B', payType: '月給', base: '300000', fuyou: '1', pref: 'tokyo', birthYmd: '1985-04-10' };
const run = (ym, emp) => op.engine({ month: ym, company: CO, employees: [emp || EMP] });
const snap = (ym) => run(ym).provenance.statutory;

console.log('\n[law-switchpoints] 年度切替点（境界の前後）');

// ── 健康保険（社保年度=3月起算）: 令和7年度 → 令和8年度 ──
T('健保 東京: 2026-02 は令和7年度 9.91%(折半4.955%) / 2026-03 から令和8年度 9.85%(折半4.925%)', function () {
  eq(SHH.getKenko('tokyo', '2026-02').jugyoin, 0.0991 / 2, '2026-02(令和7年度)');
  eq(SHH.getKenko('tokyo', '2026-03').jugyoin, 0.0985 / 2, '2026-03(令和8年度)');
  eq(snap('2026-02').kenko.jugyoin, 0.0991 / 2, 'op経由 2026-02');
  eq(snap('2026-03').kenko.jugyoin, 0.0985 / 2, 'op経由 2026-03');
});
T('健保 都道府県差(令和8): 大阪10.13% / 佐賀10.55% / 新潟9.21%（協会けんぽ公式）', function () {
  eq(SHH.getKenko('osaka', '2026-06').jugyoin, 0.1013 / 2);
  eq(SHH.getKenko('saga', '2026-06').jugyoin, 0.1055 / 2);
  eq(SHH.getKenko('niigata', '2026-06').jugyoin, 0.0921 / 2);
});

// ── 介護保険（全国一律・社保年度） ──
T('介護: 令和7年度 1.59% → 令和8年度 1.62%（境界=3月）', function () {
  eq(SHH.getKaigo('2026-02').total, 0.0159);
  eq(SHH.getKaigo('2026-03').total, 0.0162);
  eq(SHH.getKaigo('2026-03').jugyoin, 0.0081);
});

// ── 子ども・子育て支援金（2026-04開始・労使折半） ──
T('★子育て支援金: 2026-03 は 0 / 2026-04 から 0.23%の折半=0.115%（こども家庭庁）', function () {
  eq(SHH.getShienkin('2026-03'), 0);
  eq(SHH.getShienkin('2026-04'), 0.0023 / 2);
  eq(snap('2026-03').shienkin.jugyoin, 0);
  eq(snap('2026-04').shienkin.jugyoin, 0.00115);
});
T('★健保の実控除に支援金が乗る: 2026-04は 2026-03 より高い（同じ標準報酬で）', function () {
  const a = run('2026-03').value.people[0], b = run('2026-04').value.people[0];
  eq(a.hyojun, b.hyojun, '標準報酬は同じ');
  if (!(b.si.health > a.si.health)) throw new Error(`支援金が乗っていない: 2026-03=${a.si.health} 2026-04=${b.si.health}`);
  near((b.si.health - a.si.health) * 2 / a.hyojun, 0.0023, 0.0002, '差分≒支援金率0.23%(折半前)');
});

// ── 厚生年金（固定） ──
T('厚年: 18.3%(折半9.15%)が年度をまたいでも不変（平成29年9月〜固定）', function () {
  eq(SHH.KOSEI_NENKIN_RITSU_TOTAL, 0.183);
  eq(SHH.KOSEI_NENKIN_RITSU_JUGYOIN, 0.0915);
  const p = run('2026-06').value.people[0];
  eq(p.si.pension, Math.round(p.hyojunPension * 0.183 / 2));
});

// ── 雇用保険（労働保険年度=4月起算） ──
T('★雇用保険 一般: 2026-03 は令和7年度 5.5/1000 / 2026-04 から令和8年度 5/1000（厚労省）', function () {
  eq(KOYO.employRate('ippan', KOYO.employYearOfYm('2026-03')), 0.0055);
  eq(KOYO.employRate('ippan', KOYO.employYearOfYm('2026-04')), 0.005);
  eq(snap('2026-03').koyo.rate, 0.0055);
  eq(snap('2026-04').koyo.rate, 0.005);
});
T('雇用保険の実控除=総支給×率（境界の前後で率が切り替わる）', function () {
  const a = run('2026-03').value.people[0], b = run('2026-04').value.people[0];
  eq(a.si.employ, Math.round(a.shikyuTotal * 0.0055));
  eq(b.si.employ, Math.round(b.shikyuTotal * 0.005));
});

// ── 最低賃金（最賃年度=10月起算） ──
/* ★2026-09-12＝前提が 変わった★
   ここは「★令和8は 目安答申のみで 実額未確定だから 書かない★」という 前提で 書かれていた。
   ★2026-09-03 に 47県すべての 実額が 答申された★（全国加重平均1,177円）ので、
   実額を 一次情報から 機械で 入れた。⇒ 前提ごと 令和8に 直す。
   出典＝https://www.mhlw.go.jp/content/11302000/001745621.pdf */
T('★最賃: 収録は令和8年度(2026-10発効)。東京=1,280円（厚労省 答申状況）', function () {
  eq(SAI.NENDO_YEAR, 2026);
  eq(SAI.getChingin('tokyo'), 1280);
});
T('★最賃年度の境界: 2026-09 は未収録年度=暫定(stale) / 2026-10 は収録年度', function () {
  eq(SAI.saiteiStale('2026-09'), true);
  eq(SAI.saiteiStale('2026-10'), false);
  eq(SAI.saiteiStale('2027-09'), false);
});
T('★令和9年度の最賃は書かない: 2027-10以降は stale=true で黄警告（まだ答申が無い）', function () {
  eq(SAI.saiteiStale('2027-10'), true);
  const w = op.engine({ month: '2027-10', company: CO, employees: [EMP] }).warnings;
  const has = w.some(x => x.code === 'STATUTORY_STALE');
  if (!has) throw new Error('2027-10 で STATUTORY_STALE が出ていない（推測値で黙って計算してはいけない）');
});

/* ★2026-11-01 暫定計算の 黄警告は 健保だけで なく 介護・所得税も 見る★（payroll-warnings.js statutoryStaleWarn）
   前は getKenko の stale だけ＝介護だけ 古い・所得税の 年分だけ 古い（1・2月分）時に 黙って 前の 率／表で 計算していた。
   年は 打ち込まず lib から 作る（収録が 進んでも 揺れない）。 */
const PW = require(path.join(ROOT, 'lib/payroll-warnings.js'));
const DN = require(path.join(ROOT, 'lib/shotokuzei-densan.js'));
/* ★11-04 候補④ 字を 分けた★ 社保は「対象月（ym）の 社会保険料率」・所得税は「所得税額表の YYYY年分（基準）」＝別々に 見る */
const SHAHO = '社会保険料率', ZEI = '所得税額表';
const warnOf = (ym) => PW.statutoryStaleWarn({ month: ym, company: CO });
const zeiL = Math.max.apply(null, Object.keys(DN.PARAMS).filter(k => /^\d{4}$/.test(k)).map(Number));
T('★所得税の 年分が 未収録の 1月分は 黄警告（社保年度は まだ 古く ない 月）', function () {
  /* ★2026-11-02 令和9を 足したら 前提が 作れなく なった★＝所得税の 最新年（2027）が 社保の 収録（2026年度＝2027-02 まで）を 追い越し、
     2028-01 は 健保も 古い。⇒ 所得税の 新しい 年を 一時 外して「社保は 古く ない・税だけ 古い 1月」を 作る（終わったら 戻す）。
     作れなければ 赤（黙って 抜けない）。 */
  let zl = zeiL;
  const shahoFurui = (y) => SHH.getKenko('tokyo', (y + 1) + '-01').stale || SHH.getKaigo((y + 1) + '-01').stale;
  while (zl > 0 && DN.PARAMS[zl] && shahoFurui(zl)) zl--;
  if (!DN.PARAMS[zl] || shahoFurui(zl)) throw new Error('「社保は 古く ない・税だけ 古い 1月」を 作れない（収録 ' + Object.keys(DN.PARAMS).join(',') + '）');
  const hazusu = Object.keys(DN.PARAMS).filter(k => /^\d{4}$/.test(k) && Number(k) > zl);
  const okiba = {}; hazusu.forEach(k => { okiba[k] = DN.PARAMS[k]; delete DN.PARAMS[k]; });
  try {
    const ym = (zl + 1) + '-01';
    eq(SHH.getKenko('tokyo', ym).stale || SHH.getKaigo(ym).stale, false, ym + ' の 健保／介護');
    if (warnOf(ym).indexOf(ZEI + 'の ' + (zl + 1) + '年分') < 0 || warnOf(ym).indexOf(SHAHO) >= 0) throw new Error(ym + '：所得税 ' + (zl + 1) + '年分は 未収録なのに 黄警告に 所得税の 年分が 出ない か 古くない 社保と 言った（外した 年 ' + (hazusu.join(',') || 'なし') + '）');
  } finally { Object.keys(okiba).forEach(k => { DN.PARAMS[k] = okiba[k]; }); }
  if (Math.max.apply(null, Object.keys(DN.PARAMS).filter(k => /^\d{4}$/.test(k)).map(Number)) !== zeiL) throw new Error('外した 年を 戻せて いない');
});
T('★所得税の 最新年の 次の 年の 1月は（社保も 古くても）黄警告', function () {
  const ym = (zeiL + 1) + '-01';
  if (warnOf(ym).indexOf(ZEI) < 0) throw new Error(ym + '：黄警告が 出ない');
});
T('★収録の 内の 月（所得税の 最新年の 12月・健保／介護も 収録済み）は 社保・税の 黄警告を 出さない', function () {
  const ym = zeiL + '-12';
  if (SHH.getKenko('tokyo', ym).stale || SHH.getKaigo(ym).stale) return; // 社保が 先に 古い＝ここでは 見ない
  if (warnOf(ym).indexOf(ZEI) >= 0 || warnOf(ym).indexOf(SHAHO) >= 0) throw new Error(ym + '：収録の 内なのに 黄警告が 出た');
});
T('★介護だけ 古い（健保は 収録済み）時も 黄警告', function () {
  const ym = '2026-11';
  eq(SHH.getKenko('tokyo', ym).stale, false, ym + ' の 健保');
  if (warnOf(ym).indexOf(SHAHO) >= 0 || warnOf(ym).indexOf(ZEI) >= 0) throw new Error(ym + '：前提が 崩れた（何も 古く ないのに 出た）');
  const orig = SHH.getKaigo;
  SHH.getKaigo = function (x) { const r = orig.call(SHH, x); return { total: r.total, jugyoin: r.jugyoin, stale: true }; };
  try {
    if (warnOf(ym).indexOf(SHAHO) < 0) throw new Error(ym + '：介護が stale なのに 黄警告が 出ない');
    if (warnOf(ym).indexOf(ZEI) >= 0) throw new Error(ym + '：介護だけ 古い のに 所得税額表と 言っている');
  } finally { SHH.getKaigo = orig; }
});

/* ★2026-11-06 候補⑥ 雇用保険だけ 古い（労働保険年度が 収録の 外）時も 黄警告★
   前は 雇用保険を 見ず、2027-04〜 は 黙って 令和8年度の 雇用保険料率で 計算していた。健保・介護・最賃は 一時 古くない 事に して 雇用だけを 見る。 */
T('★雇用保険だけ 古い（2027-04＝令和9年度 未収録）時も 黄警告・収録の 内（2027-03）は 出ない', function () {
  const keep = { k: SHH.getKenko, g: SHH.getKaigo, s: SAI.saiteiStale };
  SHH.getKenko = function () { return Object.assign({}, keep.k.apply(this, arguments), { stale: false }); };
  SHH.getKaigo = function () { return Object.assign({}, keep.g.apply(this, arguments), { stale: false }); };
  SAI.saiteiStale = function () { return false; };
  try {
    eq(KOYO.employStale('2027-04'), true, '前提：令和9年度の 雇用保険料率は 未収録');
    const w = warnOf('2027-04');
    if (w.indexOf('雇用保険料率') < 0) throw new Error('2027-04：雇用保険が 未収録なのに 黄警告に 雇用保険料率が 出ない＝' + w);
    if (w.indexOf(SHAHO) >= 0) throw new Error('2027-04：古く ない 社保と 言っている＝' + w);
    if (w.indexOf('は未収録の年度です') < 0) throw new Error('「は未収録の年度です」が 消えた');
    if (warnOf('2027-03').indexOf('雇用保険料率') >= 0) throw new Error('2027-03（令和8年度）なのに 雇用保険料率と 言っている');
  } finally { SHH.getKenko = keep.k; SHH.getKaigo = keep.g; SAI.saiteiStale = keep.s; }
});

// ── provenance に「実際に選ばれた年度」が出ること ──
T('provenance に実行時に選ばれた年度/率が出る（切替が効いているか出力で確認できる）', function () {
  const s = snap('2026-06');
  eq(s.kenko.nendo, '令和8年度');
  eq(s.koyo.fy, 2026);
  eq(s.saitei.chingin, 1226);
  eq(s.ym, '2026-06');
});

// ── 未反映の法改正が毎回出力に載ること（watch） ──
T('★watch: 賃金要件の撤廃(2026-10-01 施行)を 反映済みと 出す＝未反映の 字を 残さない', function () {
  const w = run('2026-06').provenance.watch;
  const t = w.find(x => /賃金要件/.test(x.item));
  if (!t) throw new Error('賃金要件の watch が無い');
  if (t.item.indexOf(SK.wageReqText()) < 0) throw new Error('★watchの見出しが lib の実額から組み立てられていない: ' + t.item);
  if (!/令和8年10月1日/.test(t.when)) throw new Error('撤廃の日が書かれていない: ' + t.when);
  if (!/^反映済/.test(t.status) || t.status.indexOf('2026-10') < 0) throw new Error('反映済みと 切替点が書かれていない: ' + t.status);
  if (/未反映|null のまま|撤廃予定|未確定|までに再照合/.test(JSON.stringify(t))) throw new Error('★古い事実が残っている: ' + JSON.stringify(t));
  if (!/nenkin\.go\.jp/.test(t.source)) throw new Error('出典URLが無い: ' + t.source);
  // いつ・何を実測して・どう確かめ直すかまで出る（次の人が同じ所を叩ける）
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t.recheckedAt || '')) throw new Error('再照合した日が無い: ' + t.recheckedAt);
  if (!/e-Gov/.test(t.finding || '')) throw new Error('★何を実測したかが書かれていない: ' + t.finding);
  if (!/check-wage88k-removal/.test(t.howToRecheck || '')) throw new Error('★確かめ直す道具が書かれていない: ' + t.howToRecheck);
  const k = w.find(x => /企業規模/.test(x.item));
  if (!k || !/令和9年10月 36人以上/.test(k.when)) throw new Error('企業規模の段階引下げが書かれていない');
});
T('★現行の適用拡大要件が law に実数で出て、その実数が lib と同じ物から来ている', function () {
  const t = op.law.tekiyoKakudai;
  // ★「文に数字が出ている」だけでなく ★lib の値と一致している★ ことまで見る（文だけ取り残されない）
  if (t.current.indexOf(SK.weekReqText()) < 0) throw new Error('週の要件: ' + t.current);
  if (/88,000/.test(t.current)) throw new Error('★2026-10 に無くなった賃金要件が残っている: ' + t.current);
  if (t.current.indexOf(String(SK.TOKUTEI_MIN_NOW) + '人以上') < 0) throw new Error('人数の要件: ' + t.current);
  if (t.current.indexOf('20時間') < 0) throw new Error('★実数が出ていない: ' + t.current);
  if (!/nenkin\.go\.jp/.test(t.source)) throw new Error('出典URL: ' + t.source);
});
T('★賃金要件の撤廃点＝2026-10（厚年法12条1項5号・健保法3条1項9号の 2026-10-01 施行版）', function () {
  eq(SK.WAGE_88K_REMOVED_YM, '2026-10', '★切替点');
  eq(SK.wageReqActive('2026-09'), true, '前月は課す');
  eq(SK.wageReqActive('2026-10'), false, '当月から課さない');
});
T('★law は領域ごとに年度を持つ（1枚の札で貼らない）＋全領域に出典URLがある', function () {
  const L = op.law;
  /* ★札は lib から 作る（打ち込まない）★＝lib の年度と 合っている事だけ 見る */
  /* ★予定の間は 札にも「・予定」が 付く（2026-09-12）★ */
  eq(L.saiteiChingin.nendo, '令和' + (SAI.NENDO_YEAR - 2018) + '年度（' + SAI.todofuken.tokyo.hatsuko + ' 発効'
     + (SAI.HATSUKO_MITEI ? '・予定' : '') + '）');
  if (/令和9/.test(L.saiteiChingin.nendo)) throw new Error('未確定の令和9年度最賃を書いてはいけない');
  if (!/令和8年分/.test(L.incomeTax.nendo)) throw new Error('所得税: ' + L.incomeTax.nendo);
  if (!/令和8年度/.test(L.shahoKenko.nendo)) throw new Error('健保: ' + L.shahoKenko.nendo);
  for (const k of ['incomeTax', 'shahoKenko', 'shahoKosei', 'kaigo', 'shienkin', 'koyo', 'saiteiChingin', 'roukiho', 'tekiyoKakudai']) {
    if (!/^https:\/\//.test(L[k].source || '')) throw new Error(k + ' に出典URLが無い: ' + L[k].source);
  }
});

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
