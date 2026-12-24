/* kuri-egaki.mjs — ★見えていた 繰越と 違う 額では 発行しない・入金が 動いたら 箱を 描き直す★（2026-12-22 件3）
 *  前は 入力を 開いた まま 入金が 読めると、箱は 66,000・固まる 写しは 36,000 だった。相手を 直した 紙の 入金も 前の 相手に 付いた まま。
 *  本物の seikyu-app.js・seikyu-store.js に 作り物の 倉庫。★期待値は 手書き★：前回 55,000・今回 11,000・入金 30,000
 *    → 入金の 前 66,000（繰越 55,000）／後 36,000（繰越 25,000）
 *   node seikyu/tests/kuri-egaki.mjs              … 今の 作りで 全部 緑
 *   node seikyu/tests/kuri-egaki.mjs --self-test  … 直しを 1つずつ 外すと 赤に なるか */
import { boot, RC, nemuru, eq, ok, yaru } from './fixtures/nyukin-souko.mjs';

const IRE = 'pay_receipts/insert';
const KAWATTA = /前回からの繰越が 変わったので 直しました/;
const NYUKIN = () => RC('r9', 30000);

async function junbi(kw, o) {
  o = o || {};
  const t = await boot(kw, (sb) => {
    sb.T.pay_org[0].data.invoiceCarry = o.kuri !== false;
    sb.T.pay_partners.push({ id: 'pA', account_id: 'u1', sort: 1, data: { name: 'A社', honor: '御中' }, deleted_at: null });
    if (o.mae) o.mae(sb);
  });
  const inv = t.St.store.invoices;
  t.okutta = [];
  inv.issue = (row) => { const c = row.snapshot.carry; t.okutta.push(c ? [c.carry, c.grandTotal] : null); return Promise.resolve({ ok: false, reason: '試験で 止めた' }); };
  t.shita = async (aite, no) => {
    t.A._new(); await nemuru(30);
    const c = t.St.cur; c.partner_id = aite || 'pB'; c.data.noMode = 'manual'; c.no = no || '202612-012';
    c.lines = [{ name: 'x', qty: '1', unit: '式', price: '10000', rate: 10 }];
    t.A._fillEdit(); t.A._go('scr-edit'); await nemuru(60);
  };
  t.goukei = () => { const m = /合計請求額\s*([\d,]+ 円|（未確認）)/.exec(t.$('tot-box').textContent); return m ? m[1] : ''; };
  t.err = () => (t.$('edit-err').style.display === 'none' ? '' : t.$('edit-err').textContent);
  /** 発行を 1回 押す。返り＝送った 写しの［繰越, 合計請求額］／送らなければ '送らず' */
  t.hakko = async () => {
    const n = t.okutta.length, b = t.$('b-issue'); ok(!b.disabled, '前提：発行の 釦が 押せない（' + b.textContent + '）');
    b.click(); await nemuru(60); return t.okutta.length > n ? JSON.stringify(t.okutta[n]) : '送らず';
  };
  t.utsuRan = (e, x) => { e.value = x; e.dispatchEvent(new t.win.Event('input', { bubbles: true })); e.dispatchEvent(new t.win.Event('change', { bubbles: true })); };
  t.tanka = () => t.doc.querySelectorAll('#lines-body input')[3];
  /** 一覧の 発行済みを「修正」で 開く */
  t.shusei = async () => {
    t.A._go('scr-list'); await nemuru(50);
    const b = [...t.doc.querySelectorAll('#list-body button')].filter((x) => /修正/.test(x.textContent));
    b[b.length - 1].click(); await nemuru(100); t.A._go('scr-edit'); eq(t.St.cur.id, 'ivB', '前提：開いた 1通');
  };
  t.aiteKae = async (pid) => {
    const s = [...t.doc.querySelectorAll('#scr-edit select')].find((e) => [...e.options].some((x) => x.value === pid)); ok(s, '前提：相手の 欄が 無い');
    t.utsuRan(s, pid); await nemuru(2200);     /* ★自動の しまいだけ★ */
  };
  t.go36 = async () => { eq(t.goukei(), '36,000 円', '★箱★'); eq(await t.hakko(), '[25000,36000]', '★送った 写し★'); };
  t.go66 = () => eq(t.goukei(), '66,000 円', '前提：入金の 前の 箱');
  return t;
}
/* 発行済み（入金 30,000）の 相手を B社→A社に 直し、自動の しまいだけで 次の 紙を 作る */
const aiteNaoshi = async (kw, mitsu) => {
  const t = await junbi(kw, { mae: (sb) => sb.T.pay_receipts.push(NYUKIN()) });
  await t.shusei();
  if (mitsu) { t.St.docType = 'quote'; await t.A._loadList(); await nemuru(60); ok(t.St.billInv !== t.St.invoices, '前提：帳簿の 元が 別の 配列で ない'); t.A._go('scr-edit'); }
  await t.aiteKae('pA');
  if (mitsu) t.St.docType = 'invoice';
  await t.shita('pA');
  return t;
};

const SHIKEN = [
  ['A 帯から 開いた 紙の 窓の 間に 入金が 読める → 閉じる → 36,000', async (kw) => {
    const t = await junbi(kw); await t.shita(); t.go66(); await nemuru(500);
    t.$('kami-obi').click(); ok(t.$('lv-ov').classList.contains('open'), '前提：窓が 開かない');
    t.sb.T.pay_receipts.push(NYUKIN()); await t.A._loadList(); await nemuru(50);
    t.$('b-lv-back').click(); await nemuru(60); await t.go36();
  }],
  ['B 一覧で 別の 紙を 確認中に 入金が 読める → 戻る → 36,000', async (kw) => {
    const t = await junbi(kw); await t.shita(); t.go66(); t.A._go('scr-list');
    [...t.doc.querySelectorAll('#list-body button')].find((x) => /確認/.test(x.textContent)).click();
    ok(t.$('lv-ov').classList.contains('open'), '前提：窓が 開かない');
    t.sb.T.pay_receipts.push(NYUKIN()); await t.A._loadList(); await nemuru(40);
    t.$('b-lv-back').click(); t.A._go('scr-edit'); await nemuru(60); await t.go36();
  }],
  ['C 入金を 送って いる 間に 入力へ 戻る → 返事 → 36,000', async (kw) => {
    const t = await junbi(kw); await t.shita(); t.A._go('scr-list'); t.akeru();
    const h = t.sb.tomeru(IRE); t.utsu(30000); t.osu(); await nemuru(20);
    t.$('b-pay-back').click(); t.A._go('scr-edit'); await nemuru(40);
    eq(t.goukei(), '（未確認）', '★返事が 決まらない 間の 箱（件5）★');
    h(); await nemuru(60); await t.go36();
  }],
  ['D 描き直しを 通らずに 帳簿が 替わった → 1回目は 送らず 直して 見せる・2回目に 36,000', async (kw) => {
    const t = await junbi(kw); await t.shita(); t.go66();
    t.St.receipts = [NYUKIN()];
    eq(await t.hakko(), '送らず', '★1回目★'); ok(KAWATTA.test(t.err()), '★訳★：' + t.err());
    await t.go36();
  }],
  ['E 出ていた 赤字 2行は 描き直しても 2行の まま・窓を 閉じても 残る', async (kw) => {
    const t = await junbi(kw); await t.shita(); await nemuru(500); const e = t.$('edit-err');
    e.innerHTML = '<div class="msg-l">赤1</div><div class="msg-l">赤2</div>'; e.style.display = '';
    const miru = (toki) => { eq(e.style.display, '', '★' + toki + '：出ているか★'); eq([...e.children].map((x) => x.textContent).join('/'), '赤1/赤2', '★' + toki + '★'); };
    t.sb.T.pay_receipts.push(NYUKIN()); await t.A._loadList(); await nemuru(40); eq(t.goukei(), '36,000 円', '箱'); miru('読み直した 後');
    t.$('kami-obi').click(); t.$('b-lv-back').click(); await nemuru(40); miru('窓を 閉じた 後');
  }],
  ['F 明細を 直して すぐ 発行 → 1回で 77,000', async (kw) => {
    const t = await junbi(kw); await t.shita(); t.utsuRan(t.tanka(), '20000');
    eq(await t.hakko(), '[55000,77000]', '★送った 写し★');
  }],
  ['G 変わって いない 時は 1回で 送る（初回・繰越 切り・見積・自動の しまいの 後・相手と 請求日を 直した 後）', async (kw) => {
    let t = await junbi(kw);
    await t.shita('pA'); eq(await t.hakko(), '[null,11000]', '★初回★');
    await t.shita('pB', '202612-013'); await nemuru(2200); eq(await t.hakko(), '[55000,66000]', '★しまいの 後★');
    await t.shita('pA', '202612-014'); await t.aiteKae('pB'); eq(await t.hakko(), '[55000,66000]', '★相手を 直した 後★');
    const hi = t.doc.querySelector('#scr-edit input[type="date"]'); ok(hi, '前提：請求日の 欄'); t.utsuRan(hi, '2026-12-25');
    eq(await t.hakko(), '[55000,66000]', '★請求日を 直した 後★');
    t = await junbi(kw, { kuri: false }); await t.shita(); eq(await t.hakko(), 'null', '★繰越 切り★');
    t = await junbi(kw); t.St.docType = 'quote'; await t.A._loadList(); await t.shita(); eq(await t.hakko(), 'null', '★見積★');
  }],
  ['H 明細が 崩れた まま 押す → 明細の 訳だけを 言う', async (kw) => {
    const t = await junbi(kw); await t.shita(); t.St.cur.lines[0].price = 'あ';
    eq(await t.hakko(), '送らず', '★送ったか★'); ok(t.err() && !KAWATTA.test(t.err()), '★訳★：' + t.err());
  }],
  ['I 前の 紙を 55,000→77,000 に 直し、返事の 前に 次の 紙を 開く → 返事 → 88,000 を 1回で', async (kw) => {
    const t = await junbi(kw), st = t.St.store.invoices, org = st.saveDraft.bind(st); let go;
    await t.shusei();
    st.saveDraft = (row) => { const u = JSON.parse(JSON.stringify(row)); return new Promise((r) => { go = () => org(u).then(r); }); };
    t.utsuRan(t.tanka(), '70000'); await nemuru(20); t.A._go('scr-list'); await nemuru(30);
    await t.shita(); t.go66(); ok(go, '前提：しまいを 送って いない');
    st.saveDraft = org; go(); await nemuru(100);
    eq(t.goukei(), '88,000 円', '★箱★'); eq(await t.hakko(), '[77000,88000]', '★送った 写し★');
  }],
  ['J 発行済みの 相手を B社→A社に 直す（自動の しまいだけ）→ A社の 次の 紙 36,000・B社には その 入金が 無い', async (kw) => {
    const t = await aiteNaoshi(kw); await t.go36();
    await t.shita('pB', '202612-013'); eq(await t.hakko(), '[null,11000]', '★B社★');
  }],
  ['K J を 一覧が 見積の 時に → 箱 36,000', async (kw) => {
    const t = await aiteNaoshi(kw, true); eq(t.goukei(), '36,000 円', '★箱★');
  }],
];

const f = 'seikyu-app.js';
const KOWASHI = [
  { ate: 'A', na: '窓を 閉じた 時の 描き直し', f, from: 'if (aite) kurikoshiEgaku();', to: '' },
  { ate: 'B', na: '窓を 閉じた 時の 描き直し', f, from: 'if (aite) kurikoshiEgaku();', to: '' },
  { ate: 'C', na: '入金が 動いた 時の 描き直し', f, from: '  function kurikoshiEgaku() {\n', to: '  function kurikoshiEgaku() {\n    return;\n' },
  { ate: 'D', na: '発行の 前の 比べ', f, from: "if (!auto && S.cur === S.gamen && (!mieta ||", to: 'if (false && (!mieta ||' },
  { ate: 'E', na: '赤字の 戻し', f, from: 'if (t && t.ok && mae.length) {', to: 'if (false) {' },
  { ate: 'H', na: '比べるのは 明細の 検査の 後', f, from: '    var mieta = S.mieta; ', to: '    var mieta = S.mieta; collect(); if (!auto && mieta && mieta.kuri !== kuriKata(currentCarry())) { say(KURI_KAWATTA); return Promise.resolve(); } ' },
  { ate: 'I', na: '一覧の 行を 替えた 後の 描き直し', f, from: 'if (ato || bato) kurikoshiEgaku();', to: '' },
  { ate: 'J', na: '行を 替えたら 新しい 配列', f, from: 'var n = gyou.slice();', to: 'var n = gyou;' },
  { ate: 'K', na: '一覧が 見積の 時の 帳簿の 元', f, from: 'if (bato) S.billInv = bato;', to: '' },
];

await yaru(SHIKEN, KOWASHI);
