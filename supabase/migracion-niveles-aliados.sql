-- Niveles de comisión de aliados según prima emitida en los últimos 12 meses y porcentaje de emisión.
-- La escala la ajusta el administrador (tabla niveles_aliado). El nivel sugerido se aplica desde el panel (no automático).
-- Se puede ejecutar varias veces.

create table if not exists public.niveles_aliado (
  orden int primary key,
  nombre text not null,
  prima_minima numeric(16, 0) not null default 0,   -- prima neta recaudada (sin IVA) en 12 meses
  tasa_minima numeric(5, 2) not null default 0,     -- % de emisión sobre cotizaciones
  porcentaje numeric(5, 2) not null,                -- % de la comisión para el aliado
  beneficios text
);
alter table public.niveles_aliado enable row level security;
revoke all on public.niveles_aliado from anon, authenticated;
grant select on public.niveles_aliado to authenticated;
grant insert, update, delete on public.niveles_aliado to authenticated;
drop policy if exists niveles_ver on public.niveles_aliado;
create policy niveles_ver on public.niveles_aliado for select to authenticated using (true);
drop policy if exists niveles_admin on public.niveles_aliado;
create policy niveles_admin on public.niveles_aliado for all to authenticated using (public.es_admin()) with check (public.es_admin());

insert into public.niveles_aliado (orden, nombre, prima_minima, tasa_minima, porcentaje, beneficios) values
  (1, 'Inicial', 0, 0, 60, 'Asesor IA, formación, 8 cotizaciones formales para empezar y portal con su cartera.'),
  (2, 'Plata', 40000000, 10, 62, 'Más cupo de cotizaciones y comparativos con su nombre.'),
  (3, 'Oro', 120000000, 15, 65, 'Atención prioritaria del equipo técnico y acompañamiento en negocios grandes.'),
  (4, 'Diamante', 300000000, 20, 68, 'Analista asignada, revisión trimestral de cartera con Luis y condiciones especiales en negocios corporativos.')
on conflict (orden) do nothing;

-- Emisiones de LevelUp: el aliado aparece como "comercial" de la póliza (el campo aliado es la categoría DIRECTOS/INTERMEDIARIOS).
create or replace function public.movimientos_aliado(u uuid, desde_f date)
returns table (ramo text, tipo text, prima numeric, fecha date)
language sql stable security definer set search_path = '' as $$
  select public.grupo_ramo(public.ramo_solicitud(s.datos)), 'cot', null::numeric, s.creado::date
    from public.solicitudes s where s.usuario_id = u and s.tipo in ('cotizacion', 'mejora', 'renovacion') and s.creado >= desde_f
  union all
  select public.grupo_ramo(c.producto), 'cot', null, c.creado::date
    from public.solicitudes_chat c where c.usuario_id = u and c.tipo = 'cotizacion' and c.creado >= desde_f
  union all
  select public.grupo_ramo(l.ramo), 'emi_lu', null, l.desde
    from public.lu_polizas l join public.aliados a on a.usuario_id = u
    where nullif(upper(trim(a.levelup_nombre)), '') is not null
      and (upper(trim(l.comercial)) = upper(trim(a.levelup_nombre)) or upper(trim(l.aliado)) = upper(trim(a.levelup_nombre)))
      and l.desde >= desde_f
  union all
  select public.grupo_ramo(public.ramo_solicitud(s.datos)), 'emi_portal', null, s.actualizado::date
    from public.solicitudes s where s.usuario_id = u and s.estado = 'vigente' and s.actualizado >= desde_f
  union all
  -- La prima emitida sale de las comisiones liquidadas al aliado (prima sin IVA).
  -- Prima recaudada: comisiones que la aseguradora ya pagó porque el cliente pagó la prima (recibida o girada).
  select 'Prima', 'prima', c.prima, c.creado::date from public.comisiones c where c.aliado_id = u and c.estado in ('recibida', 'girada') and c.creado >= desde_f;
$$;
revoke all on function public.movimientos_aliado(uuid, date) from public, anon, authenticated;

-- Nivel del aliado: el más alto cuya prima mínima y tasa mínima cumple. Muestra también lo que le falta para el siguiente.
create or replace function public.nivel_aliado(p_usuario uuid default null)
returns table (prima_12m numeric, tasa numeric, cotizaciones int, emisiones int, porcentaje_actual numeric,
               nivel text, nivel_porcentaje numeric, nivel_beneficios text,
               siguiente text, siguiente_porcentaje numeric, falta_prima numeric, falta_tasa numeric)
language plpgsql stable security definer set search_path = '' as $$
declare u uuid := coalesce(p_usuario, auth.uid()); pr numeric; ct int; et int; tz numeric; act numeric; n public.niveles_aliado; s public.niveles_aliado;
begin
  if u is null then raise exception 'Debe iniciar sesión'; end if;
  if u <> auth.uid() and not public.es_asesor() then raise exception 'Sin permiso'; end if;
  select coalesce(sum(m.prima) filter (where m.tipo = 'prima'), 0),
         count(*) filter (where m.tipo = 'cot'),
         greatest(count(*) filter (where m.tipo = 'emi_lu'), count(*) filter (where m.tipo = 'emi_portal'))
    into pr, ct, et from public.movimientos_aliado(u, current_date - 365) m;
  -- Sin cotizaciones registradas, la tasa no castiga (negocios que llegaron directo a emisión).
  tz := case when ct > 0 then round(100.0 * et / ct, 1) else 100 end;
  select a.porcentaje into act from public.aliados a where a.usuario_id = u;
  select * into n from public.niveles_aliado where prima_minima <= pr and tasa_minima <= tz order by orden desc limit 1;
  if n.orden is null then select * into n from public.niveles_aliado order by orden limit 1; end if;
  select * into s from public.niveles_aliado where orden > n.orden order by orden limit 1;
  return query select pr, case when ct > 0 then tz end, ct, et, act, n.nombre, n.porcentaje, n.beneficios,
    s.nombre, s.porcentaje, greatest(coalesce(s.prima_minima, 0) - pr, 0), case when s.orden is null or ct = 0 then null else greatest(s.tasa_minima - tz, 0) end;
end;
$$;
revoke all on function public.nivel_aliado(uuid) from public, anon;
grant execute on function public.nivel_aliado(uuid) to authenticated;

-- Corrección: en LevelUp el intermediario está en "comercial" (el campo "aliado" es la categoría DIRECTOS / INTERMEDIARIOS / PRONAL).
-- El aliado del portal ve los clientes, pólizas, cuotas y documentos donde figura como comercial.
drop policy if exists lu_clientes_ver on public.lu_clientes;
create policy lu_clientes_ver on public.lu_clientes for select to authenticated using (
  public.es_asesor() or id_cliente = public.mi_cliente_levelup()
  or upper(trim(comercial)) = public.mi_nombre_aliado_levelup() or upper(trim(aliado)) = public.mi_nombre_aliado_levelup());
drop policy if exists lu_polizas_ver on public.lu_polizas;
create policy lu_polizas_ver on public.lu_polizas for select to authenticated using (
  public.es_asesor() or id_cliente = public.mi_cliente_levelup()
  or upper(trim(comercial)) = public.mi_nombre_aliado_levelup() or upper(trim(aliado)) = public.mi_nombre_aliado_levelup());
drop policy if exists lu_cartera_ver on public.lu_cartera;
create policy lu_cartera_ver on public.lu_cartera for select to authenticated using (
  public.es_asesor() or id_cliente_tomador = public.mi_cliente_levelup()
  or upper(trim(aliado)) = public.mi_nombre_aliado_levelup()
  or exists (select 1 from public.lu_polizas p where p.id_poliza = lu_cartera.id_poliza and upper(trim(p.comercial)) = public.mi_nombre_aliado_levelup()));
update public.lu_documentos d set aliado = p.comercial from public.lu_polizas p where d.id_poliza = p.id_poliza and p.comercial is not null;
update public.lu_documentos d set aliado = c.comercial from public.lu_clientes c where d.id_poliza is null and d.id_cliente = c.id_cliente and c.comercial is not null;
