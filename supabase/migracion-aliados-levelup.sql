-- Migración 15/12/2026: aliados que ya trabajan con LPJ y están en LevelUp (Broker UP).
-- El equipo carga la lista de esos aliados con el correo que tienen en LevelUp. Cuando uno de ellos crea su cuenta en
-- laprimajusta.co con ESE correo y lo confirma, su perfil de aliado queda habilitado solo: queda enlazado con su nombre
-- de LevelUp (para ver de una vez las pólizas que ya tiene allá) y su vinculación queda aprobada, porque ya tiene contrato.
-- No se le envía ningún correo a nadie. Se puede ejecutar varias veces.

create table if not exists public.aliados_preaprobados (
  correo text primary key check (correo = lower(trim(correo)) and position('@' in correo) > 1),
  levelup_nombre text not null check (char_length(levelup_nombre) <= 200),   -- nombre del aliado tal como aparece en LevelUp
  nombre text check (char_length(nombre) <= 200),
  celular text check (char_length(celular) <= 30),
  nota text check (char_length(nota) <= 300),
  creado timestamptz not null default now(),
  usuario_id uuid references auth.users (id) on delete set null,              -- cuenta que lo activó
  activado_en timestamptz
);
alter table public.aliados_preaprobados enable row level security;
revoke all on public.aliados_preaprobados from anon, authenticated;
drop policy if exists preaprobados_admin on public.aliados_preaprobados;
create policy preaprobados_admin on public.aliados_preaprobados for select to authenticated using (public.es_admin());
grant select on public.aliados_preaprobados to authenticated;

-- De dónde salió cada aliado: 'plataforma' (se inscribió en la página) o 'levelup' (ya trabajaba con LPJ).
alter table public.aliados add column if not exists origen text not null default 'plataforma';
-- Aliados que ya estaban antes de la plataforma: los enlazados con LevelUp o los que firmaron contrato en papel.
update public.aliados a set origen = 'levelup'
where a.origen <> 'levelup' and (nullif(trim(a.levelup_nombre), '') is not null
  or exists (select 1 from public.vinculacion_aliado v where v.usuario_id = a.usuario_id and v.nota_equipo like 'Vinculado antes del portal%'));

-- Habilita al aliado de LevelUp. La usa la cuenta al entrar (activar_aliado_levelup) y el administrador al cargar la lista.
create or replace function public.habilitar_aliado_levelup(p_usuario uuid)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  u record; pre record;
begin
  select id, lower(email) as correo, email_confirmed_at into u from auth.users where id = p_usuario;
  if u.id is null or u.email_confirmed_at is null then return jsonb_build_object('activado', false); end if;
  select * into pre from public.aliados_preaprobados where correo = u.correo;
  if pre.correo is null then return jsonb_build_object('activado', false); end if;
  if exists (select 1 from public.asesores where usuario_id = u.id) then return jsonb_build_object('activado', false, 'motivo', 'cuenta del equipo'); end if;
  insert into public.aliados (usuario_id, nombre, porcentaje, levelup_nombre, origen)
  values (u.id, left(coalesce(pre.nombre, pre.levelup_nombre), 120), 60, upper(trim(pre.levelup_nombre)), 'levelup')
  on conflict (usuario_id) do update set levelup_nombre = coalesce(nullif(public.aliados.levelup_nombre, ''), excluded.levelup_nombre), origen = 'levelup';
  insert into public.vinculacion_aliado (usuario_id, nombre, correo, telefono, estado, nota_equipo, revisado_en)
  values (u.id, coalesce(pre.nombre, pre.levelup_nombre), u.correo, pre.celular, 'aprobado',
          'Aliado vigente en LevelUp: perfil habilitado al crear su cuenta con el correo registrado.', now())
  on conflict (usuario_id) do update set estado = 'aprobado', revisado_en = now(),
    nota_equipo = 'Aliado vigente en LevelUp: perfil habilitado al crear su cuenta con el correo registrado.'
  where public.vinculacion_aliado.estado <> 'aprobado';
  update public.perfiles set nombre = coalesce(nullif(nombre, ''), pre.nombre), celular = coalesce(nullif(celular, ''), pre.celular) where id = u.id;
  update public.aliados_preaprobados set usuario_id = u.id, activado_en = coalesce(activado_en, now()) where correo = u.correo;
  return jsonb_build_object('activado', true, 'levelup_nombre', upper(trim(pre.levelup_nombre)));
end;
$$;
revoke all on function public.habilitar_aliado_levelup(uuid) from public, anon, authenticated;

-- La llama la página cuando la persona entra: si su correo (confirmado) está en la lista, queda habilitada como aliado.
create or replace function public.activar_aliado_levelup()
returns jsonb
language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null then return jsonb_build_object('activado', false); end if;
  return public.habilitar_aliado_levelup(auth.uid());
end;
$$;
revoke all on function public.activar_aliado_levelup() from public, anon;
grant execute on function public.activar_aliado_levelup() to authenticated;

-- El administrador carga o actualiza la lista (correo, levelup_nombre, nombre, celular). Si alguno ya tiene cuenta
-- confirmada con ese correo, queda habilitado de una vez. No envía correos.
create or replace function public.guardar_aliados_preaprobados(p_filas jsonb)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  f jsonb; n int := 0; act int := 0; uid uuid; r jsonb;
begin
  if not public.es_admin() then raise exception 'Solo el administrador puede cargar esta lista'; end if;
  for f in select * from jsonb_array_elements(coalesce(p_filas, '[]'::jsonb)) loop
    if nullif(trim(f ->> 'correo'), '') is null or nullif(trim(f ->> 'levelup_nombre'), '') is null then continue; end if;
    insert into public.aliados_preaprobados (correo, levelup_nombre, nombre, celular, nota)
    values (lower(trim(f ->> 'correo')), upper(trim(f ->> 'levelup_nombre')), nullif(trim(f ->> 'nombre'), ''), nullif(trim(f ->> 'celular'), ''), nullif(trim(f ->> 'nota'), ''))
    on conflict (correo) do update set levelup_nombre = excluded.levelup_nombre, nombre = coalesce(excluded.nombre, public.aliados_preaprobados.nombre),
      celular = coalesce(excluded.celular, public.aliados_preaprobados.celular), nota = coalesce(excluded.nota, public.aliados_preaprobados.nota);
    n := n + 1;
    select id into uid from auth.users where lower(email) = lower(trim(f ->> 'correo')) and email_confirmed_at is not null;
    if uid is not null then
      r := public.habilitar_aliado_levelup(uid);
      if (r ->> 'activado')::boolean then act := act + 1; end if;
    end if;
  end loop;
  return jsonb_build_object('guardados', n, 'habilitados_ya', act);
end;
$$;
revoke all on function public.guardar_aliados_preaprobados(jsonb) from public, anon;
grant execute on function public.guardar_aliados_preaprobados(jsonb) to authenticated;

-- Parámetro: los correos automáticos a los aliados que vienen de LevelUp quedan apagados hasta que Luis y Nicolás autoricen.
insert into public.parametros_aliados (clave, valor, nota)
values ('correos_aliados_levelup', 0, '0 = no enviar ningún correo automático a aliados que vienen de LevelUp; 1 = enviarlos')
on conflict (clave) do nothing;
