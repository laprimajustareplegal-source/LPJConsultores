-- Portal del aliado (dic 2026): enlace personal para referir clientes, atribución de referidos,
-- escala de niveles según lo definido por Luis y sesiones del asesor IA por WhatsApp. Se puede ejecutar varias veces.

-- 1. Código del enlace personal (laprimajusta.co/?a=codigo)
alter table public.aliados add column if not exists codigo text;
create unique index if not exists aliados_codigo on public.aliados (codigo) where codigo is not null;

create or replace function public.codigo_aliado_nuevo(p_nombre text)
returns text language plpgsql volatile security definer set search_path = '' as $$
declare base text; c text; i int := 0;
begin
  base := lower(regexp_replace(translate(split_part(trim(coalesce(p_nombre, '')), ' ', 1), 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunAEIOUUN'), '[^a-zA-Z0-9]', '', 'g'));
  if char_length(base) < 3 then base := 'aliado'; end if;
  base := left(base, 12);
  loop
    c := base || lpad(floor(random() * 10000)::int::text, 4, '0');
    exit when not exists (select 1 from public.aliados where codigo = c);
    i := i + 1;
    if i > 20 then c := base || substr(md5(random()::text), 1, 6); exit; end if;
  end loop;
  return c;
end; $$;
revoke all on function public.codigo_aliado_nuevo(text) from public, anon, authenticated;

create or replace function public.aliado_codigo_auto() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.codigo is null then new.codigo := public.codigo_aliado_nuevo(new.nombre); end if;
  return new;
end; $$;
drop trigger if exists aliado_codigo on public.aliados;
create trigger aliado_codigo before insert on public.aliados for each row execute function public.aliado_codigo_auto();

do $$ declare r record; begin
  for r in select usuario_id, nombre from public.aliados where codigo is null loop
    update public.aliados set codigo = public.codigo_aliado_nuevo(r.nombre) where usuario_id = r.usuario_id;
  end loop;
end $$;

create or replace function public.mi_codigo_aliado() returns text
language sql stable security definer set search_path = '' as $$
  select codigo from public.aliados where usuario_id = auth.uid();
$$;
revoke all on function public.mi_codigo_aliado() from public, anon;
grant execute on function public.mi_codigo_aliado() to authenticated;

-- 2. Solicitudes del chat que llegaron por el enlace de un aliado
alter table public.solicitudes_chat add column if not exists aliado_ref uuid references auth.users (id) on delete set null;
create index if not exists solicitudes_chat_aliado_ref on public.solicitudes_chat (aliado_ref) where aliado_ref is not null;

-- 3. Escala de niveles por prima recaudada en 12 meses (Plata 50, Oro 100, Diamante 200 millones)
update public.niveles_aliado set prima_minima = 50000000 where nombre = 'Plata';
update public.niveles_aliado set prima_minima = 100000000 where nombre = 'Oro';
update public.niveles_aliado set prima_minima = 200000000 where nombre = 'Diamante';

-- 4. Sesiones del asesor IA por WhatsApp para aliados vinculados (solo el servidor)
create table if not exists public.whatsapp_sesiones (
  telefono text primary key,
  usuario_id uuid not null references auth.users (id) on delete cascade,
  access_token text not null,
  expira timestamptz not null,
  creado timestamptz not null default now()
);
alter table public.whatsapp_sesiones enable row level security;
revoke all on public.whatsapp_sesiones from anon, authenticated;
