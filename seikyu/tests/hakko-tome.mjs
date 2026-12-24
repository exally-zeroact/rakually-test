/* hakko-tome.mjs — ★入金の 足し・消しの 返事が 決まらない 間は、その 取引先の 次の 紙を 発行しない★（2026-12-22 件5）
 *  前は 30,000 の 記録が 入ったか 分からない まま 次の 紙を 発行でき、払って もらった 分まで もう一度 請求する 66,000 の 紙が 固まった。
 *  本物の seikyu-app.js・seikyu-store.js に 作り物の 倉庫。★期待値は 手書き★：前回 55,000・今回 11,000・入金 30,000
 *    → 入金 あり 36,000（繰越 25,000）／なし 66,000（繰越 55,000）／決まらない＝未確認・発行の 釦が 押せない
 *   node seikyu/tests/hakko-tome.mjs              … 今の 作りで 全部 緑
 *   node seikyu/tests/hakko-tome.mjs --self-test  … 直しを 1つずつ 外すと 赤に なるか */
import { boot, RC, YOMI, nemuru, eq, ok, yaru } from './fixtures/nyukin-souko.mjs';

const IRE = 'pay_receipts/insert', KESHI = 'pay_receipts/update';
const DENPA = { data: null, error: { code: '', message: 'Failed to fetch' } };
const KOTOWARI = { data: null, error: { code: '23514', message: 'kotowari' } };
const TASU = /【B社】\d{4}-\d\d-\d\d・30,000 円 の入金が 記録できたか まだ分かりません。一覧の 請求書 202612-002 の［入金］を開いて 確かめてから 発行してください/;
const KESU = /【B社】2026-12-10・30,000 円 の入金の取り消しの 返事を 待っています。変わらない時は アプリを開き直してください/;
const ARU = (sb) => sb.T.pay_receipts.push(RC('r1', 30000));

async function junbi(kw, o) {
  o = o || {};
  const t = await boot(kw, (sb) => {
    sb.T.pay_org[0].data.invoiceCarry = o.kuri !== false;
    sb.T.pay_partners.push({ id: 'pA', account_id: 'u1', sort: 1, data: { name: 'A社', honor: '御中' }, deleted_at: null });
    if (o.mae) o.mae(sb);
  });
  t.okutta = [];
  t.St.store.invoices.issue = (row) => { const c = row.snapshot.carry; t.okutta.push(c ? [c.carry, c.grandTotal] : null); return Promise.resolve({ ok: false, reason: '試験で 止めた' }); };
  t.shita = async (aite, no) => {
    t.A._new(); await nemuru(30);
    const c = t.St.cur; c.partner_id = aite || 'pB'; c.data.noMode = 'manual'; c.no = no || '202612-012';
    c.lines = [{ name: 'x', qty: '1', unit: '式', price: '10000', rate: 10 }];
    t.A._fillEdit(); t.A._go('scr-edit'); await nemuru(60);
  };
  t.goukei = () => { const m = /合計請求額\s*([\d,]+ 円|（未確認）)/.exec(t.$('tot-box').textContent); return m ? m[1] : ''; };
  t.hako = () => (t.$('edit-yomenai').style.display === 'none' ? '' : t.$('edit-yomenai-t').textContent);
  t.hakko = async () => {
    const n = t.okutta.length, b = t.$('b-issue'); ok(!b.disabled, '★発行の 釦が 押せない★（' + b.textContent + '）');
    b.click(); await nemuru(60); return t.okutta.length > n ? JSON.stringify(t.okutta[n]) : '送らず';
  };
  /** 止まって いる＝釦・箱の 字・合計・紙の 4つ。釦を 通らずに 押しても 送らない */
  t.tomaru = async (ji, toki) => {
    const b = t.$('b-issue'), n = t.okutta.length;
    ok(b.disabled && b.textContent === '発行する（入金を確かめてください）', '★' + toki + '：釦が 止まって いない★（' + b.textContent + '・' + t.goukei() + '）');
    ok(ji.test(t.hako()), '★' + toki + '：箱の 字★：' + t.hako());
    ok(t.$('b-yomikomi2').style.display === 'none', '★' + toki + '：効かない「もう一度読み込む」★');
    eq(t.goukei(), '（未確認）', '★' + toki + '：合計★');
    await t.A._issue(); await nemuru(40); eq(t.okutta.length, n, '★' + toki + '：押して 送った★');
  };
  t.go = async (gaku, utsushi) => { eq(t.goukei(), gaku, '★箱★'); eq(t.hako(), '', '★止めの 字が 残る★'); eq(await t.hakko(), utsushi, '★送った 写し★'); };
  t.go36 = () => t.go('36,000 円', '[25000,36000]');
  t.go66 = () => t.go('66,000 円', '[55000,66000]');
  t.tojiru = () => t.$('b-pay-back').click();
  /** 入金の 窓で 30,000 を 記録し、窓を 閉じて 入力へ 戻る（返事は 呼ぶ 側が 決める） */
  t.tasu = async (gaku) => { t.A._go('scr-list'); t.akeru(); t.utsu(gaku || 30000); t.osu(); await nemuru(40); t.tojiru(); t.A._go('scr-edit'); await nemuru(40); };
  /** × を 押し、窓を 閉じて 入力へ 戻る */
  t.batsu = async () => { t.A._go('scr-list'); t.akeru(); t.q('[data-rc="r1"]').click(); await nemuru(40); t.tojiru(); t.A._go('scr-edit'); await nemuru(40); };
  return t;
}

const SHIKEN = [
  ['1 足す 返事を 待つ 間に 閉じる → 止まる → 返事 → 36,000', async (kw) => {
    const t = await junbi(kw); await t.shita(); eq(t.goukei(), '66,000 円', '前提');
    const h = t.sb.tomeru(IRE); await t.tasu(); await t.tomaru(TASU, '返事待ち'); h(); await nemuru(60); await t.go36();
  }],
  ['2 断られた 入金は 入って いない → 66,000 の まま 出せる', async (kw) => {
    const t = await junbi(kw); await t.shita(); const h = t.sb.tomeru(IRE); t.sb.tsugi.push({ kagi: IRE, fn: () => KOTOWARI }); await t.tasu(); h(); await nemuru(60);   /* 窓を 閉じた 後の 断り＝控えが 残る */
    eq((t.St.payMachi.ivB || {}).jotai, 'kotowari', '前提：控え'); await t.go66();
  }],
  ['3 電波切れで 分からない → 止まる → 一覧で 見える → 36,000', async (kw) => {
    const t = await junbi(kw); await t.shita();
    t.sb.tsugi.push({ kagi: IRE, fn: (q) => { t.sb.T.pay_receipts.push(Object.assign({}, q.v, { created_at: '2026-12-22T00:00:00Z' })); return DENPA; } });
    await t.tasu(); await t.tomaru(TASU, '分からない'); await t.A._loadList(); await nemuru(60); await t.go36();
  }],
  ['4 × の 返事を 待つ 間 → 止まる → 消えた → 読み直しを 待たず 66,000', async (kw) => {
    const t = await junbi(kw, { mae: ARU }); await t.shita(); eq(t.goukei(), '36,000 円', '前提');
    const h = t.sb.tomeru(KESHI); await t.batsu(); await t.tomaru(KESU, '返事待ち');
    t.sb.tomeru(YOMI); h(); await nemuru(60); await t.go66();
  }],
  ['5 × が 電波切れ → 読み直しで 在る → 36,000／読み直しも 落ちる → 「入金が読めません」で 止まる', async (kw) => {
    let t = await junbi(kw, { mae: ARU }); await t.shita(); t.sb.tsugi.push({ kagi: KESHI, fn: () => DENPA });
    let h = t.sb.tomeru(YOMI); await t.batsu(); await t.tomaru(KESU, '読み直しの 間'); h(); await nemuru(60); await t.go36();
    t = await junbi(kw, { mae: ARU }); await t.shita(); t.sb.tsugi.push({ kagi: KESHI, fn: () => DENPA }, { kagi: YOMI, fn: () => DENPA });
    await t.batsu(); await nemuru(40); const b = t.$('b-issue'); ok(b.disabled && /入金が読めません/.test(b.textContent), '★読めない 時★（' + b.textContent + '）');
  }],
  ['6 送った 後に 払った 紙の 相手を A社に 直す（自動の しまいだけ）→ A社だけ 止まる', async (kw) => {
    const t = await junbi(kw); t.sb.tsugi.push({ kagi: IRE, fn: () => DENPA }); await t.tasu();
    t.A._go('scr-list'); await nemuru(40);
    const b = [...t.doc.querySelectorAll('#list-body button')].filter((x) => /修正/.test(x.textContent)); b[b.length - 1].click(); await nemuru(100);
    eq(t.St.cur.id, 'ivB', '前提：開いた 1通'); t.A._go('scr-edit');
    const s = [...t.doc.querySelectorAll('#scr-edit select')].find((e) => [...e.options].some((x) => x.value === 'pA')); ok(s, '前提：相手の 欄');
    s.value = 'pA'; ['input', 'change'].forEach((e) => s.dispatchEvent(new t.win.Event(e, { bubbles: true }))); await nemuru(2200);
    await t.shita('pA'); await t.tomaru(/【A社】.*30,000 円 の入金が 記録できたか/, 'A社');
    await t.shita('pB', '202612-013'); eq(await t.hakko(), '[null,11000]', '★B社★');
  }],
  ['7 別の 取引先・繰越 切り・見積は 止まらない', async (kw) => {
    let t = await junbi(kw); t.sb.tomeru(IRE); await t.tasu(); await t.shita('pA'); eq(await t.hakko(), '[null,11000]', '★別の 取引先（初回）★');
    /* 前の 紙が 在る 別の 取引先（A社 前回 22,000 → 33,000） */
    t = await junbi(kw, { mae: (sb) => sb.T.pay_invoices.push(Object.assign(JSON.parse(JSON.stringify(sb.T.pay_invoices[0])), { id: 'ivA', no: '202612-003', partner_id: 'pA',
      lines: [{ name: '仕事', qty: '1', unit: '式', price: '20000', rate: 10 }], totals: { grandTotal: 22000, taxTotal: 2000, billed: 22000 } })) });
    t.sb.tomeru(IRE); await t.tasu(); await t.shita('pA'); await t.go('33,000 円', '[22000,33000]');
    t = await junbi(kw, { kuri: false }); t.sb.tomeru(IRE); await t.tasu(); await t.shita(); eq(await t.hakko(), 'null', '★繰越 切り★');
    t = await junbi(kw); t.sb.tomeru(IRE); await t.tasu(); t.St.docType = 'quote'; await t.A._loadList(); await t.shita(); eq(await t.hakko(), 'null', '★見積★');
  }],
  ['8 止まって いる 間の「印刷 / 送る」は 見るだけ（自動の 発行を しない）', async (kw) => {
    const t = await junbi(kw); await t.shita(); let miru = 0, okuru = 0;
    t.win.SeikyuPdf.build = () => Promise.resolve(new Uint8Array(3));
    t.win.SeikyuOut.pdfDraft = () => { miru++; return Promise.resolve({ how: 'open' }); };
    t.win.SeikyuOut.pdfOpen = () => { okuru++; return Promise.resolve({ how: 'open' }); };
    t.sb.tomeru(IRE); await t.tasu(); t.$('kami-obi').click(); await nemuru(60); t.$('b-pdfopen').click(); await nemuru(60);
    if (!miru && !okuru && t.$('b-fn-ok')) { t.$('b-fn-ok').click(); await nemuru(80); }
    eq(miru + '/' + okuru, '1/0', '★見るだけ／送る★'); eq(t.okutta.length, 0, '★発行★');
  }],
  ['9 記録した 直後の 入金を × → 返事待ちに 古い 読みが 着く → 止まった まま → 返事 → 61,000', async (kw) => {
    /* 先の 入金 5,000＝0行の 読みは 倉庫へ 読み直すので 古い 読みに ならない */
    const t = await junbi(kw, { mae: (sb) => sb.T.pay_receipts.push(RC('r0', 5000)) }); await t.shita(); t.A._go('scr-list');
    const furui = t.sb.tomeru(YOMI), p = t.A._loadList(); await nemuru(20);          /* 中身は 記録の 前＝1行 */
    t.sb.tomeru(YOMI); t.akeru(); t.utsu(30000); t.osu(); await nemuru(40); eq(t.gyou(), 2, '前提：記録した 行'); const ato = t.St.yomiTsuita;
    const h = t.sb.tomeru(KESHI); [...t.doc.querySelectorAll('[data-rc]')].find((x) => x.dataset.rc !== 'r0').click(); await nemuru(20); t.tojiru(); t.A._go('scr-edit');
    furui(); await p; await nemuru(60); ok(t.St.yomiTsuita > ato, '前提：古い 読みが 着いた');
    await t.tomaru(/【B社】.*30,000 円 の入金の取り消しの 返事を 待って/, '古い 読みの 後'); h(); await nemuru(60); await t.go('61,000 円', '[50000,61000]');
  }],
  ['10 × の 2度押し → 送りは 1回・釦は 灰色／失敗の 後は もう一度 押せる', async (kw) => {
    const t = await junbi(kw, { mae: ARU }); t.akeru(); let kiku = 0; t.win.confirm = () => { kiku++; return true; };
    const x = () => t.q('[data-rc="r1"]'), h = t.sb.tomeru(KESHI); t.sb.tsugi.push({ kagi: KESHI, fn: () => DENPA });
    const furui = x(); furui.click(); await nemuru(20); eq(x().disabled, true, '★灰色★'); furui.click(); x().disabled = false; x().click(); await nemuru(20);
    eq((t.sb.kazu[KESHI] || 0) + '/' + kiku, '1/1', '★送り／訊いた 回数★');
    h(); await nemuru(80); eq(x().disabled, false, '★失敗の 後も 灰色★'); ok(/消せませんでした/.test(t.$('pay-err').textContent), '訳');
    x().click(); await nemuru(60); eq(t.kuraNoGyou(), 0, '★もう一度で 消えたか★');
  }],
  ['11 別の 人で 入り直す → 止めが 消える・前の 人の × の 返事は 捨てる', async (kw) => {
    const t = await junbi(kw, { mae: ARU }); const h = t.sb.tomeru(KESHI);
    t.sb.tsugi.push({ kagi: KESHI, fn: () => ({ data: [{ id: 'r1' }], error: null }) });   /* 次の 人の 一覧にも 同じ id が 見える 形＝一覧からは 外れない */
    await t.batsu(); eq(Object.keys(t.St.keshiMachi).length, 1, '前提');
    t.sb.hito = 'u2'; await t.A.attach(t.sb); await nemuru(40); eq(Object.keys(t.St.keshiMachi).length, 0, '★控え★');
    h(); await nemuru(60); eq(Object.keys(t.St.payKeshi).length, 0, '★前の 人の 返事が 残る★');
  }],
  ['12 返金・取り消した 請求書・2件の 字（1件 1行）', async (kw) => {
    const t = await junbi(kw, { mae: (sb) => {
      sb.T.pay_invoices.push(Object.assign(JSON.parse(JSON.stringify(sb.T.pay_invoices[0])), { id: 'ivC', no: '202612-003', issue_ymd: '2026-12-02' })); ARU(sb);
    } });
    t.sb.tsugi.push({ kagi: IRE, fn: () => DENPA }); await t.tasu('-5,000'); t.sb.tomeru(KESHI); await t.batsu();
    t.St.invoices.find((x) => x.id === 'ivB').status = 'void'; t.St.invoices = t.St.invoices.slice(); if (t.St.billInv) t.St.billInv = t.St.invoices;
    await t.shita(); const g = t.hako().split('\n'); eq(g.length, 2, '★行★：' + t.hako());
    ok(/^【B社】\d{4}-\d\d-\d\d・5,000 円 の返金が 記録できたか.*請求書 202612-002（取り消した請求書） の［入金］/.test(g[0]), '★返金の 字★：' + g[0]);
    ok(KESU.test(g[1]), '★取り消しの 字★：' + g[1]); eq(t.$('edit-yomenai-t').style.whiteSpace, 'pre-line', '★改行★');
  }],
];

const f = 'seikyu-app.js';
const TOME = '    if (ms.length) {                                               // ★返事が';
const KOWASHI = [
  { ate: '1 ', na: '繰越を 未確認に する', f, from: TOME, to: '    if (false) {  // ★返事が' },
  { ate: '4', na: '繰越を 未確認に する', f, from: TOME, to: '    if (false) {  // ★返事が' },
  { ate: '8', na: '繰越を 未確認に する', f, from: TOME, to: '    if (false) {  // ★返事が' },
  { ate: '4', na: '× の 控えを 見る', f, from: '.concat(hirou(S.keshiMachi, true))', to: '' },
  { ate: '2', na: '断りは 数えない', f, from: "return m.jotai !== 'kotowari'; });", to: 'return true; });' },
  { ate: '6', na: '今の 一覧の 相手で 見る', f, from: 'inv: v || { id', to: 'inv: { id' },
  { ate: '7', na: '相手で 絞る', f, from: "return machiZen().filter(function (m) { return String(m.inv.partner_id || '') === pid; });", to: 'return machiZen();' },
  { ate: '9', na: '重ねた 後の 一覧で 見る', f, from: 'if (!ato.some(function (r) { return r.id === id', to: 'if (!rs.some(function (r) { return r.id === id' },
  { ate: '5', na: '失敗の 後の 読み直しまで 控えを 残す', f, from: '      if (!r.ok) {\n        return reloadReceipts()', to: '      if (!r.ok) {\n        delete S.keshiMachi[id]; kurikoshiEgaku();\n        return reloadReceipts()' },
  { ate: '5', na: '失敗の 後に 控えを 外す', f, from: 'if (S.keshiMachi[id] === k) delete S.keshiMachi[id];', to: '' },
  { ate: '4', na: '消せたら その場で 外す', f, from: '      delete S.keshiMachi[id];\n      nyukinWoIreru(S.receipts);', to: '' },
  { ate: '10', na: '× の 2度目を 捨てる', f, from: 'if (S.keshiMachi[id]) return Promise.resolve();', to: '' },
  { ate: '10', na: '× を 灰色に', f, from: "(S.keshiMachi[r.id] ? ' disabled' : '')", to: "''" },
  { ate: '11', na: '人が 替わったら 控えを 空に', f, from: 'S.payMachi = {}; S.keshiMachi = {};', to: 'S.payMachi = {};' },
  { ate: '11', na: '前の 人の 返事を 捨てる', f, from: '      if (S.payKeshi !== oboe) return;                              // 別の', to: '      // 別の' },
  { ate: '1 ', na: '描き直し', f, from: '  function kurikoshiEgaku() {\n', to: '  function kurikoshiEgaku() {\n    return;\n' },
  { ate: '1 ', na: '訳を 箱に 出す', f, from: "(cbk.kind === 'void' || cbk.kind === 'machi')", to: "cbk.kind === 'void'" },
  { ate: '12', na: '取り消した 請求書と 言う', f, from: "(m.inv.status === 'void' ? '（取り消した請求書）' : '')", to: "''" },
];

await yaru(SHIKEN, KOWASHI);
