-- Migración 15/12/2026: cupo de cotizaciones formales por ramo para cada aliado, para que no use a LPJ de cotizador.
-- Cada ramo arranca con parametros_aliados.cupo_inicial_ramo cotizaciones formales (10 desde el 15/12/2026) y cada póliza emitida en ese
-- ramo le abre parametros_aliados.cotizaciones_por_emision más (10 por defecto, o sea 10 % de efectividad). Se cuenta en los
-- últimos 12 meses. Si se le acaban en un ramo, ese ramo se bloquea hasta que emita; los demás ramos siguen abiertos.
-- Los valores estimados de Justa no gastan cupo. El equipo puede dar una excepción con fecha (autoriza_cotizar_hasta).
insert into public.parametros_aliados (clave, valor) values ('cupo_inicial_ramo', 5) on conflict (clave) do nothing;
insert into public.parametros_aliados (clave, valor) values ('cotizaciones_por_emision', 10) on conflict (clave) do nothing;
insert into public.parametros_aliados (clave, valor) values ('cupo_maximo_ramo', 60) on conflict (clave) do nothing;
update public.parametros_aliados set valor = 10 where clave = 'cupo_inicial_ramo';

create or replace function public.cupo_ramos_srv(p_usuario uuid)
returns table (ramo text, cotizaciones int, emisiones int, cupo int, disponibles int, tasa numeric, bloqueado boolean)
language plpgsql stable security definer set search_path = '' as $$
declare base int; por int; tope int;
begin
  select coalesce((select valor from public.parametros_aliados where clave = 'cupo_inicial_ramo'), 5)::int,
         coalesce((select valor from public.parametros_aliados where clave = 'cotizaciones_por_emision'), 10)::int,
         coalesce((select valor from public.parametros_aliados where clave = 'cupo_maximo_ramo'), 60)::int into base, por, tope;
  return query
  with m as (select * from public.movimientos_aliado(p_usuario, current_date - 365)),
  g as (
    select x.ramo from unnest(array['Autos', 'Cumplimiento', 'Daños (PYME, hogar, copropiedad)', 'Responsabilidad civil', 'Vida y accidentes', 'Salud',
                                   'Transporte', 'Financieros (ciber, D&O, manejo)', 'Arrendamiento', 'Otros']) as x(ramo)
    union select distinct m.ramo from m where m.tipo in ('cot', 'emi_lu', 'emi_portal') and m.ramo is not null and m.ramo <> 'SOAT'
  ),
  t as (
    select g.ramo,
      (select count(*) from m where m.ramo = g.ramo and m.tipo = 'cot')::int c,
      greatest((select count(*) from m where m.ramo = g.ramo and m.tipo = 'emi_lu'), (select count(*) from m where m.ramo = g.ramo and m.tipo = 'emi_portal'))::int e
    from g
  )
  select t.ramo, t.c, t.e, least(base + por * t.e, tope), greatest(least(base + por * t.e, tope) - t.c, 0),
    case when t.c > 0 then round(100.0 * least(t.e, t.c) / t.c, 1) end, least(base + por * t.e, tope) - t.c <= 0
  from t order by (t.c + t.e) desc, t.ramo;
end;
$$;
revoke all on function public.cupo_ramos_srv(uuid) from public, anon, authenticated;

create or replace function public.cupo_ramos_aliado(p_usuario uuid default null)
returns table (ramo text, cotizaciones int, emisiones int, cupo int, disponibles int, tasa numeric, bloqueado boolean)
language plpgsql stable security definer set search_path = '' as $$
declare u uuid := coalesce(p_usuario, auth.uid());
begin
  if u is null then raise exception 'Debe iniciar sesión'; end if;
  if u <> auth.uid() and not public.es_asesor() then raise exception 'Sin permiso'; end if;
  return query select * from public.cupo_ramos_srv(u);
end;
$$;
revoke all on function public.cupo_ramos_aliado(uuid) from public, anon;
grant execute on function public.cupo_ramos_aliado(uuid) to authenticated;

create or replace function public.control_cotizacion_formal(p_cliente text default null, p_ramo text default null,
  p_con_documentos boolean default false, p_usuario uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  u uuid := coalesce(p_usuario, auth.uid());
  c record; r record; venc int; dup text; excepcion date; nota text; motivos text[] := '{}'; vinc text;
  firmado timestamptz; clientes text[] := '{}'; LIMITE_POR_APROBAR constant int := 2;
begin
  if u is null then raise exception 'Debe iniciar sesión'; end if;
  if u <> auth.uid() and not public.es_asesor() then raise exception 'Sin permiso'; end if;
  if not exists (select 1 from public.aliados where usuario_id = u) then
    return jsonb_build_object('permitida', true, 'aplica', false);
  end if;
  select autoriza_cotizar_hasta, autoriza_nota into excepcion, nota from public.aliados where usuario_id = u;
  select coalesce((select estado from public.vinculacion_aliado where usuario_id = u), 'pendiente'),
         (select firmado_en from public.vinculacion_aliado where usuario_id = u) into vinc, firmado;
  -- Firmado pero sin aprobar: hasta 2 clientes distintos con cotización formal (varios ramos del mismo cliente cuentan como uno).
  if vinc = 'firmado' then
    select coalesce(array_agg(distinct k), '{}') into clientes from (
      select public.norm_cliente(s.nombre) k from public.solicitudes_chat s
        where s.usuario_id = u and s.tipo = 'cotizacion' and s.creado >= coalesce(firmado, '-infinity'::timestamptz)
      union all
      select public.norm_cliente(coalesce(nullif(p.empresa, ''), p.cliente_nit)) from public.solicitudes p
        where p.usuario_id = u and p.tipo in ('cotizacion', 'mejora', 'renovacion') and p.creado >= coalesce(firmado, '-infinity'::timestamptz)
    ) x where k is not null and k <> '';
  end if;
  select * into c from public.cupo_aliado_srv(u);
  if p_ramo is not null and btrim(p_ramo) <> '' then select * into r from public.cupo_ramos_srv(u) x where x.ramo = public.grupo_ramo(p_ramo); end if;
  select count(*) into venc from public.oportunidades o
    where o.usuario_id = u and o.etapa in ('cotizando', 'propuesta', 'negociacion')
      and greatest(o.creado, o.actualizado) < now() - interval '30 days';
  if p_cliente is not null and btrim(p_cliente) <> '' then
    select coalesce(o.solicitud_ref, o.id::text) into dup from public.oportunidades o
      where o.usuario_id = u and o.etapa in ('cotizando', 'propuesta', 'negociacion')
        and o.creado >= now() - interval '30 days'
        and public.norm_cliente(o.cliente) = public.norm_cliente(p_cliente)
        and public.grupo_ramo(o.ramo) = public.grupo_ramo(p_ramo)
      order by o.creado desc limit 1;
  end if;

  if vinc = 'pausado' then motivos := array_append(motivos, 'pausado');
  elsif vinc not in ('firmado', 'aprobado') then motivos := array_append(motivos, 'sin_contrato');
  elsif vinc = 'firmado' and cardinality(clientes) >= LIMITE_POR_APROBAR
        and not (public.norm_cliente(coalesce(p_cliente, '')) = any(clientes)) then motivos := array_append(motivos, 'por_aprobar'); end if;
  -- Cupo por ramo (dic 2026): cada ramo arranca con un número de cotizaciones formales y cada póliza emitida en ese ramo
  -- abre 10 más (10 % de efectividad). Si se le acaban en un ramo, ese ramo queda bloqueado hasta que emita.
  if r.ramo is not null and r.disponibles <= 0 then motivos := array_append(motivos, 'ramo_bloqueado'); end if;
  if venc >= 3 then motivos := array_append(motivos, 'resultados_pendientes'); end if;
  if dup is not null then motivos := array_append(motivos, 'duplicada'); end if;

  return jsonb_build_object(
    'aplica', true,
    'permitida', cardinality(motivos) = 0 or (excepcion is not null and excepcion >= current_date
                 and not ('duplicada' = any(motivos)) and not ('pausado' = any(motivos)) and not ('sin_contrato' = any(motivos))),
    'excepcion_hasta', case when excepcion >= current_date then excepcion end,
    'excepcion_nota', case when excepcion >= current_date then nota end,
    'motivos', to_jsonb(motivos), 'vinculacion', vinc,
    'clientes_por_aprobar', case when vinc = 'firmado' then cardinality(clientes) end, 'limite_por_aprobar', case when vinc = 'firmado' then LIMITE_POR_APROBAR end,
    'cupo_mes', c.cupo_mes, 'disponibles', c.disponibles, 'etapa', c.etapa,
    'semaforo', c.estado, 'tasa_emision', c.tasa_total, 'cotizaciones', c.cotizaciones_total, 'emisiones', c.emisiones_total,
    'vencidas_sin_resultado', venc, 'solicitud_abierta', dup,
    'ramo', r.ramo, 'ramo_cupo', r.cupo, 'ramo_cotizaciones', r.cotizaciones, 'ramo_emisiones', r.emisiones, 'ramo_disponibles', r.disponibles);
end;
$$;
revoke all on function public.control_cotizacion_formal(text, text, boolean, uuid) from public, anon;
grant execute on function public.control_cotizacion_formal(text, text, boolean, uuid) to authenticated;
select * from public.cupo_ramos_srv((select usuario_id from public.aliados where origen = 'levelup' limit 1));
