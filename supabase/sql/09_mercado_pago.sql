-- ==============================================================================
-- 09. MERCADO PAGO: cobro con QR en la caja
-- ------------------------------------------------------------------------------
--  A. store_mp_accounts: la cuenta de Mercado Pago de cada tienda.
--     La clave de acceso (access token) vive SOLO acá y nadie la puede leer
--     desde el navegador: solo las Edge Functions "mercadopago" y
--     "mercadopago-webhook" (con la service role).
--  B. mp_orders: cada QR generado en la caja y su estado (creado, pagado,
--     vencido, cancelado, devuelto). Los usuarios de la tienda pueden LEERLOS
--     (para ver si el cliente ya pagó); solo el servidor los escribe.
--
--  Se puede ejecutar más de una vez sin romper nada. Requiere 07_.
-- ==============================================================================

-- A. Cuenta de Mercado Pago de cada tienda (solo servidor)
CREATE TABLE IF NOT EXISTS public.store_mp_accounts (
    store_id UUID PRIMARY KEY REFERENCES public.stores(id) ON DELETE CASCADE,
    access_token TEXT NOT NULL,
    mp_user_id BIGINT NOT NULL,
    mp_nickname TEXT,
    mp_store_id TEXT,
    external_store_id TEXT,
    external_pos_id TEXT,
    connected_by UUID,
    connected_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);
ALTER TABLE public.store_mp_accounts ENABLE ROW LEVEL SECURITY;
-- Sin políticas: ni anon ni authenticated pueden leer ni escribir directamente.
REVOKE ALL ON public.store_mp_accounts FROM anon, authenticated;

-- B. Cobros con QR
CREATE TABLE IF NOT EXISTS public.mp_orders (
    order_id TEXT PRIMARY KEY,                 -- id de la orden en Mercado Pago (ORD...)
    store_id UUID NOT NULL REFERENCES public.stores(id) ON DELETE CASCADE,
    external_reference TEXT NOT NULL UNIQUE,
    amount NUMERIC(14, 2) NOT NULL,
    status TEXT NOT NULL DEFAULT 'created',    -- created | processed | expired | canceled | refunded | failed
    status_detail TEXT,
    payment_id TEXT,                           -- id del pago dentro de la orden
    payment_method TEXT,                       -- medio con el que pagó el cliente (si MP lo informa)
    sale_id TEXT,                              -- venta del sistema a la que quedó asignado
    refunded_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
    created_by UUID,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);
CREATE INDEX IF NOT EXISTS mp_orders_store_created_idx ON public.mp_orders (store_id, created_at DESC);
ALTER TABLE public.mp_orders ENABLE ROW LEVEL SECURITY;
REVOKE INSERT, UPDATE, DELETE ON public.mp_orders FROM anon, authenticated;
GRANT SELECT ON public.mp_orders TO authenticated;

DROP POLICY IF EXISTS "Leer cobros QR de mi tienda" ON public.mp_orders;
CREATE POLICY "Leer cobros QR de mi tienda" ON public.mp_orders
    FOR SELECT TO authenticated
    USING (
        store_id = public.get_my_store_id()
        OR public.get_my_role() = 'saas_admin'
    );
