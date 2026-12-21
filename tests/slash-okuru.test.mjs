/**
 * slash-okuru … 末尾の / 無し（/seikyu・/kyuyo）で開いた客が壊れた画面を見ないか
 *
 *  なぜ（2026-12-22 測った）：/seikyu は 200 を返すが、頁の中の相対の参照（lib/… css/…）が
 *  /lib/… を指し、seikyu 24/49・kyuyo 45/66 本が 404 になり画面が壊れていた。
 *  直し＝vercel.json の redirects で /<頁> → /<頁>/ へ 308（permanent）で送る。
 *  この試験は「一番上のフォルダで index.html を持つ物は全部、送り先が在る」を数える。
 *  頁を足して送りを忘れたら赤。
 *
 *  node tests/slash-okuru.test.mjs            … 本物を数える
 *  node tests/slash-okuru.test.mjs --self-test … わざと送りを抜いて赤になるか
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function check(pages, vercel) {
  const reds = [];
  const reds_ = (vercel && Array.isArray(vercel.redirects)) ? vercel.redirects : [];
  for (const p of pages) {
    const hit = reds_.find(r => r.source === '/' + p);
    if (!hit) { reds.push(`/${p} に送り先が無い`); continue; }
    if (hit.destination !== '/' + p + '/') reds.push(`/${p} の送り先が /${p}/ でない（${hit.destination}）`);
    if (hit.permanent !== true) reds.push(`/${p} の送りが permanent（308）でない`);
  }
  return reds;
}

function pagesOf(root) {
  return fs.readdirSync(root, { withFileTypes: true })
    .filter(d => d.isDirectory() && !d.name.startsWith('.') && !['node_modules', 'tests', 'scripts', 'tools', 'lib', 'img', 'css', 'js'].includes(d.name))
    .filter(d => fs.existsSync(path.join(root, d.name, 'index.html')))
    .map(d => d.name).sort();
}

if (process.argv.includes('--self-test')) {
  const ok = { redirects: [{ source: '/a', destination: '/a/', permanent: true }] };
  const t = [
    [check(['a'], ok).length === 0, '揃っていれば緑'],
    [check(['a', 'b'], ok).length === 1, '送りが無い頁で赤'],
    [check(['a'], { redirects: [{ source: '/a', destination: '/x/', permanent: true }] }).length === 1, '送り先違いで赤'],
    [check(['a'], { redirects: [{ source: '/a', destination: '/a/', permanent: false }] }).length === 1, '307 で赤'],
    [check(['a'], {}).length === 1, 'redirects 無しで赤'],
  ];
  let bad = 0;
  for (const [c, n] of t) { console.log(`  ${c ? '✓' : '✗'} ${n}`); if (!c) bad++; }
  console.log(`self-test: ${t.length - bad} passed, ${bad} failed`);
  process.exit(bad ? 1 : 0);
}

const pages = pagesOf(ROOT);
const vercel = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8'));
const reds = check(pages, vercel);
console.log(`[slash-okuru] 見た頁: ${pages.length}件（${pages.join(' / ')}）`);
if (!pages.length) { console.log('  ✗ 頁が0件＝空振り'); process.exit(1); }
for (const r of reds) console.log('  ✗ ' + r);
console.log(reds.length ? `赤 ${reds.length}` : '  ✓ 全頁 / 無しから / 付きへ 308');
process.exit(reds.length ? 1 : 0);
