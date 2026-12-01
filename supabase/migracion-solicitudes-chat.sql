-- Migración 30/11/2026: solicitudes hechas en el chat (con o sin cuenta) para el seguimiento automático
-- a los 3 y 7 días hábiles y para los comparativos estimados. Solo el servidor la lee y escribe.
create table if not exists public.solicitudes_chat (
  numero text primary key,
  creado timestamptz not null default now(),
  tipo text,
  producto text,
  nombre text,
  correo text,
  celular text,
  responsable_correo text,
  area text,
  estado text not null default 'abierta',
  seguimientos int not null default 0,
  ultimo_seguimiento timestamptz,
  cerrada timestamptz,
  comparativo text,
  token text not null
);
create index if not exists solicitudes_chat_estado on public.solicitudes_chat (estado, creado);
alter table public.solicitudes_chat enable row level security;
revoke all on public.solicitudes_chat from anon, authenticated;
