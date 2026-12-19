// supabase/functions/mercadopago-webhook/index.ts
//
// Avisos (webhooks) de Mercado Pago sobre los cobros con QR.
// Mercado Pago llama a esta URL cuando una orden se paga, vence, se cancela o
// se devuelve. El aviso NO se toma como verdad: se busca la orden en
// public.mp_orders (solo las que generó el sistema) y se consulta su estado
// real a Mercado Pago con la clave de la tienda dueña. Así nadie puede marcar
// un cobro como pagado mandando un aviso falso.
//
// Sirve para no perder pagos si se cierra el cobro o se corta internet justo
// cuando el cliente paga: el pago queda registrado y el sistema lo muestra en
// el Historial de Ventas como "cobro sin venta".
//
// Publicar:  supabase functions deploy mercadopago-webhook --no-verify-jwt
// (desde el panel: Edge Functions -> Deploy a new function -> nombre "mercadopago-webhook"
//  -> pegar este archivo -> en Settings de la función DESACTIVAR "Enforce JWT verification",
//  porque Mercado Pago no manda la sesión de Supabase)
//
// En Mercado Pago (Tus integraciones -> la aplicación -> Webhooks -> Modo productivo):
//   URL: https://<proyecto>.supabase.co/functions/v1/mercadopago-webhook
//   Evento: "Order (Mercado Pago)"

import { createClient } from "npm:@supabase/supabase-js@2";

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);

const ok = () => new Response("ok", { status: 200 });

Deno.serve(async (req) => {
  if (req.method !== "POST") return ok();
  try {
    const url = new URL(req.url);
    const body = await req.json().catch(() => ({} as any));
    const type = String(body?.type ?? url.searchParams.get("type") ?? url.searchParams.get("topic") ?? "");
    const orderId = String(body?.data?.id ?? url.searchParams.get("data.id") ?? url.searchParams.get("id") ?? "");
    // Solo órdenes (cobros con QR); otros avisos se ignoran
    if (type && type !== "order") return ok();
    if (!/^[A-Za-z0-9_\-]{4,80}$/.test(orderId)) return ok();

    // Solo cobros generados por el sistema
    const { data: row } = await supabase
      .from("mp_orders")
      .select("order_id, store_id")
      .eq("order_id", orderId)
      .maybeSingle();
    if (!row) return ok();

    const { data: acc } = await supabase
      .from("store_mp_accounts")
      .select("access_token")
      .eq("store_id", row.store_id)
      .maybeSingle();
    if (!acc?.access_token) return ok();

    // Estado real, consultado a Mercado Pago
    const resp = await fetch(`https://api.mercadopago.com/v1/orders/${orderId}`, {
      headers: { Authorization: `Bearer ${acc.access_token}` },
      signal: AbortSignal.timeout(15000),
    });
    // Si Mercado Pago no responde, devolver error para que reintente el aviso más tarde
    if (!resp.ok) return new Response("retry", { status: 502 });
    const o = await resp.json();

    const pay = Array.isArray(o?.transactions?.payments) ? o.transactions.payments[0] : null;
    const refunds = Array.isArray(o?.transactions?.refunds) ? o.transactions.refunds : [];
    const refunded = refunds
      .filter((r: any) => !r.status || r.status === "processed")
      .reduce((s: number, r: any) => s + (Number(r.amount) || 0), 0);
    const pm = pay?.payment_method;

    await supabase.from("mp_orders").update({
      status: String(o?.status ?? "unknown"),
      status_detail: o?.status_detail ? String(o.status_detail) : null,
      payment_id: pay?.id ? String(pay.id) : null,
      payment_method: pm ? String(pm.id || pm.type || "") || null : null,
      refunded_amount: Math.round(refunded * 100) / 100,
      updated_at: new Date().toISOString(),
    }).eq("order_id", orderId);

    return ok();
  } catch (e) {
    console.error("mercadopago-webhook", e);
    return new Response("error", { status: 500 });
  }
});
