/* nyukin-souko.mjs — 入金の 試験の 作り物の 倉庫と 画面の 起こし方（nyukin-ichiran.mjs・nyukin-2do.mjs が 使う） */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const FILE = path.join(ROOT, 'seikyu/index.html');
const HTML = fs.readFileSync(FILE, 'utf8');
export const nemuru = (n) => new Promise((r) => setTimeout(r, n));
export const eq = (a, b, m) => { if (a !== b) throw new Error(m + '：' + JSON.stringify(a) + '（正は ' + JSON.stringify(b) + '）'); };
export const ok = (c, m) => { if (!c) throw new Error(m); };
const utsushi = (x) => JSON.parse(JSON.stringify(x));

/* 作り物の 倉庫：★答えは 呼ばれた 時の 中身★で 決まり、tomeru した 1本だけ 後から 返る（＝古い 読みの 後着） */
export function souko() {
  const T = {
    pay_org: [{ account_id: 'u1', data: { yago: '自社' } }],
    pay_partners: [{ id: 'pB', account_id: 'u1', sort: 0, data: { name: 'B社', honor: '御中' }, deleted_at: null }],
    pay_invoices: [{ id: 'ivB', doc_type: 'invoice', status: 'issued', no: '202612-002', partner_id: 'pB', issue_ymd: '2026-12-01', due_ymd: '',
      tax_mode: 'exclusive', rounding: 'floor', lines: [{ name: '仕事', qty: '1', unit: '式', price: '50000', rate: 10 }],
      totals: { grandTotal: 55000, taxTotal: 5000, billed: 55000 }, snapshot: {}, template_id: 'std1', deleted_at: null,
      data: { noMode: 'auto', term: { kind: 'none', n: 0 } } }],
    pay_receipts: [],
  };
  const sb = { T, hito: 'u1', machi: [], kazu: {}, tsugi: [] };
  let ban = 0;
  const kotae = (t, q) => {
    const kagi = t + '/' + q.op; sb.kazu[kagi] = (sb.kazu[kagi] || 0) + 1;
    const i = sb.tsugi.findIndex((x) => x.kagi === kagi);
    if (i >= 0) return sb.tsugi.splice(i, 1)[0].fn(q);
    const rows = T[t] || (T[t] = []);
    /* ★sb.kabe＝人ごとの 壁（RLS）★（hito-kae.mjs だけが 立てる）＝自分の 行だけ 見える・他人の 名前では 書けない */
    if (sb.kabe && (q.op === 'insert' || q.op === 'upsert') && (!sb.hito || q.v.account_id !== sb.hito)) return { data: null, error: { code: '42501', message: 'new row violates row-level security policy' } };
    if (q.op === 'insert') {
      if (rows.some((r) => r.id === q.v.id)) return { data: null, error: { code: '23505', message: 'duplicate key value' } };
      const r = Object.assign({}, q.v, { created_at: '2026-12-22T00:00:0' + (++ban) + 'Z' }); rows.push(r);
      return { data: q.sel ? [utsushi(r)] : null, error: null };
    }
    if (q.op === 'upsert') {   /* id が 在れば 上書き・無ければ 足す（倉庫と 同じ） */
      const r = rows.find((x) => (t === 'pay_org' ? x.account_id === q.v.account_id : x.id === q.v.id)), v = utsushi(q.v);
      if (r && sb.kabe && r.account_id !== sb.hito) return { data: null, error: { code: '42501', message: 'new row violates row-level security policy' } };
      if (r) Object.assign(r, v); else rows.push(Object.assign(v, { created_at: '2026-12-22T00:00:0' + (++ban) + 'Z' }));
      return { data: null, error: null };
    }
    const at = sb.hito ? rows.filter((r) => (!sb.kabe || r.account_id === sb.hito) && q.f.every((f) => f(r))) : [];   /* ★ログインが 無い＝誤りでなく 0行★（RLS と 同じ） */
    if (q.op === 'update') { at.forEach((r) => Object.assign(r, q.v)); return { data: q.sel ? utsushi(at) : null, error: null }; }
    const d = utsushi(at);
    return q.hitotsu ? { data: d[0] || null, error: null } : { data: d, count: d.length, error: null };
  };
  sb.from = (t) => {
    const q = { op: 'select', f: [], sel: false }, b = {};
    b.select = () => { q.sel = true; return b; };
    b.insert = (v) => { q.op = 'insert'; q.v = Array.isArray(v) ? v[0] : v; return b; };
    b.update = (v) => { q.op = 'update'; q.v = v; return b; };
    b.upsert = (v) => { q.op = 'upsert'; q.v = v; return b; };
    b.eq = (k, v) => { q.f.push((r) => r[k] === undefined || r[k] === v); return b; };
    b.is = (k, v) => { q.f.push((r) => (r[k] === undefined ? null : r[k]) === v); return b; };
    ['order', 'range', 'limit', 'not', 'in', 'neq', 'gte', 'lte'].forEach((k) => { b[k] = () => b; });
    b.maybeSingle = b.single = () => { q.hitotsu = true; return b; };
    b.then = (a, c) => {
      const r = kotae(t, q), i = sb.machi.findIndex((x) => x.kagi === t + '/' + q.op);
      /* 答えが 手なら 返る 時に 決まる（＝倉庫に 着くのが 遅れた 1本） */
      return (i >= 0 ? sb.machi.splice(i, 1)[0].p : Promise.resolve()).then(() => (typeof r === 'function' ? r() : r)).then(a, c);
    };
    return b;
  };
  sb.rpc = () => Promise.resolve({ data: null, error: null });
  const user = () => (sb.hito ? { id: sb.hito } : null);
  sb.userNg = 0;   /* 次の 何回 getUser が 落ちるか */
  sb.auth = { getUser: () => (sb.userNg > 0 ? (sb.userNg--, Promise.reject(new Error('Load failed'))) : Promise.resolve({ data: { user: user() } })), getSession: () => Promise.resolve({ data: { session: user() ? { user: user() } : null } }) };
  /** 次の 1本の 返事を 止める。返り＝放す 手 */
  sb.tomeru = (kagi) => { let hanasu; sb.machi.push({ kagi, p: new Promise((r) => { hanasu = r; }) }); return hanasu; };
  return sb;
}

export async function boot(kowasu, mae) {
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
  await nemuru(30);
  doc.getElementById('app').hidden = false;
  const sb = souko(); if (mae) mae(sb);
  const A = win.SeikyuApp, $ = (i) => doc.getElementById(i);
  await A.attach(sb);
  A._go('scr-list'); A._renderListForTest();
  const t = { win, doc, sb, A, St: A._state, $, q: (s) => doc.querySelector(s) };
  t.akeru = () => { t.q('[data-pay="ivB"]').click(); ok(A._payOpenedForTest(), '前提：入金の かぶせが 開かない'); };
  t.utsu = (gaku) => { const e = $('pay-amt'); e.value = String(gaku); e.dispatchEvent(new win.Event('input', { bubbles: true })); };
  t.osu = () => $('b-pay-add').click();
  t.sum = () => $('pay-sum').textContent.replace(/\s+/g, ' ');
  t.nokori = () => { const m = /残り\s*(（未確認）|[\d,]+ 円)/.exec(t.sum()); return m ? m[1] : t.sum(); };
  t.gyou = () => $('pay-list').querySelectorAll('.pay-row').length;
  t.kuraNoGyou = () => sb.T.pay_receipts.filter((r) => !r.deleted_at).length;
  return t;
}
export const RC = (id, gaku, o) => Object.assign({ id, account_id: 'u1', invoice_id: 'ivB', invoice_no: '202612-002', ymd: '2026-12-10', amount: gaku, method: '振込', memo: '', created_at: '2026-12-10T00:00:00Z', deleted_at: null }, o);
export const YOMI = 'pay_receipts/select';

export async function hashiru(SHIKEN, kw, only) {
  const aka = [];
  for (const [na, fn] of SHIKEN) {
    if (only && !na.startsWith(only)) continue;
    try { await fn(kw); if (!kw) console.log('  ✓ ' + na); }
    catch (e) { aka.push([na, e.message]); if (!kw) console.log('  ✗ ' + na + '\n      ' + e.message); }
  }
  return aka;
}
/** 試験の 台本の 走らせ方（--self-test＝直しを 1つずつ 外して 赤に なるか） */
export async function yaru(SHIKEN, KOWASHI) {
  if (process.argv.includes('--self-test')) {
    let warui = 0;
    for (const k of KOWASHI) {
      const aka = await hashiru(SHIKEN, [k], k.ate);
      /* ★壊す 所が 見つからない 赤は 効いた 事に しない★ */
      const kiita = aka.length === 1 && !/壊す 所が/.test(aka[0][1]); if (!kiita) warui++;
      console.log((kiita ? '  ok  赤に なった ' : '  NG ★赤に ならない★ ') + k.ate + ' ' + k.na + (aka[0] ? '　← ' + aka[0][1].slice(0, 90) : ''));
    }
    console.log(warui ? '★効いていない 試験 ' + warui + '★' : '自己確認 ' + KOWASHI.length + '通り 全部 赤に なる');
    process.exit(warui ? 1 : 0);
  }
  const aka = await hashiru(SHIKEN, null);
  console.log('\n' + (SHIKEN.length - aka.length) + ' passed, ' + aka.length + ' failed');
  process.exit(aka.length ? 1 : 0);
}
