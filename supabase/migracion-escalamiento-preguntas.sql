-- Migración 20/12/2026: nuevo escalamiento de las preguntas que Justa no sabe responder.
-- Búsqueda previa obligatoria → cola por producto → validación de la analista (11:00 y 16:00) → consulta a la aseguradora → cierre.
-- Arranca en MODO PRUEBA: todos los correos (validaciones, aseguradoras y respuestas a quien preguntó) le llegan a Luis.

-- 1. La cola es la misma tabla preguntas_nuevas, con los estados y datos del nuevo flujo.
alter table public.preguntas_nuevas drop constraint if exists preguntas_nuevas_estado_check;
update public.preguntas_nuevas set estado = 'resuelta' where estado = 'respondida';
alter table public.preguntas_nuevas add constraint preguntas_nuevas_estado_check
  check (estado in ('pendiente', 'autorizada', 'respondida_analista', 'descartada', 'enviada_aseguradora', 'resuelta'));
alter table public.preguntas_nuevas add column if not exists grupo text;                      -- producto o ramo canónico
alter table public.preguntas_nuevas add column if not exists analista text;                   -- correo de la analista responsable del ramo
alter table public.preguntas_nuevas add column if not exists fuentes_consultadas jsonb;       -- dónde buscó Justa antes de escalar
alter table public.preguntas_nuevas add column if not exists unida_a bigint references public.preguntas_nuevas (id) on delete set null;
alter table public.preguntas_nuevas add column if not exists primera_validacion timestamptz;  -- primer correo de validación
alter table public.preguntas_nuevas add column if not exists validaciones int not null default 0;
alter table public.preguntas_nuevas add column if not exists escalada_luis timestamptz;
alter table public.preguntas_nuevas add column if not exists autorizada timestamptz;
alter table public.preguntas_nuevas add column if not exists autorizada_por text;
alter table public.preguntas_nuevas add column if not exists aseguradora_consulta text;       -- a qué aseguradora se le pregunta
alter table public.preguntas_nuevas add column if not exists lote_aseguradora bigint;
alter table public.preguntas_nuevas add column if not exists enviada_aseguradora timestamptz;
alter table public.preguntas_nuevas add column if not exists recordatorio_aseguradora timestamptz;
alter table public.preguntas_nuevas add column if not exists aviso_luis_aseguradora timestamptz;
create index if not exists preguntas_nuevas_estado_grupo on public.preguntas_nuevas (estado, grupo);

-- 2. Quién hizo cada pregunta (varias personas pueden hacer la misma; al unificar se juntan aquí).
create table if not exists public.preguntas_interesados (
  id bigint generated always as identity primary key,
  pregunta_id bigint not null references public.preguntas_nuevas (id) on delete cascade,
  creado timestamptz not null default now(),
  perfil text,                     -- aliado, cliente, visitante, equipo
  correo text,
  nombre text,
  usuario_id uuid,
  avisado timestamptz
);
create index if not exists preguntas_interesados_preg on public.preguntas_interesados (pregunta_id);
alter table public.preguntas_interesados enable row level security;
revoke all on public.preguntas_interesados from anon, authenticated;
grant select on public.preguntas_interesados to authenticated;
drop policy if exists interesados_equipo on public.preguntas_interesados;
create policy interesados_equipo on public.preguntas_interesados for select to authenticated using (public.es_asesor());
-- Los que ya estaban (un correo por pregunta) pasan a la tabla.
insert into public.preguntas_interesados (pregunta_id, perfil, correo, avisado)
select q.id, q.perfil, q.correo, case when q.respuesta_enviada then now() end from public.preguntas_nuevas q
where q.correo is not null and not exists (select 1 from public.preguntas_interesados i where i.pregunta_id = q.id);

-- 3. Cada correo que sale (validación a la analista, escalamiento a Luis, consulta a la aseguradora) es un lote con su token.
create table if not exists public.preguntas_lotes (
  id bigint generated always as identity primary key,
  creado timestamptz not null default now(),
  tipo text not null check (tipo in ('validacion', 'escalamiento', 'aseguradora')),
  grupo text,
  aseguradora text,
  para text,                       -- a quién debía ir (analista, Luis o el funcionario de la aseguradora)
  enviado_a text,                  -- a quién salió de verdad (en modo prueba, Luis)
  buzon text,                      -- buzón de la analista desde el que sale la consulta a la aseguradora
  asunto text,
  token text not null default replace(gen_random_uuid()::text, '-', ''),
  ids bigint[] not null,           -- preguntas en el orden en que se numeraron
  prueba boolean not null default true,
  modo_envio text,                 -- brevo, graph, borrador
  cerrado timestamptz
);
create index if not exists preguntas_lotes_tipo on public.preguntas_lotes (tipo, creado);
alter table public.preguntas_lotes enable row level security;
revoke all on public.preguntas_lotes from anon, authenticated;

-- 4. Interruptor de modo prueba (1 = prueba, todo le llega a Luis). Activado por defecto.
insert into public.parametros_aliados (clave, valor, nota)
values ('justa_escalamiento_prueba', 1, '1 = modo prueba: validaciones, consultas a aseguradoras y respuestas a quien preguntó le llegan solo a Luis. 0 = producción.')
on conflict (clave) do nothing;

-- 5. Las respuestas (de la analista o de la aseguradora) quedan en la base del chat y la pregunta queda resuelta.
create or replace function public.responder_pregunta_srv(p_id bigint, p_respuesta text, p_fuente text default 'aseguradora')
returns bigint language plpgsql security definer set search_path = '' as $$
declare q public.preguntas_nuevas; nuevo bigint;
begin
  select * into q from public.preguntas_nuevas where id = p_id;
  if q.id is null or q.estado in ('resuelta', 'descartada') then return null; end if;
  insert into public.faq (pregunta, respuesta, publico, aseguradora, producto, fuente)
  values (left(q.pregunta, 600), left(p_respuesta, 4000), 'todos', coalesce(q.aseguradora_consulta, q.aseguradora), coalesce(q.grupo, q.producto),
          case when p_fuente ilike 'aseguradora%' then 'aseguradora' else 'equipo' end)
  on conflict ((lower(pregunta))) do update set respuesta = excluded.respuesta, actualizado = now()
  returning id into nuevo;
  update public.preguntas_nuevas set estado = 'resuelta', respuesta = left(p_respuesta, 4000), respondida_por = left(p_fuente, 120),
    respondida = now(), faq_id = nuevo, respondida_fuente = left(p_fuente, 120) where id = p_id;
  return nuevo;
end;
$$;
revoke all on function public.responder_pregunta_srv(bigint, text, text) from public, anon, authenticated;

-- El panel también deja la pregunta resuelta (antes quedaba como "respondida").
create or replace function public.responder_pregunta(p_id bigint, p_respuesta text, p_publico text default 'todos', p_pregunta text default null)
returns bigint language plpgsql security definer set search_path = '' as $$
declare q public.preguntas_nuevas; nuevo bigint; quien text;
begin
  if not public.es_asesor() then raise exception 'Sin permiso'; end if;
  select * into q from public.preguntas_nuevas where id = p_id;
  if q.id is null then raise exception 'No existe la pregunta'; end if;
  select email into quien from auth.users where id = auth.uid();
  insert into public.faq (pregunta, respuesta, publico, aseguradora, producto, fuente)
  values (left(coalesce(nullif(btrim(p_pregunta), ''), q.pregunta), 600), left(p_respuesta, 4000), coalesce(p_publico, 'todos'), coalesce(q.aseguradora_consulta, q.aseguradora), coalesce(q.grupo, q.producto), 'equipo')
  on conflict ((lower(pregunta))) do update set respuesta = excluded.respuesta, publico = excluded.publico, actualizado = now()
  returning id into nuevo;
  update public.preguntas_nuevas set estado = 'resuelta', respuesta = left(p_respuesta, 4000), respondida_por = quien, respondida = now(), faq_id = nuevo where id = p_id;
  return nuevo;
end;
$$;
revoke all on function public.responder_pregunta(bigint, text, text, text) from public, anon;
grant execute on function public.responder_pregunta(bigint, text, text, text) to authenticated;

-- 6. Clave para que las tareas programadas de Supabase llamen al servidor, y las tareas.
insert into public.sync_estado (clave, valor, actualizado)
values ('preguntas:clave', replace(gen_random_uuid()::text, '-', ''), now())
on conflict (clave) do nothing;

do $$ begin perform cron.unschedule('lpj-preguntas-validacion'); exception when others then null; end $$;
do $$ begin perform cron.unschedule('lpj-preguntas-lectura'); exception when others then null; end $$;
-- Martes y jueves a las 11:00 hora Colombia (16:00 UTC): validaciones, consultas autorizadas, recordatorios y escalamientos (Luis pidió solo dos días por semana).
-- Tres intentos por horario (la conexión de pg_net con Vercel a veces falla); el servidor corre solo el primero que llega.
select cron.schedule('lpj-preguntas-validacion', '0,4,8 16 * * 2,4',
  $$select net.http_post(url := 'https://lpj-consultores.vercel.app/api/preguntas?accion=ciclo&clave=' || (select valor from public.sync_estado where clave = 'preguntas:clave'),
     headers := '{"content-type":"application/json"}'::jsonb, body := '{}'::jsonb, timeout_milliseconds := 120000)$$);
-- Cada 20 minutos entre 7 a. m. y 8 p. m. (todos los días): lee las respuestas de la analista y de la aseguradora.
select cron.schedule('lpj-preguntas-lectura', '*/20 12-23,0 * * *',
  $$select net.http_post(url := 'https://lpj-consultores.vercel.app/api/preguntas?accion=leer&clave=' || (select valor from public.sync_estado where clave = 'preguntas:clave'),
     headers := '{"content-type":"application/json"}'::jsonb, body := '{}'::jsonb, timeout_milliseconds := 120000)$$);

select (select valor from public.parametros_aliados where clave = 'justa_escalamiento_prueba') modo_prueba,
  (select count(*) from public.preguntas_nuevas where estado = 'pendiente') pendientes,
  (select count(*) from public.preguntas_interesados) interesados,
  (select string_agg(jobname || ' ' || schedule, ', ') from cron.job where jobname like 'lpj-preguntas%') tareas;
