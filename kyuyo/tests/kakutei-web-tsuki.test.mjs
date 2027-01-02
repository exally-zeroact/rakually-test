/* kakutei-web-tsuki.test.mjs — ★［今月を確定］の 保存を 待つ 間に 月や 基本給が 替わっても、従業員の Web に 出るのは 確定した月の 紙（月の字・額・日数）★（2027-01-02）
 * 前は 待った 後で 開いている月・今の 名簿から 作り直していた＝11月を 確定して すぐ 12月へ 替えると、確定していない 12月の 明細が 出て 11月は 出なかった。
 * 釦・窓・月の 選ぶ欄は 本物を 押す。正解は 手書き（月給だけ・社保の 札は 見ない＝総支給と 出勤日数）。
 *   甲 250,000・出勤20日／乙 300,000・出勤18日（確定の 後で 12月に 甲 400,000・5日／乙 410,000・6日 に 変える）
 * 使い方: node kyuyo/tests/kakutei-web-tsuki.test.mjs（最後に 本体を 壊して 赤に なる 事も 見る）
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
let pass = 0, fail = 0;
const T = (ok, na, naze) => { if (ok) { pass++; console.log('  ✓ ' + na); } else { fail++; console.log('  ✗ ' + na + ' … ' + naze); } };
const matsu = (t) => new Promise((r) => setTimeout(r, t)), J = (x) => JSON.parse(JSON.stringify(x));
const SEN = ['tashi=Promise.resolve(_kakuteiSaishin())', "tashi=Promise.resolve({k:'saishin'})"];   /* 倉庫の 読み直しは 別の 試験（kakutei-furui）が 見る。本番の 版には まだ 無い */

function gamen(kowasu) {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const srcs = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1].replace(/\?.*$/, '')).filter((s) => !/^https?:/.test(s) && !/supabase|supa-config|auth/.test(s));
  const win = new JSDOM(html.replace(/<script[\s\S]*?<\/script>/g, ''), { runScripts: 'dangerously', url: 'http://localhost/', pretendToBeVisual: true }).window;
  win.fetch = () => Promise.reject(new Error('no network in test')); win.console.error = () => {};
  for (const src of srcs) {
    let js = fs.readFileSync(path.join(ROOT, src), 'utf8').replace(/\r\n/g, '\n');
    if (src === 'js/app.js') for (const [a, b] of [...(js.includes(SEN[0]) ? [SEN] : []), ...kowasu]) { if (js.split(a).length !== 2) throw new Error('壊す 所が 1か所で ない：' + a); js = js.replace(a, () => b); }
    const el = win.document.createElement('script'); el.textContent = js; win.document.body.appendChild(el);
  }
  const A = win.__PAYSLIP_TEST, st = A.state;
  const hito = (id, name, base, nichi) => { const e = Object.assign(A.defEmp(name), { id, base, joinYmd: '2020-04-01', pref: '東京都', birthYmd: '1990-05-05' }); nichiIreru(e, nichi); return e; };
  const nichiIreru = (e, n) => { const k = e.kintai.filter((x) => /^出勤/.test(x.label))[0]; if (!k) throw new Error('出勤の 欄が 無い'); k.value = String(n); };
  st.employees = [hito('p0', '甲', '250000', 20), hito('p1', '乙', '300000', 18)]; st.confirmed = {};
  return { win, st, A, nichiIreru, D: win.document,
    tsuki(v) { const q = win.document.querySelector('#appbar-month .ym-pick select'); q.value = v; if (q.value !== v) throw new Error('選ぶ欄に ' + v + ' が 無い'); q.dispatchEvent(new win.Event('click', { bubbles: true })); q.dispatchEvent(new win.Event('change', { bubbles: true })); if (st.month !== v) throw new Error('月が 替わらない'); } };
}
const suu = (x) => Number(String(x === undefined ? NaN : x).replace(/[^\d.-]/g, ''));
const kami = (i) => { const p = i.data.person, n = (p.kintai || []).filter((x) => /^出勤/.test(x.label))[0];
  return [i.ym, i.data.doc.month.replace(/ /g, ''), i.name, suu(p.shikyuTotal), n ? suu(n.value) : '日数なし'].join(' '); };

/* aida(o)＝保存の 返事を 待つ 間に する事／okure＝最初の（確定の）紙だけ 遅く 着く ms／ato(o)＝その 紙が 飛んで いる 間に する事。返り＝Web に 着いた 紙を 着いた順に */
async function hakaru(aida, kowasu, okure, ato) {
  const o = gamen(kowasu || []), D = o.D, S = o.win.Store;
  for (let i = 0; i < 100 && !D.querySelector('#appbar-month .ym-pick select'); i++) await matsu(20);
  o.tsuki('2026-11'); await matsu(650);
  const pub = [], gyou = {}; let hanasu; const tomeru = new Promise((r) => { hanasu = r; });
  let kai = 0; S.publishMeisai = async (x) => { const t = J(x); await matsu(kai++ ? 20 : (okure || 0)); t.forEach((i) => pub.push(kami(i))); return { ok: true }; };   /* 着いた 順に 残す */
  S.savePayslip = async (ym, id, slip) => { const d = J(slip); await tomeru; gyou[ym + id] = d.shikyuTotal; return { data: true, error: null }; };
  o.A.renderInput(); const b = D.querySelector('[data-confirm-month]'); if (!b) throw new Error('［今月を確定］が 無い'); b.click(); await matsu(50);
  const ok = [...D.querySelectorAll('button')].filter((x) => x.textContent.trim() === 'OK').pop(); if (!ok) throw new Error('窓の OK が 無い'); ok.click(); await matsu(300);
  if (pub.length) throw new Error('保存の 前に Web に 出た');
  const c = o.st.confirmed['2026-11'] || {}; if (!c.p0 || !c.p1) throw new Error('11月が 確定に なって いない');
  aida(o); hanasu(); if (ato) { await matsu(200); if (pub.length) throw new Error('確定の 紙が もう 着いた'); await ato(o); } await matsu(1500 + (okure || 0)); return { pub: pub.join('／'), gyou };
}
const KO = '2026-11 令和8年十一月分 甲 250000 20', OTSU = '2026-11 令和8年十一月分 乙 300000 18';
const kaeru = (o) => { o.tsuki('2026-12'); const [a, b] = o.st.employees; a.base = '400000'; o.nichiIreru(a, 5); b.base = '410000'; o.nichiIreru(b, 6); };
const naosu = (o) => { o.st.employees[0].base = '260000'; o.A.naoshitaShirushi('2026-11', 'p0'); o.D.body.dispatchEvent(new o.win.Event('input', { bubbles: true })); };
const KO26 = KO.replace('250000', '260000');
/* 月の 取り消し→26万に 直す→甲だけ 確認済（画面の 釦と 同じ 順に 呼ぶ） */
const torikeshi = (o) => { o.A.setConfirm('p0', false); o.A.setConfirm('p1', false); o.st.employees[0].base = '260000'; o.A.setConfirm('p0', true); o.A.saveMonthlyPayslips(false, 'p0'); };
const BA = [
  ['何も しなければ 11月の 紙が 2人分', () => {}, KO + '／' + OTSU],
  ['12月へ 替えるだけ', (o) => o.tsuki('2026-12'), KO + '／' + OTSU],
  ['12月へ 替えて 2人の 基本給と 日数も 変える', kaeru, KO + '／' + OTSU],
  ['12月で 変えてから 11月へ 戻る', (o) => { kaeru(o); o.tsuki('2026-11'); }, KO + '／' + OTSU],
  ['替えて、甲の 11月の 確定が 外れた＝乙だけ', (o) => { o.tsuki('2026-12'); delete o.st.confirmed['2026-11'].p0; }, OTSU],
  ['替えて、甲を 名簿から 消した＝乙だけ', (o) => { o.tsuki('2026-12'); o.st.employees.shift(); }, OTSU],
  ['11月の まま、待つ 間に 甲を 26万に 直した＝最後に 残る 甲の 紙は 26万', (o) => naosu(o), KO + '／' + OTSU + '／' + KO.replace('250000', '260000')],
];
/* 場面は 1つずつ 別の 画面＝4つずつ 並べて 回す（札は 書いた 順） */
const SHIGOTO = BA.map(([na, f, seikai]) => [() => hakaru(f), (r) => { T(r.pub === seikai, na, r.pub || '1枚も 出ない'); if (f === kaeru) T(r.gyou['2026-11p0'] === 250000 && r.gyou['2026-11p1'] === 300000, '台帳の 行も 同じ 額', JSON.stringify(r.gyou)); }]);
const MAE = [["publishMeisaiNow(false,{silent:true, items:_kami.items})", 'publishMeisaiNow(false,{silent:true})']];
SHIGOTO.push(
  [() => hakaru(torikeshi),
    (r) => T(r.pub === KO26 && r.gyou['2026-11p0'] === 260000, '待つ 間に 取り消して 26万に 直し 甲だけ 確認済＝紙も 台帳も 26万・乙は 出ない', r.pub + JSON.stringify(r.gyou))],
  [() => hakaru((o) => { torikeshi(o); o.tsuki('2026-12'); }),
    (r) => T(r.pub === KO26, '同じ事を して 12月へ 替えても 11月の 26万', r.pub)],
  [() => hakaru(() => {}, [], 900, naosu),
    (r) => T(r.pub === KO + '／' + OTSU + '／' + KO26 && r.gyou['2026-11p0'] === 260000, '確定の 紙が 遅れて いる 間に 26万に 直す＝最後に 着くのは 26万', r.pub)],
  [() => hakaru(() => {}, [], 1500, async (o) => { naosu(o); await matsu(900); delete o.st.confirmed['2026-11'].p0; }),
    (r) => T(r.pub === KO + '／' + OTSU, '直しの 紙が 順番を 待つ 間に 甲の 確定を 外した＝直しの 紙は 出ない', r.pub)],
  [() => hakaru(kaeru, MAE),
    (r) => T(/2026-12 .*甲 400000 5/.test(r.pub) && !/2026-11/.test(r.pub), '壊すと 赤：前の 形では 12月の 400,000円が 出る', r.pub)],
  [() => hakaru((o) => { o.tsuki('2026-12'); delete o.st.confirmed['2026-11'].p0; }, [["|| !(state.confirmed[ym]&&state.confirmed[ym][e.id]) || (_dashitaNo", '|| (_dashitaNo']]),
    (r) => T(r.pub === KO + '／' + OTSU, '壊すと 赤：確定を 外した人の 紙も 出る', r.pub)],
  [() => hakaru(torikeshi, [['if(_slip.confirmed){ var _kami=null;', 'if(_slip.confirmed && force){ var _kami=null;']]),
    (r) => T(r.pub === KO, '壊すと 赤：押した時だけ 写すと 古い 25万の 紙が 残る', r.pub)],
  [() => hakaru(() => {}, [['var p=!_webTobi ? okuru()', 'var p=true ? okuru()']], 900, naosu),
    (r) => T(r.pub === KO26 + '／' + KO + '／' + OTSU, '壊すと 赤：並べて 送ると 25万が 後に 着いて 残る', r.pub)],
);
for (let i = 0; i < SHIGOTO.length; i += 4) { const g = SHIGOTO.slice(i, i + 4), r = await Promise.all(g.map((x) => x[0]())); g.forEach((x, k) => x[1](r[k])); }
console.log(`\nkakutei-web-tsuki: ${pass} 通り / ${fail} 赤`); process.exit(fail ? 1 : 0);
