-- Recordatorios automáticos a aliados que se inscribieron y no han terminado su vinculación.
alter table public.vinculacion_aliado
  add column if not exists recordatorios int not null default 0,
  add column if not exists ultimo_recordatorio timestamptz,
  add column if not exists sin_recordatorios boolean not null default false;

-- Interruptor: 1 = se envían los recordatorios, 0 = apagado (arranca apagado hasta aprobar el texto).
insert into public.parametros_aliados (clave, valor, nota)
values ('recordatorios_vinculacion', 0, 'Recordatorios por correo a aliados que no terminan la vinculación (1 = encendido)')
on conflict (clave) do nothing;
