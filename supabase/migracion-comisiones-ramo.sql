-- Tabla de comisión por aseguradora y ramo (lo que paga la aseguradora a LPJ), editable por el administrador.
-- Se llena al inicio con el % de comisión de las pólizas de LevelUp (promedio por aseguradora y ramo) y se puede corregir en el panel.
-- Define si una póliza es de comisión baja (aliado siempre en el porcentaje base) o alta (porcentaje del nivel).
create table if not exists public.comisiones_ramo (
  aseguradora text not null,
  ramo text not null,
  comision numeric(5, 2) not null check (comision >= 0 and comision <= 100),
  polizas int not null default 0,          -- pólizas de LevelUp con las que se calculó (referencia)
  nota text,
  editado_por text,
  actualizado timestamptz not null default now(),
  primary key (aseguradora, ramo)
);
alter table public.comisiones_ramo enable row level security;
revoke all on public.comisiones_ramo from anon, authenticated;
grant select, insert, update, delete on public.comisiones_ramo to authenticated;
drop policy if exists comisiones_ramo_ver on public.comisiones_ramo;
create policy comisiones_ramo_ver on public.comisiones_ramo for select to authenticated using (public.es_asesor());
drop policy if exists comisiones_ramo_admin on public.comisiones_ramo;
create policy comisiones_ramo_admin on public.comisiones_ramo for all to authenticated using (public.es_admin()) with check (public.es_admin());

insert into public.comisiones_ramo (aseguradora, ramo, comision, polizas, nota)
select upper(trim(aseguradora)), upper(trim(ramo)),
       round(avg(nullif(regexp_replace(datos->>'ComisionPoliza', '[^0-9.]', '', 'g'), '')::numeric) * 2) / 2,
       count(*), 'Promedio de las pólizas de LevelUp'
from public.lu_polizas
where coalesce(aseguradora, '') <> '' and coalesce(ramo, '') <> ''
  and nullif(regexp_replace(datos->>'ComisionPoliza', '[^0-9.]', '', 'g'), '') is not null
group by 1, 2
on conflict (aseguradora, ramo) do nothing;

-- Porcentaje para el aliado en una póliza: por la comisión que se pase o, si no, por la tabla según aseguradora y ramo.
-- Toda la prima recaudada suma para el nivel (también ARL y demás ramos de comisión baja).
drop function if exists public.porcentaje_para_poliza(uuid, numeric);
create or replace function public.porcentaje_para_poliza(p_usuario uuid, p_comision_poliza numeric default null, p_aseguradora text default null, p_ramo text default null)
returns table (porcentaje numeric, nivel text, comision numeric, motivo text)
language plpgsql stable security definer set search_path = '' as $$
declare umbral numeric; base numeric; n record; c numeric := p_comision_poliza;
begin
  if p_usuario <> auth.uid() and not public.es_asesor() then raise exception 'Sin permiso'; end if;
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
  select * into n from public.nivel_aliado(p_usuario);
  if c is not null and c < umbral then
    return query select base, n.nivel, c, 'Comisión baja (' || c || ' % < ' || umbral || ' %): porcentaje base';
  elsif c is null then
    return query select base, n.nivel, c, 'Sin comisión registrada para esa aseguradora y ramo: porcentaje base hasta que se registre';
  else
    return query select greatest(coalesce(n.nivel_porcentaje, base), base), n.nivel, c, 'Comisión alta (' || c || ' %): porcentaje del nivel ' || coalesce(n.nivel, 'Inicial');
  end if;
end;
$$;
revoke all on function public.porcentaje_para_poliza(uuid, numeric, text, text) from public, anon;
grant execute on function public.porcentaje_para_poliza(uuid, numeric, text, text) to authenticated;
