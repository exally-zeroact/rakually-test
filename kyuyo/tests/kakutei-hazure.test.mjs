/* kakutei-hazure.test.mjs — ★古い 画面の 下書きが、別の 端末の 確定を 倒さない／取り消しは 必ず 届く★（HAZURE-1・2026-12-25）
 * 事故：B が 28万で 確定 → 開いたままの A の 自動の 保存が 25万・未確定に 戻した。
 * 偽の 倉庫は supabase/meisai-kaku.sql と 同じ 決め（守る 印が true・今の 行が 確定・会社の 印が 在る＝書かない）。
 *   送る 時に 中身を 写す／半分の 時間で 書く／残りで 返る。会社の 印は ずっと 在る（一番 きつい 形）。
 * 期待は 手書き。最後に 本体を 1か所ずつ 壊し、★狙った 場面が 赤に なる★ 事を 見る。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const YM = '2026-04', machi = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const T = (ok, na, naze) => { if (ok) { pass++; console.log('  ✓ ' + na); } else { fail++; console.log('  ✗ ' + na + ' … ' + naze); } };

function loadApp(kowasu) {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const srcs = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1].replace(/\?.*$/, ''))
    .filter((s) => !/^https?:/.test(s) && !/supabase|supa-config|auth/.test(s));
  const win = new JSDOM(html.replace(/<script[\s\S]*?<\/script>/g, ''), { runScripts: 'dangerously', url: 'http://localhost/', pretendToBeVisual: true }).window;
  win.fetch = () => Promise.reject(new Error('no network in test'));
  for (const src of srcs) {
    let js = fs.readFileSync(path.join(ROOT, src), 'utf8');
    if (kowasu && src === 'js/app.js') {
      if (js.split(kowasu[0]).length !== 2) throw new Error('壊す 所が 1か所で ない：' + kowasu[0]);
      js = js.replace(kowasu[0], () => kowasu[1]);
    }
    const el = win.document.createElement('script'); el.textContent = js; win.document.body.appendChild(el);
  }
  if (!win.__PAYSLIP_TEST) throw new Error('app.js の init が 失敗');
  return win;
}

/* 1つの 画面で 全部の 場面を 通し、{場面:[合ったか, 訳]} を 返す */
async function bamen(kowasu) {
  const win = loadApp(kowasu), A = win.__PAYSLIP_TEST, st = A.state, k = {};
  const hajime = (nin, gyou, okure) => {
    const s = { gyou: {}, mamoru: [], okure };
    for (let i = 1; i <= nin; i++) if (gyou) s.gyou['p' + i] = { ...gyou };
    win.Store = win.Store || {};
    win.Store.savePayslip = async (ym, id, slip, kind, mamoru) => {
      const d = JSON.parse(JSON.stringify(slip)); s.mamoru.push(mamoru);
      await machi(d.confirmed && s.okureKakutei ? s.okureKakutei : s.okure / 2);
      const kaku = !(mamoru === true && s.gyou[id] && s.gyou[id].confirmed !== false);
      if (kaku) s.gyou[id] = { shikyuTotal: d.shikyuTotal, confirmed: d.confirmed };
      await machi(s.okure / 2);
      return kaku ? { data: true, error: null } : { ok: false, reason: 'kakutei-zumi' };
    };
    win.Store.publishMeisai = () => Promise.resolve({ ok: true });
    A.hazushiWasureru();
    st.employees = Array.from({ length: nin }, (_, i) => Object.assign(A.defEmp('人' + (i + 1)), { id: 'p' + (i + 1), payType: '月給', base: '250000' }));
    st.month = YM; st.confirmed = {}; st._naoshita = {};
    return s;
  };
  const ji = (g) => JSON.stringify(g);
  const zen = (on) => st.employees.forEach((e) => A.setConfirm(e.id, on));

  let s = hajime(1, { shikyuTotal: 280000, confirmed: true }, 4);
  await A.saveMonthlyPayslips(false);
  k.furui = [s.gyou.p1.shikyuTotal === 280000 && s.gyou.p1.confirmed === true && s.mamoru.join() === 'true', ji(s.gyou.p1) + ' 印' + s.mamoru];

  s = hajime(1, { shikyuTotal: 250000, confirmed: false }, 4);
  await A.saveMonthlyPayslips(false);
  k.shitagaki = [s.gyou.p1.confirmed === false && s.gyou.p1.shikyuTotal === 250000, ji(s.gyou.p1)];

  s = hajime(1, null, 4);
  A.setConfirm('p1', true); await A.saveMonthlyPayslips(false, 'p1');
  const kakutei = s.gyou.p1.confirmed;
  A.setConfirm('p1', false); await A.saveMonthlyPayslips(false);
  const ato = s.gyou.p1.confirmed;
  await A.saveMonthlyPayslips(false);   /* 控えは 消えた＝次の 下書きは 守る側に 戻る */
  k.torikeshi = [kakutei === true && ato === false && s.mamoru.join() === 'false,false,true', kakutei + '→' + ato + ' 印' + s.mamoru];

  /* 12人の 確定の 送り中に 全部 取り消す（v7 は 5行が 確定のまま 残った） */
  s = hajime(12, null, 60);
  zen(true); const p1 = A.saveMonthlyPayslips(true); await machi(90);
  zen(false); await Promise.all([p1, A.saveMonthlyPayslips(false)]);
  const nokori = Object.values(s.gyou).filter((g) => g.confirmed !== false).length;
  k.okurichu = [Object.keys(s.gyou).length === 12 && nokori === 0, '確定のまま ' + nokori + '／' + Object.keys(s.gyou).length + '行'];

  /* 30人の 確定の 送り中に 最後の 1人だけ 外す（その人の 確定は まだ 列に 居る）＝取り消しが 先に 届き、古い 確定が 後から 倒さない */
  s = hajime(30, null, 60);
  zen(true); const p2 = A.saveMonthlyPayslips(true); await machi(20);
  A.setConfirm('p30', false); await Promise.all([p2, A.saveMonthlyPayslips(false)]);
  const hitori = s.gyou.p30.confirmed;
  k.hitori = [hitori === false && Object.values(s.gyou).filter((g) => g.confirmed === true).length === 29, 'p30=' + hitori + ' 確定 ' + Object.values(s.gyou).filter((g) => g.confirmed === true).length + '行'];

  /* もう 飛んでいる 確定を 取り消しが 追い越す＝控えを 残し、次の 保存で 必ず 届く。届いた 後は 守る側に 戻る */
  s = hajime(1, null, 20); s.okureKakutei = 120;
  A.setConfirm('p1', true); const p3 = A.saveMonthlyPayslips(false, 'p1'); await machi(20);
  A.setConfirm('p1', false); await Promise.all([p3, A.saveMonthlyPayslips(false)]);
  await A.saveMonthlyPayslips(false); const tsugi = s.gyou.p1.confirmed;
  await A.saveMonthlyPayslips(false);
  k.oikoshi = [tsugi === false && s.mamoru.join() === 'false,false,false,true', '次の 保存の 後 ' + tsugi + ' 印' + s.mamoru];

  /* 確定→外す→もう一度 確定：新しい 確定は 必ず 残る */
  s = hajime(12, null, 60);
  zen(true); const p4 = A.saveMonthlyPayslips(true); await machi(20);
  A.setConfirm('p12', false); const p5 = A.saveMonthlyPayslips(false); await machi(5);
  A.setConfirm('p12', true); await Promise.all([p4, p5, A.saveMonthlyPayslips(false, 'p12')]);
  k.saikakutei = [Object.values(s.gyou).filter((g) => g.confirmed === true).length === 12, ji(s.gyou.p12)];

  /* 外す→確定→外す：1つ前の 取り消しと 確定の 返りで、最後の 取り消しの 控えを 消さない */
  s = hajime(1, { shikyuTotal: 250000, confirmed: true }, 60);
  A.setConfirm('p1', true); A.setConfirm('p1', false); const a = A.saveMonthlyPayslips(false); await machi(10);
  A.setConfirm('p1', true); const b = A.saveMonthlyPayslips(false, 'p1'); await machi(5);
  A.setConfirm('p1', false); await Promise.all([a, b]);
  await A.saveMonthlyPayslips(false);
  k.nido = [s.gyou.p1.confirmed === false && s.mamoru.join() === 'false,false,false', ji(s.gyou.p1) + ' 印' + s.mamoru];
  win.close();
  return k;
}

const NA = { furui: '古い 画面の 下書きは 28万の 確定を 倒さない', shitagaki: '未確定の 行は 今まで通り 書く', torikeshi: '自分の 取り消しは 必ず 届き、届いた 後は 守る側に 戻る',
  okurichu: '12人の 確定の 送り中の 取り消し＝確定のまま 残る 行 0', nido: '外す→確定→外す でも 最後の 取り消しが 届く',
  hitori: '30人の 確定の 送り中に 最後の 1人だけ 外す＝その人だけ 未確定', oikoshi: '飛んでいる 確定を 追い越した 取り消しは、次の 保存で 届く', saikakutei: '外して もう一度 確定した 人は 確定のまま' };
const KOWASU = [
  ['守る 印を 渡さない', "'monthly', x.slip.confirmed===false && x.tori===null)", "'monthly', false)", 'furui'],
  ['控えを 見ずに 守る', "'monthly', x.slip.confirmed===false && x.tori===null)", "'monthly', x.slip.confirmed===false)", 'torikeshi'],
  ['番号を 見ずに 控えを 消す', 'if(!_oikoshi && x.tori!==null && x.tori===(_hazushiBan[ym+\'|\'+x.id]||0)) _hazushiTodoita', 'if(true) _hazushiTodoita', 'nido'],
  ['取り消された 古い 確定を 送る', "if(x.slip.confirmed && x.ban!==(_hazushiBan[_tk]||0) && !((state.confirmed[ym]||{})[x.id])) return tsugi();", '', 'hitori'],
  ['追い越した 取り消しで 控えを 消す', 'var _oikoshi = !!_kakuteiTobu[_tk];', 'var _oikoshi = false;', 'oikoshi'],
];
console.log('\n[kakutei-hazure] 確定した 明細を 古い 画面が 倒さない');
const [hon, ...kowa] = await Promise.all([bamen(null), ...KOWASU.map((x) => bamen([x[1], x[2]]))]);
for (const n of Object.keys(NA)) T(hon[n][0], NA[n], hon[n][1]);
KOWASU.forEach((x, i) => T(!kowa[i][x[3]][0], '壊すと 赤：' + x[0] + ' → ' + x[3], '緑のまま（' + kowa[i][x[3]][1] + '）'));
console.log('\n' + pass + ' passed, ' + fail + ' failed');
console.log('KEKKA ' + JSON.stringify({ passed: pass, failed: fail, mimiso: 0 }));
process.exit(fail ? 1 : 0);
