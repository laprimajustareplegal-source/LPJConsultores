-- Migración 28/11/2026: conocimiento extraído del correo histórico de los buzones técnicos (cotizaciones con tasas,
-- suscripción, condicionados, siniestros, requisitos). Sin datos de clientes ni comisiones. Solo el servidor lo lee y escribe.
create table if not exists public.correo_hallazgos (
  id text primary key,
  buzon text not null,
  fecha date,
  tipo text,
  producto text,
  aseguradora text,
  datos jsonb not null default '{}'::jsonb,
  aprendizaje text,
  creado timestamptz not null default now()
);
create index if not exists correo_hallazgos_producto on public.correo_hallazgos (producto);
create index if not exists correo_hallazgos_fecha on public.correo_hallazgos (fecha desc);
alter table public.correo_hallazgos enable row level security;
revoke all on public.correo_hallazgos from anon, authenticated;
grant execute on function public.es_admin() to authenticated;
