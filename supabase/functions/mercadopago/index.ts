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
//   create_order  -> genera el QR con el monto exacto (cualquier usuario de la tienda)
//   order_status  -> consulta en Mercado Pago si el cliente ya pagó
//   cancel_order  -> cancela un QR sin pagar (si ya estaba pagado, lo informa)
//   link_sale     -> anota a qué venta del sistema corresponde el cobro
//   reconcile     -> actualiza cobros que quedaron esperando y devuelve los
//                    cobros PAGADOS que no quedaron asignados a ninguna venta
//   resolve_order -> el administrador marca un cobro sin venta como revisado
//   refund_order  -> devuelve el dinero de un cobro (total). Cualquier usuario
//                    puede devolver el cobro de una venta que anula; los cobros
//                    sin venta, solo el administrador.
//
// El estado de un cobro SIEMPRE se consulta a Mercado Pago con la clave de la
// tienda: el navegador nunca puede marcar un cobro como pagado.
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

// ---------------------------------------------------------------------------
// Cobros con QR
// ---------------------------------------------------------------------------
const MAX_AMOUNT = 100_000_000;
const QR_MINUTES = 10;

async function requireAccount(caller: Caller) {
  const acc = await getAccount(caller.storeId);
  if (!acc) return { acc: null, res: json(412, { ok: false, error: "SIN_CUENTA", message: "La tienda no tiene Mercado Pago conectado." }) };
  return { acc, res: null };
}

async function getOrderRow(caller: Caller, orderId: unknown) {
  if (typeof orderId !== "string" || !/^[A-Za-z0-9_\-]{4,80}$/.test(orderId)) return null;
  const { data } = await supabase
    .from("mp_orders")
    .select("*")
    .eq("order_id", orderId)
    .eq("store_id", caller.storeId)
    .maybeSingle();
  return data;
}

// Resumen de una orden de Mercado Pago, en lo que el sistema necesita
function resumirOrden(o: any) {
  const pay = Array.isArray(o?.transactions?.payments) ? o.transactions.payments[0] : null;
  const refunds = Array.isArray(o?.transactions?.refunds) ? o.transactions.refunds : [];
  const refunded = refunds
    .filter((r: any) => !r.status || r.status === "processed")
    .reduce((s: number, r: any) => s + (Number(r.amount) || 0), 0);
  const pm = pay?.payment_method;
  return {
    status: String(o?.status ?? "unknown"),
    status_detail: o?.status_detail ? String(o.status_detail) : null,
    payment_id: pay?.id ? String(pay.id) : null,
    payment_method: pm ? String(pm.id || pm.type || "") || null : null,
    refunded_amount: Math.round(refunded * 100) / 100,
  };
}

async function guardarResumen(orderId: string, r: ReturnType<typeof resumirOrden>) {
  await supabase.from("mp_orders").update({
    status: r.status,
    status_detail: r.status_detail,
    payment_id: r.payment_id,
    payment_method: r.payment_method,
    refunded_amount: r.refunded_amount,
    updated_at: new Date().toISOString(),
  }).eq("order_id", orderId);
}

function respuestaOrden(row: any, r: ReturnType<typeof resumirOrden>) {
  return {
    ok: true,
    order_id: row.order_id,
    amount: Number(row.amount),
    status: r.status,
    status_detail: r.status_detail,
    paid: r.status === "processed" || r.status === "refunded",
    payment_id: r.payment_id,
    payment_method: r.payment_method,
    refunded_amount: r.refunded_amount,
    sale_id: row.sale_id ?? null,
  };
}

async function actionCreateOrder(caller: Caller, body: { amount?: unknown; description?: unknown }): Promise<Response> {
  const { acc, res } = await requireAccount(caller);
  if (!acc) return res!;
  const amount = Math.round(Number(body.amount) * 100) / 100;
  if (!Number.isFinite(amount) || amount <= 0 || amount > MAX_AMOUNT) {
    return json(422, { ok: false, error: "Monto inválido para cobrar con QR." });
  }
  const description = String(body.description ?? "Compra").replace(/[^\p{L}\p{N} .,#\-]/gu, "").trim().slice(0, 150) || "Compra";
  const rand = crypto.randomUUID().replace(/-/g, "").slice(0, 8);
  const externalReference = `DHM-${caller.storeId.replace(/-/g, "").slice(0, 12)}-${Date.now()}-${rand}`;
  const total = amount.toFixed(2);

  const created = await mp(acc.access_token, "POST", "/v1/orders", {
    type: "qr",
    external_reference: externalReference,
    description,
    total_amount: total,
    expiration_time: `PT${QR_MINUTES}M`,
    config: { qr: { external_pos_id: acc.external_pos_id, mode: "dynamic" } },
    transactions: { payments: [{ amount: total }] },
  }, true);
  const qrData = created.data?.type_response?.qr_data;
  if (!created.ok || !created.data?.id || !qrData) {
    return json(422, { ok: false, error: mpError(created, "Mercado Pago no pudo generar el QR") });
  }
  const orderId = String(created.data.id);
  const { error } = await supabase.from("mp_orders").insert({
    order_id: orderId,
    store_id: caller.storeId,
    external_reference: externalReference,
    amount,
    status: String(created.data.status ?? "created"),
    status_detail: created.data.status_detail ?? null,
    created_by: caller.userId,
  });
  if (error) {
    // Sin registro no se puede verificar el pago: se cancela el QR recién creado
    await mp(acc.access_token, "POST", `/v1/orders/${orderId}/cancel`, undefined, true);
    return json(500, { ok: false, error: "No se pudo registrar el cobro: " + error.message });
  }
  return json(200, {
    ok: true,
    order_id: orderId,
    qr_data: qrData,
    amount,
    expires_in: QR_MINUTES * 60,
    status: String(created.data.status ?? "created"),
  });
}

async function actionOrderStatus(caller: Caller, body: { order_id?: unknown }): Promise<Response> {
  const row = await getOrderRow(caller, body.order_id);
  if (!row) return json(404, { ok: false, error: "Cobro no encontrado." });
  const { acc, res } = await requireAccount(caller);
  if (!acc) return res!;
  const got = await mp(acc.access_token, "GET", `/v1/orders/${row.order_id}`);
  if (!got.ok) return json(502, { ok: false, error: mpError(got, "No se pudo consultar el cobro") });
  const r = resumirOrden(got.data);
  await guardarResumen(row.order_id, r);
  return json(200, respuestaOrden(row, r));
}

async function actionCancelOrder(caller: Caller, body: { order_id?: unknown }): Promise<Response> {
  const row = await getOrderRow(caller, body.order_id);
  if (!row) return json(404, { ok: false, error: "Cobro no encontrado." });
  const { acc, res } = await requireAccount(caller);
  if (!acc) return res!;
  // Si el cliente pagó justo antes de cancelar, la cancelación falla y el estado lo dice
  await mp(acc.access_token, "POST", `/v1/orders/${row.order_id}/cancel`, undefined, true);
  const got = await mp(acc.access_token, "GET", `/v1/orders/${row.order_id}`);
  if (!got.ok) return json(502, { ok: false, error: mpError(got, "No se pudo confirmar la cancelación") });
  const r = resumirOrden(got.data);
  await guardarResumen(row.order_id, r);
  return json(200, respuestaOrden(row, r));
}

async function actionLinkSale(caller: Caller, body: { order_id?: unknown; sale_id?: unknown }): Promise<Response> {
  const row = await getOrderRow(caller, body.order_id);
  if (!row) return json(404, { ok: false, error: "Cobro no encontrado." });
  const saleId = String(body.sale_id ?? "").slice(0, 60);
  if (!saleId) return json(422, { ok: false, error: "Falta la venta." });
  if (row.sale_id && row.sale_id !== saleId) return json(409, { ok: false, error: "El cobro ya está asignado a otra venta." });
  await supabase.from("mp_orders").update({ sale_id: saleId, updated_at: new Date().toISOString() }).eq("order_id", row.order_id);
  return json(200, { ok: true });
}

// Cobros pagados sin venta (se cerró el cobro, se cortó internet, etc.)
async function actionReconcile(caller: Caller): Promise<Response> {
  const acc = await getAccount(caller.storeId);
  if (!acc) return json(200, { ok: true, orders: [] });
  const ahora = Date.now();
  // 1) Cobros que siguen "esperando" hace más de 90 segundos (hasta 3 días): consultar a Mercado Pago
  const { data: esperando } = await supabase
    .from("mp_orders")
    .select("*")
    .eq("store_id", caller.storeId)
    .eq("status", "created")
    .lt("created_at", new Date(ahora - 90_000).toISOString())
    .gt("created_at", new Date(ahora - 3 * 86_400_000).toISOString())
    .order("created_at", { ascending: false })
    .limit(10);
  for (const row of esperando ?? []) {
    const got = await mp(acc.access_token, "GET", `/v1/orders/${row.order_id}`);
    if (got.ok) await guardarResumen(row.order_id, resumirOrden(got.data));
  }
  // 2) Pagados sin venta en los últimos 30 días
  const { data: sinVenta } = await supabase
    .from("mp_orders")
    .select("order_id, amount, status, payment_id, payment_method, refunded_amount, created_at, updated_at")
    .eq("store_id", caller.storeId)
    .eq("status", "processed")
    .is("sale_id", null)
    .lt("created_at", new Date(ahora - 60_000).toISOString())
    .gt("created_at", new Date(ahora - 30 * 86_400_000).toISOString())
    .order("created_at", { ascending: false })
    .limit(50);
  return json(200, { ok: true, orders: sinVenta ?? [] });
}

async function actionResolveOrder(caller: Caller, body: { order_id?: unknown; note?: unknown }): Promise<Response> {
  if (!ADMIN_ROLES.includes(caller.role)) {
    return json(403, { ok: false, error: "Solo el administrador puede marcar un cobro como revisado." });
  }
  const row = await getOrderRow(caller, body.order_id);
  if (!row) return json(404, { ok: false, error: "Cobro no encontrado." });
  if (row.sale_id) return json(409, { ok: false, error: "El cobro ya está asignado a una venta." });
  const note = String(body.note ?? "").trim().slice(0, 40);
  await supabase.from("mp_orders")
    .update({ sale_id: note ? `REVISADO: ${note}` : "REVISADO", updated_at: new Date().toISOString() })
    .eq("order_id", row.order_id);
  return json(200, { ok: true });
}

async function actionRefundOrder(caller: Caller, body: { order_id?: unknown; sale_id?: unknown }): Promise<Response> {
  const row = await getOrderRow(caller, body.order_id);
  if (!row) return json(404, { ok: false, error: "Cobro no encontrado." });
  const saleId = String(body.sale_id ?? "");
  const esAdmin = ADMIN_ROLES.includes(caller.role);
  if (row.sale_id && !String(row.sale_id).startsWith("REVISADO") && row.sale_id !== saleId) {
    return json(409, { ok: false, error: "El cobro corresponde a otra venta." });
  }
  if (!row.sale_id && !esAdmin) {
    return json(403, { ok: false, error: "Solo el administrador puede devolver un cobro sin venta." });
  }
  const { acc, res } = await requireAccount(caller);
  if (!acc) return res!;

  // Estado actual antes de devolver (evita devolver dos veces)
  let got = await mp(acc.access_token, "GET", `/v1/orders/${row.order_id}`);
  if (!got.ok) return json(502, { ok: false, error: mpError(got, "No se pudo consultar el cobro") });
  let r = resumirOrden(got.data);
  if (r.status === "refunded") {
    await guardarResumen(row.order_id, r);
    return json(200, { ...respuestaOrden(row, r), refunded: true, already: true });
  }
  if (r.status !== "processed") {
    await guardarResumen(row.order_id, r);
    return json(409, { ok: false, error: `El cobro no está pagado (estado: ${r.status}).` });
  }

  const ref = await mp(acc.access_token, "POST", `/v1/orders/${row.order_id}/refund`, undefined, true);
  if (!ref.ok) return json(422, { ok: false, error: mpError(ref, "Mercado Pago no pudo hacer la devolución") });
  got = await mp(acc.access_token, "GET", `/v1/orders/${row.order_id}`);
  r = got.ok ? resumirOrden(got.data) : resumirOrden(ref.data);
  await guardarResumen(row.order_id, r);
  const devuelto = r.status === "refunded" || r.refunded_amount > 0;
  if (!row.sale_id) {
    await supabase.from("mp_orders").update({ sale_id: "REVISADO: devuelto" }).eq("order_id", row.order_id);
  }
  return json(200, { ...respuestaOrden(row, r), refunded: devuelto });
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
      case "create_order": return await actionCreateOrder(caller, body);
      case "order_status": return await actionOrderStatus(caller, body);
      case "cancel_order": return await actionCancelOrder(caller, body);
      case "link_sale": return await actionLinkSale(caller, body);
      case "reconcile": return await actionReconcile(caller);
      case "resolve_order": return await actionResolveOrder(caller, body);
      case "refund_order": return await actionRefundOrder(caller, body);
      default: return json(400, { ok: false, error: "Acción desconocida" });
    }
  } catch (e) {
    return json(500, { ok: false, error: String(e) });
  }
});
