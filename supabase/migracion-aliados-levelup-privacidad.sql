-- Migración 15/12/2026: los aliados que ya trabajaban con LPJ (origen LevelUp) tienen comisión fija por contrato y condiciones
-- distintas entre ellos. No pueden ver la escala de niveles, ni porcentajes, ni comisiones estimadas: el servidor no se las entrega.
-- Los aliados nuevos de la plataforma siguen viendo su nivel y lo que le deja cada negocio. Se puede ejecutar varias veces.

create or replace function public.es_aliado_levelup(p_usuario uuid default null)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.aliados a where a.usuario_id = coalesce(p_usuario, auth.uid()) and a.origen = 'levelup');
$$;
revoke all on function public.es_aliado_levelup(uuid) from public, anon;
grant execute on function public.es_aliado_levelup(uuid) to authenticated;

-- La escala solo la ven el equipo y los aliados nuevos.
drop policy if exists niveles_ver on public.niveles_aliado;
create policy niveles_ver on public.niveles_aliado for select to authenticated using (public.es_asesor() or not public.es_aliado_levelup());

create or replace function public.nivel_aliado(p_usuario uuid default null)
returns table (prima_12m numeric, tasa numeric, cotizaciones int, emisiones int, porcentaje_actual numeric,
               nivel text, nivel_porcentaje numeric, nivel_beneficios text,
               siguiente text, siguiente_porcentaje numeric, falta_prima numeric, falta_tasa numeric)
language plpgsql stable security definer set search_path = '' as $$
declare u uuid := coalesce(p_usuario, auth.uid()); pr numeric; ct int; et int; tz numeric; act numeric; n public.niveles_aliado; s public.niveles_aliado;
begin
  if u is null then raise exception 'Debe iniciar sesión'; end if;
  if u <> auth.uid() and not public.es_asesor() then raise exception 'Sin permiso'; end if;
  -- Aliados que ya trabajaban con LPJ (LevelUp): comisión fija por contrato, sin niveles ni escala a la vista.
  if public.es_aliado_levelup(u) and not public.es_asesor() then return; end if;
  select coalesce(sum(m.prima) filter (where m.tipo = 'prima'), 0),
         count(*) filter (where m.tipo = 'cot'),
         greatest(count(*) filter (where m.tipo = 'emi_lu'), count(*) filter (where m.tipo = 'emi_portal'))
    into pr, ct, et from public.movimientos_aliado(u, current_date - 365) m;
  -- Sin cotizaciones registradas, la tasa no castiga (negocios que llegaron directo a emisión).
  tz := case when ct > 0 then round(100.0 * et / ct, 1) else 100 end;
  select a.porcentaje into act from public.aliados a where a.usuario_id = u;
  select * into n from public.niveles_aliado where prima_minima <= pr and tasa_minima <= tz order by orden desc limit 1;
  if n.orden is null then select * into n from public.niveles_aliado order by orden limit 1; end if;
  select * into s from public.niveles_aliado where orden > n.orden order by orden limit 1;
  return query select pr, case when ct > 0 then tz end, ct, et, act, n.nombre, n.porcentaje, n.beneficios,
    s.nombre, s.porcentaje, greatest(coalesce(s.prima_minima, 0) - pr, 0), case when s.orden is null or ct = 0 then null else greatest(s.tasa_minima - tz, 0) end;
end;
$$;

create or replace function public.porcentaje_para_poliza(p_usuario uuid, p_comision_poliza numeric default null, p_aseguradora text default null, p_ramo text default null)
returns table (porcentaje numeric, nivel text, comision numeric, motivo text)
language plpgsql stable security definer set search_path = '' as $$
declare umbral numeric; base numeric; n record; c numeric := p_comision_poliza;
begin
  if p_usuario <> auth.uid() and not public.es_asesor() then raise exception 'Sin permiso'; end if;
  if public.es_aliado_levelup(p_usuario) and not public.es_asesor() then return; end if;
  select valor into umbral from public.parametros_aliados where clave = 'umbral_comision_baja';
  select valor into base from public.parametros_aliados where clave = 'porcentaje_base';
  umbral := coalesce(umbral, 15); base := coalesce(base, 60);
  if c is null and p_aseguradora is not null then
    select r.comision into c from public.comisiones_ramo r
    where upper(trim(r.aseguradora)) = upper(trim(p_aseguradora)) and upper(trim(r.ramo)) = upper(trim(coalesce(p_ramo, '')));
    if c is null then  -- aseguradora escrita distinto: busca por parecido
      select r.comision into c from public.comisiones_ramo r
      where upper(trim(r.ramo)) = upper(trim(coalesce(p_ramo, ''))) and upper(r.aseguradora) like '%' || split_part(upper(trim(p_aseguradora)), ' ', 1) || '%'
      order by r.polizas desc limit 1;
    end if;
  end if;
  select * into n from public.nivel_aliado(p_usuario);
  if c is not null and c < umbral then
    return query select base, n.nivel, c, 'Comisión baja (' || c || ' % < ' || umbral || ' %): porcentaje base';
  elsif c is null then
    return query select base, n.nivel, c, 'Sin comisión registrada para esa aseguradora y ramo: porcentaje base hasta que se registre';
  else
    return query select greatest(coalesce(n.nivel_porcentaje, base), base), n.nivel, c, 'Comisión alta (' || c || ' %): porcentaje del nivel ' || coalesce(n.nivel, 'Inicial');
  end if;
end;
$$;

create or replace function public.negocios_detalle()
returns table (id uuid, tasa_lpj numeric, porcentaje numeric, comision_estimada numeric, estado_equipo text, estado_fecha timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare o record; t numeric; pct numeric; est text; f timestamptz; lev boolean := public.es_aliado_levelup();
begin
  if auth.uid() is null then return; end if;
  for o in select * from public.oportunidades where usuario_id = auth.uid() loop
    t := null;
    -- Renovación: el porcentaje real de la póliza en LevelUp; si no, el habitual del ramo y la aseguradora.
    if o.poliza_ref is not null then select nullif(p.pct_comision, 0) into t from public.lu_polizas p where p.id_poliza::text = o.poliza_ref; end if;
    t := coalesce(t, public.tasa_comision_ramo(o.ramo, o.aseguradora_actual));
    begin select x.porcentaje into pct from public.porcentaje_para_poliza(auth.uid(), t, nullif(o.aseguradora_actual, ''), o.ramo) x limit 1;
    exception when others then pct := 60; end;
    est := null; f := null;
    if o.solicitud_ref ~ '^[0-9a-f-]{36}$' then
      select s.estado, s.actualizado into est, f from public.solicitudes s where s.id::text = o.solicitud_ref;
    elsif o.solicitud_ref is not null then
      select c.estado, coalesce(c.cerrada, c.ultimo_seguimiento, c.creado) into est, f from public.solicitudes_chat c where c.numero = o.solicitud_ref;
    end if;
    id := o.id; tasa_lpj := t; porcentaje := pct; estado_equipo := est; estado_fecha := f;
    comision_estimada := case when not lev and o.prima_estimada > 0 and t is not null then round(o.prima_estimada * t / 100 * coalesce(pct, 60) / 100 / 1000) * 1000 end;
    return next;
  end loop;
end;
$$;
revoke all on function public.negocios_detalle() from public, anon;
grant execute on function public.negocios_detalle() to authenticated;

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

select public.es_aliado_levelup() as yo_levelup, (select count(*) from public.aliados where origen='levelup') aliados_levelup;