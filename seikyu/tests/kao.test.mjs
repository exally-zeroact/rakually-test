/* kao.test.mjs — 紙の 描き方の 印（snapshot.kao）
 *   ・もう 発行した紙（印なし）は 前の 描き方のまま（札「御」／備考の 左の 余白は 税だけ／合計行に 余白なし）
 *   ・これから 作る紙は 新しい 描き方（どの様式も「ご請求金額」／税・金額の 右に 余白・合計行も 揃う）
 *   ・発行の 本物の 道を 通すと 写しに 印が 入り、開き直しても 新しい 描き方
 *   ・額は どちらも 同じ
 * 使い方：node seikyu/tests/kao.test.mjs ［--self-test＝壊して 赤に なるか］ */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
const ME = fileURLToPath(import.meta.url), ROOT = path.join(path.dirname(ME), '..', '..');
const rq = createRequire(path.join(ROOT, 'package.json'));
/* 壊し＝読んだ 字を 置き換えて 走らせる（元の ファイルは 触らない） */
const KOWASU = {
  kakanai: ['seikyu/js/seikyu-app.js', 'snap.kao = 2;', ''],
  yomanai: ['seikyu/js/seikyu-app.js', '{ kyuKao: true }', '{}'],
  goukei: ['seikyu/lib/seikyu-paper.js', "(TH.kyuKao ? '' : gapR(spec, c))", "''"],
  fuda: ['seikyu/lib/seikyu-paper.js', "TH.kyuKao ? (TH.grandGo || 'ご') : 'ご'", "TH.grandGo || 'ご'"],
  kingaku: ['seikyu/lib/seikyu-paper.js', "(TH.kyuKao || r !== 'amount')", 'true'],
  excel: ['seikyu/lib/seikyu-aoa.js', "(o.theme && o.theme.kyuKao ? '御' : 'ご') + '請求", "'御請求"],
};
if (process.argv.includes('--self-test')) {
  let aka = 0;
  /* 互いに 関わらない＝3本ずつ 並べる */
  const nokori = Object.keys(KOWASU);
  const hitotsu = (k) => new Promise((res) => {
    const c = spawn(process.execPath, [ME], { env: Object.assign({}, process.env, { KAO_KOWASU: k }) });
    let o = ''; c.stdout.on('data', (x) => { o += x; }); c.stderr.on('data', (x) => { o += x; });
    c.on('close', (st) => {
      const ok = st === 1 && /  ✗ /.test(o) && /kao 赤[1-9]/.test(o);
      if (!ok) aka++;
      console.log((ok ? '  ✓ 赤になった：' : '  ✗ 緑のまま／台本の落ち：') + k + (ok ? '' : '\n' + o.slice(-600)));
      res();
    });
  });
  await Promise.all([0, 1, 2].map(async () => { while (nokori.length) await hitotsu(nokori.shift()); }));
  process.exit(aka ? 1 : 0);
}
const kw = KOWASU[process.env.KAO_KOWASU];
const yomu = (p) => {
  const s = fs.readFileSync(path.join(ROOT, p), 'utf8');
  if (!kw || kw[0] !== p) return s;
  if (s.split(kw[1]).length !== 2) throw new Error('壊せていない：' + kw[1]);
  return s.replace(kw[1], kw[2]);
};
const TAX = rq('./seikyu/lib/seikyu-tax.js'), TPL = rq('./seikyu/lib/seikyu-templates.js');
let NG = 0;
const T = (n, c, x) => { if (!c) NG++; console.log((c ? '  ✓ ' : '  ✗ ') + n + (c ? '' : ' — ' + JSON.stringify(x === undefined ? '' : x).slice(0, 300))); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ── 本物の 画面を 立てる（倉庫だけ 偽物） ── */
const { JSDOM } = rq('jsdom');
const html = fs.readFileSync(path.join(ROOT, 'seikyu/index.html'), 'utf8');
async function boot(rows, tpl) {
  const dom = new JSDOM(html.replace(/<script[\s\S]*?<\/script>/g, ''), { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/seikyu/index.html' });
  const w = dom.window, d = w.document;
  Object.assign(w, { fetch: () => Promise.reject(new Error('x')), alert() {}, confirm: () => true, scrollTo() {}, print() {}, open: () => null });
  w.URL.createObjectURL = () => 'blob:x';
  const tables = {
    pay_org: [{ account_id: 'u1', data: { yago: '合同会社見本', addr: '県市', invoiceNo: 'T9000000000009', invoiceTemplate: tpl, invoiceTemplateAt: '2026-08-01T00:00:00Z', invoiceCols: TPL.get(tpl).cols }, updated_at: '2026-08-01T00:00:00Z' }],
    pay_partners: [{ id: 'pt_a', account_id: 'u1', sort: 0, data: { name: 'A株式会社', keisho: '御中' }, deleted_at: null }],
    pay_invoices: JSON.parse(JSON.stringify(rows)), pay_receipts: [], pay_companies: [{ account_id: 'u1', data: {}, updated_at: '2026-08-01T00:00:00Z' }],
  };
  const sb = rq('./tests/fake-supa.js').createFakeSupa({ uid: 'u1', tables, pk: { pay_org: 'account_id', pay_companies: 'account_id' }, unique: { pay_invoices: [['account_id', 'doc_type', 'no']] } });
  for (const m of html.matchAll(/<script src="([^"]+)"><\/script>/g)) {
    const s = m[1].split('?')[0], b = s.split('/').pop();
    if (/^https?:/.test(s) || ['supa-config.js', 'auth.js', 'env-badge.js', 'store.js', 'rakunally-login.js'].includes(b)) continue;
    const p = path.posix.normalize('seikyu/' + s);
    if (!fs.existsSync(path.join(ROOT, p))) continue;
    const el = d.createElement('script'); el.textContent = yomu(p); d.body.appendChild(el);
  }
  await sleep(150); await w.SeikyuApp.attach(sb); await sleep(200);
  return { w, d, A: w.SeikyuApp, rows: async () => JSON.parse(JSON.stringify((await sb.from('pay_invoices').select('*')).data)) };
}
const click = async (r, q, ms) => { const e = r.d.querySelector(q); if (!e) throw new Error('無い ' + q); e.click(); await sleep(ms || 250); };
const LINES = [{ name: '運転代行', qty: '3', unit: '回', price: '10007', amount: '30021', rate: 10, memo: '備考の字' }];
const row = (id, o) => Object.assign({ id, account_id: 'u1', partner_id: 'pt_a', doc_type: 'invoice', no: id, status: 'draft', issue_ymd: '2026-12-05', due_ymd: null, lines: LINES, data: { subject: '', noMode: 'manual', term: { kind: 'none', n: 0 } }, totals: {}, snapshot: {}, tax_mode: 'exclusive', rounding: 'floor', template_id: 'koujomemo', quote_from: '', created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z', deleted_at: null }, o || {});
const kami = async (r, id) => {
  await click(r, '.bn[data-scr="scr-list"]');
  await click(r, '[data-look="' + id + '"]', 300);
  return String((r.d.getElementById('lv') || {}).srcdoc || '').replace(/<style[\s\S]*?<\/style>/g, '');
};
const miru = (h) => ({
  fuda: (h.replace(/<[^>]+>/g, '').match(/[ご御]請求金額/) || [''])[0],
  goukei: /<tfoot>[\s\S]*?c-gap-r[\s\S]*?<\/tfoot>/.test(h), yen: /33,023/.test(h),
});
const ATARASHII = { fuda: 'ご請求金額', goukei: true, yen: true }, MAE = { fuda: '御請求金額', goukei: false, yen: true };
const onaji = (n, h, s) => { const g = miru(h); T(n, JSON.stringify(g) === JSON.stringify(s), { 正解: s, 実際: g }); };

let r = await boot([row('v1')], 'koujomemo');
onaji('下書きは 新しい 描き方', await kami(r, 'v1'), ATARASHII);
await click(r, '.bn[data-scr="scr-list"]'); await click(r, '[data-open="v1"]', 300);
await r.A._issue(); await sleep(600);
const v = (await r.rows()).find((x) => x.id === 'v1');
T('発行の 道を 通すと 写しに 印が 入る', v.status === 'issued' && v.snapshot.kao === 2, { s: v.status, k: v.snapshot.kao });
r.w.close();
/* 開き直し：印あり／同じ紙の 印だけ 無い物（直す前に 発行した紙）／取り消した紙 */
const mae = JSON.parse(JSON.stringify(v)); mae.id = 'v2'; mae.no = 'v2'; delete mae.snapshot.kao;
r = await boot([v, mae], 'koujomemo');
onaji('印ありの 発行済みは 開き直しても 新しい 描き方', await kami(r, 'v1'), ATARASHII);
onaji('★印の 無い 発行済みは 前の 描き方のまま★', await kami(r, 'v2'), MAE);
r.w.close();

/* ── 紙と Excel の 部品 ── */
const load = (p, req) => { const m = { exports: {} }; new Function('module', 'exports', 'require', yomu(p))(m, m.exports, req); return m.exports; };
const reqOf = (p) => { const q = createRequire(path.join(ROOT, p)); return (n) => (/seikyu-paper(\.js)?$/.test(n) ? PAPER : q(n)); };
const PAPER = load('seikyu/lib/seikyu-paper.js', createRequire(path.join(ROOT, 'seikyu/lib/seikyu-paper.js')));
const AOA = load('seikyu/lib/seikyu-aoa.js', reqOf('seikyu/lib/seikyu-aoa.js'));
const lines = [{ name: '品A', qty: '1', unit: '式', price: '30000', amount: 30000, rate: 10, memo: 'メモ' }, { name: '品B', amount: 1000, rate: 8, memo: '' }];
const tax = TAX.compute({ lines, taxMode: 'exclusive', rounding: 'floor' });
const kin = { items: ['項目', '金額', '備考'], widths: {}, aligns: {} };
const KUMI = ['std1', 'elegant', 'koujo', 'std1memo', 'genba', 'koujomemo'].map((id) => [id, TPL.get(id).cols, TPL.get(id).theme]).concat([['型3備考', kin, TPL.get('std1').theme]]);
/* 新しい 紙から 札と 余白の class だけ 戻すと 前の 紙と 1字も 違わない＝他は 何も 変わっていない */
const naosu = (h) => h.replace(/<style[\s\S]*?<\/style>/g, '').replace(/ c-gap-r/g, '').replace(/(<th class="c-col" style="width:)[\d.]+%/g, '$1%').replace(/ご(請求|見積)金額/g, '御$1金額');
for (const doc of ['invoice', 'quote', 'delivery']) {
  const warui = [], fuda = [];
  for (const [id, cols, th] of KUMI) for (const n of [1, 45]) {
    const L = n === 1 ? lines : Array.from({ length: n }, () => lines[0]);
    const o = (theme) => ({ inv: { doc_type: doc, no: 'X-1', issue_ymd: '2026-12-25', tax_mode: 'exclusive', template_id: id, lines: L, data: {} }, tax: n === 1 ? tax : TAX.compute({ lines: L, taxMode: 'exclusive', rounding: 'floor' }), cols, theme, partner: { name: 'A', keisho: '御中' }, org: { yago: '見本', invoiceNo: 'T9000000000009' } });
    const a = PAPER.build(o(th)).html, b = PAPER.build(o(Object.assign({}, th, { kyuKao: true }))).html;
    if (naosu(a) !== naosu(b)) warui.push(id + n);
    /* 列の 幅は 両端の 余白（KAMI-HASHI）で 動く＝合計は 100% の まま・1列の 動きは 2列ぶん（3.6mm）まで。前の 紙は 3mm の 決めを 持たない */
    const hb = (h) => [...h.matchAll(/<th class="c-col[^"]*" style="width:([\d.]+)%/g)].map((m) => Number(m[1])), wa = hb(a), wb = hb(b);
    if (!wa.length || wa.length !== wb.length || wa.some((v, i) => Math.abs(v - wb[i]) > 1.9) || Math.abs(wa.reduce((x, y) => x + y, 0) - wb.reduce((x, y) => x + y, 0)) > .01) warui.push('幅 ' + id + n);
    if (!/\.sheet \.items tr>:last-child:last-child\{padding-right:3mm;\}/.test(a) || /padding-right:3mm/.test(b)) warui.push('端 ' + id + n);
    if (/御(請求|見積)金額/.test(a)) fuda.push(id + n);
    const xa = JSON.stringify(AOA.build(o(th)).aoa), xb = JSON.stringify(AOA.build(o(Object.assign({}, th, { kyuKao: true }))).aoa);
    if (naosu(xa) !== naosu(xb)) warui.push('Excel ' + id + n);
    if (/御(請求|見積)金額/.test(xa) || (doc !== 'delivery' && !/御(請求|見積)金額/.test(xb))) fuda.push('Excel ' + id + n);
  }
  T(doc + '：新・前の 違いは 札と 余白だけ（7組×1行・45行・Excel も）', !warui.length, warui);
  T(doc + '：新しい 紙と Excel に「御」の 札が 0（前の Excel は「御」）', !fuda.length, fuda);
}
{
  const hako = (th, cols) => PAPER.build({ inv: { doc_type: 'invoice', no: 'X', issue_ymd: '2026-12-25', tax_mode: 'exclusive', template_id: 'std1', lines, data: {} }, tax, cols, theme: th, partner: { name: 'A' }, org: {} }).html.replace(/<style[\s\S]*?<\/style>/g, '');
  const kazu = (h) => (h.match(/c-gap-r/g) || []).length, th = TPL.get('std1').theme;
  T('型3＋備考：金額の 右に 余白（見出し・行・合計）・前は 0', kazu(hako(th, kin)) >= 4 && kazu(hako(Object.assign({}, th, { kyuKao: true }), kin)) === 0);
}
console.log('kao 赤' + NG); process.exit(NG ? 1 : 0);
