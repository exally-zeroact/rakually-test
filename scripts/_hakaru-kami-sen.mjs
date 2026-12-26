/* _hakaru-kami-sen.mjs — 紙の全部の文字の左端・右端が 左右1本の線（帯の端から 3mm）に 揃うかを測る（KAMI-HASHI）
 * 使い方: node scripts/_hakaru-kami-sen.mjs <出し先フォルダ> [dump]
 * 24通り×場面。箱の端（字の送り）で 0.3mm を見て、墨の端（字の中の空き込み）は 別に 数える。 */
import path from 'node:path'; import fs from 'node:fs'; import { createRequire } from 'node:module'; import { fileURLToPath } from 'node:url';
import { borrow, launch as pwLaunch } from './_borrow-playwright.mjs';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), OUT = process.argv[2], DUMP = process.argv[3] === 'dump';
fs.mkdirSync(OUT, { recursive: true });
const r = createRequire(path.join(ROOT, 'package.json')), q = (n) => r(path.join(ROOT, 'seikyu/lib/' + n + '.js'));
const PAPER = q('seikyu-paper'), TPL = q('seikyu-templates'), COLS = q('seikyu-cols'), TAX = q('seikyu-tax');
const L = (name, price, x) => Object.assign({ name, qty: '1', unit: '式', price: String(price), rate: 10, memo: '現場A' }, x || {});
const BA = {
  mihon: [L('（見本）作業費', 30000), L('（見本）材料費', 1200, { qty: '5', unit: '個' }), L('（見本）交通費', 2000)],
  ookii: [L('大型工事', 987654321), L('追加工事', 123456789, { qty: '12.5' }), L('値引き', -9876543)],
  zeiritsu: [L('弁当', 98000, { rate: 8 }), L('作業', 1234567), L('印紙', 60000, { rate: 0 })],
  gyou45: Array.from({ length: 45 }, (_, i) => L('作業費' + (i + 1), 10000 + i)),
};
const KU = []; for (const k of TPL.kataList()) for (const no of [true, false]) for (const memo of [true, false]) for (const koujo of [true, false]) KU.push({ kata: k.k, no, memo, koujo });
const tsukuru = (c, ln, x = {}) => {
  const t = TPL.kumiTemplate(c), tx = TAX.compute({ lines: ln, taxMode: 'exclusive', rounding: 'floor' });
  const dl = c.koujo ? [{ name: '弁当代', amount: 7310 }, { name: '安全協力会費', amount: 12000 }] : [];
  return PAPER.build({ docKind: x.kind, layout: x.layout, carry: x.carry, receipt: x.kind === 'receipt' ? { amount: tx.grandTotal, taxTotal: tx.taxTotal } : undefined, inv: { no: '202612-001', issue_ymd: '2026-12-26', due_ymd: x.nagai ? '2027-01-31' : '', kind: x.kind || 'invoice', doc_type: x.kind || 'invoice', lines: ln, totals: { grandTotal: tx.grandTotal }, data: Object.assign({ deductions: dl }, x.nagai ? { subject: '冬季設備点検の件', memo: 'お振込手数料はご負担ください。', style: { subjectOn: true, memoBox: true } } : {}) },
    tax: tx, partner: { name: '型見空例株式会社', honor: '御中' },
    org: { yago: '合同会社見本', addr: '東京都架空区見本台1-2-3', tel: '090-0000-0000', invoiceNo: 'T1234567890123', bank: '（見本）銀行 ◯◯支店 普通 1234567' },
    template: t, templateId: t.id || '', theme: t.theme, cols: COLS.normalizeSpec(t.cols), deduct: dl.reduce((s, x) => s + x.amount, 0), deductLines: dl });
};
const b = await pwLaunch('hakaru-kami-sen', await borrow('chromium'), undefined, 'chromium');
const pg = await b.newPage({ viewport: { width: 900, height: 1300 }, deviceScaleFactor: 2 });
const hakaru = () => pg.evaluate(() => {
  const mm = 96 / 25.4, out = [], can = Object.assign(document.createElement('canvas'), { width: 200, height: 160 }), cv = can.getContext('2d', { willReadFrequently: true }), memo = {};
  /* 字を 100px で 描いて 点を 数える（measureText は この 道具だと 送り幅しか 返さない） */
  const sumi = (f, ch) => { const k = f + ch; if (memo[k]) return memo[k]; cv.clearRect(0, 0, 200, 160); cv.font = f; const w = cv.measureText(ch).width; cv.fillText(ch, 50, 115); const d = cv.getImageData(0, 0, 200, 160).data; let a = 999, b = -1; for (let i = 3, n = 0; i < d.length; i += 4, n++) if (d[i] > 100) { const x = n % 200; if (x < a) a = x; if (x > b) b = x; } return memo[k] = { l: a - 50, r: 50 + w - b - 1 }; };
  document.querySelectorAll('.sheet').forEach((s, si) => {
    const T = s.querySelector('.items') || s.querySelector('table'), S = s.getBoundingClientRect(), pd = getComputedStyle(s), w = { left: S.left + parseFloat(pd.paddingLeft), right: S.right - parseFloat(pd.paddingRight) }, tw0 = T ? T.getBoundingClientRect() : w;
    const tw = document.createTreeWalker(s, NodeFilter.SHOW_TEXT); let nd; const hits = [];
    while ((nd = tw.nextNode())) {
      if (!nd.data.trim()) continue; const e = nd.parentElement, cs = getComputedStyle(e);
      if (cs.visibility === 'hidden' || cs.color === 'rgba(0, 0, 0, 0)' || e.closest('style')) continue;
      const g = document.createRange(), gy = {};
      for (let i = 0; i < nd.data.length; i++) { if (!nd.data[i].trim()) continue; g.setStart(nd, i); g.setEnd(nd, i + 1); const z = g.getBoundingClientRect(); if (z.width < .1) continue; const k = Math.round(z.top); const o = gy[k] || (gy[k] = { l: 1e9, r: -1e9, t: z.top, b: z.bottom, s: '' }); if (z.left < o.l) { o.l = z.left; o.lc = nd.data[i]; } if (z.right > o.r) { o.r = z.right; o.rc = nd.data[i]; } o.s += nd.data[i]; }
      const fs = parseFloat(cs.fontSize), K = 100 / fs, F = cs.fontStyle + ' ' + cs.fontWeight + ' 100px ' + cs.fontFamily;
      for (const o of Object.values(gy)) { const a = sumi(F, o.lc), c = sumi(F, o.rc); let p = e, c2 = []; while (p && p !== s && c2.length < 4) { c2.unshift((p.tagName + '.' + p.className).toLowerCase().replace(/ /g, '.')); p = p.parentElement; }
        hits.push({ s: o.s, si, al: cs.textAlign, saigo: !!e.closest('.items tr>:last-child'), ueC: !!e.closest('h1,.c-empty,.seal'), hako: (() => { const c = e.closest('td,th'); if (!c) return 0; const z = c.getBoundingClientRect(), y = getComputedStyle(c); return (tw0.right - z.right + parseFloat(y.paddingRight)) / mm; })(), l: (o.l - w.left) / mm, r: (w.right - o.r) / mm, il: a.l / mm / K, ir: c.r / mm / K, lc: o.lc, rc: o.rc, hr: (tw0.right - o.r) / mm, t: (o.t - S.top) / mm, b: (o.b - S.top) / mm, p: c2.join('>') }); }
    }
    /* 同じ高さの字の中で 一番左・一番右か */
    for (const h of hits) { const m = (h.t + h.b) / 2, d = hits.filter((x) => x !== h && x.t < m && x.b > m); h.L = !d.some((x) => x.l < h.l - .01); h.R = !d.some((x) => x.r < h.r - .01); out.push(h); }
    out.push({ kami: 1, si, l: (w.left - S.left) / mm, r: (S.right - w.right) / mm });
  });
  return out; });
const MIRU_LOG = [], JI = {}; const HA = 3; const MUKI = [['請求', {}], ['印刷', { insatsu: 1 }], ['長い', { nagai: 1 }], ['見積', { kind: 'quote' }], ['納品', { kind: 'delivery' }], ['領収', { kind: 'receipt' }], ['2段', { layout: 'col2' }]].filter(([k]) => !process.env.MUKI || process.env.MUKI.split(',').includes(k)); let kumi = 0, kazu = 0; const bad = {}, sumi = [];
for (const [nm, ln] of Object.entries(BA).filter(([k]) => !process.env.BA || process.env.BA.split(',').includes(k))) for (const c of KU.filter((c) => !process.env.E || (c.no && c.koujo))) {
  for (const [bn, x] of MUKI) {
  if (DUMP && !(bn === '請求' && nm === 'mihon' && c.no && c.memo && c.koujo) && !(nm === 'mihon' && !c.memo && c.koujo && c.no && c.kata === TPL.kataList()[0].k)) continue;
  const id = [bn, nm, c.kata, c.no ? 'No' : '-', c.memo ? '備考' : '-', c.koujo ? '控除' : '-'].join(' '); kumi++;
  await pg.setContent(tsukuru(c, ln, x).html); await pg.emulateMedia({ media: x.insatsu ? 'print' : 'screen' }); const H = await hakaru(); if (process.env.MIRU && nm === 'mihon' && c.kata === TPL.kataList()[0].k && !c.no && c.memo && c.koujo) for (const h of H) if (h.L || h.R) MIRU_LOG.push(bn + ' 左' + (h.l || 0).toFixed(2) + ' 右' + (h.r || 0).toFixed(2) + ' 空き' + (h.il || 0).toFixed(2) + '/' + (h.ir || 0).toFixed(2) + ' ' + (h.s || '').slice(0, 14) + ' | ' + (h.p || '').split('>').pop());
  if (DUMP) { console.log('### ' + id); for (const h of H) console.log(h.kami ? '  紙 帯の左 ' + h.l.toFixed(1) + ' 右 ' + h.r.toFixed(1) : `${h.L ? 'L' : ' '}${h.R ? 'R' : ' '} 左${h.l.toFixed(2)} 右${h.r.toFixed(2)} 上${h.t.toFixed(0)} ${h.s.slice(0, 18)} | ${h.p}`); }
  for (const h of H) if (!h.kami) for (let [f, v, i] of [['L', h.l, h.il], ['R', h.r, h.ir]]) {
    if (!h[f] || h.ueC) continue; if (f === 'L' && (h.l > 60 || h.al === 'right')) continue;
    if (f === 'R') { if (h.saigo) { if (h.al === 'right') v = h.hr; else v = h.hako, i = 0; } else if (h.al !== 'right' || h.r > 60 || (!h.saigo && h.p.includes('table.items'))) continue; } const chuou = '';
    kazu++; if (Math.abs(v - HA) > .3) { const k = f + ' ' + h.p + (chuou ? ' (内側)' : ''); (bad[k] = bad[k] || { n: 0, v: new Set(), s: h.s.slice(0, 16), id }).n++; bad[k].v.add(v.toFixed(1)); } else if (Math.abs(v + i - HA) > .3) { sumi.push(i); const z = f === 'L' ? h.lc : h.rc; JI[z] = Math.max(JI[z] || 0, Math.abs(i)); } }
  if (bn === '請求' && nm === 'mihon' && c.koujo && c.no) { const el = await pg.$('.sheet'), f = c.kata + (c.memo ? '_zenbu' : '_bikonashi'); await el.screenshot({ path: path.join(OUT, f + '.png') });
    await pg.evaluate((HA) => { const s = document.querySelector('.sheet'), w = (s.querySelector('.items')).getBoundingClientRect(), S = s.getBoundingClientRect(); for (const x of [w.left + HA * 96 / 25.4, w.right - HA * 96 / 25.4]) { const d = document.createElement('div'); d.style.cssText = `position:absolute;top:${S.top + scrollY}px;height:${S.height}px;left:${x + scrollX - .5}px;width:1px;background:red;z-index:9999`; document.body.appendChild(d); } }, HA);
    await el.screenshot({ path: path.join(OUT, f + '_akasen.png') }); }
}}
await b.close();
if (process.env.MIRU) console.log(MIRU_LOG.join('\n'));
console.log('組 ' + kumi + '／見た端 ' + kazu + '／0.3mm を越えた端 ' + Object.values(bad).reduce((a, x) => a + x.n, 0) + '／箱は線の上で 字の中の空きだけ 0.3mm 越え ' + sumi.length + (sumi.length ? '（最大 ' + Math.max(...sumi.map(Math.abs)).toFixed(2) + 'mm・字ごと ' + Object.entries(JI).map(([k, v]) => k + v.toFixed(2)).join(' ') + '）' : ''));
for (const [k, v] of Object.entries(bad)) console.log(v.n + '件 ' + k + ' [' + [...v.v].slice(0, 5).join(',') + '] ' + v.s + ' @' + v.id);
