-- Rendimiento de aliados: cotizaciones formales vs. pólizas emitidas por ramo, meta 10 %, y cupo de cotizaciones.
-- Cotización = solicitud de cotización del aliado al equipo (portal o chat con su sesión, incluye comparativos que
-- piden la cotización formal). Emisión = póliza de LevelUp a nombre del aliado con inicio en el periodo, o solicitud
-- del portal que quedó vigente (se toma el mayor de los dos por ramo para no contar doble).
-- Las cotizaciones estimadas del chat no cuentan: son ilimitadas. Se puede ejecutar varias veces.

create or replace function public.grupo_ramo(r text)
returns text language sql immutable set search_path = '' as $$
  select case
    when r is null or btrim(r) = '' then 'Otros'
    when r ~* 'soat' then 'SOAT'
    when r ~* 'cumplim|seriedad|disposiciones legales|judicial|cauci|anticipo|estabilidad' then 'Cumplimiento'
    when r ~* 'auto|veh[ií]c|moto|livian|pesado|taxi|flota' then 'Autos'
    when r ~* 'salud|m[eé]dic|hospital|prepagad|colsanitas|odontol' then 'Salud'
    when r ~* 'vida|accidente|exequi|desempleo|deudor|ap |educativ' then 'Vida y accidentes'
    when r ~* 'arrend' then 'Arrendamiento'
    when r ~* 'transport|mercanc|carga' then 'Transporte'
    when r ~* 'ciber|d ?& ?o|directores|manejo|infidelidad|financier|global bancari' then 'Financieros (ciber, D&O, manejo)'
    when r ~* 'responsabilidad|\mrc\M|civil' then 'Responsabilidad civil'
    when r ~* 'pyme|multirriesgo|empresarial|incendio|todo riesgo|da[ñn]o|hogar|copropiedad|terremoto|sustracc|equipo|maquinaria|rotura|montaje|construcci' then 'Daños (PYME, hogar, copropiedad)'
    else 'Otros' end;
$$;


alter table public.solicitudes_chat add column if not exists usuario_id uuid;
create index if not exists solicitudes_chat_usuario on public.solicitudes_chat (usuario_id, creado);

-- Ramo de una solicitud del portal (datos es una lista de {k, v}; el cotizador del portal es PYME).
create or replace function public.ramo_solicitud(d jsonb)
returns text language sql immutable set search_path = '' as $$
  select coalesce(
    case when jsonb_typeof(d) = 'array' then
      (select x ->> 'v' from jsonb_array_elements(d) x where jsonb_typeof(x) = 'object' and coalesce(x ->> 'k', '') ~* 'ramo|producto|seguro' limit 1)
    end, 'PYME');
$$;

-- Movimientos del aliado: una fila por cotización pedida o póliza emitida.
create or replace function public.movimientos_aliado(u uuid, desde_f date)
returns table (ramo text, tipo text, prima numeric, fecha date)
language sql stable security definer set search_path = '' as $$
  select public.grupo_ramo(public.ramo_solicitud(s.datos)), 'cot', null::numeric, s.creado::date
    from public.solicitudes s where s.usuario_id = u and s.tipo in ('cotizacion', 'mejora', 'renovacion') and s.creado >= desde_f
  union all
  select public.grupo_ramo(c.producto), 'cot', null, c.creado::date
    from public.solicitudes_chat c where c.usuario_id = u and c.tipo = 'cotizacion' and c.creado >= desde_f
  union all
  select public.grupo_ramo(l.ramo), 'emi_lu', l.prima, l.desde
    from public.lu_polizas l join public.aliados a on a.usuario_id = u
    where nullif(upper(trim(a.levelup_nombre)), '') is not null and upper(trim(l.aliado)) = upper(trim(a.levelup_nombre)) and l.desde >= desde_f
  union all
  select public.grupo_ramo(public.ramo_solicitud(s.datos)), 'emi_portal', null, s.actualizado::date
    from public.solicitudes s where s.usuario_id = u and s.estado = 'vigente' and s.actualizado >= desde_f;
$$;
revoke all on function public.movimientos_aliado(uuid, date) from public, anon, authenticated;

-- Detalle por ramo de un aliado. Sin parámetro: el aliado que llama. El equipo LPJ puede pedir cualquiera.
create or replace function public.rendimiento_aliado(p_usuario uuid default null, p_dias int default 180)
returns table (ramo text, cotizaciones int, emisiones int, prima_emitida numeric, tasa numeric, semaforo text)
language plpgsql stable security definer set search_path = '' as $$
declare u uuid := coalesce(p_usuario, auth.uid());
begin
  if u is null then raise exception 'Debe iniciar sesión'; end if;
  if u <> auth.uid() and not public.es_asesor() then raise exception 'Sin permiso'; end if;
  return query
  with m as (select * from public.movimientos_aliado(u, current_date - greatest(p_dias, 30))),
  g as (
    select m.ramo g,
      count(*) filter (where m.tipo = 'cot')::int nc,
      greatest(count(*) filter (where m.tipo = 'emi_lu'), count(*) filter (where m.tipo = 'emi_portal'))::int ne,
      coalesce(sum(m.prima) filter (where m.tipo = 'emi_lu'), 0) pr
    from m group by 1
  )
  select g.g, g.nc, g.ne, g.pr,
    case when g.nc > 0 then round(100.0 * g.ne / g.nc, 1) end,
    case when g.nc < 10 then 'en curso' when 100.0 * g.ne / g.nc >= 10 then 'verde' when 100.0 * g.ne / g.nc >= 5 then 'amarillo' else 'rojo' end
  from g order by g.nc desc, g.ne desc;
end;
$$;

-- Resumen y cupo de cotizaciones del aliado (las estimadas del chat no cuentan: son ilimitadas).
-- Regla (ajustable aquí): inicio = 8 cotizaciones hasta la primera emisión;
-- después, 10 cotizaciones al mes por cada póliza emitida en los últimos 90 días, mínimo 4 al mes.
create or replace function public.cupo_aliado(p_usuario uuid default null)
returns table (cotizaciones_total int, emisiones_total int, tasa_total numeric, emisiones_90d int,
               cotizaciones_mes int, cupo_mes int, disponibles int, etapa text, estado text)
language plpgsql stable security definer set search_path = '' as $$
declare u uuid := coalesce(p_usuario, auth.uid()); ct int; et int; e90 int; cm int; cupo int; disp int; et_txt text; est text;
begin
  if u is null then raise exception 'Debe iniciar sesión'; end if;
  if u <> auth.uid() and not public.es_asesor() then raise exception 'Sin permiso'; end if;
  select count(*) filter (where tipo = 'cot'),
         greatest(count(*) filter (where tipo = 'emi_lu'), count(*) filter (where tipo = 'emi_portal')),
         greatest(count(*) filter (where tipo = 'emi_lu' and fecha >= current_date - 90), count(*) filter (where tipo = 'emi_portal' and fecha >= current_date - 90)),
         count(*) filter (where tipo = 'cot' and fecha >= date_trunc('month', current_date))
    into ct, et, e90, cm from public.movimientos_aliado(u, current_date - 365);
  if et = 0 then et_txt := 'inicio'; cupo := 8; disp := greatest(8 - ct, 0);
  else et_txt := 'activo'; cupo := greatest(4, 10 * e90); disp := greatest(cupo - cm, 0); end if;
  est := case when ct < 10 then 'en curso' when 100.0 * et / ct >= 10 then 'verde' when 100.0 * et / ct >= 5 then 'amarillo' else 'rojo' end;
  return query select ct, et, case when ct > 0 then round(100.0 * et / ct, 1) end, e90, cm, cupo, disp, et_txt, est;
end;
$$;

-- Tablero del equipo: todos los aliados con su conversión del periodo.
create or replace function public.rendimiento_aliados(p_dias int default 180)
returns table (usuario_id uuid, aliado text, correo text, cotizaciones int, emisiones int, prima_emitida numeric, tasa numeric, semaforo text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.es_asesor() then raise exception 'Sin permiso'; end if;
  return query
  with x as (
    select al.usuario_id u, coalesce(nullif(al.levelup_nombre, ''), al.nombre) nom, au.email::text mail,
      (select count(*) from public.movimientos_aliado(al.usuario_id, current_date - p_dias) m where m.tipo = 'cot')::int nc,
      (select greatest(count(*) filter (where m.tipo = 'emi_lu'), count(*) filter (where m.tipo = 'emi_portal')) from public.movimientos_aliado(al.usuario_id, current_date - p_dias) m)::int ne,
      (select coalesce(sum(m.prima), 0) from public.movimientos_aliado(al.usuario_id, current_date - p_dias) m where m.tipo = 'emi_lu') pr
    from public.aliados al join auth.users au on au.id = al.usuario_id
  )
  select x.u, x.nom, x.mail, x.nc, x.ne, x.pr,
    case when x.nc > 0 then round(100.0 * x.ne / x.nc, 1) end,
    case when x.nc < 10 then 'en curso' when 100.0 * x.ne / x.nc >= 10 then 'verde' when 100.0 * x.ne / x.nc >= 5 then 'amarillo' else 'rojo' end
  from x order by x.nc desc;
end;
$$;

revoke all on function public.rendimiento_aliado(uuid, int) from public, anon;
revoke all on function public.cupo_aliado(uuid) from public, anon;
revoke all on function public.rendimiento_aliados(int) from public, anon;
grant execute on function public.rendimiento_aliado(uuid, int) to authenticated;
grant execute on function public.cupo_aliado(uuid) to authenticated;
grant execute on function public.rendimiento_aliados(int) to authenticated;
grant execute on function public.grupo_ramo(text) to authenticated;
