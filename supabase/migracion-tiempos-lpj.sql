-- Velocidad visible: tiempos de respuesta del equipo LPJ a las solicitudes del portal y pago de comisiones.
create or replace function public.tiempos_lpj(p_dias int default 90)
returns table (solicitudes int, mediana_horas numeric, pct_mismo_dia numeric, mis_solicitudes int, mi_mediana_horas numeric,
               comisiones_giradas int, mediana_dias_giro numeric)
language sql stable security definer set search_path = '' as $$
  with r as (
    select s.usuario_id,
      extract(epoch from (min(m.creado) - s.creado)) / 3600.0 horas,
      (min(m.creado) at time zone 'America/Bogota')::date = (s.creado at time zone 'America/Bogota')::date mismo_dia
    from public.solicitudes s join public.mensajes m on m.solicitud_id = s.id and m.rol = 'asesor' and m.creado > s.creado
    where s.creado >= now() - make_interval(days => p_dias)
    group by s.id, s.usuario_id, s.creado
  ), c as (
    select (c.fecha_girada - c.creado::date) dias from public.comisiones c
    where c.estado = 'girada' and c.fecha_girada is not null and c.creado >= now() - interval '365 days'
      and (c.aliado_id = auth.uid() or public.es_asesor())
  )
  select (select count(*)::int from r),
    (select round(percentile_cont(0.5) within group (order by horas)::numeric, 1) from r),
    (select round(100.0 * count(*) filter (where mismo_dia) / nullif(count(*), 0), 0) from r),
    (select count(*)::int from r where r.usuario_id = auth.uid()),
    (select round(percentile_cont(0.5) within group (order by horas)::numeric, 1) from r where r.usuario_id = auth.uid()),
    (select count(*)::int from c),
    (select round(percentile_cont(0.5) within group (order by dias)::numeric, 0) from c);
$$;
revoke all on function public.tiempos_lpj(int) from public, anon;
grant execute on function public.tiempos_lpj(int) to authenticated;
