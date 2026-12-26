/* ★設定 ▸ 紙の様式で 様式 id を 選ぶ＝客と 同じに 型と［No.］［備考］［控除］の 釦を 押す★（TPL-KIRIKAE・2026-12-21）
 * 前は 6枚の 札（#s-tpl [data-tpl=id]）を 1回 押していた。
 * host＝部品の 置き場（取引先は '#s-pt-tpl'・TPL-AITE 2026-12-26）
 * 返り＝押せたか（釦が 1つでも 無ければ false＝空振りを 緑に しない） */
export function kumiNi(doc, TPL, id, host = '#s-tpl') {
  const c = TPL.kumiOf(id);
  if (TPL.kumiId(c) !== id) return false;
  const sels = ['[data-tk-kata="' + c.kata + '"]',
    '[data-tk-sw="no"][data-v="' + (c.no ? 1 : 0) + '"]',
    '[data-tk-sw="memo"][data-v="' + (c.memo ? 1 : 0) + '"]',
    '[data-tk-sw="koujo"][data-v="' + (c.koujo ? 1 : 0) + '"]'];
  for (const s of sels) {
    const b = doc.querySelector(host + ' ' + s);
    if (!b || b.disabled) return false;
    b.click();
  }
  return true;
}
/** 24通りを 全部 押して 見本（srcdoc）を 集める */
export function kumiZenbu(doc) {
  const out = [];
  for (const k of ['hin', 'kou', 'kin']) for (const no of ['1', '0']) for (const memo of ['1', '0']) for (const koujo of ['1', '0']) {
    for (const s of ['[data-tk-kata="' + k + '"]', '[data-tk-sw="no"][data-v="' + no + '"]',
      '[data-tk-sw="memo"][data-v="' + memo + '"]', '[data-tk-sw="koujo"][data-v="' + koujo + '"]']) {
      const b = doc.querySelector('#s-tpl ' + s); if (b) b.click();
    }
    const f = doc.querySelector('#s-tpl .tk-shot iframe');
    out.push((f && f.getAttribute('srcdoc')) || '');
  }
  return out;
}
