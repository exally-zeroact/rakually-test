/* naoshi-1a.test.mjs — 確定済みの月を打ち直した時、従業員の Web明細は「直して・台帳に届いた人」の「その月」だけ出し直す
 * 直す前（c2772799）＝A 1人の打ち直しで全員を出し直す／B 台帳を待つ間に月を替えると別の月が出る／C 台帳に落ちた人の Web も新額で出る
 *   node kyuyo/tests/naoshi-1a.test.mjs
 *   node kyuyo/tests/naoshi-1a.test.mjs --waza    直しを1つずつ壊して、名指しの場面が赤になるか
 * 本物の app.js を jsdom で動かし、倉庫だけ偽物（人ごと・回ごとに遅らせる／落とす）。
 * 額は手で置いた決まった数（アプリに計算させた値と比べない）。 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { JSDOM, VirtualConsole } = require('jsdom');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WAZA = process.argv.includes('--waza');
const w = (ms) => new Promise((r) => setTimeout(r, ms));

/* 東京・月給・2026-08・手取り（資格手当を この額に 打った時） */
const K1_30 = 232570, K1_40 = 239270, K2_32 = 241190;

const APP = fs.readFileSync(ROOT + '/js/app.js', 'utf8').replace(/\r\n/g, '\n');
let app = APP;
const html = fs.readFileSync(ROOT + '/index.html', 'utf8');
const srcs = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1].replace(/\?.*$/, ''))
  .filter((s) => !/^https?:/.test(s) && !/supabase|supa-config|auth/.test(s));
if (!srcs.some((s) => s.endsWith('js/app.js'))) { console.error('✗ app.js が index.html から 読めない'); process.exit(1); }

function setup() {
  const dom = new JSDOM(html.replace(/<script[\s\S]*?<\/script>/g, ''), { runScripts: 'dangerously', url: 'http://localhost/', pretendToBeVisual: true, virtualConsole: new VirtualConsole() });
  const win = dom.window; win.fetch = () => Promise.reject(new Error('x'));
  for (const s of srcs) { const el = win.document.createElement('script'); el.textContent = s.endsWith('js/app.js') ? app : fs.readFileSync(path.join(ROOT, s), 'utf8'); win.document.body.appendChild(el); }
  const A = win.__PAYSLIP_TEST, st = A.state;
  const mk = (id, n, b) => { const e = A.defEmp(n); e.id = id; e.payType = '月給'; e.base = b; e.pref = 'tokyo'; (e.shikyu = e.shikyu || []).push({ label: '資格手当', value: '5000' }); return e; };
  st.employees = [mk('k1', '山田', '250000'), mk('k2', '佐藤', '260000'), mk('m1', '鈴木', '200000')];
  st.month = '2026-08'; st.confirmed = {}; st._naoshita = {}; A.setConfirm('k1', true); A.setConfirm('k2', true);
  const S = { led: {}, web: {}, pub: [], kai: {}, webKai: 0, ms: () => 50, webMs: () => 50, fail: () => null, webFail: () => null, ngFalse: () => false, T: [] };
  win.Store.cloudSaveState = () => Promise.resolve({ ok: true });
  win.Store.savePayslip = (ym, id, d) => {
    const n = S.kai[ym + id] = (S.kai[ym + id] || 0) + 1, e = S.fail(id, n), ng = S.ngFalse(id, n);
    return new Promise((r, j) => setTimeout(() => { if (e) return j(e); if (ng) return r({ ok: false, reason: 'held-skipped-maboroshi' }); S.led[ym + id] = d.net; r({ ok: true }); }, S.ms(id, n)));
  };
  win.Store.publishMeisai = (it) => { const n = ++S.webKai; return new Promise((r, j) => setTimeout(() => {
    const e = S.webFail(n); if (e) return j(e);
    it.forEach((x) => { S.web[x.ym + x.employeeId] = x.data.person.net; S.pub.push(x.ym + x.employeeId); }); r([]);
  }, S.webMs(n))); };
  const toast = () => ((win.document && win.document.getElementById('app-toast')) || {}).textContent || '';
  new win.MutationObserver(() => { const t = toast(); if (t && S.T[S.T.length - 1] !== t) S.T.push(t); }).observe(win.document.body, { subtree: true, childList: true, characterData: true });
  A.renderInput();
  return { win, A, st, S,
    type: (i, v) => { const r = win.document.querySelectorAll('.acc[data-i="' + i + '"] input[data-g="shikyu"][data-f="value"]'); const x = r[r.length - 1]; x.value = v; x.dispatchEvent(new win.Event('input', { bubbles: true })); },
    tsuki: (m) => { const el = win.document.querySelector('.scr-month'); el.value = m; if (el.value !== m) throw new Error('月を 選べない ' + m); el.dispatchEvent(new win.Event('change', { bubbles: true })); },
    click: () => win.document.body.click() };
}
const A8 = '2026-08', A9 = '2026-09';
const OCHI = '佐藤 は保存できませんでした';
const only = (x, ids) => x.S.pub.length > 0 && x.S.pub.every((p) => ids.includes(p));
const saigo = (x) => x.S.T[x.S.T.length - 1] || '';
const doko = (x) => JSON.stringify({ led: x.S.led, web: x.S.web, pub: x.S.pub, fuda: x.S.T });

const BAMEN = {
  '1 直した人だけ出す（印なしで基本給を変えた人・未確定の人は出さない）': async (x, ok) => {
    x.S.web[A8 + 'k2'] = 111; x.st.employees[1].base = '300000'; x.type(0, '30000'); await w(1100);
    ok('公開は k1 だけ', only(x, [A8 + 'k1'])); ok('k2 は 前のまま', x.S.web[A8 + 'k2'] === 111);
    ok('台帳も Web も 手で置いた額', x.S.led[A8 + 'k1'] === K1_30 && x.S.web[A8 + 'k1'] === K1_30);
    ok('札は1名', /1名を 直したので/.test(saigo(x)) && !/保存できません/.test(saigo(x)));
    ok('印が消える', !(x.st._naoshita[A8] || {}).k1);
  },
  '2 待つ間に月を替えて9月を打つ＝8月に8月の額だけ': async (x, ok) => {
    x.S.ms = () => 1300; x.st.confirmed[A9] = {}; x.type(0, '30000'); await w(650); x.tsuki(A9); await w(80); x.type(0, '99999'); await w(3200);
    ok('公開は 8月の k1 だけ', only(x, [A8 + 'k1'])); ok('8月の額', x.S.web[A8 + 'k1'] === K1_30 && x.S.led[A8 + 'k1'] === K1_30);
  },
  '3 k2 だけ台帳が落ちる': async (x, ok) => {
    x.S.fail = (id) => id === 'k2' ? new Error('落') : null; x.S.web[A8 + 'k2'] = 111; x.type(0, '30000'); x.type(1, '31000'); await w(1500);
    ok('公開は k1 だけ', only(x, [A8 + 'k1'])); ok('k2 の Web は 前のまま', x.S.web[A8 + 'k2'] === 111);
    ok('札に 佐藤', x.S.T.some((t) => /1名を 直したので/.test(t) && t.includes(OCHI))); ok('k2 の印は残る', !!(x.st._naoshita[A8] || {}).k2);
  },
  '4 ok:false は 届いていない': async (x, ok) => {
    x.S.ngFalse = (id) => id === 'k2'; x.type(1, '31000'); await w(1100);
    ok('公開しない', x.S.pub.length === 0); ok('名指しする', saigo(x).includes(OCHI)); ok('新しくしたと言わない', !x.S.T.some((t) => /新しくしました/.test(t)));
    x.type(0, '30000'); await w(1100);
    ok('混ざる時は k1 だけ', only(x, [A8 + 'k1']) && saigo(x).includes(OCHI));
  },
  '5 台帳が遅い時に押し続けても出る': async (x, ok) => {
    x.S.ms = () => 1500; x.type(0, '30000'); for (let i = 0; i < 7; i++) { await w(700); x.click(); }
    ok('押している間に もう出ている', x.S.web[A8 + 'k1'] === K1_30); await w(2200);
  },
  '6 打ち直しで1回目の公開だけ遅い＝今の額を読む': async (x, ok) => {
    x.S.ms = () => 1500; x.S.webMs = (n) => n === 1 ? 2500 : 50; x.type(0, '30000'); await w(700); x.type(0, '40000'); await w(4600);
    ok('Web は最後の額', x.S.web[A8 + 'k1'] === K1_40); ok('台帳も', x.S.led[A8 + 'k1'] === K1_40);
  },
  '7a 2回送って月を替え、1回目が後に返る': async (x, ok) => {
    x.S.ms = (id, n) => id === 'k1' ? (n === 1 ? 3000 : 1200) : 50; x.type(0, '30000'); await w(600); x.type(0, '40000'); await w(700); x.tsuki(A9); await w(3000);
    ok('新しい額だけ', x.S.web[A8 + 'k1'] === K1_40 && x.S.pub.length === 1 && x.S.pub[0] === A8 + 'k1');
  },
  '7b 2回目が同じ月の間に出てから月を替え、1回目が後に返る': async (x, ok) => {
    x.S.ms = (id, n) => id === 'k1' ? (n === 1 ? 3000 : 50) : 50; x.type(0, '30000'); await w(600); x.type(0, '40000'); await w(1000); x.tsuki(A9); await w(2600);
    ok('新しい額のまま', x.S.web[A8 + 'k1'] === K1_40 && x.S.pub.length === 1);
  },
  '8a 月を替え、待つ間に名簿から居なくなった': async (x, ok) => {
    x.S.ms = () => 1300; x.type(0, '30000'); await w(650); x.st.employees = x.st.employees.slice(1); x.tsuki(A9); await w(1800); ok('出さない', x.S.pub.length === 0);
  },
  '8b 月を替え、待つ間に その月の確定が外れた': async (x, ok) => {
    x.S.ms = () => 1300; x.type(0, '30000'); await w(650); delete x.st.confirmed[A8].k1; x.tsuki(A9); await w(1800); ok('出さない', x.S.pub.length === 0);
  },
  '8c 写しが作れない＝台帳は送り、Web が出ていないと言う': async (x, ok) => {
    const J = x.win.JSON.stringify; x.S.ms = () => 1300;
    x.win.JSON.stringify = function (v) { if (v && v.kind === 'monthly' && v.employeeId) throw new Error('写せない'); return J.apply(this, arguments); };
    x.type(0, '30000'); await w(650); x.tsuki(A9); await w(1500);
    ok('台帳は届く', x.S.led[A8 + 'k1'] === K1_30); ok('公開しない', x.S.pub.length === 0); ok('名指しする', x.S.T.some((t) => t.includes('山田のWeb明細は出し直せませんでした')));
  },
  '9 全員 noUser＝黙る': async (x, ok) => {
    x.S.fail = () => Object.assign(new Error('a'), { noUser: true }); x.type(0, '30000'); x.type(1, '31000'); await w(1500);
    ok('公開しない', x.S.pub.length === 0); ok('札なし', x.S.T.length === 0);
  },
  '10 待つ間に金額が読めなくなる': async (x, ok) => {
    x.S.ms = () => 1300; x.type(0, '30000'); await w(650); x.type(0, 'ー５０００'); await w(1500);
    ok('公開しない', x.S.pub.length === 0); ok('新しくしたと言わない', !x.S.T.some((t) => /新しくしました/.test(t))); ok('山田と言う', x.S.T.some((t) => /出していません.*山田/.test(t)));
  },
  '11a k2 が1回目に落ち2回目で届いた後、1回目が揃う': async (x, ok) => {
    x.S.ms = (id, n) => id === 'k1' ? (n === 1 ? 2600 : 200) : 50; x.S.fail = (id, n) => id === 'k2' && n === 1 ? new Error('落') : null;
    x.type(0, '30000'); x.type(1, '31000'); await w(900); x.type(1, '32000'); await w(3000);
    ok('k2 は 両方届いた', x.S.led[A8 + 'k2'] === K2_32 && x.S.web[A8 + 'k2'] === K2_32); ok('札に 佐藤が 出ない', !x.S.T.some((t) => t.includes(OCHI)));
  },
  '11b 同じ順で 1回目が揃う前に月を替える': async (x, ok) => {
    x.S.ms = (id, n) => id === 'k1' ? (n === 1 ? 2600 : 200) : 50; x.S.fail = (id, n) => id === 'k2' && n === 1 ? new Error('落') : null;
    x.type(0, '30000'); x.type(1, '31000'); await w(900); x.type(1, '32000'); await w(1200); x.tsuki(A9); await w(1800);
    ok('公開は 8月だけ', only(x, [A8 + 'k1', A8 + 'k2'])); ok('札に 佐藤が 出ない', !x.S.T.some((t) => t.includes(OCHI)));
  },
};

let pass = 0, fail = 0;
async function hashiru(name, damaru) {
  const x = setup(); const aka = [];
  try { await BAMEN[name](x, (t, v) => { if (v) pass++; else { fail++; aka.push(t); } if (!damaru) console.log((v ? '  ✓ ' : '  ✗ ') + t); }); }
  catch (e) { fail++; aka.push('転んだ ' + e.message); if (!damaru) console.log('  ✗ 転んだ ' + e.stack); }
  if (aka.length && !damaru) console.log('    ' + doko(x));
  x.win.close(); return aka;
}

if (!WAZA) {
  for (const n of Object.keys(BAMEN)) { console.log('\n' + n); await hashiru(n, false); }
  console.log(`\n${pass} passed / ${fail} failed（場面 ${Object.keys(BAMEN).length}）`);
  process.exit(fail ? 1 : 0);
}

/* 壊し方＝[名, 元の字（app.js に ちょうど1つ）, 替える字, 赤になる場面の頭] */
const KOWASHI = [
  ['人を絞らない', '&& (!opts.ids || opts.ids.indexOf(e.id)>=0)', '', '1 '],
  ['月が替わっても今の画面を読む', 'if(state.month===ym){ _op.ids=', 'if(true){ _op.ids=', '2 '],
  ['ok:false を届いたと数える', 'var _ng=!!(r && r.ok===false);', 'var _ng=false;', '4 '],
  ['出した番号を同じ月で控えない', '_dashitaHikae(ym, _todoita);', '', '7b '],
  ['古い写しも出す', 'if((_dashitaNo[ym+\'|\'+x.id]||0)>x.no) return false;', '', '7a '],
  ['届いた番号を見ない', 'return !((_todoitaNo[ym+\'|\'+x.id]||0)>x.no);', 'return true;', '11a '],
  ['落ちた人を名指ししない', 'if(x.nao) x.ochi.push(x);', '', '3 '],
];
let warui = 0;
for (const [n, a, b, atama] of KOWASHI) {
  if (APP.split(a).length !== 2) { console.log('✗ 壊す字が app.js に ちょうど1つ 無い：' + n); warui++; continue; }
  app = APP.replace(a, () => b);
  const na = Object.keys(BAMEN).find((k) => k.startsWith(atama)); const aka = await hashiru(na, true);
  console.log((aka.length ? '✓ 赤になった：' : '✗ 空振り：') + n + ' → 場面「' + na + '」' + (aka.length ? '（' + aka.join('／') + '）' : '')); if (!aka.length) warui++;
}
console.log(`\n--waza ${KOWASHI.length - warui}/${KOWASHI.length}`);
process.exit(warui ? 1 : 0);
