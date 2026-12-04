-- Preguntas sin responder que se redirigen a la aseguradora (borrador en el buzón de la analista) y directorio de contactos.
create table if not exists public.contactos_aseguradoras (
  buzon_lpj text not null,        -- buzón de la analista que le escribe
  correo text not null,           -- funcionario de la aseguradora
  aseguradora text not null,
  nombre text,
  veces int not null default 0,   -- correos enviados en los últimos 6 meses
  temas text,                     -- asuntos tratados (para elegir por producto)
  ultimo timestamptz,
  primary key (buzon_lpj, correo)
);
alter table public.contactos_aseguradoras enable row level security;
revoke all on public.contactos_aseguradoras from anon, authenticated;
grant select on public.contactos_aseguradoras to authenticated;
drop policy if exists contactos_equipo on public.contactos_aseguradoras;
create policy contactos_equipo on public.contactos_aseguradoras for select to authenticated using (public.es_asesor());

alter table public.preguntas_nuevas add column if not exists consulta_aseguradora timestamptz;
alter table public.preguntas_nuevas add column if not exists consulta_buzon text;
alter table public.preguntas_nuevas add column if not exists consulta_para text;
alter table public.preguntas_nuevas add column if not exists consulta_conversacion text;
alter table public.preguntas_nuevas add column if not exists consulta_avisada boolean not null default false;
alter table public.preguntas_nuevas add column if not exists respuesta_propuesta text;
