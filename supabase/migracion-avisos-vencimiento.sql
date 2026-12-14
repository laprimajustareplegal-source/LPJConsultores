-- Migración 14/12/2026. Se puede ejecutar varias veces.
-- Avisos de vencimiento por correo, 30 días antes: al aliado (lista de las pólizas de sus clientes) y al cliente (su póliza).
-- Lo envía el cron diario de recordatorios (api/recordatorio-aliados) solo si parametros_aliados.avisos_vencimiento = 1.
-- Solo lee las tablas copiadas de LevelUp; no escribe nada en LevelUp.

create table if not exists public.avisos_vencimiento (
  id_poliza bigint not null,
  hasta date not null,
  destinatario text not null check (destinatario in ('aliado', 'cliente')),
  correo text,
  enviado timestamptz not null default now(),
  primary key (id_poliza, hasta, destinatario)
);
alter table public.avisos_vencimiento enable row level security;
revoke all on public.avisos_vencimiento from anon, authenticated;
grant select on public.avisos_vencimiento to authenticated;
drop policy if exists avisos_equipo on public.avisos_vencimiento;
create policy avisos_equipo on public.avisos_vencimiento for select to authenticated using (public.es_asesor());

insert into public.parametros_aliados (clave, valor)
select 'avisos_vencimiento', 0
where not exists (select 1 from public.parametros_aliados where clave = 'avisos_vencimiento');

-- Al cliente solo se le escribe si es directo de LPJ (aliado = DIRECTOS en LevelUp) o si es de un aliado con cuenta en la plataforma
-- (aliados.levelup_nombre igual al comercial de LevelUp). Los clientes de intermediarios sin cuenta no reciben correo de LPJ.
drop function if exists public.vencimientos_por_avisar(int);
-- Pólizas renovables que vencen en los próximos p_dias y no tienen aviso enviado, con el correo del cliente y el aliado dueño.
create or replace function public.vencimientos_por_avisar(p_dias int default 30)
returns table (id_poliza bigint, numero text, aseguradora text, ramo text, tomador text, placa text, hasta date, dias int,
               correo_cliente text, nombre_cliente text, aliado_usuario uuid, aliado_nombre text,
               aviso_aliado boolean, aviso_cliente boolean, es_directo boolean)
language sql stable security definer set search_path = '' as $$
  select p.id_poliza, p.numero, p.aseguradora, p.ramo, p.tomador, p.placa, p.hasta, (p.hasta - current_date)::int,
         nullif(lower(trim(c.email)), ''), coalesce(nullif(c.nombre, ''), p.tomador),
         a.usuario_id, a.nombre,
         exists (select 1 from public.avisos_vencimiento v where v.id_poliza = p.id_poliza and v.hasta = p.hasta and v.destinatario = 'aliado'),
         exists (select 1 from public.avisos_vencimiento v where v.id_poliza = p.id_poliza and v.hasta = p.hasta and v.destinatario = 'cliente'),
         upper(trim(coalesce(p.aliado, ''))) = 'DIRECTOS'
  from public.lu_polizas p
  left join public.lu_clientes c on c.id_cliente = p.id_cliente
  left join lateral (
    select al.usuario_id, al.nombre from public.aliados al
    where nullif(upper(trim(al.levelup_nombre)), '') is not null
      and (upper(trim(al.levelup_nombre)) = upper(trim(p.aliado)) or upper(trim(al.levelup_nombre)) = upper(trim(p.comercial)))
    limit 1
  ) a on true
  where p.vigente_en_levelup
    and p.hasta between current_date and current_date + greatest(coalesce(p_dias, 30), 1)
    and coalesce(upper(p.estado), '') !~ '(CANCEL|REVOC|ANUL)'
    and coalesce(upper(p.ramo), '') !~ '(CUMPLIMIENTO|CAUCI|JUDICIAL|SERIEDAD|DISPOSICIONES LEGALES|TRANSPORTE DE MERCANC.*VIAJE)'
  order by p.hasta;
$$;
revoke all on function public.vencimientos_por_avisar(int) from public, anon, authenticated;
grant execute on function public.vencimientos_por_avisar(int) to service_role;
grant select, insert on public.avisos_vencimiento to service_role;
