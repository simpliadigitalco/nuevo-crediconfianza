-- 1) configuracion_cliente: SOLO ADMIN puede escribir
DROP POLICY IF EXISTS cfg_cliente_write ON public.configuracion_cliente;

CREATE POLICY cfg_cliente_admin_write
ON public.configuracion_cliente
FOR ALL
TO authenticated
USING (public.is_admin(auth.uid()))
WITH CHECK (public.is_admin(auth.uid()));

-- 2) Trigger en clientes: impedir que el asesor cambie campos financieros
CREATE OR REPLACE FUNCTION public.tg_clientes_protect_financial()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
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

DROP TRIGGER IF EXISTS clientes_protect_financial ON public.clientes;
CREATE TRIGGER clientes_protect_financial
BEFORE UPDATE ON public.clientes
FOR EACH ROW
EXECUTE FUNCTION public.tg_clientes_protect_financial();

-- 3) Desactivar permitir_editar_interes en todas las configuraciones de asesor
UPDATE public.configuracion_asesor SET permitir_editar_interes = false;