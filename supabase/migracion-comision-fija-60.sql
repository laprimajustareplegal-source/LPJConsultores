-- Migración 15/12/2026 (2): por decisión de Luis, todos los aliados nuevos tienen 60 % fijo. La escala por niveles queda en pausa:
-- el porcentaje no sube con el nivel y la tabla de niveles solo la ve el equipo. Se puede ejecutar varias veces.
drop policy if exists niveles_ver on public.niveles_aliado;
create policy niveles_ver on public.niveles_aliado for select to authenticated using (public.es_asesor());

create or replace function public.porcentaje_para_poliza(p_usuario uuid, p_comision_poliza numeric default null, p_aseguradora text default null, p_ramo text default null)
returns table (porcentaje numeric, nivel text, comision numeric, motivo text)
language plpgsql stable security definer set search_path = '' as $$
declare umbral numeric; base numeric; n record; c numeric := p_comision_poliza;
begin
  if p_usuario <> auth.uid() and not public.es_asesor() then raise exception 'Sin permiso'; end if;
  if public.es_aliado_levelup(p_usuario) and not public.es_asesor() then return; end if;
  select valor into umbral from public.parametros_aliados where clave = 'umbral_comision_baja';
  select valor into base from public.parametros_aliados where clave = 'porcentaje_base';
  umbral := coalesce(umbral, 15); base := coalesce(base, 60);
  if c is null and p_aseguradora is not null then
    select r.comision into c from public.comisiones_ramo r
    where upper(trim(r.aseguradora)) = upper(trim(p_aseguradora)) and upper(trim(r.ramo)) = upper(trim(coalesce(p_ramo, '')));
    if c is null then  -- aseguradora escrita distinto: busca por parecido
      select r.comision into c from public.comisiones_ramo r
      where upper(trim(r.ramo)) = upper(trim(coalesce(p_ramo, ''))) and upper(r.aseguradora) like '%' || split_part(upper(trim(p_aseguradora)), ' ', 1) || '%'
      order by r.polizas desc limit 1;
    end if;
  end if;
  -- Dic 2026: todos los aliados nuevos tienen 60 % fijo (porcentaje_base); la escala por niveles quedó en pausa.
  return query select base, null::text, c, 'Porcentaje fijo de los aliados nuevos';
end;
$$;
select 1 as ok;
