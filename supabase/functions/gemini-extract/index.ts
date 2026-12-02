// supabase/functions/gemini-extract/index.ts
//
// Lectura de remitos/facturas con Gemini SIN exponer la clave de la API.
// La clave de cada tienda está en public.store_secrets (nadie la puede leer
// desde el navegador). Esta función:
//   1) verifica el usuario (JWT) y que sea admin/superadmin de su tienda,
//   2) lee la clave de SU tienda con la service role,
//   3) llama a Gemini y devuelve solo el texto de la respuesta.
//
// Publicar:  supabase functions deploy gemini-extract
// (o desde el panel: Edge Functions -> Deploy a new function -> pegar este archivo)

import { createClient } from "npm:@supabase/supabase-js@2";

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const ALLOWED_MODEL = /^[a-z0-9.\-]{3,60}$/i;
const MAX_BODY_BYTES = 15 * 1024 * 1024; // imágenes/PDF de remitos

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json(405, { error: "Método no permitido" });

  try {
    // 1) Usuario autenticado con rol admin/superadmin
    const jwt = (req.headers.get("Authorization") ?? "").replace("Bearer ", "");
    const { data: userData, error: uErr } = await supabase.auth.getUser(jwt);
    if (uErr || !userData?.user) return json(401, { error: "No autorizado" });

    const { data: profile } = await supabase
      .from("user_profiles")
      .select("store_id, role")
      .eq("id", userData.user.id)
      .single();
    if (!profile?.store_id || !["admin", "superadmin"].includes(profile.role)) {
      return json(403, { error: "Solo el administrador de la tienda puede usar la carga con IA." });
    }

    // 2) Clave de Gemini de SU tienda
    const { data: secret } = await supabase
      .from("store_secrets")
      .select("gemini_api_key")
      .eq("store_id", profile.store_id)
      .maybeSingle();
    const apiKey = (secret?.gemini_api_key ?? "").trim();
    if (!apiKey) {
      return json(412, { error: "SIN_CLAVE", message: "La tienda no tiene configurada la clave de Gemini. Cargala en Configuración." });
    }

    // 3) Llamar a Gemini (probando los modelos en orden)
    const raw = await req.text();
    if (raw.length > MAX_BODY_BYTES) return json(413, { error: "El archivo es demasiado grande." });
    const { models, request } = JSON.parse(raw) as { models: string[]; request: unknown };
    const modelList = (Array.isArray(models) ? models : []).filter((m) => ALLOWED_MODEL.test(m)).slice(0, 6);
    if (!modelList.length || !request) return json(400, { error: "Solicitud inválida" });

    let lastError = "No se pudo conectar con Gemini.";
    for (const model of modelList) {
      const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
          body: JSON.stringify(request),
        },
      );
      if (!resp.ok) {
        const err = await resp.json().catch(() => ({}));
        lastError = `[${model}] ${err?.error?.message ?? `HTTP ${resp.status}`}`;
        continue;
      }
      const result = await resp.json();
      const text = result?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!text) {
        lastError = `Respuesta vacía del modelo (${model})`;
        continue;
      }
      return json(200, { model, text });
    }
    return json(502, { error: lastError });
  } catch (e) {
    return json(500, { error: (e as Error).message ?? String(e) });
  }
});
