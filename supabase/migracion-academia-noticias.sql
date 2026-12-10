-- Migración 10/12/2026. Se puede ejecutar varias veces.
-- 1) Academia opcional: el aliado que ya sabe de seguros puede marcar que no la hará.
-- 2) Noticias para aliados: productos, campañas y concursos de las aseguradoras que publica el equipo.

alter table public.aliados add column if not exists academia_omitida boolean not null default false;

create or replace function public.mi_academia_omitida()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select a.academia_omitida from public.aliados a where a.usuario_id = auth.uid()), false);
$$;
revoke all on function public.mi_academia_omitida() from public, anon;
grant execute on function public.mi_academia_omitida() to authenticated;

create or replace function public.marcar_academia(p_omitir boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Debe iniciar sesión'; end if;
  update public.aliados set academia_omitida = coalesce(p_omitir, false) where usuario_id = auth.uid();
  if not found then raise exception 'Solo para aliados'; end if;
  return coalesce(p_omitir, false);
end;
$$;
revoke all on function public.marcar_academia(boolean) from public, anon;
grant execute on function public.marcar_academia(boolean) to authenticated;

create table if not exists public.noticias_aliados (
  id uuid primary key default gen_random_uuid(),
  titulo text not null check (char_length(titulo) between 3 and 160),
  cuerpo text not null check (char_length(cuerpo) between 3 and 3000),
  aseguradora text check (char_length(aseguradora) <= 60),
  tipo text not null default 'producto' check (tipo in ('producto', 'campana', 'concurso', 'novedad')),
  enlace text check (enlace is null or enlace ~ '^https://'),
  vence date,
  publicada boolean not null default true,
  creado timestamptz not null default now(),
  autor uuid default auth.uid()
);
alter table public.noticias_aliados enable row level security;
revoke all on public.noticias_aliados from anon, authenticated;
grant select, insert, update, delete on public.noticias_aliados to authenticated;
drop policy if exists noticias_ver on public.noticias_aliados;
create policy noticias_ver on public.noticias_aliados for select to authenticated
  using (public.es_asesor() or (publicada and (vence is null or vence >= (now() at time zone 'America/Bogota')::date)
         and exists (select 1 from public.aliados a where a.usuario_id = auth.uid())));
drop policy if exists noticias_equipo on public.noticias_aliados;
create policy noticias_equipo on public.noticias_aliados for all to authenticated
  using (public.es_asesor()) with check (public.es_asesor());
