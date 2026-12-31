/* hozon-ji.mjs — ★保存の 知らせは 押した ボタンの 字だけ・落ちた 時は 赤い 字★（2027-01-01 司さん「こんな説明いらん」）
 * 使い方: node seikyu/tests/hozon-ji.mjs / --self-test（取引先の 2つは ptpl-e・設定は settei-2dai） */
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

let kotae = null;   /* 倉庫の 返事 */
async function boot(machi, kowasu, org) {
  const dom = new JSDOM(HTML.replace(/<script[\s\S]*?<\/script>/g, ''),
    { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/seikyu/index.html' });
  const win = dom.window, doc = win.document;
  win.fetch = () => Promise.reject(new Error('no net')); win.scrollTo = () => {}; win.confirm = () => true;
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
  St.org = Object.assign({ yago: '自社' }, org || {}); St.store.org = { save: (d) => kotae(d) };
  St.store.invoices.saveDraft = (v) => kotae(v).then((r) => Object.assign({ id: v.id || 'new' }, r));
  St.listReadOk = true; St.listKind = 'invoice'; St.partnersReadOk = true; St.orgReadOk = true; St.docType = 'invoice';
  A._bindForTest();
  return { win, A, St, $: (i) => doc.getElementById(i) };
}

const fukusha = async (t) => { t.St.cur = null; t.A._go('scr-list'); t.A._renderListForTest(); t.win.document.querySelector('[data-dup="ivA"]').click(); await nemuru(80); };
/* 押した ボタン・赤い 箱・緑の 箱・押す 前の 用意 */
const Z = '保存しました';
const KUCHI = [
  ['請求書', 'b-save', 'edit-ochita', 'edit-ok', async (t) => { await fukusha(t); t.St.cur.no = t.$('e-no').value = '209912-001'; }],
  ['お振込先', 'b-bank-save', 'bank-err', null, async (t) => { t.$('s-bank').value = '見本銀行'; }],
  ['角印', 'b-seal-save', 'seal-err', 'seal-ok', async () => {}],
  ['自社の Excel', 'b-book-use', 'book-err', 'book-ok', async () => {}],
];
const HON = { f: 'seikyu-app.js', from: 'var bookPending = null;', to: "var bookPending = { bytes: new Uint8Array([1]), plan: {}, name: 'x.xlsx' };" };
const SHIKEN = [];
for (const [na, bt, aka, midori, youi] of KUCHI) {
  SHIKEN.push(['(' + na + ') 落ちたら 赤い 字・ボタンは 元の まま／通れば ボタンだけ「保存しました」→ 2秒で 戻る／すぐ 押し直して 落ちたら その場で 戻る', async (kw) => {
    const t = await boot(5, [HON].concat(kw || [])); await youi(t);
    const ji = () => t.$(bt).textContent.trim(), moto = ji(), osu = async () => { t.$(bt).click(); await nemuru(80); };
    const dame = () => Promise.resolve({ ok: false, reason: 'つながりません' }), yoi = (d) => Promise.resolve({ ok: true, data: d });
    const midoriNashi = () => { if (midori) ok(!/保存しました/.test(t.$(midori).textContent), '★緑の 箱に「保存しました」★'); };
    kotae = dame; await osu(); ok(/ませんでした|まだ 保存されていません/.test(t.$(aka).textContent), '★失敗を 言っていない★：' + t.$(aka).textContent); eq(ji(), moto, '★落ちたのに ボタン★'); midoriNashi();
    kotae = yoi; await osu(); eq(ji(), Z, '★しまえた ボタン★'); midoriNashi();
    kotae = dame; await osu(); eq(ji(), moto, '★すぐ 押し直して 落ちた ボタン★'); ok(/ませんでした|まだ 保存されていません/.test(t.$(aka).textContent), '★2度目の 失敗を 言っていない★');
    kotae = yoi; await osu(); eq(ji(), Z, '★もう一度★'); await nemuru(2050); eq(ji(), moto, '★2秒で 戻る★');
  }]);
}
SHIKEN.push(['(番号) 取引先コードが 空で 番号を 作れない 時は 番号の 欄で 訳を 言う・作れた 時は 何も 言わない', async (kw) => {
  for (const [org, re] of [[{ numbering: { invoice: { format: 'p-ym-seq' } } }, /取引先コードが空です/], [{}, /^$/]]) {
    const t = await boot(5, kw, org); await fukusha(t);
    ok(t.$('e-no-hint'), '★番号の 知らせの 欄が 無い★'); ok(re.test(t.$('e-no-hint').textContent), '★番号の 欄の 知らせ★：' + t.$('e-no-hint').textContent);
  }
}]);

const APP = 'seikyu-app.js';
const KOWASHI = [
  ['赤い 字が 出ても ボタンを 戻さない＋押し直しでも 戻さない（口座）', '(お振込先)', [{ f: APP, from: 'if (text && ZUMI_AKA[id]) zumiKesu(ZUMI_AKA[id]);', to: '' }, { f: APP, from: "box('bank-err', ''); zumiKesu('b-bank-save');", to: "box('bank-err', '');" }]],
  ['2秒で 戻さない', '(角印)', [{ f: APP, from: 'z.t = global.setTimeout(function () { zumiKesu(id); }, 2000);', to: '' }]],
  ['返事を 見ずに「保存しました」', '(自社の Excel)', [{ f: APP, from: "    zumiKesu('b-book-use');\n", to: "    zumi('b-book-use');\n" }, { f: APP, from: "if (!r.ok) { box('book-err', '覚えられませんでした（' + r.reason + '）'); return; }", to: 'if (!r.ok) return;' }]],
  ['描き直しで ボタンの 字を 消す', '(請求書)', [{ f: APP, from: "if (!zumiChu['b-save'] || zumiChu['b-save'].mono !== v.id) {", to: '{' }]],
  ['番号の 訳を 書かない', '(番号)', [{ f: APP, from: "setText('e-no-hint', errs.join(' '));", to: '' }]],
];
const hashiru = async (na, f, kw) => { try { await f(kw); return ''; } catch (e) { return e.message; } };
if (process.argv.includes('--self-test')) {
  let warui = 0;
  for (const [na, ate, kw] of KOWASHI) {
    const s = SHIKEN.find((x) => x[0].startsWith(ate)), m = await hashiru(s[0], s[1], kw), kiita = m && !/壊す 所/.test(m); if (!kiita) warui++;
    console.log((kiita ? '  ok  赤に なった ' : '  NG ★赤に ならない★ ') + na + ' — ' + m);
  }
  console.log(warui ? '★効いていない 試験 ' + warui + '★' : '自己確認 ' + KOWASHI.length + '通り 全部 赤に なる'); process.exit(warui ? 1 : 0);
}
let aka = 0;
for (const [na, f] of SHIKEN) { const m = await hashiru(na, f); if (m) aka++; console.log((m ? '  ✗ ' : '  ✓ ') + na + (m ? ' — ' + m : '')); }
console.log('\n' + (SHIKEN.length - aka) + ' passed, ' + aka + ' failed'); process.exit(aka ? 1 : 0);
