-- meisai-kaku.sql ★給与の 明細 1行を「確かめてから 書く」を 1文で する 関数★（HAZURE-1・2026-12-25）
-- なぜ：古い 画面の 自動の 保存（下書き）が、別の 端末で 確定した 明細を 古い 額・未確定に 戻していた。
--       読む→比べる→書く を 画面で すると、間に 確定が 入る。★倉庫の 中の 1文で 見て 書く★。
-- p_mamoru＝true の 時だけ：今の 行が 確定で、会社の 確定の 印も 在る なら 書かない（返り false）。
--           false／null … 今までの upsert と 同じ（無条件）。
-- security invoker ＝ RLS は 今の まま 効く（違う 人の 口・行は 断られる）。anon には 開けない。
-- 流す 道具＝scripts/nagasu-meisai-kaku.mjs（手で 流さない・記録は NAGASHITA.md）
create or replace function public.meisai_kaku(p_id text, p_account_id uuid, p_ym text, p_employee_id text, p_data jsonb, p_updated_at timestamptz, p_mamoru boolean)
returns boolean language sql volatile security invoker set search_path = '' as $f$
  with w as (
    insert into public.pay_payslips as g (id, account_id, ym, employee_id, data, updated_at)
    values (p_id, p_account_id, p_ym, p_employee_id, p_data, p_updated_at)
    on conflict (id) do update
      set account_id = excluded.account_id, ym = excluded.ym, employee_id = excluded.employee_id, data = excluded.data, updated_at = excluded.updated_at
      where p_mamoru is not true
         or g.data->>'confirmed' = 'false'
         or not exists (select 1 from public.pay_companies c where c.account_id = p_account_id and c.data->'confirmed'->p_ym->>p_employee_id = 'true')
    returning 1)
  select exists (select 1 from w);
$f$;
revoke all on function public.meisai_kaku(text, uuid, text, text, jsonb, timestamptz, boolean) from public, anon;
grant execute on function public.meisai_kaku(text, uuid, text, text, jsonb, timestamptz, boolean) to authenticated;
