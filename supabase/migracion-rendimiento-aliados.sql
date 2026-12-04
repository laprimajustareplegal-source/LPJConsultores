-- Rendimiento de aliados: cotizaciones formales vs. pólizas emitidas por ramo, meta 10 %, y cupo de cotizaciones.
-- Cotización formal = cotización enviada por el equipo técnico al correo del aliado (cotizaciones_correo).
-- Emisión = póliza de LevelUp a nombre del aliado con inicio de vigencia en el periodo (lu_polizas).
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

-- Detalle por ramo de un aliado. Sin parámetro: el aliado que llama. El equipo LPJ puede pedir cualquiera.
create or replace function public.rendimiento_aliado(p_usuario uuid default null, p_dias int default 180)
returns table (ramo text, cotizaciones int, emisiones int, prima_emitida numeric, tasa numeric, semaforo text)
language plpgsql stable security definer set search_path = '' as $$
declare
  u uuid := coalesce(p_usuario, auth.uid());
  correo text; nombre text; desde_f date := current_date - greatest(p_dias, 30);
begin
  if u is null then raise exception 'Debe iniciar sesión'; end if;
  if u <> auth.uid() and not public.es_asesor() then raise exception 'Sin permiso'; end if;
  select lower(coalesce(au.email, p.correo)) into correo from auth.users au left join public.perfiles p on p.id = au.id where au.id = u;
  select nullif(upper(trim(a.levelup_nombre)), '') into nombre from public.aliados a where a.usuario_id = u;
  return query
  with c as (
    select public.grupo_ramo(q.ramo) g, count(*)::int n from public.cotizaciones_correo q
    where correo is not null and correo = any (q.destinatarios) and q.enviado >= desde_f group by 1
  ), e as (
    select public.grupo_ramo(l.ramo) g, count(*)::int n, coalesce(sum(l.prima), 0) prima from public.lu_polizas l
    where nombre is not null and upper(trim(l.aliado)) = nombre and l.desde >= desde_f group by 1
  ), t as (
    select coalesce(c.g, e.g) g, coalesce(c.n, 0) nc, coalesce(e.n, 0) ne, coalesce(e.prima, 0) pr from c full join e on e.g = c.g
  )
  select t.g, t.nc, t.ne, t.pr,
    case when t.nc > 0 then round(100.0 * t.ne / t.nc, 1) end,
    case when t.nc < 10 then 'en curso'
         when 100.0 * t.ne / t.nc >= 10 then 'verde'
         when 100.0 * t.ne / t.nc >= 5 then 'amarillo'
         else 'rojo' end
  from t order by t.nc desc, t.ne desc;
end;
$$;

-- Resumen y cupo de cotizaciones formales del aliado.
-- Regla (ajustable aquí): inicio = 8 cotizaciones formales hasta la primera emisión;
-- después, 10 cotizaciones formales al mes por cada póliza emitida en los últimos 90 días, mínimo 4 al mes.
create or replace function public.cupo_aliado(p_usuario uuid default null)
returns table (cotizaciones_total int, emisiones_total int, tasa_total numeric, emisiones_90d int,
               cotizaciones_mes int, cupo_mes int, disponibles int, etapa text, estado text)
language plpgsql stable security definer set search_path = '' as $$
declare
  u uuid := coalesce(p_usuario, auth.uid());
  correo text; nombre text; ct int; et int; e90 int; cm int; cupo int; et_txt text; est text;
begin
  if u is null then raise exception 'Debe iniciar sesión'; end if;
  if u <> auth.uid() and not public.es_asesor() then raise exception 'Sin permiso'; end if;
  select lower(coalesce(au.email, p.correo)) into correo from auth.users au left join public.perfiles p on p.id = au.id where au.id = u;
  select nullif(upper(trim(a.levelup_nombre)), '') into nombre from public.aliados a where a.usuario_id = u;
  select count(*) into ct from public.cotizaciones_correo q where correo is not null and correo = any (q.destinatarios) and q.enviado >= current_date - 365;
  select count(*) into cm from public.cotizaciones_correo q where correo is not null and correo = any (q.destinatarios) and q.enviado >= date_trunc('month', current_date);
  select count(*) into et from public.lu_polizas l where nombre is not null and upper(trim(l.aliado)) = nombre and l.desde >= current_date - 365;
  select count(*) into e90 from public.lu_polizas l where nombre is not null and upper(trim(l.aliado)) = nombre and l.desde >= current_date - 90;
  if et = 0 then
    et_txt := 'inicio'; cupo := greatest(8 - ct, 0) + cm;  -- 8 en total hasta la primera emisión
  else
    et_txt := 'activo'; cupo := greatest(4, 10 * e90);
  end if;
  est := case when ct < 10 then 'en curso'
              when 100.0 * et / ct >= 10 then 'verde'
              when 100.0 * et / ct >= 5 then 'amarillo' else 'rojo' end;
  return query select ct, et, case when ct > 0 then round(100.0 * et / ct, 1) end, e90, cm, cupo, greatest(cupo - cm, 0), et_txt, est;
end;
$$;

-- Tablero del equipo: todos los aliados con su conversión de los últimos 180 días.
create or replace function public.rendimiento_aliados(p_dias int default 180)
returns table (usuario_id uuid, aliado text, correo text, cotizaciones int, emisiones int, prima_emitida numeric, tasa numeric, semaforo text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.es_asesor() then raise exception 'Sin permiso'; end if;
  return query
  with a as (
    select al.usuario_id u, coalesce(nullif(al.levelup_nombre, ''), al.nombre) nom, lower(au.email) mail, nullif(upper(trim(al.levelup_nombre)), '') lu
    from public.aliados al join auth.users au on au.id = al.usuario_id
  ), x as (
    select a.u, a.nom, a.mail,
      (select count(*)::int from public.cotizaciones_correo q where a.mail = any (q.destinatarios) and q.enviado >= current_date - p_dias) nc,
      (select count(*)::int from public.lu_polizas l where a.lu is not null and upper(trim(l.aliado)) = a.lu and l.desde >= current_date - p_dias) ne,
      (select coalesce(sum(l.prima), 0) from public.lu_polizas l where a.lu is not null and upper(trim(l.aliado)) = a.lu and l.desde >= current_date - p_dias) pr
    from a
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
