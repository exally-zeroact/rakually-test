/* settei-2dai.mjs — ★古い画面の「設定の保存」で、別の端末が変えた設定を戻さない★（K1b・2026-12-25）
   2台が 同じ 偽の 倉庫を 見る（通信なし）。A＝先に 開いた 古い画面／B＝後で 変えた 端末。
   決まりの 紙＝触った 組だけ 送る・保存は 同時に 1本・入ったと 確かめて いない 組は 待ちに 残して 必ず 送る。
   node seikyu/tests/settei-2dai.mjs [--self-test] */
import { boot, nemuru, eq, ok, yaru } from './fixtures/nyukin-souko.mjs';

const GET = 'pay_org/select', KAKU = 'pay_org/upsert';
const iro = (x) => JSON.parse(JSON.stringify(x));
const org = (t) => t.sb.T.pay_org[0].data;
const settei = async (t) => { t.q('.bn[data-scr="scr-set"]').click(); await nemuru(30); };
const zumi = (t) => t.$('b-set-save').textContent.trim();   /* 保存できた 知らせ＝ボタンの 字（2027-01-01） */
const kieru = (t, id) => { const e = t.$(id); return e.style.display === 'none' ? '' : e.textContent; };
const sumBtn = (t, v) => [...t.doc.querySelectorAll('input[name="s-sumsorder"]')].find((r) => r.value === v);
function ireru(t, id, v) {
  const e = id === 's-sumsorder' ? sumBtn(t, v) : t.$(id);
  if (e.type === 'checkbox') { if (e.checked !== v) e.click(); return; }
  if (e.type === 'radio') { e.click(); return; }
  if (e.tagName === 'SELECT') ok([...e.options].some((o) => o.value === v), id + ' に ' + v + ' が 無い');
  e.value = v; for (const k of ['input', 'change']) e.dispatchEvent(new t.win.Event(k, { bubbles: true }));
}
const yomu = (t, id) => { if (id === 's-sumsorder') return sumBtn(t, 'B').checked ? 'B' : ''; const e = t.$(id); return e.type === 'checkbox' ? e.checked : e.value; };
const osu = async (t) => { t.$('b-set-save').click(); await nemuru(30); };
const hozon = async (t) => { await osu(t); ok(zumi(t) === '保存しました', '保存できていない：' + kieru(t, 'set-err')); };
const fusagi = (t) => { const p = t.$('set-p-tpl'); return p.hasAttribute('inert') && p.style.pointerEvents === 'none'; };

/* 2台。data＝会社の 中身（null＝行が 無い） */
async function futari(kw, data) {
  let T0;
  const A = await boot(kw, (sb) => { if (data === null) sb.T.pay_org.length = 0; else Object.assign(sb.T.pay_org[0].data, iro(data || {})); T0 = sb.T; });
  const kyouyu = (sb) => { for (const k of Object.keys(T0)) sb.T[k] = T0[k]; };
  const B = await boot(kw, kyouyu);
  return { A, B, kyouyu, T: T0, owari: () => { A.win.close(); B.win.close(); } };
}
/* 新しく 開いた 画面で 請求書を 1通 作り、発行で 送る 写しの 請求額を 読む */
async function gaku(kw, kyouyu, tanka, aite) {
  const t = await boot(kw, kyouyu), okutta = [];
  t.St.store.invoices.issue = (row) => { okutta.push(row); return Promise.resolve({ ok: false, reason: '試しで 止めた' }); };
  t.A._new(); await nemuru(30);
  const c = t.St.cur; c.partner_id = aite; c.data.noMode = 'manual'; c.no = '202612-012';
  c.lines = [{ name: '仕事', qty: '1', unit: '式', price: String(tanka), rate: 10 }];
  t.A._fillEdit(); t.A._go('scr-edit'); await nemuru(60);
  t.$('b-issue').click(); await nemuru(80);
  const r = okutta[0]; ok(r, '発行に 進まない：' + t.$('edit-err').textContent); t.win.close();
  return r.snapshot.carry ? r.snapshot.carry.grandTotal : r.totals.grandTotal;
}

/* 10組（番号の 形と 年で 戻すは 1組）：[名, 欄, 片方, もう片方, 倉庫から 読む 手, 片方の 正, もう片方の 正] */
const st = (k) => (d) => (d.invoiceStyle || {})[k];
const KUMI = [
  ['番号の形', 's-format', 'ym-seq', 'y-seq', (d) => d.numbering.invoice.format, 'ym-seq', 'y-seq'],
  ['年で戻す', 's-reset', true, false, (d) => d.numbering.invoice.resetYearly, true, false],
  ['税', 's-taxmode', 'exclusive', 'inclusive', (d) => d.taxMode, 'exclusive', 'inclusive'],
  ['端数', 's-round', 'floor', 'round', (d) => d.taxRounding, 'floor', 'round'],
  ['繰越', 's-carry', false, true, (d) => d.invoiceCarry, false, true],
  ['取り消した入金', 's-voidpay', true, false, (d) => d.invoiceVoidPay, 'count', 'ignore'],
  ['明細の行数', 's-rows', '', '15', (d) => d.invoicePaperRows, null, 15],
  ['控除の行数', 's-dedrows', '', '0', (d) => d.invoiceDeductRows, null, 0],
  ['締めの並び', 's-sumsorder', '', 'B', st('sumsOrder'), undefined, 'B'],
  ['No.', 's-no', '', 'off', st('noOn'), undefined, false],
  ['ひとこと', 's-taxnote', '', '税は 別です', st('taxNote'), undefined, '税は 別です'],
];
/* その 欄を v に した 会社の 中身 */
function naka(k, ura) {
  const d = { numbering: { invoice: { format: 'ym-seq', resetYearly: true }, memo: 'のこす' }, taxMode: 'exclusive', taxRounding: 'floor', invoiceCarry: false,
    invoiceVoidPay: 'count', invoicePaperRows: null, invoiceDeductRows: null, invoiceStyle: { yenMark: true, dedSum: '控除計' } };
  if (!ura) return d;
  const w = k[6];
  if (k[1] === 's-format') d.numbering.invoice.format = w; else if (k[1] === 's-reset') d.numbering.invoice.resetYearly = w;
  else if (['s-sumsorder', 's-no', 's-taxnote'].includes(k[1])) d.invoiceStyle[{ 's-sumsorder': 'sumsOrder', 's-no': 'noOn', 's-taxnote': 'taxNote' }[k[1]]] = w;
  else d[{ 's-taxmode': 'taxMode', 's-round': 'taxRounding', 's-carry': 'invoiceCarry', 's-voidpay': 'invoiceVoidPay', 's-rows': 'invoicePaperRows', 's-dedrows': 'invoiceDeductRows' }[k[1]]] = w;
  return d;
}

const SHIKEN = [
  ['B1 B が 変えた 11欄×両向き＝古い A が ほかの 欄を 保存しても B の 値が 残る', async (kw) => {
    for (const k of KUMI) for (const ura of [false, true]) {
      const w = await futari(kw, naka(k, ura)), moku = ura ? k[2] : k[3], sei = ura ? k[5] : k[6];
      await settei(w.A);
      await settei(w.B); ireru(w.B, k[1], moku); await hozon(w.B);
      eq(k[4](org(w.B)), sei, '前提 ' + k[0]);
      if (k[1] === 's-carry') ireru(w.A, 's-taxnote', 'Aの字'); else ireru(w.A, 's-carry', true);   /* A は 別の 組を 触る */
      await hozon(w.A);
      eq(k[4](org(w.A)), sei, k[0] + (ura ? ' 裏→表' : ' 表→裏'));
      eq(yomu(w.A, k[1]), moku, k[0] + ' A の 画面も 倉庫に 合う');
      eq(k[1] === 's-carry' ? org(w.A).invoiceStyle.taxNote : org(w.A).invoiceCarry, k[1] === 's-carry' ? 'Aの字' : true, k[0] + ' A の 触った 組');
      w.owari();
    }
  }],
  ['B2 請求額＝A の 保存の 後も B の 決めの まま', async (kw) => {
    const BA = [   /* 名, 会社, 欄, B の 値, 単価, 相手, 正の 請求額 */
      ['繰越 入→切', { invoiceCarry: true }, 's-carry', false, 10000, 'pB', 11000],
      ['繰越 切→入', { invoiceCarry: false }, 's-carry', true, 10000, 'pB', 66000],
      ['税 外→内', { taxMode: 'exclusive' }, 's-taxmode', 'inclusive', 10000, 'pA', 10000],
      ['端数 切捨→四捨五入', { taxRounding: 'floor' }, 's-round', 'round', 10005, 'pA', 11006],
      ['取り消した入金 充てる→充てない', { invoiceCarry: true, invoiceVoidPay: 'count' }, 's-voidpay', false, 10000, 'pB', 66000],
      ['取り消した入金 充てない→充てる', { invoiceCarry: true, invoiceVoidPay: 'ignore' }, 's-voidpay', true, 10000, 'pB', 46000],
    ];
    for (const [na, data, id, v, tanka, aite, sei] of BA) {
      const w = await futari(kw, data);
      w.T.pay_partners.push({ id: 'pA', account_id: 'u1', sort: 1, data: { name: 'A社', honor: '御中' }, deleted_at: null });
      if (id === 's-voidpay') {
        w.T.pay_invoices.push(Object.assign(iro(w.T.pay_invoices[0]), { id: 'ivV', no: '202612-001', status: 'void', issue_ymd: '2026-11-30' }));
        w.T.pay_receipts.push({ id: 'rV', account_id: 'u1', invoice_id: 'ivV', invoice_no: '202612-001', ymd: '2026-12-02', amount: 20000, method: '振込', memo: '', created_at: '2026-12-02T00:00:00Z', deleted_at: null });
      }
      await settei(w.A); await settei(w.B); ireru(w.B, id, v); await hozon(w.B);
      eq(await gaku(kw, w.kyouyu, tanka, aite), sei, '前提 ' + na);
      ireru(w.A, 's-format', 'y-seq'); await hozon(w.A);
      eq(await gaku(kw, w.kyouyu, tanka, aite), sei, na);
      w.owari();
    }
  }],
  ['B3 両方が 同じ 組を 触る＝後で 押した 人', async (kw) => {
    const w = await futari(kw, { taxRounding: 'floor' });
    await settei(w.A); await settei(w.B); ireru(w.B, 's-round', 'round'); await hozon(w.B);
    ireru(w.A, 's-round', 'ceil'); await hozon(w.A);
    eq(org(w.A).taxRounding, 'ceil', '端数'); w.owari();
  }],
  ['B4 A が 番号の 形・B が 戻すを 触っても 発行できる 組だけ', async (kw) => {
    const w = await futari(kw, { numbering: { invoice: { format: 'ym-seq', resetYearly: false }, memo: 'のこす' } });
    await settei(w.A); await settei(w.B); ireru(w.B, 's-reset', true); await hozon(w.B);
    ireru(w.A, 's-format', 'seq'); await hozon(w.A);
    eq(JSON.stringify(org(w.A).numbering.invoice), '{"format":"seq","resetYearly":false}', '1組で 入る');
    eq(org(w.A).numbering.memo, 'のこす', '番号の ほかの 鍵'); w.owari();
  }],
  ['B5 続けて 2回 保存しても 戻らない', async (kw) => {
    const w = await futari(kw, { invoiceCarry: true });
    await settei(w.A); ireru(w.A, 's-round', 'round'); await hozon(w.A);
    await settei(w.B); ireru(w.B, 's-carry', false); ireru(w.B, 's-round', 'ceil'); await hozon(w.B);
    ireru(w.A, 's-taxnote', 'あ'); await hozon(w.A);
    eq(org(w.A).invoiceCarry, false, '繰越'); eq(org(w.A).taxRounding, 'ceil', '1回目に 送った 端数'); w.owari();
  }],
  ['B6 開くだけで 保存＝10組は 1字も 同じ（鍵なし・古い 5鍵・変えた 物）', async (kw) => {
    const KAGI = ['numbering', 'taxMode', 'taxRounding', 'invoiceCarry', 'invoiceVoidPay', 'invoicePaperRows', 'invoiceDeductRows', 'invoiceStyle'];
    for (const d of [{}, naka(KUMI[0], false), Object.assign(naka(KUMI[10], true), { taxMode: 'inclusive' })]) {
      const w = await futari(kw, d), mae = JSON.stringify(KAGI.map((k) => org(w.A)[k]));
      await settei(w.A); await hozon(w.A);
      eq(JSON.stringify(KAGI.map((k) => org(w.A)[k])), mae, '中身'); ok(KAGI.every((k) => (k in org(w.A)) === (k in d)), '無い 鍵が 出来た'); w.owari();
    }
  }],
  ['B7 失敗：読めない・書けない＝倉庫は 同じ／書けたが 返事だけ 落ちた→元に 戻して 保存＝戻る', async (kw) => {
    const w = await futari(kw, { invoiceCarry: false }), t = w.A;
    await settei(t); ireru(t, 's-carry', true);
    for (const kagi of [GET, KAKU]) {
      t.sb.tsugi.push({ kagi, fn: () => ({ data: null, error: { message: '落ちた' } }) }); await osu(t);
      ok(/^保存できませんでした/.test(kieru(t, 'set-err')), kagi + ' の 知らせ：' + kieru(t, 'set-err')); eq(kieru(t, 'set-ok'), '', kagi + ' 成功の 字'); eq(zumi(t), '保存', kagi + ' ★落ちたのに ボタンが「保存しました」★');
      eq(org(t).invoiceCarry, false, kagi); eq(fusagi(t), false, kagi + ' 面が 戻る');
    }
    t.sb.tsugi.push({ kagi: KAKU, fn: (q) => { t.sb.T.pay_org[0].data = iro(q.v.data); return { data: null, error: { message: '返事が 落ちた' } }; } });
    await osu(t); eq(org(t).invoiceCarry, true, '前提：書けて いる');
    ireru(t, 's-carry', false); await hozon(t); eq(org(t).invoiceCarry, false, '元に 戻した 値'); w.owari();
  }],
  ['B8a 保存中は 面を 触れない・返事の 後は 触れる・2度 押しても 1本', async (kw) => {
    const w = await futari(kw, { invoiceCarry: false }), t = w.A;
    await settei(t); ireru(t, 's-carry', true); t.$('s-taxnote').focus();
    const hanasu = t.sb.tomeru(KAKU); await osu(t);
    ok(fusagi(t), '面が 触れる'); ok(t.$('set-p-tpl').contains(t.$('b-set-save')) && t.$('set-p-tpl').contains(t.$('s-tpl-card')) && t.$('set-p-tpl').contains(t.$('col-new')), '面の 外に 出た');
    eq(t.$('b-set-save').textContent.trim(), '保存しています', '釦の 字'); ok(t.doc.activeElement !== t.$('s-taxnote'), '打っている 欄が 残る');
    const n = t.sb.kazu[KAKU]; await osu(t); eq(t.sb.kazu[KAKU], n, '2本目が 走った');
    hanasu(); await nemuru(30);
    eq(fusagi(t), false, '面が 戻らない'); eq(zumi(t), '保存しました', '釦の 字'); eq(kieru(t, 'set-ok'), '', '箱は 出さない'); await nemuru(2100); eq(zumi(t), '保存', '釦の 字が 戻る'); w.owari();
  }],
  ['B8b 保存中に 設定を 開き直す→返事→番号だけ 保存＝戻らない', async (kw) => {
    const w = await futari(kw, { invoiceCarry: true }), t = w.A;
    await settei(t); ireru(t, 's-carry', false);
    const hanasu = t.sb.tomeru(KAKU); await osu(t);
    t.A._go('scr-list'); await settei(t);
    eq(t.$('s-carry').checked, false, '開き直した 画面'); ok(fusagi(t), '開き直しで 面が 開いた'); eq(kieru(t, 'set-err'), '', '保存中に 失敗の 字');
    hanasu(); await nemuru(30); eq(t.$('s-carry').checked, false, '返事の 後の 画面');
    ireru(t, 's-format', 'y-seq'); await hozon(t); eq(org(t).invoiceCarry, false, '繰越'); w.owari();
  }],
  ['B8c 失敗の 後に 開き直す＝押した 値と「もう一度」・次の 保存で 入る', async (kw) => {
    const w = await futari(kw, { invoiceCarry: true }), t = w.A;
    await settei(t); ireru(t, 's-carry', false);
    t.sb.tsugi.push({ kagi: KAKU, fn: () => ({ data: null, error: { message: '落ちた' } }) }); await osu(t);
    t.A._go('scr-list'); await settei(t);
    eq(t.$('s-carry').checked, false, '押した 値'); eq(kieru(t, 'set-err'), '前の保存ができていません。もう一度「保存」を押してください。', '字');
    ireru(t, 's-format', 'y-seq'); await hozon(t); eq(org(t).invoiceCarry, false, '繰越');
    await settei(t); eq(kieru(t, 'set-err'), '', '入った 後も 字が 残る'); w.owari();
  }],
  ['B9 振込先の 打ちかけは 残る', async (kw) => {
    const w = await futari(kw, {}), t = w.A;
    await settei(t); const e = t.q('#s-bank-list input'); ok(e, '前提：振込先の 欄'); e.value = '打ちかけ銀行';
    ireru(t, 's-round', 'round'); await hozon(t); ok(t.doc.contains(e) && e.value === '打ちかけ銀行', '消えた'); w.owari();
  }],
  ['B10 行の 無い 会社の 初回は 入る／在った・分からない 会社の「無い」には 書かない', async (kw) => {
    let w = await futari(kw, null), t = w.A;
    await settei(t); ireru(t, 's-round', 'round'); await hozon(t); eq(org(t).taxRounding, 'round', '初回'); w.owari();
    /* 最初の 読みが 落ちた 新しい 会社 → 読み直し → 初回が 入る */
    const ochi = () => ({ data: null, error: { message: '落ちた' } });
    t = await boot(kw, (sb) => { sb.T.pay_org.length = 0; sb.tsugi.push({ kagi: GET, fn: ochi }, { kagi: GET, fn: ochi }); });
    eq(t.St.orgReadOk, false, '前提：読めて いない');
    await settei(t); ireru(t, 's-round', 'round'); await osu(t);
    eq(kieru(t, 'set-err'), '自社の情報が読めていません。「読み直す」を押してから、もう一度「保存」を押してください。', '分からない の 字'); eq(t.sb.T.pay_org.length, 0, '分からない のに 書いた');
    await t.A._loadMasters(); await hozon(t); eq(org(t).taxRounding, 'round', '読み直した 後の 初回'); t.win.close();
    /* 在った 会社＝ログイン切れは 0行で 返る */
    w = await futari(kw, { invoiceCarry: true, taxMode: 'inclusive' }); t = w.A;
    await settei(t); ireru(t, 's-carry', false); const mae = JSON.stringify(org(t)), n = t.sb.kazu[KAKU] || 0;
    t.sb.tsugi.push({ kagi: GET, fn: () => ({ data: null, error: null }) }); await osu(t);
    eq(kieru(t, 'set-err'), '保存できませんでした（ログインが 切れています。入り直してから もう一度）', '在った の 字');
    eq(t.sb.kazu[KAKU] || 0, n, '書いた'); eq(JSON.stringify(org(t)), mae, '倉庫'); await hozon(t); eq(org(t).invoiceCarry, false, 'その 後の 保存'); w.owari();
  }],
  ['B11 返事が 来ない＝訳を 出し、面は 返事まで 戻さない・遅れた 成功／失敗で 戻る', async (kw) => {
    const JI = '保存できたか、まだ分かりません。アプリを閉じて開き直し、設定を確かめてください。';
    for (const seikou of [true, false]) {
      const w = await futari(kw, { invoiceCarry: true }), t = w.A; t.A._setKigenForTest(60);
      await settei(t); ireru(t, 's-carry', false);
      if (!seikou) t.sb.tsugi.push({ kagi: KAKU, fn: () => ({ data: null, error: { message: '落ちた' } }) });
      const hanasu = t.sb.tomeru(KAKU); await osu(t); eq(kieru(t, 'set-err'), '', '早すぎる 字'); await nemuru(80);
      eq(kieru(t, 'set-err'), JI, '字'); ok(fusagi(t), '面が 戻った');
      await t.A._loadMasters(); t.A._go('scr-list'); t.win.document.getElementById('set-err').textContent = ''; await settei(t);
      eq(kieru(t, 'set-err'), JI, '読み直して 開いた 時の 字'); ok(fusagi(t), '開き直しで 面が 戻った');
      hanasu(); await nemuru(30); eq(fusagi(t), false, '遅れた 返事で 面が 戻らない');
      if (seikou) { eq(zumi(t), '保存しました', '遅れた 成功'); eq(kieru(t, 'set-err'), '', '遅れた 成功で 前の 字'); }
      else ok(/^保存できませんでした/.test(kieru(t, 'set-err')), '遅れた 失敗：' + kieru(t, 'set-err'));
      w.owari();
    }
  }],
  ['B12 触って いない 設定が 替わったら 名を 出す・自分の 操作では 出さない', async (kw) => {
    const w = await futari(kw, { invoiceCarry: true });
    await settei(w.A); await settei(w.B); ireru(w.B, 's-carry', false); ireru(w.B, 's-round', 'round'); await hozon(w.B);
    eq([zumi(w.B), kieru(w.B, 'set-ok')].join('/'), '保存しました/', 'B は 自分の 操作だけ');
    ireru(w.A, 's-taxnote', 'あ'); await hozon(w.A);
    eq(zumi(w.A), '保存しました', 'A の 釦'); eq(kieru(w.A, 'set-ok'), '別の端末で変わった設定に合わせました（円未満の丸め方・繰越）。', '名'); w.owari();
  }],
];
const KOWASHI = [
  { ate: 'B1 ', na: '触って いない 組も 送る（元の 間違い）', f: 'seikyu-app.js', from: 'if (!setHikae || !setOnaji(ima[k], setHikae[k]) || (k in setMachi)) setMachi[k]', to: 'if (true) setMachi[k]' },
  { ate: 'B2 ', na: '触って いない 組も 送る＝請求額', f: 'seikyu-app.js', from: 'if (!setHikae || !setOnaji(ima[k], setHikae[k]) || (k in setMachi)) setMachi[k]', to: 'if (true) setMachi[k]' },
  { ate: 'B3 ', na: '触った 組を 送らない', f: 'seikyu-app.js', from: 'if (!setHikae || !setOnaji(ima[k], setHikae[k]) || (k in setMachi)) setMachi[k]', to: 'if (false) setMachi[k]' },
  /* 「待ちに 在る 組も 送る」と「控えを 進める」は 片方だけでは 結果が 同じ＝二重の 守り。両方 外して 赤を 見る */
  { ate: 'B7 ', na: '返事だけ 落ちた 後 元に 戻しても 送る', f: 'seikyu-app.js', from: ' || (k in setMachi)) setMachi[k] = ima[k];\n    });\n    setHikae = ima;', to: ') setMachi[k] = ima[k];\n    });' },
  { ate: 'B8c', na: '失敗したら 待ちを 残す', f: 'seikyu-app.js', from: 'if (!r || !r.ok) { box(\'set-err\', (r && r.ji)', to: 'if (!r || !r.ok) { setMachi = {}; box(\'set-err\', (r && r.ji)' },
  { ate: 'B5 ', na: '成功の 後 待ちを 消す', f: 'seikyu-app.js', from: 'S.orgGyou = \'aru\'; setMachi = {};', to: 'S.orgGyou = \'aru\';' },
  { ate: 'B8a', na: '面を 塞ぐ', f: 'seikyu-app.js', from: '    setFusagu(true);', to: '    setFusagu(false);' },
  { ate: 'B8a', na: '同時に 1本だけ', f: 'seikyu-app.js', from: 'if (setChu) return setChu.p;', to: '' },
  { ate: 'B8a', na: '面を 戻す', f: 'seikyu-app.js', from: 'setChu = null; setFusagu(false);', to: 'setChu = null;' },
  { ate: 'B8c', na: '待ちを 重ねて 描く', f: 'seikyu-app.js', from: 'setPatch(S.org || {}, setMachi)));', to: '{}));' },
  { ate: 'B8c', na: '開き直した 時の 字', f: 'seikyu-app.js', from: 'box(\'set-err\', \'前の保存ができていません。もう一度「保存」を押してください。\');', to: '' },
  { ate: 'B10', na: '在った 会社の「無い」には 書かない', f: 'seikyu-app.js', from: 'else if (S.orgGyou === \'aru\') return { ok: false, reason: \'no-user\' };', to: '' },
  { ate: 'B10', na: '分からない 会社の「無い」には 書かない', f: 'seikyu-app.js', from: 'else if (S.orgGyou === \'fumei\') return', to: 'else if (false) return' },
  { ate: 'B10', na: '読めなかった 印', f: 'seikyu-app.js', from: '!r[0].ok ? \'fumei\' : ', to: '!r[0].ok ? \'nai\' : ' },
  { ate: 'B11', na: '20秒の 訳', f: 'seikyu-app.js', from: 'chu.osoi = true; setShirase();', to: 'chu.osoi = true;' },
  { ate: 'B11', na: '開き直しても 20秒の 訳', f: 'seikyu-app.js', from: 'if (setChu.osoi) box(', to: 'if (false) box(' },
  { ate: 'B12', na: '替わった 名を 出す', f: 'seikyu-app.js', from: 'kawatta.length ? ', to: 'false ? ' },
  { ate: 'B12', na: '返った 値で 描く', f: 'seikyu-app.js', from: '      drawSetKumi();\n      dedRowsShow();', to: '      dedRowsShow();' },
  { ate: 'B12', na: '替わって いない 組は 名を 出さない', f: 'seikyu-app.js', from: '!setOnaji(ima[k[0]], setHikae[k[0]])', to: 'true' },
];
await yaru(SHIKEN, KOWASHI);
