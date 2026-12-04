-- CRM del aliado: sus negocios (oportunidades) por etapa con seguimiento. Su cartera (pólizas, cuotas, renovaciones)
-- sale de la copia de LevelUp. Se puede ejecutar varias veces.

create table if not exists public.oportunidades (
  id uuid primary key default gen_random_uuid(),
  usuario_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  cliente text not null check (char_length(cliente) <= 200),
  nit text check (char_length(nit) <= 40),
  contacto text check (char_length(contacto) <= 200),          -- nombre, celular o correo del contacto
  ramo text check (char_length(ramo) <= 80),
  aseguradora_actual text check (char_length(aseguradora_actual) <= 80),
  prima_estimada numeric(16, 0),
  vencimiento date,                                            -- vencimiento de la póliza actual o fecha de decisión
  etapa text not null default 'prospecto' check (etapa in ('prospecto', 'diagnostico', 'cotizando', 'propuesta', 'negociacion', 'ganada', 'perdida')),
  proximo_seguimiento date,
  nota text check (char_length(nota) <= 2000),
  motivo_perdida text check (char_length(motivo_perdida) <= 300),
  solicitud_ref text,                                          -- id de solicitud del portal o número LPJ-... del chat
  creado timestamptz not null default now(),
  actualizado timestamptz not null default now()
);
create index if not exists oportunidades_usuario on public.oportunidades (usuario_id, etapa);
create unique index if not exists oportunidades_ref on public.oportunidades (solicitud_ref) where solicitud_ref is not null;

alter table public.oportunidades enable row level security;
revoke all on public.oportunidades from anon, authenticated;
grant select, insert, update, delete on public.oportunidades to authenticated;
drop policy if exists oportunidades_propias on public.oportunidades;
create policy oportunidades_propias on public.oportunidades for all to authenticated
  using (usuario_id = auth.uid() or public.es_asesor()) with check (usuario_id = auth.uid() or public.es_asesor());

-- Cada cotización que pide un aliado (portal o chat) entra sola a su CRM en la etapa "cotizando".
create or replace function public.oportunidad_desde_solicitud()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  begin
    if tg_table_name = 'solicitudes' then
      if new.tipo in ('cotizacion', 'mejora', 'renovacion') and exists (select 1 from public.aliados where usuario_id = new.usuario_id) then
        insert into public.oportunidades (usuario_id, cliente, nit, ramo, etapa, proximo_seguimiento, solicitud_ref)
        values (new.usuario_id, coalesce(nullif(new.empresa, ''), 'Cliente sin nombre'), new.cliente_nit, public.ramo_solicitud(new.datos), 'cotizando', current_date + 3, new.id::text)
        on conflict do nothing;
      end if;
    else
      if new.usuario_id is not null and new.tipo = 'cotizacion' and exists (select 1 from public.aliados where usuario_id = new.usuario_id) then
        insert into public.oportunidades (usuario_id, cliente, contacto, ramo, etapa, proximo_seguimiento, solicitud_ref)
        values (new.usuario_id, coalesce(nullif(new.nombre, ''), 'Cliente sin nombre'), nullif(concat_ws(' · ', new.celular, new.correo), ''), new.producto, 'cotizando', current_date + 3, new.numero)
        on conflict do nothing;
      end if;
    end if;
  exception when others then raise warning 'CRM aliado: %', sqlerrm;
  end;
  return new;
end;
$$;
drop trigger if exists oportunidad_solicitud on public.solicitudes;
create trigger oportunidad_solicitud after insert on public.solicitudes for each row execute function public.oportunidad_desde_solicitud();
drop trigger if exists oportunidad_solicitud_chat on public.solicitudes_chat;
create trigger oportunidad_solicitud_chat after insert on public.solicitudes_chat for each row execute function public.oportunidad_desde_solicitud();

-- Renovaciones de la cartera del aliado (pólizas de LevelUp donde figura como comercial) que vencen en los próximos días.
create or replace function public.renovaciones_aliado(p_dias int default 60, p_usuario uuid default null)
returns table (id_poliza bigint, tomador text, ramo text, aseguradora text, numero text, hasta date, dias int)
language plpgsql stable security definer set search_path = '' as $$
declare u uuid := coalesce(p_usuario, auth.uid()); nom text;
begin
  if u <> auth.uid() and not public.es_asesor() then raise exception 'Sin permiso'; end if;
  select nullif(upper(trim(levelup_nombre)), '') into nom from public.aliados where usuario_id = u;
  if nom is null then return; end if;
  return query select l.id_poliza, l.tomador, l.ramo, l.aseguradora, l.numero, l.hasta, (l.hasta - current_date)::int
    from public.lu_polizas l
    where l.vigente_en_levelup and (upper(trim(l.comercial)) = nom or upper(trim(l.aliado)) = nom)
      and l.hasta between current_date and current_date + p_dias
    order by l.hasta;
end;
$$;
revoke all on function public.renovaciones_aliado(int, uuid) from public, anon;
grant execute on function public.renovaciones_aliado(int, uuid) to authenticated;
