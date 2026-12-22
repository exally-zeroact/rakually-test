/* nyukin-ichiran.mjs — ★記録した 入金が 古い 一覧・ログイン切れの 一覧で 消えて 見えない★（2026-12-22 件1）
 *  前は ①記録の 前に 始めた 読みが 後から 着くと 入れたばかりの 入金が 消え（もう一度 記録して 2行に なる）
 *       ②ログインが 切れた 0行を「0件」と 言い ③読み直しが 返るまで 欄に 額が 残った。
 *  本物の seikyu-store.js・seikyu-app.js に 作り物の 倉庫を つなぐ。★期待値は 手書き★（請求 55,000 円の 1通）。
 *   node seikyu/tests/nyukin-ichiran.mjs              … 今の 作りで 全部 緑
 *   node seikyu/tests/nyukin-ichiran.mjs --self-test  … 直しを 1つずつ 外すと 赤に なるか */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const FILE = path.join(ROOT, 'seikyu/index.html');
const HTML = fs.readFileSync(FILE, 'utf8');
const nemuru = (n) => new Promise((r) => setTimeout(r, n));
const eq = (a, b, m) => { if (a !== b) throw new Error(m + '：' + JSON.stringify(a) + '（正は ' + JSON.stringify(b) + '）'); };
const ok = (c, m) => { if (!c) throw new Error(m); };
const utsushi = (x) => JSON.parse(JSON.stringify(x));

/* 作り物の 倉庫：★答えは 呼ばれた 時の 中身★で 決まり、tomeru した 1本だけ 後から 返る（＝古い 読みの 後着） */
function souko() {
  const T = {
    pay_org: [{ account_id: 'u1', data: { yago: '自社' } }],
    pay_partners: [{ id: 'pB', account_id: 'u1', sort: 0, data: { name: 'B社', honor: '御中' }, deleted_at: null }],
    pay_invoices: [{ id: 'ivB', doc_type: 'invoice', status: 'issued', no: '202612-002', partner_id: 'pB', issue_ymd: '2026-12-01', due_ymd: '',
      tax_mode: 'exclusive', rounding: 'floor', lines: [{ name: '仕事', qty: '1', unit: '式', price: '50000', rate: 10 }],
      totals: { grandTotal: 55000, taxTotal: 5000, billed: 55000 }, snapshot: {}, template_id: 'std1', deleted_at: null,
      data: { noMode: 'auto', term: { kind: 'none', n: 0 } } }],
    pay_receipts: [],
  };
  const sb = { T, hito: 'u1', machi: [], kazu: {}, tsugi: [] };
  let ban = 0;
  const kotae = (t, q) => {
    const kagi = t + '/' + q.op; sb.kazu[kagi] = (sb.kazu[kagi] || 0) + 1;
    const i = sb.tsugi.findIndex((x) => x.kagi === kagi);
    if (i >= 0) return sb.tsugi.splice(i, 1)[0].fn(q);
    const rows = T[t] || (T[t] = []);
    if (q.op === 'insert') {
      if (rows.some((r) => r.id === q.v.id)) return { data: null, error: { code: '23505', message: 'duplicate key value' } };
      const r = Object.assign({}, q.v, { created_at: '2026-12-22T00:00:0' + (++ban) + 'Z' }); rows.push(r);
      return { data: q.sel ? [utsushi(r)] : null, error: null };
    }
    const at = sb.hito ? rows.filter((r) => q.f.every((f) => f(r))) : [];   /* ★ログインが 無い＝誤りでなく 0行★（RLS と 同じ） */
    if (q.op === 'update') { at.forEach((r) => Object.assign(r, q.v)); return { data: q.sel ? utsushi(at) : null, error: null }; }
    const d = utsushi(at);
    return q.hitotsu ? { data: d[0] || null, error: null } : { data: d, count: d.length, error: null };
  };
  sb.from = (t) => {
    const q = { op: 'select', f: [], sel: false }, b = {};
    b.select = () => { q.sel = true; return b; };
    b.insert = (v) => { q.op = 'insert'; q.v = Array.isArray(v) ? v[0] : v; return b; };
    b.update = (v) => { q.op = 'update'; q.v = v; return b; };
    b.upsert = (v) => { q.op = 'upsert'; q.v = v; return b; };
    b.eq = (k, v) => { q.f.push((r) => r[k] === undefined || r[k] === v); return b; };
    b.is = (k, v) => { q.f.push((r) => (r[k] === undefined ? null : r[k]) === v); return b; };
    ['order', 'range', 'limit', 'not', 'in', 'neq', 'gte', 'lte'].forEach((k) => { b[k] = () => b; });
    b.maybeSingle = b.single = () => { q.hitotsu = true; return b; };
    b.then = (a, c) => {
      const r = kotae(t, q), i = sb.machi.findIndex((x) => x.kagi === t + '/' + q.op);
      return (i >= 0 ? sb.machi.splice(i, 1)[0].p : Promise.resolve()).then(() => r).then(a, c);
    };
    return b;
  };
  sb.rpc = () => Promise.resolve({ data: null, error: null });
  const user = () => (sb.hito ? { id: sb.hito } : null);
  sb.auth = { getUser: () => Promise.resolve({ data: { user: user() } }), getSession: () => Promise.resolve({ data: { session: user() ? { user: user() } : null } }) };
  /** 次の 1本の 返事を 止める。返り＝放す 手 */
  sb.tomeru = (kagi) => { let hanasu; sb.machi.push({ kagi, p: new Promise((r) => { hanasu = r; }) }); return hanasu; };
  return sb;
}

async function boot(kowasu, mae) {
  const dom = new JSDOM(HTML.replace(/<script[\s\S]*?<\/script>/g, ''),
    { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/seikyu/index.html' });
  const win = dom.window, doc = win.document;
  win.fetch = () => Promise.reject(new Error('no net')); win.scrollTo = () => {}; win.confirm = () => true;
  for (const m of HTML.matchAll(/<script src="([^"]+)"><\/script>/g)) {
    const src = m[1].split('?')[0];
    if (/^https?:/.test(src) || ['supa-config.js', 'auth.js', 'env-badge.js'].includes(src.split('/').pop())) continue;
    const p = path.resolve(path.dirname(FILE), src);
    if (!fs.existsSync(p)) continue;
    let ji = fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
    (kowasu || []).filter((k) => p.endsWith(k.f)).forEach((k) => {
      if (ji.split(k.from).length !== 2) throw new Error('★壊す 所が 1つで ない★：' + k.from.slice(0, 60));
      ji = ji.replace(k.from, () => k.to);
    });
    const el = doc.createElement('script'); el.textContent = ji; doc.body.appendChild(el);
  }
  await nemuru(30);
  doc.getElementById('app').hidden = false;
  const sb = souko(); if (mae) mae(sb);
  const A = win.SeikyuApp, $ = (i) => doc.getElementById(i);
  await A.attach(sb);
  A._go('scr-list'); A._renderListForTest();
  const t = { win, doc, sb, A, St: A._state, $, q: (s) => doc.querySelector(s) };
  t.akeru = () => { t.q('[data-pay="ivB"]').click(); ok(A._payOpenedForTest(), '前提：入金の かぶせが 開かない'); };
  t.utsu = (gaku) => { const e = $('pay-amt'); e.value = String(gaku); e.dispatchEvent(new win.Event('input', { bubbles: true })); };
  t.osu = () => $('b-pay-add').click();
  t.sum = () => $('pay-sum').textContent.replace(/\s+/g, ' ');
  t.nokori = () => { const m = /残り\s*(（未確認）|[\d,]+ 円)/.exec(t.sum()); return m ? m[1] : t.sum(); };
  t.gyou = () => $('pay-list').querySelectorAll('.pay-row').length;
  t.kuraNoGyou = () => sb.T.pay_receipts.filter((r) => !r.deleted_at).length;
  return t;
}
const RC = (id, gaku, o) => Object.assign({ id, account_id: 'u1', invoice_id: 'ivB', invoice_no: '202612-002', ymd: '2026-12-10', amount: gaku, method: '振込', memo: '', created_at: '2026-12-10T00:00:00Z', deleted_at: null }, o);
const YOMI = 'pay_receipts/select';

const SHIKEN = [
  ['(1) 記録の 前に 始めた 一覧の 読みが 後から 着いても、入れた 入金は 消えない', async (kw) => {
    const t = await boot(kw, (sb) => sb.T.pay_receipts.push(RC('r0', 1000, { invoice_id: 'hoka' }))); t.akeru();
    const hanasu = t.sb.tomeru(YOMI); const yomi = t.A._loadList(); await nemuru(10);
    t.utsu(30000); t.osu(); await nemuru(40);
    hanasu(); await yomi; await nemuru(20);
    eq(t.nokori(), '25,000 円', '★残り★'); eq(t.gyou(), 1, '行'); eq(t.kuraNoGyou(), 2, '倉庫の 行');
  }],
  ['(2) 消す 前に 始めた 読みが 後から 着いても、消した 入金は 生き返らない', async (kw) => {
    const t = await boot(kw, (sb) => sb.T.pay_receipts.push(RC('r1', 30000))); t.akeru(); eq(t.nokori(), '25,000 円', '前提');
    const hanasu = t.sb.tomeru(YOMI); const yomi = t.A._loadList(); await nemuru(10);
    t.q('[data-rc="r1"]').click(); await nemuru(40);
    hanasu(); await yomi; await nemuru(20);
    eq(t.nokori(), '55,000 円', '★残り★'); eq(t.gyou(), 0, '行');
  }],
  ['(3) 消した 直後（読み直しが 返る 前）に もう 数え直して いる', async (kw) => {
    const t = await boot(kw, (sb) => sb.T.pay_receipts.push(RC('r1', 30000))); t.akeru();
    t.sb.tomeru(YOMI);
    t.q('[data-rc="r1"]').click(); await nemuru(40);
    eq(t.nokori(), '55,000 円', '★残り★'); eq(t.$('pay-ok').textContent, '入金の記録を1件 消しました。', '知らせ');
  }],
  ['(4) 記録の 後の 読み直しが 読めなければ「未確認」（0円とも 足した だけの 数とも 言わない）', async (kw) => {
    const t = await boot(kw); t.akeru();
    t.sb.tsugi.push({ kagi: YOMI, fn: () => ({ data: null, error: { message: 'Load failed' } }) });
    t.utsu(30000); t.osu(); await nemuru(60);
    eq(t.nokori(), '（未確認）', '★残り★'); eq(t.St.receipts, null, '入金の 棚');
    ok(/30,000 円 の入金を記録しました/.test(t.$('pay-ok').textContent), '記録できた 知らせが 無い');
  }],
  ['(5) ログインが 切れた 0行は「未確認」（0件と 言わない）', async (kw) => {
    const t = await boot(kw, (sb) => sb.T.pay_receipts.push(RC('r1', 30000)));
    t.sb.hito = null;
    eq(await t.St.store.receipts.list(), null, '★ログイン無しの 0行★');
  }],
  ['(6) ログインが 在る 0行は 0件', async (kw) => {
    const t = await boot(kw); t.akeru();
    const r = await t.St.store.receipts.list();
    ok(Array.isArray(r) && r.length === 0, '0件で ない'); eq(t.nokori(), '55,000 円', '残り');
  }],
  ['(7) 1本目が 0行でも、もう1度 読んで 在れば その 行を 返す', async (kw) => {
    const t = await boot(kw, (sb) => sb.T.pay_receipts.push(RC('r1', 30000)));
    t.sb.tsugi.push({ kagi: YOMI, fn: () => ({ data: [], count: 0, error: null }) });
    const r = await t.St.store.receipts.list();
    eq(r && r.length, 1, '★行★'); eq(r[0].amount, 30000, '額');
  }],
  ['(8) 領収書の 番号は 記録の 直後と 読み直しの 後で 同じ（消した 入金の 席も 残る）', async (kw) => {
    const t = await boot(kw, (sb) => sb.T.pay_receipts.push(RC('r1', 1000, { deleted_at: '2026-12-11T00:00:00Z' }))); t.akeru();
    const D = t.win.SeikyuDoc, eda = () => { const l = t.St.receipts.find((r) => r.amount === 30000); return D.receiptNoOf('202612-002', D.receiptBranchOf(t.St.receipts, l.id)); };
    const hanasu = t.sb.tomeru(YOMI);
    t.utsu(30000); t.osu(); await nemuru(40);
    eq(eda(), '202612-002-2', '★直後の 番号★'); hanasu(); await nemuru(40); eq(eda(), '202612-002-2', '★読み直しの 後の 番号★');
  }],
  ['(9) 裏の 読みで 打ちかけの 額が 消えない・残りは 新しく なる', async (kw) => {
    const t = await boot(kw); t.akeru(); t.utsu(12345);
    t.sb.T.pay_receipts.push(RC('r9', 5000));
    await t.A._loadList(); await nemuru(10);
    eq(t.$('pay-amt').value, '12345', '★打ちかけの 額★'); eq(t.nokori(), '50,000 円', '★残り★');
  }],
  ['(10) もう 入って いる（23505）なら その 行が 映る／行を 読めなければ 記録できたと 言わない', async (kw) => {
    const t = await boot(kw); t.akeru();
    t.sb.tsugi.push({ kagi: 'pay_receipts/insert', fn: (q) => { t.sb.T.pay_receipts.push(Object.assign({}, q.v, { created_at: '2026-12-22T00:00:00Z' })); return { data: null, error: { code: '23505', message: 'duplicate key value' } }; } });
    t.utsu(30000); t.osu(); await nemuru(60);
    eq(t.nokori(), '25,000 円', '残り'); eq(t.gyou(), 1, '行'); eq(t.$('pay-err').textContent, '', '赤字');
    t.sb.tsugi.push({ kagi: 'pay_receipts/insert', fn: () => ({ data: [], error: null }) });
    const r = await t.St.store.receipts.add({ id: 'nai', invoice_id: 'ivB', ymd: '2026-12-12', amount: '500', method: '現金' });
    eq(r.ok, false, '★行が 無いのに ok★'); eq(r.code, '', '番号');
  }],
  ['(11) 別の 人で 入り直したら 前の 人の 入金を 足さない（同じ 人なら 覚えたまま）', async (kw) => {
    const t = await boot(kw); t.akeru(); t.utsu(30000); t.osu(); await nemuru(40);
    t.sb.T.pay_receipts.length = 0;
    await t.A.attach(t.sb); eq(t.St.receipts.length, 1, '同じ 人');
    t.sb.hito = 'u2'; await t.A.attach(t.sb); eq(t.St.receipts.length, 0, '★別の 人★');
  }],
  ['(12) 記録の 後 読み直しが 返らない まま もう一度 押しても 1行・欄は 空', async (kw) => {
    const t = await boot(kw); t.akeru(); t.sb.tomeru(YOMI);
    t.utsu(30000); t.osu(); await nemuru(40);
    eq(t.$('pay-amt').value, '', '★額の 欄★'); eq(t.nokori(), '25,000 円', '残り');
    t.osu(); await nemuru(40); eq(t.kuraNoGyou(), 1, '★倉庫の 行★');
  }],
  ['(13) 読み直しを 待つ 間に 打った 次の 額が、返っても 残る', async (kw) => {
    const t = await boot(kw); t.akeru(); const hanasu = t.sb.tomeru(YOMI);
    t.utsu(30000); t.osu(); await nemuru(40); t.utsu(7000);
    hanasu(); await nemuru(40);
    eq(t.$('pay-amt').value, '7000', '★次の 額★'); ok(/30,000 円 の入金を記録しました/.test(t.$('pay-ok').textContent), '知らせが 消えた');
  }],
];

async function hashiru(kw, only) {
  const aka = [];
  for (const [na, fn] of SHIKEN) {
    if (only && !na.startsWith(only)) continue;
    try { await fn(kw); if (!kw) console.log('  ✓ ' + na); }
    catch (e) { aka.push([na, e.message]); if (!kw) console.log('  ✗ ' + na + '\n      ' + e.message); }
  }
  return aka;
}

const APP = 'seikyu-app.js', STO = 'seikyu-store.js';
const KASANE = "    Object.keys(S.payOk).forEach(function (id) { if (!aru[id]) ato.push(Object.assign({}, S.payOk[id])); });\n";
const KESHI = "    ato.forEach(function (r) { if (S.payKeshi[r.id] && !r.deleted_at) r.deleted_at = S.payKeshi[r.id]; });\n";
const MATSU = "      nyukinWoIreru(S.receipts);\n      renderList();\n      payEgakinaosu();\n      // ★行の";
const KOWASHI = [
  { na: '記録できた 行を 重ねない', ate: '(1)', f: APP, from: KASANE, to: '' },
  { na: '消せた 行を 重ねない', ate: '(2)', f: APP, from: KESHI, to: '' },
  { na: '消した 直後に 映さない', ate: '(3)', f: APP, from: "      S.payKeshi[id] = toki;\n      nyukinWoIreru(S.receipts);\n", to: "      S.payKeshi[id] = toki;\n" },
  { na: '読めない 一覧を 0件に する', ate: '(4)', f: APP, from: 'if (!Array.isArray(rs)) { S.receipts = null; return; }', to: 'if (!Array.isArray(rs)) rs = [];' },
  { na: '0行の 時に ログインを 見ない', ate: '(5)', f: STO, from: 'return u ? yomu() : null;', to: 'return yomu();' },
  { na: '0行の 時に もう1度 読まない', ate: '(7)', f: STO, from: 'return u ? yomu() : null;', to: 'return u ? rs : null;' },
  { na: '倉庫の 作った 時刻を 捨てる', ate: '(8)', f: APP, from: 'if (r.row) S.payOk[r.id] = r.row;', to: "if (r.row) S.payOk[r.id] = Object.assign({}, r.row, { created_at: '' });" },
  { na: '一覧を 読んでも かぶせを 描き直さない', ate: '(9)', f: APP, from: '      payEgakinaosu();   /* ★入金の かぶせが', to: '      /* ★入金の かぶせが' },
  { na: '描き直しで 欄も 初めに 戻す', ate: '(9)', f: APP, from: 'try { renderPay(); } catch', to: 'try { resetPayForm(); renderPay(); } catch' },
  { na: '23505 を いつも 失敗に する', ate: '(10)', f: STO, from: 'return isDup(w.error) ? ichigyou() : {', to: 'return {' },
  { na: '0行でも ok と 言う', ate: '(10)', f: STO, from: 'return g ? dekita(g) : ichigyou();', to: 'return dekita(g);' },
  { na: '人が 替わっても 覚えを 持つ', ate: '(11)', f: APP, from: 'if (S.mochinushi && S.mochinushi !== id) { S.payOk = {}; S.payKeshi = {}; }', to: '' },
  { na: '記録の 後も 欄に 額を 残す', ate: '(12)', f: APP, from: 'if (payNoMado(v.id)) resetPayForm(rc.method);', to: '' },
  { na: '読み直しを 待ってから 映す', ate: '(12)', f: APP, from: MATSU, to: '      // ★行の' },
  { na: '読み直しの 後に 欄を 空に する', ate: '(13)', f: APP, from: '      return reloadReceipts();\n    });\n  }\n\n  function removeReceipt', to: '      return reloadReceipts().then(function () { resetPayForm(rc.method); });\n    });\n  }\n\n  function removeReceipt' },
];

if (process.argv.includes('--self-test')) {
  let warui = 0;
  for (const k of KOWASHI) {
    const aka = await hashiru([k], k.ate);
    /* ★壊す 所が 見つからない 赤は 効いた 事に しない★ */
    const kiita = aka.length === 1 && !/壊す 所が/.test(aka[0][1]); if (!kiita) warui++;
    console.log((kiita ? '  ok  赤に なった ' : '  NG ★赤に ならない★ ') + k.ate + ' ' + k.na + (aka[0] ? '　← ' + aka[0][1].slice(0, 90) : ''));
  }
  console.log(warui ? '★効いていない 試験 ' + warui + '★' : '自己確認 ' + KOWASHI.length + '通り 全部 赤に なる');
  process.exit(warui ? 1 : 0);
}
const aka = await hashiru(null);
console.log('\n' + (SHIKEN.length - aka.length) + ' passed, ' + aka.length + ' failed');
process.exit(aka.length ? 1 : 0);
