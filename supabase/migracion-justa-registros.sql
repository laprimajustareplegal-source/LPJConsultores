-- Migración 15/12/2026: lo que la persona le cuenta o le manda a Justa alimenta su cuenta.
-- 1) polizas_externas: pólizas que el cliente tiene con otras agencias (foto o PDF por el chat). El equipo las ve como
--    oportunidad de renovación antes del vencimiento. No se le envía nada automático al cliente.
-- 2) siniestros: avisos de siniestro hechos por el chat, con su estado, visibles para el cliente y para el equipo.
-- 3) Los documentos (RUT, cámara, cédula, estados financieros, renta) que llegan por el chat se guardan en public.archivos
--    (ya existe); para que el aliado vea en Documentos a los clientes que aún no tienen solicitud, clientes_documentos().
-- Las filas las crea el servidor del chat con la clave de servicio y el usuario verificado. Se puede ejecutar varias veces.

create table if not exists public.polizas_externas (
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid not null references auth.users (id) on delete cascade,
  aseguradora text, ramo text, numero text, tomador text, documento text,
  vigencia_desde date, vencimiento date, prima numeric, valor_asegurado numeric, placa text,
  intermediario text, detalle text check (char_length(detalle) <= 3000),
  archivo_ruta text,
  estado text not null default 'vigente' check (estado in ('vigente', 'contactado', 'cotizando', 'renovada_lpj', 'descartada')),
  nota_equipo text,
  creado timestamptz not null default now(),
  actualizado timestamptz not null default now()
);
create index if not exists polizas_externas_usuario on public.polizas_externas (usuario_id);
create index if not exists polizas_externas_venc on public.polizas_externas (vencimiento);
alter table public.polizas_externas enable row level security;
drop policy if exists polizas_externas_ver on public.polizas_externas;
create policy polizas_externas_ver on public.polizas_externas for select to authenticated using (usuario_id = auth.uid() or public.es_asesor());
drop policy if exists polizas_externas_borrar on public.polizas_externas;
create policy polizas_externas_borrar on public.polizas_externas for delete to authenticated using (usuario_id = auth.uid());
drop policy if exists polizas_externas_equipo on public.polizas_externas;
create policy polizas_externas_equipo on public.polizas_externas for update to authenticated using (public.es_asesor()) with check (public.es_asesor());
grant select, delete on public.polizas_externas to authenticated;
grant update (estado, nota_equipo, actualizado) on public.polizas_externas to authenticated;

create table if not exists public.siniestros (
  id uuid primary key default gen_random_uuid(),
  numero text unique not null,
  usuario_id uuid references auth.users (id) on delete set null,
  nombre text, documento text, correo text, celular text,
  poliza text, aseguradora text, ramo text, placa text,
  fecha_suceso date, lugar text, descripcion text check (char_length(descripcion) <= 4000),
  lesionados boolean, terceros boolean,
  archivos jsonb not null default '[]'::jsonb,
  estado text not null default 'recibido' check (estado in ('recibido', 'en_tramite', 'con_aseguradora', 'documentos_pendientes', 'pagado', 'objetado', 'cerrado')),
  nota_equipo text,
  creado timestamptz not null default now(),
  actualizado timestamptz not null default now()
);
create index if not exists siniestros_usuario on public.siniestros (usuario_id);
alter table public.siniestros enable row level security;
drop policy if exists siniestros_ver on public.siniestros;
create policy siniestros_ver on public.siniestros for select to authenticated using (usuario_id = auth.uid() or public.es_asesor());
drop policy if exists siniestros_equipo on public.siniestros;
create policy siniestros_equipo on public.siniestros for update to authenticated using (public.es_asesor()) with check (public.es_asesor());
grant select on public.siniestros to authenticated;
grant update (estado, nota_equipo, actualizado) on public.siniestros to authenticated;

alter table public.archivos add column if not exists cliente_nombre text check (char_length(cliente_nombre) <= 200);
-- Clientes del aliado que tienen documentos guardados (aunque todavía no tengan solicitud), para la pestaña Documentos.
create or replace function public.clientes_documentos()
returns table (nit text, nombre text)
language sql stable security definer set search_path = '' as $$
  select a.cliente_nit, max(coalesce(nullif(a.cliente_nombre, ''), 'Cliente'))
  from public.archivos a
  where a.usuario_id = auth.uid() and nullif(a.cliente_nit, '') is not null
  group by a.cliente_nit;
$$;
revoke all on function public.clientes_documentos() from public, anon;
grant execute on function public.clientes_documentos() to authenticated;
