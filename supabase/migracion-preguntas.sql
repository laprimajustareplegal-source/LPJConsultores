-- Preguntas del día a día: base de respuestas operativas (FAQ) y preguntas nuevas que el chat no supo responder.
-- El chat busca primero en la FAQ; si no encuentra, registra la pregunta nueva y el equipo la responde en el panel.
-- Al responderla, pasa a la FAQ y el chat ya la sabe. Se puede ejecutar varias veces.

create table if not exists public.faq (
  id bigint generated always as identity primary key,
  pregunta text not null check (char_length(pregunta) <= 600),
  respuesta text not null check (char_length(respuesta) <= 4000),
  publico text not null default 'todos' check (publico in ('todos', 'cliente', 'aliado', 'equipo')),
  aseguradora text,
  producto text,
  fuente text not null default 'equipo' check (fuente in ('equipo', 'correo', 'chat')),
  aprobada boolean not null default true,       -- las sacadas de correos quedan por revisar (false) si hay duda
  veces int not null default 0,                 -- cuántas veces la usó el chat
  creado timestamptz not null default now(),
  actualizado timestamptz not null default now(),
  busqueda tsvector generated always as (
    to_tsvector('spanish', coalesce(pregunta, '') || ' ' || coalesce(aseguradora, '') || ' ' || coalesce(producto, '') || ' ' || coalesce(respuesta, ''))
  ) stored
);
create index if not exists faq_busqueda on public.faq using gin (busqueda);
create unique index if not exists faq_pregunta_unica on public.faq (lower(pregunta));

create table if not exists public.preguntas_nuevas (
  id bigint generated always as identity primary key,
  creado timestamptz not null default now(),
  pregunta text not null check (char_length(pregunta) <= 600),
  contexto text check (char_length(contexto) <= 2000),
  perfil text,                                  -- cliente, aliado, equipo, visitante
  correo text,                                  -- de quien preguntó, si se sabe (para avisarle la respuesta)
  aseguradora text,
  producto text,
  donde_buscar text,                            -- aseguradora, área o fuente sugerida
  area text,                                    -- quién debe responder: vida y generales (Claudia), autos y cumplimiento (Jaleidis), cartera (Johanna), comercial (Luis)
  veces int not null default 1,
  estado text not null default 'pendiente' check (estado in ('pendiente', 'respondida', 'descartada')),
  respuesta text check (char_length(respuesta) <= 4000),
  respondida_por text,
  respondida timestamptz,
  avisada boolean not null default false,       -- ya se incluyó en el resumen al equipo
  faq_id bigint references public.faq (id) on delete set null
);
create index if not exists preguntas_nuevas_estado on public.preguntas_nuevas (estado, creado desc);

alter table public.faq enable row level security;
alter table public.preguntas_nuevas enable row level security;
revoke all on public.faq from anon, authenticated;
revoke all on public.preguntas_nuevas from anon, authenticated;
grant select, insert, update, delete on public.faq to authenticated;
grant select, update on public.preguntas_nuevas to authenticated;
drop policy if exists faq_equipo on public.faq;
create policy faq_equipo on public.faq for all to authenticated using (public.es_asesor()) with check (public.es_asesor());
drop policy if exists preguntas_equipo on public.preguntas_nuevas;
create policy preguntas_equipo on public.preguntas_nuevas for all to authenticated using (public.es_asesor()) with check (public.es_asesor());

-- Búsqueda para el chat (la llama el servidor con la clave de servicio).
create or replace function public.buscar_faq(p_texto text, p_publico text default 'todos', p_limite int default 5)
returns table (id bigint, pregunta text, respuesta text, aseguradora text, producto text, rango real)
language sql stable set search_path = '' as $$
  select f.id, f.pregunta, f.respuesta, f.aseguradora, f.producto,
         ts_rank(f.busqueda, websearch_to_tsquery('spanish', p_texto)) r
  from public.faq f
  where f.aprobada
    and (f.publico = 'todos' or f.publico = p_publico or p_publico = 'equipo')
    and f.busqueda @@ websearch_to_tsquery('spanish', p_texto)
  order by r desc
  limit least(greatest(p_limite, 1), 10);
$$;
revoke all on function public.buscar_faq(text, text, int) from public, anon, authenticated;

-- El equipo responde una pregunta nueva desde el panel: queda en la FAQ.
create or replace function public.responder_pregunta(p_id bigint, p_respuesta text, p_publico text default 'todos', p_pregunta text default null)
returns bigint language plpgsql security definer set search_path = '' as $$
declare q public.preguntas_nuevas; nuevo bigint; quien text;
begin
  if not public.es_asesor() then raise exception 'Sin permiso'; end if;
  select * into q from public.preguntas_nuevas where id = p_id;
  if q.id is null then raise exception 'No existe la pregunta'; end if;
  select email into quien from auth.users where id = auth.uid();
  insert into public.faq (pregunta, respuesta, publico, aseguradora, producto, fuente)
  values (left(coalesce(nullif(btrim(p_pregunta), ''), q.pregunta), 600), left(p_respuesta, 4000), coalesce(p_publico, 'todos'), q.aseguradora, q.producto, 'chat')
  on conflict ((lower(pregunta))) do update set respuesta = excluded.respuesta, publico = excluded.publico, actualizado = now()
  returning id into nuevo;
  update public.preguntas_nuevas set estado = 'respondida', respuesta = left(p_respuesta, 4000), respondida_por = quien, respondida = now(), faq_id = nuevo where id = p_id;
  return nuevo;
end;
$$;
revoke all on function public.responder_pregunta(bigint, text, text, text) from public, anon;
grant execute on function public.responder_pregunta(bigint, text, text, text) to authenticated;

create or replace function public.sumar_uso_faq(p_ids bigint[])
returns void language sql security definer set search_path = '' as $$
  update public.faq set veces = veces + 1 where id = any (p_ids);
$$;
revoke all on function public.sumar_uso_faq(bigint[]) from public, anon, authenticated;

alter table public.preguntas_nuevas add column if not exists respuesta_enviada boolean not null default false;
