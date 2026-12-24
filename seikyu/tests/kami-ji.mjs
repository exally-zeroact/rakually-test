/* kami-ji.mjs — ★紙の 字と ご請求金額の 下線が、画面でも PDF でも 揃っているか★
 * 2026-12-24 司さん「下線は もう少し 濃く・金額との 幅を 揃えろ」「アプリの フォントと 印刷を 揃える」「どのテンプレでも」
 * ★24通り全部★を chromium と WebKit で 起こし、★描かれた 物を 数で★ 見る（CSS の 字は 見ない）。
 *   ① 下線の 右端＝金額の 右端（画面 1px・PDF 1px 以内） ② 下線は 明細の 罫より 太く 濃い
 *   ③ 画面の 字と PDF の 字の 左右の 端が 同じ（末尾の 空白は 除く） ④ 字体が 1度 読めなくても、もう1度 押せば 出る
 * 使い方: node seikyu/tests/kami-ji.mjs [--self-test]（わざと 壊した 紙を 赤に できるか） */
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { borrow, launch as pwLaunch } from '../../scripts/_borrow-playwright.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const r = createRequire(import.meta.url);
const [PAPER, TPL, X, COLS] = ['paper', 'templates', 'tax', 'cols'].map((n) => r(path.join(ROOT, 'seikyu/lib/seikyu-' + n + '.js')));
const SELF = process.argv.includes('--self-test');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.ttf': 'font/ttf' };
const srv = http.createServer((rq, rs) => {
  const p = path.join(ROOT, decodeURIComponent(rq.url.split('?')[0]));
  if (!fs.existsSync(p) || fs.statSync(p).isDirectory()) { rs.writeHead(404); rs.end(); return; }
  rs.writeHead(200, { 'content-type': MIME[path.extname(p)] || 'application/octet-stream' });
  rs.end(fs.readFileSync(p));
});
await new Promise((k) => srv.listen(0, k));

const GAKU = [0, 1, 136400, 99999999, -5000];
const kumi = [];
for (const kata of ['hin', 'kou', 'kin']) for (const no of [true, false]) for (const memo of [true, false]) for (const koujo of [true, false]) kumi.push({ kata, no, memo, koujo });
function kami(c, i) {
  const g = GAKU[i % GAKU.length];
  const lines = [0, 1, 2].map((k) => ({ name: '品目 ' + k, qty: '1', unit: '式', price: String(k ? 0 : g), amount: String(k ? 0 : g), rate: 10, memo: '備考 "1"' }));
  const tax = X.compute({ lines, taxMode: 'inclusive', rounding: 'floor' }), tp = TPL.kumiTemplate(c);
  return PAPER.build(Object.assign({
    inv: { no: 'A-1', issue_ymd: '2026-12-01', kind: 'invoice', lines, totals: { grandTotal: tax.grandTotal }, data: {} },
    tax, partner: { name: '例野工業株式会社', honor: '御中' },
    org: { yago: '合同会社見本', addr: '東京都架空区見本台1-2-3', tel: '090-0000-0000', invoiceNo: 'T9000000000009', bank: '見本銀行 架空支店 普通 1234567' },
    template: tp, theme: tp.theme, cols: COLS.normalizeSpec(tp.cols),
  }, c.koujo ? { deduct: 1000, deductLines: [{ name: '弁当代', amount: 1000 }] } : {})).html;
}
const ok = (c, m) => { if (!c) throw new Error(m); };

/** 1枚を 画面と PDF の 両方で 起こして 描かれた 数を 返す */
async function hakaru(pg, html) {
  return pg.evaluate(async (h) => {
    const fr = document.createElement('iframe');
    fr.style.cssText = 'width:794px;height:1200px;position:absolute;left:0;top:0';
    fr.srcdoc = h.replace('</head>', () => window.KamiJi.faces(h) + '</head>');
    document.body.appendChild(fr);
    await new Promise((k) => { fr.onload = k; });
    const d = fr.contentDocument, fs = [...d.fonts];
    await Promise.race([Promise.all(fs.map((f) => f.load())), new Promise((k) => setTimeout(k, 15000))]).catch(() => {});
    const S = window.SeikyuPdf, sheet = d.querySelector('.sheet'), v = d.querySelector('.grand-v');
    const q = d.createRange(); q.selectNodeContents(v);
    const px = (sel, side) => parseFloat(d.defaultView.getComputedStyle(d.querySelector(sel))['border' + side + 'Width']);
    const out = {
      ji: fs.length, yometa: fs.filter((f) => f.status === 'loaded').length,
      sen: v.getBoundingClientRect().right, gaku: q.getBoundingClientRect().right,
      futosa: px('.grand-v', 'Bottom'), hoso: px('.items tbody td', 'Bottom') || px('.items tbody td', 'Top'),
      iro: d.defaultView.getComputedStyle(v).borderBottomColor, jiiro: d.defaultView.getComputedStyle(v).color,
      gakuJi: v.textContent.trim(), inyou: /unicode-range:[^}]*U\+22[,;]/.test(window.KamiJi.faces(h)),
      gamen: [...d.querySelectorAll('.sheet')].flatMap((s) => S._readPage(s).texts).map((t) => ({ s: t.s, x: t.x, xr: t.xr })),
    };
    void sheet; fr.remove();
    await S.build(h, { base: '../' });
    out.pdf = S.lastPlaced().map((p) => ({ s: p.s, x: p.x / S.K, xr: p.right / S.K, z: p.size0 }));
    return out;
  }, html);
}
function mieru(o) {
  ok(o.ji > 0 && o.yometa === o.ji, '★画面の 字体が 揃っていない★ ' + o.yometa + '/' + o.ji);
  ok(Math.abs(o.sen - o.gaku) <= 1, '★画面の 下線の 右端が 金額と 違う★ ' + (o.sen - o.gaku).toFixed(1) + 'px');
  const p = o.pdf.filter((t) => t.s === o.gakuJi && t.z > 14)[0];
  ok(p, '★PDF に ご請求金額が 無い★');
  /* PDF の 線は 紙を 測った 位置そのまま＝画面の 線の 右端と 金額の 左端から 出す */
  const g = o.gamen.filter((t) => t.s === o.gakuJi)[0];
  ok(Math.abs((o.sen - o.gaku) + (g.xr - p.xr)) <= 1, '★PDF の 下線の 右端が 金額と 違う★ ' + (g.xr - p.xr).toFixed(1) + 'px');
  ok(o.futosa > o.hoso, '★下線が 明細の 罫と 同じ 太さ★ ' + o.futosa + ' / ' + o.hoso);
  ok(o.iro === o.jiiro, '★下線が 字と 同じ 濃さで ない★ ' + o.iro);
  ok(o.inyou, '★引用符が 画面だけ 別の 字体★');
  ok(o.gamen.length === o.pdf.length && o.pdf.length > 20, '★字の 数が 違う★ ' + o.gamen.length + '/' + o.pdf.length);
  let max = 0;
  o.pdf.forEach((t, k) => {
    const s = o.gamen[k];
    ok(s.s === t.s, '★字が 違う★ ' + s.s + '/' + t.s);
    const e = Math.max(Math.abs(s.x - t.x), Math.abs(s.xr - t.xr));
    ok(e <= 3, '★画面と PDF で 字の 位置が 違う★「' + t.s + '」' + e.toFixed(1) + 'px');
    max = Math.max(max, e);
  });
  return max;
}

let fail = 0;
await Promise.all(['chromium', 'webkit'].map(async (kind) => {
  /* ★CI の Linux の chromium は 字の 幅を 整数px に 丸める★＝客の 端末に 無い ずれ（1.8〜3.7px・24組とも 赤）に なる。
     丸めを 切ると 24組とも 緑・最大 2.25px（12-25 に CI で 5通り 比べた・run 51619503949） */
  const b = await pwLaunch('kami-ji', await borrow('kami-ji', kind), kind === 'chromium' ? { args: ['--font-render-hinting=none'] } : undefined, kind);
  const pg = await b.newPage({ viewport: { width: 900, height: 1300 } });
  let tomeru = !SELF;
  await pg.route(/RkKami-Bold/, (q) => { if (tomeru) { tomeru = false; return q.abort(); } return q.continue(); });
  await pg.goto('http://localhost:' + srv.address().port + '/seikyu/index.html', { waitUntil: 'load' });
  const T = async (n, f) => { try { const t = await f(); console.log('  ✓ [' + kind + '] ' + n + (t || '')); } catch (e) { fail++; console.log('  ✗ [' + kind + '] ' + n + ' — ' + (e && e.message)); } };
  if (SELF) {
    const SEN = 'border-bottom:1.5pt solid #333333';
    const KOWASU = [['細い 下線', SEN, 'border-bottom:0.5pt solid #333333', '同じ 太さ'], ['薄い 下線', SEN, 'border-bottom:1.5pt solid #B0B0B0', '同じ 濃さで ない'],
      ['金額より 長い 下線', 'padding:0 0 1.5mm 12mm', 'padding:0 5mm 1.5mm 12mm', '画面の 下線の 右端'],
      ['画面だけ 別の 字体', "font-family:'Rk Kami','Noto Sans JP'", "font-family:'Rk Kami',monospace", '違う']];
    for (const [n, from, to, wake] of KOWASU) {
      await T('赤に できる：' + n, async () => {
        const h = kami(kumi[2], 2), w = h.split(from).join(to);
        ok(w !== h, '★差し込めていない★');
        let aka = '';
        const o = await hakaru(pg, w);
        try { mieru(o); } catch (e) { aka = e.message; }
        ok(aka, '★壊しても 緑★');
        ok(aka.includes(wake), '★狙いと 違う 訳で 赤★ ' + aka);   /* 別の 訳の 赤で 合格に しない（12-25） */
        return ' → ' + aka;
      });
    }
  } else {
    await T('④ 字体が 1度 読めなくても もう1度で 出る', async () => {
      const o = await pg.evaluate(async (h) => {
        const e = await window.SeikyuPdf.build(h, { base: '../' }).then(() => null, (x) => ({ y: x.yomenai, m: x.message }));
        const n = await window.SeikyuPdf.build(h, { base: '../' }).then((x) => x.length, (x) => String(x));
        return { e, n };
      }, kami(kumi[0], 2));
      ok(o.e && o.e.y === true, '★読めない 印が 無い★ ' + JSON.stringify(o.e));
      ok(o.n > 10000, '★2度目も 失敗★ ' + o.n);
    });
    await T('①②③ 24通り', async () => {
      let max = 0; const aka = [];   /* ★1つ目の 赤で 止めない★（残り 23組が 未測定に なった・12-25） */
      for (const [i, c] of kumi.entries()) {
        try { max = Math.max(max, mieru(await hakaru(pg, kami(c, i)))); } catch (e) { aka.push(Object.values(c).join('/') + ' ' + e.message); }
      }
      ok(!aka.length, aka.length + '組 … ' + aka.slice(0, 6).join(' ｜ '));
      return ' … ' + kumi.length + '通り・字の ずれ 最大 ' + max.toFixed(2) + 'px';
    });
  }
  await b.close();
}));
srv.close();
console.log(fail ? '\n★赤 ' + fail + '件★' : '\n全部 緑');
process.exit(fail ? 1 : 0);
