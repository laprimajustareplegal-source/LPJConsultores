-- Migración PROPUESTA (no ejecutada) 14/12/2026: cotización de autos en tiempo real desde el chat.
-- Se puede ejecutar varias veces. Solo el servidor (service_role) escribe; el equipo lee todo; cada usuario lee lo suyo.

-- 1) Cada consulta de autos que hace el chat: quién, vehículo, resultado, si fue real (runers) o estimado, y la hora.
create table if not exists public.cotizaciones_autos (
  id uuid primary key default gen_random_uuid(),
  creado timestamptz not null default now(),
  usuario_id uuid references auth.users (id) on delete set null,          -- null si no tiene sesión
  perfil text not null default 'anonimo' check (perfil in ('cliente', 'aliado', 'anonimo')),
  chat_id text check (char_length(chat_id) <= 80),
  -- Prospecto (dato personal: solo para el seguimiento comercial; nunca pasa al histórico de primas)
  placa text check (placa ~ '^[A-Z]{3}[0-9]{2}[0-9A-Z]$'),
  tipo_documento text check (tipo_documento in ('CC', 'CE', 'NIT', 'PA', 'TI')),
  documento text check (char_length(documento) <= 20),
  nombre text check (char_length(nombre) <= 120),
  celular text check (char_length(celular) <= 20),
  correo text check (char_length(correo) <= 120),
  autoriza_datos boolean,                                                -- visitante sin cuenta: aceptó la política de datos
  runers_id uuid,                                                        -- número de la cotización en runers
  pendiente boolean not null default false,                              -- quedaron aseguradoras por responder; el cron manda la completa
  correo_completa boolean,                                               -- se envió por correo la cotización completa
  -- Vehículo (lo devuelve runers por la placa o lo dice la persona)
  ciudad text check (char_length(ciudad) <= 60),
  marca text, linea text, modelo int check (modelo between 1950 and 2100), clase text, fasecolda text, valor_asegurado numeric(14, 0),
  uso text check (uso in ('particular', 'comercial', 'publico')),
  -- Resultado
  fuente text not null check (fuente in ('runers', 'estimado', 'sin_resultado')),
  modo_runers text check (modo_runers in ('llave', 'sesion', 'simulador', 'apagado')),
  resultado jsonb not null default '[]'::jsonb,                            -- [{aseguradora, plan, prima_anual_con_iva, deducible, coberturas}] sin comisiones
  prima_min numeric(14, 0), prima_max numeric(14, 0),
  casos_estimado int,
  duracion_ms int,
  error text check (char_length(error) <= 500),
  alerta_enviada boolean not null default false,
  etapa_equipo text check (etapa_equipo is null or etapa_equipo in ('nueva', 'cotizando', 'propuesta', 'negociacion', 'ganada', 'perdida'))
);
create index if not exists cotizaciones_autos_creado_idx on public.cotizaciones_autos (creado desc);
create index if not exists cotizaciones_autos_usuario_idx on public.cotizaciones_autos (usuario_id);
alter table public.cotizaciones_autos enable row level security;
revoke all on public.cotizaciones_autos from anon, authenticated;
grant select on public.cotizaciones_autos to authenticated;
grant select, insert, update on public.cotizaciones_autos to service_role;
drop policy if exists cot_autos_ver on public.cotizaciones_autos;
create policy cot_autos_ver on public.cotizaciones_autos for select to authenticated
  using (public.es_asesor() or usuario_id = auth.uid());

-- 2) Histórico de primas de autos para el estimado de respaldo. SIN datos personales (sin placa, nombre ni documento).
-- Se carga aparte desde LevelUp (pólizas vigentes y renovadas) y desde cotizaciones recibidas por correo.
create table if not exists public.historico_primas_autos (
  id bigint generated always as identity primary key,
  marca text not null, linea text, modelo int not null check (modelo between 1950 and 2100),
  clase text,                                   -- automóvil, campero, camioneta, pickup, moto, pesado...
  fasecolda text,
  valor_asegurado numeric(14, 0),
  ciudad text,
  aseguradora text not null,
  prima_anual_con_iva numeric(14, 0) not null check (prima_anual_con_iva > 0),
  fecha date not null,
  origen text not null check (origen in ('emitida', 'cotizada')),
  lote text,                                    -- identificador de la carga (archivo), para poder rehacerla
  cargado timestamptz not null default now()
);
create index if not exists hist_autos_fasecolda_idx on public.historico_primas_autos (fasecolda);
create index if not exists hist_autos_marca_idx on public.historico_primas_autos (upper(marca), upper(linea), modelo);
alter table public.historico_primas_autos enable row level security;
revoke all on public.historico_primas_autos from anon, authenticated;
grant select on public.historico_primas_autos to authenticated;
grant select, insert, delete on public.historico_primas_autos to service_role;
drop policy if exists hist_autos_equipo on public.historico_primas_autos;
create policy hist_autos_equipo on public.historico_primas_autos for select to authenticated using (public.es_asesor());

-- 3) Estimado: casos comparables y recientes (18 meses), del más parecido al más general.
--    Nivel 1: mismo Fasecolda y modelo ±1. Nivel 2: misma marca y línea, modelo ±2. Nivel 3: misma clase y valor asegurado ±20 %.
--    El servidor decide si hay casos suficientes y arma el rango sesgado hacia arriba.
create or replace function public.estimar_prima_auto(p_fasecolda text, p_marca text, p_linea text, p_modelo int,
                                                     p_clase text, p_valor numeric, p_ciudad text)
returns table (nivel int, casos int, p25 numeric, p50 numeric, p75 numeric, aseguradoras text[], mas_reciente date)
language plpgsql stable security definer set search_path = '' as $$
declare d date := current_date - interval '18 months';
begin
  if nullif(trim(p_fasecolda), '') is not null then
    return query select 1, count(*)::int, percentile_cont(.25) within group (order by h.prima_anual_con_iva)::numeric,
      percentile_cont(.5) within group (order by h.prima_anual_con_iva)::numeric, percentile_cont(.75) within group (order by h.prima_anual_con_iva)::numeric,
      array_agg(distinct h.aseguradora), max(h.fecha)
      from public.historico_primas_autos h where h.fasecolda = trim(p_fasecolda) and abs(h.modelo - p_modelo) <= 1 and h.fecha >= d;
  end if;
  if nullif(trim(p_marca), '') is not null and nullif(trim(p_linea), '') is not null then
    return query select 2, count(*)::int, percentile_cont(.25) within group (order by h.prima_anual_con_iva)::numeric,
      percentile_cont(.5) within group (order by h.prima_anual_con_iva)::numeric, percentile_cont(.75) within group (order by h.prima_anual_con_iva)::numeric,
      array_agg(distinct h.aseguradora), max(h.fecha)
      from public.historico_primas_autos h where upper(h.marca) = upper(trim(p_marca)) and upper(h.linea) like upper(trim(p_linea)) || '%'
        and abs(h.modelo - p_modelo) <= 2 and h.fecha >= d;
  end if;
  if nullif(trim(p_clase), '') is not null and p_valor > 0 then
    return query select 3, count(*)::int, percentile_cont(.25) within group (order by h.prima_anual_con_iva)::numeric,
      percentile_cont(.5) within group (order by h.prima_anual_con_iva)::numeric, percentile_cont(.75) within group (order by h.prima_anual_con_iva)::numeric,
      array_agg(distinct h.aseguradora), max(h.fecha)
      from public.historico_primas_autos h where upper(h.clase) = upper(trim(p_clase)) and h.valor_asegurado between p_valor * 0.8 and p_valor * 1.2 and h.fecha >= d;
  end if;
end;
$$;
revoke all on function public.estimar_prima_auto(text, text, text, int, text, numeric, text) from public, anon, authenticated;
grant execute on function public.estimar_prima_auto(text, text, text, int, text, numeric, text) to service_role;

-- 4) Turno para el ingreso por perfil (opción B): una sola consulta a runers a la vez entre todas las instancias.
create table if not exists public.runers_turno (id int primary key default 1 check (id = 1), ocupado_hasta timestamptz not null default 'epoch');
insert into public.runers_turno (id) values (1) on conflict do nothing;
alter table public.runers_turno enable row level security;
revoke all on public.runers_turno from anon, authenticated;
create or replace function public.tomar_turno_runers(p_segundos int default 40)
returns boolean language sql security definer set search_path = '' as $$
  update public.runers_turno set ocupado_hasta = now() + make_interval(secs => least(greatest(p_segundos, 5), 120))
  where id = 1 and ocupado_hasta < now() returning true;
$$;
create or replace function public.soltar_turno_runers() returns void language sql security definer set search_path = '' as $$
  update public.runers_turno set ocupado_hasta = 'epoch' where id = 1;
$$;
revoke all on function public.tomar_turno_runers(int) from public, anon, authenticated;
revoke all on function public.soltar_turno_runers() from public, anon, authenticated;
grant execute on function public.tomar_turno_runers(int) to service_role;
grant execute on function public.soltar_turno_runers() to service_role;

-- Columnas nuevas si la tabla ya existía (idempotente)
alter table public.cotizaciones_autos add column if not exists runers_id uuid;
alter table public.cotizaciones_autos add column if not exists pendiente boolean not null default false;
alter table public.cotizaciones_autos add column if not exists correo_completa boolean;
create index if not exists cotizaciones_autos_pendiente on public.cotizaciones_autos (creado) where pendiente;
create index if not exists cotizaciones_autos_placa on public.cotizaciones_autos (placa, creado desc);

-- 5) Cada 5 minutos Supabase llama al servidor para terminar las cotizaciones con aseguradoras pendientes
--    (el plan gratuito de Vercel solo permite tareas diarias). Si la cotización en línea está apagada, el servidor no hace nada.
create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.unschedule(jobid) from cron.job where jobname = 'lpj-autos-pendientes';
select cron.schedule('lpj-autos-pendientes', '*/5 * * * *',
  $$select net.http_post(url := 'https://lpj-consultores.vercel.app/api/autos-pendientes', headers := '{"content-type":"application/json"}'::jsonb, body := '{}'::jsonb)$$);

-- 6) Estimados por aseguradora que completan el comparativo (las que runers no cotizó)
alter table public.cotizaciones_autos add column if not exists estimados jsonb;
