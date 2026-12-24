/* hakko-gyou.mjs — ★発行できたら、一覧の 読み直しを 待たずに 手元の 行も 発行済みに する★（2026-12-24 件8c）
 *  前は 発行の 返事の 後、一覧の 読みが 遅い・落ちる 間は 行が 下書きの まま → 一覧の「確認」から 台帳 77,000 なのに 古い 66,000 の 紙を 渡せた。
 *  本物の seikyu-app.js・seikyu-store.js に 作り物の 倉庫。★期待値は 手書き★：前回 55,000
 *    倉庫の 下書き 11,000（紙 66,000）→ 打ち直して 22,000 で 発行（紙 77,000）→ 次の 下書き 11,000 は 繰越 77,000・紙 88,000
 *   node seikyu/tests/hakko-gyou.mjs              … 今の 作りで 全部 緑
 *   node seikyu/tests/hakko-gyou.mjs --self-test  … 直しを 1つずつ 外すと 赤に なるか */
import fs from 'node:fs';
import { boot, nemuru, eq, ok, yaru } from './fixtures/nyukin-souko.mjs';

const KAKU = 'pay_invoices/upsert', YOMU = 'pay_invoices/select';
const DENPA = { data: null, error: { code: '', message: 'Failed to fetch' } };
const MATSU = /発行の 返事を 待っています/;
const RETSU = ['doc_type', 'no', 'partner_id', 'issue_ymd', 'due_ymd', 'status', 'tax_mode', 'rounding', 'lines', 'totals', 'snapshot', 'data', 'template_id', 'quote_from'];
const SHITAGAKI = () => ({ id: 'dr', account_id: 'u1', doc_type: 'invoice', status: 'draft', no: '202612-012', partner_id: 'pB', issue_ymd: '2026-12-20', due_ymd: '',
  tax_mode: 'exclusive', rounding: 'floor', lines: [{ name: 'x', qty: '1', unit: '式', price: '10000', rate: 10 }],
  totals: { grandTotal: 11000, taxTotal: 1000 }, snapshot: {}, template_id: 'std1', deleted_at: null, data: { noMode: 'manual', subject: '元', term: { kind: 'none', n: 0 } } });
const narabe = (x) => (x && typeof x === 'object' ? (Array.isArray(x) ? x.map(narabe) : Object.fromEntries(Object.keys(x).sort().map((k) => [k, narabe(x[k])]))) : x);

async function junbi(kw, o) {
  o = o || {};
  const t = await boot(kw, (sb) => { sb.T.pay_org[0].data.invoiceCarry = true; sb.T.pay_org[0].data.addr = '県市'; if (!o.nashi) sb.T.pay_invoices.push(SHITAGAKI()); });
  t.nagai = 0; const moto = t.St.store.invoices.issue;
  t.St.store.invoices.issue = function () { t.nagai++; return moto.apply(this, arguments); };
  t.kura = (id) => t.sb.T.pay_invoices.find((r) => r.id === id);
  t.gyo = (id) => t.St.invoices.filter((r) => r.id === id);
  t.fuda = (id) => { const b = t.q('[data-look="' + id + '"]'); if (!b) return ''; const g = b.closest('.iv-card').querySelector('.tag'); return g ? g.textContent : ''; };
  t.err = () => (t.$('list-err').style.display === 'none' ? '' : t.$('list-err').textContent);
  t.goukei = () => { const m = /合計請求額\s*([\d,]+ 円|（未確認）)/.exec(t.$('tot-box').textContent); return m ? m[1] : ''; };
  /** 下書きを 入力で 開き、10,000 → 20,000 に 打ち直す（倉庫の 行は 11,000 の まま） */
  t.naosu = async () => {
    for (const b of [...t.doc.querySelectorAll('#list-body button')].filter((x) => /修正/.test(x.textContent))) { b.click(); await nemuru(50); if (t.St.cur && t.St.cur.id === 'dr') break; t.A._go('scr-list'); }
    eq(t.St.cur.id, 'dr', '前提：開いた 1通'); t.St.cur.lines[0].price = '20000'; t.A._fillEdit(); t.A._go('scr-edit'); await nemuru(30);
    eq(t.goukei(), '77,000 円', '前提：打ち直した 合計');
  };
  t.atarashii = async (no) => {
    t.A._new(); await nemuru(30); const c = t.St.cur; c.partner_id = 'pB'; c.data.noMode = 'manual'; c.no = no;
    c.lines = [{ name: 'x', qty: '1', unit: '式', price: '10000', rate: 10 }]; t.A._fillEdit(); t.A._go('scr-edit'); await nemuru(40);
  };
  t.osu = async () => { const b = t.$('b-issue'); ok(!b.disabled, '前提：発行の 釦（' + b.textContent + '）'); b.click(); await nemuru(40); };
  /** 一覧の「確認」→ 窓の 紙と「印刷 / 送る」で 出来る 紙 */
  t.kakunin = async (id) => {
    t.A._go('scr-list'); await nemuru(10); t.q('[data-look="' + id + '"]').click(); await nemuru(30);
    return t.A._lookOpenedForTest() ? t.$('lv').srcdoc : null;
  };
  t.watasu = async () => {
    let kami = null; t.win.SeikyuPdf.build = (h) => { kami = h; return Promise.resolve(new Uint8Array(3)); };
    t.win.SeikyuOut.pdfOpen = () => Promise.resolve({ how: 'open' });
    t.$('b-pdfopen').click(); await nemuru(40);
    if (!kami) { const b = t.$('b-fn-ok'); if (b) b.click(); await nemuru(40); }
    return kami;
  };
  t.excel = () => { const x = t.A._repExcelForTest(''); return x.sheet ? x.sheet.aoa.slice(-1)[0].slice(3).join('/') : x.why; };
  return t;
}
const aru = (h) => /77,000/.test(h || '') && !/66,000/.test(h || '');
/** 返事は まだ・書くのは 返事の 時（＝発行が 倉庫に 着くのが 遅れた 1本） */
const okure = (t) => t.sb.tsugi.push({ kagi: KAKU, fn: (q) => () => { const r = t.kura(q.v.id), v = JSON.parse(JSON.stringify(q.v)); if (r) Object.assign(r, v); else t.sb.T.pay_invoices.push(v); return { data: null, error: null }; } });

const SHIKEN = [
  ['1 発行できた 後、一覧の 読みが 遅い／落ちる → 行は 発行済み・「確認」と 渡る 紙は 77,000・発行は 1回', async (kw) => {
    for (const ochiru of [false, true]) {
      const t = await junbi(kw); await t.naosu();
      if (ochiru) t.sb.tsugi.push({ kagi: YOMU, fn: () => DENPA }); else t.sb.tomeru(YOMU);
      await t.osu(); eq(t.kura('dr').status, 'issued', '前提：倉庫');
      eq(t.St.listReadOk, ochiru ? false : null, '前提：一覧の 読み');
      t.A._go('scr-list'); eq(t.fuda('dr'), '発行済', '★一覧の 札★');
      const k = await t.kakunin('dr'); ok(aru(k), '★「確認」の 紙が 77,000 で ない★');
      const w = await t.watasu(); ok(aru(w), '★渡る 紙が 77,000 で ない★'); eq(t.nagai, 1, '★発行の 回数★');
    }
  }],
  ['2 読みが 遅い 間も 次の 下書きの 繰越 77,000・集計 55,000＋22,000・一覧は 未入金・出した 1通は 自分を 前回に 数えない', async (kw) => {
    const t = await junbi(kw); await t.naosu(); t.sb.tomeru(YOMU); await t.osu();
    eq(t.goukei(), '77,000 円', '★出した 1通の 合計の 箱★');
    const c = t.A._carryFromLedgerForTest({ id: 'tsugi', doc_type: 'invoice', partner_id: 'pB', issue_ymd: '2026-12-21', no: '202612-013' }, 11000);
    eq(c && c.carry, 77000, '★次の 繰越★'); eq(c && c.grandTotal, 88000, '★次の 紙★');
    eq(t.excel(), '77000/0/77000/', '★集計（ご請求金額は 繰越の 前＝55,000＋22,000）★');
    t.A._go('scr-list'); ok(/未入金/.test(t.q('[data-look="dr"]').closest('.iv-card').textContent), '★一覧の 入金の 状態★');
  }],
  ['3 押した 後に 打った 字は 手元の 行にも 倉庫の 行にも 入らない・14列が 同じ・後で しまう', async (kw) => {
    const t = await junbi(kw); await t.naosu(); t.sb.tomeru(YOMU); const h = t.sb.tomeru(KAKU);
    t.$('b-issue').click(); t.St.cur.data.subject = '後で 打った'; await nemuru(40); h(); await nemuru(60);
    const g = t.gyo('dr')[0], k = t.kura('dr'); eq(k.status, 'issued', '前提：倉庫');
    eq(k.data.subject, '元', '★倉庫に 後の 字★'); RETSU.forEach((c) => eq(JSON.stringify(narabe(g[c] || null)), JSON.stringify(narabe(k[c] || null)), '★' + c + '★'));
    eq(g.issued_at, k.issued_at, '★発行の 時★'); eq(t.St.cur.data.subject, '後で 打った', '★画面の 字★'); eq(t.St.dirty, true, '★後で しまう 印★');
  }],
  ['4 断り・電波切れ → 行は 下書きの まま', async (kw) => {
    for (const e of [{ data: null, error: { code: '23514', message: 'kotowari' } }, DENPA]) {
      const t = await junbi(kw); await t.naosu(); t.sb.tsugi.push({ kagi: KAKU, fn: () => e }); await t.osu();
      eq(t.gyo('dr')[0].status, 'draft', '★行★'); eq(t.gyo('dr')[0].lines[0].price, '10000', '★行の 中身★');
    }
  }],
  ['5 行が 無い 新しい 1通 → 1行だけ 足る・「確認」が 開く・合計は 66,000 の まま・読み直しの 後も 1行', async (kw) => {
    const t = await junbi(kw, { nashi: true }); await t.atarashii('202612-012'); const h = t.sb.tomeru(YOMU); await t.osu();
    const g = t.St.invoices.filter((r) => r.no === '202612-012'); eq(g.length, 1, '★足した 行★'); ok(g[0].id, '★行に id が 無い★');
    eq(t.goukei(), '66,000 円', '★出した 1通が 自分を 前回に 数えた★');
    eq(t.St.billInv === t.St.invoices, true, '★棚と 一覧が 別に なった★');
    ok(/66,000/.test(await t.kakunin(g[0].id) || ''), '★「確認」★'); t.$('b-lv-back').click(); h(); await nemuru(80);
    eq(t.St.listReadOk, true, '前提：読めた'); eq(t.St.invoices.filter((r) => r.no === '202612-012').length, 1, '★読み直しの 後★');
  }],
  ['6 返事を 待つ 間に 取り消し済みに なった 行 → 1つの まま・取り消しの まま', async (kw) => {
    const t = await junbi(kw); await t.naosu(); const h = t.sb.tomeru(KAKU); await t.osu(); t.kura('dr').status = 'void';
    await t.A._loadList(); eq(t.gyo('dr')[0].status, 'void', '前提：行'); t.sb.tomeru(YOMU); h(); await nemuru(60);
    eq(t.gyo('dr').length, 1, '★行の 数★'); eq(t.gyo('dr')[0].status, 'void', '★取り消しが 戻った★');
  }],
  ['7 普通の 道 → 1行・発行済み・77,000', async (kw) => {
    const t = await junbi(kw); await t.naosu(); await t.osu(); await nemuru(60); eq(t.St.listReadOk, true, '前提');
    eq(t.gyo('dr').length, 1, '★行★'); eq(t.gyo('dr')[0].status, 'issued', '★状態★'); ok(aru(await t.kakunin('dr')), '★紙★');
  }],
  ['8 発行の 前に 始まった 棚の 読みが 後から 着く → 集計は 発行済みの まま（見積の 一覧）', async (kw) => {
    const t = await junbi(kw); await t.naosu(); okure(t); const h = t.sb.tomeru(KAKU); await t.osu();
    t.St.docType = 'quote'; t.sb.machi.push({ kagi: YOMU, p: Promise.resolve() }); const furui = t.sb.tomeru(YOMU); await t.A._loadList(); await nemuru(20);
    eq(t.St.billOk, true, '前提：棚'); ok(t.St.billInv !== t.St.invoices, '前提：別の 棚');
    t.sb.tomeru(YOMU); h(); await nemuru(60);
    const jotai = () => t.St.billInv.find((r) => r.id === 'dr').status; eq(jotai(), 'issued', '★棚に 置く★');
    furui(); await nemuru(60); eq(jotai(), 'issued', '★古い 読みが 下書きに 戻した★');
    eq(t.St.invoices.some((r) => r.id === 'dr'), false, '★見積の 一覧に 請求書★');
  }],
  ['9 棚が 読めて いない 時に 発行 → 棚を 読み直して 数が 出る（見積の 一覧）', async (kw) => {
    const t = await junbi(kw); await t.naosu(); okure(t); const h = t.sb.tomeru(KAKU); await t.osu();
    t.St.docType = 'quote'; t.sb.tsugi.push({ kagi: YOMU, fn: () => ({ data: [], error: null }) }, { kagi: YOMU, fn: () => DENPA }); await t.A._loadList(); await nemuru(40);
    eq(t.St.billOk, false, '前提：棚が 読めない'); t.sb.machi.push({ kagi: YOMU, p: Promise.resolve() }); t.sb.tomeru(YOMU); h(); await nemuru(80);
    eq(t.St.listReadOk, null, '前提：一覧は まだ'); eq(t.St.billOk, true, '★棚を 読み直して いない★'); eq(t.St.billInv.find((r) => r.id === 'dr').status, 'issued', '★棚の 行★');
  }],
  ['10 返事を 待つ 間の「確認」→ 開かず 訳を 言う → 返事の 後は 開いて 77,000', async (kw) => {
    const t = await junbi(kw); await t.naosu(); const h = t.sb.tomeru(KAKU); await t.osu();
    eq(await t.kakunin('dr'), null, '★窓が 開いた★'); ok(MATSU.test(t.err()), '★訳★：' + t.err());
    h(); await nemuru(80); eq(t.err(), '', '★訳が 残る★'); ok(aru(await t.kakunin('dr')), '★返事の 後の 紙★');
  }],
  ['11 返事を 待つ 間に 別の 人で 入り直す → その 人の 一覧に 足さない', async (kw) => {
    const t = await junbi(kw, { nashi: true }); await t.atarashii('202612-012'); const h = t.sb.tomeru(KAKU); await t.osu();
    t.sb.hito = 'u2'; t.sb.T.pay_invoices = []; await t.A.attach(t.sb); await nemuru(40); eq(t.St.mochinushi, 'u2', '前提：入り直し'); eq(t.St.invoices.length, 0, '前提：空');
    t.sb.tomeru(YOMU); h(); await nemuru(60); eq(t.St.invoices.length, 0, '★前の 人の 1通が 入った★');
  }],
];

const f = 'seikyu-app.js';
const OKU = 'ichiranNiUtsusu(okuttaGyo, r.id, okuriBan, true);';
/* ★順の 入れ替え★＝置く 所（NAKA）を 番号・状態・写し・合計を 入れる 所（MAE）より 前へ */
const JI = fs.readFileSync(new URL('../js/seikyu-app.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const H = JI.indexOf('      hakko.id = r.id; hakko.no = r.no;'), N = JI.indexOf('      if (r.id && r.no && S.mochinushi', H), O = JI.indexOf('      }\n', N) + 8;
const MAE = JI.slice(H, N), NAKA = JI.slice(N, O);
const KOWASHI = [
  { ate: '1 ', na: '行を 置く', f, from: OKU, to: '' },
  { ate: '1 ', na: '下書きの 行にも 置く', f, from: "!(hakkou && ima === 'draft')", to: 'true' },
  { ate: '1 ', na: '一覧を 描き直す', f, from: OKU + '\n        renderList();', to: OKU },
  { ate: '5', na: '番号・状態・写し・合計の 後に 置く', f, from: MAE + NAKA, to: NAKA + MAE },
  { ate: '3', na: '押した 時の 深い 写し', f, from: '    row = JSON.parse(JSON.stringify(row));\n', to: '' },
  { ate: '3', na: '発行の 時を 行にも', f, from: ' okuttaGyo.issued_at = at;', to: '' },
  { ate: '5', na: '足した 行の id', f, from: 'Object.assign({ id: id }, JSON.parse', to: 'Object.assign({}, JSON.parse' },
  { ate: '5', na: '無い 行を 足す', f, from: 'return hakkou ? [Object', to: 'return false ? [Object' },
  { ate: '6', na: '取り消し済みの 門', f, from: "!(hakkou && ima === 'draft')", to: '!hakkou' },
  { ate: '8', na: '古い 棚の 読みを 捨てる', f, from: 'if (S.billOk === true) _billNo++; else loadBillInv(); }', to: 'if (S.billOk !== true) loadBillInv(); }' },
  { ate: '9', na: '棚を 読み直す', f, from: 'if (S.billOk === true) _billNo++; else loadBillInv(); }', to: '_billNo++; }' },
  { ate: '10', na: '返事を 待つ 1通は 開かない', f, from: "return; }\n    /* ★入力で 直している その 1通なら", to: "}\n    /* ★入力で 直している その 1通なら" },
  { ate: '11', na: '別の 人の 門', f, from: ' && S.mochinushi === nushi', to: '' },
];

await yaru(SHIKEN, KOWASHI);
