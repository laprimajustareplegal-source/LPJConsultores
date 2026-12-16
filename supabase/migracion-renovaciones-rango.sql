-- Migración 15/12/2026: renovaciones de la cartera del aliado por rango de fechas, con prima, lo que le deja
-- y si ya está en sus negocios. Solo el aliado ve las suyas (o el equipo, con p_usuario). Se puede ejecutar varias veces.
create or replace function public.renovaciones_aliado_rango(p_desde date, p_hasta date, p_usuario uuid default null)
returns table (id_poliza bigint, tomador text, identificacion text, ramo text, aseguradora text, numero text, placa text,
               desde date, hasta date, dias int, prima numeric, comision_estimada numeric, negocio_id uuid, negocio_etapa text)
language plpgsql stable security definer set search_path = '' as $$
declare u uuid := coalesce(p_usuario, auth.uid()); nom text; pct numeric; lev boolean := public.es_aliado_levelup(coalesce(p_usuario, auth.uid())) and not public.es_asesor();
begin
  if u is null then return; end if;
  if u <> auth.uid() and not public.es_asesor() then raise exception 'Sin permiso'; end if;
  if p_desde is null or p_hasta is null or p_hasta < p_desde or p_hasta - p_desde > 400 then raise exception 'Rango de fechas no válido (máximo 400 días)'; end if;
  select nullif(upper(trim(levelup_nombre)), '') into nom from public.aliados where usuario_id = u;
  if nom is null then return; end if;
  return query
    select l.id_poliza, l.tomador, l.identificacion, l.ramo, l.aseguradora, l.numero, l.placa, l.desde, l.hasta,
           (l.hasta - current_date)::int,
           nullif(l.prima, 0),
           case when not lev and l.prima > 0 and l.pct_comision > 0 then
             round(l.prima * l.pct_comision / 100 * coalesce((select x.porcentaje from public.porcentaje_para_poliza(u, l.pct_comision, l.aseguradora, l.ramo) x limit 1), 60) / 100 / 1000) * 1000 end,
           o.id, o.etapa
    from public.lu_polizas l
    left join lateral (select op.id, op.etapa from public.oportunidades op where op.usuario_id = u and op.poliza_ref = l.id_poliza::text order by op.creado desc limit 1) o on true
    where (l.vigente_en_levelup or l.hasta < current_date) and (upper(trim(l.comercial)) = nom or upper(trim(l.aliado)) = nom)
      and l.hasta between p_desde and p_hasta
    order by l.hasta, l.tomador;
end;
$$;
revoke all on function public.renovaciones_aliado_rango(date, date, uuid) from public, anon;
grant execute on function public.renovaciones_aliado_rango(date, date, uuid) to authenticated;

-- Pólizas de la cartera del aliado (vigentes y vencidas hace menos de 90 días) con lo que le deja a él, para la pestaña Pólizas.
-- No devuelve la comisión de LPJ.
create or replace function public.polizas_aliado()
returns table (id_poliza bigint, tomador text, identificacion text, ramo text, aseguradora text, numero text, placa text,
               desde date, hasta date, dias int, prima numeric, comision_estimada numeric, vigente boolean)
language plpgsql stable security definer set search_path = '' as $$
declare u uuid := auth.uid(); nom text; lev boolean := public.es_aliado_levelup(auth.uid());
begin
  if u is null then return; end if;
  select nullif(upper(trim(levelup_nombre)), '') into nom from public.aliados where usuario_id = u;
  if nom is null then return; end if;
  return query
    select l.id_poliza, l.tomador, l.identificacion, l.ramo, l.aseguradora, l.numero, l.placa, l.desde, l.hasta,
           (l.hasta - current_date)::int, nullif(l.prima, 0),
           case when not lev and l.prima > 0 and l.pct_comision > 0 then
             round(l.prima * l.pct_comision / 100 * coalesce((select x.porcentaje from public.porcentaje_para_poliza(u, l.pct_comision, l.aseguradora, l.ramo) x limit 1), 60) / 100 / 1000) * 1000 end,
           l.vigente_en_levelup
    from public.lu_polizas l
    where (upper(trim(l.comercial)) = nom or upper(trim(l.aliado)) = nom)
      and (l.vigente_en_levelup or l.hasta >= current_date - 90)
    order by l.hasta, l.tomador;
end;
$$;
revoke all on function public.polizas_aliado() from public, anon;
grant execute on function public.polizas_aliado() to authenticated;
