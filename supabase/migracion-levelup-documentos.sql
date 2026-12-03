-- Documentos de LevelUp (pólizas, reclamos y biblioteca del cliente), copiados en solo lectura.
-- Los archivos quedan en el bucket privado levelup-docs; aquí se guarda el índice.
create table if not exists public.lu_documentos (
  id_version bigint primary key,            -- IdVersionDocumentoCliente (cada versión es un archivo)
  id_documento bigint,                      -- IdDocumentoCliente
  id_cliente bigint,
  cliente text,
  id_poliza bigint,
  id_reclamo bigint,
  proceso text,                             -- poliza | reclamo | cliente
  categoria text, subcategoria text, tipo text, descripcion text,
  fecha_actualizacion date, fecha_vencimiento date,
  cargado_por text,
  aliado text,                              -- copiado de la póliza para que el aliado vea lo de sus clientes
  origen text,                              -- ruta del archivo en LevelUp
  ruta text,                                -- ruta en el bucket levelup-docs (null si no se pudo bajar)
  bytes integer, tipo_mime text,
  interno boolean not null default false,   -- comisiones, facturación: nunca se muestran a clientes ni aliados
  visto timestamptz not null default now()
);
create index if not exists lu_documentos_poliza on public.lu_documentos (id_poliza);
create index if not exists lu_documentos_cliente on public.lu_documentos (id_cliente);

alter table public.lu_polizas add column if not exists docs_revisado timestamptz;
alter table public.lu_reclamos add column if not exists docs_revisado timestamptz;
alter table public.lu_clientes add column if not exists docs_revisado timestamptz;

alter table public.lu_documentos enable row level security;
revoke all on public.lu_documentos from anon, authenticated;
grant select on public.lu_documentos to authenticated;
drop policy if exists lu_documentos_ver on public.lu_documentos;
create policy lu_documentos_ver on public.lu_documentos for select to authenticated using (
  public.es_asesor()
  or (not interno and id_cliente = public.mi_cliente_levelup())
  or (not interno and upper(trim(aliado)) = public.mi_nombre_aliado_levelup()));

insert into storage.buckets (id, name, public) values ('levelup-docs', 'levelup-docs', false)
on conflict (id) do nothing;
