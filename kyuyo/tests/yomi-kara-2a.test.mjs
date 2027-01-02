/* yomi-kara-2a.test.mjs — ★賞与は、前月の給与と 年度の賞与累計を 倉庫から 読めた時だけ 計算して 外へ 出す★（2027-01-02 YOMI-KARA-2A）
 * ★穴★ 読めない 時に 0 扱いで 計算し、健保＋介護 41,974円が 正の 所を 115,000円で 確定・振込・公開できた。
 * ★通信なし★＝本物の app.js・store.js を jsdom で、倉庫だけ 偽物。★期待値は 手計算の 数★（アプリの 率から 引かない）。
 * 手計算 a（東京・2025-12・介護あり・累計500万・賞与200万）… 健保の 対象＝573万−500万＝73万円。
 *     健保 73万×9.91%÷2＝36,171.5→36,171／介護 73万×1.59%÷2＝5,803.5→5,803 ＝ 41,974（五捨六入）。累計0なら 99,100＋15,900＝115,000
 * 手計算 c（東京・2026-12・介護なし・扶養0・賞与50万）… 健保 50万×(9.85＋0.23)%÷2＝25,200／厚年 45,750／雇用 50万×0.5%＝2,500 ＝ 73,450
 *     源泉 (500,000−73,450)＝426,550 × 4.084%（前月20万）＝17,420／× 6.126%（前月30万）＝26,130
 * 画面の 大きさ・指・変換中（i・i2・k・l）は 実ブラウザの 試験で 見る。
 * 使い方: node kyuyo/tests/yomi-kara-2a.test.mjs [--dake=^a] ／ --self-test（守りを 1つずつ 外して 赤に なるか）
 *         --mae=<dir>（<dir>/app.js・store.js を 本体の 代わりに 読む＝直す前の コードで 赤に なる事を 見る） */
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url'; import { createRequire } from 'node:module';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const { JSDOM, VirtualConsole } = createRequire(import.meta.url)('jsdom');
const arg = (n) => (process.argv.find((a) => a.startsWith('--' + n + '=')) || '').slice(n.length + 3);
const yomu = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');
const machi = (ms) => new Promise((r) => setTimeout(r, ms));
const HTML = yomu('index.html');
const SRCS = [...HTML.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1].replace(/\?.*$/, '')).filter((s) => !/^https?:|supabase|supa-config|auth/.test(s)).map((s) => [s, yomu(s)]);
const J = (x) => JSON.parse(JSON.stringify(x));
const ERR = () => ({ data: null, error: { message: '倉庫の 失敗' }, count: null });
const YOMI = '前月の給与と今年度の賞与を読み込んでいます', NG = '前月の給与か今年度の賞与を読めないので、賞与を計算できません。', MOU = '前月の給与か今年度の賞与を読めないので、賞与を計算できません。 もう一度';
const KINSHI = /NaN|undefined|¥0(?![\d,])|月額表|見直して|対象者なし|未取得です|源泉が 未定/;   /* 未定の 人の 画面に 在っては いけない 字 */
const T0 = '2026-01-01T00:00:00.000Z';

/* ── 人（控除の 形だけ 違う）── */
const FURI = { furiBankNo: '0001', furiBankName: 'ﾐｽﾞﾎ', furiBranchNo: '001', furiBranchName: 'ﾎﾝﾃﾝ', furiYokin: '普通', furiAccount: '1234567', furiKana: 'ｺｳﾉ' };
const hito = (id, o = {}) => ({ id, name: '甲野' + id, pref: '東京都', birthYmd: '1990-01-01', joinYmd: '2015-04-01', payType: '月給', base: '300000', fuyou: '0', taxClass: 'ko', ...FURI, ...o });
const KAIGO = hito('K', { birthYmd: '1975-06-15' });   /* 50歳＝介護保険の 対象 */
const ps = (ym, id, kazei) => ({ id: 'ps_' + ym + '_' + id, ym, employee_id: id, data: { kind: 'monthly', confirmed: true, kazei, net: 1 } });
const psb = (ym, id, hyojun) => ({ id: 'psb_' + ym + '_' + id, ym, employee_id: id, data: { kind: 'bonus', confirmed: true, hyojun, net: 1, kazei: 999999 } });
const SHOYO = (ym, byEmp) => ({ payYm: ym, payDay: ym + '-10', byEmp });
const COMPANY = { name: '試しの会社', furiCode: '0000000001', furiName: 'ﾀﾒｼ', furiBankName: 'ﾐｽﾞﾎ', furiBankNo: '0001', furiBranchName: 'ﾎﾝﾃﾝ', furiBranchNo: '001', furiYokin: '普通', furiAccount: '7654321' };

/* ── 偽の 倉庫 ──  k.slip(q)＝前月・年度の 読みを 握る（undefined＝本当の 行） */
function kura(o) {
  const k = { uid: 'U', emps: o.emps, slips: o.slips || [], slip: o.slip || null, cap: o.cap || 1000, kumo: o.kumo || null, yomi: 0, co: { company: COMPANY, month: o.month, bonus: J(o.bonus), confirmed: {} }, ua: T0 };
  const from = (t) => {
    const f = []; let cols = '', hitotsu = false, count = false, kara = 0, made = 1e9, kaku = false; const jun = [];
    const q = { select(c, x) { cols = c || ''; count = !!(x && x.count); return q; }, in() { return q; }, is() { return q; },
      eq(c, v) { if (c === 'ym') f.push((r) => r.ym === v); return q; }, gte(c, v) { f.push((r) => r[c] >= v); q.g = v; return q; }, lte(c, v) { f.push((r) => r[c] <= v); q.l = v; return q; },
      order(c) { jun.push(c); return q; }, range(a, b) { kara = a; made = b; return q; }, maybeSingle() { hitotsu = true; return q; }, single() { hitotsu = true; return q; },
      upsert() { kaku = true; return q; }, update() { kaku = true; return q; }, insert() { kaku = true; return q; }, delete() { kaku = true; return q; }, then(a, b) { return hashiru().then(a, b); } };
    const hashiru = async () => {
      if (t === 'pay_companies') {
        if (kaku) return { data: hitotsu ? { updated_at: k.ua } : [{ updated_at: k.ua }], error: null };
        if (cols === 'account_id') return { data: { account_id: k.uid }, error: null };
        if (k.kumo) { const r = await k.kumo(); if (r !== undefined) return r; }
        return { data: { account_id: k.uid, data: J(k.co), updated_at: k.ua }, error: null };
      }
      if (t === 'pay_employees') return { data: k.emps.map((d, i) => ({ id: d.id, data: J(d), sort: i })), count: k.emps.length, error: null };
      if (t !== 'pay_payslips' || kaku) return hitotsu ? { data: null, error: null } : { data: [], count: 0, error: null };
      const zen = k.slips.filter((r) => f.every((g) => g(r))); jun.slice().reverse().forEach((c) => zen.sort((a, b) => (a[c] < b[c] ? -1 : a[c] > b[c] ? 1 : 0)));
      if (q.l != null && /^(id,)?ym,/.test(cols)) {   /* 範囲の 読み（直す前＝ym,…／直した 後＝id,ym,…） */
        if (/^id,/.test(cols) && kara === 0) k.yomi++;
        await machi(1);   /* 返事は 必ず 次の 拍で＝読みが 増え続ける 壊しでも 時計が 動く（固まらず 赤に なる） */
        if (k.slip) { const r = await k.slip({ kara, g: q.g, l: q.l, zen }); if (r !== undefined) return r; }
      }
      return { data: J(zen.slice(kara, Math.min(made + 1, kara + k.cap))), count: count ? zen.length : null, error: null };
    };
    return q;
  };
  k.client = { from, rpc: () => from('rpc'), removeChannel() {}, channel: () => ({ on() { return this; }, subscribe() { return this; } }),
    auth: { getUser: async () => ({ data: { user: { id: k.uid } }, error: null }), getSession: async () => ({ data: { session: null } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) } };
  return k;
}
async function gamen(src, o) {
  const k = o.kuchiNashi ? null : kura(o);
  const w = new JSDOM(HTML.replace(/<script[\s\S]*?<\/script>/g, ''), { runScripts: 'dangerously', url: 'http://localhost/', pretendToBeVisual: true, virtualConsole: new VirtualConsole() }).window, d = w.document;
  w.__YOMI_MACHI_MS__ = 50; w.__KIROKU_MACHI_MS__ = 400; w.scrollTo = () => {}; w.Element.prototype.scrollIntoView = () => {}; w.fetch = () => Promise.reject(new Error('通信なし'));
  if (k) { w.SUPA = { url: 'https://x.supabase.co', key: 'a' }; w.supabase = { createClient: () => k.client }; }
  for (const [s, c] of SRCS) { const e = d.createElement('script'); e.textContent = s.endsWith('js/app.js') ? src.a : s.endsWith('js/store.js') ? src.s : c; d.body.appendChild(e); }
  const A = w.__PAYSLIP_TEST, st = A.state;
  for (let i = 0; i < 200 && !(st._souko === 'ok' && (!k || st.employees.length)); i++) await machi(10);
  if (st._souko !== 'ok') throw new Error('立ち上がらない（' + st._souko + '）');
  if (!k) { st.company = Object.assign(A.defCompany(), COMPANY); st.employees = o.emps.map((e) => A.mergeEmp(J(e))); st.month = o.month; st.bonus = J(o.bonus); }
  /* 外へ 出た 物 */
  const deta = { hozon: [], getsuji: [], web: 0, meisai: 0, furiX: 0, zengin: [], pdf: 0, todoke: [] };
  w.Store.savePayslip = (ym, id, data, kind) => { (kind === 'bonus' ? deta.hozon : deta.getsuji).push({ ym, id, data: J(data), kind }); return Promise.resolve({ ok: true }); };
  w.Store.publishMeisai = async (items) => { deta.web += items.length; };
  w.Store.listMeisaiPub = async () => [];
  w.PayslipXlsx.download = () => { deta.meisai++; };
  w.PayslipXlsx.downloadSheets = (sh, op) => { if (/^振込/.test(op.filename)) deta.furiX++; else if (/^賞与支払届/.test(op.filename)) deta.todoke.push(sh[0].aoa); else deta.meisai++; };
  w.FileOut = { deliver: async (b, na) => { deta.zengin.push(Buffer.from(b).toString('latin1')); }, sharePdf: async () => ({}) };
  w.html2canvas = async () => { deta.pdf++; return { width: 794, height: 600, toDataURL: () => 'data:image/jpeg;base64,xx' }; };
  w.jspdf = { jsPDF: function () { this.addPage = this.addImage = this.save = () => {}; this.output = () => 'B'; } }; w.URL.createObjectURL = () => 'blob:x'; w.URL.revokeObjectURL = () => {}; w.open = () => null;
  const q = (s) => d.querySelector(s);
  const x = { w, d, A, st, k, deta, q,
    osu: (s) => { const b = q(s); if (!b) throw new Error('釦が 無い ' + s); b.click(); }, ji: (s) => (q(s) || {}).textContent || '', fuda: () => x.ji('#app-toast'),
    zero: () => [deta.hozon.length, deta.web, deta.meisai, deta.furiX, deta.zengin.length, deta.pdf].join(), onboard: () => !!st.onboardOutput,
    modal: () => [...d.querySelectorAll('.ui-modal-card')].map((c) => c.textContent).join('|'),
    hai: () => { const b = [...d.querySelectorAll('.ui-modal-btn')]; (b.find((y) => y.classList.contains('primary')) || b[0]).click(); },
    tojiru: async () => { for (let i = 0; i < 5 && q('.ui-modal-card'); i++) { x.hai(); await machi(5); } },
    matsu: async (f, n) => { for (let i = 0; i < 200; i++) { if (f()) return; await machi(10); } throw new Error('待っても 来ない：' + n); },
    nyuryoku: () => { x.osu('.bn[data-scr="scr-input"]'); x.osu('.imode[data-imode="bonus"]'); },
    insatsu: () => { x.osu('.bn[data-scr="scr-print"]'); x.osu('.pmode[data-pmode="bonus"]'); },
    furikomi: () => { st.printMode = 'bonus'; x.osu('.bn[data-scr="scr-furikomi"]'); },
    /* ★jsdom は srcdoc を 読まない★＝下絵が 出来た 事に する */
    shitae: () => { const c = q('#frame').contentDocument; c.open(); c.write(q('#frame').srcdoc || ''); c.close(); if (q('#frame').onload) q('#frame').onload(); return c.body.textContent; },
    gyou: (ji) => { const l = [...d.querySelectorAll('#bonus-view .calc-line')].find((e) => e.firstElementChild.textContent.startsWith(ji)); return l ? l.querySelector('.v').textContent : '（無い）'; },
    utsu: (el, v) => { el.value = v; el.dispatchEvent(new w.Event('input', { bubbles: true })); el.dispatchEvent(new w.Event('change', { bubbles: true })); },
    yubi: (el) => { el.dispatchEvent(new w.Event('pointerdown', { bubbles: true })); },
    yomijiZen: () => [...d.querySelectorAll('.screen.active [data-yomiji]')].map((e) => e.textContent).join('|') };
  /* 読みが 終わる（成否とも）まで 待つ＝重い 時も 途中で 測らない。直す前の コードは 印が 無いので 時間で 待つ */
  x.owatta = async () => { await machi(40); if (A.byNakami) await x.matsu(() => /^(ok|ng)$/.test(A.byNakami().k), '読みの 終わり'); else await machi(80); await machi(10); };
  /* ★6つの 出口を、釦が 灰色でも 灰色を 外して 押す★＝門 その物を 見る。[名, 開く, 釦, 後始末] */
  x.deguchi = async () => {
    const r = [];
    for (const [na, aku, s] of [['確定', x.nyuryoku, '[data-confirm-bonus]'], ['Web公開', x.insatsu, '#b-webpub'], ['明細Excel', x.insatsu, '#b-xlsx'], ['PDF', x.insatsu, '#b-print'], ['全銀', x.furikomi, '#b-zengin'], ['振込Excel', x.furikomi, '#b-furixlsx']]) {
      aku(); await x.owatta(); if (s === '#b-print') { x.shitae(); await machi(90); for (let i = 0; i < 30 && q(s).disabled; i++) await machi(10); }   /* 枚数を 数え直す 呼び出し（80ms）の 後 */
      const b = q(s); if (!b) { r.push(na + '：釦なし'); continue; }
      const mae = x.zero(), hai = b.disabled, deta1 = async () => { for (let i = 0; i < 60 && x.zero() === mae && !x.modal(); i++) await machi(10); };   /* 出るか 窓が 出るまで */ b.disabled = false; b.click(); await deta1(); if (na === 'Web公開' && /公開/.test(x.modal()) && !x.modal().includes('読')) { x.hai(); await machi(20); await deta1(); } await machi(20);
      const ji = x.modal(); await x.tojiru(); await machi(10); r.push(na + (x.zero() === mae ? '：出ない' : '：★出た★') + (hai ? '・灰' : '') + (ji.includes(NG) ? '・字' : ''));
    }
    return r;
  };
  return x;
}
const ZENBU_DENAI = ['確定：出ない・灰・字', 'Web公開：出ない・字', '明細Excel：出ない・字', 'PDF：出ない・灰・字', '全銀：出ない・灰・字', '振込Excel：出ない・灰・字'];
const ZENBU_DERU = ['確定：★出た★', 'Web公開：★出た★', '明細Excel：★出た★', 'PDF：★出た★', '全銀：★出た★', '振込Excel：★出た★'];
const KAKU_TOME = 'まだ出していません。\n通信を確かめて、もう一度押してください';   /* 確定は 押した 後に 必ず 倉庫を 読む（SHOYO-ZERO-UE） */

async function zenbu(src, dake) {
  const aka = []; let kazu = 0;
  const eq = (a, b, m) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((m || '') + ' 期待 ' + JSON.stringify(b) + ' 実際 ' + JSON.stringify(a)); };
  const ok = (a, m) => { if (!a) throw new Error(m); };
  const T = async (n, o, f) => { if (dake && !dake.test(n)) return; kazu++; let t = null, x = null;
    try { await Promise.race([(async () => { x = await gamen(src, o); await f(x); })(), new Promise((_, ng) => { t = setTimeout(() => ng(new Error('20秒 待っても 終わらない')), 20000); })]); if (!src.damaru) console.log('  ✓ ' + n); }
    catch (e) { aka.push(n + ' … ' + e.message); if (!src.damaru) console.log('  ✗ ' + n + '\n      ' + String(e.message).slice(0, 900)); }
    finally { clearTimeout(t); if (x) { await machi(80); x.w.close(); } } };   /* 残りの 読みが 着いてから 閉じる */

  /* ── a ── */
  const aO = (o = {}) => ({ emps: [KAIGO], month: '2025-12', bonus: SHOYO('2025-12', { K: { amount: '2000000', prevAfter: '400000', ytd: '' } }), slips: [ps('2025-11', 'K', 400000), psb('2025-07', 'K', 5000000)], ...o });
  await T('a 読めた＝健保36,171＋介護5,803＝41,974・6つとも 出る・保存と 公開の 額も 同じ', aO(), async (x) => {
    x.nyuryoku(); await x.matsu(() => x.gyou('健康保険') === '¥36,171', x.gyou('健康保険')); eq(x.gyou('介護保険'), '¥5,803'); eq(x.yomijiZen(), '');
    eq(await x.deguchi(), ZENBU_DERU); const h = x.deta.hozon[0]; eq([h.kind, h.data.si.health + h.data.si.kaigo, h.data.hyojun], ['bonus', 41974, 2000000]); ok(x.onboard(), '出したのに 印が 立たない'); });
  for (const [n, o] of [['error', { slip: async () => ERR() }], ['2頁目で 切れる', { cap: 1, slip: async (q) => (q.kara ? ERR() : undefined) }]])
    await T('a 読めない（' + n + '）＝「—」・6つとも 出ない・保存0・公開0・「出した」の 印も 立たない', aO(o), async (x) => {
      x.nyuryoku(); await x.owatta(); const kesu = x.q('[data-confirm-bonus]'); if (!kesu.disabled) { kesu.click(); await machi(60); const si = (x.deta.hozon[0] || { data: { si: {} } }).data.si; throw new Error('確定が 押せた＝保存 ' + x.deta.hozon.length + '（健保＋介護 ' + (si.health + si.kaigo) + '円）・公開 ' + x.deta.web); } ok(!/99,100|15,900|115,000/.test(x.ji('#bonus-view')), '累計0の 額が 出た：健保' + x.gyou('健康保険') + '・介護' + x.gyou('介護保険'));
      eq(await x.deguchi(), ZENBU_DENAI); eq(x.zero(), '0,0,0,0,0,0'); eq(x.onboard(), false, '「出した」の 印');
      x.nyuryoku(); await x.owatta(); eq(['健康保険', '介護保険', '厚生年金', '雇用保険', '源泉所得税', '差引支給額'].map(x.gyou), ['—', '—', '—', '—', '—', '—']); eq(x.ji('#bonus-view .acc-net'), '—');
      eq(x.yomijiZen(), MOU); eq(x.ji('[data-confirm-bonus]'), 'この賞与を確定（前月の給与を読めません）'); ok(!KINSHI.test(x.ji('#bonus-view')), x.ji('#bonus-view').match(KINSHI)); });
  const todoke = async (x) => { x.nyuryoku(); await x.owatta(); x.osu('[data-bonus-harau]'); return x.deta.todoke.pop()[1]; };
  const a2O = (o) => aO({ bonus: SHOYO('2025-12', { K: { amount: '2000000', prevAfter: '', ytd: '' } }), ...o });
  await T('a2 前月の 手入力なしでも 振込・明細・公開が 出ない・画面に 嘘の 字が 無い', a2O({ slip: async () => ERR() }), async (x) => {
    eq(await x.deguchi(), ZENBU_DENAI); eq(x.zero(), '0,0,0,0,0,0');
    x.nyuryoku(); await x.owatta(); ok(!KINSHI.test(x.ji('#bonus-view')), '賞与の 画面：' + x.ji('#bonus-view').match(KINSHI)); eq(x.yomijiZen(), MOU); ok(x.ji('#bonus-view').includes('前月の給与: —'), '前月の 箱');
    eq(x.q('[data-by="K"]').placeholder, '—'); eq(x.d.querySelectorAll('#bonus-view .icard .cr-warn').length, 0, '人の 札の 赤い箱');
    x.insatsu(); await x.owatta(); eq(x.yomijiZen(), MOU); const s = x.shitae(); ok(!/NaN|undefined|¥0(?![\d,])/.test(s) && (s.match(/—/g) || []).length >= 7, '下絵：' + s.slice(0, 300)); await machi(90); eq(x.ji('#b-print'), '印刷 / PDF保存（読めません）');
    x.furikomi(); await x.owatta(); eq(x.yomijiZen(), MOU); ok(!KINSHI.test(x.ji('#furi-box')) && !/計算できなかった/.test(x.ji('#furi-box')), '振込：' + x.ji('#furi-box').slice(-400)); eq([x.ji('#b-zengin'), x.ji('#b-furixlsx')], ['全銀ファイル（読めません）', '振込一覧Excel（読めません）']); });
  await T('a2 賞与支払届は 読めなくても 出る（賞与額 2,000,000・標準賞与額 2,000,000・573万だけ 未確認）', a2O({ slip: async () => ERR() }), async (x) => { const g = await todoke(x); eq([g[4], g[6], g[7], g[8]], [2000000, 2000000, 2000000, '健保 年573万上限は未確認／厚年 150万上限']); });
  await T('a2 賞与支払届（読めた時）＝額は 同じ・備考は 573万上限', a2O(), async (x) => { const g = await todoke(x); eq([g[4], g[6], g[7], g[8]], [2000000, 2000000, 2000000, '健保 年573万上限／厚年 150万上限']); });
  await T('a 二重の守り＝門を 通らずに 呼んでも 保存は 書かずに reject・公開は 言って reject', aO({ slip: async () => ERR() }), async (x) => {
    x.nyuryoku(); await x.owatta(); let n = 0; await x.A.saveBonusPayslips().catch(() => { n++; }); await x.A.publishMeisaiNow(true, { silent: true }).catch(() => { n++; }); eq([n, x.deta.hozon.length, x.deta.web], [2, 0, 0]); ok(/Web明細は 出していません/.test(x.fuda()), x.fuda());
    const t = x.A.buildTransfers('bonus')[0]; eq([t.keisanOchi, t.ready, t.yomiMitei], [true, false, true]); x.A.furiKeisanOchiKaku('bonus', () => { throw new Error('振込が 出た'); }); });

  /* ── b ── */
  const bO = (o = {}) => ({ emps: [hito('K')], month: '2026-12', bonus: SHOYO('2026-12', { K: { amount: '500000', prevAfter: '', ytd: '' } }), slips: [ps('2026-11', 'K', 200000)], ...o });
  for (const [n, aku, kaku, miru] of [['賞与の 画面', (x) => x.nyuryoku(), (x) => x.utsu(x.q('[data-ba="K"]'), '500000'), (x) => x.gyou('源泉所得税') === '¥17,420'],
    ['印刷', (x) => x.insatsu(), (x) => x.A.doPreview(), (x) => (x.q('#frame').srcdoc || '').includes('17,420')], ['振込', (x) => x.furikomi(), (x) => x.A.renderFuri(), (x) => x.ji('#b-zengin') === '全銀ファイル（1件 ¥409,130）']])
    await T('b ' + n + '＝読めないまま 30回 描いても 読みは 1回・［もう一度］で ＋1回・成功で 額', bO({ slip: async () => ERR() }), async (x) => {
      await machi(30); const n0 = x.k.yomi; aku(x); await x.matsu(() => x.yomijiZen() === MOU, x.yomijiZen()); const n1 = x.k.yomi; ok(n1 - n0 >= 1 && n1 - n0 <= 2, '開いた 時の 読み ' + (n1 - n0));
      for (let i = 0; i < 30; i++) kaku(x); x.A.persistSave(); x.st.company.name = '別の 名'; x.A.persistSaveDebounced(); await machi(650); eq(x.k.yomi, n1, '描いて 読みが 増えた'); eq(x.yomijiZen(), MOU);
      let ake; const p = new Promise((r) => { ake = r; }); x.k.slip = async () => { await p; return undefined; };
      x.osu('.screen.active [data-yomi-mou]'); eq(x.yomijiZen(), YOMI, '押して すぐの 字'); await machi(30); eq(x.k.yomi, n1 + 1); ok(!x.q('.screen.active [data-yomi-mou]'), '読み中に［もう一度］が 在る'); ake(); await x.matsu(() => miru(x), '額'); eq(x.yomijiZen(), ''); eq(x.k.yomi, n1 + 1); });
  await T('b 読みは 前月と 年度の はじめの 早い方から 支給月まで 1本', bO(), async (x) => { const L = []; x.k.slip = async (q) => { L.push(q.g + '〜' + q.l); }; x.st.inputMode = 'monthly'; await x.A.bonusYomu(); L.length = 0; x.A.byMidoku(); await x.A.bonusYomu(); eq(L, ['2026-04〜2026-12']); x.st.bonus.payYm = '2026-04'; await x.A.bonusYomu(); eq(L[1], '2026-03〜2026-04'); x.st.bonus.payYm = '2027-02'; await x.A.bonusYomu(); eq(L[2], '2026-04〜2027-02'); });
  await T('b 読む 関数が 無い＝読めない', bO(), async (x) => { x.w.Store.getPayslipsTashika = undefined; x.nyuryoku(); eq(x.yomijiZen(), MOU); });

  /* ── c ── */
  for (const [zen, zei, te] of [[200000, '¥17,420', '¥409,130'], [300000, '¥26,130', '¥400,420']])
    await T('c 賞与50万・前月 ' + zen + '＝源泉 ' + zei + '・手取り ' + te, bO({ slips: [ps('2026-11', 'K', zen)] }), async (x) => { x.nyuryoku(); await x.matsu(() => x.gyou('源泉所得税') === zei, x.gyou('源泉所得税'));
      eq([x.gyou('健康保険'), x.gyou('厚生年金'), x.gyou('雇用保険'), x.gyou('差引支給額')], ['¥25,200', '¥45,750', '¥2,500', te]); ok(x.ji('#bonus-view').includes('（前月2026-11から自動）'), '前月の 箱'); });

  /* ── d ── */
  await T('d 4月支給＝3月の 賞与は 累計に 入らない・前月（3月）の 値は 使う', bO({ month: '2026-04', bonus: SHOYO('2026-04', { K: { amount: '2000000', prevAfter: '', ytd: '' } }), slips: [ps('2026-03', 'K', 200000), psb('2026-03', 'K', 5000000), psb('2026-04', 'K', 4000000)] }), async (x) => { await x.A.bonusYomu(); eq(x.A.byNakami().prev, { K: 200000 }); eq(x.A.byNakami().ytd, {}); eq(x.A.computeBonus(x.st.employees[0]).si.kenpoBase, 2000000); });
  await T('d 前月でない 月の kazei・賞与の 行の kazei は 前月の 値に しない', bO({ slips: [ps('2026-10', 'K', 300000), ps('2026-11', 'K', 200000), ps('2026-12', 'K', 300000), psb('2026-11', 'K', 1000000), psb('2026-07', 'K', 500000)] }), async (x) => { await x.A.bonusYomu(); const n = x.A.byNakami(); eq(n.prev, { K: 200000 }); eq(n.ytd, { K: 1500000 }); });

  /* ── e ── */
  await T('e 前の 支給月の 返事が 替えた 後に 着く＝使わない', bO({ month: '2026-07', bonus: SHOYO('2026-07', { K: { amount: '500000', prevAfter: '', ytd: '' } }), slips: [ps('2026-06', 'K', 300000), ps('2026-11', 'K', 200000)] }), async (x) => {
    await machi(30); const ake = {}; x.k.slip = (q) => new Promise((r) => { ake[q.l] = () => r(undefined); }); x.nyuryoku(); await x.matsu(() => ake['2026-07'], '7月の 読み');
    x.utsu(x.q('[data-bn="payYm"]'), '2026-12'); await x.matsu(() => ake['2026-12'], '12月の 読み'); ake['2026-07'](); await machi(40); eq(x.gyou('源泉所得税'), '—'); eq(x.yomijiZen(), YOMI); ake['2026-12'](); await x.matsu(() => x.gyou('源泉所得税') === '¥17,420', x.gyou('源泉所得税')); });
  await T('e 口が 替わる＝前の 口の 返事を 使わない', bO(), async (x) => { await machi(30); const ake = []; x.w.Store.getPayslipsTashika = () => new Promise((r) => { ake.push(r); }); x.nyuryoku(); await x.matsu(() => ake.length, '読み'); const p = x.A.bonusYomu(); x.w.Store.setKakuKuchi('V'); ake[0]([ps('2026-11', 'K', 300000)]); await p; await machi(30); eq(x.gyou('源泉所得税'), '—'); eq(ake.length, 2, '新しい 口の 読み'); ake[1]([ps('2026-11', 'K', 200000)]); await x.matsu(() => x.gyou('源泉所得税') === '¥17,420', x.gyou('源泉所得税')); });
  await T('e 同じ 月で 開き直した＝前の 読みの 遅い 返事を 使わない', bO(), async (x) => { await machi(30); const ake = []; x.w.Store.getPayslipsTashika = () => new Promise((r) => { ake.push(r); }); x.nyuryoku(); await x.matsu(() => ake.length, '1本目'); const n = ake.length; x.osu('.bn[data-scr="scr-input"]'); await x.matsu(() => ake.length > n, '2本目'); ake[ake.length - 1]([ps('2026-11', 'K', 200000)]); await x.matsu(() => x.gyou('源泉所得税') === '¥17,420', '額'); ake[0]([ps('2026-11', 'K', 300000)]); await machi(40); eq(x.gyou('源泉所得税'), '¥17,420'); eq(x.A.byNakami().prev, { K: 200000 }); });

  /* ── f ── */
  const owari = (x, na) => (na === '印刷' ? (x.q('#frame').srcdoc || '').includes('17,420') : x.ji('#b-zengin') === '全銀ファイル（1件 ¥409,130）');
  for (const [na, aku] of [['印刷', (x) => x.insatsu()], ['振込', (x) => x.furikomi()]]) {
    for (const [n, mae] of [['倉庫の 中身を 当てる', (x) => { x.k.ua = '2026-06-01T00:00:00.000Z'; }], ['手元を 採る', (x) => { x.st.company.name = '手元の 直し'; x.A.persistSaveDebounced(); }], ['空（!r）', (x) => { x.k.kumo = async () => ({ data: null, error: null }); }], ['読む 関数が 無い（早い return）', (x) => { x.w.Store.cloudLoadState = undefined; }]])
      await T('f ' + na + 'を 開いた まま 倉庫を 読み直す：' + n + '＝最後に 額', bO(), async (x) => { aku(x); await x.matsu(() => owari(x, na), '初めの 額'); mae(x); const n0 = x.k.yomi; await x.w.PayslipReloadCloud(); await x.matsu(() => owari(x, na), '最後の 額・' + x.yomijiZen()); await machi(40); eq(x.yomijiZen(), ''); ok(x.k.yomi > n0, '読み直して いない'); eq(x.A.byNakami().k, 'ok'); });
    await T('f ' + na + 'を 開いた まま：倉庫が 落ちる＝［もう一度］→戻れば 額', bO(), async (x) => { aku(x); await x.matsu(() => owari(x, na), '初めの 額'); x.k.kumo = async () => ERR(); x.k.slip = async () => ERR(); await x.w.PayslipReloadCloud(); await x.matsu(() => x.yomijiZen() === MOU, x.yomijiZen()); eq(x.st._souko, 'ng');
      x.k.kumo = null; x.k.slip = null; x.osu('.screen.active [data-yomi-mou]'); eq(x.yomijiZen(), YOMI); await x.matsu(() => owari(x, na), '戻った 後の 額'); eq(x.st._souko, 'ok'); });
  }
  await T('f 倉庫の 答え待ちの 間は 読みを 始めない・終わりで 始まる', bO(), async (x) => { x.nyuryoku(); await x.matsu(() => x.gyou('源泉所得税') === '¥17,420', '初め'); let ake; x.k.kumo = () => new Promise((r) => { ake = () => r(undefined); }); const n0 = x.k.yomi, p = x.w.PayslipReloadCloud(); await x.matsu(() => ake, '倉庫の 読み'); x.utsu(x.q('[data-ba="K"]'), '500000'); await machi(30); eq(x.k.yomi, n0); eq(x.yomijiZen(), YOMI); ake(); await p; await x.matsu(() => x.gyou('源泉所得税') === '¥17,420', '終わり'); });

  /* ── g ── */
  await T('g 追加支給だけの 人も 止まる（6つとも 出ない）', bO({ emps: [hito('K'), hito('L')], bonus: SHOYO('2026-12', { K: { amount: '', prevAfter: '', ytd: '', addShikyu: [{ label: '特別', value: '100000', hikazei: false }] }, L: { amount: '500000', prevAfter: '200000', ytd: '0' } }), slip: async () => ERR() }), async (x) => { eq(await x.deguchi(), ZENBU_DENAI); eq(x.zero(), '0,0,0,0,0,0'); });
  await T('g 前月だけ 空・累計は 手で 入れた 人も 止まる', bO({ bonus: SHOYO('2026-12', { K: { amount: '500000', prevAfter: '', ytd: '0' } }), slip: async () => ERR() }), async (x) => { eq(await x.deguchi(), ZENBU_DENAI); });
  await T('g 非課税の 追加支給だけ・業務委託・0人＝字を 出さない', bO({ emps: [hito('K'), hito('G', { employmentType: 'contractor' })], bonus: SHOYO('2026-12', { K: { amount: '', addShikyu: [{ label: '寸志', value: '9000', hikazei: true }] }, G: { amount: '300000' } }), slip: async () => ERR() }), async (x) => { x.nyuryoku(); await x.owatta(); eq(x.yomijiZen(), ''); ok(/¥300,000/.test([...x.d.querySelectorAll('.acc-net')].map((e) => e.textContent).join()), '業務委託の 手取り'); ok(!x.q('[data-confirm-bonus]').disabled, '業務委託だけの 会社が 止まる'); x.st.bonus.byEmp = {}; x.nyuryoku(); await x.owatta(); eq(x.yomijiZen(), ''); ok(!/未取得です|赤い箱/.test(x.ji('#bonus-view')), '額が 空の 人に 赤い箱'); });
  await T('g 両方 手で 入れた 人だけの 会社＝読めなくても 計算が 出る・確定だけ 止まり（1行も 書かない）他の 5つは 出る→読めれば 確定も 出る', bO({ bonus: SHOYO('2026-12', { K: { amount: '500000', prevAfter: '200000', ytd: '0' } }), slip: async () => ERR() }), async (x) => {
    eq(await x.deguchi(), ['確定：出ない', ...ZENBU_DERU.slice(1)]); eq(x.deta.hozon.length, 0, '書いた 行'); x.nyuryoku(); await x.owatta(); eq(x.gyou('差引支給額'), '¥409,130'); ok(!x.q('[data-confirm-bonus]').disabled, '確定が 灰色');
    const w = x.deta.web; x.osu('[data-confirm-bonus]'); await x.matsu(() => x.modal(), '止めの 窓'); await machi(30); ok(x.modal().includes(KAKU_TOME), x.modal()); eq([x.deta.hozon.length, x.deta.web], [0, w]); await x.tojiru();
    x.k.slip = null; x.osu('[data-confirm-bonus]'); await x.matsu(() => x.deta.hozon.length, '読めた 後の 確定・' + x.modal()); await machi(30); eq(x.deta.hozon.map((h) => [h.id, h.data.net]), [['K', 409130]]); });
  await T('g 読めた上で 前月の 行が 無い 人（noPrev）＝今まで通り 赤い箱・確定できない', bO({ slips: [] }), async (x) => { x.nyuryoku(); await x.matsu(() => /未取得です/.test(x.ji('#bonus-view')), '赤い箱'); ok(x.q('[data-confirm-bonus]').disabled, '確定が 押せる'); ok(/1名の 源泉が 決まっていません/.test(x.ji('[data-confirm-bonus]')), x.ji('[data-confirm-bonus]')); eq(x.ji('#bonus-view .acc-net'), '源泉が 未定'); eq(x.gyou('健康保険'), '¥25,200'); });
  await T('g 端末だけの 道（口 null）＝計算が 出る・控えが 壊れて いれば 読めない', bO({ kuchiNashi: true }), async (x) => { x.w.localStorage.setItem('payslip_payslips_v1', JSON.stringify([ps('2026-11', 'K', 200000)])); const KEY = Object.keys({ ...x.w.localStorage }); x.nyuryoku(); await x.owatta();
    const key = (src.s.match(/PS_KEY\s*=\s*'([^']+)'/) || [])[1]; ok(key, 'PS_KEY が 見つからない ' + KEY); x.w.localStorage.setItem(key, JSON.stringify([ps('2026-11', 'K', 200000)])); x.nyuryoku(); await x.matsu(() => x.gyou('源泉所得税') === '¥17,420', x.gyou('源泉所得税'));
    x.w.localStorage.setItem(key, '{こわれ'); x.nyuryoku(); await x.matsu(() => x.yomijiZen() === MOU, x.yomijiZen()); });
  await T('g 月給は 賞与が 読めなくても 出る（全銀・振込Excel・明細・Web・PDF）', bO({ slip: async () => ERR() }), async (x) => {
    x.nyuryoku(); await x.owatta(); x.osu('.imode[data-imode="monthly"]'); x.st.confirmed = { '2026-12': { K: true } }; x.osu('.bn[data-scr="scr-furikomi"]'); x.osu('#b-zengin'); await machi(20); x.osu('#b-furixlsx'); await machi(20); eq([x.deta.zengin.length, x.deta.furiX], [1, 1], x.modal()); ok(!x.q('#scr-furikomi [data-yomiji]'), '月給の 振込に 字');
    x.osu('.bn[data-scr="scr-print"]'); eq(x.yomijiZen(), ''); x.shitae(); await machi(90); x.osu('#b-xlsx'); await machi(20); x.osu('#b-print'); await machi(40); x.osu('#b-webpub'); await machi(20); x.hai(); await machi(40); eq([x.deta.meisai, x.deta.pdf, x.deta.web], [1, 1, 1], x.modal()); });
  await T('g 月給の 確定は 賞与が 読めなくても 保存される', bO({ slip: async () => ERR() }), async (x) => { x.nyuryoku(); await x.matsu(() => x.yomijiZen() === MOU, x.yomijiZen()); x.osu('.imode[data-imode="monthly"]'); x.deta.getsuji.length = 0; x.osu('#input-list .econf'); await x.matsu(() => x.deta.getsuji.some((h) => h.id === 'K' && h.ym === '2026-12' && h.data.confirmed === true), '月給の 確定の 保存・' + x.modal() + x.fuda()); });

  /* ── h ── */
  await T('h 7月の 確定の 後に 支給月を 12月へ＝累計に 7月が 入る', bO({ month: '2026-07', bonus: SHOYO('2026-07', { K: { amount: '2000000', prevAfter: '200000', ytd: '' } }), slips: [] }), async (x) => {
    x.nyuryoku(); await x.matsu(() => x.A.byNakami().k === 'ok', '読み'); x.osu('[data-confirm-bonus]'); await machi(40); eq(x.deta.hozon.length, 1, x.modal() + x.fuda()); x.k.slips.push({ id: 'psb_2026-07_K', ym: '2026-07', employee_id: 'K', data: { ...x.deta.hozon[0].data, kind: 'bonus' } });
    x.utsu(x.q('[data-bn="payYm"]'), '2026-12'); await x.matsu(() => x.q('[data-by="K"]').placeholder === '2,000,000', x.q('[data-by="K"]').placeholder); });
  await T('h 確定の 直後に 振込・印刷＝そのまま 出る', bO(), async (x) => { eq(await x.deguchi(), ZENBU_DERU); eq(x.deta.hozon[0].data.net, 409130); });

  /* ── j ── */
  await T('j 公開の 窓が 出て いる 間に 読めなく なる＝「はい」で 出ず 字が 出る・「出した」の 印も 立たない', bO(), async (x) => { x.insatsu(); await x.matsu(() => x.A.byNakami().k === 'ok', '読み'); x.osu('#b-webpub'); await x.matsu(() => x.modal(), '窓'); x.k.slip = async () => ERR(); await x.w.PayslipReloadCloud(); await x.matsu(() => x.yomijiZen() === MOU, x.yomijiZen()); x.hai(); await machi(60); eq(x.deta.web, 0); ok(x.modal().includes(NG), x.modal()); eq(x.onboard(), false); });

  /* ── 門の 番号（決め6・7）── */
  await T('m 読みが 変わった 額は 画面に 出るまで 出ない（描いて いない 番号＝描き直して もう一度）', bO(), async (x) => { x.furikomi(); await x.matsu(() => owari(x, '振込'), '額'); x.A.byMidoku(); x.osu('#b-zengin'); await machi(60); eq(x.deta.zengin.length, 0); await x.tojiru(); await x.matsu(() => owari(x, '振込'), '描き直した 額'); x.osu('#b-zengin'); await machi(30); eq(x.deta.zengin.length, 1); });
  await T('m 打って いる 間に 額が 変わった＝古い 額が 出て いる 画面からは 出ない・額が 出てから 出る', bO({ slips: [ps('2026-11', 'K', 300000)] }), async (x) => { x.furikomi(); await x.matsu(() => x.ji('#b-zengin') === '全銀ファイル（1件 ¥400,420）', x.ji('#b-zengin')); x.q('#furi-box [data-fc="furiCode"]').focus(); x.k.slips = [ps('2026-11', 'K', 200000)]; x.A.byMidoku(); await x.A.bonusYomu(); eq([x.yomijiZen(), x.ji('#b-zengin')], ['額を出す', '全銀ファイル（1件 ¥400,420）']); x.osu('#b-zengin'); await machi(30); eq(x.deta.zengin.length, 0, '画面に 出て いない 額が 出た'); eq(x.ji('#b-zengin'), '全銀ファイル（1件 ¥409,130）'); ok(/もう一度押してください/.test(x.fuda()), x.fuda()); x.osu('#b-zengin'); await machi(30); eq(x.deta.zengin.length, 1); });
  await T('m 押し始めの 後に 描き直った＝その1回では 出ない・次の 1回で 出る・キーの 操作は 古い 番号と 比べない', bO(), async (x) => { x.furikomi(); await x.matsu(() => owari(x, '振込'), '額'); x.yubi(x.q('#b-zengin')); x.A.byMidoku(); x.A.bonusEgaku(); await x.matsu(() => owari(x, '振込'), '描き直した 額'); x.osu('#b-zengin'); await machi(30); eq(x.deta.zengin.length, 0); eq(x.modal(), ''); ok(/もう一度押してください/.test(x.fuda()), x.fuda()); x.osu('#b-zengin'); await machi(30); eq(x.deta.zengin.length, 1);
    x.yubi(x.d.body); x.A.byMidoku(); x.A.bonusEgaku(); await x.matsu(() => owari(x, '振込'), '3回目'); x.q('#b-zengin').dispatchEvent(new x.w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); x.osu('#b-zengin'); await machi(30); eq(x.deta.zengin.length, 2); });
  await T('m 下絵が 作り途中＝焼かない・出来たら 出る', bO(), async (x) => { x.insatsu(); await x.matsu(() => x.A.byNakami().k === 'ok', '読み'); x.shitae(); await machi(90); x.A.doPreview(); x.q('#b-print').disabled = false; x.osu('#b-print'); await machi(40); eq(x.deta.pdf, 0); ok(/紙を作っています/.test(x.fuda()), x.fuda()); x.shitae(); await machi(90); x.osu('#b-print'); await machi(40); eq(x.deta.pdf, 1); });
  await T('m 打って いる 間に 読み終わる＝描かず［額を出す］だけ・押すと 額・足す前の 名前と 支給日が 残る・足した 名前は 戻さない', bO(), async (x) => { await machi(30); let ake; x.k.slip = () => new Promise((r) => { ake = () => r(undefined); }); x.nyuryoku(); await x.matsu(() => ake, '読み'); const ran = x.q('[data-bsaddl="K"]'), hi = x.q('[data-bn="payDay"]'); ran.value = '寸志'; hi.focus(); hi.value = '2026-12-2'; hi.dispatchEvent(new x.w.Event('input', { bubbles: true }));
    ake(); await x.matsu(() => x.yomijiZen() === '額を出す', x.yomijiZen()); ok(x.q('[data-bn="payDay"]') === hi, '欄が 作り直された'); eq(x.gyou('源泉所得税'), '—'); ok(x.q('[data-confirm-bonus]').disabled, '確定が 押せる'); x.osu('[data-gaku-dasu]'); eq([x.gyou('源泉所得税'), x.yomijiZen(), x.q('[data-bsaddl="K"]').value, x.q('[data-bn="payDay"]').value], ['¥17,420', '', '寸志', '2026-12-2']); x.osu('[data-bsadd="K"]'); eq([x.q('[data-bsaddl="K"]').value, x.q('[data-bsl="K:0"]').value], ['', '寸志']); });
  await T('m 丸・選ぶ 欄に 居る 時は 打って いると 数えない（すぐ 描く）', bO(), async (x) => { await machi(30); let ake; x.k.slip = () => new Promise((r) => { ake = () => r(undefined); }); x.furikomi(); await x.matsu(() => ake, '読み'); x.q('#furi-box input[type="radio"]').focus(); ake(); await x.matsu(() => owari(x, '振込'), x.yomijiZen()); });
  return { aka, kazu };
}

const MAE = arg('mae'), yoso = (f, p) => (MAE ? fs.readFileSync(path.join(MAE, f), 'utf8').replace(/\r\n/g, '\n') : yomu(p));
const MOTO = { s: yoso('store.js', 'js/store.js'), a: yoso('app.js', 'js/app.js') };
if (!process.argv.includes('--self-test')) {
  const r = await zenbu(MOTO, arg('dake') ? new RegExp(arg('dake')) : null); console.log('[yomi-kara-2a] ' + (r.aka.length ? '★赤 ' + r.aka.length + '★' : '緑') + '（' + r.kazu + '本）'); process.exit(r.aka.length || !r.kazu ? 1 : 0);
}
/* ★自己確認★＝決めを 1つずつ 外して 赤が 出るか（[名, どちら, 元, 替え, 回す 試験]） */
const WAZA = [
  ['決め1 前の 読み口（失敗が 空に なる）に 戻す', 'a', 'return Store.getPayslipsTashika(pm<fy?pm:fy, ym); }', 'return Store.getPayslipsByYm(pm<fy?pm:fy, ym); }', /^a 読めない（error/],
  ['決め1 読む 関数が 無い 時に 読めたと 言う', 'a', "mono.k='ng'; return Promise.resolve(); }", "mono.k='ok'; return Promise.resolve(); }", /^b 読む 関数/],
  ['決め1 読みの 始めを 年度の はじめだけに する', 'a', 'pm<fy?pm:fy, ym', 'fy, ym', /^(b 読みは|d 4月)/],
  ['決め1 前月の 表に 他の 月も 入れる', 'a', 'if(r.ym===pm && d.kazei!=null)', 'if(d.kazei!=null)', /^d 前月/],
  ['決め1 累計に 前の 年度も 入れる', 'a', 'else if(String(r.ym)>=fyStart && ', 'else if(', /^d 4月/],
  ['決め1 累計に 今の 支給月も 入れる', 'a', 'String(r.ym)<ym && d.hyojun!=null) h.ytd', 'd.hyojun!=null) h.ytd', /^d 4月/],
  ['決め1 端末の 控えの 壊れを 見ない', 's', "if(_lsBroken[PS_KEY]) throw new Error('この端末の 控えが 壊れて いる'); return rows;", 'return rows;', /^g 端末/],
  ['決め2 前の 読みの 返事を 捨てない', 'a', "if(_by!==mono) return;                     /* ★前の 読みの 返事は 使わない★ */", '_by=mono;', /^e 同じ/],
  ['決め2 鍵から 口を 抜く', 'a', "String((window.Store&&Store.kakuKuchi)?Store.kakuKuchi():null)+'|'+bonusYmOf()", "'|'+bonusYmOf()", /^e 口/],
  ['決め2 鍵から 支給月を 抜く', 'a', "Store.kakuKuchi():null)+'|'+bonusYmOf(); }   /* 口", "Store.kakuKuchi():null); }   /* 口", /^(e 前の|h 7月)/],
  ['決め3 reloadCloud の 始めも 終わりも 未読へ 戻さない（片方 だけなら もう片方が 守る）', 'a', ['function byOwari(){ byMidoku(); ', "state._souko='machi'; byMidoku();"], ['function byOwari(){ ', "state._souko='machi';"], /^f (印刷|振込)/],
  ['決め3 早い return で 未読へ 戻さない', 'a', "state._souko='ok'; byMidoku(); bonusEgaku();", "state._souko='ok';", /^f 印刷.*早い/],
  ['決め3 描く たびに 未読へ 戻す', 'a', 'function byKaku(doko){ bonusYomu();', "function byKaku(doko){ if(_by.k==='ng') byMidoku(); bonusYomu();", /^b 賞与の/],
  ['決め4 倉庫の 答え待ちでも 始める', 'a', 'if(soukoMachi()) return Promise.resolve();', '', /^f 倉庫の 答え/],
  ['決め5 未定に しない', 'a', 'return byKara(en.prevAfter)||byKara(en.ytd); }', 'return false; }', /^a 読めない（error/],
  ['決め5 前月の 空だけ 見る', 'a', 'return byKara(en.prevAfter)||byKara(en.ytd); }', 'return byKara(en.prevAfter); }', /^a 読めない（error/],
  ['決め5 累計の 空だけ 見る（前月は 手で 入れて 在る 形が 要る）', 'a', 'return byKara(en.prevAfter)||byKara(en.ytd); }', 'return byKara(en.ytd); }', /^g 前月だけ/],
  ['決め5 追加支給を 課税の 総額に 数えない', 'a', 'return num(en.amount)+en.addShikyu.reduce(', 'return num(en.amount)+[].reduce(', /^g 追加支給/],
  ['決め5 業務委託も 止める', 'a', "function byIru(e){ if(e.employmentType==='contractor' ||", 'function byIru(e){ if(', /^g 非課税/],
  ['決め6 読みの 終わりで 描かない', 'a', '        mono.k=k;\n      }\n      bonusEgaku();', '        mono.k=k;\n      }', /^(b 印刷|k 印刷|f 印刷)/],
  ['決め6 打って いても 描く', 'a', 'if(!muri && byUtteru()){', 'if(false){', /^m 打って/],
  ['決め6 足す前の 名前を 控えない', 'a', 'tasumae.forEach(', '[].forEach(', /^m 打って/],
  ['決め6 足した 名前を 控えに 残す', 'a', "if(i1) i1.value='';", '', /^m 打って/],
  ['決め6 支給日を 打つ たびに 入れない', 'a', 'state.bonus.payDay=pd.value; return; }', 'return; }', /^m 打って/],
  ['決め6 丸も 打つ 欄に 数える', 'a', '!/^(radio|checkbox|', '!/^(', /^m 丸/],
  ['決め7 今の 画面の 番号を 見ない', 'a', 'chigau=(mita!==ima) || ', 'mita=ima, chigau=', /^m 打って いる 間に 額/],
  ['決め7 押し始めの 番号を 見ない', 'a', '!!(_oshiIma && _oshiIma[doko]!==ima)', 'false', /^m 押し始め/],
  ['決め7 キーの 操作で 古い 番号を 捨てない', 'a', "window.addEventListener('keydown',function(){ _oshi=null; },true);", '', /^m 押し始め/],
  ['決め7 作り途中の 下絵を 見ない', 'a', "if(!n || n.content!==String(state._shitae.no) || d.readyState==='loading')", 'if(false)', /^m 下絵/],
  ['決め7 門の 未定を 見ない', 'a', 'if(byMiteiHito().length){ uiAlert(byJi()); return false; }', '', /^a2 前月/],
  ['決め7 公開の 窓の 後の 門を 外す（確定と 同じ 1本＝bonusTashikame の 中・2D-1a）', 'a', 'if(!bonusYomeru(gamen)) return;', '', /^j /],
  ['決め7 確定の 門を 外す', 'a', 'if(!bonusYomeru(gamen)) return;', '', /^a 読めない（error/],
  ['決め7 明細Excelの 門を 外す', 'a', "$('#b-xlsx').addEventListener('click',function(){ if(state.printMode==='bonus' && !bonusYomeru('print')) return;", "$('#b-xlsx').addEventListener('click',function(){", /^a2 前月/],
  ['決め7 全銀の 門を 外す', 'a', "function downloadZengin(sumi){ var E=_bmEgaita;   /* ★押した 拍の 一番 初め★ */\n    if(furiMode()==='bonus' && !bonusYomeru('furi')) return;", 'function downloadZengin(sumi){ var E=_bmEgaita;   /* ★押した 拍の 一番 初め★ */', /^a2 前月/],
  ['決め7 振込Excelの 門を 外す', 'a', "function downloadFuriExcel(sumi){ var E=_bmEgaita;   /* ★押した 拍の 一番 初め★ */\n    if(furiMode()==='bonus' && !bonusYomeru('furi')) return;", 'function downloadFuriExcel(sumi){ var E=_bmEgaita;   /* ★押した 拍の 一番 初め★ */', /^a2 前月/],
  ['決め7 PDFの 門を 外す', 'a', "if(state.printMode==='bonus' && !bonusYomeru('pdf')) return;", '', /^m 下絵/],
  ['決め7 保存の 二重の 守りを 外す', 'a', "console.error('★賞与を 保存して いません★', _ye); return Promise.reject(_ye); }", '}', /^a 二重/],
  ['決め7 公開の 二重の 守りを 外す', 'a', 'if(isBonus && !opts.items && byMiteiHito().length){', 'if(false){', /^a 二重/],
  ['決め8 読めない 時も 読み中の 字', 'a', "function byJi(){ return byK()==='ng'?BY_NG:BY_YOMI; }", 'function byJi(){ return BY_YOMI; }', /^b 振込/],
  ['決め8 読み中にも［もう一度］', 'a', "+(n?byJi()+(ng?' <button", "+(n?byJi()+(true?' <button", /^b 振込/],
  ['決め8 クラウドが 落ちて いても reloadCloud しない', 'a', "if(soukoNG()) reloadCloud(); else byMidoku(); bonusEgaku(true); }", 'byMidoku(); bonusEgaku(true); }', /^f 振込.*落ちる/],
  ['表 届の 備考を 前の まま', 'a', "if(c.yomiMitei)notes.push('健保 年573万上限は未確認'); else ", '', /^a2 賞与支払届は/],
  ['表 下絵に NaN', 'a', "gk=function(v){ return mi?'—':v; };   /* ★読めて いない 人の 額は", 'gk=function(v){ return v; };   /* ★読めて いない 人の 額は', /^a2 前月/],
  ['表 振込の「対象者なし」', 'a', '    if(yomi) return { zengin:', '    if(false) return { zengin:', /^a2 前月/],
];
let dame = 0;
for (const [n, d, a, b, re] of WAZA) {
  const A1 = [].concat(a), B1 = [].concat(b), kz = A1.map((s) => MOTO[d].split(s).length - 1);
  if (kz.some((c) => c !== 1)) { console.log('  ✗ 壊す 所が 1つに 決まらない（' + kz + '） … ' + n); dame++; continue; }
  const r = await zenbu(Object.assign({ damaru: true }, MOTO, { [d]: A1.reduce((t, s, i) => t.replace(s, () => B1[i]), MOTO[d]) }), re);
  console.log((r.aka.length ? '  ✓ 赤 ' + r.aka.length + '／' + r.kazu : '  ✗ ★緑の まま（' + r.kazu + '本）★') + ' … ' + n); if (!r.aka.length) dame++;
}
console.log('[yomi-kara-2a --self-test] 壊し ' + WAZA.length + '・見逃し ' + dame); process.exit(dame ? 1 : 0);
