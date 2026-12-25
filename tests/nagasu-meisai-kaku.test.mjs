/* nagasu-meisai-kaku.test.mjs — ★流す 道具の 門番と 数えの 判じ★（純関数・倉庫に 触らない・HAZURE-1） */
import fs from 'node:fs';
import { inspect, hantei, honbun } from '../scripts/nagasu-meisai-kaku.mjs';
const SQL = fs.readFileSync(new URL('../supabase/meisai-kaku.sql', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
let ng = 0; const T = (ok, na) => { console.log((ok ? '  ✓ ' : '  ✗ ') + na); if (!ok) ng++; };
const kae = (a, b) => { if (SQL.split(a).length < 2) throw new Error('字が 無い ' + a); return SQL.replace(a, () => b); };
T(inspect(SQL).ok, '今の sql は 通る');
for (const [na, s] of [
  ['definer', kae('security invoker set', 'security definer set')], ['search_path 無し', kae(" set search_path = ''", '')],
  ['anon に 開ける', kae('to authenticated;', 'to authenticated, anon;')], ['剥がしが 無い', kae('from public, anon', 'from public')],
  ['後ろに 1文 足す', SQL + '\ndrop table public.pay_payslips;'], ['本体で 消す', kae('returning 1)', 'returning 1), z as (delete from public.pay_payslips returning 1)')],
  ['別の 棚に 触る', kae('from public.pay_companies c', 'from public.pay_ledger c')],
]) T(!inspect(s).ok, '門番が 止める：' + na);
const F = { secdef: false, config: 'search_path=""', acl: '{postgres=X/postgres,authenticated=X/postgres,service_role=X/postgres}', src: honbun(SQL) };
T(hantei({ kazu: 1, f: F }, SQL).ok, '決めた 通りは 通る');
for (const [na, d] of [['definer', { secdef: true }], ['anon', { acl: F.acl.replace('{', '{anon=X/postgres,') }], ['PUBLIC', { acl: F.acl.replace('{', '{=X/postgres,') }],
  ['権限が 既定（空）', { acl: '' }], ['authenticated 無し', { acl: '{postgres=X/postgres}' }], ['本体が 違う', { src: 'select true' }]])
  T(!hantei({ kazu: 1, f: { ...F, ...d } }, SQL).ok, '数えが 赤：' + na);
T(!hantei({ kazu: 0, f: null }, SQL).ok && !hantei({ kazu: 2, f: F }, SQL).ok, '数えが 赤：0本・2本');
console.log(ng ? '★赤 ' + ng : 'nagasu-meisai-kaku: 全部 緑'); process.exit(ng ? 1 : 0);
