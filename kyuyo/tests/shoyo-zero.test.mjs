/* shoyo-zero.test.mjs — ★賞与額が 0円で 追加支給だけの 人が、確定・振込・届から 黙って 落ちない★（SHOYO-ZERO・jsdom）
 * 元の 穴＝公開と 紙は 手取り 163,652円で 出るのに、倉庫の 行も 振込も 無く 警告も 無かった。
 * 判じは 2つ＝払う 人 shoyoAru（非課税の 追加も）→振込／課税の 人 byKazei>0→確定・届。
 * 正解は 手計算：東京・2026-07・甲・扶養0・30歳・課税200,000・前月（社保後）220,000
 *   社保＝9,850＋230＋18,300＋1,000＝29,380／源泉＝(200,000−29,380)×4.084%＝6,968／手取り 163,652（非課税10,000を 足すと 173,652）
 * 使い方: node kyuyo/tests/shoyo-zero.test.mjs ／ --self-test（口を 1つずつ 前の 形に 戻して 赤を 確かめる） */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
const ME = fileURLToPath(import.meta.url), ROOT = path.join(path.dirname(ME), '..', '..');
const GAKU = 'num(bonusEntry(e).amount)>0';
const KOWASU = [
  ['カードを 開く', ["(shoyoAru(e)?' open':'')", "(num(en.amount)>0?' open':'')"]],
  ['カードの 手取り（非課税だけ）', ["teMitei=c.taxMitei && !(shoyoAru(e) && !(byKazei(e)>0));", "teMitei=c.taxMitei;"]],
  ['確定の 枠', ["var anyBonus=byZaiseki().some(function(e){ return byKazei(e)>0; });", "var anyBonus=byZaiseki().some(function(e){ return " + GAKU + "; });"]],
  ['確定の 枠を 払う 人で 出す', ["var anyBonus=byZaiseki().some(function(e){ return byKazei(e)>0; });", "var anyBonus=byZaiseki().some(shoyoAru);"]],
  ['確定釦の 灰色', ["return !!zeiWake(e,computeBonus(e)); });", "return computeBonus(e).taxMitei && " + GAKU + "; });"]],
  ['札：行なし', ["if(!gyou) return byKazei(e)>0 ?", "if(!gyou) return " + GAKU + " ?"]],
  ['札：行あり', ["if(!shoyoAru(e)) tsuki=", "if(!(" + GAKU + ")) tsuki="]],
  ['札：読めない 間の 守り', ["if(!zeiWake(e,c) && !c.yomiMitei && c.net!==net)", "if(!zeiWake(e,c) && c.net!==net)"]],
  ['保存の 税の 門', ["&& byKazei(e)>0; })\n      .filter", "&& " + GAKU + "; })\n      .filter"]],
  ['行を 保存', ["if(!(byKazei(e)>0)) return;\n", "if(!(" + GAKU + ")) return;\n"]],
  ['非課税だけの 人の 行も 保存する', ["if(!(byKazei(e)>0)) return;\n", "if(!shoyoAru(e)) return;\n"]],
  ['賞与支払届', ["&& byKazei(e)>0; }).map(", "&& " + GAKU + "; }).map("]],
  ['退職日が 在る 人の 振込', ["if(!shoyoAru(e)) return 'hazusu';", "if(!(" + GAKU + ")) return 'hazusu';"]],
  ['振込', ["return bonus ? shoyoAru(e) : true;", "return bonus ? (" + GAKU + ") : true;"]],
  ['振込の 源泉未定を 非課税だけの 人にも 当てる', ["if(!yomiMi && (zeiMitei=zeiWake(e,_cb))) keisanOchi=true;", "if(_cb.taxMitei && !yomiMi){ keisanOchi=true; zeiMitei='zengetsu'; }"]],
  ['窓の 直し方を 金額だけに 戻す', ["払わない 時は 賞与額と 追加の支給項目を 空に すると、その人は", "払わない 時は 金額を 空に すると、その人は"]],
  ['画面の 直し方を 金額だけに 戻す', ["払わない 時は 賞与額と 追加の支給項目を 空に すると 振込と", "払わない 時は 金額を 空に すると 振込と"]],
];
if (process.argv.includes('--self-test')) {
  const hashiru = (i) => new Promise((r) => { const p = spawn(process.execPath, [ME], { env: { ...process.env, SZ_KOWASU: String(i) } }); let o = ''; p.stdout.on('data', (d) => { o += d; }); p.stderr.on('data', (d) => { o += d; }); p.on('close', (c) => r({ c, o })); });
  let warui = 0, tsugi = 0;
  await Promise.all([0, 1, 2, 3].map(async () => { while (tsugi < KOWASU.length) { const i = tsugi++; const { c, o } = await hashiru(i); const aka = (o.match(/✗/g) || []).length;
    const ok = c === 1 && aka > 0 && o.includes('★おわり★'); if (!ok) warui++; console.log((ok ? '  ✓ 赤に なった（' + aka + '）：' : '  ✗ 見逃し exit=' + c + '：') + KOWASU[i][0] + (ok ? '' : '\n' + o.slice(-600))); } }));
  console.log('[shoyo-zero] 壊し ' + KOWASU.length + '・見逃し ' + warui); process.exit(warui ? 1 : 0);
}
const KI = process.env.SZ_KOWASU;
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
const mk = (id, x) => Object.assign(A.defEmp(), { id, name: '試し' + id, base: '300000', pref: '東京', birthYmd: '1996-01-15', joinYmd: '2020-04-01', fuyou: 0, furiBankNo: '0001', furiBranchNo: '001', furiAccount: '1234567', furiKana: 'ﾀﾒｼ' }, x || {});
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

win.Store = win.Store || {};
const kazei = (v) => ({ label: '特別賞与', value: String(v) }), hika = (v) => ({ label: '見舞', value: String(v), hikazei: true });
const M = '220000', HITO = { a: { amount: '200000', prevAfter: M }, b: { amount: '0', prevAfter: M, addShikyu: [kazei(200000)] }, c: { amount: '', prevAfter: M, addShikyu: [kazei(200000), hika(10000)] },
  d: { amount: '', addShikyu: [hika(10000)] }, e: { amount: '' }, f: { amount: '', addShikyu: [kazei(200000)] } };
const J = (x) => JSON.parse(JSON.stringify(x));
const kumi = (ids, x = {}) => { const by = {}; for (const i of ids) by[i] = J(HITO[i]); oku([...ids].map((i) => mk(i, x[i])), by); };
const nyuryoku = async () => { A.state.inputMode = 'bonus'; doc.querySelector('#scr-input').classList.add('active'); A.byMidoku(); await A.bonusYomu(); A.bonusEgaku(true); await machi(20); mado(); };
const kakutei = () => doc.querySelector('[data-confirm-bonus]'), todoke = () => doc.querySelector('[data-bonus-harau]');
const kado = (id) => doc.querySelector('#bonus-view [data-ba="' + id + '"]').closest('.acc');
let gyou = [];
win.Store.savePayslip = (ym, id, d, kind) => { gyou.push({ ym, id, d: J(d), kind }); return Promise.resolve(true); };
const hozon = async () => { gyou = []; await Promise.all(await A.saveBonusPayslips()); return mado(); };
win.Store.getPayslipsTashika = () => Promise.resolve([]);

/* 1 a〜e＝行 3本・振込 4人・届 3人 */
kumi('abcde'); await nyuryoku();
T('確定の 釦と 届の 釦が 出る・押せる', kakutei() && !kakutei().disabled && todoke(), kakutei() && kakutei().textContent);
T('カードの 手取り＝163,652／163,652／173,652／10,000', ['a', 'b', 'c', 'd'].map((i) => kado(i).querySelector('.acc-net').textContent.replace(/[^0-9,]/g, '')).join() === '163,652,163,652,173,652,10,000', ['a', 'b', 'c', 'd'].map((i) => kado(i).querySelector('.acc-net').textContent).join('|'));
T('d の 下の 手取りも 10,000・「まだ 出せません」が 無い', /10,000/.test(kado('d').querySelector('.calc-line.net.tot').textContent) && !kado('d').textContent.includes('まだ 出せません'), kado('d').querySelector('.calc-line.net.tot').textContent);
T('カードが 開いて いるのは 払う a〜d だけ', ['a', 'b', 'c', 'd', 'e'].map((i) => kado(i).classList.contains('open')).join() === 'true,true,true,true,false');
T('札（行なし）＝課税の a・b・c だけ「未確定」', ['a', 'b', 'c', 'd', 'e'].map((i) => A.bmFuda(A.state.employees.find((e) => e.id === i), null).html).join() === '未確定,未確定,未確定,,');
{ const j = await hozon(), r = (i) => (gyou.find((x) => x.id === i) || { d: {} }).d;
  T('行は a・b・c の 3本だけ', gyou.map((x) => x.id).join() === 'a,b,c' && gyou.every((x) => x.kind === 'bonus' && x.ym === '2026-07'), gyou.map((x) => x.id).join() + j);
  T('行の net＝163,652／163,652／173,652', [r('a').net, r('b').net, r('c').net].join() === '163652,163652,173652', JSON.stringify([r('a').net, r('b').net, r('c').net]));
  T('行の 総支給／課税＝200,000/200,000・200,000/200,000・210,000/200,000', ['a', 'b', 'c'].map((i) => r(i).shikyuTotal + '/' + r(i).kazei).join() === '200000/200000,200000/200000,210000/200000');
  T('行の 源泉 6,968・社保 29,380・標準賞与額 200,000', ['a', 'b', 'c'].every((i) => r(i).tax === 6968 && r(i).siTotal === 29380 && r(i).hyojun === 200000), JSON.stringify(r('b')));
  T('行の 支給の 先頭は 賞与（b・c は 0）・追加と 非課税の 印が 残る', JSON.stringify(r('c').shikyu) === JSON.stringify([{ label: '賞与', value: 0, hikazei: false }, { label: '特別賞与', value: 200000, hikazei: false }, { label: '見舞', value: 10000, hikazei: true }]), JSON.stringify(r('c').shikyu));
  for (const i of ['a', 'b', 'c']) { const e = A.state.employees.find((x) => x.id === i); T('札（行あり）' + i + '＝額だけ・「違います」「空です」が 無い', /確定済み：手取り/.test(A.bmFuda(e, { data: r(i) }).html) && !/今の欄/.test(A.bmFuda(e, { data: r(i) }).html), A.bmFuda(e, { data: r(i) }).html); }
  const E = (i) => A.state.employees.find((x) => x.id === i);
  T('札＝行と 額が 違えば「違います」・空の 人は「空です」', A.bmFuda(E('b'), { data: { net: 1 } }).html.includes('違います') && A.bmFuda(E('e'), { data: { net: 1 } }).html.includes('空です')); }
{ const h = A.bonusHarauRows(); T('届＝a・b・c の 3人・どれも 200,000', h.map((x) => x.name + x.tsuka).join() === '試しa200000,試しb200000,試しc200000', JSON.stringify(h.map((x) => [x.name, x.tsuka]))); }
{ const z = await osu(A.downloadZengin), x = await osu(A.downloadFuriExcel), t = z.zen[0] ? z.zen[0].text : '';
  T('全銀＝4人・合計 510,956円', z.zen.length === 1 && t.includes('000004000000510956') && (t.match(/0000163652/g) || []).length === 2 && t.includes('0000173652') && t.includes('0000010000'), z.ji + t.slice(-300));
  T('Excel＝163,652・163,652・173,652・10,000・合計 510,956', x.exc.length === 1 && JSON.stringify(x.exc[0][0].aoa.slice(1).map((r) => r[8])) === '[163652,163652,173652,10000,510956]', JSON.stringify(x.exc).slice(0, 300)); }
/* 2 b だけ・d だけの 会社 */
kumi('b'); await nyuryoku(); T('b だけの 会社＝確定の 釦と 届が 出る', kakutei() && !kakutei().disabled && todoke());
kumi('d'); await nyuryoku(); T('d だけの 会社＝確定の 釦は 出ない', !kakutei());
{ await hozon(); const z = await osu(A.downloadZengin); T('d だけの 会社＝行 0本・届 0人・振込は 10,000円', gyou.length === 0 && A.bonusHarauRows().length === 0 && z.n === 1 && z.zen[0].text.includes('000001000000010000'), z.ji); }
/* 3 f＝前月が 無い 追加だけの 人が 居れば 全員 止まる */
kumi('af'); await nyuryoku(); T('f が 居る＝確定の 釦は 灰色・「1名の 源泉が」', kakutei().disabled && kakutei().textContent.includes('1名の 源泉が 決まっていません'), kakutei().textContent);
{ const j = await hozon(); T('f が 居る＝保存の 口を 直に 呼んでも 行 0本・窓', gyou.length === 0 && j.includes('確定できません'), gyou.length + j);
  const z = await osu(A.downloadZengin); T('f が 居る＝振込も 0件・名前', z.n === 0 && z.ji.includes('試しf'), z.ji); }
/* 4 支給日の 後に 退職する b は 振込に 入る */
kumi('b', { b: { taishokuYmd: '2026-07-20' } }); { const z = await osu(A.downloadZengin); T('支給日の 後に 退職＝振込に 入る', z.n === 1 && z.zen[0].text.includes('000001000000163652'), z.ji); }
/* 5 支給日の 前に 退職・額と 追加の 両方＝両方 空に するまで 止まる */
{ kumi('ab', { b: { taishokuYmd: '2026-07-05' } }); const en = A.state.bonus.byEmp.b; Object.assign(en, { amount: '200000', addShikyu: [kazei(10000)] });
  const JI = '払わない 時は 賞与額と 追加の支給項目を 空に すると';
  let z = await osu(A.downloadZengin); A.renderFuri(); const g = doc.querySelector('#scr-furikomi').textContent;
  T('支給日の 前に 退職＝0件・窓と 画面の 直し方が 同じ 字', z.n === 0 && z.ji.includes(JI) && g.includes(JI), z.ji);
  en.amount = ''; z = await osu(A.downloadZengin); T('額だけ 空＝まだ 止まる', z.n === 0 && z.ji.includes(JI), z.ji);
  en.addShikyu = []; z = await osu(A.downloadZengin); T('追加も 空＝ファイルが 出る（a だけ）・届からも 外れる', z.n === 1 && z.zen[0].text.includes('000001000000163652') && A.bonusHarauRows().map((x) => x.name).join() === '試しa', z.ji); }
/* 6 前月を 読めない 間は「違います」と 言わない */
{ kumi('ab'); win.Store.getPayslipsTashika = () => Promise.reject(new Error('落ちた')); await nyuryoku();
  const E = A.state.employees, h = E.map((e) => { A.state.bonus.byEmp[e.id].prevAfter = ''; return A.bmFuda(e, { data: { net: 163652 } }).html; });
  T('（作り物の 確かめ）読めない', A.byNakami().k === 'ng' && E.every((e) => A.computeBonus(e).yomiMitei));
  T('読めない 間の 札＝「違います」が 1人も 出ない', h.every((t) => t.includes('163,652') && !t.includes('今の欄')), h.join('|')); }
console.log('★おわり★ [shoyo-zero] ' + (fail ? '赤 ' + fail : '緑（' + pass + '本）')); process.exit(fail ? 1 : 0);
