-- Migración 15/12/2026: Mis negocios del aliado, versión 2.
-- 1) Comisión estimada de cada negocio y estado de su cotización con el equipo (función negocios_detalle).
-- 2) Renovaciones que entran solas a sus negocios 45 días antes del vencimiento (renovaciones_a_negocios).
-- 3) Cierre automático: cuando la póliza aparece emitida en LevelUp, el negocio pasa a "Emitida" (cerrar_negocios_levelup).
-- 4) Recordatorio por WhatsApp: el aliado lo activa en Mis datos (perfiles.recordatorio_whatsapp).
-- Las dos tareas corren cada día después de la copia de LevelUp. Se puede ejecutar varias veces.

alter table public.oportunidades add column if not exists poliza_ref text;          -- id_poliza de LevelUp (renovación o póliza emitida)
alter table public.oportunidades add column if not exists origen text;              -- manual, chat, solicitud, renovacion
alter table public.oportunidades add column if not exists cerrada_auto boolean not null default false;
create unique index if not exists oportunidades_poliza on public.oportunidades (usuario_id, poliza_ref) where poliza_ref is not null and origen = 'renovacion';

alter table public.perfiles add column if not exists recordatorio_whatsapp boolean not null default false;
grant update (recordatorio_whatsapp) on public.perfiles to authenticated;

-- Nombre comparable: mayúsculas, sin tildes, sin signos ni tipos de sociedad.
create or replace function public.nombre_cmp(t text)
returns text language sql immutable set search_path = '' as $$
  select trim(regexp_replace(regexp_replace(translate(upper(coalesce(t, '')), 'ÁÉÍÓÚÜÑ', 'AEIOUUN'), '[^A-Z0-9 ]', ' ', 'g'),
    '\m(S A S|SAS|S A|SA|LTDA|LIMITADA|S EN C|Y CIA|CIA|E U|EU|ESP|BIC)\M', ' ', 'g'));
$$;
create or replace function public.solo_digitos(t text)
returns text language sql immutable set search_path = '' as $$ select nullif(regexp_replace(coalesce(t, ''), '\D', '', 'g'), ''); $$;

-- Porcentaje de comisión de LPJ por ramo y aseguradora (tabla comisiones_ramo, ponderado por número de pólizas).
drop function if exists public.tasa_comision_ramo(text);
create or replace function public.tasa_comision_ramo(p_ramo text, p_aseguradora text default null)
returns numeric language sql stable security definer set search_path = '' as $$
  with r as (select case
      when q ~ '^(AUTO|CARRO|VEHIC|MOTO)' then 'AUTOMOVILES'
      when q ~ '^(VIDA DEUDOR|DEUDOR)' then 'VIDA DEUDOR'
      when q ~ '^(VIDA GRUPO|VIDA COLECTIV)' then 'VIDA GRUPO'
      when q ~ '^(RC PROF|RESPONSABILIDAD CIVIL PROF)' then 'RESPONSABILIDAD CIVIL PROFESIONAL'
      when q ~ '^(RCE|RC EXTRA|RESPONSABILIDAD CIVIL EXTRA)' then 'RESPONSABILIDAD CIVIL EXTRACONTRACTUAL'
      when q ~ '^SOAT' then 'SEGUROS OBLIGATORIOS - SOAT'
      when q ~ '^(COPROP|PROPIEDAD HORIZONTAL)' then 'COPROPIEDADES'
      when q ~ '^(PYME|MULTIRRIESGO|EMPRESARIAL)' then 'PYME'
      else q end as q,
    upper(trim(coalesce(p_aseguradora, ''))) as a
    from (select translate(upper(trim(coalesce(p_ramo, ''))), 'ÁÉÍÓÚ', 'AEIOU') as q) z),
  c as (select upper(ramo) as ramo, upper(aseguradora) as aseg, comision, greatest(polizas, 1) as w from public.comisiones_ramo where comision > 0)
  select round(coalesce(
    (select sum(c.comision * c.w) / sum(c.w) from c, r where r.q <> '' and c.ramo = r.q and r.a <> '' and c.aseg like '%' || split_part(r.a, ' ', 1) || '%'),
    (select sum(c.comision * c.w) / sum(c.w) from c, r where r.q <> '' and c.ramo = r.q),
    (select sum(c.comision * c.w) / sum(c.w) from c, r where length(r.q) >= 4 and (c.ramo like '%' || r.q || '%' or r.q like '%' || c.ramo || '%'))), 2);
$$;

-- Detalle de los negocios del aliado que entra: comisión estimada para él y estado de la cotización con el equipo.
create or replace function public.negocios_detalle()
returns table (id uuid, tasa_lpj numeric, porcentaje numeric, comision_estimada numeric, estado_equipo text, estado_fecha timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare o record; t numeric; pct numeric; est text; f timestamptz; lev boolean := public.es_aliado_levelup();
begin
  if auth.uid() is null then return; end if;
  for o in select * from public.oportunidades where usuario_id = auth.uid() loop
    t := null;
    -- Renovación: el porcentaje real de la póliza en LevelUp; si no, el habitual del ramo y la aseguradora.
    if o.poliza_ref is not null then select nullif(p.pct_comision, 0) into t from public.lu_polizas p where p.id_poliza::text = o.poliza_ref; end if;
    t := coalesce(t, public.tasa_comision_ramo(o.ramo, o.aseguradora_actual));
    begin select x.porcentaje into pct from public.porcentaje_para_poliza(auth.uid(), t, nullif(o.aseguradora_actual, ''), o.ramo) x limit 1;
    exception when others then pct := 60; end;
    est := null; f := null;
    if o.solicitud_ref ~ '^[0-9a-f-]{36}$' then
      select s.estado, s.actualizado into est, f from public.solicitudes s where s.id::text = o.solicitud_ref;
    elsif o.solicitud_ref is not null then
      select c.estado, coalesce(c.cerrada, c.ultimo_seguimiento, c.creado) into est, f from public.solicitudes_chat c where c.numero = o.solicitud_ref;
    end if;
    id := o.id; tasa_lpj := t; porcentaje := pct; estado_equipo := est; estado_fecha := f;
    comision_estimada := case when not lev and o.prima_estimada > 0 and t is not null then round(o.prima_estimada * t / 100 * coalesce(pct, 60) / 100 / 1000) * 1000 end;
    return next;
  end loop;
end;
$$;
revoke all on function public.negocios_detalle() from public, anon;
grant execute on function public.negocios_detalle() to authenticated;

-- Renovaciones de la cartera de cada aliado enlazado con LevelUp que vencen en los próximos días entran a sus negocios.
create or replace function public.renovaciones_a_negocios(p_dias int default 45)
returns int language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  insert into public.oportunidades (usuario_id, cliente, nit, ramo, aseguradora_actual, prima_estimada, vencimiento, etapa, proximo_seguimiento, nota, origen, poliza_ref)
  select a.usuario_id, left(coalesce(nullif(p.tomador, ''), 'Cliente'), 200), left(p.identificacion, 40), left(p.ramo, 80), left(p.aseguradora, 80),
         round(p.prima), p.hasta, 'prospecto', greatest(current_date, p.hasta - 30),
         left('Renovación de la póliza ' || coalesce(p.numero, '') || ' (' || coalesce(p.aseguradora, '') || '), vence el ' || to_char(p.hasta, 'DD/MM/YYYY') || '.', 2000),
         'renovacion', p.id_poliza::text
  from public.lu_polizas p
  join public.aliados a on nullif(upper(trim(a.levelup_nombre)), '') is not null
    and (upper(trim(p.comercial)) = upper(trim(a.levelup_nombre)) or upper(trim(p.aliado)) = upper(trim(a.levelup_nombre)))
  where p.hasta between current_date and current_date + p_dias and coalesce(p.vigente_en_levelup, true)
  on conflict do nothing;
  get diagnostics n = row_count;
  -- Las renovaciones que entraron sin prima la toman de LevelUp cuando la copia diaria ya la trae.
  update public.oportunidades o set prima_estimada = round(p.prima)
  from public.lu_polizas p
  where o.origen = 'renovacion' and coalesce(o.prima_estimada, 0) = 0 and p.id_poliza::text = o.poliza_ref and p.prima > 0;
  return n;
end;
$$;
revoke all on function public.renovaciones_a_negocios(int) from public, anon, authenticated;

-- Ramo equivalente: igual, o uno contiene al otro completo (AUTOS y AUTOMOVILES sí; RC DERIVADA DE CUMPLIMIENTO y CUMPLIMIENTO no).
create or replace function public.tasa_ramo_igual(a text, b text)
returns boolean language sql immutable set search_path = '' as $$
  with x as (select translate(upper(trim(coalesce(a, ''))), 'ÁÉÍÓÚ', 'AEIOU') as a, translate(upper(trim(coalesce(b, ''))), 'ÁÉÍÓÚ', 'AEIOU') as b)
  select x.a <> '' and (x.a = x.b
    or (x.a ~ '^(AUTO|CARRO|VEHIC)' and x.b ~ '^AUTO')
    or (x.a ~ '^(RC|RESPONSABILIDAD)' = x.b ~ '^(RC|RESPONSABILIDAD)' and (x.b like x.a || '%' or x.a like x.b || '%'))) from x;
$$;

-- Cierre automático: negocio abierto cuyo cliente ya tiene en LevelUp una póliza nueva de ese aliado (mismo NIT o mismo nombre,
-- ramo parecido) que empezó después de crear el negocio. En las renovaciones, la póliza nueva es otra distinta de la que vencía.
create or replace function public.cerrar_negocios_levelup()
returns int language plpgsql security definer set search_path = '' as $$
declare o record; pol record; n int := 0;
begin
  for o in
    select op.*, upper(trim(a.levelup_nombre)) as lu
    from public.oportunidades op join public.aliados a on a.usuario_id = op.usuario_id
    where op.etapa not in ('ganada', 'perdida') and nullif(trim(a.levelup_nombre), '') is not null
  loop
    select p.* into pol from public.lu_polizas p
    where (upper(trim(p.comercial)) = o.lu or upper(trim(p.aliado)) = o.lu)
      and coalesce(p.vigente_en_levelup, true)
      and p.id_poliza::text is distinct from o.poliza_ref
      and ((public.solo_digitos(o.nit) is not null and public.solo_digitos(p.identificacion) = public.solo_digitos(o.nit))
           or (public.nombre_cmp(o.cliente) <> '' and public.nombre_cmp(p.tomador) = public.nombre_cmp(o.cliente)))
      and p.hasta > current_date
      and case when o.origen = 'renovacion'
        -- Renovación: mismo ramo exacto y la póliza nueva arranca alrededor del vencimiento de la anterior.
        then upper(trim(p.ramo)) = upper(trim(o.ramo)) and p.desde between o.vencimiento - 15 and o.vencimiento + 60
        -- Negocio nuevo: ramo equivalente y póliza que empezó después de crear el negocio.
        else (o.ramo is null or public.tasa_ramo_igual(o.ramo, p.ramo)) and p.desde >= (o.creado at time zone 'America/Bogota')::date - 7 end
    order by p.desde desc limit 1;
    if pol.id_poliza is not null then
      update public.oportunidades set etapa = 'ganada', cerrada_auto = true, actualizado = now(), proximo_seguimiento = null,
        prima_estimada = coalesce(round(pol.prima), prima_estimada),
        nota = left(coalesce(nota || E'\n', '') || 'Póliza emitida ' || coalesce(pol.numero, '') || ' con ' || coalesce(pol.aseguradora, '') || ' desde el ' || to_char(pol.desde, 'DD/MM/YYYY') || '.', 2000)
      where id = o.id;
      n := n + 1;
    end if;
  end loop;
  return n;
end;
$$;
revoke all on function public.cerrar_negocios_levelup() from public, anon, authenticated;

-- Cada día a las 6:30 a. m. (Bogotá), después de la copia de LevelUp de las 5:00.
select cron.unschedule(jobid) from cron.job where jobname = 'lpj-negocios-diario';
select cron.schedule('lpj-negocios-diario', '30 11 * * *', $$select public.renovaciones_a_negocios(45); select public.cerrar_negocios_levelup();$$);
