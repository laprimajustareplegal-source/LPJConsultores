-- Migración 15/12/2026: embudo semanal de Justa para el panel del equipo (visitas → conversaciones → cotizaciones → solicitudes → emitidas).
create or replace function public.embudo_semanal(p_semanas int default 8)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r jsonb; n int := greatest(1, least(coalesce(p_semanas, 8), 26));
begin
  if not public.es_asesor() then raise exception 'Sin permiso'; end if;
  with sem as (
    select generate_series(date_trunc('week', (now() at time zone 'America/Bogota')::date) - make_interval(weeks => n - 1),
                           date_trunc('week', (now() at time zone 'America/Bogota')::date), interval '1 week')::date ini
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'semana', s.ini,
    'visitas', (select count(distinct e.sesion) from public.eventos_web e where e.tipo = 'vista' and (e.creado at time zone 'America/Bogota')::date >= s.ini and (e.creado at time zone 'America/Bogota')::date < s.ini + 7),
    'conversaciones', (select count(distinct e.sesion) from public.eventos_web e where e.tipo = 'chat_inicio' and (e.creado at time zone 'America/Bogota')::date >= s.ini and (e.creado at time zone 'America/Bogota')::date < s.ini + 7),
    'cotizaciones_linea', (select count(*) from public.cotizaciones_autos c where (c.creado at time zone 'America/Bogota')::date >= s.ini and (c.creado at time zone 'America/Bogota')::date < s.ini + 7),
    'solicitudes', (select count(*) from public.solicitudes_chat x where (x.creado at time zone 'America/Bogota')::date >= s.ini and (x.creado at time zone 'America/Bogota')::date < s.ini + 7),
    'cotizaciones_enviadas', (select count(*) from public.cotizaciones_correo c where (c.creado at time zone 'America/Bogota')::date >= s.ini and (c.creado at time zone 'America/Bogota')::date < s.ini + 7),
    'emitidas', (select count(*) from public.oportunidades o where o.etapa = 'ganada' and (o.actualizado at time zone 'America/Bogota')::date >= s.ini and (o.actualizado at time zone 'America/Bogota')::date < s.ini + 7)
  ) order by s.ini desc), '[]'::jsonb) into r from sem s;
  return r;
end;
$$;
revoke all on function public.embudo_semanal(int) from public, anon;
grant execute on function public.embudo_semanal(int) to authenticated;
