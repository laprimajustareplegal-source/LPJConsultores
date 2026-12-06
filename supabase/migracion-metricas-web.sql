-- Medición propia de laprimajusta.co: visitas, conversaciones, clics de contacto, solicitudes e inscripciones,
-- con el origen (Google, LinkedIn, campañas con utm). Sin datos personales: solo un identificador de sesión al azar.
-- Cualquiera puede registrar eventos (la página no tiene sesión); solo el equipo los lee. Se puede ejecutar varias veces.

create table if not exists public.eventos_web (
  id bigint generated always as identity primary key,
  creado timestamptz not null default now(),
  sesion text check (char_length(sesion) <= 40),
  tipo text not null check (tipo in ('vista', 'chat_inicio', 'mensaje', 'clic_whatsapp', 'clic_llamar', 'clic_agendar', 'clic_soat', 'clic_producto', 'solicitud', 'inscripcion_aliado', 'pqr')),
  pagina text check (char_length(pagina) <= 120),
  origen text check (char_length(origen) <= 80),
  campana text check (char_length(campana) <= 80),
  dispositivo text check (dispositivo in ('movil', 'computador')),
  detalle text check (char_length(detalle) <= 160)
);
create index if not exists eventos_web_creado on public.eventos_web (creado);
create index if not exists eventos_web_tipo on public.eventos_web (tipo, creado);

alter table public.eventos_web enable row level security;
revoke all on public.eventos_web from anon, authenticated;
grant insert on public.eventos_web to anon, authenticated;
grant select on public.eventos_web to authenticated;
drop policy if exists eventos_web_insertar on public.eventos_web;
create policy eventos_web_insertar on public.eventos_web for insert to anon, authenticated
  with check (creado > now() - interval '1 minute' and creado < now() + interval '1 minute');
drop policy if exists eventos_web_ver on public.eventos_web;
create policy eventos_web_ver on public.eventos_web for select to authenticated using (public.es_asesor());

-- Tablero del equipo: embudo y origen de los últimos días.
create or replace function public.metricas_web(p_dias int default 30)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r jsonb; desde timestamptz := now() - make_interval(days => greatest(1, least(p_dias, 365)));
begin
  if not public.es_asesor() then raise exception 'Sin permiso'; end if;
  with e as (select * from public.eventos_web where creado >= desde),
  ses as (
    select sesion, min(origen) filter (where tipo = 'vista') origen, bool_or(tipo = 'chat_inicio') chat,
      bool_or(tipo in ('solicitud', 'pqr')) sol, bool_or(tipo = 'inscripcion_aliado') ins,
      bool_or(tipo in ('clic_whatsapp', 'clic_llamar', 'clic_agendar')) contacto, min(dispositivo) disp
    from e where sesion is not null group by sesion
  )
  select jsonb_build_object(
    'dias', p_dias,
    'vistas', (select count(*) from e where tipo = 'vista'),
    'sesiones', (select count(*) from ses),
    'chats', (select count(*) from ses where chat),
    'solicitudes', (select count(*) from e where tipo = 'solicitud'),
    'pqr', (select count(*) from e where tipo = 'pqr'),
    'inscripciones', (select count(*) from e where tipo = 'inscripcion_aliado'),
    'contactos', (select count(*) from ses where contacto),
    'movil', (select count(*) from ses where disp = 'movil'),
    'por_origen', coalesce((select jsonb_agg(x order by x.sesiones desc) from (
        select coalesce(origen, 'directo') origen, count(*) sesiones, count(*) filter (where chat) chats,
               count(*) filter (where sol) solicitudes, count(*) filter (where ins) inscripciones
        from ses group by 1) x), '[]'),
    'por_dia', coalesce((select jsonb_agg(x order by x.dia) from (
        select (creado at time zone 'America/Bogota')::date dia, count(distinct sesion) sesiones,
               count(distinct sesion) filter (where tipo = 'chat_inicio') chats,
               count(*) filter (where tipo = 'solicitud') solicitudes
        from e group by 1) x), '[]'),
    'paginas', coalesce((select jsonb_agg(x order by x.vistas desc) from (
        select pagina, count(*) vistas from e where tipo = 'vista' group by 1 order by 2 desc limit 12) x), '[]'),
    'productos', coalesce((select jsonb_agg(x order by x.clics desc) from (
        select detalle producto, count(*) clics from e where tipo = 'clic_producto' group by 1 order by 2 desc limit 12) x), '[]')
  ) into r;
  return r;
end;
$$;
revoke all on function public.metricas_web(int) from public, anon;
grant execute on function public.metricas_web(int) to authenticated;
