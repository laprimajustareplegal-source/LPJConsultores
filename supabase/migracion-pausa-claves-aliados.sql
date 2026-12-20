-- Migración 20/12/2026
-- 1. Claudia está de vacaciones hasta el 18 de enero de 2027: sus preguntas quedan en la cola y no se le envían ni se escalan.
insert into public.parametros_aliados (clave, valor, nota) values ('pausa_analista_claudia.agudelo', 20270118, 'Vacaciones de Claudia: no se le envían validaciones de preguntas hasta esta fecha (AAAAMMDD).')
on conflict (clave) do update set valor = excluded.valor, nota = excluded.nota;
-- Sus preguntas arrancan de cero cuando vuelva (el correo de hoy fue de prueba a Luis), para que no se escalen de una vez.
update public.preguntas_nuevas set primera_validacion = null, validaciones = 0, escalada_luis = null where estado = 'pendiente' and analista = 'claudia.agudelo@laprimajusta.co';
-- 2. Correo trimestral a los aliados para que actualicen las aseguradoras con las que trabajan por su cuenta.
alter table public.aliados add column if not exists aseguradoras_token text;
alter table public.aliados add column if not exists aseguradoras_correo timestamptz;
create unique index if not exists aliados_aseguradoras_token on public.aliados (aseguradoras_token) where aseguradoras_token is not null;
insert into public.parametros_aliados (clave, valor, nota) values ('correo_claves_aliados', 1, '0 apagado, 1 prueba (un ejemplo solo a Luis), 2 encendido. Los aliados de LevelUp además necesitan correos_aliados_levelup = 1.')
on conflict (clave) do nothing;
-- 3. Validaciones solo martes y jueves a las 11:00.
select cron.alter_job((select jobid from cron.job where jobname = 'lpj-preguntas-validacion'), schedule := '0,4,8 16 * * 2,4');
