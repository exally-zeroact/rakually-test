/* daicho-kie.test.mjs — ★確定した 記録（給与・賞与・源泉徴収票・年末調整の 申告）が 在る 人は 削除で 消えない★（2026-12-25 DAICHO-KIE）
 * ★穴★ 削除の 門は 月次の 確定（state.confirmed）だけを 見て いた＝賞与だけ 確定した 人を 消すと 確定済みの 賞与の 台帳行も 消えた（戻せない）。
 * 使い方: node kyuyo/tests/daicho-kie.test.mjs [--self-test]
 *   ★通信なし★＝倉庫は この 中の 偽物（行を 持つ・絞りを 本当に 掛ける）。期待値は 手で 書く。 */
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url'; import { createRequire } from 'node:module';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const { JSDOM, VirtualConsole } = createRequire(import.meta.url)('jsdom');
const yomu = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const machi = (ms) => new Promise((r) => setTimeout(r, ms));

/* ── 偽の 倉庫 ── */
function kura(tana, o = {}) {
  const log = [];
  const atai = (r, c) => { const m = c.match(/^data->>(\w+)$/); if (!m) return r[c]; const v = r.data && r.data[m[1]]; return v == null ? null : String(v); };
  const from = (t) => {
    let f = [], kesu = false, cols = '*', hitotsu = false, count = null;
    const q = {
      select(c, x) { if (!kesu) cols = c || '*'; if (x && x.count) count = x.count; return q; },
      delete() { kesu = true; return q; },
      eq(c, v) { f.push((r) => atai(r, c) !== null && String(atai(r, c)) === String(v)); return q; },
      in(c, vs) { f.push((r) => vs.includes(r[c])); return q; },
      maybeSingle() { hitotsu = true; return q; },
      then(a, b) { return hashiru().then(a, b); },
    };
    const hashiru = async () => {
      log.push((kesu ? 'delete ' : 'select ') + t);
      if (o.mae) await o.mae(t, kesu, log, tana);
      if (o.kaeranai === t) return new Promise(() => {});
      if (o.reject === t) throw new Error('通信 落ち');
      if ((o.error === t && !kesu) || (o.kesuError && kesu)) return { data: null, error: { message: '倉庫の 失敗' }, count: null };
      const kara = o.kagiNashi && o.kagiNashi(log);   /* ログインが 切れた 時＝error 無しの 0件 */
      const at = kara ? [] : (tana[t] || []).filter((r) => f.every((g) => g(r)));
      if (kesu) { tana[t] = tana[t].filter((r) => !at.includes(r)); return { data: at.map((r) => ({ id: r.id })), error: null }; }
      const row = at.map((r) => { if (cols === '*') return r; const x = {}; cols.split(',').forEach((c) => { const m = c.match(/^(\w+):(.+)$/); x[m ? m[1] : c] = atai(r, m ? m[2] : c); }); return x; });
      if (hitotsu) return { data: row[0] || null, error: null };
      return { data: row, error: null, count: count ? row.length + (o.kazuChigai === t ? 1 : 0) : null };
    };
    return q;
  };
  return { log, tana, from, auth: { getUser: async () => ({ data: { user: o.noUser ? null : { id: 'U' } }, error: null }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }), getSession: async () => ({ data: { session: null } }) }, channel: () => ({ on() { return this; }, subscribe() { return this; } }) };
}
const gyou = (id, hito, d) => ({ id, employee_id: hito, account_id: 'U', data: d });
const TANA = (over) => Object.assign({ pay_companies: [{ account_id: 'U' }], pay_payslips: [], pay_meisai_pub: [], pay_meisai_docs: [], pay_nencho_decl: [] }, over);

function tsukuruStore(k, src) {
  const dom = new JSDOM('<!doctype html><body></body>', { runScripts: 'dangerously', url: 'http://localhost/', virtualConsole: new VirtualConsole() }), w = dom.window;
  w.__YOMI_MACHI_MS__ = 50; w.__KIROKU_MACHI_MS__ = 200;
  if (k) { w.SUPA = { url: 'https://x.supabase.co', key: 'a' }; w.supabase = { createClient: () => k }; }
  const e = w.document.createElement('script'); e.textContent = src; w.document.body.appendChild(e); return w.Store;
}
function tsukuruGamen(app, store) {
  const html = yomu('index.html');
  const dom = new JSDOM(html.replace(/<script[\s\S]*?<\/script>/g, ''), { runScripts: 'dangerously', url: 'http://localhost/', pretendToBeVisual: true, virtualConsole: new VirtualConsole() }), w = dom.window;
  w.fetch = () => Promise.reject(new Error('x')); w.scrollTo = () => {};
  for (const m of html.matchAll(/<script src="([^"]+)"><\/script>/g)) {
    const s = m[1].replace(/\?.*$/, ''); if (/^https?:|supabase|supa-config|auth/.test(s)) continue;
    const e = w.document.createElement('script'); e.textContent = s.endsWith('js/app.js') ? app : s.endsWith('js/store.js') ? store : fs.readFileSync(path.join(ROOT, s), 'utf8'); w.document.body.appendChild(e);
  }
  const A = w.__PAYSLIP_TEST, st = A.state;
  st.employees = [['K', '甲野'], ['O', '乙山'], ['P', '丙田']].map(([id, n]) => { const e = A.defEmp(n); e.id = id; return e; }); st.month = '2026-12'; st.confirmed = {};
  const mado = () => { const o = [...w.document.querySelectorAll('.ui-modal-ov')].pop(); return o ? o.textContent : ''; };
  const osu = (re) => { const o = [...w.document.querySelectorAll('.ui-modal-ov')].pop(); const b = o && [...o.querySelectorAll('button')].find((x) => re.test(x.textContent)); if (b) b.click(); return !!b; };
  const matsu = async (re) => { for (let i = 0; i < 60; i++) { if (re.test(mado())) return true; await machi(10); } return false; };
  return { w, A, st, mado, osu, matsu, kesu: (i) => w.__EK(i), na: () => st.employees.map((e) => e.id).join(''), fuda: () => (w.document.getElementById('app-toast') || {}).textContent || '' };
}

/* dake … 's'＝倉庫の 層だけ／'a'＝画面だけ／無し＝全部（自己確認は 壊した 側だけを 回す＝速い） */
async function zenbu(store, app0, dake) {
  const app = app0.replace('  function empKesu(i){', '  window.__EK=empKesu; function empKesu(i){');
  const aka = [];
  const T = async (n, f) => { if (dake && dake !== (/^(画面|案内)/.test(n) ? 'a' : 's')) return; let t = null; try { await Promise.race([f(), new Promise((_, ng) => { t = setTimeout(() => ng(new Error('8秒 待っても 終わらない')), 8000); })]); } catch (e) { aka.push(n + ' — ' + (e && e.message)); } finally { clearTimeout(t); } };
  const eq = (a, b, m) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((m || '') + ' 期待 ' + JSON.stringify(b) + ' 実際 ' + JSON.stringify(a)); };
  const ok = (a, m) => { if (!a) throw new Error(m); };

  /* ── 倉庫の 層 ── */
  const kesu = async (over, o) => { const k = kura(TANA(over), o); const r = await tsukuruStore(k, store).deletePayslipsOf('K'); return { r, nokori: k.tana.pay_payslips.map((x) => x.id), log: k.log }; };
  const SHITA = gyou('s1', 'K', { kind: 'monthly', confirmed: false }), SHOYO = gyou('b1', 'K', { kind: 'bonus', confirmed: true });
  await T('賞与だけ 確定＝1行も 消えない（下書きも 残る）', async () => { const x = await kesu({ pay_payslips: [SHITA, SHOYO] }); eq(x.r.ok, false); eq(x.r.kakutei, true); eq([x.r.kiroku.getsuji, x.r.kiroku.shoyo], [0, 1]); eq(x.nokori, ['s1', 'b1']); });
  await T('confirmed の 欄が 無い 古い 行＝確定と 数えて 消えない', async () => { const x = await kesu({ pay_payslips: [gyou('f', 'K', { kind: 'monthly' })] }); eq(x.r.kakutei, true); eq(x.nokori, ['f']); });
  await T('源泉の 紙だけ＝消さない', async () => { const x = await kesu({ pay_payslips: [SHITA], pay_meisai_pub: [{ token: 't', employee_id: 'K' }], pay_meisai_docs: [{ id: 'd', token: 't', kind: 'gensen' }] }); eq(x.r.kiroku && x.r.kiroku.gensen, 1); eq(x.nokori, ['s1']); });
  await T('出した 年末調整の 申告だけ＝消さない', async () => { const x = await kesu({ pay_payslips: [SHITA], pay_meisai_pub: [{ token: 't', employee_id: 'K' }], pay_nencho_decl: [{ token: 't', submitted_at: '2026-12-01' }] }); eq(x.r.kiroku && x.r.kiroku.nencho, 1); eq(x.nokori, ['s1']); });
  await T('月次の 下書きと 月次の 紙・出して いない 申告だけ＝その人の 分だけ 消える', async () => { const x = await kesu({ pay_payslips: [SHITA, gyou('o', 'O', { confirmed: false })], pay_meisai_pub: [{ token: 't', employee_id: 'K' }], pay_meisai_docs: [{ id: 'd', token: 't', kind: 'monthly' }], pay_nencho_decl: [{ token: 't', submitted_at: null }] }); eq([x.r.ok, x.r.n], [true, 1]); eq(x.nokori, ['o']); });
  await T('1行も 無い 人＝ok で 0件', async () => { const x = await kesu({}); eq([x.r.ok, x.r.n], [true, 0]); });
  for (const [n, o, over] of [['台帳の error', { error: 'pay_payslips' }], ['鍵の error', { error: 'pay_meisai_pub' }], ['通信が 落ちる', { reject: 'pay_payslips' }], ['返事が 来ない', { kaeranai: 'pay_payslips' }], ['未ログイン', { noUser: true }], ['会社の 行が 返らない', {}, { pay_companies: [] }], ['件数が 合わない', { kazuChigai: 'pay_payslips' }], ['途中で ログインが 切れて 0件', { kagiNashi: (l) => l.length > 1 }]])
    await T('読めない（' + n + '）＝1行も 消さない・確定とも 言わない', async () => { const x = await kesu(Object.assign({ pay_payslips: [SHITA, SHOYO] }, over), o); eq(x.r.ok, false); eq(!!x.r.kakutei, false); eq(x.nokori, ['s1', 'b1']); eq(x.log.filter((l) => /^delete/.test(l)).length, 0); });
  await T('読んだ 直後に 他の 端末の 確定が 着いた＝確定の 行は 残り、ok と 言わない', async () => { const x = await kesu({ pay_payslips: [SHITA] }, { mae: (t, k, l, tana) => { if (k) tana.pay_payslips.push(SHOYO); } }); eq(x.r.kakutei, true); eq(x.nokori, ['b1']); });

  /* ── 画面 ── */
  const g = async (f) => { const x = tsukuruGamen(app, store); try { await f(x); } finally { x.w.close(); } };
  const shoyo = (x, id) => x.w.Store.savePayslip('2026-12', id, { name: id, shikyuTotal: 300000, confirmed: true }, 'bonus');
  await T('画面：賞与だけ 確定の 人＝訳と「退職日を 入れてから」が 出て、人も 台帳も 残る', () => g(async (x) => {
    await shoyo(x, 'K'); x.kesu(0); ok(await x.matsu(/確定した記録があります/), '止めの 窓が 出ない：' + x.mado());
    ok(/（賞与1件）/.test(x.mado()), '件数の 字：' + x.mado()); ok(/退職日を入れてから「退職にする」/.test(x.mado()), '案内が 無い'); eq(/★/.test(x.mado()), false);
    x.osu(/OK/); await machi(30); eq(x.na(), 'KOP'); eq((await x.w.Store.getPayslipsByYm('2026-12', '2026-12')).length, 1); }));
  await T('画面：退職済みの 人には「退職者」のまま と 言う', () => g(async (x) => { await shoyo(x, 'K'); x.st.employees[0].retired = true; x.kesu(0); ok(await x.matsu(/「退職者」のままにしてください/), x.mado()); }));
  await T('画面：記録が 無い 人＝確認が 出て OK で 消える', () => g(async (x) => { x.kesu(0); ok(await x.matsu(/元に戻せません/), '確認が 出ない'); x.osu(/OK|削除/); for (let i = 0; i < 80 && !/削除しました/.test(x.fuda()); i++) await machi(10); eq(x.na(), 'OP'); ok(/削除しました/.test(x.fuda()), x.fuda()); }));
  await T('画面：読めない＝消さず、もう一度 押せる', () => g(async (x) => { const moto = x.w.Store.kirokuOf; x.w.Store.kirokuOf = () => Promise.reject(new Error('x')); x.kesu(0); ok(await x.matsu(/確かめられなかった/), x.mado()); x.osu(/OK/); await machi(30); eq(x.na(), 'KOP'); x.w.Store.kirokuOf = moto; x.kesu(0); ok(await x.matsu(/元に戻せません/), '次が 押せない'); }));
  await T('画面：確かめる 間の 2度押し＝窓は 1つ', () => g(async (x) => { x.kesu(0); x.kesu(0); await x.matsu(/元に戻せません/); await machi(40); eq(x.w.document.querySelectorAll('.ui-modal-ov').length, 1); }));
  await T('画面：待つ 間に 並びが 変わっても 押した 人が 消える', () => g(async (x) => { x.kesu(0); x.st.employees.reverse(); await x.matsu(/元に戻せません/); ok(/甲野/.test(x.mado()), x.mado()); x.osu(/OK|削除/); await machi(250); eq(x.na(), 'PO'); }));
  await T('画面：確認の 窓の 間に 賞与が 確定した＝消えない', () => g(async (x) => { x.kesu(0); await x.matsu(/元に戻せません/); await shoyo(x, 'K'); x.osu(/OK|削除/); ok(await x.matsu(/確定した記録があります/), x.mado()); eq(x.na(), 'KOP'); }));
  for (const [n, r, ji] of [['後から 確定が 着いた', { ok: false, n: 0, kakutei: true, kiroku: { ok: true, getsuji: 0, shoyo: 1, gensen: 0, nencho: 0 } }, /賞与1件/], ['消しが 落ちた', { ok: false, n: 0, naze: 'x' }, /確かめられなかった/]])
    await T('画面：人の 行を 消した 後に ' + n + '＝元の 位置へ 戻り、未送信の 印と 写しに 人が 居て、鍵は 切らない', () => g(async (x) => {
      let kiri = 0; x.w.Store.deletePayslipsOf = () => { const m = JSON.parse(x.w.localStorage.getItem('payslip_syncmeta_v1') || '{}'); m.dirty = false; x.w.localStorage.setItem('payslip_syncmeta_v1', JSON.stringify(m)); return Promise.resolve(r); };   /* ★ここで 印を 降ろす★＝click の 時の 印に 助けられない（戻す 保存が 立てた 印だけを 見る） */
      x.w.Store.unpublishMeisai = () => { kiri++; }; x.w.Store.deleteMeisaiPubOf = () => { kiri++; return Promise.resolve({ ok: true, n: 0 }); };
      x.kesu(1); await x.matsu(/元に戻せません/); x.osu(/OK|削除/); ok(await x.matsu(/名簿に戻しました/), x.mado()); ok(ji.test(x.mado()), x.mado()); eq(x.na(), 'KOP'); eq(kiri, 0, 'Web明細の リンクを 切った');
      eq(JSON.parse(x.w.localStorage.getItem('payslip_syncmeta_v1')).dirty, true, '未送信の 印'); await machi(800);
      ok(Object.values({ ...x.w.localStorage }).some((v) => /"employees"/.test(v) && /甲野/.test(v) && /乙山/.test(v) && /丙田/.test(v)), '写しに 戻した 人が 居ない'); }));
  await T('案内の 通り（退職日＋退職にする）なら 未払いの 賞与が 振込から 落ちない', () => g(async (x) => {
    x.st.bonus = { payYm: '2026-12', payDay: '2026-12-28', byEmp: { K: { amount: '300000' }, O: { amount: '300000' } } };
    await x.A.bonusYomu();   /* ★前月の給与・累計を 読めた 状態を 作ってから★（YOMI-KARA-2A） */
    const t = () => x.A.buildTransfers('bonus').filter((y) => y.amount > 0).map((y) => y.emp.id + y.amount); const mae = t(); eq(mae.length, 2);
    x.st.employees[0].taishokuYmd = '2026-12-31'; x.st.employees[0].retired = true; x.st.employees[0].retiredYm = '2026-12'; eq(t(), mae); }));
  return aka;
}

const S = yomu('js/store.js'), P = yomu('js/app.js');
if (!process.argv.includes('--self-test')) {
  const aka = await zenbu(S, P); aka.forEach((a) => console.log('  ✗ ' + a)); console.log(aka.length ? '[daicho-kie] ★赤 ' + aka.length + '★' : '[daicho-kie] 緑'); process.exit(aka.length ? 1 : 0);
}
/* ★自己確認★＝守りを 1つずつ 外して 赤が 出るか */
const WAZA = [
  ['消す 条件の confirmed を 外す', 's', ".eq('data->>confirmed','false')", ''],
  ['消す 前の 読みを 見ない', 's', 'var d=dame(k, 0); if(d) return d;', ''],
  ['後の 会社の 行を 見ない', 's', "}).then(kaisha).then(function(uid2){ if(uid2!==uid) throw new Error('ログインが 替わった'); return out; });", '}).then(function(){ return out; });'],
  ['欄なしを 未確定と 読む', 's', "if(String(kakutei)==='false') return;", "if(String(kakutei)!=='true') return;"],
  ['待つ 上限を 外す', 's', "ng(new Error('返事が 来ない'));", ''],
  ['画面の 門を 外す', 'a', 'if(!k.ok || Store.kirokuAru(k)){', 'if(false){'],
  ['2度押しの 旗を 外す', 'a', 'if(_kesuChuu) return; _kesuChuu=true;', ''],
  ['止まっても 戻さない', 'a', 'return kesuWoYameru(emp, i, r&&r.kakutei ? r.kiroku : null, _kuchiMae).then(function(){ return null; });', 'return null;'],
  ['未送信の 印を 立てない', 'a', '_henshuNo++; _syncMeta.dirty=true; _saveSyncMeta();\n    var t=null', 'var t=null'],
  ['退職日の 案内を 落とす', 'a', '先に「詳細設定 → 在籍・勤務」で退職日を入れてから', ''],
];
let dame = 0;
for (const [n, d, a, b] of WAZA) {
  const src = (d === 's' ? S : P).replace(/\r\n/g, '\n'); if (src.split(a).length !== 2) { console.log('  ✗ 壊す 所が 1つに 決まらない … ' + n); dame++; continue; }
  const k = src.replace(a, () => b), aka = await zenbu(d === 's' ? k : S, d === 'a' ? k : P, d);
  console.log((aka.length ? '  ✓ 赤 ' + aka.length : '  ✗ ★緑の まま★') + ' … ' + n); if (!aka.length) dame++;
}
process.exit(dame ? 1 : 0);
