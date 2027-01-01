// nencho-tomeru.test.mjs — ★配偶者「はい」で所得が空の人が1人でも居たら、年末調整の出口5つを全部止める★
//  空を0円と読むと配偶者控除が満額になる（税が少なく出る）。0を打った人は通す。
//  期待値＝国税庁 No.1191（配偶者控除 38万・老人48万）・No.1195（配偶者特別控除）の表を手で写した。lib から作らない。
//  --waza＝門を1つずつ外して、その出口だけ漏れる（＝この試験が見分ける）事を見る。
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const srcs = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map(m => m[1].replace(/\?.*$/, '')).filter(s => !/^https?:/.test(s) && !/supabase|supa-config|auth/.test(s));
let pass = 0, fail = 0;
const T = (n, ok, m) => { if (ok) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + ' — ' + (m === undefined ? '' : JSON.stringify(m))); } };
const tick = (ms = 15) => new Promise(r => setTimeout(r, ms));
const EXITS = ['nxlsx', 'ngensen', 'ngensenweb', 'ngyoyo', 'nenreflectall'];
const GATES = { nxlsx: 'function nenDownloadXlsx(){\n    if(!choMon(\'nen\')) return;\n    if(nenTomeru()) return;', ngensen: 'if(nenPdfBusy) return;\n    if(!choMon(\'nen\')) return;\n    if(nenTomeru()) return;', ngensenweb: 'function nenPublishGensen(){\n    var yomi=choMon(\'nen\'); if(!yomi) return;\n    if(nenTomeru()) return;', ngyoyo: 'function downloadGyoyoHoukoku(){\n    if(!choMon(\'nen\')) return;\n    if(nenTomeru()) return;', nenreflectall: '        if(nenTomeru()) return;\n        var rM=' };

function boot(patch) {
  const dom = new JSDOM(html.replace(/<script[\s\S]*?<\/script>/g, ''), { runScripts: 'dangerously', url: 'http://localhost/', pretendToBeVisual: true });
  const win = dom.window, doc = win.document; win.fetch = () => Promise.reject(new Error('no net'));
  for (const src of srcs) { let code = fs.readFileSync(path.join(ROOT, src), 'utf8').replace(/\r\n/g, '\n'); if (patch) code = patch(src, code); const el = doc.createElement('script'); el.textContent = code; doc.body.appendChild(el); }
  const A = win.__PAYSLIP_TEST; if (!A || !A.renderNenView) { console.log('✗ ★renderNenView が露出していない＝空振り★'); process.exit(1); }
  const made = { xlsx: 0, pdf: 0, web: [] };
  win.Store = Object.assign(win.Store || {}, { getPayslipsByYm: async () => [], getPayslipsTashika: async () => [], listNenchoDecl: async () => boot.decls, listMeisaiPub: async () => [], publishMeisai: async (x) => { made.web.push(x); } });
  const X = win.PayslipXlsx = win.PayslipXlsx || {}; for (const k of Object.keys(X)) if (typeof X[k] === 'function') X[k] = () => { made.xlsx++; return new win.Blob(['x']); };
  win.PayslipXlsx = new win.Proxy(X, { get: (t, k) => k in t ? t[k] : () => { made.xlsx++; return new win.Blob(['x']); } });
  win.html2canvas = async () => { made.pdf++; return { width: 794, height: 600, toDataURL: () => 'data:image/jpeg;base64,xx' }; };
  win.jspdf = { jsPDF: function () { this.addPage = this.addImage = this.save = () => {}; this.output = () => 'B'; } };
  win.FileOut = new win.Proxy({}, { get: () => async () => ({}) }); win.open = () => null; win.URL.createObjectURL = () => 'blob:x'; win.URL.revokeObjectURL = () => {};
  const S = A.state; S.month = '2026-12'; S.nencho = {};
  const setup = async (list) => { S.employees = list.map((p, i) => Object.assign(A.defEmp ? A.defEmp() : {}, { id: 'E' + i, name: p.name })); S.nencho = { 2026: {} }; list.forEach((p, i) => { S.nencho[2026]['E' + i] = Object.assign({ shunyuOverride: '5000000', genzenOverride: '100000' }, p.n); }); A.renderNenView(); await tick(40); };
  const q = (s) => doc.querySelector('#view-nen ' + s), modal = () => { const c = doc.querySelector('.ui-modal-card'); return c ? c.textContent : ''; };
  const closeM = (yes) => { const b = [...doc.querySelectorAll('.ui-modal-btn')]; const p = b.find(x => x.classList.contains('primary')) || b[0]; if (p && yes !== false) p.click(); };
  const reset = () => { let g = 0; while (doc.querySelector('.ui-modal-card') && g++ < 5) closeM(); made.xlsx = made.pdf = 0; made.web = []; S.employees.forEach(e => { delete e.nenchoAdj; }); };
  const out = (x) => x === 'ngensen' ? made.pdf : x === 'ngensenweb' ? made.web.length : x === 'nenreflectall' ? S.employees.filter(e => e.nenchoAdj).length : made.xlsx;
  /* 押して、確認なら「はい」まで進め、出た数と 出た字を返す */
  const push = async (x) => { reset(); const b = q('[data-' + x + ']'); if (!b) return { n: -1, ji: '釦が無い' }; b.click(); await tick(); const ji = modal(); if (/よろしいですか/.test(ji)) closeM(); await tick(x === 'ngensen' ? 700 : 40); const r = { n: out(x), ji }; reset(); return r; };
  const type = (id, v) => { const f = q('[data-eid="' + id + '"][data-nf="haiShotoku"]'); f.value = v; f.dispatchEvent(new win.Event('input', { bubbles: true })); };
  return { win, doc, A, S, setup, q, modal, closeM, push, type, made, reset };
}
boot.decls = [];
const HAI = (v) => ({ haiEnabled: true, haiShotoku: v });

if (process.argv.includes('--waza')) {
  await Promise.all(EXITS.map(async (x) => {
    let hit = 0; const g = GATES[x];
    const b = boot((s, c) => { if (!/js\/app\.js$/.test(s)) return c; hit = c.split(g).length - 1; return c.replace(g, g.replace('if(nenTomeru()) return;', '')); });
    await b.setup([{ name: '山田', n: {} }, { name: '佐藤', n: HAI('') }]);
    const r = await b.push(x); T('--waza ' + x + '：門を外すと 止まらない（歯が見分ける）', hit === 1 && !(r.n === 0 && /佐藤/.test(r.ji)), { hit, r });
  }));
} else {
  const b = boot(), { win, A } = b, ND = win.NenchoDecl;
  const Y = [[undefined, null], [null, null], ['', null], ['  ', null], ['　', null], ['1e5', null], ['0x10', null], ['0円', null], ['48万', null], ['-1', null], [-1, null], [0, null], [NaN, null], [true, null],
    ['0', 0], ['０', 0], [' 0　', 0], ['480,000', 480000], ['４８０，０００', 480000], [480000, 480000], ['1000.5', 1001], [1000.4, 1000]];
  Y.forEach(([v, e]) => T('haiYomi ' + JSON.stringify(v) + '（' + typeof v + '）→' + e, ND.haiYomi(v) === e, ND.haiYomi(v)));
  T('haiFusoku：いいえは false', ND.haiFusoku({ haiEnabled: false, haiShotoku: '' }) === false && ND.haiFusoku(HAI('')) === true && ND.haiFusoku(HAI('0')) === false);
  const nm = (n) => ND.normalize(n).haiShotoku;
  T('normalize：はい＋空→空・0→字の0・数→数・2度通しても同じ', nm(HAI('')) === '' && nm(HAI('0')) === '0' && nm(HAI('480,000')) === 480000 && nm(ND.normalize(HAI(''))) === '' && nm(ND.normalize(HAI('0'))) === '0');
  T('normalize：いいえ は 今のまま 数の0', nm({ haiEnabled: false, haiShotoku: '5' }) === 0);
  T('要約：空は「未入力」・0は「約0円」', /所得 未入力/.test(ND.summarize(HAI('')).join()) && /所得約0円/.test(ND.summarize(HAI('0')).join()), ND.summarize(HAI('')));

  const AGG = { shunyu: 5000000, genzen: 0, shaho: 0, months: 12 }, base = A.nenCompute(AGG, {}).res.kojoGoukei;
  const inc = (v, r) => { const c = A.nenCompute(AGG, Object.assign(HAI(v), r ? { haiRojin: true } : {})); return c && c.res.kojoGoukei - base; };
  [['', 0, null], ['0', 0, 380000], ['620000', 0, 380000], ['0', 1, 480000], ['620000', 1, 480000], ['620001', 1, 380000], ['620001', 0, 380000], ['950000', 0, 380000], ['1330000', 0, 30000], ['1330001', 0, 0]]
    .forEach(([v, r, e]) => T('控除 所得「' + v + '」' + (r ? '70歳以上' : '') + '→' + e, inc(v, r) === e, inc(v, r)));
  T('控除 いいえ＋空→0', A.nenCompute(AGG, { haiEnabled: false, haiShotoku: '' }).res.kojoGoukei === base);

  await b.setup([{ name: '山田', n: {} }, { name: '佐藤', n: HAI('') }]);
  T('箱に「入れてください」・合計は「出せません（佐藤）」', /配偶者の所得を入れてください（無ければ0）/.test(b.q('#nen-res-E1').textContent) && /出せません（佐藤）/.test(b.q('#nen-total').textContent), b.q('#nen-total').textContent);
  T('所得の欄は空・薄い字に0が無い', b.q('[data-nf="haiShotoku"]').value === '' && b.q('[data-nf="haiShotoku"]').placeholder === '');
  for (const x of EXITS) { const r = await b.push(x); T(x + '：1人が空→何も作らず 名前と訳', r.n === 0 && /佐藤/.test(r.ji) && !/山田/.test(r.ji) && /配偶者の所得/.test(r.ji), r); }
  /* 反映済みの額は 空にしても 触らない */
  b.S.employees[1].nenchoAdj = { ym: '2026-12', amount: -1234 }; b.q('[data-nenreflectall]').click(); await tick();
  T('止めた時 反映済みの額は そのまま', b.S.employees[1].nenchoAdj && b.S.employees[1].nenchoAdj.amount === -1234 && !b.S.employees[0].nenchoAdj); b.reset();
  b.type('E1', '0');
  T('0を打つと 合計が戻り 人数も直る', !/出せません/.test(b.q('#nen-total').textContent) && b.q('#nen-ref-n').textContent === '2', b.q('#nen-ref-n').textContent);
  for (const x of EXITS) { const r = await b.push(x); T(x + '：0を打てば 通る', r.n > 0 && !/入れてください/.test(r.ji), r); if (x === 'nenreflectall') await tick(40); }
  T('描き直しても 0 は 0 と出る', b.q('[data-nf="haiShotoku"]').value === '0', b.q('[data-nf="haiShotoku"]').value);

  /* 確認を出している間に 空へ */
  b.reset(); b.q('[data-ngensenweb]').click(); await tick(); b.S.nencho[2026].E1.haiShotoku = ''; b.closeM(); await tick(40);
  T('Web交付：確認の「はい」の後でも 空なら 止める', b.made.web.length === 0 && /佐藤/.test(b.modal()), b.modal()); b.reset();

  await b.setup([{ name: '<b>鈴木</b>', n: HAI('') }]);
  T('名前の字は 部品として 読まれない', !b.q('#nen-total b b') && /<b>鈴木<\/b>/.test(b.q('#nen-total').textContent));
  T('1人の会社：空でも 釦は出る（0名）', b.q('#nen-ref-n').textContent === '0');
  const btn = b.q('[data-nenreflectall]'); b.type('E0', '0');
  T('1人の会社：0を打つと 描き直さず 1名になる', b.q('[data-nenreflectall]') === btn && b.q('#nen-ref-n').textContent === '1');
  T('1人の会社：そのまま 反映できる', (await b.push('nenreflectall')).n === 1);
  await b.setup([]); { b.reset(); b.q('[data-nenreflectall]').click(); await tick(); T('0名で押したら「反映する人がいません」', /反映する人がいません/.test(b.modal()), b.modal()); b.reset(); }
  await b.setup(['甲', '乙', '丙', '丁'].map(name => ({ name, n: HAI(0) })));
  T('4人なら 3名まで＋ほか1名（前の版の 数の0 も 止まる）', /甲・乙・丙ほか1名/.test(b.q('#nen-total').textContent), b.q('#nen-total').textContent);

  for (const [v, tomaru] of [['', true], ['0', false]]) {
    boot.decls = [{ employeeId: 'E0', decl: ND.normalize(HAI(v)) }]; await b.setup([{ name: '田中', n: {} }]);
    b.q('[data-nendecl-import]').click(); await tick(); const r = await b.push('nxlsx');
    T('本人の申告「' + v + '」を取り込む→' + (tomaru ? '止まる' : '通る'), tomaru ? (r.n === 0 && /田中/.test(r.ji)) : r.n > 0, r);
  }
  boot.decls = [{ employeeId: 'E0', decl: ND.normalize({ haiEnabled: false }) }]; await b.setup([{ name: '田中', n: {} }]); b.q('[data-nendecl-import]').click();
  b.q('[data-nfbool="haiEnabled"][data-v="1"]').click(); { const r = await b.push('nxlsx'); T('「いいえ」を取り込み 会社が「はい」→ 止まる', r.n === 0 && /田中/.test(r.ji), r); }
  boot.decls = [];

  const o = boot((s, c) => /nencho-declaration\.js$/.test(s) ? c.replace(', haiYomi: haiYomi, haiFusoku: haiFusoku', '') : c);
  await o.setup([{ name: '佐藤', n: HAI('0') }]);
  T('古い部品：箱は「開き直して」', /画面を開き直してください/.test(o.q('#nen-res-E0').textContent));
  for (const x of EXITS) { const r = await o.push(x); T('古い部品 ' + x + '：止めて「開き直して」', r.n === 0 && /佐藤/.test(r.ji) && /開き直して/.test(r.ji), r); }
}
console.log('\n[nencho-tomeru] ' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
