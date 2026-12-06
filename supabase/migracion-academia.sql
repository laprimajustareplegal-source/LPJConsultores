-- Academia LPJ: avance de cada aliado por lección (el asesor IA registra el puntaje del quiz o simulacro).
-- Se aprueba con 80 o más. Se puede ejecutar varias veces.

create table if not exists public.academia_progreso (
  usuario_id uuid not null references auth.users (id) on delete cascade,
  leccion text not null check (leccion ~ '^n[1-5]-[a-z0-9-]{2,40}$'),
  puntaje int not null check (puntaje between 0 and 100),
  mejor int not null default 0 check (mejor between 0 and 100),
  aprobada boolean not null default false,
  intentos int not null default 1,
  nota text check (char_length(nota) <= 500),
  actualizado timestamptz not null default now(),
  primary key (usuario_id, leccion)
);
alter table public.academia_progreso enable row level security;
revoke all on public.academia_progreso from anon, authenticated;
grant select on public.academia_progreso to authenticated;
drop policy if exists academia_ver on public.academia_progreso;
create policy academia_ver on public.academia_progreso for select to authenticated using (usuario_id = auth.uid() or public.es_asesor());

-- Lo llama el servidor del chat (con la sesión del aliado) al terminar un quiz o simulacro.
create or replace function public.registrar_avance_academia(p_leccion text, p_puntaje int, p_nota text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := auth.uid(); r public.academia_progreso;
begin
  if u is null then raise exception 'Debe iniciar sesión'; end if;
  if p_puntaje is null or p_puntaje < 0 or p_puntaje > 100 then raise exception 'Puntaje inválido'; end if;
  insert into public.academia_progreso (usuario_id, leccion, puntaje, mejor, aprobada, nota)
  values (u, p_leccion, p_puntaje, p_puntaje, p_puntaje >= 80, left(p_nota, 500))
  on conflict (usuario_id, leccion) do update set
    puntaje = excluded.puntaje, mejor = greatest(public.academia_progreso.mejor, excluded.puntaje),
    aprobada = public.academia_progreso.aprobada or excluded.puntaje >= 80,
    intentos = public.academia_progreso.intentos + 1, nota = coalesce(excluded.nota, public.academia_progreso.nota), actualizado = now()
  returning * into r;
  return jsonb_build_object('leccion', r.leccion, 'puntaje', r.puntaje, 'mejor', r.mejor, 'aprobada', r.aprobada, 'intentos', r.intentos);
end;
$$;
revoke all on function public.registrar_avance_academia(text, int, text) from public, anon;
grant execute on function public.registrar_avance_academia(text, int, text) to authenticated;
