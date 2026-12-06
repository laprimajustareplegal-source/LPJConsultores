-- Control de cotizaciones formales de aliados (las que atienden las analistas o se piden a la aseguradora).
-- El valor estimado del chat sigue ilimitado. Una cotización formal se bloquea si:
--   1. no le quedan cupos (cupo_aliado),
--   2. está en rojo (10+ cotizaciones y menos del 5 % emitido) y no trae los documentos del cliente,
--   3. tiene 3 o más cotizaciones con más de 30 días sin reportar resultado en su CRM,
--   4. ya hay una cotización abierta del mismo cliente y ramo de menos de 30 días (se ajusta esa, no se pide otra).
-- El equipo puede autorizar una excepción hasta una fecha (aliados.autoriza_cotizar_hasta).
-- Las empresas y negocios grandes siempre traen documentos (eso lo exige el chat y el portal).
-- Se puede ejecutar varias veces.

alter table public.aliados add column if not exists autoriza_cotizar_hasta date;
alter table public.aliados add column if not exists autoriza_nota text;

create or replace function public.norm_cliente(t text)
returns text language sql immutable set search_path = '' as $$
  select regexp_replace(regexp_replace(' ' || regexp_replace(lower(translate(coalesce(t, ''), 'ÁÉÍÓÚÜÑáéíóúüñ', 'AEIOUUNaeiouun')), '[.,]', '', 'g') || ' ',
    '\s(sas|sa|ltda|limitada|cia|y cia|s en c|eu|bic)(?=\s)', ' ', 'g'), '[^a-z0-9]', '', 'g');
$$;

create or replace function public.control_cotizacion_formal(p_cliente text default null, p_ramo text default null,
  p_con_documentos boolean default false, p_usuario uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  u uuid := coalesce(p_usuario, auth.uid());
  c record; venc int; dup text; excepcion date; nota text; motivos text[] := '{}';
begin
  if u is null then raise exception 'Debe iniciar sesión'; end if;
  if u <> auth.uid() and not public.es_asesor() then raise exception 'Sin permiso'; end if;
  -- Solo aplica a aliados.
  if not exists (select 1 from public.aliados where usuario_id = u) then
    return jsonb_build_object('permitida', true, 'aplica', false);
  end if;
  select autoriza_cotizar_hasta, autoriza_nota into excepcion, nota from public.aliados where usuario_id = u;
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

  if c.disponibles <= 0 then motivos := motivos || 'sin_cupo'; end if;
  if c.estado = 'rojo' and not p_con_documentos then motivos := motivos || 'rojo_sin_documentos'; end if;
  if venc >= 3 then motivos := motivos || 'resultados_pendientes'; end if;
  if dup is not null then motivos := motivos || 'duplicada'; end if;

  return jsonb_build_object(
    'aplica', true,
    'permitida', cardinality(motivos) = 0 or (excepcion is not null and excepcion >= current_date and not ('duplicada' = any(motivos))),
    'excepcion_hasta', case when excepcion >= current_date then excepcion end,
    'excepcion_nota', case when excepcion >= current_date then nota end,
    'motivos', to_jsonb(motivos),
    'cupo_mes', c.cupo_mes, 'disponibles', c.disponibles, 'etapa', c.etapa,
    'semaforo', c.estado, 'tasa_emision', c.tasa_total, 'cotizaciones', c.cotizaciones_total, 'emisiones', c.emisiones_total,
    'vencidas_sin_resultado', venc, 'solicitud_abierta', dup);
end;
$$;
revoke all on function public.control_cotizacion_formal(text, text, boolean, uuid) from public, anon;
grant execute on function public.control_cotizacion_formal(text, text, boolean, uuid) to authenticated;
grant execute on function public.norm_cliente(text) to authenticated;

-- Prioridad para el equipo: aliados que emiten primero. 1 = alta (verde o con emisiones recientes),
-- 2 = normal (en curso), 3 = baja (amarillo o rojo).
create or replace function public.prioridad_aliado(p_usuario uuid)
returns int language plpgsql stable security definer set search_path = '' as $$
declare c record;
begin
  if p_usuario is null or not exists (select 1 from public.aliados where usuario_id = p_usuario) then return 2; end if;
  if p_usuario <> auth.uid() and not public.es_asesor() and auth.role() <> 'service_role' then return 2; end if;
  select * into c from public.cupo_aliado_srv(p_usuario);
  return case when c.estado = 'verde' or c.emisiones_90d > 0 then 1 when c.estado in ('amarillo', 'rojo') then 3 else 2 end;
end;
$$;

-- Versión del cupo para el servidor (sin auth.uid), usada por prioridad_aliado y el control desde el backend.
create or replace function public.cupo_aliado_srv(p_usuario uuid)
returns table (cotizaciones_total int, emisiones_total int, tasa_total numeric, emisiones_90d int,
               cotizaciones_mes int, cupo_mes int, disponibles int, etapa text, estado text)
language plpgsql stable security definer set search_path = '' as $$
declare ct int; et int; e90 int; cm int; cupo int; disp int; et_txt text; est text;
begin
  select count(*) filter (where tipo = 'cot'),
         greatest(count(*) filter (where tipo = 'emi_lu'), count(*) filter (where tipo = 'emi_portal')),
         greatest(count(*) filter (where tipo = 'emi_lu' and fecha >= current_date - 90), count(*) filter (where tipo = 'emi_portal' and fecha >= current_date - 90)),
         count(*) filter (where tipo = 'cot' and fecha >= date_trunc('month', current_date))
    into ct, et, e90, cm from public.movimientos_aliado(p_usuario, current_date - 365);
  if et = 0 then et_txt := 'inicio'; cupo := 8; disp := greatest(8 - ct, 0);
  else et_txt := 'activo'; cupo := greatest(4, 10 * e90); disp := greatest(cupo - cm, 0); end if;
  est := case when ct < 10 then 'en curso' when 100.0 * et / ct >= 10 then 'verde' when 100.0 * et / ct >= 5 then 'amarillo' else 'rojo' end;
  return query select ct, et, case when ct > 0 then round(100.0 * et / ct, 1) end, e90, cm, cupo, disp, et_txt, est;
end;
$$;
revoke all on function public.cupo_aliado_srv(uuid) from public, anon, authenticated;
revoke all on function public.prioridad_aliado(uuid) from public, anon;
grant execute on function public.prioridad_aliado(uuid) to authenticated;

-- Cualquier cambio en un negocio del CRM (portal o chat) actualiza la fecha, para que deje de contar como vencido.
create or replace function public.tocar_actualizado()
returns trigger language plpgsql set search_path = '' as $$
begin new.actualizado := now(); return new; end;
$$;
drop trigger if exists oportunidades_actualizado on public.oportunidades;
create trigger oportunidades_actualizado before update on public.oportunidades for each row execute function public.tocar_actualizado();
