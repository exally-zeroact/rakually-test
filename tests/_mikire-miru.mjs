/* _mikire-miru.mjs — ★見切れの 物差し（MIRU）★。tests/mikire-zen.mjs と kyuyo/tests/meisai-haba.mjs が 読む 部品（写しを 作らない）。
   効きは mikire-zen.mjs --self-test が 確かめる。 */
/* ★物差し★（ブラウザの 中で 走る）。返す＝[{ k: 種類, t: 字, n: 数 }] */
export function MIRU() {
  const de = document.documentElement, vw = de.clientWidth, out = [];
  const YURUSU_HYO = '.lines-scroll, #view-cho';
  const cv = document.createElement('canvas').getContext('2d');
  const haba = (s, cs) => { cv.font = [cs.fontStyle, cs.fontWeight, cs.fontSize, cs.fontFamily].join(' '); return cv.measureText(s).width + (parseFloat(cs.letterSpacing) || 0) * s.length; };
  const ji = (el) => ((/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName) ? (el.placeholder || el.id || '') : el.textContent) || '').trim().replace(/\s+/g, ' ').slice(0, 24);
  const na = (el) => el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (el.classList.length ? '.' + Array.from(el.classList).slice(0, 2).join('.') : '');
  const nuke = (k, el, n) => out.push({ k, t: ji(el), n, s: na(el) + (el.parentElement ? ' < ' + na(el.parentElement) : '') });
  const jibun = (el) => Array.from(el.childNodes).filter((x) => x.nodeType === 3).map((x) => x.textContent).join('').trim();
  for (const el of document.querySelectorAll('body *')) {
    if (/^(SCRIPT|STYLE)$/.test(el.tagName)) continue;
    const r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) continue;
    const cs = getComputedStyle(el); if (cs.visibility !== 'visible' || cs.display === 'none') continue;
    if (el.closest(YURUSU_HYO)) continue;
    /* 画面の 外（自分で 横に 動く 箱の 中は 除く） */
    if ((r.right > vw + 1 || r.left < -1) && (jibun(el) || /^(BUTTON|INPUT|SELECT|A)$/.test(el.tagName))) {
      let a = el.parentElement, kiru = false;
      while (a && a !== document.body) { const ac = getComputedStyle(a); if (/auto|scroll|hidden|clip/.test(ac.overflowX)) { kiru = true; break; } a = a.parentElement; }
      if (!kiru) nuke('画面の外', el, 'L' + Math.round(r.left) + ' R' + Math.round(r.right) + ' 幅' + vw);
    }
    /* 字が 箱で 切れる（… を 含む）。★title に 全部 在る 時だけ 許す★ */
    const t = jibun(el);
    if (t && !/^(INPUT|SELECT|TEXTAREA|BUTTON)$/.test(el.tagName)) {
      const kakusu = /hidden|clip/.test(cs.overflowX) || cs.textOverflow === 'ellipsis';
      if (kakusu && el.scrollWidth > el.clientWidth + 1 && !(el.title && el.title.trim() === el.textContent.trim())) nuke('字が切れる', el, el.clientWidth + '<' + el.scrollWidth);
    }
    /* 1字ずつ 縦に 割れる */
    if (!el.children.length) { const tt = (el.textContent || '').trim(), f = parseFloat(cs.fontSize) || 12;
      if (tt.length >= 2 && r.width < f * 1.6 - 1e-9 && r.height > f * 2.4 + 1e-9) nuke('縦に割れる', el, Math.round(r.width) + 'x' + Math.round(r.height)); }
    /* 欄 */
    if ((el.tagName === 'INPUT' && /^(text|email|password|search|tel|url|number|)$/.test(el.type)) || el.tagName === 'TEXTAREA') {
      const naka = el.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
      if (el.placeholder && haba(el.placeholder, cs) > naka + 1) nuke('見本の字', el, Math.round(naka) + '<' + Math.round(haba(el.placeholder, cs)));
      if (el.tagName === 'INPUT' && el.value && el.value.length <= 12 && el.type !== 'password' && haba(el.value, cs) > naka + 1) nuke('値が切れる', el, el.value);
      if (naka < 16) nuke('欄が潰れる', el, Math.round(naka));
    }
    /* ★透明に して 札（.sel-show＝字を 折り返して 見せる）の 上に 重ねた 選ぶ欄は 札の 方を 数える★（給与の 銀行・12-08）。札が 無い 透明は 今まで通り 数える */
    const fudaAri = el.tagName === 'SELECT' && parseFloat(cs.opacity) === 0 && el.parentElement && Array.from(el.parentElement.children).some((x) => x !== el && x.classList.contains('sel-show') && x.getBoundingClientRect().width >= 1);
    if (el.tagName === 'SELECT' && !fudaAri && el.selectedIndex >= 0 && el.options[el.selectedIndex]) {
      const naka = el.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0), s = el.options[el.selectedIndex].text;
      if (haba(s, cs) > naka + 1 + (cs.appearance === 'none' ? 0 : -18)) nuke('選ぶ字が切れる', el, s.slice(0, 14));
    }
    /* ボタン */
    if (el.tagName === 'BUTTON' || el.getAttribute('role') === 'button') {
      if (el.tagName === 'BUTTON' && el.scrollWidth > el.clientWidth + 1) nuke('ボタンの字がはみ出す', el, el.clientWidth + '<' + el.scrollWidth);
      else if (el.textContent.trim()) { const rg = document.createRange(); rg.selectNodeContents(el); const tr = rg.getBoundingClientRect();
        if (tr.width && (tr.right > r.right + 1 || tr.left < r.left - 1)) nuke('ボタンの字がはみ出す', el, 'R' + Math.round(tr.right) + '>' + Math.round(r.right)); }
      const tt = (el.textContent || '').trim();
      if (!el.children.length && tt.length >= 2) {
        const lh = parseFloat(cs.lineHeight) || (parseFloat(cs.fontSize) || 14) * 1.4;
        const pad = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0) + (parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.borderBottomWidth) || 0);
        if (r.height > pad + lh * 1.9) nuke('ボタンが2行に割れる', el, Math.round(r.width) + 'x' + Math.round(r.height));
      }
    }
  }
  const over = de.scrollWidth - de.clientWidth;
  if (over > 1) out.push({ k: 'はみ出し', t: 'html', n: over + 'px' });
  return out;
}
