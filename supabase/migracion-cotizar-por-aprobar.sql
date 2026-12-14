-- Migración 13/12/2026. Se puede ejecutar varias veces.
-- Aliado con contrato firmado y vinculación aún sin aprobar: puede pedir cotizaciones formales para hasta 2 clientes
-- distintos (varios ramos del mismo cliente cuentan como uno). Con la aprobación del equipo queda con el cupo completo.

create or replace function public.control_cotizacion_formal(p_cliente text default null, p_ramo text default null,
  p_con_documentos boolean default false, p_usuario uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  u uuid := coalesce(p_usuario, auth.uid());
  c record; venc int; dup text; excepcion date; nota text; motivos text[] := '{}'; vinc text;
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
  if c.disponibles <= 0 then motivos := array_append(motivos, 'sin_cupo'); end if;
  if c.estado = 'rojo' and not p_con_documentos then motivos := array_append(motivos, 'rojo_sin_documentos'); end if;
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
    'vencidas_sin_resultado', venc, 'solicitud_abierta', dup);
end;
$$;
revoke all on function public.control_cotizacion_formal(text, text, boolean, uuid) from public, anon;
grant execute on function public.control_cotizacion_formal(text, text, boolean, uuid) to authenticated;
