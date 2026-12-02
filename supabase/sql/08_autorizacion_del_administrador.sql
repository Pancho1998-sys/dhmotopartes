-- ==============================================================================
-- 08. AUTORIZACIÓN DEL ADMINISTRADOR PARA CAJEROS + CÓDIGO CIFRADO
-- ==============================================================================
-- Requiere haber ejecutado antes el 07_seguridad_y_funciones.sql.
-- Se puede ejecutar más de una vez sin problema.
--
-- Qué hace:
--   A. El código de autorización de cada tienda pasa a guardarse CIFRADO en
--      store_secrets (antes estaba en texto plano dentro de la configuración
--      de la tienda y se podía ver desde el navegador).
--   B. Solo el Administrador SaaS lo cambia, por tienda, desde el Panel SaaS.
--   C. Un cajero puede crear, editar (precios) o eliminar un producto SOLO si el
--      administrador escribe el código en ese momento. El servidor verifica el
--      código y deja un permiso de un solo uso, válido 5 minutos, para ESE producto.
--   D. Registro de cada autorización (quién, qué, cuándo, si el código fue correcto).
--   E. 5 códigos incorrectos seguidos bloquean la autorización 5 minutos.
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

-- ##############################################################################
-- A. CÓDIGO CIFRADO
-- ##############################################################################
ALTER TABLE public.store_secrets ADD COLUMN IF NOT EXISTS inventory_pin_hash TEXT;
ALTER TABLE public.store_secrets ADD COLUMN IF NOT EXISTS pin_updated_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE public.store_secrets ADD COLUMN IF NOT EXISTS pin_failed_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE public.store_secrets ADD COLUMN IF NOT EXISTS pin_locked_until TIMESTAMP WITH TIME ZONE;

-- Permisos de un solo uso que crea la autorización (nadie los lee desde el navegador)
CREATE TABLE IF NOT EXISTS public.store_auth_grants (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
    user_id UUID NOT NULL,
    action TEXT NOT NULL CHECK (action IN ('create', 'edit', 'delete', 'bulk')),
    product_id TEXT,
    expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
    used_at TIMESTAMP WITH TIME ZONE
);
CREATE INDEX IF NOT EXISTS idx_store_auth_grants_lookup
    ON public.store_auth_grants (store_id, user_id, action, product_id);
ALTER TABLE public.store_auth_grants ENABLE ROW LEVEL SECURITY;
-- Sin políticas: solo las funciones del servidor los usan.

-- Registro de autorizaciones
CREATE TABLE IF NOT EXISTS public.store_auth_log (
    id BIGSERIAL PRIMARY KEY,
    store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
    user_id UUID,
    user_label TEXT,
    user_role TEXT,
    action TEXT NOT NULL,
    product_id TEXT,
    product_name TEXT,
    ok BOOLEAN NOT NULL,
    reason TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_store_auth_log_store_date
    ON public.store_auth_log (store_id, created_at DESC);
ALTER TABLE public.store_auth_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Leer registro de autorizaciones" ON public.store_auth_log;
CREATE POLICY "Leer registro de autorizaciones"
    ON public.store_auth_log FOR SELECT TO authenticated
    USING (
        (store_id = public.get_my_store_id() AND public.get_my_role() IN ('admin', 'superadmin'))
        OR public.get_my_role() = 'saas_admin'
    );
-- Sin políticas de escritura: solo lo escribe la función de autorización.

-- Migración: los códigos que ya existían se cifran.
-- Tiendas con "Exigir código" activado y sin código propio conservan el 1234 de antes.
INSERT INTO public.store_secrets (store_id, inventory_pin_hash, pin_updated_at)
SELECT ss.store_id,
       extensions.crypt(
         COALESCE(NULLIF(BTRIM(ss.state->'settings'->>'inventoryAuthPin'), ''), '1234'),
         extensions.gen_salt('bf')),
       now()
FROM public.store_states ss
LEFT JOIN public.stores st ON st.id = ss.store_id
WHERE NULLIF(BTRIM(ss.state->'settings'->>'inventoryAuthPin'), '') IS NOT NULL
   OR COALESCE((st.features->>'inventoryPin')::boolean, false)
ON CONFLICT (store_id) DO UPDATE
  SET inventory_pin_hash = COALESCE(public.store_secrets.inventory_pin_hash, EXCLUDED.inventory_pin_hash),
      pin_updated_at = COALESCE(public.store_secrets.pin_updated_at, EXCLUDED.pin_updated_at);

-- El código nunca más queda en la configuración visible de la tienda
-- (si una versión vieja del sistema lo reenvía, se descarta).
CREATE OR REPLACE FUNCTION public.strip_inventory_pin_from_state()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF jsonb_typeof(NEW.state->'settings') = 'object' AND (NEW.state->'settings') ? 'inventoryAuthPin' THEN
    NEW.state := NEW.state #- '{settings,inventoryAuthPin}';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS strip_inventory_pin_from_state ON public.store_states;
CREATE TRIGGER strip_inventory_pin_from_state
  BEFORE INSERT OR UPDATE ON public.store_states
  FOR EACH ROW EXECUTE FUNCTION public.strip_inventory_pin_from_state();

UPDATE public.store_states
SET state = state
WHERE jsonb_typeof(state->'settings') = 'object'
  AND (state->'settings') ? 'inventoryAuthPin'
  AND jsonb_typeof(state->'products') = 'array';


-- ##############################################################################
-- B. CAMBIAR EL CÓDIGO (solo Administrador SaaS, por tienda)
-- ##############################################################################
DROP FUNCTION IF EXISTS public.saas_set_store_inventory_pin(uuid, text);
CREATE FUNCTION public.saas_set_store_inventory_pin(target_store_id uuid, new_pin text)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  p TEXT := BTRIM(COALESCE(new_pin, ''));
BEGIN
  IF public.get_my_role() IS DISTINCT FROM 'saas_admin' THEN
    RAISE EXCEPTION 'Acceso denegado: solo el Administrador SaaS puede cambiar el código de autorización.'
      USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.stores WHERE id = target_store_id) THEN
    RAISE EXCEPTION 'La empresa no existe.';
  END IF;
  IF p <> '' AND (length(p) < 4 OR length(p) > 30) THEN
    RAISE EXCEPTION 'El código debe tener entre 4 y 30 caracteres.';
  END IF;

  INSERT INTO public.store_secrets (store_id, inventory_pin_hash, pin_updated_at, pin_failed_count, pin_locked_until, updated_at)
  VALUES (target_store_id,
          CASE WHEN p = '' THEN NULL ELSE extensions.crypt(p, extensions.gen_salt('bf')) END,
          now(), 0, NULL, now())
  ON CONFLICT (store_id) DO UPDATE
    SET inventory_pin_hash = EXCLUDED.inventory_pin_hash,
        pin_updated_at = now(),
        pin_failed_count = 0,
        pin_locked_until = NULL,
        updated_at = now();

  -- Los permisos pendientes hechos con el código anterior dejan de valer
  UPDATE public.store_auth_grants SET used_at = now()
  WHERE store_id = target_store_id AND used_at IS NULL;

  INSERT INTO public.store_auth_log (store_id, user_id, user_label, user_role, action, ok, reason)
  VALUES (target_store_id, auth.uid(), 'Administrador SaaS', 'saas_admin', 'pin_change', true,
          CASE WHEN p = '' THEN 'Código eliminado' ELSE 'Código cambiado' END);

  RETURN p <> '';
END;
$$;

REVOKE ALL ON FUNCTION public.saas_set_store_inventory_pin(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.saas_set_store_inventory_pin(uuid, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.saas_set_store_inventory_pin(uuid, text) TO authenticated;

-- Estado del código de cada tienda para el Panel SaaS (nunca devuelve el código)
CREATE OR REPLACE FUNCTION public.saas_get_store_pin_status()
RETURNS TABLE (store_id UUID, has_pin BOOLEAN, pin_updated_at TIMESTAMP WITH TIME ZONE, locked_until TIMESTAMP WITH TIME ZONE)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF public.get_my_role() IS DISTINCT FROM 'saas_admin' THEN
    RAISE EXCEPTION 'Acceso denegado.' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT s.store_id, s.inventory_pin_hash IS NOT NULL, s.pin_updated_at,
           CASE WHEN s.pin_locked_until > now() THEN s.pin_locked_until END
    FROM public.store_secrets s;
END;
$$;

REVOKE ALL ON FUNCTION public.saas_get_store_pin_status() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.saas_get_store_pin_status() FROM anon;
GRANT EXECUTE ON FUNCTION public.saas_get_store_pin_status() TO authenticated;


-- ##############################################################################
-- C/E. PEDIR AUTORIZACIÓN (verifica el código en el servidor)
--      Devuelve {ok:true} o {ok:false, error:'INCORRECTO'|'BLOQUEADO'|'SIN_CODIGO', ...}
-- ##############################################################################
CREATE OR REPLACE FUNCTION public.request_inventory_authorization(
  pin TEXT, action TEXT, product_id TEXT DEFAULT NULL, product_name TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  uid UUID := auth.uid();
  my_store UUID := public.get_my_store_id();
  my_role TEXT := public.get_my_role();
  sec public.store_secrets%ROWTYPE;
  who TEXT;
  fails INTEGER;
  max_fails CONSTANT INTEGER := 5;
BEGIN
  IF uid IS NULL OR my_store IS NULL OR my_role IS NULL OR my_role NOT IN ('cajero', 'admin', 'superadmin') THEN
    RAISE EXCEPTION 'No autorizado.' USING ERRCODE = '42501';
  END IF;
  IF action IS NULL OR action NOT IN ('create', 'edit', 'delete', 'bulk') THEN
    RAISE EXCEPTION 'Acción inválida.';
  END IF;

  SELECT COALESCE(NULLIF(BTRIM(COALESCE(up.first_name, '') || ' ' || COALESCE(up.last_name, '')), ''), u.email, uid::text)
    INTO who
  FROM auth.users u LEFT JOIN public.user_profiles up ON up.id = u.id
  WHERE u.id = uid;

  -- Limpieza de registros viejos de esta tienda
  DELETE FROM public.store_auth_grants WHERE store_id = my_store AND expires_at < now() - interval '1 day';
  DELETE FROM public.store_auth_log WHERE store_id = my_store AND created_at < now() - interval '365 days';

  SELECT * INTO sec FROM public.store_secrets WHERE store_secrets.store_id = my_store FOR UPDATE;

  IF NOT FOUND OR sec.inventory_pin_hash IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'SIN_CODIGO');
  END IF;

  IF sec.pin_locked_until IS NOT NULL AND sec.pin_locked_until > now() THEN
    RETURN jsonb_build_object('ok', false, 'error', 'BLOQUEADO',
      'seconds', CEIL(EXTRACT(EPOCH FROM (sec.pin_locked_until - now())))::int);
  END IF;

  IF extensions.crypt(COALESCE(pin, ''), sec.inventory_pin_hash) <> sec.inventory_pin_hash THEN
    fails := COALESCE(sec.pin_failed_count, 0) + 1;
    IF fails >= max_fails THEN
      UPDATE public.store_secrets SET pin_failed_count = 0, pin_locked_until = now() + interval '5 minutes'
      WHERE store_secrets.store_id = my_store;
    ELSE
      UPDATE public.store_secrets SET pin_failed_count = fails WHERE store_secrets.store_id = my_store;
    END IF;
    INSERT INTO public.store_auth_log (store_id, user_id, user_label, user_role, action, product_id, product_name, ok, reason)
    VALUES (my_store, uid, who, my_role, action, product_id, LEFT(product_name, 200), false,
            CASE WHEN fails >= max_fails THEN 'Código incorrecto (bloqueado 5 minutos)' ELSE 'Código incorrecto' END);
    IF fails >= max_fails THEN
      RETURN jsonb_build_object('ok', false, 'error', 'BLOQUEADO', 'seconds', 300);
    END IF;
    RETURN jsonb_build_object('ok', false, 'error', 'INCORRECTO', 'remaining', max_fails - fails);
  END IF;

  UPDATE public.store_secrets SET pin_failed_count = 0, pin_locked_until = NULL WHERE store_secrets.store_id = my_store;

  INSERT INTO public.store_auth_grants (store_id, user_id, action, product_id, expires_at)
  VALUES (my_store, uid, action, product_id, now() + interval '5 minutes');

  INSERT INTO public.store_auth_log (store_id, user_id, user_label, user_role, action, product_id, product_name, ok, reason)
  VALUES (my_store, uid, who, my_role, action, product_id, LEFT(product_name, 200), true, 'Autorizado');

  RETURN jsonb_build_object('ok', true);
END;
$$;

REVOKE ALL ON FUNCTION public.request_inventory_authorization(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.request_inventory_authorization(TEXT, TEXT, TEXT, TEXT) FROM anon;
GRANT EXECUTE ON FUNCTION public.request_inventory_authorization(TEXT, TEXT, TEXT, TEXT) TO authenticated;


-- ##############################################################################
-- Reglas para cajeros (reemplaza la del 07): los cambios de productos pasan
-- solo si hay un permiso vigente del administrador para ESE producto.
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
  -- geminiApiKey / inventoryAuthPin: versiones viejas los reenvían; otros triggers los quitan del estado
  settings_exempt TEXT[] := ARRAY['storeName','categories','theme','accentColor','geminiApiKey','inventoryAuthPin'];
  action_label JSONB := '{"create":"crear","edit":"modificar","delete":"eliminar"}'::jsonb;
  bad TEXT;
  r RECORD;
  grant_id UUID;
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

  -- Productos: cada alta, baja o cambio de precio/datos necesita un permiso del administrador
  FOR r IN
    SELECT 'delete' AS act, o->>'id' AS pid, o->>'name' AS pname
    FROM jsonb_array_elements(COALESCE(OLD.state->'products', '[]'::jsonb)) o
    LEFT JOIN jsonb_array_elements(COALESCE(NEW.state->'products', '[]'::jsonb)) n ON n->>'id' = o->>'id'
    WHERE n IS NULL
    UNION ALL
    SELECT 'create', n->>'id', n->>'name'
    FROM jsonb_array_elements(COALESCE(NEW.state->'products', '[]'::jsonb)) n
    LEFT JOIN jsonb_array_elements(COALESCE(OLD.state->'products', '[]'::jsonb)) o ON o->>'id' = n->>'id'
    WHERE o IS NULL
    UNION ALL
    SELECT 'edit', o->>'id', o->>'name'
    FROM jsonb_array_elements(COALESCE(OLD.state->'products', '[]'::jsonb)) o
    JOIN jsonb_array_elements(COALESCE(NEW.state->'products', '[]'::jsonb)) n ON n->>'id' = o->>'id'
    WHERE EXISTS (SELECT 1 FROM unnest(product_keys) AS k WHERE o ? k AND (n->k) IS DISTINCT FROM (o->k))
       OR (
         jsonb_typeof(o->'variants') = 'array'
         AND (
           SELECT COALESCE(jsonb_agg(jsonb_build_object('id', v->'id', 'size', v->'size', 'color', v->'color') ORDER BY v->>'id'), '[]'::jsonb)
           FROM jsonb_array_elements(o->'variants') v
         ) IS DISTINCT FROM (
           SELECT COALESCE(jsonb_agg(jsonb_build_object('id', v->'id', 'size', v->'size', 'color', v->'color') ORDER BY v->>'id'), '[]'::jsonb)
           FROM jsonb_array_elements(CASE WHEN jsonb_typeof(n->'variants') = 'array' THEN n->'variants' ELSE '[]'::jsonb END) v
         )
       )
  LOOP
    SELECT g.id INTO grant_id
    FROM public.store_auth_grants g
    WHERE g.store_id = NEW.store_id
      AND g.user_id = auth.uid()
      AND g.action = r.act
      AND g.product_id = r.pid
      AND g.used_at IS NULL
      AND g.expires_at > now()
    ORDER BY g.expires_at
    LIMIT 1
    FOR UPDATE;

    IF grant_id IS NULL THEN
      RAISE EXCEPTION 'BLOQUEADO: para % "%" hace falta la autorización del administrador.',
        action_label->>r.act, COALESCE(r.pname, r.pid) USING ERRCODE = '42501';
    END IF;
    UPDATE public.store_auth_grants SET used_at = now() WHERE id = grant_id;
  END LOOP;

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

-- Listo. Verificación rápida:
--   SELECT store_id, inventory_pin_hash IS NOT NULL AS tiene_codigo FROM public.store_secrets;
--   SELECT count(*) FROM public.store_states WHERE (state->'settings') ? 'inventoryAuthPin';  -- debe dar 0
