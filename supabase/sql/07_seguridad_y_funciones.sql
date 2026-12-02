-- ==============================================================================
-- 07 · SEGURIDAD Y FUNCIONES (ejecutar UNA vez en el SQL Editor; se puede repetir)
--
--  A. Talles/colores y PIN de inventario activables por tienda (Panel SaaS)
--  B. Clave de Gemini (IA) guardada solo en el servidor
--  C. Respaldos diarios en la nube (últimos 30 días por tienda)
--  D. Reglas para cajeros: no pueden cambiar precios, productos ni configuración
--
-- Requiere: 00 (instalación), 04 (limpieza SaaS: función jsonb_array_count).
-- ==============================================================================


-- ##############################################################################
-- A. FUNCIONES POR TIENDA (talles/colores, PIN de inventario)
-- ##############################################################################
ALTER TABLE public.stores ADD COLUMN IF NOT EXISTS features JSONB NOT NULL DEFAULT '{}'::jsonb;

-- HD Racing ya usaba ambas funciones (antes se activaban por el nombre de la tienda)
UPDATE public.stores
SET features = features || '{"variants": true, "inventoryPin": true}'::jsonb
WHERE id = '6c2b4c0e-3e22-411f-9403-94e4b5bad19e'
  AND NOT (features ? 'variants');

CREATE OR REPLACE FUNCTION public.saas_set_store_feature(target_store_id UUID, feature TEXT, enabled BOOLEAN)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  result JSONB;
BEGIN
  IF public.get_my_role() IS DISTINCT FROM 'saas_admin' THEN
    RAISE EXCEPTION 'Solo el Administrador SaaS puede activar funciones por tienda.' USING ERRCODE = '42501';
  END IF;
  IF feature NOT IN ('variants', 'inventoryPin') THEN
    RAISE EXCEPTION 'Función desconocida: %', feature;
  END IF;

  UPDATE public.stores
  SET features = COALESCE(features, '{}'::jsonb) || jsonb_build_object(feature, COALESCE(enabled, false))
  WHERE id = target_store_id
  RETURNING features INTO result;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'La tienda % no existe.', target_store_id;
  END IF;
  RETURN result;
END;
$$;

REVOKE ALL ON FUNCTION public.saas_set_store_feature(UUID, TEXT, BOOLEAN) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.saas_set_store_feature(UUID, TEXT, BOOLEAN) FROM anon;
GRANT EXECUTE ON FUNCTION public.saas_set_store_feature(UUID, TEXT, BOOLEAN) TO authenticated;


-- ##############################################################################
-- B. CLAVE DE GEMINI SOLO EN EL SERVIDOR
--    Antes se guardaba en la configuración de la tienda y la podía leer
--    cualquier usuario (incluso cajeros). Ahora vive en store_secrets, que
--    nadie puede leer desde el navegador: solo la Edge Function "gemini-extract".
-- ##############################################################################
CREATE TABLE IF NOT EXISTS public.store_secrets (
    store_id UUID PRIMARY KEY REFERENCES public.stores(id) ON DELETE CASCADE,
    gemini_api_key TEXT,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);
ALTER TABLE public.store_secrets ENABLE ROW LEVEL SECURITY;
-- Sin políticas: ni anon ni authenticated pueden leer/escribir directamente.

-- Guardar / borrar la clave (admin o superadmin de su propia tienda)
CREATE OR REPLACE FUNCTION public.set_store_gemini_key(new_key TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  my_store UUID := public.get_my_store_id();
BEGIN
  IF public.get_my_role() IS NULL OR public.get_my_role() NOT IN ('admin', 'superadmin') OR my_store IS NULL THEN
    RAISE EXCEPTION 'Solo el administrador de la tienda puede configurar la clave de IA.' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.store_secrets (store_id, gemini_api_key, updated_at)
  VALUES (my_store, NULLIF(BTRIM(new_key), ''), now())
  ON CONFLICT (store_id) DO UPDATE
    SET gemini_api_key = EXCLUDED.gemini_api_key, updated_at = now();
  RETURN NULLIF(BTRIM(new_key), '') IS NOT NULL;
END;
$$;

-- ¿La tienda tiene clave cargada? (no devuelve la clave)
CREATE OR REPLACE FUNCTION public.store_has_gemini_key()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.store_secrets
    WHERE store_id = public.get_my_store_id() AND COALESCE(gemini_api_key, '') <> ''
  );
$$;

REVOKE ALL ON FUNCTION public.set_store_gemini_key(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.set_store_gemini_key(TEXT) FROM anon;
GRANT EXECUTE ON FUNCTION public.set_store_gemini_key(TEXT) TO authenticated;
REVOKE ALL ON FUNCTION public.store_has_gemini_key() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.store_has_gemini_key() FROM anon;
GRANT EXECUTE ON FUNCTION public.store_has_gemini_key() TO authenticated;

-- Si una versión vieja del sistema vuelve a guardar la clave en la configuración,
-- se mueve automáticamente a store_secrets y se borra del estado.
CREATE OR REPLACE FUNCTION public.move_gemini_key_to_secrets()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  k TEXT := BTRIM(COALESCE(NEW.state->'settings'->>'geminiApiKey', ''));
BEGIN
  IF k <> '' THEN
    INSERT INTO public.store_secrets (store_id, gemini_api_key, updated_at)
    VALUES (NEW.store_id, k, now())
    ON CONFLICT (store_id) DO UPDATE SET gemini_api_key = EXCLUDED.gemini_api_key, updated_at = now();
    NEW.state := jsonb_set(NEW.state, '{settings,geminiApiKey}', '""'::jsonb);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS move_gemini_key_to_secrets ON public.store_states;
CREATE TRIGGER move_gemini_key_to_secrets
  BEFORE INSERT OR UPDATE ON public.store_states
  FOR EACH ROW EXECUTE FUNCTION public.move_gemini_key_to_secrets();

-- Migrar las claves que ya estaban guardadas (el trigger las mueve al actualizar)
UPDATE public.store_states
SET state = state
WHERE BTRIM(COALESCE(state->'settings'->>'geminiApiKey', '')) <> ''
  AND jsonb_typeof(state->'products') = 'array';


-- ##############################################################################
-- C. RESPALDOS DIARIOS EN LA NUBE (el sistema ya los intenta guardar)
-- ##############################################################################
CREATE TABLE IF NOT EXISTS public.store_backups (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
    backup_date DATE NOT NULL,
    source TEXT NOT NULL DEFAULT 'nightly',
    products_count INTEGER NOT NULL DEFAULT 0,
    sales_count INTEGER NOT NULL DEFAULT 0,
    state JSONB NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    CONSTRAINT store_backups_store_date_unique UNIQUE (store_id, backup_date)
);

CREATE INDEX IF NOT EXISTS idx_store_backups_store_date
    ON public.store_backups (store_id, backup_date DESC);

ALTER TABLE public.store_backups ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Leer backups propios" ON public.store_backups;
CREATE POLICY "Leer backups propios"
    ON public.store_backups FOR SELECT TO authenticated
    USING (
        (store_id = public.get_my_store_id() AND public.get_my_role() IN ('admin', 'superadmin'))
        OR public.get_my_role() = 'saas_admin'
    );

DROP POLICY IF EXISTS "Insertar backups propios" ON public.store_backups;
CREATE POLICY "Insertar backups propios"
    ON public.store_backups FOR INSERT TO authenticated
    WITH CHECK (
        store_id = public.get_my_store_id()
        AND public.get_my_role() IN ('admin', 'superadmin', 'cajero')
    );

DROP POLICY IF EXISTS "Actualizar backups propios" ON public.store_backups;
CREATE POLICY "Actualizar backups propios"
    ON public.store_backups FOR UPDATE TO authenticated
    USING (
        store_id = public.get_my_store_id()
        AND public.get_my_role() IN ('admin', 'superadmin', 'cajero')
    );

-- Los respaldos nunca guardan la clave de IA
-- y solo se conservan los últimos 30 días de cada tienda (cuidar el espacio de la base)
CREATE OR REPLACE FUNCTION public.store_backups_housekeeping()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.state ? 'settings' THEN
    NEW.state := jsonb_set(NEW.state, '{settings,geminiApiKey}', '""'::jsonb);
  END IF;
  DELETE FROM public.store_backups
  WHERE store_id = NEW.store_id
    AND backup_date < (NEW.backup_date - INTERVAL '30 days');
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS store_backups_housekeeping ON public.store_backups;
CREATE TRIGGER store_backups_housekeeping
  BEFORE INSERT OR UPDATE ON public.store_backups
  FOR EACH ROW EXECUTE FUNCTION public.store_backups_housekeeping();


-- ##############################################################################
-- D. REGLAS PARA CAJEROS
--    Un cajero puede vender, anular ventas, facturar y manejar cuenta corriente,
--    pero NO puede: crear/borrar/modificar productos (precio, costo, nombre...),
--    borrar o alterar ventas ya hechas, borrar movimientos de caja, tocar
--    proveedores ni cambiar la configuración. El stock sí cambia (ventas/anulaciones).
-- ##############################################################################
CREATE OR REPLACE FUNCTION public.guard_cashier_changes()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  product_keys TEXT[] := ARRAY['sku','name','category','cost','price','priceWholesale','priceDiscount',
                               'isCombo','components','isFractional','stockMin','stockMinWholesale'];
  sale_keys TEXT[] := ARRAY['id','items','total','subtotal','discount','tax','paymentMethod','customerId','date','stockSource'];
  -- geminiApiKey: versiones viejas del sistema la reenvían; otro trigger la quita del estado
  settings_exempt TEXT[] := ARRAY['storeName','categories','theme','accentColor','geminiApiKey'];
  bad TEXT;
BEGIN
  IF auth.uid() IS NULL OR public.get_my_role() IS DISTINCT FROM 'cajero' THEN
    RETURN NEW;
  END IF;

  -- Configuración: las claves existentes no pueden cambiar
  SELECT k INTO bad
  FROM jsonb_object_keys(COALESCE(OLD.state->'settings', '{}'::jsonb)) AS k
  WHERE NOT (k = ANY(settings_exempt))
    AND (NEW.state->'settings'->k) IS DISTINCT FROM (OLD.state->'settings'->k)
  LIMIT 1;
  IF bad IS NOT NULL THEN
    RAISE EXCEPTION 'BLOQUEADO: los cajeros no pueden modificar la configuración (%).', bad USING ERRCODE = '42501';
  END IF;

  -- Productos: sin altas ni bajas
  SELECT o->>'name' INTO bad
  FROM jsonb_array_elements(COALESCE(OLD.state->'products', '[]'::jsonb)) o
  LEFT JOIN jsonb_array_elements(COALESCE(NEW.state->'products', '[]'::jsonb)) n ON n->>'id' = o->>'id'
  WHERE n IS NULL LIMIT 1;
  IF bad IS NOT NULL THEN
    RAISE EXCEPTION 'BLOQUEADO: los cajeros no pueden eliminar productos ("%").', bad USING ERRCODE = '42501';
  END IF;

  SELECT n->>'name' INTO bad
  FROM jsonb_array_elements(COALESCE(NEW.state->'products', '[]'::jsonb)) n
  LEFT JOIN jsonb_array_elements(COALESCE(OLD.state->'products', '[]'::jsonb)) o ON o->>'id' = n->>'id'
  WHERE o IS NULL LIMIT 1;
  IF bad IS NOT NULL THEN
    RAISE EXCEPTION 'BLOQUEADO: los cajeros no pueden crear productos ("%").', bad USING ERRCODE = '42501';
  END IF;

  -- Productos: precios, costo, nombre, etc. no cambian
  SELECT format('%s de "%s"', k, o->>'name') INTO bad
  FROM jsonb_array_elements(COALESCE(OLD.state->'products', '[]'::jsonb)) o
  JOIN jsonb_array_elements(COALESCE(NEW.state->'products', '[]'::jsonb)) n ON n->>'id' = o->>'id'
  CROSS JOIN unnest(product_keys) AS k
  WHERE o ? k AND (n->k) IS DISTINCT FROM (o->k)
  LIMIT 1;
  IF bad IS NOT NULL THEN
    RAISE EXCEPTION 'BLOQUEADO: los cajeros no pueden modificar %.', bad USING ERRCODE = '42501';
  END IF;

  -- Talles/colores: mismas combinaciones (solo cambia el stock)
  SELECT o->>'name' INTO bad
  FROM jsonb_array_elements(COALESCE(OLD.state->'products', '[]'::jsonb)) o
  JOIN jsonb_array_elements(COALESCE(NEW.state->'products', '[]'::jsonb)) n ON n->>'id' = o->>'id'
  WHERE jsonb_typeof(o->'variants') = 'array'
    AND (
      SELECT COALESCE(jsonb_agg(jsonb_build_object('id', v->'id', 'size', v->'size', 'color', v->'color') ORDER BY v->>'id'), '[]'::jsonb)
      FROM jsonb_array_elements(o->'variants') v
    ) IS DISTINCT FROM (
      SELECT COALESCE(jsonb_agg(jsonb_build_object('id', v->'id', 'size', v->'size', 'color', v->'color') ORDER BY v->>'id'), '[]'::jsonb)
      FROM jsonb_array_elements(CASE WHEN jsonb_typeof(n->'variants') = 'array' THEN n->'variants' ELSE '[]'::jsonb END) v
    )
  LIMIT 1;
  IF bad IS NOT NULL THEN
    RAISE EXCEPTION 'BLOQUEADO: los cajeros no pueden cambiar talles/colores de "%".', bad USING ERRCODE = '42501';
  END IF;

  -- Ventas: no se borran ni se alteran (solo pueden anularse o facturarse)
  SELECT o->>'id' INTO bad
  FROM jsonb_array_elements(COALESCE(OLD.state->'sales', '[]'::jsonb)) o
  LEFT JOIN jsonb_array_elements(COALESCE(NEW.state->'sales', '[]'::jsonb)) n ON n->>'id' = o->>'id'
  WHERE n IS NULL
     OR EXISTS (SELECT 1 FROM unnest(sale_keys) k WHERE o ? k AND (n->k) IS DISTINCT FROM (o->k))
     OR ((n->>'status') IS DISTINCT FROM (o->>'status') AND COALESCE(n->>'status', '') <> 'voided')
  LIMIT 1;
  IF bad IS NOT NULL THEN
    RAISE EXCEPTION 'BLOQUEADO: los cajeros no pueden borrar ni modificar la venta %.', bad USING ERRCODE = '42501';
  END IF;

  -- Movimientos de caja: no se borran
  SELECT o->>'id' INTO bad
  FROM jsonb_array_elements(COALESCE(OLD.state->'cashMovements', '[]'::jsonb)) o
  LEFT JOIN jsonb_array_elements(COALESCE(NEW.state->'cashMovements', '[]'::jsonb)) n ON n->>'id' = o->>'id'
  WHERE n IS NULL LIMIT 1;
  IF bad IS NOT NULL THEN
    RAISE EXCEPTION 'BLOQUEADO: los cajeros no pueden borrar movimientos de caja (%).', bad USING ERRCODE = '42501';
  END IF;

  -- Proveedores: sin cambios
  IF COALESCE(NEW.state->'suppliers', '[]'::jsonb) IS DISTINCT FROM COALESCE(OLD.state->'suppliers', '[]'::jsonb) THEN
    RAISE EXCEPTION 'BLOQUEADO: los cajeros no pueden modificar proveedores.' USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_cashier_changes ON public.store_states;
CREATE TRIGGER guard_cashier_changes
  BEFORE UPDATE ON public.store_states
  FOR EACH ROW EXECUTE FUNCTION public.guard_cashier_changes();
