-- Migración 20/12/2026: Justa le pregunta a cada aliado cada 3 meses con qué aseguradoras trabaja por su cuenta.
-- La respuesta queda en aliados.claves_propias (lo mismo que el aliado marca en Mis datos y el equipo ve en el panel) y va
-- en cada solicitud de cotización para que el equipo cotice con las demás y no repita trabajo.
alter table public.aliados add column if not exists aseguradoras_detalle text;       -- ramos o condiciones que dijo el aliado
alter table public.aliados add column if not exists aseguradoras_preguntado timestamptz;  -- última vez que Justa le preguntó
select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'aliados' and column_name in ('aseguradoras_detalle', 'aseguradoras_preguntado');
