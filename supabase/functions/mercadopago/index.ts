// supabase/functions/mercadopago/index.ts
//
// Cobro con QR de Mercado Pago en la caja, SIN exponer la clave de la cuenta.
// La clave (access token) de cada tienda vive en public.store_mp_accounts y
// nadie la puede leer desde el navegador. El sistema llama a esta función con
// { action, ... }:
//
//   status      -> ¿la tienda tiene Mercado Pago conectado? (cualquier usuario de la tienda)
//   connect     -> valida la clave con Mercado Pago, crea la sucursal y la caja
//                  para cobrar con QR y la guarda (admin / superadmin / saas_admin)
//   disconnect  -> borra la clave de la tienda (admin / superadmin / saas_admin)
//
// El Administrador SaaS puede operar sobre cualquier tienda mandando store_id.
//
// Publicar:  supabase functions deploy mercadopago
// (o desde el panel: Edge Functions -> Deploy a new function -> nombre "mercadopago" -> pegar este archivo)

import { createClient } from "npm:@supabase/supabase-js@2";

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);

const MP_API = "https://api.mercadopago.com";

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}

// ---------------------------------------------------------------------------
// Llamadas a la API de Mercado Pago
// ---------------------------------------------------------------------------
interface MpResult {
  ok: boolean;
  status: number;
  data: any;
}

async function mp(token: string, method: string, path: string, body?: unknown, idempotent = false): Promise<MpResult> {
  const headers: Record<string, string> = {
    "Authorization": `Bearer ${token}`,
    "Content-Type": "application/json",
  };
  if (idempotent) headers["X-Idempotency-Key"] = crypto.randomUUID();
  try {
    const resp = await fetch(`${MP_API}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(20000),
    });
    const text = await resp.text();
    let data: any = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = { message: text.slice(0, 300) }; }
    return { ok: resp.ok, status: resp.status, data };
  } catch (e) {
    return { ok: false, status: 0, data: { message: `No se pudo conectar con Mercado Pago (${String(e)})` } };
  }
}

// Mensaje legible de un error de Mercado Pago
function mpError(r: MpResult, fallback: string): string {
  const d = r.data || {};
  const first = Array.isArray(d.errors) && d.errors.length ? d.errors[0] : null;
  const msg = (first && (first.message || first.code)) || d.message || d.error || "";
  if (r.status === 401) return "Mercado Pago rechazó la clave de acceso (credencial inválida o vencida).";
  return msg ? `${fallback}: ${msg}` : `${fallback} (HTTP ${r.status}).`;
}

// ---------------------------------------------------------------------------
// Usuario y tienda
// ---------------------------------------------------------------------------
interface Caller {
  userId: string;
  role: string;
  storeId: string;
}

async function getCaller(req: Request, requestedStoreId?: string): Promise<Caller | Response> {
  const jwt = (req.headers.get("Authorization") ?? "").replace("Bearer ", "");
  const { data: userData, error: uErr } = await supabase.auth.getUser(jwt);
  if (uErr || !userData?.user) return json(401, { ok: false, error: "No autorizado" });

  const { data: profile } = await supabase
    .from("user_profiles")
    .select("store_id, role")
    .eq("id", userData.user.id)
    .single();
  if (!profile?.role) return json(403, { ok: false, error: "Usuario sin perfil" });

  // El Administrador SaaS elige la tienda; el resto opera sobre la suya
  const storeId = profile.role === "saas_admin" ? (requestedStoreId || profile.store_id) : profile.store_id;
  if (!storeId) return json(400, { ok: false, error: "Falta la tienda" });
  return { userId: userData.user.id, role: profile.role, storeId };
}

const ADMIN_ROLES = ["admin", "superadmin", "saas_admin"];

async function getAccount(storeId: string) {
  const { data } = await supabase
    .from("store_mp_accounts")
    .select("*")
    .eq("store_id", storeId)
    .maybeSingle();
  return data;
}

// Identificadores para Mercado Pago: solo letras y números (la caja admite hasta 40)
function externalIds(storeId: string) {
  const base = "DHM" + storeId.replace(/[^a-zA-Z0-9]/g, "").slice(0, 32).toUpperCase();
  return { externalStoreId: base, externalPosId: `${base}CAJA1`.slice(0, 40) };
}

// ---------------------------------------------------------------------------
// Acciones
// ---------------------------------------------------------------------------
async function actionStatus(caller: Caller): Promise<Response> {
  const acc = await getAccount(caller.storeId);
  if (!acc) return json(200, { ok: true, connected: false });
  return json(200, {
    ok: true,
    connected: true,
    nickname: acc.mp_nickname,
    mp_user_id: acc.mp_user_id,
    external_pos_id: acc.external_pos_id,
    connected_at: acc.connected_at,
  });
}

interface ConnectBody {
  access_token?: string;
  store_name?: string;
  address?: {
    street_name?: string;
    street_number?: string;
    city_name?: string;
    state_name?: string;
    latitude?: number | string;
    longitude?: number | string;
  };
}

async function actionConnect(caller: Caller, body: ConnectBody): Promise<Response> {
  if (!ADMIN_ROLES.includes(caller.role)) {
    return json(403, { ok: false, error: "Solo el administrador puede conectar Mercado Pago." });
  }
  const token = String(body.access_token ?? "").trim();
  if (!/^[A-Za-z0-9_\-]{20,300}$/.test(token)) {
    return json(422, { ok: false, error: "La clave de acceso no tiene un formato válido. Copiá el Access Token de producción (empieza con APP_USR-)." });
  }
  const a = body.address ?? {};
  const required = ["street_name", "street_number", "city_name", "state_name"] as const;
  for (const k of required) {
    if (!String(a[k] ?? "").trim()) {
      return json(422, { ok: false, error: "Completá la dirección del local (calle, número, ciudad y provincia): Mercado Pago la pide para crear la caja." });
    }
  }

  // 1) La clave es válida y es de una cuenta de Argentina
  const me = await mp(token, "GET", "/users/me");
  if (!me.ok || !me.data?.id) return json(422, { ok: false, error: mpError(me, "No se pudo validar la clave") });
  if (me.data.site_id && me.data.site_id !== "MLA") {
    return json(422, { ok: false, error: "La cuenta de Mercado Pago no es de Argentina." });
  }
  const userId = me.data.id;
  const { externalStoreId, externalPosId } = externalIds(caller.storeId);
  const storeName = String(body.store_name ?? "").trim().slice(0, 60) || "Local";

  // 2) Sucursal en Mercado Pago (se reutiliza si ya existe)
  let mpStoreId: string | null = null;
  const found = await mp(token, "GET", `/users/${userId}/stores/search?external_id=${externalStoreId}`);
  const existing = found.ok && Array.isArray(found.data?.results) ? found.data.results[0] : null;
  if (existing?.id) {
    mpStoreId = String(existing.id);
  } else {
    const location: Record<string, unknown> = {
      street_name: String(a.street_name).trim(),
      street_number: String(a.street_number).trim(),
      city_name: String(a.city_name).trim(),
      state_name: String(a.state_name).trim(),
      reference: storeName,
    };
    const lat = Number(a.latitude), lng = Number(a.longitude);
    if (Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0)) {
      location.latitude = lat;
      location.longitude = lng;
    }
    const created = await mp(token, "POST", `/users/${userId}/stores`, {
      name: storeName,
      external_id: externalStoreId,
      location,
    });
    if (!created.ok || !created.data?.id) {
      return json(422, { ok: false, error: mpError(created, "Mercado Pago no pudo crear la sucursal") });
    }
    mpStoreId = String(created.data.id);
  }

  // 3) Caja para cobrar con QR (si ya existe con ese identificador, se usa esa)
  const posBody = {
    name: "Caja 1",
    store_id: mpStoreId,
    external_store_id: externalStoreId,
    external_id: externalPosId,
    fixed_amount: true,
  };
  let pos = await mp(token, "POST", "/pos", posBody);
  const yaExiste = pos.status === 409 || /already|exist/i.test(JSON.stringify(pos.data || {}));
  if (!pos.ok && !yaExiste) {
    // Versión nueva de la API de cajas
    pos = await mp(token, "POST", "/v2/pos", {
      name: "Caja 1",
      store_id: mpStoreId,
      external_store_id: externalStoreId,
      external_id: externalPosId,
      config: { qr: { operating_mode: "pdv" } },
    }, true);
    const yaExiste2 = pos.status === 409 || /already|exist/i.test(JSON.stringify(pos.data || {}));
    if (!pos.ok && !yaExiste2) {
      return json(422, { ok: false, error: mpError(pos, "Mercado Pago no pudo crear la caja") });
    }
  }

  // 4) Guardar (la clave queda solo en el servidor)
  const { error } = await supabase.from("store_mp_accounts").upsert({
    store_id: caller.storeId,
    access_token: token,
    mp_user_id: userId,
    mp_nickname: me.data.nickname ?? null,
    mp_store_id: mpStoreId,
    external_store_id: externalStoreId,
    external_pos_id: externalPosId,
    connected_by: caller.userId,
    updated_at: new Date().toISOString(),
  });
  if (error) return json(500, { ok: false, error: "No se pudo guardar la conexión: " + error.message });

  return json(200, {
    ok: true,
    connected: true,
    nickname: me.data.nickname ?? null,
    mp_user_id: userId,
    external_pos_id: externalPosId,
  });
}

async function actionDisconnect(caller: Caller): Promise<Response> {
  if (!ADMIN_ROLES.includes(caller.role)) {
    return json(403, { ok: false, error: "Solo el administrador puede desconectar Mercado Pago." });
  }
  const { error } = await supabase.from("store_mp_accounts").delete().eq("store_id", caller.storeId);
  if (error) return json(500, { ok: false, error: error.message });
  return json(200, { ok: true, connected: false });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json(405, { ok: false, error: "Método no permitido" });
  try {
    const body = await req.json().catch(() => ({}));
    const caller = await getCaller(req, typeof body.store_id === "string" ? body.store_id : undefined);
    if (caller instanceof Response) return caller;

    switch (body.action) {
      case "status": return await actionStatus(caller);
      case "connect": return await actionConnect(caller, body);
      case "disconnect": return await actionDisconnect(caller);
      default: return json(400, { ok: false, error: "Acción desconocida" });
    }
  } catch (e) {
    return json(500, { ok: false, error: String(e) });
  }
});
