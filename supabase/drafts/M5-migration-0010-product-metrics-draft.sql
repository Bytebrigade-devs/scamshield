begin;
create function public.m5_product_metrics(p_days integer)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  since timestamptz;
  billing jsonb;
  checker jsonb;
begin
  if not exists(select 1 from auth.users where id = auth.uid()
    and lower(btrim(raw_app_meta_data ->> 'role')) in ('admin','support'))
  then raise exception 'Verified staff role required' using errcode = '42501'; end if;
  if p_days is null or p_days not in (7,30,90)
  then raise exception 'Invalid reporting window' using errcode = '22023'; end if;
  since := now() - make_interval(hours => p_days * 24);
  if to_regclass('public.subscription_payments') is not null then
    select jsonb_build_object('count',count(*),'totalLkr',coalesce(sum(amount_lkr),0))
    into billing from public.subscription_payments
    where simulated and currency = 'LKR' and status = 'succeeded' and created_at between since and now();
  end if;
  if to_regclass('public.scam_checks') is not null then
    select jsonb_build_object('count',coalesce(sum(n),0),'groups',coalesce(jsonb_agg(
      jsonb_build_object('category',category_id,'analysisStatus',analysis_status,'count',n)
      order by category_id,analysis_status),'[]'::jsonb))
    into checker from (
      select category_id,analysis_status,count(*) as n from public.scam_checks
      where created_at between since and now() group by category_id,analysis_status
    ) as groups;
  end if;
  return jsonb_build_object('billing',billing,'checker',checker,'days',p_days,'asOf',now());
end;
$$;
revoke all on function public.m5_product_metrics(integer) from public, anon, authenticated, service_role;
grant execute on function public.m5_product_metrics(integer) to authenticated;
commit;
