-- WhatsApp del asesor IA: mensajes recibidos y enviados por número.
-- Solo el servidor (clave de servicio) escribe; el equipo LPJ puede leer.
-- Se puede ejecutar varias veces.

create table if not exists public.whatsapp_mensajes (
  id bigserial primary key,
  telefono text not null check (telefono ~ '^[0-9]{8,15}$'),
  rol text not null check (rol in ('user', 'assistant')),
  texto text not null check (char_length(texto) <= 20000),
  wa_id text unique,
  creado timestamptz not null default now()
);

create index if not exists whatsapp_mensajes_tel_idx on public.whatsapp_mensajes (telefono, creado desc);

alter table public.whatsapp_mensajes enable row level security;

drop policy if exists "equipo lee whatsapp" on public.whatsapp_mensajes;
create policy "equipo lee whatsapp" on public.whatsapp_mensajes
  for select to authenticated
  using (public.es_asesor());

revoke all on public.whatsapp_mensajes from anon;
grant select on public.whatsapp_mensajes to authenticated;
