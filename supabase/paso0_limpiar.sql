-- =============================================
-- PASO 0: LIMPIAR TODO LO EXISTENTE
-- Ejecutar ANTES de la migración completa
-- =============================================

-- Desactivar triggers primero
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
DROP TRIGGER IF EXISTS tg_profiles_updated ON public.profiles;
DROP TRIGGER IF EXISTS tg_clientes_updated ON public.clientes;
DROP TRIGGER IF EXISTS tg_creditos_updated ON public.creditos;
DROP TRIGGER IF EXISTS tg_pagos_updated ON public.pagos;
DROP TRIGGER IF EXISTS tg_multas_updated ON public.multas;
DROP TRIGGER IF EXISTS tg_gastos_updated ON public.gastos;
DROP TRIGGER IF EXISTS tg_cfg_global_updated ON public.configuracion_global;
DROP TRIGGER IF EXISTS tg_cfg_asesor_updated ON public.configuracion_asesor;
DROP TRIGGER IF EXISTS tg_cfg_cliente_updated ON public.configuracion_cliente;
DROP TRIGGER IF EXISTS clientes_protect_financial ON public.clientes;

-- Borrar funciones
DROP FUNCTION IF EXISTS public.handle_new_user() CASCADE;
DROP FUNCTION IF EXISTS public.has_role(UUID, public.app_role) CASCADE;
DROP FUNCTION IF EXISTS public.is_admin(UUID) CASCADE;
DROP FUNCTION IF EXISTS public.tg_updated_at() CASCADE;
DROP FUNCTION IF EXISTS public.tg_clientes_protect_financial() CASCADE;

-- Borrar tablas (orden correcto por dependencias)
DROP TABLE IF EXISTS public.actividad_auditoria CASCADE;
DROP TABLE IF EXISTS public.reasignaciones_clientes CASCADE;
DROP TABLE IF EXISTS public.refinanciaciones CASCADE;
DROP TABLE IF EXISTS public.gastos CASCADE;
DROP TABLE IF EXISTS public.multas CASCADE;
DROP TABLE IF EXISTS public.pagos CASCADE;
DROP TABLE IF EXISTS public.creditos CASCADE;
DROP TABLE IF EXISTS public.configuracion_cliente CASCADE;
DROP TABLE IF EXISTS public.clientes CASCADE;
DROP TABLE IF EXISTS public.configuracion_asesor CASCADE;
DROP TABLE IF EXISTS public.configuracion_global CASCADE;
DROP TABLE IF EXISTS public.user_roles CASCADE;
DROP TABLE IF EXISTS public.profiles CASCADE;

-- Borrar tipos
DROP TYPE IF EXISTS public.app_role CASCADE;
DROP TYPE IF EXISTS public.frecuencia_pago CASCADE;
DROP TYPE IF EXISTS public.estado_credito CASCADE;
DROP TYPE IF EXISTS public.tipo_credito CASCADE;
DROP TYPE IF EXISTS public.metodo_pago CASCADE;
DROP TYPE IF EXISTS public.moneda CASCADE;
