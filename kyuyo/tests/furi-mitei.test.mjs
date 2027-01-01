/* furi-mitei.test.mjs — ★賞与の 源泉所得税が 決まらない 人が 1人でも 居たら、振込ファイル（全銀・振込一覧Excel）を 作らない★（FURI-MITEI・jsdom）
 * 元の 穴＝前月に 在籍していて 前月の 給与が 無い 人は 源泉0円の まま 170,620円で 銀行の ファイルに 出て いた（正しくは 163,652円）。
 * 正解は 手計算：東京・2026-07・甲・扶養0・30歳・賞与200,000・前月（社保後）220,000
 *   社保＝健保9,850＋支援金230＋厚年18,300＋雇用1,000＝29,380／源泉＝(200,000−29,380)×4.084%＝6,968／手取り 163,652
 * 使い方: node kyuyo/tests/furi-mitei.test.mjs ／ --self-test（1つずつ 本当に 壊して 赤を 確かめる） */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
const ME = fileURLToPath(import.meta.url), ROOT = path.join(path.dirname(ME), '..', '..');
/* 壊し＝[名前, 元の 字, 替える 字]…（どれも ちょうど 1か所 在る 事も 確かめる） */
const OKI = "    if(furiZeiTomeru(mode)) return;\n", OKI_X = "    if(furiZeiTomeru(furiMode())) return;\n";
const YOBI = `    furiKeisanOchiKaku(mode, (mode==='bonus' && !sumi)?function(){ bonusTashikame(E,'furi',function(){ downloadZengin(true); }); }:dasu);`,
  YOBI_X = `    furiKeisanOchiKaku(furiMode(), (furiMode()==='bonus' && !sumi)?function(){ bonusTashikame(E,'furi',function(){ downloadFuriExcel(true); }); }:dasu);`;
const KOWASU = [
  ['源泉の 未定を 見ない（元の 穴）', ["if(_cb.taxMitei && !yomiMi){", "if(false){"]],
  ['釦を 灰色に しない', ["    if(zei.length){\n", "    if(false){\n"]],
  ['画面の 名指しを 出さない', ["furiZeiJi(tr).forEach(", "[].forEach("]],
  ['画面で 2つの 訳を 混ぜる', ["!t.yomiMitei && !t.zeiMitei;});", "!t.yomiMitei;});"]],
  ['全銀の 止めを 日付や 番号の 後に 戻す', [OKI, '']],
  ['Excel の 止めを 空の 確かめの 後に 戻す', [OKI_X, '']],
  ['全銀の 歯止めを 2つとも 外す', [OKI, ''], [YOBI, "    dasu();"]],
  ['Excel の 歯止めを 2つとも 外す', [OKI_X, ''], [YOBI_X, "    dasu();"]],
  ['業務委託も 止める', ["var taxMitei = !_contractor && (", "var taxMitei = ("], ["(_cb.noPrev && !_cb.szMissing)", "(_cb.noPrev)"]],
  ['部品が 無い 訳を 前月の 訳に する', ["?'zengetsu':'buhin'", "?'zengetsu':'zengetsu'"]],
  ['振込の 画面の 0の 案内を 前の 字に 戻す', ["賞与の入力画面で入れてください（前月に給与を払っていないか、社会保険料を引くと 0円以下になる人は 0）", "賞与の入力画面で入れてください（前月に給与を払っていない人だけ 0）"]],
  ['赤い箱の 0の 案内を 前の 字に 戻す', ["確定できません。</b>前月に給与を払っていないか、社会保険料を引くと 0円以下になる人は 0", "確定できません。</b>前月に給与を払っていない人だけ 0"]],
  ['手取りの 所の 案内を 前の 字に 戻す', ["上の 赤い箱に 入れてください（前月に給与を払っていないか、社会保険料を引くと 0円以下になる人は 0）", "上の 赤い箱に 入れてください（前月に給与を払っていない人だけ 0）"]],
  ['説明の 案内を 前の 字に 戻す', ["<b>月額表</b>で計算します。前月に給与を払っていないか、社会保険料を引くと 0円以下になる人は 0", "<b>月額表</b>で計算します。前月に給与を払っていない人は 0"]],
  ['赤い箱に「振込も」を 戻す', ["<b>入れるまで 確定できません。</b>", "<b>入れるまで 確定も振込も できません。</b>"]],
  ['賞与が 空の 人にも「できません」と 書く', ["'+(byKazei(e)>0?'<b>入れるまで", "'+(true?'<b>入れるまで"]],
];
if (process.argv.includes('--self-test')) {
  const hashiru = (i) => new Promise((r) => { const p = spawn(process.execPath, [ME], { env: { ...process.env, FM_KOWASU: String(i) } }); let o = ''; p.stdout.on('data', (d) => { o += d; }); p.stderr.on('data', (d) => { o += d; }); p.on('close', (c) => r({ c, o })); });
  let warui = 0, tsugi = 0;
  await Promise.all([0, 1, 2, 3].map(async () => { while (tsugi < KOWASU.length) { const i = tsugi++; const { c, o } = await hashiru(i); const aka = (o.match(/✗/g) || []).length;
    const ok = c === 1 && aka > 0 && o.includes('★おわり★'); if (!ok) warui++; console.log((ok ? '  ✓ 赤に なった（' + aka + '）：' : '  ✗ 見逃し exit=' + c + '：') + KOWASU[i][0] + (ok ? '' : '\n' + o.slice(-600))); } }));
  console.log('[furi-mitei] 壊し ' + KOWASU.length + '・見逃し ' + warui); process.exit(warui ? 1 : 0);
}
const KI = process.env.FM_KOWASU;
const { JSDOM } = createRequire(pathToFileURL(path.join(ROOT, 'package.json')))('jsdom');
const file = path.join(ROOT, 'kyuyo/index.html'), html = fs.readFileSync(file, 'utf8');
const dom = new JSDOM(html.replace(/<script[\s\S]*?<\/script>/g, ''), { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/kyuyo/index.html' });
const win = dom.window, doc = win.document;
win.fetch = () => Promise.reject(new Error('no net')); win.alert = () => {}; win.scrollTo = () => {}; win.print = () => {};
win.URL.createObjectURL = () => 'blob:x'; win.URL.revokeObjectURL = () => {}; win.HTMLAnchorElement.prototype.click = () => {};
let APPJI = '';
for (const m of html.matchAll(/<script src="([^"]+)"><\/script>/g)) {
  const src = m[1].split('?')[0], base = src.split('/').pop();
  if (/^https?:/.test(src) || ['supa-config.js', 'auth.js', 'env-badge.js', 'rakunally-login.js'].includes(base)) continue;
  const p = path.resolve(path.dirname(file), src); if (!fs.existsSync(p)) continue;
  let code = fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
  if (base === 'app.js') for (const k of KOWASU) for (const [a, b] of k.slice(1)) {
    if (KI == null && code.split(a).length !== 2) { console.log('✗ ★壊す 所が 1か所で ない★ ' + k[0]); process.exit(2); }
    if (KI != null && k === KOWASU[KI]) code = code.split(a).join(b);
  }
  if (base === 'app.js') APPJI = code;
  const el = doc.createElement('script'); el.textContent = code; doc.body.appendChild(el);
}
const machi = (ms) => new Promise((r) => setTimeout(r, ms));
await machi(300);
let pass = 0, fail = 0;
const T = (n, c, m) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (m !== undefined ? ' — ' + String(m).slice(0, 300) : '')); } };
const A = win.__PAYSLIP_TEST;
/* 出た ファイルの 中身を 握る（全銀＝本物の build の 返り／Excel＝渡した 表） */
let zen = [], exc = [];
const build0 = win.Zengin.build; win.Zengin.build = function () { const r = build0.apply(this, arguments); zen.push(r); return r; };
win.PayslipXlsx.downloadSheets = (s) => { exc.push(s); };
const mado = () => { const o = [...doc.querySelectorAll('.ui-modal-ov')]; const t = o.map((x) => x.textContent).join(' '); o.forEach((x) => x.remove()); return t; };
const mk = (id, x) => Object.assign(A.defEmp(), { id, name: '試し' + id, base: '300000', pref: 'tokyo', birthYmd: '1996-01-15', joinYmd: '2020-04-01', fuyou: 0, furiBankNo: '0001', furiBranchNo: '001', furiAccount: '1234567', furiKana: 'ﾀﾒｼ' }, x || {});
const oku = (emps, by, mode) => {
  Object.assign(A.state.company, { name: '試しの会社', furiCode: '0000000001', furiName: 'ﾀﾒｼ', furiBankNo: '0001', furiBranchNo: '001', furiAccount: '1234567' });
  A.state.month = '2026-07'; A.state.printMode = mode || 'bonus'; A.state.employees = emps;
  A.state.bonus = { payYm: '2026-07', payDay: '2026-07-10', byEmp: by };
};
/* ★振込の 画面を 開いてから 押す★＝賞与の ファイルは 最後に 描いた 額と 比べてから 出る（YOMI-KARA-2D-1b） */
const hiraku = () => { doc.querySelectorAll('.screen.active').forEach((e) => e.classList.remove('active')); doc.querySelector('#scr-furikomi').classList.add('active'); };
const gamen = async () => { hiraku(); A.renderFuri(); for (let i = 0; i < 40 && /読み込み中/.test(doc.querySelector('#b-furixlsx').textContent); i++) { await machi(10); A.renderFuri(); } mado();
  const z = doc.querySelector('#b-zengin'), x = doc.querySelector('#b-furixlsx');
  return { z: z.textContent, x: x.textContent, zh: z.disabled, xh: x.disabled, ji: [...doc.querySelectorAll('#furi-box .cr-warn')].map((e) => e.textContent).filter((t) => /⚠/.test(t)) }; };
const osu = async (f) => { await gamen(); zen = []; exc = []; f(); await machi(5); for (let i = 0; i < 200 && doc.querySelector('.kt-ooi'); i++) await machi(10); if (doc.querySelector('.kt-ooi')) throw new Error('読み直しが 終わらない'); await machi(5); return { n: zen.length + exc.length, zen, exc, ji: mado() }; };
const MAE = { amount: '200000', prevAfter: '220000' }, NASHI = { amount: '200000' };
const ZERO = '前月に給与を払っていないか、社会保険料を引くと 0円以下になる人は 0';
const ZG = '給与が無く、源泉所得税が決まりません', DASU = [['全銀', A.downloadZengin], ['Excel', A.downloadFuriExcel]];

/* 1 そろっていれば 手計算の 額が ★ファイルの 中身★に 出る */
oku([mk('A'), mk('B')], { A: MAE, B: MAE });
{ const g = await gamen(); T('そろっていれば 釦が 押せる', !g.zh && !g.xh && g.ji.length === 0, JSON.stringify(g));
  const z = await osu(A.downloadZengin), x = await osu(A.downloadFuriExcel);
  T('全銀に 2人とも 163,652円', z.zen.length === 1 && (z.zen[0].text.match(/0000163652/g) || []).length === 2 && z.zen[0].text.includes('000002000000327304'), z.ji);
  T('Excel に 2人とも 163,652円・合計 327,304円', x.exc.length === 1 && JSON.stringify(x.exc[0][0].aoa.slice(1).map((r) => r[8])) === '[163652,163652,327304]', JSON.stringify(x.exc).slice(0, 300)); }
/* 2 1人でも 未定なら どちらも 作らない・名前と 直し方を 言う（4つの 組×2つの 釦） */
const kumi = [
  ['未定 1人だけ', [mk('B')], { B: NASHI }],
  ['そろった人＋未定', [mk('A'), mk('B')], { A: MAE, B: NASHI }],
  ['未定＋別の人の 口座の 番号違い', [mk('A', { furiAccount: '765-4321' }), mk('B')], { A: MAE, B: NASHI }],
  ['引いた後が 0円より 少ない 未定', [mk('B')], { B: { amount: '200000', addKojo: [{ name: '試し', value: '900000' }] } }],
];
for (const [na, e, by] of kumi) {
  oku(e, by); const g = await gamen();
  if (na.startsWith('引いた後')) T('（作り物の 確かめ）差引が 0円以下', A.buildTransfers('bonus')[0].amount <= 0, A.buildTransfers('bonus')[0].amount);
  T(na + '＝釦は 2つとも 灰色・「1名の源泉が未定」', g.zh && g.xh && g.z.includes('1名の源泉が未定') && g.x.includes('1名の源泉が未定'), JSON.stringify(g));
  T(na + '＝画面に 名前と 前月（2026-06）の 訳が 1行だけ', g.ji.filter((t) => t.includes('試しB') && t.includes('前月（2026-06）の' + ZG) && t.includes(ZERO)).length === 1 && !g.ji.some((t) => t.includes('計算できなかった')), g.ji.join('|'));
  for (const [b, f] of DASU) { const r = await osu(f);
    T(na + '＝' + b + 'を 直に 呼んでも 0件・名前と 訳の 窓', r.n === 0 && r.ji.includes('試しB') && r.ji.includes(ZG) && r.ji.includes('作りません') && !/口座を|対象が/.test(r.ji), r.n + '件 ' + r.ji); }
}
/* 3 出口：前月の額を 入れる・0 を 入れる・今月入社・業務委託・賞与が 空の人 は 止めない */
const deru = async (na, e, by, kin) => { oku(e, by); const g = await gamen(), z = await osu(A.downloadZengin), x = await osu(A.downloadFuriExcel);
  T(na + '＝止めない・両方 出る', !g.zh && !g.xh && z.n === 1 && x.n === 1 && (!kin || z.zen[0].text.includes(kin)), JSON.stringify(g) + z.ji + x.ji); };
await deru('前月を 後から 入れた', [mk('A'), mk('B')], { A: MAE, B: MAE }, '0000163652');
await deru('前月に 払っていない 人が 0 を 入れた', [mk('B', { joinYmd: '2026-06-28' })], { B: { amount: '200000', prevAfter: '0' } });
await deru('今月 入社した 人', [mk('B', { joinYmd: '2026-07-01' })], { B: NASHI });
await deru('業務委託', [mk('B', { employmentType: 'contractor' })], { B: NASHI }, '0000200000');
await deru('賞与が 空で 前月も 無い 人が 居るだけ', [mk('A'), mk('B')], { A: MAE, B: { amount: '' } }, '0000163652');
/* 4 名前は 3名まで＋ほか◯名 */
oku(['B', 'C', 'D', 'E'].map((i) => mk(i)), { B: NASHI, C: NASHI, D: NASHI, E: NASHI });
{ const g = await gamen(), z = await osu(A.downloadZengin); T('4名 未定＝3名まで＋ほか1名・釦は 4名', g.ji.length === 1 && g.ji[0].includes('試しB・試しC・試しDほか1名') && g.z.includes('4名の源泉が未定') && z.ji.includes('ほか1名'), JSON.stringify(g) + z.ji); }
/* 5 訳が 2つ（月額表が 無くて 特例が 計算できない／前月が 無い）＝訳ごとに 1行 */
{ const SZ = win.ShoyoZei, c0 = SZ.calcBonusTax; SZ.calcBonusTax = function (o) { const r = c0.apply(this, arguments); return o && o.prevSalary === 1 ? { special: true, tax: 0 } : r; };
  oku([mk('B'), mk('C')], { B: NASHI, C: { amount: '200000', prevAfter: '1' } });
  const g = await gamen(), x = await osu(A.downloadFuriExcel); SZ.calcBonusTax = c0;
  T('訳が 2つ＝2行・それぞれの 名前', g.ji.length === 2 && g.ji.some((t) => t.includes('試しB') && t.includes(ZG)) && g.ji.some((t) => t.includes('試しC') && t.includes('部品が読み込めていません')), g.ji.join('|'));
  T('窓も 2つの 訳・0件', x.n === 0 && x.ji.includes('試しB は 前月') && x.ji.includes('試しC は 税金を計算する部品'), x.ji); }
/* 6 計算の 部品が 丸ごと 無い＝部品の 訳（前月を 入れても 直らないので 前月とは 言わない） */
{ const SZ = win.ShoyoZei; oku([mk('B')], { B: NASHI }); await gamen(); win.ShoyoZei = undefined; const g = await gamen(); win.ShoyoZei = SZ;
  T('部品が 無い＝開き直しの 案内だけ', g.ji.length === 1 && g.ji[0].includes('開き直して') && !g.ji[0].includes(ZG), g.ji.join('|')); }
/* 7 入力画面の 赤い箱＝課税の 賞与が 在る 人だけ「確定できません」・追加支給だけの 人も 嘘に ならない（振込の 事は 振込の 画面が 言う） */
{ oku([mk('B'), mk('C'), mk('D')], { B: NASHI, C: { amount: '' }, D: { amount: '', addShikyu: [{ label: '寸志', value: '50000' }] } }); await gamen(); A.state.inputMode = 'bonus'; doc.querySelector('#scr-input').classList.add('active'); A.bonusEgaku(true); await machi(20);
  const hako = [...doc.querySelectorAll('#bonus-view .cr-warn')].map((e) => e.textContent).filter((t) => t.includes('未取得です'));
  T('入力画面＝赤い箱は 3つ・「確定できません」と 0の 案内は 賞与の 在る 人と 追加支給だけの 人', hako.length === 3 && hako.map((t) => t.includes('入れるまで 確定できません。' + ZERO + ' を入れてください')).join() === 'true,false,true' && !hako.some((t) => /赤で止めません|振込/.test(t)), hako.length + ' ' + hako.join('|'));
  const shita = doc.querySelector('#bonus-view').textContent; T('手取りの 所も 同じ 0の 案内', shita.includes('上の 赤い箱に 入れてください（' + ZERO + '）'), shita.slice(0, 200)); }
{ oku([mk('A'), mk('D')], { A: MAE, D: { amount: '', addShikyu: [{ label: '寸志', value: '50000' }] } }); await gamen(); A.state.inputMode = 'bonus'; doc.querySelector('#scr-input').classList.add('active'); A.bonusEgaku(true); await machi(20); mado();
  const k = doc.querySelector('[data-confirm-bonus]'); const os = !k.disabled; k.dispatchEvent(new win.MouseEvent('click', { bubbles: true })); await machi(20); const m = mado();
  T('追加支給だけの 未定の 人が 居る＝確定を 押すと 本当に 止まる', os && m.includes('確定できません') && m.includes('1名'), m); }
T('0の 案内は 4か所とも 同じ 字・説明にも「0円以下も同じ」', APPJI.split(ZERO).length === 5 && !APPJI.includes('払っていない人だけ') && APPJI.includes('● 前月に給与が無い（社会保険料を引くと 0円以下も同じ）、または'), APPJI.split(ZERO).length - 1);
/* 8 月次は 変わらない */
{ oku([mk('B')], { B: NASHI }, 'monthly'); const g = A.buildTransfers('monthly'); T('月次の 振込＝賞与の 未定で 止めない', g.length === 1 && !g[0].keisanOchi && !g[0].zeiMitei, JSON.stringify(g[0] && { k: g[0].keisanOchi, z: g[0].zeiMitei })); }
console.log('★おわり★ [furi-mitei] ' + (fail ? '赤 ' + fail : '緑（' + pass + '本）')); process.exit(fail ? 1 : 0);
