/* shoyo-zero-ue.test.mjs — ★0円に 直して 確定し直した人の 前の 賞与の 行が 残らない★（SHOYO-ZERO-UE・jsdom）
 * 元の 穴＝200,000円で 確定→0円で 確定し直しても 倉庫の 行は 200,000円の まま（年調・累計・労働保険に 残る）。全員 0円だと 釦も 消えた。
 * ★0と 打った 人だけ★＝欄が 空の 人は 触らない（同じ 月に 2組に 分けて 払う 会社）。
 * 正解は 手計算：東京・2026-07・甲・扶養0・30歳・課税200,000・前月（社保後）220,000
 *   社保＝9,850＋230＋18,300＋1,000＝29,380／源泉＝(200,000−29,380)×4.084%＝6,968／手取り 163,652
 * 使い方: node kyuyo/tests/shoyo-zero-ue.test.mjs ／ --self-test（1つずつ 壊して 赤を 確かめる） */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
const ME = fileURLToPath(import.meta.url), ROOT = path.join(path.dirname(ME), '..', '..');
const KOWASU = [
  ['決め1 空の 人も 0円に する（2組払いを 消す）', ["/^[0０]+$/.test(", "/^[0０]*$/.test("]],
  ['決め1 課税の 追加が 在る 人も 0円に する', ["return !(byKazei(e)>0) && /^[0０]+$/", "return /^[0０]+$/"]],
  ['決め1 もう 0円の 行にも 書く', ["return zeroUchi(e) && gyouAru(by[e.id]); });", "return zeroUchi(e) && !!by[e.id]; });"]],
  ['決め1 行の 無い 人にも 書く', ["return zeroUchi(e) && gyouAru(by[e.id]); });", "return zeroUchi(e); });"]],
  ['決め3 総支給', ["shikyuTotal:0, kazei:0,", "shikyuTotal:1, kazei:0,"]],
  ['決め3 課税', ["shikyuTotal:0, kazei:0,", "shikyuTotal:0, kazei:1,"]],
  ['決め3 手取り', ["kazei:0, net:0, confirmed:true", "kazei:0, net:1, confirmed:true"]],
  ['決め3 確定済み', ["net:0, confirmed:true, hyojun:0", "net:0, confirmed:false, hyojun:0"]],
  ['決め3 標準賞与額', ["confirmed:true, hyojun:0,", "confirmed:true, hyojun:1,"]],
  ['決め3 源泉', ["hikazei:false}], tax:0, siTotal:0,", "hikazei:false}], tax:1, siTotal:0,"]],
  ['決め3 社保の 計', ["tax:0, siTotal:0, si:{", "tax:0, siTotal:1, si:{"]],
  ['決め3 社保の 内訳', ["si:{ health:0, kaigo:0, pension:0, employ:0 }", "si:{ health:0, kaigo:0, pension:1, employ:0 }"]],
  ['決め3 支給の 項目', ["shikyu:[{label:'賞与',value:0,hikazei:false}]", "shikyu:[{label:'賞与',value:1,hikazei:false}]"]],
  ['決め4 確定が 読まずに 出る', ["if(!iru && gamen!=='input'){ dasu(); return; }", "if(!iru){ dasu(); return; }"]],
  ['決め4 行を 渡さない', ["dasu(gamen==='input'?gyou:undefined);", "dasu();"]],
  ['決め5 比べない', ["&& gamen==='input' && !zeroOnaji(miseta, gyou)", "&& false"]],
  ['決め5 札が 読めて いなくても 進む', ["if(!bmOnaji(fuda) || fuda.k!=='gyou') return false;", "if(!bmOnaji(fuda) || fuda.k!=='gyou') return true;"]],
  ['決め5 札を 読み直さない', ["naze='kawatta'; _bmBan++; }", "naze='kawatta'; }"]],
  ['決め5 月給の 行と 比べる', ["r.data.kind==='bonus' && String(r.data.confirmed)!=='false'; }); }\n  function zeroHito", "String(r.data.confirmed)!=='false'; }); }\n  function zeroHito"]],
  ['決め5 下書きの 行も 見る', ["r.data.kind==='bonus' && String(r.data.confirmed)!=='false'; }); }\n  function zeroHito", "r.data.kind==='bonus'; }); }\n  function zeroHito"]],
  ['決め5 ほかの 月の 行も 見る', ["return r && r.ym===ym && r.data", "return r && r.data"]],
  ['決め6 送信中でも 始める', ["if(bmToriMachi(gamen) || bmOkuriMachi(gamen)) return;", "if(bmToriMachi(gamen)) return;"]],
  ['決め6 読む 間に 出た 便を 見ない', ["&& !bmOkuriMachi(gamen)) dasu(", ") dasu("]],
  ['決め7 全員 0円だと 釦が 出ない', ["if(!_bmBtn.aru && !n) return '';", "if(!_bmBtn.aru) return '';"]],
  ['決め7 人数を 言わない', ["((n&&!_bmBtn.tome)?", "(false?"]],
  ['決め7 札が 着いても 釦を 差し替えない', ["if(waku && waku._btn!==btn){", "if(false){"]],
  ['決め8 空の 人の 字', ["（今の欄は空です。0円に直す時は 0 と入れて確定）", "（今の欄は空です）"]],
  ['決め8 0の 人の 字', ["if(zeroUchi(e)) tsuki='（確定すると 0円に直します）';", "if(false) tsuki='';"]],
  ['決め8 0円の 行の 字', ["return { k:'sumi', html:'確定済み：賞与 ¥0' };", "return { k:'sumi', html:'確定済み：手取り ¥0' };"]],
  ['決め9 保存の 失敗を 黙る', ["dept:(e.dept||'') }, 'bonus')\n        .catch(saveFailed));\n    });", "dept:(e.dept||'') }, 'bonus')\n        .catch(function(){}));\n    });"]],
];
if (process.argv.includes('--self-test')) {
  const hashiru = (i) => new Promise((r) => { const p = spawn(process.execPath, [ME], { env: { ...process.env, SZ_KOWASU: String(i) } }); let o = ''; p.stdout.on('data', (d) => { o += d; }); p.stderr.on('data', (d) => { o += d; }); p.on('close', (c) => r({ c, o })); });
  let warui = 0, tsugi = 0;
  await Promise.all([0, 1, 2, 3].map(async () => { while (tsugi < KOWASU.length) { const i = tsugi++; const { c, o } = await hashiru(i); const aka = (o.match(/✗/g) || []).length;
    const ok = c === 1 && aka > 0 && o.includes('★おわり★'); if (!ok) warui++; console.log((ok ? '  ✓ 赤に なった（' + aka + '）：' : '  ✗ 見逃し exit=' + c + '：') + KOWASU[i][0] + (ok ? '' : '\n' + o.slice(-600))); } }));
  console.log('[shoyo-zero-ue] 壊し ' + KOWASU.length + '・見逃し ' + warui); process.exit(warui ? 1 : 0);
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
const T = (n, c, m) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (m !== undefined ? ' — ' + String(m).slice(0, 300) : '')); if (KI != null) { console.log('★おわり★ 壊しは 最初の 赤で 足りる'); process.exit(1); } } };
const A = win.__PAYSLIP_TEST;
/* 出た ファイルの 中身を 握る（全銀＝本物の build の 返り／Excel＝渡した 表） */
const mado = () => { const o = [...doc.querySelectorAll('.ui-modal-ov')]; const t = o.map((x) => x.textContent).join(' '); o.forEach((x) => x.remove()); return t; };
const mk = (id, x) => Object.assign(A.defEmp(), { id, name: '試し' + id, base: '300000', pref: '東京', birthYmd: '1996-01-15', joinYmd: '2020-04-01', fuyou: 0 }, x || {});
const J = (x) => JSON.parse(JSON.stringify(x)), YM = '2026-07', M = '220000';
/* ═ 倉庫の 代わり＝行を 持ち、送りと 読みを 1本ずつ 握れる ═ */
let souko = new Map(), kaita = [], web = [], okuri = 0, nigiri = null, fudaNigiri = null, yomu = null, ochiru = false;
const S = win.Store = win.Store || {};
const gyouZen = () => [...souko.entries()].map(([k, d]) => { const [ym, id] = k.split('|'); return { ym, employee_id: id, data: J(d) }; });
S.kakuKuchi = () => 'u1';
S.getPayslipsTashika = (a, b) => (yomu ? yomu() : Promise.resolve()).then(() => gyouZen().filter((r) => r.ym >= a && r.ym <= b));
S.bonusKakuteiOf = (ym) => { const r = gyouZen().filter((x) => x.ym === ym && x.data.kind === 'bonus' && String(x.data.confirmed) !== 'false'); return (fudaNigiri ? fudaNigiri() : Promise.resolve()).then(() => ({ uid: 'u1', rows: r })); };
/* ★月給の 自動保存も 同じ 口を 通る★＝数えて 握るのは 賞与だけ（本物の 数え shoyoOkuri と 同じ） */
S.savePayslip = (ym, id, d, kind) => { if (kind !== 'bonus') return Promise.resolve(true); okuri++; kaita.push(id); const de = J({ ...d, kind });
  const p = (nigiri ? nigiri() : Promise.resolve()).then(() => { if (ochiru) throw new Error('落ちた'); souko.set(ym + '|' + id + '|' + kind, de); return true; });
  const h = () => { okuri--; }; p.then(h, h); return p; };
S.shoyoOkuri = () => ({ okuri, tori: 0 });
S.publishMeisai = (items) => { web.push(items.length); return Promise.resolve(items.length); };
const kazei = (v) => ({ label: '特別賞与', value: String(v) }), hika = (v) => ({ label: '見舞', value: String(v), hikazei: true });
const by = () => A.state.bonus.byEmp;
/* 札の［もう一度］を 押す＝読み直し */
const yominaosu = () => { const b = doc.createElement('button'); b.setAttribute('data-bmieru-mou', ''); doc.querySelector('#scr-input').appendChild(b); b.click(); b.remove(); };
const kesuMado = () => { mado(); doc.querySelectorAll('.toast').forEach((x) => { x.textContent = ''; }); };
const hajime = async (hito, o = {}) => { if (!o.nokosu) souko = new Map(); kaita = []; web = []; okuri = 0; nigiri = fudaNigiri = yomu = null; ochiru = false;
  for (const [k, d] of Object.entries(o.gyou || {})) souko.set(k, d);
  A.state._souko = 'ok'; A.state.month = YM; A.state.employees = Object.keys(hito).map((i) => mk(i, (o.emp || {})[i]));
  A.state.bonus = { payYm: YM, payDay: '2026-07-10', byEmp: J(hito) };
  A.state.inputMode = 'bonus'; doc.querySelectorAll('.screen.active').forEach((e) => e.classList.remove('active')); doc.querySelector('#scr-input').classList.add('active');
  A.byMidoku(); await A.bonusYomu(); yominaosu(); A.bonusEgaku(true); await machi(25); kesuMado(); };
const kaku = async () => { A.bonusEgaku(true); await machi(25); };
const btn = () => doc.querySelectorAll('[data-confirm-bonus]'), btnJi = () => (btn()[0] ? btn()[0].textContent : '（無し）');
const fuda = (id) => doc.querySelector('#bonus-view [data-bmieru="' + id + '"]').textContent;
const osu = async (o = {}) => { kaita = []; web = []; if (!btn()[0] || btn()[0].disabled) return '押せない'; btn()[0].click(); if (o.sugu) return '';
  for (let i = 0; i < 200 && doc.querySelector('.kt-ooi'); i++) await machi(5); await machi(25); return mado(); };
const d = (id, kind = 'bonus') => souko.get(YM + '|' + id + '|' + kind);
const gaku = (id) => { const x = d(id); return x ? x.shikyuTotal + '/' + x.net : 'なし'; };
const ZERO = (id) => ({ kind: 'bonus', name: '試し' + id, shikyuTotal: 0, kazei: 0, net: 0, confirmed: true, hyojun: 0, shikyu: [{ label: '賞与', value: 0, hikazei: false }], tax: 0, siTotal: 0, si: { health: 0, kaigo: 0, pension: 0, employ: 0 }, dept: '' });
const onaji = (x, y) => { const s = (o) => JSON.stringify(Object.keys(o || {}).sort().map((k) => [k, o[k]])); return s(x) === s(y); };
const A2 = () => ({ amount: '200000', prevAfter: M, ytd: '0' });
const naosu = async (id, x) => { Object.assign(by()[id], x); await kaku(); };
const KAWATTA = '画面が変わりました';

/* 1 a「0」・b 200,000 */
await hajime({ a: A2(), b: A2() }); await osu();
T('1 1回目の 確定＝a・b とも 200,000／163,652', gaku('a') === '200000/163652' && gaku('b') === '200000/163652', gaku('a') + ' ' + gaku('b'));
T('1 前の 行の 税 6,968・社保 29,380', d('a') && d('a').tax === 6968 && d('a').siTotal === 29380);
T('1 直す 前＝札は 額だけ・釦は 今の 字', fuda('a') === '確定済み：手取り ¥163,652' && btnJi() === 'この賞与を確定（年調・台帳に反映）', fuda('a') + btnJi());
const nendo = () => A.byHyou(gyouZen(), '2026-08').ytd.a;   /* 8月の 賞与から 見た 健保 573万の 累計 */
T('1 直す 前の 年度の 賞与累計＝200,000', nendo() === 200000, nendo());
await naosu('a', { amount: '0' });
T('1 a に 0＝札「確定すると 0円に直します」・釦「0円に直す 1名」', fuda('a') === '確定済み：手取り ¥163,652（確定すると 0円に直します）' && btnJi() === 'この賞与を確定（年調・台帳に反映）・0円に直す 1名', fuda('a') + btnJi());
{ const j = await osu(); T('1 a の 行が 全部 0円・b は 163,652', onaji(d('a'), ZERO('a')) && gaku('b') === '200000/163652', JSON.stringify(d('a')) + j); }
T('1 直した 後の 札＝「賞与 ¥0」だけ・釦は 元の 字', fuda('a') === '確定済み：賞与 ¥0' && btnJi() === 'この賞与を確定（年調・台帳に反映）', fuda('a') + btnJi());
T('1 直した 後の 年度の 賞与累計＝0', nendo() === 0, nendo());
await osu(); T('1 もう一度 確定＝既に 0円の a には 書かない', kaita.join() === 'b', kaita.join());
await naosu('a', { amount: '200000' }); await osu(); T('1 a を 200,000へ 戻して 確定＝163,652', gaku('a') === '200000/163652', gaku('a'));
/* 2 全員 0 */
await naosu('a', { amount: '0' }); await naosu('b', { amount: '０' });
T('2 全員 0円＝釦が 1つ 出る・「0円に直す 2名」・押せる', btn().length === 1 && !btn()[0].disabled && btnJi() === 'この賞与を確定（0円に直す 2名）', btn().length + btnJi());
await osu(); T('2 全員 0円に なる・釦は 消える', onaji(d('a'), ZERO('a')) && onaji(d('b'), ZERO('b')) && btn().length === 0, gaku('a') + gaku('b') + btnJi());
/* 3 ★2組払い★ */
await hajime({ a: A2(), b: { amount: '', prevAfter: M, ytd: '0' } }); await osu(); await naosu('a', { amount: '' }); await naosu('b', { amount: '200000' });
T('3 空の a の 札＝0と 入れて 確定', fuda('a') === '確定済み：手取り ¥163,652（今の欄は空です。0円に直す時は 0 と入れて確定）' && !btnJi().includes('0円に直す'), fuda('a') + btnJi());
await osu(); T('3 ★a は 200,000／163,652の まま・b 163,652・書いたのは b だけ', gaku('a') === '200000/163652' && gaku('b') === '200000/163652' && kaita.join() === 'b', gaku('a') + gaku('b') + kaita);
/* 4 空＋控除だけ／空＋非課税だけ／読めない 字 */
for (const [na, x] of [['控除 5,000だけ', { addKojo: [{ label: '貸付', value: '5000' }] }], ['非課税 10,000だけ', { addShikyu: [hika(10000)] }], ['読めない 字', { amount: 'なし' }]]) {
  await hajime({ a: A2(), b: A2() }); await osu(); await naosu('a', { amount: '', ...x }); await osu(); T('4 空＋' + na + '＝行は そのまま', gaku('a') === '200000/163652' && kaita.join() === 'b', gaku('a') + kaita); }
/* 5 「0」＋控除／「0」＋非課税／「0」＋課税の 追加 */
for (const [na, x] of [['控除 5,000', { addKojo: [{ label: '貸付', value: '5000' }] }], ['非課税 10,000', { addShikyu: [hika(10000)] }]]) {
  await hajime({ a: A2(), b: A2() }); await osu(); await naosu('a', { amount: '0', ...x }); await osu(); T('5 「0」＋' + na + '＝行は 全部 0円', onaji(d('a'), ZERO('a')), JSON.stringify(d('a'))); }
await hajime({ a: { amount: '0', prevAfter: M, ytd: '0', addShikyu: [kazei(200000)] } }); await osu(); await osu();
T('5 「0」＋課税の 追加＝200,000の 行の まま（0円に しない）・1人 1回', gaku('a') === '200000/163652' && kaita.join() === 'a', gaku('a') + kaita);
/* 6 行の 無い 人・下書きの 行・ほかの 月・月給の 行 */
await hajime({ a: { amount: '0', prevAfter: M, ytd: '0' }, b: A2() }); await osu(); T('6 行の 無い 人の「0」＝行は 増えない', !d('a') && kaita.join() === 'b', kaita.join());
const MAE = { ...ZERO('a'), shikyuTotal: 200000, kazei: 200000, net: 163652 };
await hajime({ a: { amount: '0', prevAfter: M, ytd: '0' }, b: A2() }, { gyou: { [YM + '|a|bonus']: { ...MAE, confirmed: false } } });
{ const j = await osu(); T('6 下書きの 行＝触らない・止まらない', gaku('a') === '200000/163652' && d('a').confirmed === false && kaita.join() === 'b', kaita + j); }
await hajime({ a: { amount: '0', prevAfter: M, ytd: '0' }, b: A2() }, { gyou: { '2026-06|a|bonus': MAE, [YM + '|a|monthly']: { kind: 'monthly', confirmed: true, shikyuTotal: 300000, kazei: 255000, net: 250000 } } });
{ const j = await osu(); T('6 先月の 賞与と 今月の 月給の 行＝触らない・止まらない', kaita.join() === 'b' && !d('a') && d('a', 'monthly').net === 250000 && souko.get('2026-06|a|bonus').net === 163652, kaita + j); }
await hajime({ a: { amount: '0', prevAfter: M, ytd: '0' } }, { gyou: { [YM + '|a|monthly']: { kind: 'monthly', confirmed: true, shikyuTotal: 300000, kazei: 255000, net: 250000 }, [YM + '|a|bonus']: MAE } });
await osu(); T('6 同じ 月に 月給の 行が 在る「0」の 人＝賞与だけ 0円', onaji(d('a'), ZERO('a')) && d('a', 'monthly').net === 250000, gaku('a'));
/* 7 ★2台★ 札は「行なし」・押した 後の 読みに a 200,000 */
await hajime({ a: { amount: '0', prevAfter: M, ytd: '0' }, b: A2() }); souko.set(YM + '|a|bonus', MAE);
{ const j = await osu(); T('7 2台＝書いた 行 0・公開 0・「画面が変わりました」', kaita.length === 0 && web.length === 0 && j.includes(KAWATTA), kaita + '|' + web + j);
  T('7 札が 読み直されて「0円に直します」', fuda('a').includes('0円に直します') && btnJi().includes('0円に直す 1名'), fuda('a') + btnJi());
  await osu(); T('7 もう一度 押すと 0円', onaji(d('a'), ZERO('a')) && gaku('b') === '200000/163652', gaku('a')); }
/* 8 札が まだ 読めて いない 時は 止める */
await hajime({ a: { amount: '0', prevAfter: M, ytd: '0' }, b: A2() }, { gyou: { [YM + '|a|bonus']: MAE } });
{ let hanasu; const h = new Promise((r) => { hanasu = r; }); fudaNigiri = () => h; yominaosu(); await machi(10);
  T('8 札を 読む 間＝釦に 人数を 足さない', !btnJi().includes('0円に直す'), btnJi());
  const j = await osu(); T('8 札が 読めて いない＝1行も 書かない', kaita.length === 0 && j.includes(KAWATTA), kaita + j);
  hanasu(); await machi(25); T('8 札が 遅れて 着いても 釦は 1つ・「0円に直す 1名」', btn().length === 1 && btnJi().includes('0円に直す 1名'), btn().length + btnJi()); }
/* 9 ★送信中★ */
await hajime({ a: A2(), b: A2() });
{ let hanasu; const h = new Promise((r) => { hanasu = r; }); nigiri = () => h; await osu(); const n1 = kaita.length; await naosu('a', { amount: '0' });
  const j = await osu(); T('9 1回目の 便が 着く 前＝始めない・字', n1 === 2 && kaita.length === 0 && j.includes('前の確定の送信が 終わっていません'), n1 + '|' + kaita + j);
  nigiri = null; hanasu(); await machi(25); await osu(); T('9 着いた 後に 押すと 0円', onaji(d('a'), ZERO('a')), gaku('a')); }
await hajime({ a: A2() }); { let hanasu; const h = new Promise((r) => { hanasu = r; }); yomu = () => h; await osu({ sugu: 1 }); await machi(10); okuri = 1; hanasu(); await machi(40); const j = mado();
  T('9 読む 間に ほかの 便が 出た＝始めない', kaita.length === 0 && j.includes('前の確定の送信が 終わっていません'), kaita + j); okuri = 0; }
/* 10 読めない・全員 手入力・業務委託 */
await hajime({ a: { amount: '0', prevAfter: M, ytd: '0' }, b: A2() }, { gyou: { [YM + '|a|bonus']: MAE } }); yomu = () => Promise.reject(new Error('落ちた'));
{ const j = await osu(); T('10 読めない＝書いた 行 0・公開 0・字', kaita.length === 0 && web.length === 0 && j.includes('まだ出していません'), kaita + j); }
await hajime({ a: { amount: '200000' } }, { emp: { a: { employmentType: 'contractor' } } }); await osu(); T('10 業務委託だけ＝読んで 確定できる', d('a') && d('a').shikyuTotal === 200000, gaku('a'));
await naosu('a', { amount: '0' }); await osu(); T('10 業務委託を 0円に 直す', onaji(d('a'), ZERO('a')), JSON.stringify(d('a')));
/* 11 「0」の まま 開き直す→確定で 0・空の 人は 残る */
await hajime({ a: A2(), b: A2() }); await osu(); await hajime({ a: { amount: '0', prevAfter: M, ytd: '0' }, b: { amount: '', prevAfter: M, ytd: '0' } }, { nokosu: 1 });
await osu(); T('11 開き直した 後も a は 0円・空の b は そのまま', onaji(d('a'), ZERO('a')) && gaku('b') === '200000/163652', gaku('a') + gaku('b'));
/* 12 0円の 行の 保存が 落ちたら 言う */
await hajime({ a: { amount: '0', prevAfter: M, ytd: '0' } }, { gyou: { [YM + '|a|bonus']: MAE } });
{ const kazu = () => (doc.body.textContent.match(/保存できませんでした/g) || []).length, n0 = kazu(); ochiru = true; const j = await osu(); await machi(1500);
  T('12 保存が 落ちた＝行は そのまま・「保存できませんでした」が 増える', gaku('a') === '200000/163652' && kaita.join() === 'a' && kazu() > n0, n0 + '→' + kazu() + j); }
console.log('★おわり★ ' + pass + ' 緑・' + fail + ' 赤'); process.exit(fail ? 1 : 0);
