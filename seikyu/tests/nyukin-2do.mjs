/* nyukin-2do.mjs — ★［入金を記録］の 2度押し・押し直しで 2行に しない★（2026-12-22 件2）
 *  前は 入って 返事だけ 落ちた 時に「記録できませんでした」と 言い、もう一度 押すと 2行＝残りが 少なく 出て 請求が 足りなく なった。
 *  本物の seikyu-store.js・seikyu-app.js に 作り物の 倉庫。★行は 倉庫の 配列で 数える・期待値は 手書き★（請求 55,000 円）。
 *   node seikyu/tests/nyukin-2do.mjs              … 今の 作りで 全部 緑
 *   node seikyu/tests/nyukin-2do.mjs --self-test  … 直しを 1つずつ 外すと 赤に なるか */
import { boot, RC, YOMI, nemuru, eq, ok, yaru } from './fixtures/nyukin-souko.mjs';

const IRE = 'pay_receipts/insert';
const DENPA = { data: null, error: { code: '', message: 'TypeError: Failed to fetch' } };
const KOTOWARI = (code) => ({ data: null, error: { code, message: 'kotowari ' + code } });
/** 倉庫には 入る・返事は 別の 物 */
const irete = (t, kotae) => (q) => { t.sb.T.pay_receipts.push(Object.assign({}, q.v, { created_at: '2026-12-22T00:00:00Z' })); return kotae; };
const mieru = (e) => { for (let x = e; x && x.style; x = x.parentElement) if (x.style.display === 'none') return false; return true; };

async function junbi(kw, o) {
  o = o || {};
  const t = await boot(kw, (sb) => {
    const b = sb.T.pay_invoices[0];
    sb.T.pay_invoices.push(Object.assign(JSON.parse(JSON.stringify(b)), { id: 'ivC', no: '202612-003', issue_ymd: '2026-12-02' }));
    if (o.mae) o.mae(sb);
  });
  t.A._payKigenForTest(o.kigen || 5000);
  t.tsugi = (fn) => t.sb.tsugi.push({ kagi: IRE, fn });
  t.aku = (id) => t.q('[data-pay="' + id + '"]').click();
  t.tojiru = () => t.$('b-pay-back').click();
  t.form = () => mieru(t.$('pay-form'));
  t.kaku = () => mieru(t.$('b-pay-kaku'));
  t.fuda = () => (mieru(t.$('pay-machi')) ? t.$('pay-machi-t').textContent : '');
  t.hako = (id) => (t.$(id).style.display === 'none' ? '' : t.$(id).textContent);
  t.kakunin = async () => { ok(t.kaku(), '前提：［もう一度 確かめる］が 出ていない'); t.$('b-pay-kaku').click(); await nemuru(40); };
  t.kiroku = async (gaku) => { t.utsu(gaku); t.osu(); await nemuru(40); };
  t.kazu = (inv) => t.sb.T.pay_receipts.filter((r) => r.invoice_id === inv && !r.deleted_at).length;
  t.jotai = () => (t.St.payMachi.ivB || {}).jotai;
  if (!o.akenai) t.akeru();
  return t;
}

const SHIKEN = [
  ['(1) 2度押し → 1行・残り 25,000', async (kw) => {
    const t = await junbi(kw); const h = t.sb.tomeru(IRE);
    t.utsu(30000); t.osu(); t.osu(); await nemuru(20); t.osu(); h(); await nemuru(40);
    eq(t.kazu('ivB'), 1, '★倉庫の 行★'); eq(t.nokori(), '25,000 円', '残り');
  }],
  ['(2) 入って 返事だけ 落ちる → 確かめる → 1行', async (kw) => {
    const t = await junbi(kw); t.tsugi(irete(t, DENPA)); await t.kiroku(30000);
    eq(t.jotai(), 'fumei', '★状態★'); await t.kakunin();
    eq(t.kazu('ivB'), 1, '★倉庫の 行★'); eq(t.nokori(), '25,000 円', '残り'); eq(t.fuda(), '', '札');
  }],
  ['(3) 入って いない 電波切れ → 確かめる → 1行', async (kw) => {
    const t = await junbi(kw); t.tsugi(() => DENPA); await t.kiroku(30000);
    eq(t.kazu('ivB'), 0, '前提'); await t.kakunin();
    eq(t.kazu('ivB'), 1, '★倉庫の 行★'); eq(t.nokori(), '25,000 円', '残り');
  }],
  ['(4) 返事なし → 時間切れ → 確かめる → 先の 分も 後から 着く → 1行', async (kw) => {
    const t = await junbi(kw, { kigen: 60 }); const h = t.sb.tomeru(IRE);
    t.tsugi((q) => () => (t.sb.T.pay_receipts.some((r) => r.id === q.v.id) ? KOTOWARI('23505') : irete(t, { data: [q.v], error: null })(q)));
    await t.kiroku(30000); await nemuru(60); await t.kakunin(); h(); await nemuru(40);
    eq(t.kazu('ivB'), 1, '★倉庫の 行★'); eq(t.nokori(), '25,000 円', '残り');
  }],
  ['(5) 返事なし → 時間切れ → 遅れて ok → 1行・知らせが 消える', async (kw) => {
    const t = await junbi(kw, { kigen: 60 }); const h = t.sb.tomeru(IRE); await t.kiroku(30000); await nemuru(60);
    ok(/まだ分かりません/.test(t.fuda()) && t.hako('list-nyukin'), '★時間切れで 分からないと 言わない★');
    h(); await nemuru(40);
    eq(t.kazu('ivB'), 1, '行'); eq(t.fuda() + t.hako('list-nyukin') + t.hako('edit-nyukin'), '', '★知らせ★'); eq(t.nokori(), '25,000 円', '残り');
  }],
  ['(6) 送り中・分からない 間は 欄が 見えない・札に 送った 額', async (kw) => {
    const t = await junbi(kw, { kigen: 60 }); t.sb.tomeru(IRE); t.utsu(30000); t.osu();
    ok(!t.form() && /30,000 円.*振込[\s\S]*記録しています/.test(t.fuda()), '★送り中★：' + t.fuda()); ok(!t.kaku(), '送り中に 釦');
    await nemuru(90);
    ok(!t.form() && !mieru(t.$('pay-why')) && /30,000 円/.test(t.fuda()) && t.kaku(), '★分からない★：' + t.fuda());
  }],
  ['(7) 分からない → 一覧で 見える →「記録できていました」→ 同じ額を わざと もう一度 → 2行', async (kw) => {
    const t = await junbi(kw); t.tsugi(irete(t, DENPA)); await t.kiroku(30000);
    await t.A._loadList(); await nemuru(20);
    ok(/30,000 円）は 記録できていました/.test(t.$('pay-ok').textContent), '★字★：' + t.$('pay-ok').textContent); ok(t.form(), '欄');
    eq(t.$('pay-amt').value, '', '額の 欄'); await t.kiroku(30000); eq(t.kazu('ivB'), 2, '★倉庫の 行★');
  }],
  ['(8) 断られた → 額を 打ち直す → 裏の 読みが 着く → 押す → 1行・直した 額', async (kw) => {
    const t = await junbi(kw); t.tsugi(() => KOTOWARI('23514')); await t.kiroku(30000);
    ok(t.form() && /記録できませんでした（kotowari 23514）/.test(t.fuda()), '★断り★：' + t.fuda()); eq(t.$('pay-amt').value, '30000', '★打った 字★');
    t.utsu(20000); await t.A._loadList(); await nemuru(20); eq(t.$('pay-amt').value, '20000', '★直した 字★');
    t.osu(); await nemuru(40); eq(t.kazu('ivB'), 1, '行'); eq(t.sb.T.pay_receipts[0].amount, 20000, '★額★');
  }],
  ['(9) 送り中・分からない まま 別の 請求書 → 欄は 使える・字が 残る・知らせは 元の 1通だけ', async (kw) => {
    const t = await junbi(kw); const h = t.sb.tomeru(IRE); await t.kiroku(30000);
    t.tojiru(); t.aku('ivC'); ok(t.form() && !t.$('pay-amt').disabled && t.fuda() === '', '★別の 1通の 欄★');
    t.utsu(7000); h(); await nemuru(40);
    eq(t.$('pay-amt').value, '7000', '★打った 字★'); eq(t.$('pay-ok').textContent + t.$('pay-err').textContent, '', '★別の 窓の 知らせ★');
    eq(t.kazu('ivB') + '/' + t.kazu('ivC'), '1/0', '行');
  }],
  ['(10) 分からない まま 閉じて 開き直す → 同じ 姿', async (kw) => {
    const t = await junbi(kw); t.tsugi(() => DENPA); await t.kiroku(30000); const f = t.fuda();
    t.tojiru(); t.aku('ivB'); eq(t.fuda(), f, '★札★'); ok(f && !t.form() && t.kaku(), '★欄と 釦★');
  }],
  ['(11) 入力の 画面に 居る 時の 分からない・断り → 入力と 一覧に 出て 読み直しても 残る', async (kw) => {
    for (const [kotae, ji] of [[DENPA, /記録できたか 分かりません/], [KOTOWARI('23514'), /記録できませんでした/]]) {
      const t = await junbi(kw); const h = t.sb.tomeru(IRE); t.tsugi(() => kotae); await t.kiroku(30000);
      t.tojiru(); t.A._go('scr-edit'); h(); await nemuru(40); await t.A._loadList(); await nemuru(20);
      ok(ji.test(t.hako('edit-nyukin')) && ji.test(t.hako('list-nyukin')), '★箱★：' + t.hako('edit-nyukin') + '／' + t.hako('list-nyukin'));
    }
  }],
  ['(12) A が 時間切れ → 確かめて ok → 次の B を 送り中 → A の 遅い 返事 → B の 控えが 残る・計2行', async (kw) => {
    const t = await junbi(kw, { kigen: 80 }); const hA = t.sb.tomeru(IRE); t.tsugi((q) => () => (irete(t, null)({ v: Object.assign({}, q.v, { id: 'sute', deleted_at: 'x' }) }), KOTOWARI('23505')));
    await t.kiroku(30000); await nemuru(80); await t.kakunin();
    t.A._payKigenForTest(5000); const hB = t.sb.tomeru(IRE); await t.kiroku(5000); const b = t.St.payMachi.ivB;
    hA(); await nemuru(40); ok(b && t.St.payMachi.ivB === b && b.jotai === 'okuri', '★B の 控えが 消えた★');
    hB(); await nemuru(40); eq(t.kazu('ivB'), 2, '行'); eq(t.nokori(), '20,000 円', '残り');
  }],
  ['(13) 一覧が 読めて いない・倉庫に 同じ 行が 在る → 押すと 足さず 見える → わざと もう一度 → 2行', async (kw) => {
    const t = await junbi(kw, { mae: (sb) => sb.T.pay_receipts.push(RC('r1', 30000)) });
    t.St.receipts = null; t.A._renderPayForTest(); await t.kiroku(30000);
    eq(t.kazu('ivB'), 1, '★倉庫の 行★'); eq(t.gyou(), 1, '見える 行'); eq(t.$('pay-amt').value, '30000', '打った 字');
    ok(/読み直しました/.test(t.$('pay-ok').textContent), '字'); t.osu(); await nemuru(40); eq(t.kazu('ivB'), 2, 'わざと');
  }],
  ['(14) 一覧が 読めない まま → 0行・釦が 戻る・別の 請求書に 知らせが 出ない', async (kw) => {
    const t = await junbi(kw, { kigen: 60 }); t.St.receipts = null; t.A._renderPayForTest();
    t.sb.tomeru(YOMI); t.utsu(30000); t.osu(); ok(t.$('b-pay-add').disabled, '★読む 間 釦が 止まらない★');
    await nemuru(100); eq(t.kazu('ivB'), 0, '★行★'); ok(!t.$('b-pay-add').disabled, '★釦が 戻らない★');
    ok(/まだ 記録していません/.test(t.$('pay-err').textContent), '字');
    t.sb.tomeru(YOMI); t.osu(); t.tojiru(); t.aku('ivC'); await nemuru(100);
    eq(t.$('pay-err').textContent + t.$('pay-ok').textContent, '', '★別の 窓の 知らせ★');
  }],
  ['(15) ログインを 確かめられない → 0行・字が 残る → もう一度 → 1行', async (kw) => {
    const t = await junbi(kw); t.sb.userNg = 1; await t.kiroku(30000);
    eq(t.kazu('ivB'), 0, '行'); eq(t.jotai(), 'kotowari', '★状態★'); ok(t.form() && t.$('pay-amt').value === '30000', '★打った 字★');
    t.osu(); await nemuru(40); eq(t.kazu('ivB'), 1, '★もう一度★');
  }],
  ['(16) 成功の 後に 同じ 額 → 2行（わざとの 2回は 止めない）', async (kw) => {
    const t = await junbi(kw); await t.kiroku(20000); await t.kiroku(20000);
    eq(t.kazu('ivB'), 2, '★行★'); eq(t.nokori(), '15,000 円', '残り');
  }],
  ['(17) 分からない 後に 請求書を 取り消し → 確かめられる・同じ id で 1行・知らせが 消える', async (kw) => {
    const t = await junbi(kw); t.tsugi(irete(t, DENPA)); await t.kiroku(30000); const id = t.St.payMachi.ivB.id;
    t.sb.T.pay_invoices[0].status = 'void'; t.sb.tsugi.push({ kagi: YOMI, fn: () => DENPA });
    t.tojiru(); await t.A._loadList(); t.St.fil = 'all'; t.A._renderListForTest(); t.aku('ivB'); await t.kakunin();
    eq(t.kazu('ivB'), 1, '★行★'); eq(t.sb.T.pay_receipts[0].id, id, 'id'); eq(t.fuda() + t.hako('list-nyukin'), '', '知らせ');
  }],
  ['(18) 送り中に 一覧の 読みが 着く・欄に 打って もう一度 押す → 1行', async (kw) => {
    const t = await junbi(kw); const h = t.sb.tomeru(IRE); await t.kiroku(30000);
    await t.A._loadList(); t.utsu(30000); t.$('b-pay-add').disabled = false; t.osu(); await nemuru(20); h(); await nemuru(40);
    eq(t.kazu('ivB'), 1, '★行★');
  }],
  ['(19) 入って 返事だけ 落ちる → 確かめる → 23505 → 読み直しが 返らない → 残り 25,000', async (kw) => {
    const t = await junbi(kw); t.tsugi(irete(t, DENPA)); await t.kiroku(30000);
    t.tsugi(() => { t.sb.tsugi.push({ kagi: YOMI, fn: () => ({ data: [Object.assign({}, t.sb.T.pay_receipts[0])], error: null }) }); setTimeout(() => t.sb.tomeru(YOMI), 0); return KOTOWARI('23505'); });
    await t.kakunin(); eq(t.nokori(), '25,000 円', '★残り★'); eq(t.kazu('ivB'), 1, '行');
  }],
  ['(20) 23505 だが 行を 読めない → 分からない まま → 読めたら 1行', async (kw) => {
    const t = await junbi(kw); t.tsugi(irete(t, KOTOWARI('23505'))); t.sb.tsugi.push({ kagi: YOMI, fn: () => DENPA }); await t.kiroku(30000);
    eq(t.jotai(), 'fumei', '★状態★'); await t.A._loadList(); await nemuru(20);
    eq(t.kazu('ivB'), 1, '行'); eq(t.fuda(), '', '札'); eq(t.nokori(), '25,000 円', '残り');
  }],
  ['(21) 分からない＋一覧が 読めない → 確かめる → 1行・「まだ 記録していません」が 出ない', async (kw) => {
    const t = await junbi(kw); t.tsugi(() => DENPA); await t.kiroku(30000);
    t.sb.tsugi.push({ kagi: YOMI, fn: () => DENPA }); await t.A._loadList(); eq(t.St.receipts, null, '前提');
    await t.kakunin(); eq(t.kazu('ivB'), 1, '★行★'); ok(!/まだ 記録していません/.test(t.$('pay-err').textContent), '★字★'); eq(t.fuda(), '', '札');
  }],
  ['(22) 分からない 後に 22003 → 断り・欄が 出る → 打ち直す → 裏の 読み → 直した 額で 1行', async (kw) => {
    const t = await junbi(kw); t.tsugi(() => DENPA); await t.kiroku(30000); t.tsugi(() => KOTOWARI('22003')); await t.kakunin();
    ok(t.form() && /記録できませんでした/.test(t.fuda()), '★断り★：' + t.fuda()); t.utsu(20000); await t.A._loadList(); t.osu(); await nemuru(40);
    eq(t.kazu('ivB'), 1, '行'); eq(t.sb.T.pay_receipts[0].amount, 20000, '額');
  }],
  ['(23) 最初から 08006 → 分からない（断りと 言わない）', async (kw) => {
    const t = await junbi(kw); t.tsugi(() => KOTOWARI('08006')); await t.kiroku(30000); eq(t.jotai(), 'fumei', '★状態★');
  }],
  ['(24) 行が 一覧に 出た 後に 時間切れ →「記録できていました」・1行', async (kw) => {
    const t = await junbi(kw, { kigen: 120 }); t.sb.tomeru(IRE); await t.kiroku(30000); await t.A._loadList(); await nemuru(120);
    ok(/記録できていました/.test(t.$('pay-ok').textContent), '★字★'); eq(t.kazu('ivB'), 1, '行'); eq(t.fuda(), '', '札');
  }],
  ['(25) 分からない → 確かめる → 42501／ログイン不明 → 欄を 出さない → もう一度 → 1行', async (kw) => {
    for (const na of ['42501', 'login']) {
      const t = await junbi(kw); t.tsugi(irete(t, DENPA)); await t.kiroku(30000);
      if (na === 'login') t.sb.userNg = 1; else t.tsugi(() => KOTOWARI(na));
      await t.kakunin(); ok(!t.form() && t.jotai() === 'fumei', '★' + na + ' で 欄が 出た★');
      ok((na === 'login' ? /訳：ログインを/ : /訳：記録を 断られました/).test(t.fuda()), '訳：' + t.fuda());
      await t.kakunin(); eq(t.kazu('ivB'), 1, '行');
    }
  }],
  ['(26) 1回目 時間切れ → 確かめる → 1回目の 遅い 失敗 → 2回目も 返らない → 時間切れで 釦が 戻る → 1行', async (kw) => {
    const t = await junbi(kw, { kigen: 100 }); const h1 = t.sb.tomeru(IRE); t.tsugi(irete(t, KOTOWARI('22003'))); await t.kiroku(30000); await nemuru(90);
    t.sb.tomeru(IRE); await t.kakunin(); h1(); await nemuru(20); eq(t.jotai(), 'okuri', '★1回目の 遅い 失敗が 効いた★');
    t.sb.tsugi.length = 0; await nemuru(90); ok(t.kaku(), '★釦が 戻らない★'); await t.kakunin(); eq(t.kazu('ivB'), 1, '行');
  }],
  ['(28) 確かめたら 消した 行 →「消されています」・行は 増えない', async (kw) => {
    const t = await junbi(kw); t.tsugi(irete(t, DENPA)); await t.kiroku(30000); t.sb.T.pay_receipts[0].deleted_at = '2026-12-22T01:00:00Z';
    await t.kakunin(); ok(/記録の後に 消されています/.test(t.$('pay-err').textContent), '★字★：' + t.$('pay-err').textContent + t.$('pay-ok').textContent);
    eq(t.sb.T.pay_receipts.length, 1, '★行★'); eq(t.nokori(), '55,000 円', '残り');
  }],
  ['(29) 分からない まま 閉じる → 一覧と 入力の 字の 通りに 開くと 釦が 在る', async (kw) => {
    const t = await junbi(kw); t.tsugi(() => DENPA); await t.kiroku(30000); t.tojiru();
    for (const id of ['list-nyukin', 'edit-nyukin']) ok(/［入金］を開いて「もう一度 確かめる」/.test(t.hako(id)), '★' + id + '★：' + t.hako(id));
    t.aku('ivB'); ok(t.kaku(), '★釦★');
  }],
  ['(30) 番号の 無い 請求書でも 相手と 請求日で 言う', async (kw) => {
    const t = await junbi(kw, { mae: (sb) => { sb.T.pay_invoices[0].no = ''; } }); t.tsugi(() => DENPA); await t.kiroku(30000);
    ok(/【B社・2026-12-01】2026-\d\d-\d\d・30,000 円|【B社・2026-12-01】/.test(t.hako('list-nyukin')), '★字★：' + t.hako('list-nyukin'));
  }],
  ['(31) 断りは 1度 見せて 閉じたら 消える・別の 人で 入り直したら 控えも 消える', async (kw) => {
    const t = await junbi(kw); t.tsugi(() => KOTOWARI('23514')); await t.kiroku(30000); ok(t.hako('list-nyukin'), '前提'); t.tojiru();
    eq(t.hako('list-nyukin'), '', '★断りの 知らせ★');
    t.akeru(); t.tsugi(() => DENPA); await t.kiroku(30000); t.sb.hito = 'u2'; await t.A.attach(t.sb);
    eq(Object.keys(t.St.payMachi).length + t.hako('list-nyukin'), '0', '★前の 人の 控え★');
  }],
];

const APP = 'seikyu-app.js', STO = 'seikyu-store.js';
const KOWASHI = [
  { na: '送り中の 2度目を 捨てない', ate: '(1)', f: APP, from: "if (mae && mae.jotai !== 'kotowari') return Promise.resolve();", to: '' },
  { na: '確かめる 度に 新しい id', ate: '(2)', f: APP, from: 'Object.assign({ id: p.id }, p.rc)', to: 'Object.assign({ id: S.store.receipts.newId() }, p.rc)' },
  { na: '時計を 掛けない', ate: '(5)', f: APP, from: "if (ima() && p.kai === kai) payFumei(p, '');", to: '' },
  { na: '送り中も 欄を 見せる', ate: '(6)', f: APP, from: "show($('pay-form'), !tomari);", to: '' },
  { na: '一覧に 在っても 決めない', ate: '(7)', f: APP, from: "r = p.jotai === 'fumei' && receiptById(p.id);", to: 'r = null;' },
  { na: '別の 窓の 欄も 空に する', ate: '(9)', f: APP, from: 'if (payNoMado(p.inv)) resetPayForm(p.rc.method);', to: 'resetPayForm(p.rc.method);' },
  { na: '箱を 描かない', ate: '(11)', f: APP, from: 'function payMachiEgaku() { payEgakinaosu(); drawNyukinBako(); kurikoshiEgaku(); }', to: 'function payMachiEgaku() { payEgakinaosu(); }' },
  { na: '古い 返事で 今の 控えを 消す', ate: '(12)', f: APP, from: 'if (ima()) payKimari(p, r.row, false);', to: 'if (true) payKimari(p, r.row, false);' },
  { na: '読めて いない 時も 足す', ate: '(13)', f: APP, from: 'if (S.receipts === null) return payYominaosu(v.id);', to: '' },
  { na: '読む 間の 止めを 外さない', ate: '(14)', f: APP, from: '      delete S.payYomi[id];\n', to: '' },
  { na: '電波切れを 断りと 言う', ate: '(23)', f: STO, from: "/^(22|23|42)/.test(code) ? 'kotowari' : 'fumei'", to: "'kotowari'" },
  { na: '行を 読めない 23505 を 断りと 言う', ate: '(20)', f: STO, from: "return g ? dekita(g) : { ok: false, kind: 'fumei'", to: "return g ? dekita(g) : { ok: false, kind: 'kotowari'" },
  { na: '確かめる 時も 一覧を 先に 読ませる', ate: '(21)', f: APP, from: "    box('pay-err', ''); box('pay-ok', '');\n    return payOkuru(p);", to: "    if (S.receipts === null) return payYominaosu(p.inv);\n    return payOkuru(p);" },
  { na: '分からない 後の 断りを そのまま 信じる', ate: '(25)', f: APP, from: "(!p.fumeiAtta || /^(22|23)/.test(r.code || ''))", to: 'true' },
  { na: '分からない 後の 22 も 信じない', ate: '(22)', f: APP, from: "(!p.fumeiAtta || /^(22|23)/.test(r.code || ''))", to: '!p.fumeiAtta' },
  { na: '前の 回の 失敗も 効かせる', ate: '(26)', f: APP, from: 'if (!ima() || p.kai !== kai) return;', to: 'if (!ima()) return;' },
  { na: '消した 行も 記録したと 言う', ate: '(28)', f: APP, from: "if (row.deleted_at) box('pay-err',", to: "if (false) box('pay-err'," },
  { na: '断りの 知らせを 残す', ate: '(31)', f: APP, from: "if (kp && kp.jotai === 'kotowari' && kp.miseta)", to: 'if (false)' },
];

await yaru(SHIKEN, KOWASHI);
