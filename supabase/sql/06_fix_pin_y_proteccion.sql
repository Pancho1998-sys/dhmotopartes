-- ==============================================================================
-- CORRECCIONES: PIN DE INVENTARIO + COMPATIBILIDAD DE PROTECCIONES
-- Ejecutar UNA vez en el SQL Editor de Supabase (se puede volver a ejecutar).
-- NO ejecutar supabase_saas_migration.sql completo: empieza borrando tablas.
--
-- 1. saas_set_store_inventory_pin (PIN de inventario desde el Panel SaaS):
--    - La versión original usaba "get_my_role() <> 'saas_admin'". Para un
--      visitante sin sesión el rango es NULL, la comparación da NULL y el
--      control NO se ejecutaba: cualquiera podía cambiar el PIN de cualquier
--      tienda. Ahora se usa IS DISTINCT FROM y se quita el permiso a 'anon'.
--
-- 2. protect_store_states_from_wipe (trigger anti-borrado):
--    - Su regla "de 20 o más productos a 5 o menos" bloqueaba también la
--      Limpieza Total que ejecuta el Administrador SaaS (saas_reset_store).
--      Ahora esa regla no se aplica cuando quien guarda es saas_admin.
--      Las demás reglas (array de productos válido, datos de prueba) siguen igual.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. PIN de inventario (solo saas_admin)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.saas_set_store_inventory_pin(target_store_id uuid, new_pin text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  current_state jsonb;
  next_version int;
BEGIN
  IF public.get_my_role() IS DISTINCT FROM 'saas_admin' THEN
    RAISE EXCEPTION 'Acceso denegado: solo saas_admin puede configurar el PIN de inventario.'
      USING ERRCODE = '42501';
  END IF;

  SELECT state INTO current_state
  FROM public.store_states
  WHERE store_id = target_store_id
  FOR UPDATE;

  IF current_state IS NULL THEN
    current_state := jsonb_build_object(
      'version', 1,
      'products', '[]'::jsonb,
      'settings', jsonb_build_object('inventoryAuthPin', COALESCE(BTRIM(new_pin), ''))
    );
    INSERT INTO public.store_states (store_id, state, updated_at)
    VALUES (target_store_id, current_state, now())
    ON CONFLICT (store_id) DO UPDATE
      SET state = EXCLUDED.state,
          updated_at = now();
  ELSE
    next_version := COALESCE((current_state->>'version')::int, 0) + 1;
    current_state := jsonb_set(
      jsonb_set(current_state, '{settings,inventoryAuthPin}', to_jsonb(COALESCE(BTRIM(new_pin), '')), true),
      '{version}',
      to_jsonb(next_version),
      true
    );
    UPDATE public.store_states
    SET state = current_state,
        updated_at = now()
    WHERE store_id = target_store_id;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.saas_set_store_inventory_pin(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.saas_set_store_inventory_pin(uuid, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.saas_set_store_inventory_pin(uuid, text) TO authenticated;

-- ------------------------------------------------------------------------------
-- 2. Trigger anti-borrado compatible con la Limpieza Total de saas_admin
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.protect_store_states_from_wipe()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    old_products_count INTEGER := 0;
    new_products_count INTEGER := 0;
    first_prod_id TEXT := '';
BEGIN
    -- Contar productos anteriores si existen
    IF OLD.state IS NOT NULL AND jsonb_typeof(OLD.state->'products') = 'array' THEN
        old_products_count := jsonb_array_length(OLD.state->'products');
    END IF;

    -- 1. Bloquear payloads inválidos sin array 'products' (ej: test_json_eq.py {"data":"test2"})
    IF NEW.state IS NULL OR jsonb_typeof(NEW.state->'products') IS DISTINCT FROM 'array' THEN
        RAISE EXCEPTION 'BLOQUEADO: state.products debe ser un array válido.';
    END IF;

    new_products_count := jsonb_array_length(NEW.state->'products');

    -- 2. Bloquear explícitamente el producto de prueba de stress_test.py
    IF new_products_count > 0 THEN
        first_prod_id := COALESCE(NEW.state->'products'->0->>'id', '');
        IF first_prod_id = 'prod-test-1' THEN
            RAISE EXCEPTION 'BLOQUEADO: No se permiten datos de prueba (prod-test-1) en store_states.';
        END IF;
    END IF;

    -- 3. Bloquear borrados masivos repentinos (ej: pasar de >= 20 productos a <= 5),
    --    salvo autorización explícita o que lo haga el Administrador SaaS (Limpieza Total).
    IF old_products_count >= 20 AND new_products_count <= 5
       AND COALESCE(NEW.state->>'_allowDestructiveReset', 'false') <> 'true'
       AND public.get_my_role() IS DISTINCT FROM 'saas_admin' THEN
        RAISE EXCEPTION 'BLOQUEADO: Intento de reducir productos de % a % sin autorización explícita.', old_products_count, new_products_count;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_store_states_wipe ON public.store_states;
CREATE TRIGGER trg_protect_store_states_wipe
    BEFORE UPDATE ON public.store_states
    FOR EACH ROW
    EXECUTE FUNCTION public.protect_store_states_from_wipe();
