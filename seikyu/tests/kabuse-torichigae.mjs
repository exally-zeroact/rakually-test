/* kabuse-torichigae.mjs — ★別の 1通と 取り違えない★（2026-12-22 本番前 taiketsu 止1・止2）
 *  止1 ［複製］の 返事を 待つ 間に 別の カードを 押すと、別の 発行済みが「写した物」として 入力に 出て 書き換えられた
 *  止2 領収書の 名前の 窓で Esc → 下の 入金の かぶせが 閉じて 1通が 入れ替わり、［保存］で 別の 会社あての 領収書が 出た
 *   node seikyu/tests/kabuse-torichigae.mjs              … 今の 作りで 全部 緑
 *   node seikyu/tests/kabuse-torichigae.mjs --self-test  … 直しを 1つずつ 外すと 赤に なるか */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const FILE = path.join(ROOT, 'seikyu/index.html');
const HTML = fs.readFileSync(FILE, 'utf8');
const nemuru = (n) => new Promise((r) => setTimeout(r, n));
const eq = (a, b, m) => { if (a !== b) throw new Error(m + '：' + JSON.stringify(a) + '（正は ' + JSON.stringify(b) + '）'); };
const ok = (c, m) => { if (!c) throw new Error(m); };
const mk = (id, no, pid, st, price, doc) => ({ id, doc_type: doc || 'invoice', status: st, no, partner_id: pid, issue_ymd: '2026-12-01', due_ymd: '',
  tax_mode: 'exclusive', rounding: 'floor', lines: [{ name: '仕事' + id, qty: '1', unit: '式', price: String(price), rate: 10 }],
  totals: { grandTotal: price * 1.1, taxTotal: price * 0.1, billed: price * 1.1 }, snapshot: {}, template_id: 'std1',
  data: { noMode: 'auto', term: { kind: 'none', n: 0 } } });

async function boot(machi, kowasu) {
  const dom = new JSDOM(HTML.replace(/<script[\s\S]*?<\/script>/g, ''),
    { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/seikyu/index.html' });
  const win = dom.window, doc = win.document;
  win.fetch = () => Promise.reject(new Error('no net')); win.scrollTo = () => {}; win.confirm = () => true;
  /* ★画面の 今日を 2026-12-15 に 合わせる★（番号は 今日の 年月で 付く＝年を またいだ 2027-01-01 から 正「202612-003」と 食い違った）。時計は 進む まま */
  const HonD = win.Date, zure = new HonD(2026, 11, 15, 12).getTime() - HonD.now();
  win.Date = class extends HonD { constructor(...a) { if (a.length) super(...a); else super(HonD.now() + zure); } static now() { return HonD.now() + zure; } };
  for (const m of HTML.matchAll(/<script src="([^"]+)"><\/script>/g)) {
    const src = m[1].split('?')[0];
    if (/^https?:/.test(src) || ['supa-config.js', 'auth.js', 'env-badge.js'].includes(src.split('/').pop())) continue;
    const p = path.resolve(path.dirname(FILE), src);
    if (!fs.existsSync(p)) continue;
    let ji = fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
    (kowasu || []).filter((k) => p.endsWith(k.f)).forEach((k) => {
      if (ji.split(k.from).length !== 2) throw new Error('★壊す 所が 1つで ない★：' + k.from.slice(0, 60));
      ji = ji.replace(k.from, () => k.to);
    });
    const el = doc.createElement('script'); el.textContent = ji; doc.body.appendChild(el);
  }
  await nemuru(60);
  doc.getElementById('app').hidden = false;
  const A = win.SeikyuApp, St = A._state, saves = [];
  const machiNo = { ms: machi };
  St.partners = [{ id: 'pA', data: { name: 'A社', honor: '御中' } }, { id: 'pB', data: { name: 'B社', honor: '御中' } }];
  const inv = [mk('ivA', '202612-001', 'pA', 'issued', 10000), mk('ivB', '202612-002', 'pB', 'issued', 50000)];
  const mitsu = [mk('qA', 'Q-001', 'pA', 'issued', 7000, 'quote')];
  const rcs = [{ id: 'rB', invoice_id: 'ivB', ymd: '2026-12-10', amount: 55000, method: '振込' }];
  St.invoices = JSON.parse(JSON.stringify(inv)); St.receipts = rcs.slice(); St.quotes = mitsu;
  St.store = {
    invoices: { list: (k) => nemuru(machiNo.ms).then(() => JSON.parse(JSON.stringify(k === 'quote' ? mitsu : inv))),
      usedNos: () => nemuru(machiNo.ms).then(() => inv.map((v) => v.no)),
      saveDraft: (v) => { saves.push(JSON.parse(JSON.stringify(v))); return Promise.resolve({ ok: true, id: v.id || 'new' }); },
      markSent: () => Promise.resolve({ ok: true }) },
    partners: { list: () => Promise.resolve(St.partners) },
    receipts: { list: () => nemuru(machiNo.ms).then(() => rcs.slice()) },
  };
  St.org = { yago: '自社' }; St.listReadOk = true; St.listKind = 'invoice'; St.partnersReadOk = true; St.orgReadOk = true; St.docType = 'invoice';
  A._bindForTest();
  const $ = (i) => doc.getElementById(i);
  return { win, doc, A, St, saves, $, q: (s) => doc.querySelector(s), aki: (i) => $(i).classList.contains('open'), dete: (i) => $(i).classList.contains('active'),
    esc: () => win.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })) };
}
async function ryoushuuNoMado(kowasu) {
  const t = await boot(5, kowasu);
  t.St.cur = JSON.parse(JSON.stringify(t.St.invoices[0])); t.A._go('scr-edit'); t.A._fillEdit();
  t.A._go('scr-list'); t.A._renderListForTest();
  t.kami = [];
  t.win.SeikyuPdf = { build: (h) => { t.kami.push(h); return Promise.resolve(new Uint8Array(3)); }, lastMissing: () => [], lastBadImages: () => [] };
  t.q('[data-pay="ivB"]').click();
  t.q('[data-rcpdf="rB"]').click();
  ok(t.aki('fn-ov') && t.aki('pay-ov'), '前提：名前の 窓が 入金の かぶせの 上に 出ていない');
  return t;
}
const ji = (h) => h.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

const SHIKEN = [
  ['(1) 複製は 押した その場で 入力へ 移る（返事を 待つ 間に 別の カードを 押せない）', async (kw) => {
    const t = await boot(200, kw);
    t.St.cur = null; t.A._go('scr-list'); t.A._renderListForTest();
    t.q('[data-dup="ivA"]').click();
    ok(t.dete('scr-edit') && !t.dete('scr-list'), '★返事を 待つ 間 一覧の まま★');
    ok(/202612-001 の中身を そのまま写しました/.test(t.$('edit-ok').textContent), '写した 知らせが 出ていない');
    await nemuru(500);
    eq(t.St.cur.status, 'draft', '状態'); ok(!t.St.cur.id, '元の 紙の id を 持っている');
    eq(t.$('e-no').value, '202612-003', '番号'); eq(t.St.cur.lines[0].price, '10000', '写した 額');
  }],
  ['(2) 複製の すぐ 後に 一覧へ 戻って 別の 1通を 開いても、その 1通の まま（番号も 額も）', async (kw) => {
    const t = await boot(200, kw);
    t.St.cur = null; t.A._go('scr-list'); t.A._renderListForTest();
    t.q('[data-dup="ivA"]').click(); await nemuru(30);
    t.A._go('scr-list'); t.A._renderListForTest();
    t.q('[data-open="ivB"]').click(); t.$('edit-ok').textContent = '';
    await nemuru(500);
    eq(t.St.cur.id, 'ivB', '開いている 1通'); eq(t.$('e-no').value, '202612-002', '★発行済みの 番号の 欄★');
    ok(!/写しました/.test(t.$('edit-ok').textContent), '★発行済みを「写しました」と 言った★');
    t.$('e-subject').value = '1月分'; t.St.dirty = true; t.A._go('scr-list'); await nemuru(30);
    eq(t.saves.length, 1, '保存の 数'); eq(t.saves[0].id + '/' + t.saves[0].no, 'ivB/202612-002', '★保存した 1通と 番号★');
  }],
  ['(3) 複製の すぐ 後に 別の 1通の 入金を 開いても、かぶせは 閉じず 相手も 替わらない', async (kw) => {
    const t = await boot(200, kw);
    t.St.cur = null; t.A._go('scr-list'); t.A._renderListForTest();
    t.q('[data-dup="ivA"]').click(); await nemuru(30);
    t.A._go('scr-list'); t.A._renderListForTest();
    t.q('[data-pay="ivB"]').click(); await nemuru(500);
    ok(t.aki('pay-ov'), '★入金の かぶせが 勝手に 閉じた★'); eq(t.St.cur.id, 'ivB', '入金の 相手');
    t.$('b-pay-back').click();
    ok(!t.St.cur.id && t.St.cur.lines[0].price === '10000', '閉じた 後に 複製の 下書きへ 戻らない');
    eq(t.$('e-no').value, '202612-003', '複製の 下書きの 番号');
  }],
  ['(4) 見積→請求も その場で 描き、番号は 返事の 後に 入る', async (kw) => {
    const t = await boot(200, kw);
    t.St.docType = 'quote'; t.St.cur = JSON.parse(JSON.stringify(t.St.quotes[0])); t.A._go('scr-edit'); t.A._fillEdit();
    t.$('b-toinv').onclick();
    eq(t.St.gamen === t.St.cur && t.St.cur.doc_type, 'invoice', '★返事を 待つ 間 欄が 前の 1通の まま★');
    await nemuru(500);
    eq(t.$('e-no').value, '202612-003', '番号'); eq(t.St.cur.lines[0].price, '7000', '写した 額');
  }],
  ['(5) 名前の 窓で Esc → 名前の 窓だけ 閉じる・もう一度 Esc で 入金の かぶせ', async (kw) => {
    const t = await ryoushuuNoMado(kw);
    t.esc();
    ok(!t.aki('fn-ov'), '★名前の 窓が 残った★'); ok(t.aki('pay-ov'), '★下の かぶせが 先に 閉じた★'); eq(t.St.cur.id, 'ivB', '入金の 相手');
    t.esc(); ok(!t.aki('pay-ov'), '2回目の Esc で かぶせが 閉じない'); eq(t.St.cur.id, 'ivA', '戻った 1通');
  }],
  ['(6) 名前の 窓が 出たまま かぶせが 閉じたら 名前の 窓も 閉じ、領収書は 出ない', async (kw) => {
    const t = await ryoushuuNoMado(kw);
    t.$('b-pay-back').click();
    ok(!t.aki('fn-ov'), '★名前の 窓だけ 残った★');
    t.$('fn-ok').click(); await nemuru(60);
    eq(t.kami.length, 0, '★作った 領収書の 数★');
  }],
  ['(7) 入金と 請求書が 食い違えば 領収書を 出さない／合えば 出す', async (kw) => {
    const t = await boot(5, kw), D = t.win.SeikyuDoc;
    const r = D.canReceipt(t.St.receipts[0], t.St.invoices[0]);
    eq(r.ok, false, '★A社の 請求書に B社の 入金★'); ok(r.reason && r.reason.length <= 24, '理由が 無いか 長い');
    eq(D.canReceipt(t.St.receipts[0], t.St.invoices[1]).ok, true, '合っている 組');
  }],
  ['(8) 名前の 窓で［保存］＝押した 会社あての 領収書が 出る', async (kw) => {
    const t = await ryoushuuNoMado(kw);
    t.$('fn-ok').click(); await nemuru(60);
    eq(t.kami.length, 1, '作った 領収書の 数');
    const s = ji(t.kami[0]); ok(/B社/.test(s) && !/A社/.test(s) && /202612-002/.test(s) && /55,000/.test(s), '★中身が 違う★：' + s.slice(0, 200));
  }],
];

async function hashiru(kw, only) {
  let aka = [];
  for (const [na, fn] of SHIKEN) {
    if (only && !na.startsWith(only)) continue;
    try { await fn(kw); if (!kw) console.log('  ✓ ' + na); }
    catch (e) { aka.push(na); if (!kw) console.log('  ✗ ' + na + '\n      ' + e.message); }
  }
  return aka;
}

const APP = 'seikyu-app.js', DOCF = 'seikyu-doc.js';
const KOWASHI = [
  { na: '写した 1通を 出すのを 返事の 後に 戻す', ate: '(1)', f: APP, from: '    fillEdit();\n    goScreen(\'scr-edit\');\n    box(\'edit-ok\', shirase);', to: '    loadList().then(function () { fillEdit(); goScreen(\'scr-edit\'); box(\'edit-ok\', shirase); });' },
  { na: '番号の 返事を どの 1通の 欄にも 書く', ate: '(2)', f: APP, from: '      if (S.gamen !== v) return;      /* ★別の 1通が 出ている 欄に 番号を 書かない★ */\n', to: '' },
  { na: '読み終わりに いつでも 描き直す', ate: '(3)', f: APP, from: '      if (S.cur !== d || S.gamen !== d) return;', to: '' },
  { na: 'Esc が 名前の 窓を 見ない', ate: '(5)', f: APP, from: "      if (e.key === 'Escape' && $('fn-ov') && $('fn-ov').classList.contains('open')) fnClose();\n      else if", to: '      if' },
  { na: 'かぶせを 閉じても 名前の 窓を 残す', ate: '(6)', f: APP, from: '    fnClose();                       /* ★入れ替えた 1通の 名前の 窓も 閉じる★ */\n', to: '' },
  { na: '入金と 請求書の 食い違いを 見ない', ate: '(7)', f: DOCF, from: 'if (inv && inv.id && r.invoice_id && r.invoice_id !== inv.id)', to: 'if (false)' },
];

if (process.argv.includes('--self-test')) {
  let warui = 0;
  for (const k of KOWASHI) {
    let aka; try { aka = await hashiru([k], k.ate); } catch (e) { aka = []; console.log(e.message); }
    const kiita = aka.length === 1; if (!kiita) warui++;
    console.log((kiita ? '  ok  赤に なった ' : '  NG ★赤に ならない★ ') + k.ate + ' ' + k.na);
  }
  console.log(warui ? '★効いていない 試験 ' + warui + '★' : '自己確認 ' + KOWASHI.length + '通り 全部 赤に なる');
  process.exit(warui ? 1 : 0);
}
const aka = await hashiru(null);
console.log('\n' + (SHIKEN.length - aka.length) + ' passed, ' + aka.length + ' failed');
process.exit(aka.length ? 1 : 0);
