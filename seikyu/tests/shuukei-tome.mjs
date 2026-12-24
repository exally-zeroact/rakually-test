/* shuukei-tome.mjs — ★入金の 足し・消しの 返事が 決まらない 間は、一覧・入金の 窓・集計・Excel も「未確認」にし、訳を 言う★（2026-12-22 件6）
 *  前は 30,000 の 記録が 入ったか 分からない 間も、集計の Excel が B社「入金 0・未入金 55,000」を 警告なしで 出した。
 *  本物の seikyu-app.js・seikyu-store.js に 作り物の 倉庫。★期待値は 手書き★：B社 55,000・C社 11,000・入金 30,000（B社）
 *    → 入った 後 B社 残り 25,000／入って いない B社 未入金 55,000／決まらない B社だけ 一覧で 未確認・集計は 丸ごと 未確認
 *   node seikyu/tests/shuukei-tome.mjs              … 今の 作りで 全部 緑
 *   node seikyu/tests/shuukei-tome.mjs --self-test  … 直しを 1つずつ 外すと 赤に なるか */
import { boot, RC, YOMI, nemuru, eq, ok, yaru } from './fixtures/nyukin-souko.mjs';

const IRE = 'pay_receipts/insert', KESHI = 'pay_receipts/update';
const DENPA = { data: null, error: { code: '', message: 'Failed to fetch' } };
const KOTOWARI = { data: null, error: { code: '23514', message: 'kotowari' } };
const TASU = /【B社】\d{4}-\d\d-\d\d・30,000 円 の入金が 記録できたか まだ分かりません。一覧の 請求書 202612-002 の［入金］/;
const KESU = /【B社】2026-12-10・30,000 円 の入金の取り消しの 返事を 待っています。変わらない時は アプリを開き直してください/;
const VOID = /取り消した請求書に入金や返金の記録が残っていて/;
const YOMENAI = /入金が ?読めていないので/;
const ARU = (sb) => sb.T.pay_receipts.push(RC('r1', 30000));
const KAMI = (sb, o) => sb.T.pay_invoices.push(Object.assign(JSON.parse(JSON.stringify(sb.T.pay_invoices[0])), o));
/* 帳簿の 出方（手書き） */
const MADA = 'B社 55000/0/55000/未入金｜C社 11000/0/11000/未入金｜合計 66000/0/66000/';
const HAITTA = 'B社 55000/30000/25000/一部入金｜C社 11000/0/11000/未入金｜合計 66000/30000/36000/';

async function junbi(kw, o) {
  o = o || {};
  const t = await boot(kw, (sb) => {
    sb.T.pay_org[0].data.invoiceCarry = o.kuri !== false;
    sb.T.pay_partners.push({ id: 'pC', account_id: 'u1', sort: 1, data: { name: 'C社', honor: '御中' }, deleted_at: null });
    KAMI(sb, { id: 'ivC', no: '202612-003', partner_id: 'pC', lines: [{ name: '仕事', qty: '1', unit: '式', price: '10000', rate: 10 }], totals: { grandTotal: 11000, taxTotal: 1000, billed: 11000 } });
    if (o.mae) o.mae(sb);
  });
  /** 一覧の その 1通の 入金の 状態 */
  t.gyo = (id) => { const c = t.q('[data-pay="' + id + '"]').closest('.iv-card'); return c.querySelector('.iv-sub').textContent.split('　').slice(1).join('　'); };
  t.mado = async (id) => { t.q('[data-pay="' + id + '"]').click(); await nemuru(20); ok(t.A._payOpenedForTest(), '前提：入金の 窓'); };
  t.tojiru = () => t.$('b-pay-back').click();
  t.tasu = async () => { t.akeru(); t.utsu(30000); t.osu(); await nemuru(40); t.tojiru(); };
  t.batsu = async (id) => { t.akeru(); t.q('[data-rc="' + (id || 'r1') + '"]').click(); await nemuru(30); t.tojiru(); };
  t.hako = (id) => (t.$(id).style.display === 'none' ? '' : t.$(id).textContent);
  t.excel = () => { const x = t.A._repExcelForTest(''); return x.sheet ? x.sheet.aoa.slice(1).map((r) => (r[0] === '合計' ? '合計' : r[1]) + ' ' + r.slice(3).join('/')).join('｜') : x.why; };
  t.shuukei = async () => { t.A._go('scr-bill'); t.q('.bk-seg-b[data-bseg="report"]').click(); await nemuru(20); };
  t.waku = () => t.$('bk-rep-sum').textContent; t.hyou = () => t.$('bk-rep-body').textContent;
  /** 決まらない 間の 姿＝一覧・集計・Excel・釦を 押した 時の 字 */
  t.mikakunin = async (ji, toki) => {
    eq(t.gyo('ivB'), '入金は未確認', '★' + toki + '：一覧の B社★'); eq(t.gyo('ivC'), '未入金', '★' + toki + '：一覧の C社★');
    await t.shuukei(); eq(t.waku(), '請求66,000円入金未確認残額未確認', '★' + toki + '：集計の 枠★');
    ok(ji.test(t.hyou()), '★' + toki + '：集計の 訳★：' + t.hyou()); ok(!YOMENAI.test(t.hyou()), '★' + toki + '：読めて いるのに 読めないと 言う★');
    ok(ji.test(t.excel()), '★' + toki + '：Excel★：' + t.excel());
    t.$('b-bk-rep-xlsx').click(); await nemuru(20); ok(ji.test(t.hako('bk-rep-err')), '★' + toki + '：Excel の 釦の 字★：' + t.hako('bk-rep-err'));
    t.A._go('scr-list');
  };
  t.kimari = async (b, x, toki) => {
    eq(t.gyo('ivB'), b, '★' + toki + '：一覧★'); eq(t.excel(), x, '★' + toki + '：Excel★');
    await t.shuukei(); eq(t.hako('bk-rep-err'), '', '★' + toki + '：古い 知らせ★'); ok(!/未確認/.test(t.waku() + t.hyou()), '★' + toki + '：集計★'); t.A._go('scr-list');
  };
  return t;
}
/* 倉庫には 入ったが 返事だけ 落ちた */
const ochiru = (t) => t.sb.tsugi.push({ kagi: IRE, fn: (q) => { t.sb.T.pay_receipts.push(Object.assign({}, q.v, { created_at: '2026-12-22T00:00:00Z' })); return DENPA; } });

const SHIKEN = [
  ['1 分からない → B社だけ 一覧で 未確認・集計と Excel は 止まって 訳 → 一覧で 見える → 25,000', async (kw) => {
    const t = await junbi(kw); eq(t.excel(), MADA, '前提'); ochiru(t); await t.tasu(); await t.mikakunin(TASU, '分からない');
    await t.A._loadList(); await nemuru(60); await t.kimari('一部入金　残り 25,000 円', HAITTA, '入って いた');
  }],
  ['2 送り中も 未確認 → 断られた → 未入金 55,000・Excel が 出る', async (kw) => {
    const t = await junbi(kw); const h = t.sb.tomeru(IRE); t.sb.tsugi.push({ kagi: IRE, fn: () => KOTOWARI });
    await t.tasu(); await t.mikakunin(TASU, '送り中'); h(); await nemuru(60); eq((t.St.payMachi.ivB || {}).jotai, 'kotowari', '前提'); await t.kimari('未入金', MADA, '断られた');
  }],
  ['3 × の 返事待ち → 未確認 → 消えた → 未入金 55,000', async (kw) => {
    const t = await junbi(kw, { mae: ARU }); eq(t.excel(), HAITTA, '前提'); const h = t.sb.tomeru(KESHI);
    await t.batsu(); await t.mikakunin(KESU, '返事待ち'); t.sb.tomeru(YOMI); h(); await nemuru(60); await t.kimari('未入金', MADA, '消えた');
  }],
  ['4 数えられない 取引先（voidWarn）と 両方 → 今までの 訳が 先', async (kw) => {
    const t = await junbi(kw, { mae: (sb) => {
      sb.T.pay_org[0].data.invoiceVoidPay = 'ignore'; KAMI(sb, { id: 'ivV', no: '202612-004', status: 'void' });
      sb.T.pay_receipts.push(RC('v1', 55000, { invoice_id: 'ivV' }), RC('v2', -1000));
    } });
    ok(VOID.test(t.excel()), '前提：' + t.excel()); ochiru(t); await t.tasu(); eq(Object.keys(t.St.payMachi).length, 1, '前提：控え');
    ok(VOID.test(t.excel()) && !TASU.test(t.excel()), '★Excel★：' + t.excel());
    await t.shuukei(); ok(VOID.test(t.hyou()) && !TASU.test(t.hyou()), '★集計★'); t.A._go('scr-list');
    await t.mado('ivB'); ok(VOID.test(t.sum()) && !TASU.test(t.sum()), '★窓★：' + t.sum());
  }],
  ['5 入金の 窓：合計・残りは 未確認・「残り全部」が 出ない・自分の 札と 同じ 事を 2度 言わない', async (kw) => {
    const t = await junbi(kw); await t.mado('ivB'); ok(t.q('#pay-quick [data-fill]'), '前提：残り全部'); t.tojiru();
    ochiru(t); await t.tasu(); await t.mado('ivB'); eq(t.nokori(), '（未確認）', '★残り★'); eq(t.q('#pay-quick [data-fill]'), null, '★残り全部★');
    ok(/記録できたか まだ分かりません/.test(t.hako('pay-machi')), '前提：札'); ok(!TASU.test(t.sum()), '★2度 言う★'); t.tojiru();
    await t.mado('ivC'); eq(t.nokori(), '11,000 円', '★C社の 残り★'); ok(t.q('#pay-quick [data-fill]'), '★C社の 残り全部★');
  }],
  ['6 同じ 取引先の 別の 紙の 窓・× を 待つ 窓でも 訳を 言う', async (kw) => {
    const B2 = (sb) => KAMI(sb, { id: 'ivB2', no: '202612-005', issue_ymd: '2026-12-02' });
    let t = await junbi(kw, { mae: B2 }); ochiru(t); await t.tasu(); await t.mado('ivB2');
    eq(t.nokori(), '（未確認）', '★別の 紙★'); eq(t.q('#pay-quick [data-fill]'), null, '★別の 紙の 残り全部★'); ok(TASU.test(t.sum()), '★別の 紙の 訳★：' + t.sum());
    t = await junbi(kw, { mae: ARU }); t.sb.tomeru(KESHI); t.akeru(); t.q('[data-rc="r1"]').click(); await nemuru(30);
    eq(t.nokori(), '（未確認）', '★× の 窓★'); ok(KESU.test(t.sum()), '★× の 窓の 訳★：' + t.sum());
  }],
  ['7 集計を 開いた まま 決まる → 数が 変わる', async (kw) => {
    let t = await junbi(kw); let h = t.sb.tomeru(IRE); await t.tasu(); await t.shuukei(); eq(t.waku(), '請求66,000円入金未確認残額未確認', '前提');
    h(); await nemuru(80); eq(t.waku(), '請求66,000円入金30,000円残額36,000円', '★足した★');
    t = await junbi(kw, { mae: ARU }); h = t.sb.tomeru(KESHI); await t.batsu(); await t.shuukei(); eq(t.waku(), '請求66,000円入金未確認残額未確認', '前提');
    h(); await nemuru(80); eq(t.waku(), '請求66,000円入金0円残額66,000円', '★消した★');
  }],
  ['8 × の 返事が 来ない → 期限の 後、他に 何も 起きなくても 一覧と 入力の 箱が 言う（繰越 切りの 会社も）→ 消えた → 箱も 消える', async (kw) => {
    const t = await junbi(kw, { mae: ARU, kuri: false }); t.A._payKigenForTest(150); const h = t.sb.tomeru(KESHI); await t.batsu();
    eq(t.hako('list-nyukin'), '', '★期限の 前から 言う★'); await nemuru(220);
    ['list-nyukin', 'edit-nyukin'].forEach((id) => ok(KESU.test(t.hako(id)), '★' + id + '★：' + t.hako(id)));
    h(); await nemuru(80); ['list-nyukin', 'edit-nyukin'].forEach((id) => eq(t.hako(id), '', '★' + id + ' が 残る★'));
  }],
  ['9 × が 失敗 → 読み直しが 返らない → 期限の 後に 箱が 言う', async (kw) => {
    const t = await junbi(kw, { mae: ARU }); t.A._payKigenForTest(150); t.sb.tsugi.push({ kagi: KESHI, fn: () => DENPA });
    const h = t.sb.tomeru(YOMI); await t.batsu(); await nemuru(220); ok(KESU.test(t.hako('list-nyukin')), '★箱★：' + t.hako('list-nyukin'));
    h(); await nemuru(80); eq(t.hako('list-nyukin'), '', '★箱が 残る★'); await t.kimari('一部入金　残り 25,000 円', HAITTA, '在る');
  }],
  ['10 × を 2件 → 片方だけ 返る → 残りの 1件を 箱が 言う', async (kw) => {
    const t = await junbi(kw, { mae: (sb) => { ARU(sb); sb.T.pay_receipts.push(RC('r2', 5000)); } }); t.A._payKigenForTest(200);
    t.sb.tomeru(KESHI); await t.batsu('r1'); const h2 = t.sb.tomeru(KESHI); await t.batsu('r2'); t.sb.tomeru(YOMI); h2();   /* 倉庫は もう r1 も 消して いる＝読み直しは 返さない */ await nemuru(280);
    ok(KESU.test(t.hako('list-nyukin')) && !/5,000/.test(t.hako('list-nyukin')), '★箱★：' + t.hako('list-nyukin')); eq(t.gyo('ivB'), '入金は未確認', '★一覧★');
  }],
  ['11 入金の 一覧が 読めない＋控え → 「読めていない」の 字', async (kw) => {
    const t = await junbi(kw, { mae: ARU }); t.sb.tomeru(KESHI); await t.batsu(); t.sb.tsugi.push({ kagi: YOMI, fn: () => DENPA });
    await t.A._loadList(); await nemuru(60); eq(t.St.receipts, null, '前提：読めない'); eq(Object.keys(t.St.keshiMachi).length, 1, '前提：控え');
    ok(/読めていない/.test(t.excel()) && !KESU.test(t.excel()), '★Excel★：' + t.excel()); await t.shuukei(); ok(YOMENAI.test(t.hyou()) && !KESU.test(t.hyou()), '★集計★');
  }],
  ['12 × を 待つ 間に 一覧の 読み直しで 消えたと 分かる → 箱も 消える', async (kw) => {
    const t = await junbi(kw, { mae: ARU }); t.A._payKigenForTest(120); t.sb.tomeru(KESHI); await t.batsu(); await nemuru(180); ok(KESU.test(t.hako('list-nyukin')), '前提：箱');
    await t.A._loadList(); await nemuru(60); eq(t.hako('list-nyukin'), '', '★箱が 残る★'); await t.kimari('未入金', MADA, '消えた');
  }],
];

const f = 'seikyu-app.js';
const KOWASHI = [
  { ate: '1 ', na: '一覧の 状態を 未確認に', f, from: '    if (ms.length) {                                                 // ★返事が', to: '    if (false) {  // ★返事が' },
  { ate: '5', na: '窓の 残りを 未確認に', f, from: '    if (ms.length) {                                                 // ★返事が', to: '    if (false) {  // ★返事が' },
  { ate: '1 ', na: '集計を 未確認に', f, from: '    if (machiZen().length) return null; ', to: '' },
  { ate: '3', na: '集計を 未確認に（×）', f, from: '    if (machiZen().length) return null; ', to: '' },
  { ate: '1 ', na: '相手で 絞る', f, from: "return machiZen().filter(function (m) { return String(m.inv.partner_id || '') === pid; });", to: 'return machiZen();' },
  { ate: '2', na: '断りは 数えない', f, from: "return m.jotai !== 'kotowari'; });", to: 'return true; });' },
  { ate: '1 ', na: '集計の 訳', f, from: ': (choubo().ok && machiZen().length) ? esc(machiJi(machiZen()))', to: ": false ? esc('')" },
  { ate: '1 ', na: 'Excel の 訳', f, from: 'if (s2.totals.paid === null && choubo().ok && machiZen().length) return { why: machiJi(machiZen()) };', to: '' },
  { ate: '4', na: '順（voidWarn が 先・Excel）', f, from: 'if (s2.totals.paid === null && choubo().warn.length) return { why: VOIDWARN };', to: '' },
  { ate: '11', na: '順（読めないが 先・集計）', f, from: ': (choubo().ok && machiZen().length)', to: ': machiZen().length' },
  { ate: '11', na: '順（読めないが 先・Excel）', f, from: 's2.totals.paid === null && choubo().ok && machiZen()', to: 's2.totals.paid === null && machiZen()' },
  { ate: '6', na: '窓の 訳', f, from: 'if (hokaMs.length) rows', to: 'if (false) rows' },
  { ate: '5', na: '自分の 札の 分は 省く', f, from: 'return m.kesu || m.inv.id !== v.id;', to: 'return true;' },
  { ate: '8', na: '× の 箱', f, from: 'return m.kesu && m.osoi;', to: 'return false;' },
  { ate: '8', na: '期限の 前は 言わない', f, from: 'return m.kesu && m.osoi;', to: 'return m.kesu;' },
  { ate: '8', na: '時計', f, from: '{ k.osoi = true; drawNyukinBako(); }', to: '{ k.osoi = true; }' },
  { ate: '9', na: '失敗の 返事で 時計を 止めない', f, from: "      if (!r.ok) {\n        return reloadReceipts()", to: "      if (!r.ok) {\n        k = null;\n        return reloadReceipts()" },
  { ate: '10', na: '時計は 1件ごと', f, from: 'if (S.keshiMachi[id] === k) { k.osoi', to: 'if (Object.keys(S.keshiMachi).length > 1) { k.osoi' },
  { ate: '7', na: '集計を 描き直す', f, from: '    billRedraw(); payEgakinaosu(); drawNyukinBako();', to: '    payEgakinaosu(); drawNyukinBako();' },
  { ate: '1 ', na: '一覧を 描き直す', f, from: "    try { renderList(); } catch (e) { console.error('★一覧を", to: "    try { } catch (e) { console.error('★一覧を" },
  { ate: '12', na: '一覧の 読み直しで 箱も 消す', f, from: '      drawNyukinBako();  /* ★読み直しで', to: '      /* ★読み直しで' },
];

await yaru(SHIKEN, KOWASHI);
