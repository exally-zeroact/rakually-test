/* kouza-utsushi.mjs — ★取引先ごとに 選んだ 振込口座を 発行の 控えにも 残す★（2026-12-24 件KOUZA）
 *  前は 控えに 選びが 入らず、下書きの 紙は A だけ・発行した 後の 紙は 会社の 口座が 全部（ABC）載った。
 *  本物の 画面の 釦（「発行する」／「印刷 / 送る」）から 起こす。★期待値は 手書き★（会社の 口座＝A・B・C）
 *   node seikyu/tests/kouza-utsushi.mjs              … 今の 作りで 全部 緑
 *   node seikyu/tests/kouza-utsushi.mjs --self-test  … 直しを 1つずつ 外すと 赤に なるか */
import { boot, nemuru, eq, ok, yaru } from './fixtures/nyukin-souko.mjs';

const A = '見本銀行　東支店　普通　1234567　カ）ミホン', B = '見本銀行　西支店　普通　2345678　カ）ミホン', C = '見本信用金庫　南支店　普通　3456789　カ）ミホン';
const DORE = [['A', '1234567'], ['B', '2345678'], ['C', '3456789']];
const kouza = (h) => (h ? DORE.filter((x) => h.includes(x[1])).map((x) => x[0]).join('') : '★紙が 無い★');

/** @param erabi 取引先の 設定（paper.banks）。undefined＝設定が 無い */
async function junbi(kw, erabi) {
  const t = await boot(kw, (sb) => {
    Object.assign(sb.T.pay_org[0].data, { addr: '県市', bank: [A, B, C].join('\n') });
    if (erabi !== undefined) sb.T.pay_partners[0].data.paper = { banks: erabi };
    sb.T.pay_invoices = [{ id: 'dr', account_id: 'u1', doc_type: 'invoice', status: 'draft', no: '202612-012', partner_id: 'pB', issue_ymd: '2026-12-20', due_ymd: '',
      tax_mode: 'exclusive', rounding: 'floor', lines: [{ name: 'x', qty: '1', unit: '式', price: '10000', rate: 10 }],
      totals: { grandTotal: 11000, taxTotal: 1000 }, snapshot: {}, template_id: 'std1', deleted_at: null, data: { noMode: 'manual', term: { kind: 'none', n: 0 } } }];
  });
  t.kura = () => t.sb.T.pay_invoices.find((r) => r.id === 'dr');
  t.mado = async () => { t.A._go('scr-list'); await nemuru(10); t.q('[data-look="dr"]').click(); await nemuru(40); ok(t.A._lookOpenedForTest(), '前提：窓'); return t.$('lv').srcdoc; };
  t.watasu = async () => {
    let kami = null; t.win.SeikyuPdf.build = (h) => { kami = h; return Promise.resolve(new Uint8Array(3)); };
    t.win.SeikyuOut.pdfOpen = () => Promise.resolve({ how: 'open' });
    t.$('b-pdfopen').click(); await nemuru(80); return kami;
  };
  /** jidou＝「印刷 / 送る」で 自動の 発行／そうで なければ 入力の「発行する」 */
  t.hakkou = async (jidou) => {
    let okutta = null;
    if (jidou) { await t.mado(); okutta = await t.watasu(); }
    else {
      const b = [...t.doc.querySelectorAll('#list-body button')].find((x) => /修正/.test(x.textContent)); b.click(); await nemuru(50);
      eq(t.St.cur.id, 'dr', '前提：開いた 1通'); ok(!t.$('b-issue').disabled, '前提：発行の 釦（' + t.$('b-issue').textContent + '）'); t.$('b-issue').click(); await nemuru(80);
    }
    eq(t.kura().status, 'issued', '前提：発行'); return okutta;
  };
  /** 取引先の 設定を 後から 変える */
  t.aiteWo = (banks) => { t.sb.T.pay_partners[0].data.paper = { banks }; t.St.partners[0].data.paper = { banks }; };
  return t;
}

const SHIKEN = [
  ['1 A だけ 選んだ 相手 → 下書き・送った 紙・発行した 後の 紙（手でも 自動でも）・出し直した 紙が 全部 A', async (kw) => {
    for (const jidou of [false, true]) {
      const na = jidou ? '（自動）' : '（手）', t = await junbi(kw, [A]);
      eq(kouza(await t.mado()), 'A', '前提：下書き' + na);
      const o = await t.hakkou(jidou); if (jidou) eq(kouza(o), 'A', '★送った 紙★');
      eq(kouza(await t.mado()), 'A', '★発行した 後の 紙' + na + '★'); eq(kouza(await t.watasu()), 'A', '★発行した 後に 出した 紙' + na + '★');
    }
  }],
  ['2 発行の 後に 相手の 選びを B に・会社の 一覧から A を 消す → 出した 紙は A の まま', async (kw) => {
    const t = await junbi(kw, [A]); const erabi = t.St.partners[0].data.paper.banks; await t.hakkou(false);
    erabi[0] = B; t.aiteWo([B]); eq(kouza(await t.mado()), 'A', '★相手を 変えた 後★');
    t.St.org.bank = [B, C].join('\n'); eq(kouza(await t.mado()), 'A', '★会社から 消した 後★');
  }],
  ['3 選びが 無い・空・読めない 相手 → 控えに 欄を 作らない・紙は ABC', async (kw) => {
    for (const e of [undefined, [], 'A']) for (const jidou of [false, true]) {
      const t = await junbi(kw, e); await t.hakkou(jidou); const p = t.kura().snapshot.partner;
      eq(p.name, 'B社', '前提：控え'); eq('banks' in p, false, '★控えに 欄が 出来た★' + JSON.stringify(e)); eq(kouza(await t.mado()), 'ABC', '★紙★' + JSON.stringify(e));
    }
  }],
  ['4 前に 発行した 物（控えに 選びが 無い）→ 今の 設定を 当てず ABC の まま', async (kw) => {
    const t = await junbi(kw, undefined); await t.hakkou(false); t.aiteWo([A]); eq(kouza(await t.mado()), 'ABC', '★前の 紙が 変わった★');
  }],
];

const f = 'seikyu-doc.js', E = '{ banks: pd.paper.banks.slice() }';
const KOWASHI = [
  { ate: '1', na: '選びを 残す', f, from: '}, erabi),', to: '}),' },
  { ate: '2', na: '写して 残す（同じ 物を 指さない）', f, from: E, to: '{ banks: pd.paper.banks }' },
  { ate: '3', na: '空なら 欄を 作らない', f, from: ' && pd.paper.banks.length ?', to: ' ?' },
  { ate: '3', na: '配列で なければ 欄を 作らない', f, from: ' && Array.isArray(pd.paper.banks)', to: ' && pd.paper.banks' },
];
await yaru(SHIKEN, KOWASHI);
