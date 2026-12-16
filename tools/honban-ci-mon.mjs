#!/usr/bin/env node
/* honban-ci-mon.mjs — ★押す前の 門の 正式な 口 HONBAN_CI★（2026-12-17）
 * ============================================================================
 * ★なぜ 在るか（測った）★
 *   本番 push ab6a4df（見切れ）の 押す前の 網（tools/oshu-mae.mjs・346段）が
 *   ★途中の 空きメモリ 不足で 3回 止まった★（空き 4.4〜4.9GB → 0.79〜0.89GB・赤0）。
 *   取り残しの WebKit（親の 死んだ 30個）は 止められない＝手元の 網は 落ち続ける。
 *   ⇒ ★重い 段は GitHub の CI に 回させ、門は「★押す commit そのもの★の CI 緑」を 受ける★。
 *   ★門を だまさない★（12-05 司さん）＝--no-verify なし・頭を 偽らない・この 口が 自分で gh を 引いて 確かめる。
 *
 * ★使い方★（hooks/pre-push が 呼ぶ。HONBAN_CI が 無ければ 呼ばれない＝今までと 同じ）
 *   1  HONBAN_CI=eda  git push origin <sha>:refs/heads/honban-ci/<sha12>
 *   2  gh workflow run ci.yml --ref honban-ci/<sha12>   … 終わるまで 待つ
 *      gh workflow run webkit.yml --ref honban-ci/<sha12> … ★1本ずつ★（kuchi と 同じ concurrency の 組＝同時だと 片方が 消される）
 *   3  HONBAN_CI=main git push origin <sha>:main
 *   4  HONBAN_CI=eda  git push origin --delete honban-ci/<sha12>
 *   rakually-test にも 同じ 口（gh は ★押す 先の repo★ だけを 見る）。
 *
 * ★終わり値★ 0＝合格（網を 回さない）／2＝この 口の 外（訳を 全部 出して いつもの 網へ）／1＝軽い 検査が 赤（止める）
 *   ★迷ったら 2★（緑に 倒さない）。
 *
 * ★main の 口が 見る 物（全部）★
 *   ⑴ 押す 先の URL が exally-zeroact/rakually か rakually-test（★末尾まで 固定★）
 *   ⑵ 1行だけ・refs/heads/main・作る／消すで ない
 *   ⑶ 遠くの main を 引き直し＝渡された remote_sha が 今の 頭／remote_sha は local_sha の 祖先（force は 2）
 *   ⑷ ★workflow の 見張り★ … `git diff remote local -- .github/workflows/` が
 *        消す 行 0 ＋ 足す 行が 次の 形だけ：`- name:` `run:` `if: ${{ !cancelled() }}` `#…` `- '<道>'` 空行
 *      ＝手元の 網は run: しか 読まない／GitHub は if・continue-on-error・needs・env を 守る
 *        ⇒ それらを 足すと CI だけ 軽く なる（12-17 taiketsu S1）＝★網も 回す 足し方だけ 通す★
 *   ⑸ gh：押す repo の ci.yml と webkit.yml（★道で 選ぶ★）の head_sha == local_sha の 一番 新しい 走りが
 *        completed かつ success（走りが 無い・走り中・赤・gh が 読めない＝2）
 *   ⑹ 軽い 検査（★押す sha の 木で★）：supa-config の 向き（★押す 先の URL で 判じる★）・焼き印 --check・stamp.test
 *
 *   node tools/honban-ci-mon.mjs --self-test   … 偽の gh と 仮の repo で 全部の 道を 試す
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { au, urlOf } from '../tests/supa-config-env-matches-repo.test.mjs';
import { envOf } from '../scripts/repo-env.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const ZERO = /^0{40}$/;
const OWNER = 'exally-zeroact';

/* ⑴ 押す 先の repo＝'rakually' | 'rakually-test' | null（★末尾まで 固定★） */
export function repoOf(url) {
  const m = String(url || '').trim().match(/^(?:https:\/\/github\.com\/|git@github\.com:)exally-zeroact\/(rakually|rakually-test)(?:\.git)?\/?$/);
  return m ? m[1] : null;
}

/* 押す 物の 名簿（標準入力）＝「local_ref local_sha remote_ref remote_sha」 */
export function parseLines(txt) {
  return String(txt || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean).map(s => {
    const [lref, lsha, rref, rsha] = s.split(/\s+/);
    return { lref, lsha, rref, rsha };
  });
}

/* ⑷ workflow の 見張り。diffText＝git diff の 出し */
const YOSHI = [
  /^- name:\s/, /^run:\s+[^|>\s]/, /^if: \$\{\{ !cancelled\(\) \}\}$/, /^#/, /^- '[^']+'$/, /^$/,
];
export function workflowGuard(diffText) {
  const bad = [];
  for (const line of String(diffText || '').split(/\r?\n/)) {
    if (line.startsWith('+++') || line.startsWith('---')) continue;
    if (line.startsWith('-')) { bad.push('消す行: ' + line); continue; }
    if (!line.startsWith('+')) continue;
    const body = line.slice(1).trim();
    if (!YOSHI.some(re => re.test(body))) bad.push('許さない足し: ' + line);
  }
  return { ok: bad.length === 0, bad };
}

/* ⑸ 走りの 判じ。runs＝gh api …/workflows/<file>/runs?head_sha= の workflow_runs */
export function runOk(runs, sha, file) {
  const mine = (runs || []).filter(r => r && r.head_sha === sha);
  if (!mine.length) return { ok: false, naze: file + ' の 走りが 無い（head_sha=' + sha.slice(0, 12) + '）' };
  mine.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)) || (b.run_attempt || 0) - (a.run_attempt || 0));
  const r = mine[0];
  if (r.status !== 'completed') return { ok: false, naze: file + ' が 走り中（' + r.status + '・' + r.id + '）' };
  if (r.conclusion !== 'success') return { ok: false, naze: file + ' が ' + r.conclusion + '（' + r.id + '）' };
  return { ok: true, naze: file + ' success ' + r.id + ' ' + (r.html_url || '') };
}

/* eda の 口 */
export function judgeEda(repo, lines) {
  const naze = [];
  if (!repo) naze.push('押す 先が rakually／rakually-test で ない');
  if (!lines.length) naze.push('押す 物が 無い');
  for (const l of lines) {
    const m = String(l.rref).match(/^refs\/heads\/honban-ci\/([0-9a-f]{12})$/);
    if (!m) { naze.push('枝の 名が honban-ci/<sha12> で ない: ' + l.rref); continue; }
    if (ZERO.test(l.lsha)) continue;                         /* 消す */
    if (!ZERO.test(l.rsha)) naze.push('作る 押しで ない（もう 在る 枝）: ' + l.rref);
    if (!String(l.lsha).startsWith(m[1])) naze.push('枝の 名の sha と 押す sha が 違う: ' + l.rref + ' ← ' + l.lsha);
  }
  return { ok: naze.length === 0, naze };
}

/* main の 形（⑵）だけ。git も gh も 使わない */
export function judgeMainShape(repo, lines) {
  const naze = [];
  if (!repo) naze.push('押す 先が rakually／rakually-test で ない');
  if (lines.length !== 1) naze.push('押す 物が 1行で ない（' + lines.length + '行）');
  const l = lines[0] || {};
  if (l.rref !== 'refs/heads/main') naze.push('先が refs/heads/main で ない: ' + l.rref);
  if (!l.lsha || ZERO.test(l.lsha)) naze.push('消す 押し');
  if (!l.rsha || ZERO.test(l.rsha)) naze.push('main を 作る 押し（遠くに main が 無い）');
  return { ok: naze.length === 0, naze };
}

function git(cwd, args, opt = {}) {
  return execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opt });
}
function gitOk(cwd, args) {
  return spawnSync('git', ['-C', cwd, ...args], { stdio: 'ignore' }).status === 0;
}

/* ⑶⑷ git で 見る 所。cwd＝repo */
export function judgeMainGit(cwd, url, l) {
  const naze = [];
  let head = '';
  try { git(cwd, ['fetch', '-q', url, 'main']); head = git(cwd, ['rev-parse', 'FETCH_HEAD']).trim(); }
  catch (e) { naze.push('遠くの main を 引けない: ' + String(e.message).split('\n')[0]); return { ok: false, naze }; }
  if (head !== l.rsha) naze.push('遠くの 頭が 動いた（今 ' + head.slice(0, 12) + '／渡された ' + String(l.rsha).slice(0, 12) + '）');
  if (!gitOk(cwd, ['merge-base', '--is-ancestor', l.rsha, l.lsha])) naze.push('早送りで ない（force）');
  let d = '';
  try { d = git(cwd, ['diff', l.rsha, l.lsha, '--', '.github/workflows/']); }
  catch (e) { naze.push('workflow の 差分を 読めない'); return { ok: false, naze }; }
  const g = workflowGuard(d);
  if (!g.ok) naze.push('★workflow の 見張り★ ' + g.bad.length + '行: ' + g.bad.slice(0, 5).join(' ／ '));
  return { ok: naze.length === 0, naze };
}

/* ⑸ gh を 引く。★偽の gh は 自己確認の 中から だけ 差す（12-17 taiketsu 止め2＝環境変数で 受けると 押す 人が 手書きの JSON で 網を 飛ばせた）★ */
let FAKE_GH = null;
export function ghRuns(repo, file, sha) {
  if (FAKE_GH) {
    const j = JSON.parse(fs.readFileSync(FAKE_GH, 'utf8'));
    return (j[file] || {}).workflow_runs || [];
  }
  const out = execFileSync('gh', ['api', 'repos/' + OWNER + '/' + repo + '/actions/workflows/' + file + '/runs?head_sha=' + sha + '&per_page=50'],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  return JSON.parse(out).workflow_runs || [];
}
export function judgeRuns(repo, sha) {
  const naze = []; const iu = [];
  for (const f of ['ci.yml', 'webkit.yml']) {
    let runs;
    try { runs = ghRuns(repo, f, sha); } catch (e) { naze.push('gh が 読めない（' + f + '）: ' + String(e.message).split('\n')[0]); continue; }
    const r = runOk(runs, sha, f);
    (r.ok ? iu : naze).push(r.naze);
  }
  return { ok: naze.length === 0, naze, iu };
}

/* ⑹ 軽い 検査（押す sha の 木で）。赤＝{ok:false} */
export function karui(cwd, repo, sha) {
  const naze = [];
  let src = '';
  try { src = git(cwd, ['show', sha + ':js/supa-config.js']); } catch { naze.push('押す sha の js/supa-config.js を 読めない'); }
  if (src) { const r = au(repo, envOf(src), urlOf(src)); if (!r.ok) naze.push('supa-config の 向き: ' + r.naze); }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'honban-ci-'));
  const wt = path.join(tmp, 'w');
  try {
    git(cwd, ['worktree', 'add', '-q', '--detach', wt, sha]);
    for (const a of [['scripts/stamp-build.mjs', '--check'], ['tests/stamp.test.mjs']]) {
      const p = spawnSync(process.execPath, a, { cwd: wt, encoding: 'utf8' });
      if (p.status !== 0) naze.push('赤: node ' + a.join(' ') + '\n' + String(p.stdout || '').slice(-600) + String(p.stderr || '').slice(-300));
    }
  } catch (e) { naze.push('押す sha の 木を 出せない: ' + String(e.message).split('\n')[0]); }
  finally {
    try { git(cwd, ['worktree', 'remove', '--force', wt]); } catch { /* 下で 消す */ }
    fs.rmSync(tmp, { recursive: true, force: true });
    try { git(cwd, ['worktree', 'prune']); } catch { /* 無害 */ }
  }
  return { ok: naze.length === 0, naze };
}

function hiku(mode, url, stdinTxt, cwd) {
  const repo = repoOf(url);
  const lines = parseLines(stdinTxt);
  console.log('[honban-ci] HONBAN_CI=' + mode + ' 先=' + (repo || url) + ' 行=' + lines.length);
  if (mode === 'eda') {
    const r = judgeEda(repo, lines);
    if (!r.ok) { r.naze.forEach(s => console.log('  ✗ ' + s)); return 2; }
    console.log('  ✓ honban-ci の 枝を 作る／消す だけ（本番には 届かない・CI を 回す ため）'); console.log('[honban-ci] GOUKAKU'); return 0;
  }
  if (mode !== 'main') { console.log('  ✗ HONBAN_CI は eda か main（' + mode + '）'); return 2; }
  const s = judgeMainShape(repo, lines);
  if (!s.ok) { s.naze.forEach(x => console.log('  ✗ ' + x)); return 2; }
  const l = lines[0];
  const g = judgeMainGit(cwd, url, l);
  if (!g.ok) { g.naze.forEach(x => console.log('  ✗ ' + x)); return 2; }
  console.log('  ✓ 早送り・頭は 今の 物・workflow の 見張り 合格');
  const r = judgeRuns(repo, l.lsha);
  r.iu.forEach(x => console.log('  ✓ ' + x));
  if (!r.ok) { r.naze.forEach(x => console.log('  ✗ ' + x)); return 2; }
  const k = karui(cwd, repo, l.lsha);
  if (!k.ok) { k.naze.forEach(x => console.log('  ✗ ' + x)); return 1; }
  console.log('  ✓ 軽い 検査（supa-config の 向き・焼き印・stamp.test）');
  console.log('[honban-ci] GOUKAKU');
  return 0;
}

/* ============================== 自己確認 ============================== */
function selfTest() {
  let ng = 0;
  const iu = (name, ok) => { console.log((ok ? '  ✓ ' : '  ✗ ') + name); if (!ok) ng++; };
  const S1 = 'a'.repeat(40), S2 = 'b'.repeat(40), Z = '0'.repeat(40);
  const P = 'https://github.com/exally-zeroact/rakually.git', T = 'https://github.com/exally-zeroact/rakually-test';
  iu('URL＝本番', repoOf(P) === 'rakually');
  iu('URL＝テスト（本番に 前方一致 させない）', repoOf(T) === 'rakually-test');
  iu('URL＝似た 名は 外', repoOf('https://github.com/exally-zeroact/rakually-test2') === null && repoOf('https://github.com/x/rakually') === null);
  /* eda */
  const sha = 'abcdef012345' + '6'.repeat(28);
  iu('eda 作る＝0', judgeEda('rakually', [{ rref: 'refs/heads/honban-ci/abcdef012345', lsha: sha, rsha: Z }]).ok);
  iu('eda 消す＝0', judgeEda('rakually', [{ rref: 'refs/heads/honban-ci/abcdef012345', lsha: Z, rsha: sha }]).ok);
  iu('eda 名と sha 違い＝2', !judgeEda('rakually', [{ rref: 'refs/heads/honban-ci/abcdef012345', lsha: S1, rsha: Z }]).ok);
  iu('eda main へ＝2', !judgeEda('rakually', [{ rref: 'refs/heads/main', lsha: sha, rsha: S2 }]).ok);
  iu('eda 枝＋main 混ぜ＝2', !judgeEda('rakually', [{ rref: 'refs/heads/honban-ci/abcdef012345', lsha: sha, rsha: Z }, { rref: 'refs/heads/main', lsha: sha, rsha: S2 }]).ok);
  iu('eda 在る 枝へ 上書き＝2', !judgeEda('rakually', [{ rref: 'refs/heads/honban-ci/abcdef012345', lsha: sha, rsha: S2 }]).ok);
  iu('eda 先が 違う repo＝2', !judgeEda(null, [{ rref: 'refs/heads/honban-ci/abcdef012345', lsha: sha, rsha: Z }]).ok);
  /* main の 形 */
  iu('main 1行＝形 合格', judgeMainShape('rakually', [{ rref: 'refs/heads/main', lsha: S1, rsha: S2 }]).ok);
  iu('main 2行＝2', !judgeMainShape('rakually', [{ rref: 'refs/heads/main', lsha: S1, rsha: S2 }, { rref: 'refs/tags/x', lsha: S1, rsha: Z }]).ok);
  iu('main 消す＝2', !judgeMainShape('rakually', [{ rref: 'refs/heads/main', lsha: Z, rsha: S2 }]).ok);
  iu('main 以外の 枝＝2', !judgeMainShape('rakually', [{ rref: 'refs/heads/x', lsha: S1, rsha: S2 }]).ok);
  /* 走り */
  const ok = { head_sha: S1, status: 'completed', conclusion: 'success', created_at: '2026-12-17T01:00:00Z', id: 1 };
  iu('走り success＝合格', runOk([ok], S1, 'ci.yml').ok);
  iu('走り 無し＝2', !runOk([], S1, 'ci.yml').ok);
  iu('別の sha の 走り＝2', !runOk([{ ...ok, head_sha: S2 }], S1, 'ci.yml').ok);
  iu('走り中＝2', !runOk([{ ...ok, status: 'in_progress', conclusion: null }], S1, 'ci.yml').ok);
  iu('赤＝2', !runOk([{ ...ok, conclusion: 'failure' }], S1, 'ci.yml').ok);
  iu('新しい 方が 赤なら 古い 緑を 使わない＝2', !runOk([ok, { ...ok, id: 2, created_at: '2026-12-17T02:00:00Z', conclusion: 'failure' }], S1, 'ci.yml').ok);
  iu('cancelled＝2', !runOk([{ ...ok, conclusion: 'cancelled' }], S1, 'ci.yml').ok);
  /* workflow の 見張り */
  const mikire = [
    '+++ b/.github/workflows/ci.yml',
    "+      - name: ★細いスマホで見切れ0（段1）", '+        run: node tests/mikire-zen.mjs --bu=1',
    "+      - 'tests/mikire-zen.mjs'", '+      # ★注★', '+        if: ${{ !cancelled() }}', '+',
  ].join('\n');
  iu('見切れの 形の 足し＝合格', workflowGuard(mikire).ok);
  iu('continue-on-error＝2', !workflowGuard('+        continue-on-error: true').ok);
  iu('if: false＝2', !workflowGuard('+        if: false').ok);
  iu('if: always() 以外の if＝2', !workflowGuard("+        if: github.ref == 'refs/heads/main'").ok);
  iu('消す 行＝2', !workflowGuard('-        run: node tests/x.mjs').ok);
  iu('env 足し＝2', !workflowGuard('+        env:').ok && !workflowGuard('+          SKIP: 1').ok);
  iu('needs 足し＝2', !workflowGuard('+    needs: [a]').ok);
  iu('flow 形式で run に 見せる＝2', !workflowGuard('+      - { name: x, run: y, continue-on-error: true }').ok);
  iu('複数行の run（| と >）＝2', !workflowGuard('+        run: |').ok && !workflowGuard('+        run: >-').ok);
  /* 仮の repo で 早送り・頭・workflow */
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'honban-ci-st-'));
  try {
    const far = path.join(tmp, 'far.git'), me = path.join(tmp, 'me');
    execFileSync('git', ['init', '-q', '--bare', '-b', 'main', far]);
    execFileSync('git', ['init', '-q', '-b', 'main', me]);
    const G = (...a) => git(me, ['-c', 'user.email=t@example.invalid', '-c', 'user.name=t', ...a]).trim();
    fs.mkdirSync(path.join(me, '.github/workflows'), { recursive: true });
    fs.writeFileSync(path.join(me, '.github/workflows/ci.yml'), 'jobs:\n  a:\n    steps:\n      - name: x\n        run: node x.mjs\n');
    G('add', '-A'); G('commit', '-q', '-m', 'base'); const base = G('rev-parse', 'HEAD');
    G('push', '-q', far, 'main');
    fs.appendFileSync(path.join(me, '.github/workflows/ci.yml'), '      - name: y\n        run: node y.mjs\n');
    G('commit', '-q', '-am', 'add step'); const good = G('rev-parse', 'HEAD');
    iu('仮 repo：足すだけ＝合格', judgeMainGit(me, far, { rsha: base, lsha: good }).ok);
    fs.appendFileSync(path.join(me, '.github/workflows/ci.yml'), '        continue-on-error: true\n');
    G('commit', '-q', '-am', 'coe'); const bad = G('rev-parse', 'HEAD');
    iu('仮 repo：continue-on-error＝2', !judgeMainGit(me, far, { rsha: base, lsha: bad }).ok);
    iu('仮 repo：渡された 頭が 古い＝2', !judgeMainGit(me, far, { rsha: good, lsha: bad }).ok);
    G('checkout', '-q', '-b', 'side', base);
    fs.writeFileSync(path.join(me, 'z.txt'), 'z'); G('add', '-A'); G('commit', '-q', '-m', 'side'); const side = G('rev-parse', 'HEAD');
    G('push', '-q', '-f', far, good + ':refs/heads/main');
    iu('仮 repo：早送りで ない（force）＝2', !judgeMainGit(me, far, { rsha: good, lsha: side }).ok);
  } catch (e) { iu('仮 repo を 作れた（' + String(e.message).split('\n')[0] + '）', false); }
  finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  /* hook の 繋ぎ（字で 見る）＝2 なら 網へ／1 なら 止める／set -e で 2 が 止めに 化けない */
  const hook = fs.readFileSync(path.join(ROOT, 'hooks/pre-push'), 'utf8');
  const blk = hook.slice(hook.indexOf('HONBAN_CI'));
  iu('hook：HONBAN_CI の 時だけ 呼ぶ', /if \[ -n "\$\{?HONBAN_CI\}?" \]/.test(hook));
  iu('hook：set +e で rc を 受ける', /set \+e[\s\S]*honban-ci-mon\.mjs[\s\S]*rc=\$\?[\s\S]*set -e/.test(blk));
  iu('hook：0 なら exit 0／2 以外は exit 1', /\$rc" -eq 0[\s\S]*exit 0[\s\S]*\$rc" -ne 2[\s\S]*exit 1/.test(blk));
  iu('hook：その後に いつもの 網が 残る', hook.indexOf('honban-ci-mon.mjs') < hook.lastIndexOf('tools/oshu-mae.mjs --sha-stdin'));
  /* 偽の gh で 走りの 束 */
  const fake = path.join(os.tmpdir(), 'honban-ci-fake-' + process.pid + '.json');
  try {
    fs.writeFileSync(fake, JSON.stringify({ 'ci.yml': { workflow_runs: [ok] }, 'webkit.yml': { workflow_runs: [ok] } }));
    FAKE_GH = fake;
    iu('偽 gh：ci＋webkit 緑＝合格', judgeRuns('rakually', S1).ok);
    fs.writeFileSync(fake, JSON.stringify({ 'ci.yml': { workflow_runs: [ok] } }));
    iu('偽 gh：webkit 無し＝2', !judgeRuns('rakually', S1).ok);
    fs.writeFileSync(fake, '{');
    iu('偽 gh：読めない＝2', !judgeRuns('rakually', S1).ok);
  } finally { FAKE_GH = null; fs.rmSync(fake, { force: true }); }
  iu('偽 gh：環境変数で 偽の 走りを 受けない（止め2）', !/process\.env\.HONBAN_CI_GH/.test(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('/* ====').slice(0, -1).join('')));
  iu('hook：合格の 印 GOUKAKU が 無い 0 は 網へ（止め1）', /grep -qx '\\\[honban-ci\\\] GOUKAKU'/.test(blk) && /rc=2/.test(blk));
  /* ★リンク越しに 起動しても 本体が 走る（止め1）★＝ROOT への リンク（Windows は junction）から HONBAN_CI=main・空の 名簿で 起動＝出しが 在り 2 */
  const lt = fs.mkdtempSync(path.join(os.tmpdir(), 'honban-ci-ln-'));
  try {
    const ln = path.join(lt, 'r'); fs.symlinkSync(ROOT, ln, 'junction');
    const p = spawnSync(process.execPath, [path.join(ln, 'tools', 'honban-ci-mon.mjs'), 'origin', 'https://github.com/exally-zeroact/rakually.git'],
      { input: '', encoding: 'utf8', env: { ...process.env, HONBAN_CI: 'main' } });
    iu('リンク越し 起動：本体が 走り 2（rc=' + p.status + '）', p.status === 2 && /\[honban-ci\]/.test(p.stdout || ''));
  } catch (e) { iu('リンク越し 起動を 試せた（' + String(e.message).split('\n')[0] + '）', false); }
  finally { try { fs.unlinkSync(path.join(lt, 'r')); } catch { /* 無い */ } fs.rmSync(lt, { recursive: true, force: true }); }
  /* 軽い 検査の 赤 */
  iu('supa-config：本番へ テストの 向き＝赤', !au('rakually', 'test', 'https://' + 'x'.repeat(20) + '.supabase.co').ok);
  console.log(ng ? '\n★自己確認 ' + ng + '件 おかしい★' : '\n自己確認 OK（わざと 外すと 2／1 に なる）');
  return ng ? 1 : 0;
}

/* ★起動の 判じは 実の 道で 比べる（12-17 taiketsu 止め1＝リンク／junction 越しだと 偽に なり 何も せず 0 で 抜けていた）★ */
function jitsu(p) { try { return fs.realpathSync.native(p).toLowerCase(); } catch { return path.resolve(p).toLowerCase(); } }
if (process.argv[1] && jitsu(process.argv[1]) === jitsu(fileURLToPath(import.meta.url))) {
  if (process.argv.includes('--self-test')) process.exit(selfTest());
  const mode = process.env.HONBAN_CI || '';
  const url = process.argv[3] || process.argv[2] || '';
  const stdinTxt = fs.readFileSync(0, 'utf8');
  let rc = 2;
  try { rc = hiku(mode, url, stdinTxt, process.cwd()); }
  catch (e) { console.log('  ✗ 口の 中で 落ちた＝2: ' + String(e.message).split('\n')[0]); rc = 2; }
  process.exit(rc);
}
