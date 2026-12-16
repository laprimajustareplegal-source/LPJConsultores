-- Migración 15/12/2026: lista semanal de preguntas por aseguradora y carga automática de sus respuestas a la base del chat.
alter table public.preguntas_nuevas add column if not exists semana_aseguradora date;
alter table public.preguntas_nuevas add column if not exists respondida_fuente text;

-- La usa solo el servidor (clave de servicio) cuando una aseguradora responde la lista semanal.
create or replace function public.responder_pregunta_srv(p_id bigint, p_respuesta text, p_fuente text default 'aseguradora')
returns bigint language plpgsql security definer set search_path = '' as $$
declare q public.preguntas_nuevas; nuevo bigint;
begin
  select * into q from public.preguntas_nuevas where id = p_id;
  if q.id is null or q.estado <> 'pendiente' then return null; end if;
  insert into public.faq (pregunta, respuesta, publico, aseguradora, producto, fuente)
  values (left(q.pregunta, 600), left(p_respuesta, 4000), 'todos', q.aseguradora, q.producto, 'aseguradora')
  on conflict ((lower(pregunta))) do update set respuesta = excluded.respuesta, actualizado = now()
  returning id into nuevo;
  update public.preguntas_nuevas set estado = 'respondida', respuesta = left(p_respuesta, 4000), respondida_por = left(p_fuente, 120),
    respondida = now(), faq_id = nuevo, respondida_fuente = left(p_fuente, 120) where id = p_id;
  return nuevo;
end;
$$;
revoke all on function public.responder_pregunta_srv(bigint, text, text) from public, anon, authenticated;
select (select count(*) from public.preguntas_nuevas where estado = 'pendiente') pendientes,
  (select string_agg(coalesce(aseguradora, 'sin aseguradora') || '=' || n, ', ') from (select aseguradora, count(*) n from public.preguntas_nuevas where estado = 'pendiente' group by 1 order by 2 desc) x) por_aseguradora;

-- Las respuestas que llegan de las aseguradoras quedan con fuente 'aseguradora' en la base del chat.
alter table public.faq drop constraint if exists faq_fuente_check;
alter table public.faq add constraint faq_fuente_check check (fuente in ('equipo', 'correo', 'chat', 'aseguradora'));
