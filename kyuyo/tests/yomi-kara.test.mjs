/* yomi-kara.test.mjs — ★年末調整・帳票・定時決定は 給与の 行を 読めた 時だけ 出す★（2027-01-02 YOMI-KARA-1）
 * ★穴★ 読み口が 失敗を 空（0行）に していた＝源泉徴収票・Web交付・給与への反映まで 0円で 出た。
 * 使い方: node kyuyo/tests/yomi-kara.test.mjs [--self-test]
 *   ★通信なし★＝本物の store.js・app.js を jsdom で、倉庫だけ 偽物。期待値は 手で 書く。 */
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url'; import { createRequire } from 'node:module';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const { JSDOM, VirtualConsole } = createRequire(import.meta.url)('jsdom');
const yomu = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');
const machi = (ms) => new Promise((r) => setTimeout(r, ms));
const HTML = yomu('index.html');
const SRCS = [...HTML.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1].replace(/\?.*$/, '')).filter((s) => !/^https?:|supabase|supa-config|auth/.test(s)).map((s) => [s, yomu(s)]);
const ERR = () => ({ data: null, error: { message: '倉庫の 失敗' }, count: null });
const MON = '給与の記録を読めていないので出せません。もう一度 読み込んでください。', YOMENAI = '給与の記録を読めません。';

/* ── 偽の 倉庫 ──  k.slip(q)＝明細の 読みを 握る（undefined を 返せば 本当の 行）／k.kaisha(n)＝会社の 行の 読み（n＝何回目か） */
function kura(o = {}) {
  const k = { uid: 'U', emps: o.emps || [], slips: o.slips || [], slip: null, kaisha: null, okure: 0, tanomi: 0, kaishaN: 0, cap: 1000 };
  const from = (t) => {
    const f = []; let cols = '', hitotsu = false, count = false, kara = 0, made = 1e9; const jun = [];
    const q = {
      select(c, x) { cols = c || ''; count = !!(x && x.count); return q; },
      eq() { return q; }, in() { return q; }, is() { return q; },
      gte(c, v) { f.push((r) => r[c] >= v); q.g = v; return q; }, lte(c, v) { f.push((r) => r[c] <= v); q.l = v; return q; },
      order(c) { jun.push(c); return q; }, range(a, b) { kara = a; made = b; return q; },
      maybeSingle() { hitotsu = true; return q; }, single() { hitotsu = true; return q; },
      upsert() { return q; }, update() { return q; }, insert() { return q; }, delete() { return q; },
      then(a, b) { return hashiru().then(a, b); },
    };
    const hashiru = async () => {
      if (k.okure) await machi(k.okure);
      if (t === 'pay_companies') {
        const tashika = cols === 'account_id'; if (tashika) k.kaishaN++;
        if (tashika && k.kaisha) { const r = await k.kaisha(k.kaishaN); if (r !== undefined) return r; }
        return k.cloudOchi ? ERR() : { data: { account_id: k.uid, data: { company: { name: '試しの会社' } }, updated_at: '2026-01-01T00:00:00.000Z' }, error: null };
      }
      if (t === 'pay_employees') return k.cloudOchi ? ERR() : { data: k.emps.map((d, i) => ({ id: d.id, data: d, sort: i })), count: k.emps.length, error: null };
      if (t !== 'pay_payslips') return hitotsu ? { data: null, error: null } : { data: [], count: 0, error: null };
      if (!count) return { data: [], error: null };
      const tashika = /^id,/.test(cols); if (tashika) k.tanomi++;
      const zen = k.slips.filter((r) => f.every((g) => g(r))); jun.slice().reverse().forEach((c) => zen.sort((a, b) => (a[c] < b[c] ? -1 : a[c] > b[c] ? 1 : 0)));
      if (k.slip) { const r = await k.slip({ kara, g: q.g, l: q.l, tashika, zen }); if (r !== undefined) return r; }
      return { data: zen.slice(kara, Math.min(made + 1, kara + k.cap)), count: zen.length, error: null };
    };
    return q;
  };
  k.client = { from, rpc: () => from('rpc'), removeChannel() {}, channel: () => ({ on() { return this; }, subscribe() { return this; } }),
    auth: { getUser: async () => { if (k.okure) await machi(k.okure); return { data: { user: k.uid ? { id: k.uid } : null }, error: null }; }, getSession: async () => ({ data: { session: null } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) } };
  return k;
}
function mado(html, k) {
  const dom = new JSDOM(html, { runScripts: 'dangerously', url: 'http://localhost/', pretendToBeVisual: true, virtualConsole: new VirtualConsole() }), w = dom.window;
  w.__YOMI_MACHI_MS__ = 50; w.__KIROKU_MACHI_MS__ = 400; w.scrollTo = () => {}; w.fetch = () => Promise.reject(new Error('通信なし'));
  w.SUPA = { url: 'https://x.supabase.co', key: 'a' }; w.supabase = { createClient: () => k.client };
  return w;
}
const ireru = (w, src) => { const e = w.document.createElement('script'); e.textContent = src; w.document.body.appendChild(e); };
const nisou = (store, k) => { const w = mado('<!doctype html><body></body>', k); ireru(w, store); return w; };

/* ── 人と 明細（手で 決めた 数）── K＝月10万・源泉720×12か月／G＝業務委託 月10万・源泉1万 */
const HITO = [{ id: 'K', name: '甲野' }, { id: 'G', name: '外注 花子', employmentType: 'contractor', houshuKubun: 'ippan' }];
const gyou = (nen, hito = 'K', tax = 720, pay = 100000) => Array.from({ length: 12 }, (_, i) => { const ym = nen + '-' + String(i + 1).padStart(2, '0');
  return { id: 'ps_' + ym + '_' + hito, ym, employee_id: hito, data: { kind: 'monthly', confirmed: true, name: hito, shikyu: [{ label: '基本給', value: pay }], kojo: [{ label: '所得税', value: tax }], shikyuTotal: pay, kojoTotal: tax, net: pay - tax, tax, siTotal: 0, work: { days: 20 }, paymentDays: 20 } }; });
const ZEN = () => gyou(2026).concat(gyou(2026, 'G', 10000));

async function gamen(src, k) {
  const w = mado(HTML.replace(/<script[\s\S]*?<\/script>/g, ''), k), d = w.document;
  for (const [s, c] of SRCS) ireru(w, s.endsWith('js/app.js') ? src.a : s.endsWith('js/store.js') ? src.s : c);
  const A = w.__PAYSLIP_TEST, st = A.state;
  for (let i = 0; i < 200 && !(st._souko === 'ok' && st.employees.length); i++) await machi(10);
  if (st._souko !== 'ok' || !st.employees.length) throw new Error('立ち上がらない（' + st._souko + '・' + st.employees.length + '人）');
  const deta = { xlsx: [], pdf: 0, web: 0, csv: 0 }, zero = () => JSON.stringify([deta.xlsx.length, deta.pdf, deta.web, deta.csv, st.employees.filter((e) => e.nenchoAdj).length]);
  w.PayslipXlsx.downloadSheets = (sheets, op) => { deta.xlsx.push({ na: op.filename, aoa: sheets[0].aoa }); };
  w.html2canvas = async () => { deta.pdf++; return { width: 794, height: 600, toDataURL: () => 'data:image/jpeg;base64,xx' }; };
  w.jspdf = { jsPDF: function () { this.addPage = this.addImage = this.save = () => {}; this.output = () => 'B'; } }; w.FileOut = { sharePdf: async () => ({}) };
  w.URL.createObjectURL = () => { deta.csv++; return 'blob:x'; }; w.URL.revokeObjectURL = () => {}; w.open = () => null;
  w.Store.publishMeisai = async () => { deta.web++; };
  const osu = (s) => { const b = d.querySelector(s); if (!b) throw new Error('釦が 無い ' + s); b.click(); };
  const x = { w, d, A, st, k, deta, zero, osu,
    ji: (s) => (d.querySelector(s) || {}).textContent || '', cho: () => x.ji('#view-cho'), nen: () => x.ji('#view-nen'), fuda: () => x.ji('#app-toast'),
    modal: () => [...d.querySelectorAll('.ui-modal-card')].map((c) => c.textContent).join('|'),
    hai: () => { const b = [...d.querySelectorAll('.ui-modal-btn')]; (b.find((y) => y.classList.contains('primary')) || b[0]).click(); },
    tojiru: async () => { for (let i = 0; i < 5 && d.querySelector('.ui-modal-card'); i++) { x.hai(); await machi(5); } },
    matsu: async (f, n) => { for (let i = 0; i < 150; i++) { if (f()) return; await machi(10); } throw new Error('待っても 来ない：' + n); },
    tsuki: async (ym) => { const m = d.querySelector('.scr-month'); m.value = ym; m.dispatchEvent(new w.Event('change', { bubbles: true })); },
    hiraku: async (v) => { osu('.bn[data-scr="scr-list"]'); if (v === 'nen') osu('.seg-b[data-view="nen"]'); else { osu('.seg-b[data-view="cho"]'); osu('[data-cho="' + v + '"]'); } const s = v === 'nen' ? '#view-nen' : '#view-cho'; await machi(5); await x.matsu(() => !/読込中/.test(x.ji(s)), v + ' の 読み込み'); },
    /* 釦が 消えた 画面に 釦を 足して 押す＝★門 その物★を 見る（釦が 無い だけで 緑に しない） */
    utsu: async (host, tag) => { const b = d.createElement('div'); b.innerHTML = '<button ' + tag + '></button>'; d.querySelector(host).appendChild(b); b.firstChild.click(); await machi(20); const m = x.modal(); b.remove(); return m; } };
  await x.tsuki('2026-12'); return x;
}
const NEN_DEGUCHI = ['data-nxlsx="1"', 'data-ngyoyo="1"', 'data-ngensen="1"', 'data-ngensenweb="1"', 'data-nenreflectall="1"', 'data-nenreflectclear="1"', 'data-nendecl-import-all="1"'];
const CHO = { daicho: '賃金台帳', santei: '算定基礎届', gekkaku: '月額変更届', roudou: '労働保険', chosho: '支払調書' };
const KETA = ['_nenRecs', '_nenEmps', '_santeiRows', '_gekkakuRows', '_roudouSum', '_choshoRows'];

async function zenbu(src, dake) {
  const aka = []; let kazu = 0;
  const eq = (a, b, m) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((m || '') + ' 期待 ' + JSON.stringify(b) + ' 実際 ' + JSON.stringify(a)); };
  const ok = (a, m) => { if (!a) throw new Error(m); };
  const T = async (n, f) => { if (dake && !dake.test(n)) return; kazu++; let t = null; try { await Promise.race([f(), new Promise((_, ng) => { t = setTimeout(() => ng(new Error('20秒 待っても 終わらない')), 20000); })]); if (!dake) console.log('  ✓ ' + n); } catch (e) { aka.push(n + ' — ' + (e && e.message)); if (!dake) console.log('  ✗ ' + n + ' — ' + (e && e.message)); } finally { clearTimeout(t); } };
  const G = async (f, slips, emps) => { const x = await gamen(src, kura({ emps: emps || HITO, slips: slips || ZEN() })); try { await f(x); } finally { x.w.close(); } };

  /* ── a 読み口 ── */
  const TAKUSAN = (n) => Array.from({ length: n }, (_, i) => ({ id: 'p' + String(i).padStart(5, '0'), ym: '2026-' + String((i % 12) + 1).padStart(2, '0'), employee_id: 'E' + i, data: { n: i } }));
  const yomi = async (slips, f, ms) => { const k = kura({ slips }), w = nisou(src.s, k); if (ms) w.__KIROKU_MACHI_MS__ = ms; if (f) f(k); try { return { rows: await w.Store.getPayslipsTashika('2026-01', '2026-12'), k }; } catch (e) { return { ng: String(e && e.message), k }; } finally { w.close(); } };
  for (const [n, f, slips] of [
    ['error', (k) => { k.slip = async () => ERR(); }], ['reject', (k) => { k.slip = async () => { throw new Error('通信 落ち'); }; }],
    ['2頁目 error', (k) => { k.slip = async (q) => (q.kara ? ERR() : undefined); }], ['2頁目で 0行', (k) => { k.slip = async (q) => (q.kara ? { data: [], count: 1080, error: null } : undefined); }],
    ['count 無し', (k) => { k.slip = async (q) => ({ data: q.zen.slice(0, 1000), count: null, error: null }); }], ['0行で count 無し', (k) => { k.slip = async () => ({ data: [], count: null, error: null }); }],
    ['頁の 間に 行が 増えて 1行 重なる', (k) => { k.slip = async (q) => (q.kara ? { data: q.zen.slice(999), count: 1081, error: null } : undefined); }],
    ['ログイン切れの 0件（後の 会社の 行が 返らない）', (k) => { k.slip = async () => ({ data: [], count: 0, error: null }); k.kaisha = async (c) => (c > 1 ? { data: null, error: null } : undefined); }],
    ['会社の 行が 無い', (k) => { k.kaisha = async () => ({ data: null, error: null }); }], ['ログイン していない', (k) => { k.uid = null; }],
    ['途中で 口が 替わる', (k) => { k.slip = async () => { k.uid = 'V'; return undefined; }; }],
    ['明細の 返事なし', (k) => { k.slip = () => new Promise(() => {}); }], ['会社の 返事なし', (k) => { k.kaisha = () => new Promise(() => {}); }]])
    await T('a 読み口：' + n + '＝投げる', async () => { const r = await yomi(slips || TAKUSAN(1080), f); ok(r.ng, '投げない（' + (r.rows && r.rows.length) + '行）'); });
  await T('a 読み口：本当の 0行＝[]', async () => { eq((await yomi([])).rows, []); });
  for (const cap of [1000, 300]) await T('a 読み口：1080行＝全部・重なり0（倉庫の 1頁 ' + cap + '）', async () => { const r = await yomi(TAKUSAN(1080), (k) => { k.cap = cap; }); eq([r.rows.length, new Set(r.rows.map((x) => x.employee_id)).size, r.k.tanomi], [1080, 1080, cap === 1000 ? 2 : 4], r.ng); eq(Object.keys(r.rows[0]).sort(), ['data', 'employee_id', 'ym']); });
  await T('a 読み口：1本が 上限の 手前（14秒／15秒の 割合）なら 何本 在っても 通る', async () => { const r = await yomi(gyou(2026), (k) => { k.okure = 280; }, 400); eq(r.rows && r.rows.length, 12, r.ng); });
  await T('h 前の 読み口は そのまま＝失敗を 空に する', async () => { const k = kura({ slips: ZEN() }), w = nisou(src.s, k); eq((await w.Store.getPayslipsByYm('2026-01', '2026-12')).length, 24); k.slip = async () => ERR(); eq(await w.Store.getPayslipsByYm('2026-01', '2026-12'), []); w.close(); });

  /* ── b 年調 ── */
  await T('b 年調：読めた 後に 読み直しが 失敗＝字と［もう一度］・出口 7つとも 0・行は 全部 捨てる', () => G(async (x) => {
    await x.hiraku('nen'); ok(/還付 ¥8,640/.test(x.nen()), '支度：' + x.nen().slice(0, 200)); eq(x.st._nenRecs.length, 24);
    x.k.slip = async () => ERR(); await x.hiraku('nen');
    eq(x.nen(), YOMENAI + 'もう一度'); eq(KETA.map((n) => x.st[n]), KETA.map(() => null), '残った 行');
    x.st.employees[0].nenchoAdj = { ym: '2026-12', amount: -5 }; x.st._nenDecls = { K: { decl: { haiEnabled: false } } };
    for (const t of NEN_DEGUCHI) { ok((await x.utsu('#view-nen', t)).includes(MON), t + ' の 門の 字：' + x.modal()); await x.tojiru(); await machi(20); }
    eq(x.zero(), '[0,0,0,0,1]', '出た 物'); eq(x.st.employees[0].nenchoAdj.amount, -5, '反映済みの 額'); }));
  await T('b 年調：読めて いれば 出口は 今まで 通り 出る', () => G(async (x) => {
    await x.hiraku('nen'); x.osu('[data-nxlsx]'); x.osu('[data-ngyoyo]'); eq(x.deta.xlsx.map((y) => y.na), ['年末調整一覧_2026.xlsx', '給与支払報告書_2026.xlsx']);
    x.osu('[data-ngensenweb]'); await machi(10); x.hai(); await machi(20); eq(x.deta.web, 1); x.osu('[data-ngensen]'); await x.matsu(() => x.deta.pdf > 0, 'PDF');
    x.osu('[data-nenreflectall]'); eq(x.st.employees[0].nenchoAdj, { ym: '2026-12', amount: -8640 }); await x.matsu(() => x.d.querySelector('[data-nenreflectclear]'), '解除の 釦'); x.osu('[data-nenreflectclear]'); eq(x.st.employees[0].nenchoAdj, null); eq(x.modal(), ''); }));

  /* ── c 確認の 窓の 間 ── */
  for (const [n, f] of [['読み直しが 失敗', async (x) => { x.k.slip = async () => ERR(); x.A.renderNenView(); }], ['年が 替わる', async (x) => { await x.tsuki('2027-01'); }], ['読み直しが まだ 終わらない', async (x) => { x.k.slip = () => new Promise(() => {}); x.A.renderNenView(); }], ['同じ 年を もう一度 読んだ（印が 別）', async (x) => { x.A.renderNenView(); }]])
    await T('c Web交付の 窓の 間に ' + n + '＝交付 0回', () => G(async (x) => { await x.hiraku('nen'); x.osu('[data-ngensenweb]'); await machi(10); ok(/よろしいですか/.test(x.modal()), '窓が 出ない'); await f(x); await machi(80); x.hai(); await machi(40); eq(x.deta.web, 0); ok(x.modal().includes(MON), x.modal()); }));
  await T('c 申告の まとめ取り込みの 窓の 間に 読み直しが 失敗＝取り込まない', () => G(async (x) => { await x.hiraku('nen'); x.st._nenDecls = { K: { decl: { haiEnabled: false, fuyoIppan: 3 } } }; const mae = JSON.stringify(x.st.nencho); await x.utsu('#view-nen', 'data-nendecl-import-all="1"'); ok(/まとめて取り込みます/.test(x.modal()), x.modal()); x.k.slip = async () => ERR(); x.A.renderNenView(); await machi(50); x.hai(); await machi(40); eq(JSON.stringify(x.st.nencho), mae); ok(x.modal().includes(MON), x.modal()); }));

  /* ── d 遅れて 着いた 返事 ── */
  const okureru = (x, atari) => { let hanasu; const p = new Promise((r) => { hanasu = r; }); let n = 0; x.k.slip = async (q) => { if (!q.tashika) return undefined; if (n++ === 0) { await p; return atari; } return ERR(); }; return () => hanasu(); };
  for (const [n, atari] of [['行が', undefined], ['失敗が', ERR()]])
    await T('d 年調：2026年の 返事を 待つ 間に 2027年へ 替えて 失敗→ 2026年の ' + n + ' 後から 着く＝何も 描かない・出口 0', () => G(async (x) => {
      x.osu('.bn[data-scr="scr-list"]'); const h = okureru(x, atari); x.osu('.seg-b[data-view="nen"]'); await machi(20); await x.tsuki('2027-01'); await x.matsu(() => x.nen() === YOMENAI + 'もう一度', '2027年の 失敗：' + x.nen());
      let egaki = 0; new x.w.MutationObserver(() => { egaki++; }).observe(x.d.querySelector('#view-nen'), { childList: true });
      h(); await machi(60); eq(egaki, 0, '描いた 回数'); eq([x.nen(), x.st._nenRecs], [YOMENAI + 'もう一度', null]); await x.utsu('#view-nen', 'data-nxlsx="1"'); await x.utsu('#view-nen', 'data-ngensenweb="1"'); eq(x.zero(), '[0,0,0,0,0]'); }));
  await T('d 帳票：算定の 返事を 待つ 間に 部署別へ＝部署別の まま・行は 残らない', () => G(async (x) => { await x.hiraku('dept'); const mae = x.cho(); const h = okureru(x); x.osu('[data-cho="santei"]'); await machi(20); x.osu('[data-cho="dept"]'); h(); await machi(60); eq(x.cho(), mae); eq(x.st._santeiRows, null); }));
  await T('d 帳票：算定を 待つ 間に 台帳へ（台帳は 失敗）＝台帳の 失敗の 字の まま・算定の Excel 0', () => G(async (x) => { await x.hiraku('dept'); const h = okureru(x); x.osu('[data-cho="santei"]'); await machi(20); x.osu('[data-cho="daicho"]'); await x.matsu(() => x.cho().includes(YOMENAI), '台帳の 失敗'); h(); await machi(60); ok(x.cho().includes(YOMENAI), x.cho()); ok((await x.utsu('#view-cho', 'data-choxlsx="santei"')).includes(MON), x.modal()); eq(x.zero(), '[0,0,0,0,0]'); }));
  await T('d 口：待つ 間に 別の 口へ 替わる＝前の 口の 行を 描かない', () => G(async (x) => { await x.hiraku('dept'); const h = okureru(x); x.osu('.seg-b[data-view="nen"]'); await machi(20); x.k.uid = 'V'; x.k.emps = [{ id: 'V1', name: '別口' }]; await x.w.PayslipReloadCloud(); await machi(30); h(); await machi(60); ok(!/甲野|還付/.test(x.nen()), x.nen()); eq(x.st._nenRecs == null, true, '行'); await x.utsu('#view-nen', 'data-nxlsx="1"'); eq(x.deta.xlsx.length, 0); }));

  /* ── e 帳票 5つ ── */
  await T('e 帳票 5つ：失敗＝「読めません」と［もう一度］・Excel/CSV 0→［もう一度］で 読めれば 前と 同じ 表', () => G(async (x) => {
    for (const v of Object.keys(CHO)) {
      x.k.slip = null; await x.hiraku(v); const mae = x.cho(); ok(mae.includes(CHO[v]) && !mae.includes(YOMENAI), v + ' の 支度：' + mae.slice(0, 200));
      x.k.slip = async () => ERR(); await x.hiraku(v); ok(x.cho().endsWith(YOMENAI + 'もう一度'), v + '：' + x.cho().slice(-80)); ok(!/確定済み.*ありません/.test(x.cho()), v + ' が 嘘を 言う');
      if (v !== 'daicho') { ok((await x.utsu('#view-cho', 'data-choxlsx="' + v + '"')).includes(MON), v + ' の Excel の 門'); await x.tojiru(); }
      for (const c of { santei: ['b-santei-csv'], gekkaku: ['b-gekkaku-csv'] }[v] || []) { ok((await x.utsu('#view-cho', 'id="' + c + '"')).includes(MON), c + ' の 門：' + x.modal()); await x.tojiru(); }
      const n = x.k.tanomi; await machi(60); eq(x.k.tanomi, n, '自動で 読み直した'); eq(x.zero(), '[0,0,0,0,0]', v);
      x.k.slip = null; x.osu('[data-choyomi]'); await x.matsu(() => x.cho() === mae, v + ' が 前と 同じ 表に 戻らない：' + x.cho().slice(0, 200));
    } }));
  await T('e 帳票の Excel：読めて いれば 出る（算定・労保・調書・台帳）', () => G(async (x) => { for (const v of ['santei', 'roudou', 'chosho', 'daicho']) { await x.hiraku(v); x.osu('[data-choxlsx="' + v + '"]'); await machi(60); } eq(x.deta.xlsx.map((y) => y.na), ['算定基礎届_2026.xlsx', '労働保険_算定基礎賃金集計_2026年度.xlsx', '支払調書_2026.xlsx', '賃金台帳_2026.xlsx']); eq(x.modal(), ''); }));
  await T('e クラウドの 読みが 落ちて いる 時の［もう一度］＝クラウドから 読み直して 出る', () => G(async (x) => { x.k.cloudOchi = true; await x.w.PayslipReloadCloud(); await x.hiraku('nen'); eq(x.nen(), YOMENAI + 'もう一度'); eq(x.k.tanomi, 0, '落ちて いる 間に 明細を 読んだ'); x.k.cloudOchi = false; x.osu('[data-choyomi]'); await x.matsu(() => /還付 ¥8,640/.test(x.nen()), '戻らない：' + x.nen()); }));
  await T('e 描く 途中の 例外＝「読込に失敗しました」の まま（読めませんと 言わない）・出口 0', () => G(async (x) => { x.k.slip = async () => ({ data: [{ id: 'x', ym: '2026-01', employee_id: 'K', data: { get shikyu() { throw new Error('わざと'); } } }], count: 1, error: null }); await x.hiraku('nen'); eq(x.nen(), '読込に失敗しました。'); ok((await x.utsu('#view-nen', 'data-nxlsx="1"')).includes(MON), x.modal()); }));
  await T('e 台帳Excel（決め6）：失敗＝今の 字で 止まる／待つ 間に 年が 替わる＝作らない', () => G(async (x) => {
    await x.hiraku('daicho'); x.k.slip = async () => ERR(); x.osu('[data-choxlsx="daicho"]'); await x.matsu(() => /過去の月を読み込めませんでした（.*）。Excelは作りません。/.test(x.fuda()), x.fuda()); eq(x.deta.xlsx.length, 0);
    let hanasu; const p = new Promise((r) => { hanasu = r; }); x.k.slip = async () => { await p; }; x.osu('[data-choxlsx="daicho"]'); await machi(20); x.k.slip = null; await x.tsuki('2027-01'); hanasu(); await machi(80); eq(x.deta.xlsx.length, 0); }));

  /* ── f 本当に 0行／手計算 ── */
  await T('f 本当に 0行の 会社＝今までの 画面と 字', () => G(async (x) => {
    await x.hiraku('nen'); ok(/年末調整 2026年/.test(x.nen()) && !x.nen().includes(YOMENAI) && /過不足なし/.test(x.nen()), x.nen().slice(0, 200)); x.osu('[data-nxlsx]'); eq(x.deta.xlsx.length, 1); x.osu('[data-ngyoyo]'); ok(/対象の給与データがありません/.test(x.modal()), x.modal()); await x.tojiru();
    await x.hiraku('daicho'); ok(/この年の確定済み月がありません。/.test(x.cho()), x.cho());
    await x.hiraku('santei'); ok((await x.utsu('#view-cho', 'data-choxlsx="santei"')).includes('4〜6月の確定済み明細がありません。'), x.modal()); await x.tojiru();
    await x.hiraku('roudou'); ok((await x.utsu('#view-cho', 'data-choxlsx="roudou"')).includes('対象年度の確定済み明細がありません。'), x.modal()); }, []));
  /* 手計算＝年収 1,200,000円は 給与所得控除と 基礎控除で 課税所得 0＝年税額 0 ⇒ 源泉 720円×12＝8,640円を 全部 還付 */
  await T('f 1人 10万×12か月＝年税額 0・還付 8,640円（手計算）', () => G(async (x) => { await x.hiraku('nen'); x.osu('[data-nxlsx]'); const r = x.deta.xlsx[0].aoa.find((y) => y[0] === '甲野'); eq([r[1], r[4], r[12]], [1200000, 0, '△8,640']); }, gyou(2026), [HITO[0]]));

  /* ── g 定時決定 ── */
  const teiji = async (x) => { x.osu('.bn[data-scr="scr-settings"]'); x.osu('#set-seg .seg-b[data-set="emp"]'); x.st.employees[0].shaho = Object.assign({}, x.st.employees[0].shaho, { mode: 'teiji', months: [{ pay: '111', days: '1' }, { pay: '222', days: '2' }, { pay: '333', days: '3' }] }); x.A.renderEmpMaster(); for (const o of ['K', 'DK', 'DSKshaho', 'SHDK']) x.st.open[o] = true; x.A.renderEmpMaster(); const b = x.d.querySelector('#emp-list .mco[data-i="0"]'); const t = x.d.createElement('button'); t.dataset.refetch = '1'; b.appendChild(t); t.click(); };
  const pays = (x) => x.st.employees[0].shaho.months.map((m) => m.pay).join();
  await T('g 定時決定：失敗＝手入力の 額が 残り 字が 出る／読めれば 入る', () => G(async (x) => { x.k.slip = async () => ERR(); await teiji(x); await x.matsu(() => x.fuda() === '4〜6月の給与を読めません。標準報酬は変えていません。', x.fuda()); eq(pays(x), '111,222,333'); x.k.slip = null; await teiji(x); await x.matsu(() => pays(x) === '100000,100000,100000', pays(x)); }));
  for (const [n, f] of [['年が 替わる', async (x) => { await x.tsuki('2027-01'); }], ['その人が 居なくなる', async (x) => { x.moto = x.st.employees.shift(); }], ['口が 替わる', async (x) => { x.k.uid = 'V'; x.k.emps = [{ id: 'K', name: '別口の 同じ 番号', shaho: { mode: 'teiji', months: [{ pay: '111' }, { pay: '222' }, { pay: '333' }] } }]; await x.w.PayslipReloadCloud(); }]])
    await T('g 定時決定：待つ 間に ' + n + '＝書かない', () => G(async (x) => { let hanasu; const p = new Promise((r) => { hanasu = r; }); x.k.slip = async (q) => { if (q.tashika) await p; return undefined; }; await teiji(x); await machi(20); await f(x); hanasu(); await machi(60); if (x.moto) x.st.employees.unshift(x.moto); eq(pays(x), '111,222,333'); }));

  /* ── h 触って いない 所 ── */
  await T('h 残業履歴・前月比・賞与の 前月／累計は 前の 読み口の まま', () => G(async (x) => {
    const yonda = []; const B = x.w.Store.getPayslipsByYm; x.w.Store.getPayslipsByYm = (a, b) => { yonda.push(a + '〜' + b); return B(a, b); }; const n = x.k.tanomi;
    ['_prevYm', '_otHistYm', '_bonusPrevYm', '_bonusYtdYm'].forEach((y) => { x.st[y] = null; }); x.osu('.bn[data-scr="scr-input"]'); x.st.bonus = { payYm: '2026-12', byEmp: {} }; x.osu('.imode[data-imode="bonus"]'); x.st._bonusYtdYm = null; await x.A.loadBonusYtd(); await machi(40);
    ok(yonda.includes('2026-11〜2026-11') && yonda.includes('2026-04〜2026-12'), yonda.join(' ')); eq(x.k.tanomi, n, '新しい 読み口を 呼んだ'); eq(x.st._prev && x.st._prev.K, 99280); eq(x.st._bonusYtd, { K: 500000 }); },
  ZEN().concat([{ id: 'psb', ym: '2026-07', employee_id: 'K', data: { kind: 'bonus', confirmed: true, hyojun: 500000 } }])));

  /* ── k 門の 外の Excel ── */
  await T('k 部署別・社保一覧・資格の Excel＝印が 無くても 読みが 失敗しても 出る', () => G(async (x) => { x.k.slip = async () => ERR(); x.st.employees[0].joinYmd = '2026-04-01';
    for (const v of ['dept', 'shakai', 'shikaku']) { await x.hiraku(v); ok(!x.cho().includes(YOMENAI), v + '：' + x.cho().slice(-60)); const m = await x.utsu('#view-cho', 'data-choxlsx="' + v + '"'); eq(m, '', v); }
    eq(x.deta.xlsx.map((y) => y.na), ['部署別集計_2026-12.xlsx', '社保一覧_2026-12.xlsx', '資格取得喪失届_2026-12.xlsx']); }));
  return { aka, kazu };
}

const MOTO = { s: yomu('js/store.js'), a: yomu('js/app.js') };
if (!process.argv.includes('--self-test')) {
  const r = await zenbu(MOTO); console.log('[yomi-kara] ' + (r.aka.length ? '★赤 ' + r.aka.length + '★' : '緑') + '（' + r.kazu + '本）'); process.exit(r.aka.length || !r.kazu ? 1 : 0);
}
/* ★自己確認★＝守りを 1つずつ 外して 赤が 出るか（[名, どちら, 元, 替え, 回す 試験]） */
const WAZA = [
  ['決め1 error を 見ない', 's', "if(!r || r.error) throw new Error('明細を 読めない：'+((r&&r.error&&r.error.message)||'返らない'));", "if(!r || r.error) r={data:[],count:0};", /^a /],
  ['決め1 count 無しを 通す', 's', "if(!Array.isArray(r.data) || typeof r.count!=='number') throw new Error('明細を 読めない：件数が 無い');", "if(typeof r.count!=='number') r.count=r.data.length;", /^a /],
  ['決め1 件数の 突き合わせを 外す', 's', "if(kazu!==r.count) throw new Error('明細を 読めない：件数が 合わない');", '', /^a /],
  ['決め1 後の 会社の 行を 見ない', 's', 'return peji(0).then(function(){ return kaisha(kirokuMachi); })', 'return peji(0).then(function(){ return uid; })', /^a /],
  ['決め1 待つ 上限を 全部で 1つに する', 's', '  Store.getPayslipsTashika = function(ymFrom, ymTo){', '  Store.getPayslipsTashika = function(a, b){ return kirokuMachi(Store.__zen(a, b)); };\n  Store.__zen = function(ymFrom, ymTo){', /^a 読み口：1本が/],
  ['決め1 明細の 上限を 外す', 's', "return kirokuMachi(sb.from('pay_payslips').select('id,ym", "return (function(p){ return p; })(sb.from('pay_payslips').select('id,ym", /^a 読み口：明細の 返事なし/],
  ['決め2 帳票の 返事の 控えを 見ない', 'a', '      if(!choOnaji(h)) return;\n      if(!recs){', '      if(!recs){', /^d 帳票/],
  ['決め2 年調の 返事の 控えを 見ない', 'a', '      if(!choOnaji(h)) return;\n      if(!res[0]){', '      if(!res[0]){', /^d (年調|口)/],
  ['決め2 年調の 失敗を 空に する', 'a', 'if(!res[0]){ host.innerHTML=yomenaiHTML(); return; }', 'if(!res[0]) res[0]=[];', /^b 年調：読めた 後/],
  ['決め2 帳票の 失敗を 空に する', 'a', 'if(!recs){ host.innerHTML=sub+yomenaiHTML(); return; }', 'if(!recs) recs=[];', /^e 帳票 5つ/],
  ['決め3 行を 捨てない', 'a', 'state._nenRecs=null; state._nenEmps=null; state._santeiRows=null;', '', /^b 年調：読めた 後/],
  ['決め3 印を 付けない（読めた 0行も 止まる）', 'a', 'h.rows=rows; _choYomi=h;', 'h.rows=rows;', /^f 本当に/],
  ['決め4 門を 外す', 'a', "uiAlert('給与の記録を読めていないので出せません。もう一度 読み込んでください。'); return null;", 'return {};', /^(b 年調：読めた 後|e 帳票 5つ)/],
  ['決め4 窓の 後の 門を 外す', 'a', "if(!choMon('nen', yomi)) return;", '', /^c Web/],
  ['決め4 窓の 前と 同じ 印かを 見ない', 'a', '&& (!mae || mae===_choYomi)', '', /^c Web/],
  ['決め4 取り込みの 窓の 後の 門を 外す', 'a', "if(!choMon('nen', iYomi)) return;", '', /^c 申告/],
  ['決め4 年調の 一覧の 門を 外す', 'a', "function nenDownloadXlsx(){\n    if(!choMon('nen')) return;", 'function nenDownloadXlsx(){', /^b 年調：読めた 後/],
  ['決め4 給与支払報告書の 門を 外す', 'a', "function downloadGyoyoHoukoku(){\n    if(!choMon('nen')) return;", 'function downloadGyoyoHoukoku(){', /^b 年調：読めた 後/],
  ['決め4 源泉徴収票の 印刷の 門を 外す', 'a', "if(nenPdfBusy) return;\n    if(!choMon('nen')) return;", 'if(nenPdfBusy) return;', /^b 年調：読めた 後/],
  ['決め4 Web交付の 初めの 門を 外す', 'a', "var yomi=choMon('nen'); if(!yomi) return;", 'var yomi=null;', /^b 年調：読めた 後/],
  ['決め4 給与への 反映の 門を 外す', 'a', "if(!choMon('nen')) return;\n        if(nenTomeru()) return;\n        var rM=", 'if(nenTomeru()) return;\n        var rM=', /^b 年調：読めた 後/],
  ['決め4 取り込みの 初めの 門を 外す', 'a', "var iYomi=choMon('nen'); if(!iYomi) return;", 'var iYomi=null;', /^b 年調：読めた 後/],
  ['決め4 帳票の Excel の 門を 外す', 'a', "||kind==='roudou') && !choMon(kind)) return;", "||kind==='roudou') && false) return;", /^e 帳票 5つ/],
  ['決め4 反映の 取り消しの 門を 外す', 'a', "if(e.target.closest('[data-nenreflectclear]')){ if(!choMon('nen')) return;", "if(e.target.closest('[data-nenreflectclear]')){", /^b 年調：読めた 後/],
  ['決め4 算定CSVの 門を 外す', 'a', "if(!choMon('santei')) return;", '', /^e 帳票 5つ/],
  ['決め4 月変CSVの 門を 外す', 'a', "if(!choMon('gekkaku')) return;", '', /^e 帳票 5つ/],
  ['決め4 部署別も 門に 入れて しまう', 'a', "if((kind==='chosho'||", "if((kind==='dept'||kind==='chosho'||", /^k /],
  ['決め5 クラウドが 落ちて いても 画面だけ 読み直す', 'a', 'if(soukoNG()){ reloadCloud(); soukoRedraw(); return; } if(_choGamen', 'if(_choGamen', /^e クラウド/],
  ['決め6 台帳Excelの 年を 見ない', 'a', '|| nenYear()!==year) return;', ') return;', /^e 台帳Excel/],
  ['決め7 失敗でも 書く', 'a', "if(!rows){ toast('4〜6月の給与を読めません。標準報酬は変えていません。'); if(cb)cb(); return; }", '', /^g /],
  ['決め7 年と 口を 見ない', 'a', 'if(_stateKuchi!==tKuchi || PayrollCalc.getTeijiYms(state.month)[0]!==yms[0]) return;', '', /^g 定時決定：待つ/],
];
let dame = 0;
for (const [n, d, a, b, re] of WAZA) {
  if (MOTO[d].split(a).length !== 2) { console.log('  ✗ 壊す 所が 1つに 決まらない（' + (MOTO[d].split(a).length - 1) + '） … ' + n); dame++; continue; }
  const r = await zenbu(Object.assign({}, MOTO, { [d]: MOTO[d].replace(a, () => b) }), re);
  console.log((r.aka.length ? '  ✓ 赤 ' + r.aka.length + '／' + r.kazu : '  ✗ ★緑の まま（' + r.kazu + '本）★') + ' … ' + n); if (!r.aka.length) dame++;
}
console.log('[yomi-kara --self-test] 壊し ' + WAZA.length + '・見逃し ' + dame); process.exit(dame ? 1 : 0);
