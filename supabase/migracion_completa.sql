-- =============================================
-- CREDICONFIANZA - MIGRACIÓN COMPLETA
-- Ejecutar en Supabase > SQL Editor > New Query
-- =============================================

-- ============ MIGRACIÓN 1: SCHEMA PRINCIPAL ============

-- ENUMS
CREATE TYPE public.app_role AS ENUM ('admin', 'asesor');
CREATE TYPE public.frecuencia_pago AS ENUM ('diario', 'semanal', 'quincenal');
CREATE TYPE public.estado_credito AS ENUM ('activo', 'cancelado', 'refinanciado', 'vencido');
CREATE TYPE public.tipo_credito AS ENUM ('nuevo', 'refinanciacion', 'ampliacion');
CREATE TYPE public.metodo_pago AS ENUM ('efectivo', 'yape', 'bcp', 'plin');
CREATE TYPE public.moneda AS ENUM ('PEN', 'COP', 'USD', 'EUR');

-- PROFILES
CREATE TABLE public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  nombre_completo TEXT NOT NULL,
  email TEXT NOT NULL,
  telefono TEXT,
  activo BOOLEAN NOT NULL DEFAULT true,
  avatar_url TEXT,
  ultimo_login TIMESTAMPTZ,
  tiene_cartera_propia BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

-- USER_ROLES
CREATE TABLE public.user_roles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role public.app_role NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE(user_id, role)
);
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;

-- Security definer functions
CREATE OR REPLACE FUNCTION public.has_role(_user_id UUID, _role public.app_role)
RETURNS BOOLEAN
LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = _user_id AND role = _role
  )
$$;

CREATE OR REPLACE FUNCTION public.is_admin(_user_id UUID)
RETURNS BOOLEAN
LANGUAGE SQL STABLE SECURITY DEFINER SET search_path = public
AS $$ SELECT public.has_role(_user_id, 'admin'::public.app_role) $$;

-- CONFIGURACION_GLOBAL (single row)
CREATE TABLE public.configuracion_global (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  interes_default NUMERIC(5,2) NOT NULL DEFAULT 20.00,
  interes_minimo NUMERIC(5,2) NOT NULL DEFAULT 15.00,
  interes_maximo NUMERIC(5,2) NOT NULL DEFAULT 25.00,
  plazo_diario_default INTEGER NOT NULL DEFAULT 20,
  plazo_diario_min INTEGER NOT NULL DEFAULT 20,
  plazo_diario_max INTEGER NOT NULL DEFAULT 24,
  semanas_default INTEGER NOT NULL DEFAULT 4,
  moneda_global public.moneda NOT NULL DEFAULT 'PEN',
  quincenal_habilitado BOOLEAN NOT NULL DEFAULT false,
  multa_suma_saldo BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.configuracion_global ENABLE ROW LEVEL SECURITY;
INSERT INTO public.configuracion_global DEFAULT VALUES;

-- CONFIGURACION_ASESOR
CREATE TABLE public.configuracion_asesor (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  asesor_id UUID NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE CASCADE,
  interes_default NUMERIC(5,2),
  interes_minimo NUMERIC(5,2),
  interes_maximo NUMERIC(5,2),
  plazo_diario_default INTEGER,
  plazo_diario_minimo INTEGER,
  plazo_diario_maximo INTEGER,
  semanas_default INTEGER,
  permitir_editar_interes BOOLEAN DEFAULT true,
  permitir_editar_plazo BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.configuracion_asesor ENABLE ROW LEVEL SECURITY;

-- CLIENTES
CREATE TABLE public.clientes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  codigo_cliente TEXT NOT NULL UNIQUE,
  nombre_completo TEXT NOT NULL,
  telefono TEXT,
  direccion TEXT,
  barrio TEXT,
  documento_identidad TEXT UNIQUE,
  observaciones TEXT,
  asesor_id UUID NOT NULL REFERENCES public.profiles(id),
  creado_por_usuario_id UUID REFERENCES auth.users(id),
  permitir_quincenal BOOLEAN DEFAULT false,
  interes_personalizado NUMERIC(5,2),
  interes_minimo NUMERIC(5,2),
  interes_maximo NUMERIC(5,2),
  plazo_minimo INTEGER,
  plazo_maximo INTEGER,
  latitude NUMERIC(10,7),
  longitude NUMERIC(10,7),
  google_maps_url TEXT,
  activo BOOLEAN NOT NULL DEFAULT true,
  ultimo_abono_fecha DATE,
  total_multas NUMERIC(12,2) DEFAULT 0,
  total_refinanciaciones INTEGER DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID,
  updated_by UUID,
  deleted_at TIMESTAMPTZ
);
ALTER TABLE public.clientes ENABLE ROW LEVEL SECURITY;
CREATE INDEX idx_clientes_asesor ON public.clientes(asesor_id) WHERE deleted_at IS NULL;

-- CONFIGURACION_CLIENTE
CREATE TABLE public.configuracion_cliente (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cliente_id UUID NOT NULL UNIQUE REFERENCES public.clientes(id) ON DELETE CASCADE,
  interes_personalizado NUMERIC(5,2),
  interes_minimo NUMERIC(5,2),
  interes_maximo NUMERIC(5,2),
  plazo_default INTEGER,
  plazo_minimo INTEGER,
  plazo_maximo INTEGER,
  permitir_quincenal BOOLEAN DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.configuracion_cliente ENABLE ROW LEVEL SECURITY;

-- CREDITOS
CREATE TABLE public.creditos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  numero_credito TEXT NOT NULL UNIQUE,
  cliente_id UUID NOT NULL REFERENCES public.clientes(id),
  asesor_id UUID NOT NULL REFERENCES public.profiles(id),
  creado_por_usuario_id UUID REFERENCES auth.users(id),
  monto_prestado NUMERIC(12,2) NOT NULL CHECK (monto_prestado > 0),
  interes_porcentaje NUMERIC(5,2) NOT NULL CHECK (interes_porcentaje >= 0),
  interes_valor NUMERIC(12,2) NOT NULL DEFAULT 0,
  seguro_valor NUMERIC(12,2) NOT NULL DEFAULT 0,
  total_a_cobrar NUMERIC(12,2) NOT NULL,
  saldo_pendiente NUMERIC(12,2) NOT NULL,
  valor_cuota NUMERIC(12,2) NOT NULL,
  frecuencia_pago public.frecuencia_pago NOT NULL,
  numero_cuotas INTEGER NOT NULL CHECK (numero_cuotas > 0),
  plazo_dias INTEGER,
  plazo_semanas INTEGER,
  fecha_inicio DATE NOT NULL DEFAULT CURRENT_DATE,
  fecha_fin_estimada DATE,
  estado public.estado_credito NOT NULL DEFAULT 'activo',
  tipo_credito public.tipo_credito NOT NULL DEFAULT 'nuevo',
  credito_padre_id UUID REFERENCES public.creditos(id),
  cuotas_esperadas INTEGER DEFAULT 0,
  cuotas_pagadas INTEGER DEFAULT 0,
  dias_atraso INTEGER DEFAULT 0,
  total_pagado NUMERIC(12,2) DEFAULT 0,
  habilitado_refinanciar BOOLEAN DEFAULT false,
  fecha_habilitacion_refinanciar TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID,
  updated_by UUID,
  deleted_at TIMESTAMPTZ
);
ALTER TABLE public.creditos ENABLE ROW LEVEL SECURITY;
CREATE INDEX idx_creditos_asesor ON public.creditos(asesor_id);
CREATE INDEX idx_creditos_cliente ON public.creditos(cliente_id);
CREATE INDEX idx_creditos_estado ON public.creditos(estado);

-- PAGOS
CREATE TABLE public.pagos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  credito_id UUID NOT NULL REFERENCES public.creditos(id),
  cliente_id UUID NOT NULL REFERENCES public.clientes(id),
  asesor_id UUID NOT NULL REFERENCES public.profiles(id),
  monto_abono NUMERIC(12,2) NOT NULL CHECK (monto_abono > 0),
  saldo_restante NUMERIC(12,2) NOT NULL,
  metodo_pago public.metodo_pago NOT NULL DEFAULT 'efectivo',
  fecha_pago DATE NOT NULL DEFAULT CURRENT_DATE,
  hora_pago TIME NOT NULL DEFAULT CURRENT_TIME,
  anulado BOOLEAN NOT NULL DEFAULT false,
  ajustado_por_admin BOOLEAN NOT NULL DEFAULT false,
  motivo_ajuste TEXT,
  sincronizado BOOLEAN NOT NULL DEFAULT true,
  fecha_sincronizacion TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID
);
ALTER TABLE public.pagos ENABLE ROW LEVEL SECURITY;
CREATE INDEX idx_pagos_credito ON public.pagos(credito_id);
CREATE INDEX idx_pagos_asesor_fecha ON public.pagos(asesor_id, fecha_pago);

-- MULTAS
CREATE TABLE public.multas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cliente_id UUID NOT NULL REFERENCES public.clientes(id),
  credito_id UUID REFERENCES public.creditos(id),
  asesor_id UUID NOT NULL REFERENCES public.profiles(id),
  valor_multa NUMERIC(12,2) NOT NULL CHECK (valor_multa > 0),
  motivo TEXT NOT NULL,
  observaciones TEXT,
  pagada BOOLEAN NOT NULL DEFAULT false,
  fecha_multa DATE NOT NULL DEFAULT CURRENT_DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID
);
ALTER TABLE public.multas ENABLE ROW LEVEL SECURITY;

-- GASTOS
CREATE TABLE public.gastos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  asesor_id UUID NOT NULL REFERENCES public.profiles(id),
  descripcion TEXT NOT NULL,
  monto NUMERIC(12,2) NOT NULL CHECK (monto > 0),
  categoria TEXT NOT NULL DEFAULT 'operativo',
  fecha_gasto DATE NOT NULL DEFAULT CURRENT_DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID
);
ALTER TABLE public.gastos ENABLE ROW LEVEL SECURITY;

-- REFINANCIACIONES
CREATE TABLE public.refinanciaciones (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cliente_id UUID NOT NULL REFERENCES public.clientes(id),
  credito_anterior_id UUID NOT NULL REFERENCES public.creditos(id),
  nuevo_credito_id UUID NOT NULL REFERENCES public.creditos(id),
  tipo public.tipo_credito NOT NULL,
  saldo_anterior NUMERIC(12,2) NOT NULL,
  monto_adicional NUMERIC(12,2) NOT NULL DEFAULT 0,
  nuevo_total_financiado NUMERIC(12,2) NOT NULL,
  observacion TEXT,
  fecha_operacion TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by UUID
);
ALTER TABLE public.refinanciaciones ENABLE ROW LEVEL SECURITY;

-- REASIGNACIONES_CLIENTES
CREATE TABLE public.reasignaciones_clientes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cliente_id UUID NOT NULL REFERENCES public.clientes(id),
  asesor_anterior_id UUID NOT NULL REFERENCES public.profiles(id),
  asesor_nuevo_id UUID NOT NULL REFERENCES public.profiles(id),
  motivo TEXT,
  fecha_reasignacion TIMESTAMPTZ NOT NULL DEFAULT now(),
  realizado_por_admin_id UUID NOT NULL REFERENCES public.profiles(id)
);
ALTER TABLE public.reasignaciones_clientes ENABLE ROW LEVEL SECURITY;

-- ACTIVIDAD_AUDITORIA
CREATE TABLE public.actividad_auditoria (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  usuario_id UUID REFERENCES auth.users(id),
  entidad TEXT NOT NULL,
  entidad_id UUID,
  accion TEXT NOT NULL,
  valor_anterior JSONB,
  valor_nuevo JSONB,
  ip TEXT,
  timestamp TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.actividad_auditoria ENABLE ROW LEVEL SECURITY;

-- ============ TRIGGERS ============
CREATE OR REPLACE FUNCTION public.tg_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END $$;

CREATE TRIGGER tg_profiles_updated BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.tg_updated_at();
CREATE TRIGGER tg_clientes_updated BEFORE UPDATE ON public.clientes FOR EACH ROW EXECUTE FUNCTION public.tg_updated_at();
CREATE TRIGGER tg_creditos_updated BEFORE UPDATE ON public.creditos FOR EACH ROW EXECUTE FUNCTION public.tg_updated_at();
CREATE TRIGGER tg_pagos_updated BEFORE UPDATE ON public.pagos FOR EACH ROW EXECUTE FUNCTION public.tg_updated_at();
CREATE TRIGGER tg_multas_updated BEFORE UPDATE ON public.multas FOR EACH ROW EXECUTE FUNCTION public.tg_updated_at();
CREATE TRIGGER tg_gastos_updated BEFORE UPDATE ON public.gastos FOR EACH ROW EXECUTE FUNCTION public.tg_updated_at();
CREATE TRIGGER tg_cfg_global_updated BEFORE UPDATE ON public.configuracion_global FOR EACH ROW EXECUTE FUNCTION public.tg_updated_at();
CREATE TRIGGER tg_cfg_asesor_updated BEFORE UPDATE ON public.configuracion_asesor FOR EACH ROW EXECUTE FUNCTION public.tg_updated_at();
CREATE TRIGGER tg_cfg_cliente_updated BEFORE UPDATE ON public.configuracion_cliente FOR EACH ROW EXECUTE FUNCTION public.tg_updated_at();

-- Auto-create profile + role on signup
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.profiles (id, nombre_completo, email, telefono)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'nombre_completo', split_part(NEW.email, '@', 1)),
    NEW.email,
    NEW.raw_user_meta_data->>'telefono'
  );
  INSERT INTO public.user_roles (user_id, role)
  VALUES (NEW.id, COALESCE((NEW.raw_user_meta_data->>'role')::public.app_role, 'asesor'::public.app_role));
  RETURN NEW;
END $$;

CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ============ RLS POLICIES ============

-- PROFILES
CREATE POLICY "profiles_self_select" ON public.profiles FOR SELECT TO authenticated USING (id = auth.uid() OR public.is_admin(auth.uid()));
CREATE POLICY "profiles_self_update" ON public.profiles FOR UPDATE TO authenticated USING (id = auth.uid() OR public.is_admin(auth.uid()));
CREATE POLICY "profiles_admin_insert" ON public.profiles FOR INSERT TO authenticated WITH CHECK (public.is_admin(auth.uid()));

-- USER_ROLES
CREATE POLICY "roles_select_own_or_admin" ON public.user_roles FOR SELECT TO authenticated USING (user_id = auth.uid() OR public.is_admin(auth.uid()));
CREATE POLICY "roles_admin_all" ON public.user_roles FOR ALL TO authenticated USING (public.is_admin(auth.uid())) WITH CHECK (public.is_admin(auth.uid()));

-- CONFIG GLOBAL
CREATE POLICY "cfg_global_select" ON public.configuracion_global FOR SELECT TO authenticated USING (true);
CREATE POLICY "cfg_global_admin_update" ON public.configuracion_global FOR UPDATE TO authenticated USING (public.is_admin(auth.uid()));

-- CONFIG ASESOR
CREATE POLICY "cfg_asesor_own_or_admin" ON public.configuracion_asesor FOR SELECT TO authenticated USING (asesor_id = auth.uid() OR public.is_admin(auth.uid()));
CREATE POLICY "cfg_asesor_admin_all" ON public.configuracion_asesor FOR ALL TO authenticated USING (public.is_admin(auth.uid())) WITH CHECK (public.is_admin(auth.uid()));

-- CONFIG CLIENTE (solo admin)
CREATE POLICY "cfg_cliente_own_or_admin" ON public.configuracion_cliente FOR SELECT TO authenticated USING (
  public.is_admin(auth.uid()) OR EXISTS(SELECT 1 FROM public.clientes c WHERE c.id = cliente_id AND c.asesor_id = auth.uid())
);
CREATE POLICY "cfg_cliente_admin_write" ON public.configuracion_cliente FOR ALL TO authenticated USING (public.is_admin(auth.uid())) WITH CHECK (public.is_admin(auth.uid()));

-- CLIENTES
CREATE POLICY "clientes_select" ON public.clientes FOR SELECT TO authenticated USING (asesor_id = auth.uid() OR public.is_admin(auth.uid()));
CREATE POLICY "clientes_insert" ON public.clientes FOR INSERT TO authenticated WITH CHECK (asesor_id = auth.uid() OR public.is_admin(auth.uid()));
CREATE POLICY "clientes_update" ON public.clientes FOR UPDATE TO authenticated USING (asesor_id = auth.uid() OR public.is_admin(auth.uid()));
CREATE POLICY "clientes_delete_admin" ON public.clientes FOR DELETE TO authenticated USING (public.is_admin(auth.uid()));

-- CREDITOS
CREATE POLICY "creditos_select" ON public.creditos FOR SELECT TO authenticated USING (asesor_id = auth.uid() OR public.is_admin(auth.uid()));
CREATE POLICY "creditos_insert" ON public.creditos FOR INSERT TO authenticated WITH CHECK (asesor_id = auth.uid() OR public.is_admin(auth.uid()));
CREATE POLICY "creditos_update" ON public.creditos FOR UPDATE TO authenticated USING (asesor_id = auth.uid() OR public.is_admin(auth.uid()));

-- PAGOS
CREATE POLICY "pagos_select" ON public.pagos FOR SELECT TO authenticated USING (asesor_id = auth.uid() OR public.is_admin(auth.uid()));
CREATE POLICY "pagos_insert" ON public.pagos FOR INSERT TO authenticated WITH CHECK (asesor_id = auth.uid() OR public.is_admin(auth.uid()));
CREATE POLICY "pagos_update_admin" ON public.pagos FOR UPDATE TO authenticated USING (public.is_admin(auth.uid()));

-- MULTAS
CREATE POLICY "multas_select" ON public.multas FOR SELECT TO authenticated USING (asesor_id = auth.uid() OR public.is_admin(auth.uid()));
CREATE POLICY "multas_insert" ON public.multas FOR INSERT TO authenticated WITH CHECK (asesor_id = auth.uid() OR public.is_admin(auth.uid()));
CREATE POLICY "multas_update" ON public.multas FOR UPDATE TO authenticated USING (asesor_id = auth.uid() OR public.is_admin(auth.uid()));

-- GASTOS
CREATE POLICY "gastos_select" ON public.gastos FOR SELECT TO authenticated USING (asesor_id = auth.uid() OR public.is_admin(auth.uid()));
CREATE POLICY "gastos_insert" ON public.gastos FOR INSERT TO authenticated WITH CHECK (asesor_id = auth.uid() OR public.is_admin(auth.uid()));
CREATE POLICY "gastos_update" ON public.gastos FOR UPDATE TO authenticated USING (asesor_id = auth.uid() OR public.is_admin(auth.uid()));

-- REFINANCIACIONES
CREATE POLICY "refis_select" ON public.refinanciaciones FOR SELECT TO authenticated USING (
  public.is_admin(auth.uid()) OR EXISTS(SELECT 1 FROM public.clientes c WHERE c.id = cliente_id AND c.asesor_id = auth.uid())
);
CREATE POLICY "refis_insert" ON public.refinanciaciones FOR INSERT TO authenticated WITH CHECK (
  public.is_admin(auth.uid()) OR EXISTS(SELECT 1 FROM public.clientes c WHERE c.id = cliente_id AND c.asesor_id = auth.uid())
);

-- REASIGNACIONES
CREATE POLICY "reasig_admin" ON public.reasignaciones_clientes FOR ALL TO authenticated USING (public.is_admin(auth.uid())) WITH CHECK (public.is_admin(auth.uid()));

-- AUDITORIA
CREATE POLICY "audit_admin_select" ON public.actividad_auditoria FOR SELECT TO authenticated USING (public.is_admin(auth.uid()));
CREATE POLICY "audit_insert_authenticated" ON public.actividad_auditoria FOR INSERT TO authenticated WITH CHECK (usuario_id = auth.uid());


-- ============ MIGRACIÓN 2: Security fixes ============
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.has_role(UUID, public.app_role) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.is_admin(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_role(UUID, public.app_role) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_admin(UUID) TO authenticated;


-- ============ MIGRACIÓN 3: Financial protection ============
CREATE OR REPLACE FUNCTION public.tg_clientes_protect_financial()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_admin(auth.uid()) THEN
    IF NEW.interes_personalizado IS DISTINCT FROM OLD.interes_personalizado
       OR NEW.interes_minimo IS DISTINCT FROM OLD.interes_minimo
       OR NEW.interes_maximo IS DISTINCT FROM OLD.interes_maximo
       OR NEW.plazo_minimo IS DISTINCT FROM OLD.plazo_minimo
       OR NEW.plazo_maximo IS DISTINCT FROM OLD.plazo_maximo
       OR NEW.permitir_quincenal IS DISTINCT FROM OLD.permitir_quincenal THEN
      RAISE EXCEPTION 'Solo el administrador puede modificar la configuración financiera del cliente';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER clientes_protect_financial
BEFORE UPDATE ON public.clientes
FOR EACH ROW
EXECUTE FUNCTION public.tg_clientes_protect_financial();


-- ============ MIGRACIÓN 4: Revoke trigger functions ============
REVOKE EXECUTE ON FUNCTION public.tg_clientes_protect_financial() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.tg_updated_at() FROM PUBLIC, anon, authenticated;


-- ============ MIGRACIÓN 5: Asesor config columns ============
ALTER TABLE public.configuracion_asesor
  ADD COLUMN IF NOT EXISTS allowed_frequencies text[] NOT NULL DEFAULT ARRAY['diario','semanal']::text[],
  ADD COLUMN IF NOT EXISTS allowed_terms jsonb NOT NULL DEFAULT '{"diario":[20,24],"semanal":[4],"quincenal":[2]}'::jsonb,
  ADD COLUMN IF NOT EXISTS quincenal_enabled boolean NOT NULL DEFAULT false;

CREATE UNIQUE INDEX IF NOT EXISTS configuracion_asesor_asesor_id_uidx
  ON public.configuracion_asesor (asesor_id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.configuracion_asesor TO authenticated;
GRANT ALL ON public.configuracion_asesor TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.gastos TO authenticated;
GRANT ALL ON public.gastos TO service_role;

CREATE POLICY gastos_delete_admin ON public.gastos FOR DELETE TO authenticated USING (public.is_admin(auth.uid()));
