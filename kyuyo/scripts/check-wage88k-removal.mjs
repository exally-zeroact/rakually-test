/* check-wage88k-removal.mjs — 社保 適用拡大の「賃金要件(月88,000円)」の切替点が 法令と合っているかを e-Gov で確かめる
 *
 * 見る所：★本則★の 厚生年金保険法12条1項5号／健康保険法3条1項9号 だけ。
 *   附則は見ない（最低賃金の減額特例の人だけに「八万八千円」が残る＝全員の要件ではない）。
 * 版ごとの判じ（号の字で）：
 *   在り＝「八万八千円」が在る／無し＝「二十時間未満」が在り「円未満」が無い／それ以外＝読めない（赤・値を勧めない）
 * 緑＝lib の切替月の前月末日に効く版が「在り」・初日に効く版が「無し」・その後の版が全部「無し」。
 * 版は law_revisions の一覧の 施行日で数え、本文は 版の番号で取る（法令の番号だけだと 404 になる事がある）。
 *
 * どこで回すか：通常のCIは --self-test だけ（外を叩かない）。実物は .github/workflows/source-urls.yml（週1＋手動）。
 * 使い方: node kyuyo/scripts/check-wage88k-removal.mjs [--json] [--strict]
 *         node kyuyo/scripts/check-wage88k-removal.mjs --self-test … 判定そのものを作り物で確かめる
 * 終了コード: 0=法令と lib が一致 / 3=★食い違う か 読めない★ / 取れない時は 0（--strict なら 4）
 */
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const require_ = createRequire(import.meta.url);

const API = 'https://laws.e-gov.go.jp/api/2';
const LAWS = [
  { key: 'kosei', label: '厚生年金保険法', id: '329AC0000000115', jo: '12', ko: '1', go: '5' },
  { key: 'kenko', label: '健康保険法', id: '211AC0000000070', jo: '3', ko: '1', go: '9' },
];
const MAE = '2026-09-30';   // 賃金要件が まだ在った日。ここに効く版から後を見る
const KOUHO = ['CurrentEnforced', 'PreviousEnforced', 'Previous', 'UnEnforced'];

/* ══ 判定（純関数・ネットに触らない）══ */
const zenjitsu = (ymd) => new Date(Date.parse(ymd + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10);

// 一覧 → 施行日ごとに1つ（同じ日は CurrentEnforced、無ければ一覧で先の物）・施行日の早い順
export function hiGoto(revisions) {
  const m = new Map();
  for (const r of revisions || []) {
    const d = r.amendment_enforcement_date;
    if (!d || KOUHO.indexOf(r.current_revision_status) < 0) continue;
    if (!m.has(d) || r.current_revision_status === 'CurrentEnforced') m.set(d, { enforce: d, revId: r.law_revision_id, status: r.current_revision_status });
  }
  return [...m.values()].sort((a, b) => (a.enforce < b.enforce ? -1 : 1));
}
// その日に効く版（施行日 <= その日 の 最後）。無ければ null
const kikuHan = (versions, ymd) => versions.filter(v => v.enforce <= ymd).pop() || null;

// 見る版＝MAE か 切替月の前月末日 の早い方に効く版から 後ろ全部
export function miruHan(versions, lib) {
  const z = lib ? zenjitsu(lib + '-01') : MAE, hi = z < MAE ? z : MAE;
  const k = kikuHan(versions, hi);
  return versions.filter(v => !k || v.enforce >= k.enforce);
}

// 法令の木（{tag,attr,children}）の ★本則★から その号の字を取る。無ければ null
export function goNoJi(law, jo, ko, go) {
  const sagasu = (n, tag, num) => {
    if (!n || typeof n !== 'object') return null;
    if (n.tag === tag && (num == null || (n.attr && n.attr.Num === num))) return n;
    for (const c of n.children || []) { const r = sagasu(c, tag, num); if (r) return r; }
    return null;
  };
  const ji = (n) => (typeof n === 'string' ? n : ((n && n.children) || []).map(ji).join(''));
  let n = sagasu(law, 'MainProvision');
  for (const [tag, num] of [['Article', jo], ['Paragraph', ko], ['Item', go]]) n = n && sagasu(n, tag, num);
  return n ? ji(n) : null;
}
export function yomu(ji) {
  if (!ji) return 'yomenai';
  if (ji.indexOf('八万八千円') >= 0) return 'ari';
  return (ji.indexOf('二十時間未満') >= 0 && ji.indexOf('円未満') < 0) ? 'nashi' : 'yomenai';
}

// versions [{enforce, state}] と lib の値 → { ok, should, wake }
export function decide(versions, libValue) {
  const lib = libValue == null ? null : libValue;
  const s = versions.slice().sort((a, b) => (a.enforce < b.enforce ? -1 : 1));
  const akai = (wake, should) => ({ ok: false, should: should || null, lib, wake });
  const warui = s.filter(v => v.state !== 'ari' && v.state !== 'nashi');
  if (!s.length || warui.length) return akai('条文が読めない版がある（' + (warui.map(v => v.enforce).join('・') || '版が0') + '）＝人が中身を見る');
  const i = s.findIndex(v => v.state === 'nashi');
  const should = i > 0 ? s[i].enforce.slice(0, 7) : null;   // 在り→無し に変わった版の 施行月
  if (!lib) return i < 0 ? { ok: true, should: null, lib, wake: 'まだ撤廃されていない' } : akai('撤廃された版がある', should);
  const mae = kikuHan(s, zenjitsu(lib + '-01')), tou = kikuHan(s, lib + '-01');
  if (!mae || mae.state !== 'ari') return akai('切替月の前月末日に効く版に 賃金要件が無い', should);
  if (tou.state !== 'nashi') return akai('切替月の初日に効く版に 賃金要件が残っている', should);
  const modori = s.find(v => v.enforce > tou.enforce && v.state !== 'nashi');
  if (modori) return akai(modori.enforce + ' の版で 賃金要件が戻っている');
  return { ok: true, should, lib, wake: '切替点と一致' };
}

/* ══ self-test ══ */
if (process.argv.includes('--self-test')) {
  let pass = 0, fail = 0;
  const T = (n, fn) => { try { fn(); pass++; console.log('  ✓ ' + n); } catch (e) { fail++; console.log('  ✗ ' + n + ' — ' + e.message); } };
  const eq = (a, b, m) => { if (a !== b) throw new Error((m ? m + ': ' : '') + `expected ${JSON.stringify(b)} got ${JSON.stringify(a)}`); };
  console.log('\n[check-wage88k-removal --self-test] 判定が正しいか（作り物で）');

  const V = (o) => Object.keys(o).map(enforce => ({ enforce, state: o[enforce] }));
  const IMA = V({ '2026-05-25': 'ari', '2026-10-01': 'nashi', '2026-12-01': 'nashi', '2028-04-01': 'nashi' });
  const akai = (vs, lib, should, m) => { const d = decide(vs, lib); eq(d.ok, false, m); eq(d.should, should, m + ' 勧める値'); };
  T('lib 2026-10・今の版 2026-12-01 → 緑', () => eq(decide(IMA, '2026-10').ok, true));
  T('lib null・2026-09・2026-11・2026-12 → 赤・勧める値は 2026-10', () => {
    [null, '2026-09', '2026-11', '2026-12'].forEach(l => akai(IMA, l, '2026-10', 'lib ' + l));
  });
  T('どの版にも在る：lib null は緑・lib 2026-10 は赤（値なし）', () => {
    const v = V({ '2026-05-25': 'ari', '2026-10-01': 'ari' });
    eq(decide(v, null).ok, true); akai(v, '2026-10', null, '在るのに切替済み');
  });
  T('後の版で条文が戻る → 赤・値は勧めない', () => akai(V({ '2026-05-25': 'ari', '2026-10-01': 'nashi', '2027-04-01': 'ari' }), '2026-10', null, '戻る'));
  T('どの版にも無い（前が見えない）・版が0 → 赤・値は勧めない', () => {
    akai(V({ '2026-10-01': 'nashi' }), null, null, 'null'); akai(V({ '2026-10-01': 'nashi' }), '2026-10', null, '2026-10'); akai([], '2026-10', null, '0');
  });
  T('読めない版が1つでも在る（取れない・号が無い・別の額）→ 赤・値は勧めない', () => {
    ['2026-05-25', '2026-10-01', '2026-12-01', '2028-04-01'].forEach(d => {
      const v = IMA.map(x => (x.enforce === d ? { enforce: d, state: 'yomenai' } : x));
      [null, '2026-10'].forEach(l => akai(v, l, null, d + ' lib ' + l));
    });
  });

  // 条文の木（実物と同じ形）
  const nd = (tag, Num, ...children) => ({ tag, attr: Num ? { Num } : {}, children });
  const law = (go5, fusoku) => nd('Law', '', nd('LawBody', '', nd('MainProvision', '', nd('Chapter', '2',
    nd('Article', '11', nd('Paragraph', '1', nd('Item', '5', '八万八千円'))),
    nd('Article', '12', nd('Paragraph', '1', nd('Item', '4', '四'), ...(go5 == null ? [] : [nd('Item', '5', nd('ItemSentence', '', nd('Sentence', '', go5)))]))))),
  nd('SupplProvision', '', nd('Article', '12', nd('Paragraph', '1', nd('Item', '5', fusoku || ''))))));
  const miru = (...a) => yomu(goNoJi(law(...a), '12', '1', '5'));
  T('号の字：在り・無し', () => {
    eq(miru('イ 二十時間未満であること。ロ 報酬が、八万八千円未満であること。'), 'ari');
    eq(miru('イ 二十時間未満であること。ロ 学校教育法に規定する生徒'), 'nashi');
  });
  T('★附則だけに「八万八千円」が在る → 無し', () => eq(miru('イ 二十時間未満であること。', '八万八千円未満であるもの'), 'nashi'));
  T('号が無い（附則に在っても）・別の額・字が変わった・取れない → 読めない', () => {
    eq(miru(null, '二十時間未満 八万八千円'), 'yomenai'); eq(miru('二十時間未満であること。九万八千円未満であること。'), 'yomenai');
    eq(miru('削除'), 'yomenai'); eq(yomu(goNoJi(null, '12', '1', '5')), 'yomenai');
  });
  T('版の一覧：過ぎた版も入る・同じ日は CurrentEnforced・見るのは前月末日に効く版から', () => {
    const R = (d, n, s) => ({ amendment_enforcement_date: d, law_revision_id: d + n, current_revision_status: s });
    const l = hiGoto([R('2027-04-01', 'x', 'UnEnforced'), R('2026-10-01', '_074', 'Previous'), R('2026-10-01', '_087', 'CurrentEnforced'),
      R('2026-08-01', 'a', 'Previous'), R('2026-04-01', 'b', 'Previous'), R('2030-01-01', 'z', 'Repeal')]);
    eq(l.map(v => v.revId).join(), '2026-04-01b,2026-08-01a,2026-10-01_087,2027-04-01x');
    eq(hiGoto([R('2026-10-01', '', 'PreviousEnforced')]).length, 1, 'PreviousEnforced');
    eq(miruHan(l, '2026-10').map(v => v.enforce).join(), '2026-08-01,2026-10-01,2027-04-01');
    eq(miruHan(l, null).length, 3); eq(miruHan(l, '2026-12').length, 3); eq(miruHan(l, '2026-08').length, 4);
  });
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
}

/* ══ 本番（e-Gov を実際に叩く）══ */
const JSON_OUT = process.argv.includes('--json');
const STRICT = process.argv.includes('--strict');   // 週1の定時(source-urls.yml)で使う＝取れない回を 赤(4)にする
const SK = require_(path.join(ROOT, 'lib/shaho-kanyu.js'));
const LIB = SK.WAGE_88K_REMOVED_YM;

async function getJson(url) {
  const res = await fetch(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(25000) });
  if (!res.ok) throw new Error('HTTP ' + res.status + ' ' + url);
  return res.json();
}

const report = { checkedAt: new Date().toISOString().slice(0, 10), lib: LIB, laws: [] };
let netError = null;
for (const law of LAWS) {
  try {
    const versions = miruHan(hiGoto((await getJson(`${API}/law_revisions/${law.id}`)).revisions), LIB);
    for (const v of versions) v.state = yomu(goNoJi((await getJson(`${API}/law_data/${v.revId}`)).law_full_text, law.jo, law.ko, law.go));
    report.laws.push({ ...law, versions, decision: decide(versions, LIB) });
  } catch (e) {
    netError = e;
    report.laws.push({ ...law, error: String(e && e.message || e) });
  }
}

if (JSON_OUT) { console.log(JSON.stringify(report, null, 2)); }
else {
  const JI = { ari: '賃金要件あり', nashi: '賃金要件なし', yomenai: '★読めない★' };
  console.log('\n[check-wage88k-removal] 賃金要件(月' + SK.WAGE_88K.toLocaleString('en-US') + '円)の切替点が法令と合っているか  ' + report.checkedAt);
  console.log('  lib(kyuyo/lib/shaho-kanyu.js) の切替点: ' + LIB);
  for (const l of report.laws) {
    console.log('\n  ── ' + l.label + ' ' + l.jo + '条' + l.ko + '項' + l.go + '号（' + l.id + '）');
    if (l.error) { console.log('    × 取得できませんでした: ' + l.error); continue; }
    for (const v of l.versions) console.log('    ' + v.enforce + ' 施行版 … ' + JI[v.state] + '（' + v.status + ' ' + v.revId + '）');
    const d = l.decision;
    console.log('    → ' + (d.ok ? '' : '★赤★ ') + d.wake + (!d.ok && d.should ? '。WAGE_88K_REMOVED_YM = \'' + d.should + '\' にする' : ''));
  }
}

const ok = report.laws.filter(l => !l.error);
if (!ok.length && STRICT) { console.log('\n★赤★ e-Govに繋がりませんでした（--strict）＝週1の 見張りは 取れない回を 緑に しない'); process.exit(4); }
if (!ok.length) { console.log('\n（e-Govに繋がりませんでした。ネットが無いだけなので赤にしません）'); process.exit(0); }
if (ok.some(l => !l.decision.ok)) {
  console.log('\n★人がやること: 条文を見て kyuyo/lib/shaho-kanyu.js の WAGE_88K_REMOVED_YM を直し、tests/shaho-kanyu.test.js の境界を測り直す。');
  process.exit(3);
}
console.log('\n法令と lib が一致');
if (netError) console.log('（一部だけ取得できませんでした: ' + netError.message + '）');
if (netError && STRICT) { console.log('★赤★ 一部が 未測定（--strict）'); process.exit(4); }
process.exit(0);
