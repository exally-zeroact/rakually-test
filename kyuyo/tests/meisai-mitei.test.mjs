/* meisai-mitei.test.mjs — ★賞与の 源泉所得税が 決まらない 人が 1人でも 居たら、賞与の 明細（印刷・PDF・Excel）を 作らない★（MEISAI-MITEI・jsdom）
 * 元の 穴＝前月に 在籍していて 前月の 給与が 無い 人の 明細が 源泉0円・手取り 170,620円で 出て いた（正しくは 6,968円・163,652円）。
 * 正解は 手計算（東京・2026-07・甲・扶養0・30歳）：
 *   賞与200,000・前月（社保後）220,000＝社保 9,850＋230＋18,300＋1,000＝29,380／源泉 (200,000−29,380)×4.084%＝6,968／手取り 163,652
 *   賞与1,200,000・前月 0＝社保 59,100＋1,380＋109,800＋6,000＝176,280／1,023,720÷6＝170,620／給与所得控除 170,620×30%＋6,667＝57,853／
 *     基礎控除 48,334／64,433×5.105%＝3,289.3→10円未満 四捨五入 3,290／×6＝19,740／手取り 1,003,980（令和8年分 電算機計算の 特例）
 * 使い方: node kyuyo/tests/meisai-mitei.test.mjs ／ --self-test（1つずつ 本当に 壊して 赤を 確かめる） */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
const ME = fileURLToPath(import.meta.url), ROOT = path.join(path.dirname(ME), '..', '..');
/* 壊し＝[名前, [元の 字, 替える 字]…]（どれも ちょうど 1か所 在る 事も 確かめる） */
const KOWASU = [
  ['印刷の 門を 外す', ["if(_zm.length||_om.length) return { enabled:false", "if(false) return { enabled:false"]],
  ['印刷で 計算できない 人を 見ない', ["_om=keisanOchiHito();", "_om=[];"]],
  ['Excel の 源泉の 門を 外す', ["var _zx=zeiMiteiHito(),", "var _zx=[],"]],
  ['Excel の 計算が 投げた 人の 門を 外す', ["_ox=keisanOchiHito();", "_ox=[];"]],
  ['選んだ 人だけを 見る', ["function zeiMiteiHito(){ return byZaiseki()", "function zeiMiteiHito(){ return printEmps($('#p-emp').value)"]],
  ['計算が 投げた 人も 選んだ 人だけ', ["function keisanOchiHito(){ return byZaiseki()", "function keisanOchiHito(){ return printEmps($('#p-emp').value)"]],
  ['画面の 赤い 字を 出さない', ["+furiZeiJi(zeiMiteiHito()).map(", "+[].map("]],
  ['窓の 題を 戻す', ["（'+pg.short+'）。'), pg.dai);", "（'+pg.short+'）。'));"]],
  ['紙の 源泉・控除計・手取りを 0円に 戻す', ["return zw?'—':gk(v); }", "return gk(v); }"]],
  ['部品が 無い 時の 紙の 社保を 0円に 戻す', ["return (zw&&c.szMissing)?'—':gk(v); }", "return gk(v); }"]],
  ['前月が 無いだけの 人の 社保まで「—」', ["return (zw&&c.szMissing)?'—':gk(v); }", "return zw?'—':gk(v); }"]],
  ['非課税だけの 人も 止める', ["return (byKazei(e)>0 && c.taxMitei)?", "return (c.taxMitei)?"]],
  ['月額表・部品が 無いのを 見ない', ["return (byKazei(e)>0 && c.taxMitei)?", "return (byKazei(e)>0 && c.noPrev)?"]],
  ['部品の 訳を 前月の 訳に する', ["? 'zengetsu' : 'buhin'", "? 'zengetsu' : 'zengetsu'"]],
  ['業務委託も 止める', ["var szMissing = !_contractor && !SZl;", "var szMissing = !SZl;"], ["var taxMitei = !_contractor && (", "var taxMitei = ("]],
  ['画面の 名前を そのまま 差し込む', ["margin:8px 0;color:#C0392B\">⚠ <b>'+esc(j.who)", "margin:8px 0;color:#C0392B\">⚠ <b>'+(j.who)"]],
];
if (process.argv.includes('--self-test')) {
  const hashiru = (i) => new Promise((r) => { const p = spawn(process.execPath, [ME], { env: { ...process.env, MM_KOWASU: String(i) } }); let o = ''; p.stdout.on('data', (d) => { o += d; }); p.stderr.on('data', (d) => { o += d; }); p.on('close', (c) => r({ c, o })); });
  let warui = 0, tsugi = 0;
  await Promise.all([0, 1, 2, 3].map(async () => { while (tsugi < KOWASU.length) { const i = tsugi++; const { c, o } = await hashiru(i); const aka = (o.match(/✗/g) || []).length;
    const ok = c === 1 && aka > 0 && o.includes('★おわり★'); if (!ok) warui++; console.log((ok ? '  ✓ 赤に なった（' + aka + '）：' : '  ✗ 見逃し exit=' + c + '：') + KOWASU[i][0] + (ok ? '' : '\n' + o.slice(-600))); } }));
  console.log('[meisai-mitei] 壊し ' + KOWASU.length + '・見逃し ' + warui); process.exit(warui ? 1 : 0);
}
const KI = process.env.MM_KOWASU;
const { JSDOM } = createRequire(pathToFileURL(path.join(ROOT, 'package.json')))('jsdom');
const file = path.join(ROOT, 'kyuyo/index.html'), html = fs.readFileSync(file, 'utf8');
const dom = new JSDOM(html.replace(/<script[\s\S]*?<\/script>/g, ''), { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/kyuyo/index.html' });
const win = dom.window, doc = win.document;
win.fetch = () => Promise.reject(new Error('no net')); win.alert = () => {}; win.scrollTo = () => {}; win.print = () => {};
win.URL.createObjectURL = () => 'blob:x'; win.URL.revokeObjectURL = () => {}; win.HTMLAnchorElement.prototype.click = () => {};
for (const m of html.matchAll(/<script src="([^"]+)"><\/script>/g)) {
  const src = m[1].split('?')[0], base = src.split('/').pop();
  if (/^https?:/.test(src) || ['supa-config.js', 'auth.js', 'env-badge.js', 'rakunally-login.js'].includes(base)) continue;
  const p = path.resolve(path.dirname(file), src); if (!fs.existsSync(p)) continue;
  let code = fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
  if (base === 'app.js') for (const k of KOWASU) for (const [a, b] of k.slice(1)) {
    if (KI == null && code.split(a).length !== 2) { console.log('✗ ★壊す 所が 1か所で ない★ ' + k[0]); process.exit(2); }
    if (KI != null && k === KOWASU[KI]) code = code.split(a).join(b);
  }
  const el = doc.createElement('script'); el.textContent = code; doc.body.appendChild(el);
}
const machi = (ms) => new Promise((r) => setTimeout(r, ms));
await machi(300);
let pass = 0, fail = 0;
const T = (n, c, m) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (m !== undefined ? ' — ' + String(m).slice(0, 300) : '')); } };
const A = win.__PAYSLIP_TEST;
const q = (s) => doc.querySelector(s), SZ = win.ShoyoZei, tax0 = SZ.calcBonusTax;
/* 出た 物の 中身を 握る＝Excel は 本物の 明細シートの 中身・PDF は 焼いた 紙の 字 */
let exc = [], pdf = [];
win.PayslipXlsx.download = (people, o) => { exc.push(people.map((p) => JSON.stringify(win.PayslipXlsx.meishiAOA(p, o).aoa))); };
win.html2canvas = async (el) => { pdf.push(el.textContent); return { width: 794, height: 600, toDataURL: () => 'data:image/jpeg;base64,xx' }; };
win.jspdf = { jsPDF: function () { this.addPage = this.addImage = this.save = () => {}; this.output = () => 'B'; } };
win.FileOut = { deliver: async () => {}, sharePdf: async () => ({}) };
const mado = () => { const o = [...doc.querySelectorAll('.ui-modal-ov')]; const t = o.map((x) => x.textContent).join(' '); o.forEach((x) => x.remove()); return t; };
const mk = (id, x) => Object.assign(A.defEmp(), { id, name: '試し' + id, base: '300000', pref: 'tokyo', birthYmd: '1996-01-15', joinYmd: '2020-04-01', fuyou: 0 }, x || {});
const MAE = { amount: '200000', prevAfter: '220000' }, NASHI = { amount: '200000' };
const ZG = '前月（2026-06）の給与が無く、源泉所得税が決まりません', BH = '税金を計算する部品が読み込めていません', KO = '計算が できませんでした。入力を 見直してください', DAI = '源泉所得税が決まっていない人がいます';
/* 印刷の 画面を 開き、人を 選び、Excel と 印刷の 釦を 押す（灰色は 外して 押す＝門 その物を 見る）。erabu＝'__all' か 人の 番号 */
async function osu(emps, by, erabu, o) {
  o = o || {}; Object.assign(A.state.company, { name: '試しの会社' });
  A.state.month = '2026-07'; A.state.employees = emps; A.state._printEmpId = null; A.state.onboardOutput = false; A.state.bonus = { payYm: '2026-07', payDay: '2026-07-10', byEmp: by };
  if (o.buhin === false) win.ShoyoZei = undefined; if (o.tax) SZ.calcBonusTax = o.tax;
  try {
    q('.bn[data-scr="scr-print"]').click(); q('.pmode[data-pmode="' + (o.mode || 'bonus') + '"]').click();
    for (let i = 0; i < 60 && /読み込み中/.test(q('#b-print').textContent + q('#p-stale').textContent); i++) await machi(10);
    const s = q('#p-emp'); s.value = String(erabu == null ? '__all' : erabu); s.dispatchEvent(new win.Event('change', { bubbles: true })); await machi(10);
    /* ★jsdom は srcdoc を 読まない★＝下絵が 出来た 事に する */
    const c = q('#frame').contentDocument; c.open(); c.write(q('#frame').srcdoc || ''); c.close(); if (q('#frame').onload) q('#frame').onload(); await machi(95); mado();
    const r = { kami: c.body.textContent, sen: A.buildBonusPeople(o.ochi ? [] : emps), b: q('#b-print').textContent, h: q('#b-print').disabled, aka: [...doc.querySelectorAll('#p-stale .cr-warn')].map((e) => e.textContent), html: q('#p-stale').innerHTML };
    exc = []; pdf = []; q('#b-xlsx').click(); await machi(5); r.x = exc; r.xj = mado(); r.xo = !!A.state.onboardOutput; A.state.onboardOutput = false;
    q('#b-print').disabled = false; q('#b-print').click(); await machi(20); r.p = pdf; r.pj = mado(); r.po = !!A.state.onboardOutput;
    return r;
  } finally { win.ShoyoZei = SZ; SZ.calcBonusTax = tax0; }
}
const J = (r) => JSON.stringify({ b: r.b, h: r.h, aka: r.aka, x: r.x.length, xj: r.xj, xo: r.xo, p: r.p.length, pj: r.pj, po: r.po });
/* 止まる＝釦は 灰色で ◯名・Excel も PDF も 0件・「出した」の 印なし・窓に 題と 名前と 訳・画面の 赤い 字も 同じ */
const TOMARU = (na, r, n, ji) => {
  T(na + '＝印刷の 釦は 灰色「' + n + '名の源泉が未定」', r.h && r.b === '印刷 / PDF保存（' + n + '名の源泉が未定）', J(r));
  T(na + '＝PDF 0枚・Excel 0件・「出した」の 印なし', r.p.length === 0 && r.x.length === 0 && !r.xo && !r.po, J(r));
  for (const [b, w] of [['印刷', r.pj], ['Excel', r.xj]]) T(na + '＝' + b + 'の 窓に 題・名前・訳・「作りません」', w.includes(DAI) && w.includes('この 明細は 作りません。') && ji.every((x) => w.includes(x)), w);
  T(na + '＝画面の 赤い 字も 同じ 名前と 訳', ji.every((x) => r.aka.some((a) => a.includes(x))), r.aka.join('|')); };
const DERU = (na, r, kin) => { const X = (r.x[0] || []).join(' '), P = r.p.join(' ');
  T(na + '＝止めない・Excel 1件と PDF が 出る', !r.h && r.b === '印刷 / PDF保存' && r.x.length === 1 && r.p.length > 0 && r.xo && r.po && !r.aka.some((a) => /源泉所得税が決まりません|部品/.test(a)), J(r));
  for (const k of kin || []) T(na + '＝中身に ' + k, X.includes(k.replace(/,/g, '')) && P.includes(k) && r.kami.includes(k), X.slice(0, 400) + ' ／ ' + P.slice(0, 300)); };
const gaku = (p) => { const o = {}; p.kojo.forEach((k) => { o[k.label] = k.value; }); return [o['健康保険'], o['厚生年金'], o['雇用保険'], o['源泉所得税'], p.kojoTotal, p.net]; };

/* ① ② ③ 止まる（1人だけ・混ざり・そろった 人だけを 選んだ 時も） */
{ const r = await osu([mk('B')], { B: NASHI }); TOMARU('① 未定 1人だけ', r, 1, ['試しB は ' + ZG]);
  T('⑧ 未定の 人の 紙＝源泉・控除計・手取りは「—」・社保は 数', JSON.stringify(gaku(r.sen[0])) === '[10080,18300,1000,"—","—","—"]', JSON.stringify(gaku(r.sen[0])));
  T('⑧ 下絵に 170,620 も 0円の 源泉も 無い', !r.kami.includes('170,620') && (r.kami.match(/—/g) || []).length >= 3, r.kami.slice(0, 300)); }
TOMARU('② そろった 人＋未定', await osu([mk('A'), mk('B')], { A: MAE, B: NASHI }), 1, ['試しB は ' + ZG]);
TOMARU('③ そろった 人だけを 選ぶ', await osu([mk('A'), mk('B')], { A: MAE, B: NASHI }, 0), 1, ['試しB は ' + ZG]);
TOMARU('② 追加支給だけの 未定', await osu([mk('A'), mk('D')], { A: MAE, D: { amount: '', addShikyu: [{ label: '寸志', value: '50000' }] } }), 1, ['試しD は ' + ZG]);
TOMARU('② 4名 未定', await osu(['B', 'C', 'D', 'E'].map((i) => mk(i)), { B: NASHI, C: NASHI, D: NASHI, E: NASHI }), 4, ['試しB・試しC・試しDほか1名 は ' + ZG]);
{ const r = await osu([mk('B', { name: '<i id="ana">試し</i>' })], { B: NASHI }); T('④ 画面の 名前は 字の まま（差し込まない）', !doc.querySelector('#p-stale #ana') && r.aka.some((a) => a.includes('<i id="ana">')), r.html); }
/* ④ 前月を 入れると 手計算の 額で 出る */
DERU('④ 前月を 入れた', await osu([mk('A'), mk('B')], { A: MAE, B: MAE }), ['6,968', '163,652']);
DERU('④ 1人だけ 選ぶ', await osu([mk('A'), mk('B')], { A: MAE, B: MAE }, 1), ['6,968', '163,652']);
/* ⑤ 源泉0円が 正しい 人は 止めない */
DERU('⑤ 今月 入社', await osu([mk('B', { joinYmd: '2026-07-01' })], { B: NASHI }));
DERU('⑤ 業務委託', await osu([mk('B', { employmentType: 'contractor' })], { B: NASHI }), ['200,000']);
DERU('⑤ 賞与が 空の 人が 居るだけ', await osu([mk('A'), mk('B')], { A: MAE, B: { amount: '' } }), ['163,652']);
DERU('⑤ 非課税の 追加支給だけの 人', await osu([mk('A'), mk('D')], { A: MAE, D: { amount: '', addShikyu: [{ label: '見舞金', value: '50000', hikazei: true }] } }), ['163,652']);
DERU('⑤ 業務委託＋部品なし', await osu([mk('B', { employmentType: 'contractor' })], { B: NASHI }, null, { buhin: false }), ['200,000']);
/* ⑥ 0 を 入れた＝特例の 額で 出る */
DERU('⑥ 0 を 入れた', await osu([mk('B')], { B: { amount: '1200000', prevAfter: '0' } }), ['19,740', '1,003,980']);
/* ⑦ 計算の 部品・月額表が 無い＝今月入社でも 止まる */
{ const r = await osu([mk('B', { joinYmd: '2026-07-01' })], { B: NASHI }, null, { buhin: false }); TOMARU('⑦ 今月入社＋部品なし', r, 1, ['試しB は ' + BH]);
  T('⑧ 部品なしの 紙＝社保も「—」', JSON.stringify(gaku(r.sen[0])) === '["—","—","—","—","—","—"]', JSON.stringify(gaku(r.sen[0]))); }
TOMARU('⑦ 今月入社＋月額表なし', await osu([mk('B', { joinYmd: '2026-07-01' })], { B: NASHI }, null, { tax: () => ({ special: true, tax: 0 }) }), 1, ['試しB は ' + BH]);
TOMARU('⑦ 訳が 2つ', await osu([mk('B'), mk('C')], { B: NASHI, C: { amount: '200000', prevAfter: '1' } }, null, { tax: function (o) { return o.prevSalary === 1 ? { special: true, tax: 0 } : tax0.apply(this, arguments); } }), 2, ['試しB は ' + ZG, '試しC は ' + BH]);
/* ⑧b 計算が 投げる 人が 居る＝誰を 選んでも Excel は 0件 */
{ const nageru = function (o) { if (o.prevSalary === 1) throw new Error('試しの 投げ'); return tax0.apply(this, arguments); }, hito = [mk('A'), mk('B')], by = { A: MAE, B: { amount: '200000', prevAfter: '1' } };
  for (const [na, e] of [['A だけ 選ぶ', 0], ['全員を 選ぶ', '__all']]) { let nage = []; const r = await osu(hito, by, e, { ochi: true, tax: nageru });
    SZ.calcBonusTax = nageru; for (const x of hito) { try { A.computeBonus(x); nage.push(0); } catch (_) { nage.push(1); } } SZ.calcBonusTax = tax0;
    T('⑧b （作り物の 確かめ）B だけ 投げる', nage.join() === '0,1', nage.join());
    T('⑧b ' + na + '＝Excel 0件・名前と 計算の 字・「出した」の 印なし', r.x.length === 0 && !r.xo && r.xj.includes('計算できない人がいます') && r.xj.includes('試しB は ' + KO) && !r.xj.includes('試しA'), J(r));
    T('⑧b ' + na + '＝PDF も 0枚・釦は 灰色で「1名の計算ができません」・名前と 計算の 字', r.p.length === 0 && !r.po && r.h && r.b.includes('1名の計算ができません') && (e === '__all' || (r.pj.includes('試しB は ' + KO) && !r.pj.includes('試しA'))), J(r));   /* 全員は 下絵も 転ぶので 窓は 出ない＝訳は 灰色の 釦の 字 */ } }
/* ⑨ 月次の 明細は 賞与の 未定で 止めない */
{ const r = await osu([mk('B', { shukkin: '20' })], { B: NASHI }, null, { mode: 'monthly' }); T('⑨ 月次＝止めない・赤い 字も 出ない', !/源泉が未定/.test(r.b) && !/源泉/.test(r.pj + r.xj + r.aka.join('')) && r.p.length > 0, J(r)); }
console.log('★おわり★ [meisai-mitei] ' + (fail ? '赤 ' + fail : '緑（' + pass + '本）')); process.exit(fail ? 1 : 0);
