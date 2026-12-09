-- Migración 09/12/2026: vinculación del aliado en línea (datos, documentos, firma electrónica del contrato
-- y revisión del equipo). Se puede ejecutar varias veces.

-- ---------- Vinculación ----------
create table if not exists public.vinculacion_aliado (
  usuario_id uuid primary key references auth.users (id) on delete cascade,
  tipo_persona text not null default 'natural' check (tipo_persona in ('natural', 'juridica')),
  nombre text check (char_length(nombre) <= 160),            -- persona natural o representante legal
  documento text check (char_length(documento) <= 20),        -- cédula
  razon_social text check (char_length(razon_social) <= 200),
  nit text check (char_length(nit) <= 20),
  ciudad text check (char_length(ciudad) <= 80),
  direccion text check (char_length(direccion) <= 200),
  telefono text check (char_length(telefono) <= 20),
  correo text check (char_length(correo) <= 160),
  banco text check (char_length(banco) <= 80),
  tipo_cuenta text check (tipo_cuenta in ('ahorros', 'corriente')),
  numero_cuenta text check (char_length(numero_cuenta) <= 30),
  titular_cuenta text check (char_length(titular_cuenta) <= 200),
  cartera text check (char_length(cartera) <= 3000),         -- anexo I: descripción de la cartera
  estado text not null default 'pendiente'
    check (estado in ('pendiente', 'firmado', 'aprobado', 'devuelto', 'pausado')),
  contrato_version text, contrato_hash text, contrato_ruta text,
  firmado_en timestamptz, firma_ip text, firma_agente text,
  otp_hash text, otp_expira timestamptz, otp_intentos int not null default 0,
  revisado_por uuid references auth.users (id), revisado_en timestamptz,
  nota_equipo text check (char_length(nota_equipo) <= 1000),
  creado timestamptz not null default now(),
  actualizado timestamptz not null default now()
);
alter table public.vinculacion_aliado enable row level security;

drop policy if exists vinculacion_ver on public.vinculacion_aliado;
create policy vinculacion_ver on public.vinculacion_aliado for select to authenticated
  using (usuario_id = (select auth.uid()) or public.es_asesor());
-- Nadie escribe directo: el aliado guarda con guardar_vinculacion, la firma la hace el servidor
-- y el equipo revisa con revisar_vinculacion.
revoke insert, update, delete on public.vinculacion_aliado from anon, authenticated;
revoke select on public.vinculacion_aliado from anon, authenticated;
grant select (usuario_id, tipo_persona, nombre, documento, razon_social, nit, ciudad, direccion, telefono, correo,
  banco, tipo_cuenta, numero_cuenta, titular_cuenta, cartera, estado, contrato_version, contrato_hash, contrato_ruta,
  firmado_en, revisado_en, nota_equipo, creado, actualizado) on public.vinculacion_aliado to authenticated;

-- Aliados que ya existían: firmaron el contrato en papel.
insert into public.vinculacion_aliado (usuario_id, nombre, estado, nota_equipo, revisado_en)
select a.usuario_id, a.nombre, 'aprobado', 'Vinculado antes del portal (contrato en papel).', now()
from public.aliados a
where not exists (select 1 from public.vinculacion_aliado v where v.usuario_id = a.usuario_id);

-- El aliado guarda sus datos mientras no haya firmado (o si el equipo se los devolvió).
create or replace function public.guardar_vinculacion(p jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := auth.uid(); est text;
begin
  if u is null then raise exception 'Debe iniciar sesión'; end if;
  if not exists (select 1 from public.aliados where usuario_id = u) then raise exception 'Solo para aliados'; end if;
  select estado into est from public.vinculacion_aliado where usuario_id = u;
  if est in ('firmado', 'aprobado', 'pausado') then raise exception 'El contrato ya está firmado. Para cambiar un dato escríbale al equipo de LPJ.'; end if;
  insert into public.vinculacion_aliado as v (usuario_id, tipo_persona, nombre, documento, razon_social, nit, ciudad, direccion,
    telefono, correo, banco, tipo_cuenta, numero_cuenta, titular_cuenta, cartera, estado, actualizado)
  values (u, coalesce(nullif(p->>'tipo_persona', ''), 'natural'), left(p->>'nombre', 160), left(p->>'documento', 20),
    left(p->>'razon_social', 200), left(p->>'nit', 20), left(p->>'ciudad', 80), left(p->>'direccion', 200),
    left(p->>'telefono', 20), left(p->>'correo', 160), left(p->>'banco', 80), nullif(p->>'tipo_cuenta', ''),
    left(p->>'numero_cuenta', 30), left(p->>'titular_cuenta', 200), left(p->>'cartera', 3000), 'pendiente', now())
  on conflict (usuario_id) do update set
    tipo_persona = excluded.tipo_persona, nombre = excluded.nombre, documento = excluded.documento,
    razon_social = excluded.razon_social, nit = excluded.nit, ciudad = excluded.ciudad, direccion = excluded.direccion,
    telefono = excluded.telefono, correo = excluded.correo, banco = excluded.banco, tipo_cuenta = excluded.tipo_cuenta,
    numero_cuenta = excluded.numero_cuenta, titular_cuenta = excluded.titular_cuenta, cartera = excluded.cartera,
    actualizado = now();
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.guardar_vinculacion(jsonb) from public, anon;
grant execute on function public.guardar_vinculacion(jsonb) to authenticated;

-- El equipo aprueba, devuelve (para corregir), pausa o reactiva a un aliado.
create or replace function public.revisar_vinculacion(p_usuario uuid, p_estado text, p_nota text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare actual text;
begin
  if not public.es_asesor() then raise exception 'Sin permiso'; end if;
  if p_estado not in ('aprobado', 'devuelto', 'pausado', 'firmado') then raise exception 'Estado no válido'; end if;
  select estado into actual from public.vinculacion_aliado where usuario_id = p_usuario;
  if actual is null then
    if not exists (select 1 from public.aliados where usuario_id = p_usuario) then raise exception 'No es aliado'; end if;
    insert into public.vinculacion_aliado (usuario_id, estado) values (p_usuario, 'pendiente');
    actual := 'pendiente';
  end if;
  if p_estado = 'aprobado' and actual not in ('firmado', 'pausado', 'aprobado') then
    raise exception 'Solo se aprueba un contrato firmado';
  end if;
  update public.vinculacion_aliado set estado = p_estado, nota_equipo = left(p_nota, 1000),
    revisado_por = auth.uid(), revisado_en = now(), actualizado = now()
  where usuario_id = p_usuario;
  return jsonb_build_object('ok', true, 'estado', p_estado);
end;
$$;
revoke all on function public.revisar_vinculacion(uuid, text, text) from public, anon;
grant execute on function public.revisar_vinculacion(uuid, text, text) to authenticated;

-- Lista para el panel del equipo: aliados con su estado de vinculación y documentos cargados.
create or replace function public.vinculaciones_equipo()
returns table (usuario_id uuid, nombre text, correo text, celular text, estado text, tipo_persona text,
               documento text, nit text, razon_social text, firmado_en timestamptz, contrato_ruta text,
               nota_equipo text, documentos jsonb, actualizado timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.es_asesor() then raise exception 'Sin permiso'; end if;
  return query
  select a.usuario_id, coalesce(v.nombre, a.nombre, u.raw_user_meta_data->>'nombre'), u.email::text,
         u.raw_user_meta_data->>'celular', coalesce(v.estado, 'pendiente'), v.tipo_persona, v.documento, v.nit,
         v.razon_social, v.firmado_en, v.contrato_ruta, v.nota_equipo,
         coalesce((select jsonb_agg(jsonb_build_object('tipo', f.tipo, 'nombre', f.nombre, 'ruta', f.ruta) order by f.creado)
                   from public.archivos f where f.usuario_id = a.usuario_id and f.cliente_nit = 'propio'), '[]'::jsonb),
         coalesce(v.actualizado, a.creado)
  from public.aliados a
  join auth.users u on u.id = a.usuario_id
  left join public.vinculacion_aliado v on v.usuario_id = a.usuario_id
  order by case coalesce(v.estado, 'pendiente') when 'firmado' then 0 when 'pendiente' then 1 when 'devuelto' then 2
                when 'pausado' then 3 else 4 end, coalesce(v.actualizado, a.creado) desc;
end;
$$;
revoke all on function public.vinculaciones_equipo() from public, anon;
grant execute on function public.vinculaciones_equipo() to authenticated;

-- ---------- Documentos del aliado ----------
-- Los del propio aliado se guardan con cliente_nit = 'propio' (los de sus clientes llevan el NIT del cliente).
alter table public.archivos drop constraint if exists archivos_tipo_check;
alter table public.archivos add constraint archivos_tipo_check
  check (tipo in ('poliza_actual', 'contrato', 'cotizacion', 'poliza_emitida',
                  'recibo_pago', 'comprobante_pago', 'documento_cliente',
                  'rut', 'camara_comercio', 'cedula_rl', 'estados_financieros',
                  'declaracion_renta', 'sarlaft', 'cert_bancaria', 'contrato_aliado', 'otro'));

drop policy if exists archivos_crear on public.archivos;
create policy archivos_crear on public.archivos for insert to authenticated
  with check (
    public.es_asesor()
    or (usuario_id = (select auth.uid()) and subido_por = 'cliente'
        and ruta like (select auth.uid())::text || '/%'
        and tipo in ('poliza_actual', 'contrato', 'comprobante_pago', 'documento_cliente',
                    'rut', 'camara_comercio', 'cedula_rl', 'estados_financieros',
                    'declaracion_renta', 'sarlaft', 'cert_bancaria', 'otro')
        and (solicitud_id is null or exists (
          select 1 from public.solicitudes s where s.id = solicitud_id and s.usuario_id = (select auth.uid())))));

-- ---------- Control de cotizaciones formales: exige contrato firmado y aliado activo ----------
create or replace function public.control_cotizacion_formal(p_cliente text default null, p_ramo text default null,
  p_con_documentos boolean default false, p_usuario uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  u uuid := coalesce(p_usuario, auth.uid());
  c record; venc int; dup text; excepcion date; nota text; motivos text[] := '{}'; vinc text;
begin
  if u is null then raise exception 'Debe iniciar sesión'; end if;
  if u <> auth.uid() and not public.es_asesor() then raise exception 'Sin permiso'; end if;
  if not exists (select 1 from public.aliados where usuario_id = u) then
    return jsonb_build_object('permitida', true, 'aplica', false);
  end if;
  select autoriza_cotizar_hasta, autoriza_nota into excepcion, nota from public.aliados where usuario_id = u;
  select coalesce((select estado from public.vinculacion_aliado where usuario_id = u), 'pendiente') into vinc;
  select * into c from public.cupo_aliado_srv(u);
  select count(*) into venc from public.oportunidades o
    where o.usuario_id = u and o.etapa in ('cotizando', 'propuesta', 'negociacion')
      and greatest(o.creado, o.actualizado) < now() - interval '30 days';
  if p_cliente is not null and btrim(p_cliente) <> '' then
    select coalesce(o.solicitud_ref, o.id::text) into dup from public.oportunidades o
      where o.usuario_id = u and o.etapa in ('cotizando', 'propuesta', 'negociacion')
        and o.creado >= now() - interval '30 days'
        and public.norm_cliente(o.cliente) = public.norm_cliente(p_cliente)
        and public.grupo_ramo(o.ramo) = public.grupo_ramo(p_ramo)
      order by o.creado desc limit 1;
  end if;

  if vinc = 'pausado' then motivos := array_append(motivos, 'pausado');
  elsif vinc not in ('firmado', 'aprobado') then motivos := array_append(motivos, 'sin_contrato'); end if;
  if c.disponibles <= 0 then motivos := array_append(motivos, 'sin_cupo'); end if;
  if c.estado = 'rojo' and not p_con_documentos then motivos := array_append(motivos, 'rojo_sin_documentos'); end if;
  if venc >= 3 then motivos := array_append(motivos, 'resultados_pendientes'); end if;
  if dup is not null then motivos := array_append(motivos, 'duplicada'); end if;

  return jsonb_build_object(
    'aplica', true,
    'permitida', cardinality(motivos) = 0 or (excepcion is not null and excepcion >= current_date
                 and not ('duplicada' = any(motivos)) and not ('pausado' = any(motivos)) and not ('sin_contrato' = any(motivos))),
    'excepcion_hasta', case when excepcion >= current_date then excepcion end,
    'excepcion_nota', case when excepcion >= current_date then nota end,
    'motivos', to_jsonb(motivos), 'vinculacion', vinc,
    'cupo_mes', c.cupo_mes, 'disponibles', c.disponibles, 'etapa', c.etapa,
    'semaforo', c.estado, 'tasa_emision', c.tasa_total, 'cotizaciones', c.cotizaciones_total, 'emisiones', c.emisiones_total,
    'vencidas_sin_resultado', venc, 'solicitud_abierta', dup);
end;
$$;
revoke all on function public.control_cotizacion_formal(text, text, boolean, uuid) from public, anon;
grant execute on function public.control_cotizacion_formal(text, text, boolean, uuid) to authenticated;
