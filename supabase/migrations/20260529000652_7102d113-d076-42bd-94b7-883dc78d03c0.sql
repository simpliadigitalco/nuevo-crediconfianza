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

DROP POLICY IF EXISTS gastos_delete_admin ON public.gastos;
CREATE POLICY gastos_delete_admin
ON public.gastos
FOR DELETE
TO authenticated
USING (public.is_admin(auth.uid()));

UPDATE public.configuracion_asesor
SET permitir_editar_interes = false,
    allowed_frequencies = CASE
      WHEN quincenal_enabled THEN ARRAY['diario','semanal','quincenal']::text[]
      ELSE ARRAY['diario','semanal']::text[]
    END,
    allowed_terms = COALESCE(allowed_terms, '{"diario":[20,24],"semanal":[4],"quincenal":[2]}'::jsonb),
    updated_at = now();