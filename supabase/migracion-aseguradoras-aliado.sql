-- Migración 09/12/2026: aseguradoras de cada aliado. Se puede ejecutar varias veces.
-- claves_propias: aseguradoras con las que el aliado ya trabaja directo (tiene clave); LPJ no le cotiza con ellas.
-- cotizar_con:    aseguradoras con las que LPJ sí le puede cotizar.
-- El aliado actualiza sus claves propias desde "Mis datos"; el equipo ve y ajusta las dos listas en el panel.

alter table public.aliados add column if not exists claves_propias text[] not null default '{}';
alter table public.aliados add column if not exists cotizar_con text[] not null default '{}';
alter table public.aliados add column if not exists aseguradoras_nota text check (char_length(aseguradoras_nota) <= 300);
alter table public.aliados add column if not exists aseguradoras_actualizado timestamptz;

-- Limpia una lista: sin vacíos ni repetidos, máximo 40 nombres de 60 caracteres.
create or replace function public.limpiar_aseguradoras(p text[])
returns text[]
language sql immutable set search_path = ''
as $$
  select coalesce(array_agg(x order by x), '{}')
  from (select distinct left(btrim(v), 60) as x from unnest(coalesce(p, '{}')) v where btrim(v) <> '' limit 40) t;
$$;

-- El aliado consulta sus aseguradoras.
create or replace function public.mis_aseguradoras()
returns table (claves_propias text[], cotizar_con text[], aseguradoras_nota text, aseguradoras_actualizado timestamptz)
language sql stable security definer set search_path = ''
as $$
  select a.claves_propias, a.cotizar_con, a.aseguradoras_nota, a.aseguradoras_actualizado
  from public.aliados a where a.usuario_id = auth.uid();
$$;

-- El aliado actualiza solo sus claves propias.
create or replace function public.guardar_mis_claves(p_claves text[])
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null then raise exception 'Inicie sesión.'; end if;
  update public.aliados
     set claves_propias = public.limpiar_aseguradoras(p_claves), aseguradoras_actualizado = now()
   where usuario_id = auth.uid();
  if not found then raise exception 'Esta cuenta no es de aliado.'; end if;
end;
$$;

-- El equipo ajusta las dos listas y la nota de cualquier aliado.
create or replace function public.guardar_aseguradoras_aliado(p_usuario uuid, p_claves text[], p_cotizar text[], p_nota text)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.es_asesor() then raise exception 'Solo el equipo de LPJ puede cambiar esto.'; end if;
  update public.aliados
     set claves_propias = public.limpiar_aseguradoras(p_claves),
         cotizar_con = public.limpiar_aseguradoras(p_cotizar),
         aseguradoras_nota = nullif(left(btrim(coalesce(p_nota, '')), 300), ''),
         aseguradoras_actualizado = now()
   where usuario_id = p_usuario;
  if not found then raise exception 'No se encontró el aliado.'; end if;
end;
$$;

revoke all on function public.limpiar_aseguradoras(text[]) from public, anon;
revoke all on function public.mis_aseguradoras() from public, anon;
revoke all on function public.guardar_mis_claves(text[]) from public, anon;
revoke all on function public.guardar_aseguradoras_aliado(uuid, text[], text[], text) from public, anon;
grant execute on function public.limpiar_aseguradoras(text[]) to authenticated;
grant execute on function public.mis_aseguradoras() to authenticated;
grant execute on function public.guardar_mis_claves(text[]) to authenticated;
grant execute on function public.guardar_aseguradoras_aliado(uuid, text[], text[], text) to authenticated;

notify pgrst, 'reload schema';
