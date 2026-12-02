-- ==============================================================================
-- PROTECCIÓN EN BASE DE DATOS CONTRA BORRADOS ACCIDENTALES O SCRIPTS DE PRUEBA
-- Ejecutar en el SQL Editor de Supabase para blindar public.store_states.
-- ==============================================================================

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
