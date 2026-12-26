/* _hakaru-kami-hashi.mjs — 紙の表の両端の余白（KAMI-HASHI）を 前と後で 突き合わせる
 * 使い方: node scripts/_hakaru-kami-hashi.mjs <前の作業木> <出し先フォルダ>
 * 24通り×場面×（1カラム・2カラム）で 字・枚数・折れ・はみ出し・両端の余白を 数える。 */
import path from 'node:path'; import fs from 'node:fs'; import { createRequire } from 'node:module'; import { fileURLToPath } from 'node:url';
import { borrow, launch as pwLaunch } from './_borrow-playwright.mjs';
const ATO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), MAE = path.resolve(process.argv[2]), OUT = process.argv[3];
fs.mkdirSync(OUT, { recursive: true });
const lib = (root) => { const r = createRequire(path.join(root, 'package.json')); const q = (n) => r(path.join(root, 'seikyu/lib/' + n + '.js')); return { PAPER: q('seikyu-paper'), TPL: q('seikyu-templates'), COLS: q('seikyu-cols'), TAX: q('seikyu-tax') }; };
const A = lib(MAE), B = lib(ATO);
const G = (n, s) => Array.from({ length: n }, (_, i) => s[i % s.length]).join('');
const L = (name, price, x) => Object.assign({ name, qty: '1', unit: '式', price: String(price), rate: 10, memo: '現場A' }, x || {});
const BA = {
  mihon: [L('（見本）作業費', 30000), L('（見本）材料費', 1200, { qty: '5', unit: '個' }), L('（見本）交通費', 2000)],
  nagai: Array.from({ length: 12 }, (_, i) => L(G(8 + i * 4, '室外機の分解洗浄と部品交換作業一式'), 12000 + i, { memo: G(2 + i, '今治市現場第二') })),
  eiji: [L('AirConditioner overhaul and filter replacement ABC-12345', 18000), L('LED-BULB-60W-E26-WARMWHITE-0001', 980, { qty: '120', unit: 'pcs' })],
  ookii: [L('大型工事', 987654321), L('追加工事', 123456789, { qty: '12.5' }), L('値引き', -9876543)],
  zeiritsu: [L('弁当', 98000, { rate: 8 }), L('作業', 1234567), L('印紙', 60000, { rate: 0 })],
  gyou45: Array.from({ length: 45 }, (_, i) => L('作業費' + (i + 1), 10000 + i)),
};
const KU = []; for (const k of A.TPL.kataList()) for (const no of [true, false]) for (const memo of [true, false]) for (const koujo of [true, false]) KU.push({ kata: k.k, no, memo, koujo });
const tsukuru = (m, c, ln, layout, kyu) => {
  const t = m.TPL.kumiTemplate(c), tx = m.TAX.compute({ lines: ln, taxMode: 'exclusive', rounding: 'floor' });
  const dl = c.koujo ? [{ name: '弁当代', amount: 7310 }, { name: G(24, '安全協力会費と駐車場代'), amount: 1234567 }] : [];
  return m.PAPER.build({ inv: { no: '202612-001', issue_ymd: '2026-12-26', kind: 'invoice', lines: ln, totals: { grandTotal: tx.grandTotal }, data: { deductions: dl } },
    tax: tx, partner: { name: process.env.NAGA ? '型見空例ホールディングス東日本株式会社' : '型見空例株式会社', honor: '御中', dept: '建設事業本部 設備管理部 第二課' }, layout,
    org: { yago: process.env.NAGA ? '合同会社見本エンジニアリングサービス東日本' : '合同会社見本', addr: process.env.NAGA ? '東京都架空区見本台一丁目二番三号 見本中央ビルディング 1204号室' : '東京都架空区見本台1-2-3', tel: '090-0000-0000', invoiceNo: 'T1234567890123', bank: '（見本）銀行 ◯◯支店 普通 1234567' },
    template: t, templateId: t.id || '', theme: kyu ? Object.assign({}, t.theme, { kyuKao: true }) : t.theme, cols: m.COLS.normalizeSpec(t.cols), deduct: dl.reduce((s, x) => s + x.amount, 0), deductLines: dl });
};
const b = await pwLaunch('hakaru-kami-hashi', await borrow('chromium'), undefined, 'chromium');
const pg = await b.newPage({ viewport: { width: 900, height: 1300 }, deviceScaleFactor: 2 });
const miru = async (html) => { await pg.setContent(html); return pg.evaluate(() => {
  const mm = 96 / 25.4, R = { ji: document.body.innerText.replace(/\s+/g, ' '), ore: [], hami: [], hashi: {} };
  const gyo = (e) => { const r = document.createRange(); r.selectNodeContents(e); return new Set([...r.getClientRects()].filter((q) => q.width > 1).map((q) => Math.round(q.top / 4))).size; };
  document.querySelectorAll('.sheet').forEach((s, i) => { const q = s.getBoundingClientRect(); let m = 0; s.querySelectorAll('td,th,div,span').forEach((e) => { if (e.textContent.trim()) m = Math.max(m, e.getBoundingClientRect().bottom); }); if (m > q.bottom + 1) R.hami.push('枚' + (i + 1) + ' 下へ ' + Math.round(m - q.bottom)); });
  for (const t of ['items', 'ded', 'sums', 'bsum', 'rates']) document.querySelectorAll('.' + t).forEach((T) => { const w = T.getBoundingClientRect();
    T.querySelectorAll('tr').forEach((tr) => { const c = [...tr.children]; c.forEach((e, k) => {
      if (!e.textContent.trim() || getComputedStyle(e).color === 'rgba(0, 0, 0, 0)') return;
      R.ore.push(t + ':' + e.textContent.trim().slice(0, 12) + '=' + gyo(e));
      const r = document.createRange(); r.selectNodeContents(e); const z = r.getBoundingClientRect(), x = e.getBoundingClientRect();
      if (z.left < x.left - .5 || z.right > x.right + .5) R.hami.push(t + ' 枠の外 ' + e.textContent.trim().slice(0, 14));
      const al = getComputedStyle(e).textAlign;
      if (k === c.length - 1 && al === 'right') R.hashi[t + ' 右 ' + ((w.right - z.right) / mm).toFixed(1)] = 1;
      if (k === 0 && al === 'left') R.hashi[t + ' 左 ' + ((z.left - w.left) / mm).toFixed(1)] = 1; }); }); });
  document.querySelectorAll('.to-name,.to-sub,.to-subject,.from-name,.from-sub,.lead-l,.meta-l,.note-b,.st,.bd-h,.grand-l,.grand-v,.pageno').forEach((e) => { if (!e.textContent.trim()) return; R.ore.push(e.className + ':' + e.textContent.trim().slice(0, 10) + '=' + gyo(e)); const r = document.createRange(); r.selectNodeContents(e); const z = r.getBoundingClientRect(), S = e.closest('.sheet').getBoundingClientRect(); if (z.left < S.left + 37 || z.right > S.right - 37) R.hami.push(e.className + ' 紙の端の外'); });
  const hk = (q) => [...document.querySelectorAll(q)].flatMap((e) => { const r = document.createRange(); r.selectNodeContents(e); return [...r.getClientRects()]; });
  for (const x of hk('.to-name,.to-sub,.lead-l')) for (const y of hk('.from-name,.from-sub')) if (x.right > y.left + .5 && y.right > x.left && x.bottom > y.top + 2 && y.bottom > x.top + 2) R.hami.push('宛名と会社名が重なる');
  return R; }); };
let n = 0; const K = { ji: 0, mai: 0, ore: 0, hamiMae: 0, hamiAto: 0, kyu: 0 }, ex = [], ha = { mae: {}, ato: {} };
for (const lay of ['col1', 'col2']) for (const [nm, ln] of Object.entries(BA).filter(([k]) => !process.env.BA || process.env.BA.split(',').includes(k))) for (const c of KU) {
  const a = tsukuru(A, c, ln, lay), z = tsukuru(B, c, ln, lay); n++;
  if (tsukuru(A, c, ln, lay, 1).html !== tsukuru(B, c, ln, lay, 1).html) K.kyu++;
  const p = await miru(a.html), q = await miru(z.html), id = [lay, nm, c.kata, c.no ? 'No' : '-', c.memo ? '備考' : '-', c.koujo ? '控除' : '-'].join(' ');
  if (p.ji !== q.ji) K.ji++;
  if (a.pages !== z.pages) { K.mai++; ex.push('枚数 ' + id + ' ' + a.pages + '→' + z.pages); }
  for (const v of q.ore) if (/^items:#=|^items:No/.test(v)) ha.no = 1;
  const d = p.ore.filter((v, i) => v !== q.ore[i]).length; if (d) { K.ore++; ex.push('折れ ' + id + ' ' + d + 'か所 ' + p.ore.map((v, i) => v !== q.ore[i] ? v + '→' + String(q.ore[i]).split('=').pop() : '').filter(Boolean).slice(0, 3).join('／')); }
  if (p.hami.length) K.hamiMae++; if (q.hami.length) K.hamiAto++;
  const sin = q.hami.filter((v) => !p.hami.includes(v)); if (sin.length) ex.push('はみ出し ' + id + ' ' + sin.slice(0, 3).join('／'));
  Object.assign(ha.mae, p.hashi); Object.assign(ha.ato, q.hashi);
  if (lay === 'col1' && (nm === 'mihon' || nm === 'ookii') && c.koujo && c.no) for (const [w, h] of [['mae', a.html], ['ato', z.html]]) { await pg.setContent(h); await (await pg.$('.sheet')).screenshot({ path: path.join(OUT, nm + '_' + c.kata + (c.memo ? '_biko' : '') + '_' + w + '.png') }); }
}
await b.close();
console.log('組 ' + n + ' … 字が違う ' + K.ji + '／枚数が違う ' + K.mai + '／折れが違う ' + K.ore + '／はみ出し 前 ' + K.hamiMae + ' 後 ' + K.hamiAto + '／発行済み（古い顔）が違う ' + K.kyu);
console.log('前の端(mm) ' + Object.keys(ha.mae).sort().join(', ')); console.log('後の端(mm) ' + Object.keys(ha.ato).sort().join(', '));
console.log(ex.join('\n'));
