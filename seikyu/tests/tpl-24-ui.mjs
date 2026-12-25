/* tpl-24-ui.mjs — ★紙の様式 24組を 客と 同じ道で 1組ずつ 押して 通す★（TPL24-B・2026-12-25）
 * =============================================================================
 * 設定で 組の 釦を 押す → 保存 → 入力で 1通 → 下書き → 一覧の「確認」→ 開き直す → 発行 → もう1度「確認」→ Excel
 *   列 … 下の HYOU（★手で 書いた 24行★）と 同じ か ／ 額 … 30,000 → 税込 33,000
 * 開きっぱなしの 古い 画面（k- の 名を 知らない）への 備え
 *   控え … k- の 下書きだけ 倉庫の 行に その時の 列が 入り、手元には 残らない ／ 今までの 6つには 足さない
 *   古い 画面が std1 と 名づけた 下書き・発行した 紙が 在っても、次の 1通は 会社の 様式で 出る
 * 使い方: node seikyu/tests/tpl-24-ui.mjs [--bun i/n]      組を n に 割った i 番目（0から）だけ
 *         node seikyu/tests/tpl-24-ui.mjs --self-test       1つずつ 壊して 赤が 出るかを 見る
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { kumiNi } from './fixtures/tpl-kumi-osu.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const require_ = createRequire(pathToFileURL(path.join(ROOT, 'package.json')));
let JSDOM;
try { ({ JSDOM } = require_('jsdom')); }
catch { console.log('★jsdom が要ります（npm install）。飛ばせません（SKIPを緑と呼ばない）。'); process.exit(1); }
const TPL = require_(path.join(ROOT, 'seikyu/lib/seikyu-templates.js'));
const FILE = path.join(ROOT, 'seikyu/index.html');

/* ★正解の 表＝人が 手で 書いた 24行★（id・型・No.・備考・控除・紙の 列）。lib から 作らない */
const HYOU = [
  ['std1', 'hin', 1, 0, 0, '#|項目|数量|単位|単価|金額|消費税'],
  ['std1memo', 'hin', 1, 1, 0, '#|項目|数量|単位|単価|金額|消費税|備考'],
  ['k-hin-1-0-1', 'hin', 1, 0, 1, '#|項目|数量|単位|単価|金額|消費税'],
  ['k-hin-1-1-1', 'hin', 1, 1, 1, '#|項目|数量|単位|単価|金額|消費税|備考'],
  ['k-hin-0-0-0', 'hin', 0, 0, 0, '項目|数量|単位|単価|金額|消費税'],
  ['k-hin-0-1-0', 'hin', 0, 1, 0, '項目|数量|単位|単価|金額|消費税|備考'],
  ['k-hin-0-0-1', 'hin', 0, 0, 1, '項目|数量|単位|単価|金額|消費税'],
  ['k-hin-0-1-1', 'hin', 0, 1, 1, '項目|数量|単位|単価|金額|消費税|備考'],
  ['genbanashi', 'kou', 0, 0, 0, '項目|数量|単位|金額|消費税'],
  ['genba', 'kou', 0, 1, 0, '項目|数量|単位|金額|消費税|備考'],
  ['k-kou-0-0-1', 'kou', 0, 0, 1, '項目|数量|単位|金額|消費税'],
  ['koujomemo', 'kou', 0, 1, 1, '項目|数量|単位|金額|消費税|備考'],
  ['k-kou-1-0-0', 'kou', 1, 0, 0, '#|項目|数量|単位|金額|消費税'],
  ['k-kou-1-1-0', 'kou', 1, 1, 0, '#|項目|数量|単位|金額|消費税|備考'],
  ['k-kou-1-0-1', 'kou', 1, 0, 1, '#|項目|数量|単位|金額|消費税'],
  ['k-kou-1-1-1', 'kou', 1, 1, 1, '#|項目|数量|単位|金額|消費税|備考'],
  ['k-kin-0-0-0', 'kin', 0, 0, 0, '項目|金額'],
  ['k-kin-0-1-0', 'kin', 0, 1, 0, '項目|金額|備考'],
  ['koujo', 'kin', 0, 0, 1, '項目|金額'],
  ['k-kin-0-1-1', 'kin', 0, 1, 1, '項目|金額|備考'],
  ['k-kin-1-0-0', 'kin', 1, 0, 0, '#|項目|金額'],
  ['k-kin-1-1-0', 'kin', 1, 1, 0, '#|項目|金額|備考'],
  ['k-kin-1-0-1', 'kin', 1, 0, 1, '#|項目|金額'],
  ['k-kin-1-1-1', 'kin', 1, 1, 1, '#|項目|金額|備考'],
];
const retsu = (id) => HYOU.find((h) => h[0] === id)[5];
const K = 'k-kin-0-1-0';                       /* 決まりの 試験と 自己診断で 使う 1組（単価を 隠し 備考が 在る） */

let pass = 0, fail = 0, SRC = {};
const ok = (v, m) => { if (!v) throw new Error(m || 'false'); };
const eq = (a, b, m) => { if (a !== b) throw new Error((m ? m + ': ' : '') + 'ほしい ' + b + ' / 出た ' + a); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = (x) => JSON.parse(JSON.stringify(x));
const MADO = [];
const T = async (n, f) => {
  try { await f(); pass++; console.log('  ✓ ' + n); } catch (e) { fail++; console.log('  ✗ ' + n + ' — ' + (e && e.message)); }
  finally { while (MADO.length) { try { MADO.pop().close(); } catch { /* 次へ */ } } }
};

async function boot(tane) {
  tane = tane || {};
  const html = fs.readFileSync(FILE, 'utf8');
  const dom = new JSDOM(html.replace(/<script[\s\S]*?<\/script>/g, ''), {
    runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/seikyu/index.html',
  });
  const win = dom.window, doc = win.document;
  MADO.push(win);
  win.fetch = () => Promise.reject(new Error('no net'));
  win.alert = () => {}; win.confirm = () => true; win.scrollTo = () => {}; win.print = () => {}; win.open = () => null;
  win.URL.createObjectURL = () => 'blob:fake';
  const m = { exports: {} };
  new Function('module', 'exports', fs.readFileSync(path.join(ROOT, 'tests/fake-supa.js'), 'utf8'))(m, m.exports);
  const sb = m.exports.createFakeSupa({
    uid: 'u1',
    tables: {
      pay_org: [{ account_id: 'u1', data: Object.assign({ yago: '合同会社見本', invoiceNo: 'T9000000000009', sealDataUrl: 'data:image/png;base64,iVBORw0KGgo=' }, tane.org || {}), updated_at: '2026-08-01T00:00:00Z' }],
      pay_partners: [{ id: 'pt_a', account_id: 'u1', sort: 0, data: Object.assign({ name: 'A株式会社', keisho: '御中' }, tane.pt || {}), deleted_at: null }],
      pay_invoices: tane.invoices || [], pay_receipts: [],
      pay_companies: [{ account_id: 'u1', data: {}, updated_at: '2026-08-01T00:00:00Z' }],
    },
    pk: { pay_org: 'account_id', pay_companies: 'account_id' },
    unique: { pay_invoices: [['account_id', 'doc_type', 'no']] },
  });
  const DROP = ['supa-config.js', 'auth.js', 'env-badge.js', 'store.js', 'rakunally-login.js'];
  for (const mm of html.matchAll(/<script src="([^"]+)"><\/script>/g)) {
    const s = mm[1].split('?')[0], base = s.split('/').pop();
    if (/^https?:/.test(s) || DROP.includes(base)) continue;
    const p = path.resolve(path.dirname(FILE), s);
    if (!fs.existsSync(p)) continue;
    const el = doc.createElement('script');
    el.textContent = SRC[base] || fs.readFileSync(p, 'utf8');
    doc.body.appendChild(el);
  }
  await sleep(150);
  ok(win.SeikyuApp, 'seikyu-app.js が動いていない');
  await win.SeikyuApp.attach(sb);
  await sleep(150);
  const yomu = async (t) => J((await sb.from(t).select('*')).data);
  return { win, doc, S: win.SeikyuApp._state, A: win.SeikyuApp, $: (id) => doc.getElementById(id),
    rows: () => yomu('pay_invoices'), org: async () => (await yomu('pay_org'))[0].data };
}
const tab = async (r, scr) => { r.doc.querySelector('.bn[data-scr="' + scr + '"]').click(); await sleep(150); };
const hiraku = async (r, id) => { await tab(r, 'scr-list'); r.doc.querySelector('[data-open="' + id + '"]').click(); await sleep(200); };
const utsu = (r, e, v) => { e.value = v; for (const k of ['input', 'change']) e.dispatchEvent(new r.win.Event(k, { bubbles: true })); };

async function settei(r) {
  await tab(r, 'scr-set');
  const b = r.$('s-tpl-box');
  if (b && b.style.display === 'none') { r.$('b-tpl-open').click(); await sleep(80); }
}
async function hozon(r) {
  r.$('b-set-save').click(); await sleep(150);
  ok(/保存しました/.test(r.$('set-ok').textContent), '★設定の 保存が 通らない★ ' + r.$('set-err').textContent);
}
/** 釦の 姿（on と aria-pressed が 揃って いる 物）＝「型|No.|備考|控除」 */
function sugata(r) {
  const on = (s) => [...r.doc.querySelectorAll('#s-tpl ' + s)].filter((b) => b.classList.contains('on') && b.getAttribute('aria-pressed') === 'true');
  const v = (k) => on('[data-tk-sw="' + k + '"]').map((b) => b.getAttribute('data-v')).join('?');
  return [on('[data-tk-kata]').map((b) => b.getAttribute('data-tk-kata')).join('?'), v('no'), v('memo'), v('koujo')].join('|');
}
async function tsukuru(r) {
  await tab(r, 'scr-list');
  r.$('b-new').click(); await sleep(150);
  utsu(r, r.$('e-partner'), 'pt_a'); await sleep(120);
  const setF = (k, v) => {
    const e = r.doc.querySelector('#lines-body tr [data-f="' + k + '"]');
    if (!e || e.readOnly || e.disabled) return false;
    utsu(r, e, v); return true;
  };
  setF('name', '工事代金'); setF('qty', '1'); setF('unit', '式');
  if (!setF('price', '30000')) ok(setF('amount', '30000'), '額を 打つ 所が 無い');
  await sleep(80);
  await r.A._saveDraftForTest(); await sleep(150);
  ok(r.S.cur.id, '★下書きが しまえていない★ ' + r.$('edit-err').textContent);
  return r.S.cur.id;
}
/** 一覧の「確認」で 開いた 紙の 列と 字 */
async function miru(r, id) {
  await tab(r, 'scr-list');
  const b = r.doc.querySelector('[data-look="' + id + '"]');
  ok(b, '★一覧に「確認」が 無い★'); b.click(); await sleep(150);
  const h = String(r.A._paperHtml() || '');
  const head = /<table class="items"><thead><tr>([\s\S]*?)<\/tr><\/thead>/.exec(h);
  ok(head, '★紙に 明細の 表が 無い★');
  return { cols: [...head[1].matchAll(/<th class="c-col[^"]*"[^>]*>([^<]*)<\/th>/g)].map((x) => x[1]).join('|'),
    ji: h.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ') };
}
const gyou = (id, o) => Object.assign({
  id, account_id: 'u1', partner_id: 'pt_a', doc_type: 'invoice', no: 'M-' + id, status: 'draft', issue_ymd: '2026-12-05', due_ymd: null,
  lines: [{ name: '運転代行', qty: '3', unit: '回', price: '10007', amount: '30021', rate: 10, memo: '備考の字' }],
  data: { noMode: 'manual', term: { kind: 'none', n: 0 } }, totals: {}, snapshot: {}, tax_mode: 'exclusive', rounding: 'floor',
  template_id: 'std1', quote_from: '', created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z', deleted_at: null,
}, o || {});
const kaisha = (id) => ({ invoiceTemplate: id, invoiceTemplateAt: '2026-12-01T00:00:00Z', invoiceCols: J(TPL.get(id).cols) });

async function run24(kumi) {
  for (const [id, kata, no, memo, koujo, cols] of kumi) {
    await T(id + '：押す→しまう→確認→開き直す→発行→Excel', async () => {
      const mae = id === 'genba' ? 'std1' : 'genba';
      let r = await boot({ org: kaisha(mae) });
      await settei(r);
      ok(kumiNi(r.doc, TPL, id), '★組の 釦を 押せない★');
      eq(sugata(r), [kata, no, memo, koujo].join('|'), '押した 直後の 釦の 姿');
      await hozon(r);
      eq((await r.org()).invoiceTemplate, id, '倉庫の 会社の 様式');
      eq((await r.org()).invoiceCols.items.join('|'), cols, '倉庫の 会社の 列');
      const iv = await tsukuru(r);
      const k1 = await miru(r, iv);
      eq(k1.cols, cols, '下書きの 紙の 列'); ok(/33,000/.test(k1.ji), '★紙に 33,000 が 無い★');
      let row = (await r.rows()).find((x) => x.id === iv);
      eq(row.template_id, id, '倉庫の 下書きの 様式'); eq(Number(row.totals.grandTotal), 33000, '倉庫の 額');
      if (/^k-/.test(id)) {
        eq(((row.data.cols || {}).items || []).join('|'), cols, '★古い 画面の 為の 控え★'); eq(row.data.colsTpl, id, '控えの 印');
        await r.A._loadList(); await sleep(80);
        ok(!r.S.invoices.some((x) => x.data.colsTpl), '★控えが 手元に 残った★');
      } else ok(!row.data.cols && !row.data.colsTpl, '★今までの 様式に 控えが 付いた★');
      const zoku = [...r.doc.querySelectorAll('[title],[aria-label],[placeholder]')]
        .map((e) => ['title', 'aria-label', 'placeholder'].map((a) => e.getAttribute(a) || '').join(' ')).join(' ');
      ok(!/k-(hin|kou|kin)/.test(mieruJi(r) + zoku + k1.ji), '★画面か 紙に 中の 名（k-…）が 出た★');
      /* 開き直す（倉庫から 読む） */
      r = await boot({ org: await r.org(), invoices: await r.rows() });
      await settei(r);
      eq(sugata(r), [kata, no, memo, koujo].join('|'), '開き直した 時の 釦の 姿');
      eq((await miru(r, iv)).cols, cols, '開き直した 下書きの 列');
      await hiraku(r, iv);
      await r.A._issue(); await sleep(400);
      row = (await r.rows()).find((x) => x.id === iv);
      eq(row.status, 'issued', '発行 ' + r.$('edit-err').textContent); eq(Number(row.totals.grandTotal), 33000, '発行した 額');
      eq(row.snapshot.cols.items.join('|'), cols, '発行の 写しの 列');
      const k2 = await miru(r, iv);
      eq(k2.cols, cols, '発行した 紙の 列'); ok(/33,000/.test(k2.ji), '★発行した 紙に 33,000 が 無い★');
      /* Excel＝同じ 1通の 中身（見出しの 行に 紙の 列が 同じ 順で 在る） */
      let sheet = null;
      r.win.SeikyuOut.excel = (s) => { sheet = s; return Promise.resolve(); };
      r.$('b-xlsx').click(); await sleep(80); r.$('fn-ok').click(); await sleep(150);
      ok(sheet && sheet.aoa, '★Excel が 出ない★ ' + r.$('lv-err').textContent);
      const atama = sheet.aoa.map((x) => (x || []).map((c) => String(c === null || c === undefined ? '' : (c.v !== undefined ? c.v : c))).filter(Boolean).join('|'));
      ok(atama.includes(cols), '★Excel の 見出しが 紙の 列と 違う★ ' + atama.filter((x) => /金額/.test(x)).join(' ／ '));
    });
  }
}
/** 画面に 出る 字（script・style を 除く） */
function mieruJi(r) {
  const b = r.doc.body.cloneNode(true);
  for (const e of b.querySelectorAll('script,style')) e.remove();
  return b.textContent;
}

async function runHoka() {
  await T('控除の 行を 打つ → 控除なしの 組へ 替えても 行と 額は そのまま', async () => {
    const r = await boot({ org: kaisha('k-kou-1-1-1'), invoices: [gyou('v1', { template_id: 'k-kou-1-1-1',
      data: { noMode: 'manual', term: { kind: 'none', n: 0 }, deductions: [{ name: '材料代', amount: '1000' }] } })] });
    await hiraku(r, 'v1');
    await settei(r); ok(kumiNi(r.doc, TPL, 'k-kou-1-1-0'), '押せない'); await hozon(r);
    const k = await miru(r, 'v1');
    eq(k.cols, retsu('k-kou-1-1-0'), '列'); ok(/材料代/.test(k.ji), '★打った 控除の 行が 消えた★');
    /* 30,021＋消費税 3,002−控除 1,000＝32,023（手で 計算） */
    ok(/32,023/.test(k.ji), '★紙の 額が 32,023 で ない★');
  });
  await T('手直しの 在る 列 → ほかの 23組を 続けて 押す →「前の列に戻す」で 帰る', async () => {
    const o = kaisha('genba'); o.invoiceCols = { items: ['項目', '備考', '金額'] };
    const r = await boot({ org: o });
    await settei(r);
    for (const [id] of HYOU) if (id !== 'genba') ok(kumiNi(r.doc, TPL, id), id + ' を 押せない');
    const u = r.$('b-col-undo');
    ok(u.style.display !== 'none', '★「前の列に戻す」が 消えた★'); u.click(); await sleep(80); await hozon(r);
    eq((await r.org()).invoiceTemplate, 'genba', '様式'); eq((await r.org()).invoiceCols.items.join('|'), '項目|備考|金額', '列');
  });
  await T('古い 画面で 直して 名だけ std1 に なった 下書き → 控えの 名へ 戻る', async () => {
    const r = await boot({ org: kaisha('genba'), invoices: [gyou('v1', { data: { noMode: 'manual', cols: J(TPL.get(K).cols), colsTpl: K } })] });
    eq((await miru(r, 'v1')).cols, retsu(K), '列');
  });
  for (const furui of ['std1', 'genba']) {
    await T('古い 画面が ' + furui + ' で 発行した 紙が 在っても 次の 1通は 会社の 様式', async () => {
      const deta = gyou('v0', { status: 'issued', template_id: furui, issued_at: '2026-12-24T00:00:00Z',
        snapshot: { templateId: furui, cols: J(TPL.get(furui).cols) }, totals: { grandTotal: 33023 } });
      const r = await boot({ org: kaisha(K), invoices: [deta, gyou('v1', { template_id: K })] });
      const id = await tsukuru(r);
      eq((await r.rows()).find((x) => x.id === id).template_id, K, '新しい 1通の 様式');
      eq((await miru(r, id)).cols, retsu(K), '新しい 1通の 列');
      await hiraku(r, 'v1');
      eq(r.S.cur.template_id, K, '在る 下書きを 開いた 時の 様式');
      eq((await miru(r, 'v0')).cols, retsu(furui), '★出した 紙の 列は 出した 時の まま★');
    });
  }
  /* 会社が k- を 選んだのは 12-01。古い 画面が しまう 1通は 名 std1・控え 無し */
  for (const [na, at, pt, ato] of [
    ['選んだ 後に しまった 1通 → 会社の 様式', '2026-12-02T00:00:00Z', null, K],
    ['選ぶ 前に しまった 1通 → std1 の まま', '2026-11-30T00:00:00Z', null, 'std1'],
    ['相手に 自分の 様式（std1）が 在る 1通 → std1 の まま', '2026-12-02T00:00:00Z', { paper: { template: 'std1' } }, 'std1'],
  ]) {
    await T('古い 画面で 作った 下書き（std1・控え 無し）：' + na, async () => {
      const r = await boot({ org: kaisha(K), pt, invoices: [gyou('v1', { updated_at: at })] });
      await tab(r, 'scr-list');
      eq(r.S.invoices[0].template_id, ato, '一覧の 行の 様式');
      if (ato === K) eq((await miru(r, 'v1')).cols, retsu(K), '列');
    });
  }
  await T('古い 画面で 設定を「保存」＝名だけ std1 → 控えの 名へ 戻る／人が std1 を 選んだ（時刻が 新しい）なら 戻さない', async () => {
    const a = await boot({ org: kaisha('genba'), invoices: [] });
    await settei(a); ok(kumiNi(a.doc, TPL, K), '押せない'); await sleep(120); await hozon(a);
    const o = a.S.org;
    eq(o.invoiceTemplate, K, '選んだ 様式');
    eq(JSON.stringify(o.invoiceTemplateK), JSON.stringify({ id: K, at: o.invoiceTemplateAt }), '★控えが 無い★');
    const b = await boot({ org: Object.assign(J(o), { invoiceTemplate: 'std1' }), invoices: [] });
    eq(b.S.org.invoiceTemplate, K, '古い 画面の 保存の 後');
    const c = await boot({ org: Object.assign(J(o), { invoiceTemplate: 'std1', invoiceTemplateAt: '2027-01-05T00:00:00Z' }), invoices: [] });
    eq(c.S.org.invoiceTemplate, 'std1', '人が 選んだ std1');
  });
  await T('設定の 大きい 紙も 小さい 見本と 同じ 明細3行・控除は 控除ありの 組だけ', async () => {
    /* 30,000＋1,200×5＋2,000＝38,000 → 税込 41,800 ／ 弁当代 7,310 を 引いて 34,490（手で 計算した 数） */
    for (const [id, koujo] of [['std1', false], ['koujo', true], ['k-kin-0-1-1', true], ['k-kin-0-1-0', false]]) {
      const r = await boot({ org: kaisha(id), invoices: [] });
      await settei(r); await sleep(150);
      const h = String(r.$('set-paper').srcdoc || '').replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]*>/g, ' ');
      for (const na of ['作業費', '材料費', '交通費']) ok(h.includes('（見本）' + na), id + ' に ' + na + ' が 無い');
      ok(h.includes('41,800'), id + ' の 税込が 41,800 で ない');
      eq(h.includes('（見本）弁当代'), koujo, id + ' の 控除の 行');
      eq(h.includes('34,490'), koujo, id + ' の 控除後 34,490');
      r.win.close();
    }
  });
  await T('会社の 様式が 今までの 6つの 時は 前回の 紙の 当て方を 変えない', async () => {
    const deta = gyou('v0', { status: 'issued', template_id: 'genba', issued_at: '2026-12-24T00:00:00Z',
      snapshot: { templateId: 'genba', cols: J(TPL.get('genba').cols) } });
    const r = await boot({ org: kaisha('koujo'), invoices: [deta] });
    eq((await miru(r, await tsukuru(r))).cols, retsu('genba'), '列');
  });
}

if (!process.argv.includes('--self-test')) {
  const bunA = process.argv.indexOf('--bun');
  const [bi, bn] = (bunA > 0 ? String(process.argv[bunA + 1]) : '0/1').split('/').map(Number);
  if (!(bn > 0 && bi >= 0 && bi < bn)) { console.log('★--bun は i/n（0から）★'); process.exit(2); }
  const kumi = HYOU.filter((_, i) => i % bn === bi);
  console.log('24組の うち ' + kumi.length + '組' + (bi === 0 ? '＋ほかの 決まり' : ''));
  await run24(kumi);
  if (bi === 0) await runHoka();
  console.log('\nKEKKA ' + JSON.stringify({ passed: pass, failed: fail, mimiso: 0 }));
  process.exit(fail ? 1 : 0);
}

/* ★わざと 壊して 赤に なるか★ */
const yomu = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const APP = yomu('seikyu/js/seikyu-app.js'), STORE = yomu('seikyu/js/seikyu-store.js');
const ZENKAI = 'if (kaishaEranda && (!erandaAt || /^k-/.test(org0.invoiceTemplate))) return null;';
const KOWASU = [
  ['k- の 組を 選べない 姿に 戻す', 'seikyu-app.js', APP, 'var nid = TPL.kumiId(tkKumi);', "var nid = TPL.kumiId(tkKumi); if (/^k-/.test(nid)) nid = 'std1';", '24'],
  ['控えを しまわない', 'seikyu-store.js', STORE, 'row.data = retsuHikae(row, cols);', '', '24'],
  ['控えを 手元で 外さない', 'seikyu-store.js', STORE, 'return (r.data || []).map(hikaeHazusu);', 'return r.data || [];', '24'],
  ['手直しの 列の 控えを 押すたびに 空にする', 'seikyu-app.js', APP, 'if (chigau) colsUndo = { tpl: mae.template, cols: maeCols };', 'colsUndo = chigau ? { tpl: mae.template, cols: maeCols } : null;', 'hoka'],
  ['会社が k- でも 前回の 紙を 当てる', 'seikyu-app.js', APP, ZENKAI, 'if (kaishaEranda && !erandaAt) return null;', 'hoka'],
  ['古い 画面で 作った std1 を 会社の 様式に しない', 'seikyu-app.js', APP, 'v.template_id = o.invoiceTemplate;', '', 'hoka'],
  ['選ぶ 前の 下書きまで 会社の 様式に する', 'seikyu-app.js', APP, " || !(Date.parse(v.updated_at || '') > at)", '', 'hoka'],
  ['相手の 様式を 見ずに 会社の 様式に する', 'seikyu-app.js', APP, 'if (SCOPE && SCOPE.partnerPaper(partnerById(v.partner_id)).template) return;', '', 'hoka'],
  ['会社の 様式の 控えを しまわない', 'seikyu-app.js', APP, 'if (/^k-/.test(yoshiki.invoiceTemplate)) yoshiki.invoiceTemplateK', 'if (false) yoshiki.invoiceTemplateK', 'hoka'],
  ['人が 選んだ std1 まで k- に 戻す', 'seikyu-app.js', APP, " || k.at !== d.invoiceTemplateAt", '', 'hoka'],
  ['大きい 紙の 見本に 控除を 渡さない', 'seikyu-app.js', APP, 'mihonNaka(ex.theme, todayYmd(), ex.templateId)', 'mihonNaka(null, todayYmd(), ex.templateId)', 'hoka'],
  ['いつも 前回の 紙を 当てない', 'seikyu-app.js', APP, ZENKAI, 'if (kaishaEranda) return null;', 'hoka'],
];
let nige = 0, kazu = 0;
const hakaru = async (na, f) => {
  const mae = fail;
  console.log('\n[わざと 壊した：' + na + ']');
  await f(); kazu++;
  if (fail - mae < 1) { nige++; console.log('  ✗ ★空振り★ ' + na); }
};
for (const [na, file, moto, mark, kae, dore] of KOWASU) {
  if (moto.split(mark).length !== 2) { console.log('★壊す 場所が 1つに 決まらない＝この 自己診断は 古い★ ' + na); process.exit(2); }
  SRC = { [file]: moto.replace(mark, () => kae) };
  await hakaru(na, () => (dore === '24' ? run24(HYOU.filter((h) => h[0] === K)) : runHoka()));
}
/* 正解の 表が 効いて いるか＝表の 側を 1つ 違えたら 赤に なる */
SRC = {};
await hakaru('紙の 列が 表と 1つ 違う', () => run24([HYOU.find((h) => h[0] === K).map((x, i) => (i === 5 ? '#|' + x : x))]));
console.log('\n' + (nige ? '✗ ★空振り ' + nige + '通り★' : '✓ 壊し方 ' + kazu + '通りで 全部 赤に なった'));
console.log('KEKKA ' + JSON.stringify({ passed: kazu - nige, failed: nige, mimiso: 0 }));
process.exit(nige ? 1 : 0);
