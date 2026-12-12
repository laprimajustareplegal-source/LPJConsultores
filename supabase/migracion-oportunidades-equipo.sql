-- Migración 12/12/2026. Se puede ejecutar varias veces.
-- 1) El cliente ve en su perfil las cotizaciones que le pidió a Justa en el chat (con su cuenta o con su mismo correo).
-- 2) El equipo de LPJ ve en un solo tablero todas las oportunidades: cotizaciones del chat (clientes, prospectos sin
--    cuenta y aliados) y los negocios que los aliados registran en su CRM.

alter table public.solicitudes_chat add column if not exists etapa_equipo text
  check (etapa_equipo is null or etapa_equipo in ('nueva', 'cotizando', 'propuesta', 'negociacion', 'ganada', 'perdida'));
alter table public.solicitudes_chat add column if not exists nota_equipo text check (char_length(nota_equipo) <= 1000);

create or replace function public.mis_cotizaciones_chat()
returns table (numero text, creado timestamptz, tipo text, producto text, estado text, etapa text, comparativo text)
language sql stable security definer set search_path = '' as $$
  select c.numero, c.creado, c.tipo, c.producto, c.estado, coalesce(c.etapa_equipo, case when c.estado = 'abierta' then 'cotizando' else c.estado end), c.comparativo
  from public.solicitudes_chat c
  where auth.uid() is not null
    and (c.usuario_id = auth.uid()
         or (c.usuario_id is null and lower(c.correo) = lower((select u.email from auth.users u where u.id = auth.uid()))))
  order by c.creado desc
  limit 100;
$$;
revoke all on function public.mis_cotizaciones_chat() from public, anon;
grant execute on function public.mis_cotizaciones_chat() to authenticated;

create or replace function public.oportunidades_equipo(p_dias int default 180)
returns table (origen text, ref text, creado timestamptz, cliente text, contacto text, producto text, etapa text,
               quien text, quien_tipo text, responsable text, comparativo text, nota text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.es_asesor() then raise exception 'Sin permiso'; end if;
  return query
  select 'chat'::text, c.numero, c.creado, c.nombre, nullif(concat_ws(' · ', c.celular, c.correo), ''), c.producto,
         coalesce(c.etapa_equipo, case when c.estado = 'abierta' then 'cotizando' when c.estado = 'cerrada' then 'propuesta' else c.estado end),
         coalesce(al.nombre, alr.nombre, pf.nombre),
         case when al.usuario_id is not null then 'aliado' when alr.usuario_id is not null then 'referido de aliado'
              when c.usuario_id is not null then 'cliente con cuenta' else 'prospecto sin cuenta' end,
         c.responsable_correo, c.comparativo, c.nota_equipo
  from public.solicitudes_chat c
  left join public.aliados al on al.usuario_id = c.usuario_id
  left join public.aliados alr on alr.usuario_id = c.aliado_ref
  left join public.perfiles pf on pf.id = c.usuario_id
  where c.tipo in ('cotizacion', 'mejora', 'renovacion') and c.creado >= now() - make_interval(days => greatest(coalesce(p_dias, 180), 1))
  union all
  select 'crm'::text, o.id::text, o.creado, o.cliente, o.contacto, o.ramo, o.etapa, a.nombre, 'aliado (su CRM)'::text, null::text, null::text, o.nota
  from public.oportunidades o
  join public.aliados a on a.usuario_id = o.usuario_id
  where o.solicitud_ref is null and o.actualizado >= now() - make_interval(days => greatest(coalesce(p_dias, 180), 1))
  order by 3 desc;
end;
$$;
revoke all on function public.oportunidades_equipo(int) from public, anon;
grant execute on function public.oportunidades_equipo(int) to authenticated;

create or replace function public.mover_oportunidad_chat(p_numero text, p_etapa text, p_nota text default null)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not public.es_asesor() then raise exception 'Sin permiso'; end if;
  update public.solicitudes_chat set etapa_equipo = p_etapa, nota_equipo = coalesce(left(p_nota, 1000), nota_equipo),
         estado = case when p_etapa in ('ganada', 'perdida') then 'cerrada' else estado end,
         cerrada = case when p_etapa in ('ganada', 'perdida') then coalesce(cerrada, now()) else cerrada end
  where numero = p_numero;
  return found;
end;
$$;
revoke all on function public.mover_oportunidad_chat(text, text, text) from public, anon;
grant execute on function public.mover_oportunidad_chat(text, text, text) to authenticated;
