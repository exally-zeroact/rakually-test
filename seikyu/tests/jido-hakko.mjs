/* jido-hakko.mjs — ★「印刷 / 送る」の 自動の 発行は、送った 紙と 同じ 中身の 時だけ★（2026-12-22 件7）
 *  前は 紙を 作って いる 間に 入金が 読めると、紙は 66,000・台帳は 36,000 で 発行済みに なった
 *  （比べる 関数が 同じ 名前の 別の 関数に 上書きされ、いつも null 同士を 比べて いた）。
 *  本物の seikyu-app.js・seikyu-store.js に 作り物の 倉庫。★期待値は 手書き★：前回 55,000・今回 11,000・入金 30,000
 *    → 紙は どれも 66,000。紙が 同じ まま なら 66,000 で 発行・違えば 発行しない
 *   node seikyu/tests/jido-hakko.mjs              … 今の 作りで 全部 緑
 *   node seikyu/tests/jido-hakko.mjs --self-test  … 直しを 1つずつ 外すと 赤に なるか */
import fs from 'node:fs';
import { boot, RC, nemuru, eq, ok, yaru } from './fixtures/nyukin-souko.mjs';

const KAWATTA = /紙を 出した 後に 中身が 変わったので 発行していません/;
const SHITAGAKI = () => ({ id: 'dr', doc_type: 'invoice', status: 'draft', no: '202612-012', partner_id: 'pB', issue_ymd: '2026-12-20', due_ymd: '',
  tax_mode: 'exclusive', rounding: 'floor', lines: [{ name: 'x', qty: '1', unit: '式', price: '10000', rate: 10 }],
  totals: { grandTotal: 11000, taxTotal: 1000 }, snapshot: {}, template_id: 'std1', deleted_at: null, data: { noMode: 'manual', term: { kind: 'none', n: 0 } } });

/** 下書きを 開いて「印刷 / 送る」を 押し、PDF が 出来る 前で 止める。iriguchi＝'ichiran'（一覧の 確認）／'nyuryoku'（入力で 開いて いる 1通の 確認） */
async function junbi(kw, o) {
  o = o || {};
  const t = await boot(kw, (sb) => { sb.T.pay_org[0].data.invoiceCarry = true; sb.T.pay_org[0].data.addr = '県市'; sb.T.pay_invoices.push(SHITAGAKI()); if (o.mae) o.mae(sb); });
  t.okutta = [];
  t.St.store.invoices.issue = (row) => { const c = row.snapshot.carry; t.okutta.push([c && c.grandTotal, row.lines[0].price]); return Promise.resolve({ ok: false, reason: '試験で 止めた' }); };
  let hanasu = null;
  t.win.SeikyuPdf.build = (h) => { t.kami = h; return new Promise((r) => { hanasu = () => r(new Uint8Array(3)); }); };
  /* honobi＝本物の 帯（file-out.js・iPhone で 1回目の 共有を 断られた 形） */
  t.kyouyuu = 0; t.watashita = 0;
  if (o.honobi) {
    const D = (k, v) => Object.defineProperty(t.win.navigator, k, { value: v, configurable: true }); let kai = 0;
    D('userAgent', 'iPhone'); D('canShare', () => true);
    D('share', () => { if (kai++ === 0) return Promise.reject(Object.assign(new Error('x'), { name: 'NotAllowedError' })); t.kyouyuu++; return Promise.resolve(); });
    t.win.matchMedia = () => ({ matches: true, addEventListener() {}, addListener() {} });
  } else t.win.SeikyuOut.pdfOpen = (b, n, ji, tabi) => { t.watashita++; t.tabi = tabi; return Promise.resolve(o.obi ? { how: 'need-tap' } : { how: 'open' }); };
  const osu = async (ji) => { for (const b of [...t.doc.querySelectorAll('#list-body button')].filter((x) => ji.test(x.textContent))) {
    b.click(); await nemuru(60); if (t.St.cur && t.St.cur.id === 'dr') return; if (t.$('lv-ov').classList.contains('open')) { t.$('b-lv-back').click(); await nemuru(30); } } ok(false, '前提：下書きが 開かない'); };
  if (o.iriguchi === 'nyuryoku') { await osu(/修正/); t.A._go('scr-list'); await nemuru(60); }
  if (o.mae2) await o.mae2(t);
  await osu(/確認/); await nemuru(60);
  eq(t.St.cur === t.St.gamen, o.iriguchi === 'nyuryoku', '前提：入力で 開いて いる 1通か');
  t.$('b-pdfopen').click(); await nemuru(40);
  if (!hanasu) { const b = t.$('b-fn-ok') || [...t.doc.querySelectorAll('button')].find((x) => /^b-fn|fn-/.test(x.id) && !/戻|やめ|閉/.test(x.textContent)); if (b) b.click(); await nemuru(40); }
  ok(hanasu, '前提：紙が 始まらない');
  eq((/66,000/.test(t.kami) && !/36,000/.test(t.kami)), true, '前提：紙は 66,000');
  t.dekita = async () => { hanasu(); await nemuru(80); };
  t.osu = osu;
  t.obi = () => t.$('fo-share');
  t.obiOsu = async () => { ok(t.$('fo-share-go'), '前提：帯の 釦が 無い'); t.$('fo-share-go').click(); await nemuru(80); };
  t.okuranai = () => { eq(t.kyouyuu, 0, '★古い 紙を 送った★'); ok(t.obi() && /請求書が 変わったので 送って いません/.test(t.obi().textContent), '★帯の 訳★'); eq(!!t.$('fo-share-go'), false, '送る 釦が 残る'); };
  t.shirase = () => ['edit-err', 'lv-err', 'list-err'].map((i) => (t.$(i) && t.$(i).style.display !== 'none' ? t.$(i).textContent : '')).join('');
  t.hakkou = () => { eq(JSON.stringify(t.okutta), '[[66000,10000]]', '★発行に 送った 物★（' + t.shirase() + '）'); };
  t.tomaru = () => { eq(JSON.stringify(t.okutta), '[]', '★止まって いない★'); ok(KAWATTA.test(t.shirase()), '★訳★：' + t.shirase()); };
  /* ★2026-12-25 件KAMIMON★ 紙が 出来た 時に もう 中身が 違う＝渡しも しない（前は 渡してから 発行だけ 止めた）。訳は 上の 帯 */
  t.watasanai = () => { eq(JSON.stringify(t.okutta), '[]', '★発行した★'); eq(t.watashita, 0, '★古い 紙を 渡した★'); ok(t.$('shirase-obi').classList.contains('open') && /請求書が 変わったので 送って いません/.test(t.$('shirase-obi-t').textContent), '★上の 帯の 訳★：' + t.$('shirase-obi-t').textContent); };
  return t;
}
const nyukin = async (t) => { t.sb.T.pay_receipts.push(RC('r9', 30000)); await t.A._loadList(); await nemuru(40); };
/** 項目の 順だけを 逆に した 写し（倉庫の 読み直しで 起きる） */
const gyaku = (x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).reverse().map((k) => [k, gyaku(x[k])])) : x);
const IRO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

const SHIKEN = [
  ['1 何も 変わらない → 66,000 で 発行（一覧から・入力から）', async (kw) => {
    for (const iriguchi of ['ichiran', 'nyuryoku']) { const t = await junbi(kw, { iriguchi }); await t.dekita(); t.hakkou(); }
  }],
  ['2 紙を 作る 間に 入金 30,000 が 読める → 渡さない・発行しない・訳が 出る（一覧から・入力から）', async (kw) => {
    for (const iriguchi of ['ichiran', 'nyuryoku']) { const t = await junbi(kw, { iriguchi }); await nyukin(t); await t.dekita(); t.watasanai(); }
  }],
  ['3 帯で 待つ 間（need-tap）に 入金が 読める → 送れた 後も 発行しない／読めない ままなら 発行', async (kw) => {
    let t = await junbi(kw, { obi: true }); await t.dekita(); eq(t.okutta.length, 0, '前提：まだ 送って いない'); await nyukin(t); t.tabi(); await nemuru(60); t.tomaru();
    t = await junbi(kw, { obi: true }); await t.dekita(); t.tabi(); await nemuru(60); t.hakkou();
  }],
  ['4 会社・相手の 読み直しで 項目の 順だけ 変わる・一覧の 読み直し → 発行する', async (kw) => {
    const t = await junbi(kw); const mae = JSON.stringify(t.St.org);
    t.St.org = gyaku(t.St.org); t.St.partners = t.St.partners.map(gyaku); ok(JSON.stringify(t.St.org) !== mae, '前提：順が 変わって いない');
    await t.A._loadList(); await nemuru(40); await t.dekita(); t.hakkou();
  }],
  ['5 自動の しまい（空の 件名が 無し→空）・生きた紙の 描き直し → 発行する', async (kw) => {
    const t = await junbi(kw, { iriguchi: 'nyuryoku', mae2: (x) => { delete x.St.cur.data.subject; } });
    Object.defineProperty(t.doc, 'visibilityState', { value: 'hidden', configurable: true });
    t.win.dispatchEvent(new t.win.Event('visibilitychange')); await nemuru(600);
    await t.dekita(); t.hakkou();
  }],
  ['6 角印の 保存が 紙を 作る 間に 終わる → 同じ 紙＝発行する／別の 印に 変わる → 発行しない', async (kw) => {
    let t = await junbi(kw, { mae2: async (x) => { x.A._pickSealUrl(IRO); await nemuru(20); } });
    ok(t.kami.includes(IRO), '前提：保存前の 印が 紙に 出て いない');
    await t.A._saveSealForTest(); await nemuru(40); eq(t.St.org.sealDataUrl, IRO, '前提：保存'); await t.dekita(); t.hakkou();
    t = await junbi(kw); t.St.org = Object.assign({}, t.St.org, { sealDataUrl: IRO }); await t.dekita(); t.watasanai();
  }],
  ['7 明細・相手の 名前・会社の 住所が 変わる → 発行しない', async (kw) => {
    let t = await junbi(kw); t.St.cur.lines[0].price = '20000'; await t.dekita(); t.watasanai();
    t = await junbi(kw); t.St.partners[0].data.name = 'B商事'; await t.dekita(); t.watasanai();
    t = await junbi(kw); t.St.org.addr = '別の県'; await t.dekita(); t.watasanai();
  }],
  ['8 明細が 崩れて 紙が 組めない → 発行しない', async (kw) => {
    const t = await junbi(kw); t.St.cur.lines[0].price = 'あ'; await t.dekita(); t.watasanai();
  }],
  ['9 別の 1通に 替わった → 作る 間なら 渡さない／帯で 待つ 間なら 発行しない・訳は「開いている 1通が 変わった」', async (kw) => {
    let t = await junbi(kw); t.$('b-lv-back').click(); await nemuru(40); await t.dekita(); t.watasanai();
    t = await junbi(kw, { obi: true }); await t.dekita(); t.$('b-lv-back').click(); await nemuru(40); t.tabi(); await nemuru(60);
    eq(JSON.stringify(t.okutta), '[]', '★止まって いない★'); ok(/開いている 1通が 変わった/.test(t.shirase()), '★訳★：' + t.shirase());
  }],
  ['11 帯を 残した まま 手で 発行 → 帯が 消えて 古い 紙を 送れない・「発行していません」と 言わない（入金あり・なし × 一覧・入力）', async (kw) => {
    for (const iriguchi of ['ichiran', 'nyuryoku']) for (const ari of [true, false]) {
      const t = await junbi(kw, { honobi: true, iriguchi }); await t.dekita(); ok(t.obi(), '前提：帯が 出ない');
      t.St.store.invoices.issue = async (row) => { t.okutta.push(row.snapshot.carry.grandTotal); Object.assign(t.sb.T.pay_invoices.find((x) => x.id === 'dr'), JSON.parse(JSON.stringify(row)), { status: 'issued' }); return { ok: true, id: 'dr', no: row.no, bumped: 0 }; };
      t.$('b-lv-back').click(); await nemuru(30); if (ari) await nyukin(t);
      await t.osu(/修正/); t.$('b-issue').click(); await nemuru(80);
      eq(t.okutta.join(), ari ? '36000' : '66000', '前提：手で 発行した 額');
      eq(t.obi(), null, '★古い 紙の 帯が 残った★'); eq(t.kyouyuu, 0, '★古い 紙を 送った★'); eq(t.okutta.length, 1, '発行の 回数');
      ok(!/発行していません/.test(t.shirase()), '★嘘の 訳★：' + t.shirase());
    }
  }],
  ['12 帯で 待つ 間に 入金が 読める → 送らない・発行しない／変わらない → 1回 送れて 66,000 で 発行', async (kw) => {
    let t = await junbi(kw, { honobi: true }); await t.dekita(); await nyukin(t); await t.obiOsu(); t.okuranai(); eq(t.okutta.length, 0, '発行の 回数');
    t = await junbi(kw, { honobi: true }); await t.dekita(); await t.obiOsu(); eq(t.kyouyuu, 1, '送れた 回数'); eq(!!t.obi(), false, '帯が 残る'); t.hakkou();
  }],
  ['10 seikyu/js・seikyu/lib に、同じ 囲いの 同じ 名前の 関数が 2つ 無い（後の 物が 黙って 上書きする）', async (kw) => {
    const aka = [];
    for (const d of ['../js/', '../lib/']) for (const n of fs.readdirSync(new URL(d, import.meta.url)).filter((x) => x.endsWith('.js'))) {
      let ji = fs.readFileSync(new URL(d + n, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
      (kw || []).filter((k) => n === k.f).forEach((k) => { ji = ji.replace(k.from, () => k.to); });
      const mita = {};
      for (const m of ji.matchAll(/^ {0,2}(?:async )?function ([\w$]+)/gm)) { if (mita[m[1]]) aka.push(n + ' ' + m[1]); mita[m[1]] = true; }
    }
    eq(aka.join('・'), '', '★同じ 名前★');
  }],
];

const f = 'seikyu-app.js';
const KURABE = 'if (S.cur === held && (!katami || kamiKata(held) !== katami)) {';
const MAE = "if (S.cur === held && DOC.statusOf(held) === 'draft' && katami && kamiKata(held) === katami) return '';";
const KOWASHI = [
  { ate: '2', na: '渡す 前の 比べ', f, from: "|| (mae ? mae() : '')", to: '' },
  { ate: '3', na: '発行の 前の 比べ', f, from: KURABE, to: 'if (false) {' },
  { ate: '1 ', na: '同じ 時は 通す', f, from: KURABE, to: 'if (S.cur === held) {' },
  { ate: '4', na: '元の 値を 並べて 比べる（前の 形）', f, from: 'kami, String(v.no', to: 'JSON.stringify(orgPartnerOf(v)), String(v.no' },
  { ate: '5', na: '同じ 時は 通す', f, from: KURABE, to: 'if (S.cur === held) {' },
  { ate: '8', na: '紙が 組めない 時は 違うと 見る', f, from: MAE, to: "if (S.cur === held && (!kamiKata(held) || kamiKata(held) === katami)) return '';" },
  { ate: '6', na: '角印の「保存前」の 印を 比べる（前の 形）', f, from: 'kami, String(v.no', to: 'kami, sealPending ? 1 : 0, String(v.no' },
  { ate: '7', na: '紙を 比べる', f, from: 'kami, String(v.no', to: 'String(v.no' },
  { ate: '9', na: '作る 間に 替わった', f, from: MAE, to: "if (S.cur !== held || (DOC.statusOf(held) === 'draft' && katami && kamiKata(held) === katami)) return '';" },
  { ate: '9', na: '替わった 時の 訳', f, from: 'if (S.cur === held && (', to: 'if ((' },
  { ate: '11', na: '手の 発行で 帯を 消す', f, from: 'tabi.parentNode.removeChild(tabi);', to: '' },
  { ate: '12', na: '帯の 前の 比べ', f, from: MAE, to: "if (true) return '';" },
  { ate: '12', na: '帯へ 渡す', f: 'seikyu-out.js', from: 'onShared: onShared, mae: mae }', to: 'onShared: onShared }' },
  { ate: '12', na: '帯で 止める', f: 'file-out.js', from: 'if (dame) {', to: 'if (false) {' },
  { ate: '12', na: '同じ 時は 送る', f, from: MAE, to: '' },
  { ate: '10', na: '名前を 戻す', f, from: 'function kamiKata(v) {', to: 'function jidoKata(v) {' },
];

await yaru(SHIKEN, KOWASHI);
