/* kami-mon.mjs — ★紙を 作る 間・帯の 間に 発行／取り消しが 済んだら、その 紙は 渡さない★（2026-12-25 件KAMIMON）
 *  前は「印刷 / 送る」の PDF を 作る 間に「発行する」を 押すと、番号が 012→013 に 進み、012 の 紙が 客へ 行って 台帳は 013 に なった。
 *  本物の 画面・本物の file-out.js（共有・窓・保存を 数える）に 返事を 遅らせる 偽の 倉庫。★期待値は 手書き★：10,000＋税＝11,000
 *   node seikyu/tests/kami-mon.mjs              … 今の 作りで 全部 緑
 *   node seikyu/tests/kami-mon.mjs --self-test  … 直しを 1つずつ 外すと 赤に なるか */
import { boot, nemuru, eq, ok, yaru } from './fixtures/nyukin-souko.mjs';

const KAKU = 'pay_invoices/upsert';
const MACHI = '発行の 返事を 待って いるので、紙は 出して いません。返事の 後で もう一度 押してください。';
const KAWATTA = 'この 紙を 作る 間に 請求書が 発行 または 取り消しに なったので、紙は 出して いません。もう一度 押してください。';
const MAE = 'この PDF を 作った 後に 請求書が 変わったので 送って いません。閉じて もう一度「印刷 / 送る」を 押してください。';
const DUP = { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint "uq_pay_invoices_no"' } };
const DR = (o) => Object.assign({ id: 'dr', account_id: 'u1', doc_type: 'invoice', status: 'draft', no: '202612-012', partner_id: 'pB', issue_ymd: '2026-12-20', due_ymd: '',
  tax_mode: 'exclusive', rounding: 'floor', lines: [{ name: 'x', qty: '1', unit: '式', price: '10000', rate: 10 }],
  totals: { grandTotal: 11000, taxTotal: 1000 }, snapshot: {}, template_id: 'std1', deleted_at: null, data: { noMode: 'manual', term: { kind: 'none', n: 0 } } }, o);

/** 画面を 起こす。o.phone＝iPhone（共有）・o.kotowaru＝1回目の 共有を 断る（帯が 出る）・o.gyou＝倉庫の 1通 */
async function junbi(kw, o) {
  o = o || {};
  const t = await boot(kw, (sb) => { sb.T.pay_org[0].data.addr = '県市'; sb.T.pay_partners.push({ id: 'pC', account_id: 'u1', sort: 1, data: { name: 'C社', honor: '御中' }, deleted_at: null });
    sb.T.pay_invoices = [DR(o.gyou), DR({ id: 'hoka', no: '202612-090' })]; if (o.kura) o.kura(sb); });
  const W = t.win; t.deta = []; t.kami = []; t.machi = [];
  W.URL.createObjectURL = () => 'blob:x'; W.URL.revokeObjectURL = () => {};
  W.open = () => { t.deta.push('窓'); return {}; };
  W.HTMLAnchorElement.prototype.click = function () { if (this.download) t.deta.push('保存'); };
  if (o.phone) {
    const D = (k, v) => Object.defineProperty(W.navigator, k, { value: v, configurable: true }); let kai = 0;
    D('userAgent', 'iPhone'); D('canShare', () => true);
    D('share', () => { if (o.kotowaru && kai++ === 0) return Promise.reject(Object.assign(new Error('x'), { name: 'NotAllowedError' })); t.deta.push('共有'); return Promise.resolve(); });
    W.matchMedia = () => ({ matches: true, addEventListener() {}, addListener() {} });
  }
  W.SeikyuPdf.build = (h) => { t.kami.push(h); return new Promise((r) => t.machi.push(() => r(new Uint8Array(3)))); };
  t.kura = (id) => t.sb.T.pay_invoices.find((r) => r.id === (id || 'dr'));
  t.obi = () => (t.$('shirase-obi').classList.contains('open') ? t.$('shirase-obi-t').textContent : '');
  t.fuda = () => t.$('fo-share');
  t.dekita = async () => { ok(t.machi.length, '前提：紙が 始まって いない（' + t.$('edit-err').textContent + '）'); t.machi.shift()(); await nemuru(60); };
  t.naosu = async () => { t.A._go('scr-list'); await nemuru(20);
    const c = t.q('[data-look="dr"]').closest('.iv-card'); [...c.querySelectorAll('button')].find((b) => /修正/.test(b.textContent)).click(); await nemuru(40); eq(t.St.cur.id, 'dr', '前提：開いた 1通'); };
  t.kakunin = async () => { t.St.fil = 'all'; t.A._go('scr-list'); t.A._renderListForTest(); await nemuru(20); t.q('[data-look="dr"]').click(); await nemuru(40); ok(t.A._lookOpenedForTest(), '前提：確認の 窓'); };
  t.na = async () => { ok(t.$('fn-ov').classList.contains('open'), '前提：名前の 窓'); t.$('fn-ok').click(); await nemuru(30); };
  /** 紙の 釦を 押す（名前の 窓は そのまま 進む） */
  t.osu = async (id) => { t.$(id).click(); await nemuru(30); if (t.$('fn-ov').classList.contains('open')) await t.na(); };
  /** 発行を 押す。susumu＝番号が 013 に 進む。返り＝倉庫の 返事を 放す 手 */
  t.hakkou = async (susumu) => { const b = t.$('b-issue'); ok(!b.disabled, '前提：発行の 釦（' + b.textContent + '）');
    if (susumu) t.sb.tsugi.push({ kagi: KAKU, fn: () => DUP }); const h = t.sb.tomeru(KAKU); b.click(); await nemuru(30); ok(t.St.hakkoChu, '前提：発行の 返事待ち（' + t.$('edit-err').textContent + '）'); return async () => { h(); await nemuru(60); }; };
  t.dame = (ji, doko) => { eq(t.deta.join(), '', '★渡した★' + doko); eq(t.obi(), ji, '★上の 帯★' + doko); eq(t.fuda(), null, '★送る 帯★' + doko);
    eq(t.St.invoices.filter((v) => v.sent_at || (v.data && v.data.okutta)).length, 0, '★送った 印★' + doko); ok(!/作っています/.test(t.$('edit-ok').textContent), '★「作っています」が 残った★' + doko); };
  /** もう一度 押すと 台帳と 同じ 番号の 紙が 渡る */
  t.mouichido = async (id, no) => { t.kami.length = 0; await t.osu(id); eq(t.obi(), '', '★次に 押しても 帯が 残る★'); await t.dekita(); eq(t.deta.length, 1, '★もう一度 押して 渡る 回数★');
    ok(t.kami[0].includes(no) && t.kami[0].includes('11,000'), '★紙の 番号・額★'); eq(t.kura().no, no, '★台帳の 番号★'); };
  t.jisha = () => { t.St.org = Object.assign({}, t.St.org, { bookXlsx: 'AAAA', bookPlan: {}, bookName: 'x.xlsx' });
    W.SeikyuBook.inspect = () => ({ ok: true }); W.SeikyuBook.guessLineCols = () => null;
    W.SeikyuBook.fill = (b, p, v) => { t.kami.push(v.no + ' ' + Number(v.grandTotal).toLocaleString('en-US')); return new Promise((r) => t.machi.push(() => r({ ok: true, bytes: new Uint8Array(3), wrote: [], skipped: [] }))); }; };
  return t;
}
const NO = (s) => (s ? '202612-013' : '202612-012');

const SHIKEN = [
  ['1 PDF を 作る 間に 発行（番号が 進む）→ 紙が 先／返事が 先 どちらも 渡さない → もう一度で 013 の 紙', async (kw) => {
    for (const phone of [false, true]) for (const kamiSaki of [true, false]) {
      const d = '（' + (phone ? 'iPhone' : 'PC') + '・' + (kamiSaki ? '紙が 先' : '返事が 先') + '）', t = await junbi(kw, { phone }); await t.naosu();
      await t.osu('b-e-okuru'); const h = await t.hakkou(true);
      if (kamiSaki) { await t.dekita(); t.dame(MACHI, d); await h(); } else { await h(); await t.dekita(); t.dame(KAWATTA, d); }
      eq(t.kura().status, 'issued', '前提：発行' + d); eq(t.kura().no, '202612-013', '前提：進んだ 番号' + d); await t.mouichido('b-e-okuru', '202612-013');
    }
  }],
  ['2 送る 帯を 残して 発行 → 帯が 消える／別の 1通・領収書の 帯は 消えない', async (kw) => {
    const t = await junbi(kw, { phone: true, kotowaru: true }); await t.naosu(); await t.osu('b-e-okuru'); await t.dekita(); ok(t.fuda(), '前提：帯が 出た');
    const h = await t.hakkou(true); eq(t.fuda(), null, '★古い 紙の 帯が 残った★'); await h(); eq(t.deta.length, 0, '★渡した★');
    for (const kami of [{ id: 'hoka' }, undefined]) { const u = await junbi(kw, { phone: true }); await u.naosu(); const x = u.doc.createElement('div'); x.id = 'fo-share'; x._kami = kami; u.doc.body.appendChild(x);
      const g = await u.hakkou(false); eq(u.fuda(), x, '★関係の 無い 帯を 消した★'); await g(); }
  }],
  ['2b 見るだけの 紙の 帯を 残し、一覧の 読み直しで 発行済みに → 帯を 押しても 渡さない・訳は 帯の 中', async (kw) => {
    const t = await junbi(kw, { phone: true, kotowaru: true }); await t.naosu(); await t.osu('b-delivery'); await t.dekita(); ok(t.$('fo-share-go'), '前提：帯が 出た');
    Object.assign(t.kura(), { status: 'issued', no: '202612-013' }); await t.A._loadList(); await nemuru(40);
    t.$('fo-share-go').click(); await nemuru(40); eq(t.deta.length, 0, '★古い 紙を 渡した★'); ok(t.fuda().textContent.includes(KAWATTA), '★帯の 訳★：' + t.fuda().textContent); eq(t.$('fo-share-go'), null, '★送る 釦が 残った★');
  }],
  ['3 納品書・自社 Excel を 作る 間に 発行 → 渡さない → もう一度で 台帳と 同じ 番号・額', async (kw) => {
    for (const id of ['b-delivery', 'b-xlsx']) for (const saki of [true, false]) for (const s of [false, true]) {
      const d = '（' + id + '・' + (saki ? '紙が 先' : '返事が 先') + '・' + NO(s) + '）', t = await junbi(kw); if (id === 'b-xlsx') t.jisha(); await t.naosu(); await t.osu(id);
      const h = await t.hakkou(s); if (saki) { await t.dekita(); t.dame(MACHI, d); await h(); } else { await h(); await t.dekita(); t.dame(KAWATTA, d); }
      await t.mouichido(id, NO(s));
    }
  }],
  ['3a 返事待ちの 間に 紙の 釦を 押す → 作り始めない・帯で 言う（印刷/送る・納品書・Excel）', async (kw) => {
    for (const id of ['b-e-okuru', 'b-delivery', 'b-xlsx']) { const t = await junbi(kw); await t.naosu(); const h = await t.hakkou(false);
      t.$(id).disabled = false; await t.osu(id); eq(t.machi.length, 0, '★作り始めた★' + id); t.dame(MACHI, id); await h(); }
  }],
  ['3b まだ 一覧に 無い 新しい 1通の 納品書を 作る 間に 発行 → 渡さない', async (kw) => {
    const t = await junbi(kw); t.A._new(); await nemuru(30); const c = t.St.cur; c.partner_id = 'pB'; c.data.noMode = 'manual'; c.no = '202612-050'; c.lines = DR().lines; t.A._fillEdit(); t.A._go('scr-edit'); await nemuru(30);
    ok(!c.id, '前提：id が 無い'); await t.osu('b-delivery'); const h = await t.hakkou(false); await h(); eq(c.status, 'issued', '前提：発行'); await t.dekita(); t.dame(KAWATTA, '');
  }],
  ['3c 作る 間に 発行が 断られた・字／番号／取引先を 直した → 見るだけの 紙は 今まで通り 渡る', async (kw) => {
    const te = { kotowari: async (t) => { t.sb.tsugi.push({ kagi: KAKU, fn: () => ({ data: null, error: { code: '', message: 'Failed to fetch' } }) }); t.$('b-issue').click(); await nemuru(60); eq(t.St.cur.status, 'draft', '前提：断られた'); },
      ji: async (t) => { t.St.cur.lines[0].name = 'y'; t.A._fillEdit(); }, bangou: async (t) => { t.St.cur.no = '202612-077'; t.A._fillEdit(); }, aite: async (t) => { t.St.cur.partner_id = 'pC'; t.St.cur.no = '202612-078'; t.A._fillEdit(); } };
    for (const k of Object.keys(te)) for (const id of ['b-delivery', 'b-xlsx']) { const t = await junbi(kw); if (id === 'b-xlsx') t.jisha(); await t.naosu(); await t.osu(id); await te[k](t); await nemuru(20); await t.dekita();
      eq(t.deta.length, 1, '★渡らない★' + k + id); eq(t.obi(), '', '★帯★' + k + id); }
  }],
  ['3d 確認の 窓の 紙を 作る 間に、一覧の 読み直しで 発行済みに → 渡さない・窓を 閉じても 字が 残る', async (kw) => {
    const t = await junbi(kw); await t.kakunin(); await t.osu('b-delivery'); Object.assign(t.kura(), { status: 'issued', no: '202612-013' });
    await t.A._loadList(); await nemuru(40); await t.dekita(); t.dame(KAWATTA, ''); t.$('b-lv-back').click(); await nemuru(20); eq(t.obi(), KAWATTA, '★窓を 閉じたら 消えた★');
  }],
  ['3e 発行済みの 紙を 作る 間に 取り消し → 渡さない', async (kw) => {
    const t = await junbi(kw, { gyou: { status: 'issued' } }); await t.kakunin(); await t.osu('b-pdfopen'); Object.assign(t.kura(), { status: 'void' }); await t.A._loadList(); await nemuru(40); await t.dekita(); t.dame(KAWATTA, '');
  }],
  ['3f 自動の 発行の 紙＝作る 間に 中身が 変わる → 渡さず 発行もしない', async (kw) => {
    const t = await junbi(kw); await t.naosu(); await t.osu('b-e-okuru'); t.St.cur.lines[0].price = '20000'; await t.dekita(); t.dame(MAE, ''); eq(t.kura().status, 'draft', '★発行した★');
  }],
  ['3g 断った 後に 1字 打つ・一覧へ 移る・読み直す → 字が 残る →［閉じる］で 消える', async (kw) => {
    const t = await junbi(kw); await t.naosu(); await t.osu('b-delivery'); const h = await t.hakkou(false); await h(); await t.dekita(); eq(t.obi(), KAWATTA, '前提：断った');
    const e = t.$('e-subject'); e.value = 'あ'; e.dispatchEvent(new t.win.Event('input', { bubbles: true })); t.A._fillEdit(); await nemuru(20); eq(t.obi(), KAWATTA, '★打ったら 消えた★');
    t.A._go('scr-list'); await t.A._loadList(); await nemuru(40); eq(t.obi(), KAWATTA, '★一覧で 消えた★'); t.$('b-shirase-tojiru').click(); eq(t.obi(), '', '★閉じない★');
  }],
  ['4 何も 起きない 時は 今まで通り＝自動の 発行（PC・共有・帯）・納品書・発行済み・取り消し・Excel が 1回ずつ 渡る', async (kw) => {
    let t = await junbi(kw); await t.naosu(); await t.osu('b-e-okuru'); await t.dekita(); eq(t.deta.join(), '窓', '★PC★'); eq(t.kura().status, 'issued', '★自動の 発行★');
    t = await junbi(kw, { phone: true }); await t.naosu(); await t.osu('b-e-okuru'); await t.dekita(); eq(t.deta.join(), '共有', '★共有★'); eq(t.kura().status, 'issued', '★自動の 発行（共有）★');
    t = await junbi(kw, { phone: true, kotowaru: true }); await t.naosu(); await t.osu('b-e-okuru'); await t.dekita(); eq(t.kura().status, 'draft', '★帯の 前に 発行★'); t.$('fo-share-go').click(); await nemuru(80); eq(t.deta.join(), '共有', '★帯★'); eq(t.kura().status, 'issued', '★自動の 発行（帯）★');
    for (const [st, id] of [['draft', 'b-delivery'], ['issued', 'b-pdfopen'], ['issued', 'b-delivery'], ['void', 'b-pdfopen'], ['issued', 'b-xlsx']]) {
      t = await junbi(kw, { gyou: { status: st } }); if (id === 'b-xlsx') t.jisha(); await t.kakunin(); await t.osu(id); await t.dekita(); eq(t.deta.length, 1, '★' + st + id + '★'); eq(t.obi(), '', '★帯★' + st + id); eq(t.kura().status, st, '★状態★'); }
  }],
  ['5 別の 1通の 返事待ちは 止めない', async (kw) => {
    const t = await junbi(kw); await t.naosu(); t.St.hakkoChu = t.St.invoices.find((v) => v.id === 'hoka'); t.St.hakkoNo = '202612-090'; await t.osu('b-delivery'); await t.dekita(); eq(t.deta.length, 1, '★止めた★'); eq(t.obi(), '', '★帯★');
  }],
];

const f = 'seikyu-app.js';
const KOWASHI = [
  { ate: '1 ', na: '② 渡す 直前の 門', f, from: "var dame = mon ? mon() : '';\n      if (dame) { box(okId", to: "var dame = '';\n      if (dame) { box(okId" },
  { ate: '1 ', na: 'あ 返事待ち', f, from: 'if (hakkoMachi(o.held)) return KAMI_MACHI;', to: '' },
  { ate: '1 ', na: '「作っています」を 消す', f, from: "if (dame) { box(okId, ''); shiraseObi(dame); return; }", to: 'if (dame) { shiraseObi(dame); return; }' },
  { ate: '2 ', na: '発行で 帯を 消す', f, from: 'tabi.parentNode.removeChild(tabi);', to: '' },
  { ate: '2 ', na: 'その 1通の 帯だけ', f, from: 'if (tabi && tabi._kami && hakkoMachi(tabi._kami))', to: 'if (tabi)' },
  { ate: '2b', na: '③ 見るだけの 帯の 門', f: 'seikyu-out.js', from: '{ text: text, mae: mae });\n  }\n  /* ★領収書', to: '{ text: text });\n  }\n  /* ★領収書' },
  { ate: '3 ', na: '自社 Excel の 門', f, from: "var dame = mon ? mon() : '';\n      if (dame) { var ek", to: "var dame = '';\n      if (dame) { var ek" },
  { ate: '3a', na: '① PDF を 押した 時', f, from: 'if (kamiOsuMae(S.cur)) return;\n    var pi = paperInput();\n    if (!pi) { box(', to: 'var pi = paperInput();\n    if (!pi) { box(' },
  { ate: '3a', na: '① Excel を 押した 時', f, from: 'if (kamiOsuMae(S.cur)) return;\n    var pi = paperInput(); if (!pi) return;', to: 'var pi = paperInput(); if (!pi) return;' },
  { ate: '3b', na: 'い その 1通の 状態', f, from: 'if (DOC.statusOf(o.held) !== o.jotai) return KAMI_KAWATTA;', to: '' },
  { ate: '3d', na: 'う 一覧の 行の 状態', f, from: 'if (o.gyo && ima && ima !== o.gyo) return KAMI_KAWATTA;', to: '' },
  { ate: '3f', na: 'え 自動の 発行の 中身', f, from: "|| (mae ? mae() : '')", to: '' },
  { ate: '3g', na: '描き直しで 消さない', f, from: '  function fillEdit() {', to: "  function fillEdit() { shiraseObi('');" },
];
await yaru(SHIKEN, KOWASHI);
