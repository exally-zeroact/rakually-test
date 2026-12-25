/* nagasu-meisai-kaku.mjs — ★public.meisai_kaku（明細を 確かめてから 書く 関数）を 倉庫へ 流して 数える★（HAZURE-1・2026-12-25）
 *
 *   node scripts/nagasu-meisai-kaku.mjs --kura test --probe    … 読むだけ
 *   node scripts/nagasu-meisai-kaku.mjs --kura test            … 流して 数える
 *   node scripts/nagasu-meisai-kaku.mjs --kura honban --honban … 本番（★2つ 打たないと 動かない★）
 *
 * ★守り★ ① 流すのは supabase/meisai-kaku.sql だけ・門番 inspect に 落ちたら 1字も 流さない ② 道具と sql が commit 済みの 時だけ
 *         ③ 前と 後に 関数を 数える（本数・invoker・search_path・権限・中身の md5） ④ NAGASHITA.md に 試みと 結果を 残す
 * 鍵: ~/.supabase-token。中身は 画面へ 出さない。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { PROD_REF, TEST_REF } from './_souko-ref.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SQL_REL = 'supabase/meisai-kaku.sql', DOUGU_REL = 'scripts/nagasu-meisai-kaku.mjs';
const KURA = { test: TEST_REF, honban: PROD_REF };
const md5 = (s) => crypto.createHash('md5').update(s).digest('hex');
class Stop extends Error {}
function die(m) { console.error('★中止: ' + m); console.log('NAGASU RESULT: NG'); throw new Stop(m); }

export const HIKISU = 'text, uuid, text, text, jsonb, timestamptz, boolean';
export const honbun = (sql) => (String(sql).split('$f$')[1] || '');
/* 門番（純関数）＝文は 3つだけ：この関数を 作る・PUBLIC と anon から 剥がす・authenticated にだけ 開ける */
export function inspect(sql) {
  const why = [], p = String(sql).replace(/--[^\n]*/g, ' ').split('$f$');
  if (p.length !== 3) return { ok: false, why: ['関数の 本体（$f$）が 1つで ない'] };
  const naka = p[1].replace(/\s+/g, ' ').toLowerCase();
  const soto = (p[0] + '#' + p[2]).replace(/\s+/g, ' ').toLowerCase().split(';').map((x) => x.trim()).filter(Boolean);
  const K = 'public.meisai_kaku(' + HIKISU + ')';
  if (soto.length !== 3) why.push('文が 3つで ない（' + soto.length + '）');
  if (!/^create or replace function public\.meisai_kaku\([^)]*\) returns boolean language sql volatile security invoker set search_path = '' as #$/.test(soto[0] || '')) why.push('1文目が 決めた 作り方で ない');
  if (soto[1] !== 'revoke all on function ' + K + ' from public, anon') why.push('2文目が 権限の 剥がしで ない');
  if (soto[2] !== 'grant execute on function ' + K + ' to authenticated') why.push('3文目が authenticated だけの 許しで ない');
  if (/\b(delete|truncate|drop|alter|create|grant|execute)\b/.test(naka)) why.push('本体に 消す・作る 字が 在る');
  const na = [...new Set([...naka.matchAll(/\b(?:public|kyuyo|auth|storage)\.[a-z_]+/g)].map((m) => m[0]))].sort().join(',');
  if (na !== 'public.pay_companies,public.pay_payslips') why.push('本体が 触る 棚が 違う：' + na);
  return { ok: !why.length, why };
}
export const MIRU = "select (select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='meisai_kaku') kazu, "
  + "(select json_build_object('secdef',p.prosecdef,'config',coalesce(array_to_string(p.proconfig,','),''),'acl',coalesce(p.proacl::text,''),'src',p.prosrc) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='meisai_kaku' limit 1) f";
export function hantei(m, sql) {
  const why = [], f = (m && m.f) || {}, acl = String(f.acl || '');
  if (Number(m && m.kazu) !== 1) why.push('関数が ' + (m && m.kazu) + '本');
  if (f.secdef !== false) why.push('invoker で ない');
  if (!/^search_path=(""|)$/.test(f.config || '')) why.push("search_path='' で ない " + f.config);
  if (!acl || /(^|[{,])(anon)?=/.test(acl)) why.push('anon か PUBLIC に 開いている ' + acl);
  if (!/[{,]authenticated=X\//.test(acl)) why.push('authenticated が 呼べない ' + acl);
  if (f.src !== honbun(sql)) why.push('本体が repo の sql と 違う');
  return { ok: !why.length, why };
}

async function q(ref, tok, query, readOnly) {
  const r = await fetch('https://api.supabase.com/v1/projects/' + ref + '/database/query', {
    method: 'POST', headers: { 'User-Agent': 'rakunally-nagasu', Authorization: 'Bearer ' + tok, 'content-type': 'application/json' },
    body: JSON.stringify(readOnly ? { query, read_only: true } : { query }) });
  const t = await r.text();
  if (!r.ok) die('倉庫が 断った（HTTP ' + r.status + '）: ' + t.slice(0, 300));
  return JSON.parse(t);
}

async function main() {
  const has = (k) => process.argv.includes(k), kura = process.argv[process.argv.indexOf('--kura') + 1];
  if (!has('--kura') || !KURA[kura]) die('--kura test か --kura honban を 打ってください');
  if (kura === 'honban' && !has('--honban')) die('本番は --honban も 打ってください（打ち間違い 止め）');
  const tok = JSON.parse(fs.readFileSync(path.join(os.homedir(), '.supabase-token'), 'utf8')).token;
  const sql = fs.readFileSync(path.join(ROOT, SQL_REL), 'utf8').replace(/\r\n/g, '\n');
  const g = inspect(sql); if (!g.ok) die('門番に 落ちた＝1字も 流さない：' + g.why.join(' / '));
  const mita = (m) => (Number(m.kazu) ? md5(m.f.src) : '無し');
  const [m0] = await q(KURA[kura], tok, MIRU, true), h0 = hantei(m0, sql);
  console.log('[' + kura + '] 前 … ' + m0.kazu + '本・' + (h0.ok ? '決めた 通り' : h0.why.join(' / ')));
  if (has('--probe')) { console.log('NAGASU RESULT: PROBE'); return; }
  if (execSync('git status --porcelain -- ' + DOUGU_REL + ' ' + SQL_REL, { cwd: ROOT }).toString().trim()) die('道具か sql が commit されていない＝流さない');
  const dougu = execSync('git log -1 --format=%h -- ' + DOUGU_REL + ' ' + SQL_REL, { cwd: ROOT }).toString().trim();
  if (!dougu) die('道具が commit されていない');
  const kiroku = (dan, ato, sei, kekka) => fs.appendFileSync(path.join(ROOT, 'supabase/NAGASHITA.md'), '| ' + [new Date().toISOString(), kura, dan, 'public.meisai_kaku', mita(m0), ato, '—', sei, md5(sql), dougu, kekka].join(' | ') + ' |\n');
  kiroku('流す（試み）', '—', Number(m0.kazu) + '本', '試み');
  let ochi = ''; try { await q(KURA[kura], tok, sql, false); } catch (e) { ochi = e.message; }
  const [m1] = await q(KURA[kura], tok, MIRU, true), h1 = hantei(m1, sql), ok = !ochi && h1.ok;
  console.log('[' + kura + '] 後 … ' + m1.kazu + '本・' + (h1.ok ? '決めた 通り' : h1.why.join(' / ')) + '・権限 ' + ((m1.f || {}).acl || ''));
  kiroku('流す', mita(m1), m1.f ? 'secdef=' + m1.f.secdef + ';' + m1.f.config + ';acl=' + m1.f.acl : '無し', ok ? 'OK' : 'NG（' + (ochi || h1.why.join('/')).slice(0, 80).replace(/\|/g, '/') + '）');
  console.log('NAGASU RESULT: ' + (ok ? 'OK' : 'NG')); if (!ok) process.exitCode = 1;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch((e) => { if (!(e instanceof Stop)) console.error(e && e.message); process.exitCode = 1; });
