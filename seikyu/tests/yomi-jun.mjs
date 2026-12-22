/* yomi-jun.mjs — ★入金の 一覧は、後から 始めた 読みが 着いた 後に 古い 読みで 上書きしない★（2026-12-22 件4）
 *  前は 遅い 読みの 間に × が 電波切れ（倉庫では 消えた）→ 読み直しで 消えたと 分かった 後に 遅い 読みが 着くと、
 *  消えた 30,000 が 生き返り、36,000 で 固まった（正は 66,000）。
 *  本物の seikyu-app.js・seikyu-store.js に 作り物の 倉庫。★期待値は 手書き★：前回 55,000・今回 11,000・入金 30,000
 *    → 入金 あり 36,000（繰越 25,000）／なし 66,000（繰越 55,000）
 *   node seikyu/tests/yomi-jun.mjs              … 今の 作りで 全部 緑
 *   node seikyu/tests/yomi-jun.mjs --self-test  … 直しを 1つずつ 外すと 赤に なるか */
import { boot, RC, YOMI, nemuru, eq, ok, yaru } from './fixtures/nyukin-souko.mjs';

const KESHI = 'pay_receipts/update', IRE = 'pay_receipts/insert';
const OCHI = { data: null, error: { code: '', message: 'Failed to fetch' } };

async function junbi(kw, mae) {
  const t = await boot(kw, (sb) => { sb.T.pay_org[0].data.invoiceCarry = true; if (mae) mae(sb); });
  t.okutta = [];
  t.St.store.invoices.issue = (row) => { const c = row.snapshot.carry; t.okutta.push(c ? [c.carry, c.grandTotal] : null); return Promise.resolve({ ok: false, reason: '試験で 止めた' }); };
  t.shita = async () => {
    t.A._new(); await nemuru(30);
    const c = t.St.cur; c.partner_id = 'pB'; c.data.noMode = 'manual'; c.no = '202612-012';
    c.lines = [{ name: 'x', qty: '1', unit: '式', price: '10000', rate: 10 }];
    t.A._fillEdit(); t.A._go('scr-edit'); await nemuru(60);
  };
  t.goukei = () => { const m = /合計請求額\s*([\d,]+ 円|（未確認）)/.exec(t.$('tot-box').textContent); return m ? m[1] : ''; };
  t.hakko = async () => {
    const n = t.okutta.length, b = t.$('b-issue'); ok(!b.disabled, '★発行の 釦が 押せない★（' + b.textContent + '）');
    b.click(); await nemuru(60); return t.okutta.length > n ? JSON.stringify(t.okutta[n]) : '送らず';
  };
  t.go = async (hako, utsushi) => { eq(t.goukei(), hako, '★箱★'); eq(await t.hakko(), utsushi, '★送った 写し★'); };
  t.yomenai = (toki) => { const b = t.$('b-issue'); ok(b.disabled && /入金が読めません/.test(b.textContent), '★' + toki + '：止まって いない★（' + b.textContent + '・' + t.goukei() + '）'); };
  /** 遅い 一覧の 読みを 始める（中身は 今の 倉庫）。返り＝着かせる 手 */
  t.osoi = async () => { const h = t.sb.tomeru(YOMI), p = t.A._loadList(); await nemuru(20); return async () => { h(); await p; await nemuru(60); }; };
  /** × を 押す → 返事は 電波切れ・倉庫では 消えている */
  t.batsu = async () => {
    t.sb.tsugi.push({ kagi: KESHI, fn: (q) => { t.sb.T.pay_receipts.filter((r) => q.f.every((f) => f(r))).forEach((r) => Object.assign(r, q.v)); return OCHI; } });
    t.A._go('scr-list'); t.akeru(); t.q('[data-rc="r1"]').click(); await nemuru(80);
    eq(t.kuraNoGyou(), 0, '前提：倉庫で 消えたか'); t.$('b-pay-back').click();
  };
  return t;
}
const ARU = (sb) => sb.T.pay_receipts.push(RC('r1', 30000));

const SHIKEN = [
  ['A 遅い 読み → × が 電波切れ → 読み直しで 消えた → 遅い 読みが 着く → 66,000', async (kw) => {
    const t = await junbi(kw, ARU), tsuku = await t.osoi();
    await t.batsu(); await tsuku(); await t.shita(); await t.go('66,000 円', '[55000,66000]');
  }],
  ['B A で 読み直しも 落ちる → 遅い 読みが 着いても 止まった まま → もう一度 読むと 66,000', async (kw) => {
    const t = await junbi(kw, ARU), tsuku = await t.osoi();
    t.sb.tsugi.push({ kagi: YOMI, fn: () => OCHI });
    await t.batsu(); await tsuku(); await t.shita(); t.yomenai('遅い 読みの 後');
    await t.A._loadList(); await nemuru(60); await t.go('66,000 円', '[55000,66000]');
  }],
  ['C 順番どおりの 読み 2回（10,000 → ＋20,000）→ 56,000 → 36,000', async (kw) => {
    const t = await junbi(kw, (sb) => sb.T.pay_receipts.push(RC('r1', 10000))); await t.shita(); eq(t.goukei(), '56,000 円', '★1回目★');
    t.sb.T.pay_receipts.push(RC('r2', 20000)); await t.A._loadList(); await nemuru(60); await t.go('36,000 円', '[25000,36000]');
  }],
  ['D 入金を 記録した 後の 読み直しが 遅く、落ちて 着く → 後から 読めた 一覧を 消さない → 36,000', async (kw) => {
    const t = await junbi(kw); t.akeru();
    const h = t.sb.tomeru(YOMI); t.sb.tsugi.push({ kagi: YOMI, fn: () => OCHI });
    t.utsu(30000); t.osu(); await nemuru(60); eq(t.kuraNoGyou(), 1, '前提：記録'); t.$('b-pay-back').click();
    await t.A._loadList(); await nemuru(40); h(); await nemuru(60);
    await t.shita(); await t.go('36,000 円', '[25000,36000]');
  }],
  ['E 読み直しが 例外で 落ちる → 「入金が読めません」で 止まる', async (kw) => {
    const t = await junbi(kw); t.akeru(); const R = t.St.store.receipts, moto = R.list;
    R.list = () => Promise.reject(new Error('Load failed'));
    t.utsu(30000); t.osu(); await nemuru(80); R.list = moto; t.$('b-pay-back').click();
    await t.shita(); t.yomenai('例外の 後');
  }],
  ['F 読めて いない 時の「記録」の 読み直しが 古くて 捨てられた → 「読み直しました」は 今の 一覧で 言う', async (kw) => {
    const t = await junbi(kw, ARU); t.St.receipts = null; t.akeru();
    const h = t.sb.tomeru(YOMI); t.utsu(30000); t.osu(); await nemuru(20);
    t.sb.tsugi.push({ kagi: YOMI, fn: () => OCHI }); await t.A._loadList(); h(); await nemuru(60);
    eq(t.sb.kazu[IRE] || 0, 0, '★足して いない★'); ok(/まだ 記録していません/.test(t.$('pay-err').textContent), '★字★：' + t.$('pay-ok').textContent + t.$('pay-err').textContent);
  }],
];

const f = 'seikyu-app.js';
const BAN = 'if (ban < S.yomiTsuita) return;';
const KOWASHI = [
  { ate: 'A', na: '番号の 比べ', f, from: BAN, to: '' },
  { ate: 'B', na: '番号の 比べ', f, from: BAN, to: '' },
  { ate: 'D', na: '番号の 比べ', f, from: BAN, to: '' },
  { ate: 'B', na: '読めなかった 事も「着いた」に 数える', f, from: BAN, to: BAN + ' if (!Array.isArray(rs)) { S.receipts = null; return; }' },
  { ate: 'C', na: '新しい 読みは 入れる', f, from: BAN, to: 'if (S.yomiTsuita) return;' },
  { ate: 'E', na: '例外も「読めない」に する', f, from: "console.error('★入金の 一覧を 読めませんでした★', e); return null;", to: 'return S.receipts;' },
  { ate: 'F', na: '返すのは 今の 一覧', f, from: 'return S.receipts;   /* 捨てた', to: 'return rs;   /* 捨てた' },
];

await yaru(SHIKEN, KOWASHI);
