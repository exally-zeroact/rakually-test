/* nyukin-ichiran.mjs — ★記録した 入金が 古い 一覧・ログイン切れの 一覧で 消えて 見えない★（2026-12-22 件1）
 *  前は ①記録の 前に 始めた 読みが 後から 着くと 入れたばかりの 入金が 消え（もう一度 記録して 2行に なる）
 *       ②ログインが 切れた 0行を「0件」と 言い ③読み直しが 返るまで 欄に 額が 残った。
 *  本物の seikyu-store.js・seikyu-app.js に 作り物の 倉庫を つなぐ。★期待値は 手書き★（請求 55,000 円の 1通）。
 *   node seikyu/tests/nyukin-ichiran.mjs              … 今の 作りで 全部 緑
 *   node seikyu/tests/nyukin-ichiran.mjs --self-test  … 直しを 1つずつ 外すと 赤に なるか */
import { boot, RC, YOMI, nemuru, eq, ok, yaru } from './fixtures/nyukin-souko.mjs';

const SHIKEN = [
  ['(1) 記録の 前に 始めた 一覧の 読みが 後から 着いても、入れた 入金は 消えない', async (kw) => {
    const t = await boot(kw, (sb) => sb.T.pay_receipts.push(RC('r0', 1000, { invoice_id: 'hoka' }))); t.akeru();
    const hanasu = t.sb.tomeru(YOMI); const yomi = t.A._loadList(); await nemuru(10);
    const nao = t.sb.tomeru(YOMI);     /* ★読み直しは まだ 返らない★（返った 後は 読みの 番号が 守る＝yomi-jun.mjs） */
    t.utsu(30000); t.osu(); await nemuru(40);
    hanasu(); await yomi; await nemuru(20);
    eq(t.nokori(), '25,000 円', '★残り★'); eq(t.gyou(), 1, '行'); eq(t.kuraNoGyou(), 2, '倉庫の 行');
    nao(); await nemuru(40); eq(t.nokori(), '25,000 円', '★読み直した 後の 残り★'); eq(t.gyou(), 1, '読み直した 後の 行');
  }],
  ['(2) 消す 前に 始めた 読みが 後から 着いても、消した 入金は 生き返らない', async (kw) => {
    const t = await boot(kw, (sb) => sb.T.pay_receipts.push(RC('r1', 30000))); t.akeru(); eq(t.nokori(), '25,000 円', '前提');
    const hanasu = t.sb.tomeru(YOMI); const yomi = t.A._loadList(); await nemuru(10);
    const nao = t.sb.tomeru(YOMI);     /* ★読み直しは まだ 返らない★ */
    t.q('[data-rc="r1"]').click(); await nemuru(40);
    hanasu(); await yomi; await nemuru(20);
    eq(t.nokori(), '55,000 円', '★残り★'); eq(t.gyou(), 0, '行');
    nao(); await nemuru(40); eq(t.nokori(), '55,000 円', '★読み直した 後の 残り★'); eq(t.gyou(), 0, '読み直した 後の 行');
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

const APP = 'seikyu-app.js', STO = 'seikyu-store.js';
const KASANE = "    Object.keys(S.payOk).forEach(function (id) { if (!aru[id]) ato.push(Object.assign({}, S.payOk[id])); });\n";
const KESHI = "    ato.forEach(function (r) { if (S.payKeshi[r.id] && !r.deleted_at) r.deleted_at = S.payKeshi[r.id]; });\n";
const MATSU = "    nyukinWoIreru(S.receipts);\n    renderList();\n    payMachiEgaku();\n";
const KOWASHI = [
  { na: '記録できた 行を 重ねない', ate: '(1)', f: APP, from: KASANE, to: '' },
  { na: '消せた 行を 重ねない', ate: '(2)', f: APP, from: KESHI, to: '' },
  { na: '消した 直後に 映さない', ate: '(3)', f: APP, from: "      S.payKeshi[id] = toki;\n      delete S.keshiMachi[id];\n      nyukinWoIreru(S.receipts);\n", to: "      S.payKeshi[id] = toki;\n      delete S.keshiMachi[id];\n" },
  { na: '読めない 一覧を 0件に する', ate: '(4)', f: APP, from: 'if (!Array.isArray(rs)) { S.receipts = null; return; }', to: 'if (!Array.isArray(rs)) rs = [];' },
  { na: '0行の 時に ログインを 見ない', ate: '(5)', f: STO, from: 'return u ? yomu() : null;', to: 'return yomu();' },
  { na: '0行の 時に もう1度 読まない', ate: '(7)', f: STO, from: 'return u ? yomu() : null;', to: 'return u ? rs : null;' },
  { na: '倉庫の 作った 時刻を 捨てる', ate: '(8)', f: APP, from: 'S.payOk[p.id] = row;', to: "S.payOk[p.id] = Object.assign({}, row, { created_at: '' });" },
  { na: '一覧を 読んでも かぶせを 描き直さない', ate: '(9)', f: APP, from: '      payEgakinaosu();   /* ★入金の かぶせが', to: '      /* ★入金の かぶせが' },
  { na: '描き直しで 欄も 初めに 戻す', ate: '(9)', f: APP, from: 'try { renderPay(); } catch', to: 'try { resetPayForm(); renderPay(); } catch' },
  { na: '23505 を いつも 失敗に する', ate: '(10)', f: STO, from: 'if (isDup(w.error)) return ichigyou();', to: '' },
  { na: '0行でも ok と 言う', ate: '(10)', f: STO, from: 'return g ? dekita(g) : ichigyou();', to: 'return dekita(g);' },
  { na: '人が 替わっても 覚えを 持つ', ate: '(11)', f: APP, from: 'if (S.mochinushi && S.mochinushi !== id) { S.payOk = {}; S.payKeshi = {}; S.payMachi = {}; S.keshiMachi = {}; drawNyukinBako(); kurikoshiEgaku(); }', to: '' },
  { na: '記録の 後も 欄に 額を 残す', ate: '(12)', f: APP, from: 'if (payNoMado(p.inv)) resetPayForm(p.rc.method);', to: '' },
  { na: '読み直しを 待ってから 映す', ate: '(12)', f: APP, from: MATSU, to: '' },
  { na: '読み直しの 後に 欄を 空に する', ate: '(13)', f: APP, from: '        return reloadReceipts();\n      }\n      if (!ima()', to: '        return reloadReceipts().then(function () { resetPayForm(p.rc.method); });\n      }\n      if (!ima()' },
];

await yaru(SHIKEN, KOWASHI);
