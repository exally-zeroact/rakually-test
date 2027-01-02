/* kanpu-chingin.test.mjs — ★年末調整の還付金を 賃金から 外す★（KANPU-CHINGIN・jsdom）
 * 司さんの決め 2026-12-25＝労働保険・月額変更・算定・標準報酬の自動入力の 4か所から 外す／賃金台帳の合計は そのまま。
 * 正解は 手計算：基本給300,000・東京・月給。還付15,000を 1か月に 足すと 3か月平均は 305,000（外せば 300,000）。60,000なら 320,000。
 * 給与の行は compute と applyMigrationRows の 本物の 出しから 作る（行0本・読めない額だけ 手の行）。
 * 使い方: node kyuyo/tests/kanpu-chingin.test.mjs ／ --self-test（1つずつ 壊して 赤を 確かめる） */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
const ME = fileURLToPath(import.meta.url), ROOT = path.join(path.dirname(ME), '..', '..');
const L = 'payroll-monthly.js', P = 'app.js';
const KOWASU = [
  ['①労働保険を 戻す', P, ["var c=chinginOf(r.data), w=c.pay;", "var c=chinginOf(r.data), w=num((r.data||{}).shikyuTotal);"]],
  ['②月額変更を 戻す', P, ["pay:chinginOf(r.data).pay,", "pay:num((r.data||{}).shikyuTotal),"]],
  ['③算定を 戻す', P, ["pay:chinginOf(d).pay,", "pay:num(d.shikyuTotal),"]],
  ['④自動入力を 戻す', P, ["pay:c?String(c.pay):''", "pay:c?String(d.shikyuTotal):''"]],
  ['①で 賞与を 見ない', P, ["var c=chinginOf(r.data), w=c.pay;", "var c=(r.data||{}).kind==='bonus'?{pay:num(r.data.shikyuTotal),fumei:''}:chinginOf(r.data), w=c.pay;"]],
  ['通勤手当も 抜く', L, ["if (ji === '年末調整還付' && hik) {", "if (hik) {"]],
  ['印を 見ない', L, ["if (ji === '年末調整還付' && hik) {", "if (ji === '年末調整還付') {"]],
  ['移行の行', L, ["if (d.migrated === true) return { pay: pay, fumei: 'ikou' };", ""]],
  ['ア 行が0本', L, ["if (!rows.length && pay > 0) fumei = 'gyou';", ""]],
  ['イ 名前', L, ["KANPU_JI.test(ji) || ", ""]],
  ['イ 若年調整で 鳴る', L, ["年調(?!整)/;", "年調/;"]],
  ['ウ 印ありの 税', L, ["(hik && /税|", "(false && /税|"]],
  ['ウ 印なしでも 税1字で 鳴る', L, ["(hik && /税|", "(true && /税|"]],
  ['ウ 税込で 鳴る', L, ["|消費税|税込|税抜/g", "|消費税/g"]],
  ['エ 読めない額', L, ["pay -= v; else fumei = 'gyou';", "pay -= v;"]],
  ['知らせ①を 出さない', P, ["kanpuFumeiHTML(kanpuFumeiRoudou(sum),", "kanpuFumeiHTML([],"]],
  ['知らせ②を 出さない', P, ["kanpuFumeiHTML(kanpuFumei(rows),", "kanpuFumeiHTML([],"]],
  ['知らせ③を 出さない', P, ["note+kanpuFumeiHTML(kanpuFumei(withData),", "note+kanpuFumeiHTML([],"]],
  ['役員も 知らせる', P, ["rSet[e.id]=1; if(c.fumei) fumei.push(", "rSet[e.id]=1; } { if(c.fumei) fumei.push("]],
  ['同じ人を 2回 書く', P, ["if(!t.hito[x.id]){", "if(true){"]],
  ['4人目を 言わない', P, ["(t.na.length>3?", "(false?"]],
  ['④の 窓を toast に 戻す', P, ["if(wakaran.length) uiAlert(", "if(wakaran.length) toast("]],
  ['算定Excelの 確かめ', P, ["kanpuTashikame(kanpuFumei(withData),", "kanpuTashikame([],"]],
  ['月変Excelの 確かめ', P, ["kanpuTashikame(kanpuFumei(grows),", "kanpuTashikame([],"]],
  ['労保Excelの 確かめ', P, ["kanpuTashikame(kanpuFumeiRoudou(rsum),", "kanpuTashikame([],"]],
  ['算定CSVの 確かめ', P, ["kanpuTashikame(kanpuFumei(iru),", "kanpuTashikame([],"]],
  ['月変CSVの 確かめ', P, ["kanpuTashikame(kanpuFumei(gi),", "kanpuTashikame([],"]],
  ['キャンセルでも 出す', P, ["if(ok===true && _stateKuchi===tKuchi) dasu();", "dasu();"]],
];
if (process.argv.includes('--self-test')) {
  const hashiru = (i) => new Promise((r) => { const p = spawn(process.execPath, [ME], { env: { ...process.env, KC_KOWASU: String(i) } }); let o = ''; p.stdout.on('data', (d) => { o += d; }); p.stderr.on('data', (d) => { o += d; }); p.on('close', (c) => r({ c, o })); });
  let warui = 0, tsugi = 0;
  await Promise.all([0, 1, 2, 3].map(async () => { while (tsugi < KOWASU.length) { const i = tsugi++; const { c, o } = await hashiru(i); const aka = (o.match(/✗/g) || []).length;
    const ok = c === 1 && aka > 0 && o.includes('★おわり★'); if (!ok) warui++; console.log((ok ? '  ✓ 赤に なった（' + aka + '）：' : '  ✗ 見逃し exit=' + c + '：') + KOWASU[i][0] + (ok ? '' : '\n' + o.slice(-600))); } }));
  console.log('[kanpu-chingin] 壊し ' + KOWASU.length + '・見逃し ' + warui); process.exit(warui ? 1 : 0);
}
const KI = process.env.KC_KOWASU;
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
  if (base === 'app.js' || base === 'payroll-monthly.js') for (const k of KOWASU.filter((x) => x[1] === base)) for (const [a, b] of k.slice(2)) {
    if (KI == null && code.split(a).length !== 2) { console.log('✗ ★壊す 所が 1か所で ない★ ' + k[0]); process.exit(2); }
    if (KI != null && k === KOWASU[KI]) code = code.split(a).join(b);
  }
  const el = doc.createElement('script'); el.textContent = code; doc.body.appendChild(el);
}
const machi = (ms) => new Promise((r) => setTimeout(r, ms));
await machi(300);
let pass = 0, fail = 0;
const T = (n, c, m) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (m !== undefined ? ' — ' + String(m).slice(0, 300) : '')); if (KI != null) { console.log('★おわり★ 壊しは 最初の 赤で 足りる'); process.exit(1); } } };
const A = win.__PAYSLIP_TEST, PM = win.PayrollMonthly, J = (x) => JSON.parse(JSON.stringify(x));
const yen = (s) => String(s).replace(/[¥,]/g, '');
let deta = [], recs = [];
win.PayslipXlsx.downloadSheets = (s, o) => { deta.push({ k: 'xlsx', n: o.filename, s }); };
win.FileOut.deliver = (b, n) => { deta.push({ k: 'csv', n, b }); return Promise.resolve(); };
const S = win.Store = win.Store || {};
S.getPayslipsTashika = (a, b) => Promise.resolve(recs.filter((r) => r.ym >= a && r.ym <= b).map(J));
S.savePayslip = (ym, id, d, kind) => { recs.push({ ym, employee_id: id, data: J({ ...d, kind }) }); return Promise.resolve(true); };
const st = A.state;
const kaisha = () => Object.assign(A.defCompany(), { name: '株式会社試し', pref: 'tokyo', seiriKigou: '01-ｹｲﾄ', jigyoshoNo: '12345', zip: '100-0001', addr: '東京都千代田区1-1', nushi: '試験　太郎', tel: '03-1234-5678', baitaiTsuban: 0 });
const mk = (id, x) => Object.assign(A.defEmp(), { id, name: '試し　' + id, kana: 'ﾀﾒｼ ﾀﾛｳ', base: '300000', pref: '東京', birthYmd: '1985-05-05', joinYmd: '2015-04-01', hokenshaNo: '1', zenzenKaiteiYmd: '2025-09-01', fuyou: 0, shikyu: [],
  shaho: { henkoYm: '2026-04', fixedChanged: true, prevHyojun: 280000, months: [] } }, x || {});
/* 本物の compute の 出しから 1か月ぶんの 行（確定済み） */
const gyou = (e, ym, x) => { const m = st.month; st.month = ym; const r = A.compute(Object.assign(J(e), x || {})); st.month = m;
  return { ym, employee_id: e.id, data: J({ kind: 'monthly', confirmed: true, paymentDays: 20, name: e.name, shikyuTotal: r.shikyuTotal, genbutsuTotal: 0, shikyu: r.shikyu, kojo: r.kojo, kojoTotal: r.kojoTotal, net: r.net }) }; };
const kanpu = (ym, n) => ({ nenchoAdj: { ym, amount: -n } });
const te = (label, value, hikazei) => ({ shikyu: [hikazei ? { label, value: String(value), hikazei: true } : { label, value: String(value) }] });
const san = (e, x5) => ['2026-04', '2026-05', '2026-06'].map((ym) => gyou(e, ym, ym === '2026-05' ? x5 : null));
const mado = () => [...doc.querySelectorAll('.ui-modal-ov')].map((x) => x.textContent).join(' ');
const osuMado = async (ji) => { const b = [...doc.querySelectorAll('.ui-modal-ov button')].filter((x) => x.textContent === ji).pop(); if (b) b.click(); await machi(10); doc.querySelectorAll('.ui-modal-ov').forEach((x) => x.remove()); return !!b; };
const osu = (q) => { const b = doc.querySelector(q); if (!b) return false; b.disabled = false; b.click(); return true; };
const cho = () => doc.querySelector('#view-cho');
const hiraku = async (v) => { doc.querySelectorAll('.ui-modal-ov').forEach((x) => x.remove()); deta = []; osu('.bn[data-scr="scr-list"]'); osu('.seg-b[data-view="cho"]'); osu('[data-cho="' + v + '"]'); await machi(30); };
const shirase = () => { const x = cho().querySelector('.kanpu-fumei'); return x ? x.innerHTML.replace(/<br>/g, '|') : ''; };
const junbi = (emps, r) => { st.month = '2026-07'; st.company = kaisha(); st.employees = emps; recs = r; };
const C = (d) => PM.chinginOf(d);
const e1 = mk('a');

/* ═ 式 ═ */
T('①の月 還付15,000＝総支給315,000・賃金300,000', (() => { const d = gyou(e1, '2026-05', kanpu('2026-05', 15000)).data; return d.shikyuTotal === 315000 && C(d).pay === 300000 && C(d).fumei === ''; })());
{ const d = gyou(mk('t', { commute: '10000' }), '2026-05', kanpu('2026-05', 15000)).data; const tsukin = d.shikyu.find((s) => /通勤/.test(s.label));
  T('通勤手当10,000（非課税）は 賃金＝310,000', !!tsukin && tsukin.hikazei === true && d.shikyuTotal === 325000 && C(d).pay === 310000 && C(d).fumei === '', JSON.stringify(d.shikyu) + JSON.stringify(C(d))); }
{ const d = gyou(e1, '2026-05', { nenchoAdj: { ym: '2026-05', amount: 15000 } }).data; T('不足の徴収＝300,000のまま・知らせ無し', C(d).pay === 300000 && C(d).fumei === ''); }
const go = (label, hik) => { const d = gyou(e1, '2026-05', te(label, 15000, hik)).data; const c = C(d); return d.shikyuTotal === 315000 && c.pay === 315000 ? c.fumei : '額が違う ' + d.shikyuTotal + '/' + c.pay; };
for (const w of ['年末調整還付', '所得税還付金', '年末精算', '年調', '過不足税額', '所得税の精算', '税金の戻り', '過納税額', '年末過不足']) T('印なし「' + w + '」＝引かずに 知らせる', go(w, false) === 'gyou', go(w, false));
for (const w of ['過不足税額', '所得税の精算', '税金の戻り', '税戻り', '過納税額', '超過税額', '年末精算', '年調整分', '自動車税']) T('印あり「' + w + '」＝引かずに 知らせる', go(w, true) === 'gyou', go(w, true));
for (const w of ['若年調整手当', '定年調整給', '前年調整手当', '税務手当', '税理士手当']) T('印なし「' + w + '」＝知らせ無し', go(w, false) === '', go(w, false));
for (const w of ['経費精算', '非課税の足し', '消費税分', '交通費（税込）', '旅費（税抜）']) T('印あり「' + w + '」＝知らせ無し', go(w, true) === '', go(w, true));
T('ア 行が 0本で 額が 在る＝知らせる', C({ shikyuTotal: 300000, shikyu: [] }).fumei === 'gyou' && C({ shikyuTotal: 300000 }).pay === 300000 && C({ shikyuTotal: 0 }).fumei === '');
T('エ 還付の行の 額が 読めない＝知らせる', C({ shikyuTotal: 300000, shikyu: [{ label: '年末調整還付', hikazei: true, value: 'x' }] }).fumei === 'gyou');

/* ═ ①労働保険 ═ */
junbi([e1], [gyou(e1, '2026-05', kanpu('2026-05', 15000))]); await hiraku('roudou');
T('① 労働保険の賃金＝300,000・知らせ無し', st._roudouSum.rousaiWageTotal === 300000 && st._roudouSum.koyoWageTotal === 300000 && shirase() === '', JSON.stringify(st._roudouSum && st._roudouSum.rows[1]));
osu('[data-choxlsx="roudou"]'); await machi(10); T('① 分からない給与が 無い＝窓なしで Excel が 出る', deta.length === 1 && mado() === '', deta.length + mado());
{ const d = gyou(e1, '2026-05', kanpu('2026-05', 15000)); d.data.shikyu = d.data.shikyu.filter((s) => s.label === '年末調整還付'); d.data.shikyuTotal = 15000;
  const r = A.roudouRows([d], 2026, [e1])[1]; T('① 還付だけの 月＝人数も 額も 0', r.rousaiCount === 0 && r.rousaiWage === 0 && r.fumei.length === 0, JSON.stringify(r)); }
{ st.month = '2026-07'; st.company = kaisha(); st.employees = [e1]; A.ensureBonus && A.ensureBonus();
  st.bonus = Object.assign({}, st.bonus, { byEmp: { a: { amount: '200000', prevAfter: '250000', addShikyu: [{ label: '年末調整還付', value: '15000', hikazei: true }] } } });
  const c = A.computeBonus(e1); const d = { kind: 'bonus', confirmed: true, shikyuTotal: c.totalGross, shikyu: [{ label: '賞与', value: c.bonus, hikazei: false }].concat((c.addShikyu || []).map((x) => ({ label: x.label, value: x.value, hikazei: !!x.hikazei }))) };
  const r = A.roudouRows([{ ym: '2026-07', employee_id: 'a', data: d }], 2026, [e1])[3]; T('① 賞与20万＋還付15,000＝200,000', c.totalGross === 215000 && r.rousaiWage === 200000, c.totalGross + ' ' + JSON.stringify(r)); }
{ const y = mk('y', { payType: '役員', name: '役員さん' }); junbi([y, e1], [gyou(y, '2026-05', te('所得税還付金', 15000)), gyou(e1, '2026-05')]); await hiraku('roudou');
  T('① 役員だけが 分からない月＝知らせ無し', shirase() === '' && !!cho().querySelector('.dc-tab'), shirase()); }
{ const h = ['a', 'b', 'c', 'd'].map((i) => mk(i)); const r = h.map((e) => gyou(e, '2026-05', te('所得税還付金', 15000))); r.push(J(r[0])); junbi(h, r); await hiraku('roudou');
  T('① 知らせ＝3人＋ほか1人・同じ人は 1回', shirase() === '⚠ 次の給与に還付金が入っているか分かりません。この表とExcel・CSVは引く前の額です。|2026年5月　試し　a・試し　b・試し　c・ほか1人|入っていれば、年度計と保険料も変わります。', shirase());
  osu('[data-choxlsx="roudou"]'); await machi(10); T('① Excel の 前に 確かめる', deta.length === 0 && mado().includes('引く前の額のまま出しますか？'), deta.length + mado());
  await osuMado('キャンセル'); T('① キャンセル＝出ない', deta.length === 0); osu('[data-choxlsx="roudou"]'); await machi(10); await osuMado('OK'); T('① OK＝出る', deta.length === 1); }

/* ═ ②月額変更 ═ */
junbi([e1], san(e1, kanpu('2026-05', 15000))); await hiraku('gekkaku');
T('② 3か月平均＝300,000', st._gekkakuRows[0].z.avg === 300000 && shirase() === '', JSON.stringify(st._gekkakuRows[0].z));
{ junbi([e1], san(e1, te('過不足税額', 60000))); await hiraku('gekkaku'); const x = st._gekkakuRows[0];
  T('② 印なし 過不足税額60,000＝320,000・該当の まま 知らせる', x.z.avg === 320000 && x.z.eligible === true && shirase().includes('|2026年5月　試し　a|入っていれば、総計・平均・等級・該当も変わります。'), JSON.stringify(x.z) + shirase());
  osu('[data-choxlsx="gekkaku"]'); await machi(10); T('② Excel の 前に 確かめる', deta.length === 0 && mado().includes('引く前の額')); await osuMado('キャンセル'); T('② Excel キャンセル＝出ない', deta.length === 0);
  T('② CSV の 釦が 在る', osu('#b-gekkaku-csv')); await machi(10); T('② CSV の 前に 確かめる・番号も 上がらない', deta.length === 0 && mado().includes('引く前の額') && Number(st.company.baitaiTsuban) === 0, deta.length + mado());
  await osuMado('キャンセル'); T('② CSV キャンセル＝出ない・番号そのまま', deta.length === 0 && Number(st.company.baitaiTsuban) === 0);
  osu('#b-gekkaku-csv'); await machi(10); await osuMado('OK'); T('② CSV OK＝1本 出て 番号が 1つ 上がる', deta.length === 1 && deta[0].k === 'csv' && Number(st.company.baitaiTsuban) === 1, deta.length + ' ' + st.company.baitaiTsuban); }

/* ═ ③算定 ═ */
junbi([e1], san(e1, kanpu('2026-05', 15000))); await hiraku('santei');
T('③ 5月の 通貨＝300,000・知らせ無し', st._santeiRows[0].months[1].pay === 300000 && shirase() === '');
junbi([e1], san(e1, kanpu('2026-05', 60000))); await hiraku('santei');
T('③ 60,000の 還付でも 標準報酬 300,000', /300,?000/.test(cho().querySelector('.dc-tab tbody').textContent) && !/320,?000|360,?000/.test(cho().querySelector('.dc-tab tbody').textContent), cho().querySelector('.dc-tab tbody').textContent);
{ junbi([e1], san(e1, te('所得税還付金', 15000))); await hiraku('santei'); T('③ 知らせる', shirase().includes('|2026年5月　試し　a|'), shirase());
  osu('[data-choxlsx="santei"]'); await machi(10); T('③ Excel の 前に 確かめる', deta.length === 0 && mado().includes('引く前の額')); await osuMado('OK'); T('③ Excel OK＝出る', deta.length === 1);
  deta = []; T('③ CSV の 釦が 在る', osu('#b-santei-csv')); await machi(10); T('③ CSV の 前に 確かめる', deta.length === 0 && mado().includes('引く前の額') && Number(st.company.baitaiTsuban) === 0, deta.length + mado());
  await osuMado('OK'); T('③ CSV OK＝出て 番号が 1つ 上がる', deta.length === 1 && Number(st.company.baitaiTsuban) === 1); }

/* ═ 移行の行（本物の 取り込み）═ */
{ junbi([], []); st.month = '2026-06';
  A.applyMigrationRows(win.MigrateMap.parseCsv('氏名,従業員番号,生年月日,入社日,基本給,過不足税額,総支給,差引支給額\n移行 一郎,2001,1985/4/1,2015/4/1,300000,15000,315000,250000').rows); await machi(30);
  const r = recs.filter((x) => x.data.migrated === true); T('移行の 行が 1本 出来る・総額 315,000のまま', r.length === 1 && r[0].data.shikyuTotal === 315000 && C(r[0].data).pay === 315000 && C(r[0].data).fumei === 'ikou', JSON.stringify(r).slice(0, 250));
  st.month = '2026-07'; await hiraku('roudou'); T('移行＝月に 1行・名前は 出さない', shirase().includes('|' + r[0].ym.slice(0, 4) + '年' + Number(r[0].ym.slice(5)) + '月　ほかのソフトから移した給与|') && !shirase().includes('一郎'), shirase()); }

/* ═ ④標準報酬の 自動入力 ═ */
const jidou = async (x5) => { const e = mk('a'); e.shaho.mode = 'auto'; junbi([e], san(e, x5)); st.open = { a: true, Da: true, DSashaho: true }; doc.querySelectorAll('.ui-modal-ov').forEach((x) => x.remove()); A.renderEmpMaster();
  let b = doc.querySelector('.sh-mode[data-mode="teiji"]'); if (!b) { const c = doc.querySelector('.mco'); b = doc.createElement('button'); b.className = 'sh-mode'; b.dataset.mode = 'teiji'; c.appendChild(b); } b.click(); await machi(30); return st.employees[0].shaho.months.map((m) => m.pay).join(); };
{ const v = await jidou(kanpu('2026-05', 60000)); T('④ 5月＝300,000・窓なし', v === '300000,300000,300000' && mado() === '', v + mado()); }
{ const v = await jidou(te('所得税還付金', 60000)); T('④ 分からない月＝写して 閉じるまで 残る窓', v === '300000,360000,300000' && mado().includes('5月の給与に還付金が入っているか分かりません。入っていれば、4〜6月の欄の額から引いてください'), v + mado());
  await machi(2600); T('④ 2.6秒 後も 窓が 在る', mado().includes('還付金')); await osuMado('OK'); }

/* ═ 変えない物 ═ */
{ junbi([e1], [gyou(e1, '2026-05', kanpu('2026-05', 15000))]); await hiraku('daicho'); T('賃金台帳の 総支給は 還付込みの まま 315,000', /315,000/.test(cho().textContent), cho().textContent.slice(0, 300)); }

console.log('[kanpu-chingin] 緑 ' + pass + '・赤 ' + fail); console.log('★おわり★'); process.exit(fail ? 1 : 0);
