-- Correr DESPUÉS de migracion-aliados-levelup.sql.
-- Migración 15/12/2026: estadísticas de usuarios para el administrador (clientes, aliados y equipo).
-- Quién creó cuenta, quién no terminó el registro, aliados por estado de vinculación, quién tiene el perfil
-- habilitado, quién está enlazado con LevelUp (Broker UP) y qué aliados de LevelUp aún no tienen cuenta.
-- Solo la puede llamar un administrador. Se puede ejecutar varias veces.

create or replace function public.estadisticas_usuarios()
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  r jsonb;
begin
  if not public.es_admin() then
    raise exception 'Solo el administrador puede ver estas estadísticas';
  end if;

  with u as (
    select au.id, lower(au.email) as correo, au.created_at as creado, au.email_confirmed_at as confirmado,
           au.last_sign_in_at as ultimo_ingreso, coalesce(au.raw_user_meta_data ->> 'quiere_aliado', '') = '1' as quiso_aliado,
           p.nombre, p.celular, p.empresa, p.autoriza_datos,
           s.usuario_id is not null as es_equipo, s.rol as rol_equipo,
           a.usuario_id is not null as es_aliado, a.creado as aliado_desde, a.origen as origen_aliado, nullif(trim(a.levelup_nombre), '') as levelup_nombre,
           v.estado as vinculacion, v.firmado_en, v.revisado_en,
           cl.usuario_id is not null as cliente_en_levelup,
           (select count(*) from public.solicitudes so where so.usuario_id = au.id) as solicitudes,
           (select count(*) from public.chat_sesiones c where c.usuario_id = au.id) as chats
    from auth.users au
    left join public.perfiles p on p.id = au.id
    left join public.asesores s on s.usuario_id = au.id
    left join public.aliados a on a.usuario_id = au.id
    left join public.vinculacion_aliado v on v.usuario_id = au.id
    left join public.cuentas_levelup cl on cl.usuario_id = au.id
  ), t as (
    select u.*,
      case when es_equipo then 'equipo' when es_aliado then 'aliado' when quiso_aliado then 'aliado_sin_activar' else 'cliente' end as tipo,
      case when confirmado is null then 'sin_confirmar_correo' when ultimo_ingreso is null then 'nunca_ingreso'
           when nombre is null or celular is null then 'perfil_incompleto' else 'completo' end as registro
    from u
  ), lu as (
    select upper(trim(p.aliado)) as nombre, count(*) as polizas,
           count(*) filter (where p.hasta >= current_date and coalesce(p.vigente_en_levelup, true)) as vigentes,
           sum(p.prima) filter (where p.hasta >= current_date and coalesce(p.vigente_en_levelup, true)) as prima_vigente
    from public.lu_polizas p
    where nullif(trim(p.aliado), '') is not null and upper(trim(p.aliado)) not in ('DIRECTOS', 'DIRECTO')
    group by 1
  ), lu2 as (
    select lu.*, exists (select 1 from public.aliados a where upper(trim(a.levelup_nombre)) = lu.nombre) as con_cuenta,
      (select string_agg(pa.correo, ', ') from public.aliados_preaprobados pa where upper(trim(pa.levelup_nombre)) = lu.nombre) as correo_cargado
    from lu
  )
  select jsonb_build_object(
    'generado', now(),
    'resumen', jsonb_build_object(
      'cuentas', (select count(*) from t),
      'nuevas_7_dias', (select count(*) from t where creado >= now() - interval '7 days'),
      'nuevas_30_dias', (select count(*) from t where creado >= now() - interval '30 days'),
      'activas_30_dias', (select count(*) from t where ultimo_ingreso >= now() - interval '30 days'),
      'sin_confirmar_correo', (select count(*) from t where registro = 'sin_confirmar_correo'),
      'nunca_ingreso', (select count(*) from t where registro = 'nunca_ingreso'),
      'perfil_incompleto', (select count(*) from t where registro = 'perfil_incompleto'),
      'clientes', (select count(*) from t where tipo = 'cliente'),
      'clientes_con_solicitud', (select count(*) from t where tipo = 'cliente' and solicitudes > 0),
      'clientes_en_levelup', (select count(*) from t where tipo = 'cliente' and cliente_en_levelup),
      'equipo', (select count(*) from t where tipo = 'equipo'),
      'aliados', (select count(*) from t where tipo = 'aliado'),
      'aliados_de_levelup', (select count(*) from t where tipo = 'aliado' and origen_aliado = 'levelup'),
      'aliados_nuevos', (select count(*) from t where tipo = 'aliado' and coalesce(origen_aliado, 'plataforma') <> 'levelup'),
      'aliados_sin_activar', (select count(*) from t where tipo = 'aliado_sin_activar'),
      'aliados_sin_iniciar_vinculacion', (select count(*) from t where tipo = 'aliado' and vinculacion is null),
      'aliados_pendientes', (select count(*) from t where tipo = 'aliado' and vinculacion = 'pendiente'),
      'aliados_firmados_por_aprobar', (select count(*) from t where tipo = 'aliado' and vinculacion = 'firmado'),
      'aliados_habilitados', (select count(*) from t where tipo = 'aliado' and vinculacion = 'aprobado'),
      'aliados_devueltos', (select count(*) from t where tipo = 'aliado' and vinculacion = 'devuelto'),
      'aliados_pausados', (select count(*) from t where tipo = 'aliado' and vinculacion = 'pausado'),
      'aliados_enlazados_levelup', (select count(*) from t where tipo = 'aliado' and levelup_nombre is not null),
      'aliados_con_solicitud', (select count(*) from t where tipo = 'aliado' and solicitudes > 0),
      'levelup_aliados', (select count(*) from lu2),
      'levelup_aliados_con_cuenta', (select count(*) from lu2 where con_cuenta),
      'levelup_aliados_con_vigentes', (select count(*) from lu2 where vigentes > 0),
      'preaprobados', (select count(*) from public.aliados_preaprobados),
      'preaprobados_habilitados', (select count(*) from public.aliados_preaprobados where activado_en is not null)
    ),
    'preaprobados', coalesce((select jsonb_agg(jsonb_build_object('correo', pa.correo, 'levelup_nombre', pa.levelup_nombre, 'nombre', pa.nombre,
        'celular', pa.celular, 'activado_en', pa.activado_en, 'tiene_cuenta', exists (select 1 from auth.users x where lower(x.email) = pa.correo),
        'confirmo_correo', exists (select 1 from auth.users x where lower(x.email) = pa.correo and x.email_confirmed_at is not null)) order by pa.levelup_nombre)
      from public.aliados_preaprobados pa), '[]'::jsonb),
    'usuarios', coalesce((select jsonb_agg(jsonb_build_object(
        'correo', correo, 'nombre', nombre, 'celular', celular, 'empresa', empresa, 'tipo', tipo, 'rol_equipo', rol_equipo, 'origen', origen_aliado,
        'registro', registro, 'creado', creado, 'confirmado', confirmado, 'ultimo_ingreso', ultimo_ingreso,
        'vinculacion', vinculacion, 'firmado_en', firmado_en, 'revisado_en', revisado_en,
        'levelup', coalesce(levelup_nombre, case when cliente_en_levelup then 'cliente enlazado' end),
        'solicitudes', solicitudes, 'chats', chats) order by creado desc) from t), '[]'::jsonb),
    'levelup_aliados', coalesce((select jsonb_agg(jsonb_build_object('nombre', nombre, 'polizas', polizas, 'vigentes', vigentes,
        'prima_vigente', prima_vigente, 'con_cuenta', con_cuenta, 'correo_cargado', correo_cargado) order by vigentes desc, polizas desc) from lu2), '[]'::jsonb)
  ) into r;
  return r;
end;
$$;

revoke all on function public.estadisticas_usuarios() from public, anon;
grant execute on function public.estadisticas_usuarios() to authenticated;
