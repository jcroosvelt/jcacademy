// Prépare l'envoi direct d'une vidéo vers Mux : le navigateur envoie le fichier à Mux, sans jamais voir la clé API.
// Réservé aux formateurs et administrateurs. Renvoie { uploadId, uploadUrl } ; la leçon enregistre « mux-upload:<uploadId> ».
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { CORS_HEADERS, json, mux, muxConfigured } from "../_shared/mux.ts";

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return json({ error: "unauthorized" }, 401);
    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: authHeader } } });
    const { data: { user }, error: userErr } = await supabase.auth.getUser();
    if (userErr || !user) return json({ error: "unauthorized" }, 401);

    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: profile } = await admin.from("profiles").select("role").eq("id", user.id).single();
    if (!profile || (profile.role !== "formateur" && profile.role !== "admin")) return json({ error: "forbidden" }, 403);

    if (!muxConfigured()) return json({ error: "mux_not_configured", message: "L'hébergement vidéo Mux n'est pas encore configuré. Utilisez un lien YouTube ou Vimeo en attendant." }, 503);

    const r = await mux("/video/v1/uploads", {
      method: "POST",
      body: {
        cors_origin: "*", // l'adresse d'envoi est à usage unique, impossible à deviner et de courte durée
        test: Deno.env.get("MUX_TEST_MODE") === "1",
        new_asset_settings: { playback_policy: ["signed"], passthrough: user.id },
      },
    });
    if (!r.ok || !r.data?.data?.url) return json({ error: "mux_create_failed", status: r.status }, 502);
    return json({ uploadId: r.data.data.id, uploadUrl: r.data.data.url });
  } catch (_e) {
    return json({ error: "server_error" }, 500);
  }
});
