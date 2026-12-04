-- Comisión del aliado por tramos y por tipo de comisión de la póliza.
-- Pólizas con comisión baja (menos del umbral, hoy 15 %: ARL, autos, salud, SOAT, decenal…): siempre el porcentaje base (60 %).
-- Pólizas con comisión alta: el porcentaje del tramo en que va el aliado según su prima recaudada en 12 meses (todas las
-- pólizas suman, también las de comisión baja). Cada póliza nueva toma el tramo vigente al momento: funciona como tramos marginales.
create table if not exists public.parametros_aliados (clave text primary key, valor numeric not null, nota text);
alter table public.parametros_aliados enable row level security;
revoke all on public.parametros_aliados from anon, authenticated;
grant select, update on public.parametros_aliados to authenticated;
drop policy if exists parametros_ver on public.parametros_aliados;
create policy parametros_ver on public.parametros_aliados for select to authenticated using (true);
drop policy if exists parametros_admin on public.parametros_aliados;
create policy parametros_admin on public.parametros_aliados for update to authenticated using (public.es_admin()) with check (public.es_admin());
insert into public.parametros_aliados (clave, valor, nota) values
  ('umbral_comision_baja', 15, 'Pólizas con comisión de la aseguradora menor a este % pagan siempre el porcentaje base al aliado'),
  ('porcentaje_base', 60, 'Porcentaje de la comisión para el aliado en el nivel inicial y en pólizas de comisión baja')
on conflict (clave) do nothing;

create or replace function public.porcentaje_para_poliza(p_usuario uuid, p_comision_poliza numeric)
returns table (porcentaje numeric, nivel text, motivo text)
language plpgsql stable security definer set search_path = '' as $$
declare umbral numeric; base numeric; n record;
begin
  if p_usuario <> auth.uid() and not public.es_asesor() then raise exception 'Sin permiso'; end if;
  select valor into umbral from public.parametros_aliados where clave = 'umbral_comision_baja';
  select valor into base from public.parametros_aliados where clave = 'porcentaje_base';
  select * into n from public.nivel_aliado(p_usuario);
  if p_comision_poliza is not null and p_comision_poliza < coalesce(umbral, 15) then
    return query select coalesce(base, 60), n.nivel, 'Comisión baja (' || p_comision_poliza || ' % < ' || coalesce(umbral, 15) || ' %): porcentaje base';
  else
    return query select greatest(coalesce(n.nivel_porcentaje, base, 60), coalesce(base, 60)), n.nivel, 'Comisión alta: porcentaje del nivel ' || coalesce(n.nivel, 'Inicial');
  end if;
end;
$$;
revoke all on function public.porcentaje_para_poliza(uuid, numeric) from public, anon;
grant execute on function public.porcentaje_para_poliza(uuid, numeric) to authenticated;
