// Supprime chez Mux la vidéo d'une leçon (à appeler AVANT de remplacer la vidéo ou de supprimer la leçon),
// pour ne pas payer le stockage de vidéos orphelines. Réservé au propriétaire du cours ou à l'administrateur.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { CORS_HEADERS, json, mux, muxConfigured, parseVideoRef } from "../_shared/mux.ts";

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return json({ error: "unauthorized" }, 401);
    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: authHeader } } });
    const { data: { user }, error: userErr } = await supabase.auth.getUser();
    if (userErr || !user) return json({ error: "unauthorized" }, 401);

    const { lessonId, videoRef } = await req.json();
    if (!lessonId || !/^[0-9a-f-]{36}$/i.test(String(lessonId))) return json({ error: "missing_lesson_id" }, 400);
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: lesson } = await admin.from("lessons").select("id, video_url, course_modules(courses(teacher_id))").eq("id", lessonId).single();
    if (!lesson) return json({ error: "not_found" }, 404);
    const mod: any = Array.isArray((lesson as any).course_modules) ? (lesson as any).course_modules[0] : (lesson as any).course_modules;
    const course: any = mod && (Array.isArray(mod.courses) ? mod.courses[0] : mod.courses);
    const { data: profile } = await admin.from("profiles").select("role").eq("id", user.id).single();
    if (!course || (course.teacher_id !== user.id && profile?.role !== "admin")) return json({ error: "forbidden" }, 403);

    // Après un remplacement, le navigateur fournit l'ANCIENNE référence (la leçon pointe déjà vers la nouvelle vidéo).
    // Une référence fournie par le client n'est acceptée que si la vidéo a été envoyée par cet utilisateur (ou par un administrateur).
    const suppliedRef = typeof videoRef === "string" && videoRef !== lesson.video_url;
    const ref = parseVideoRef(suppliedRef ? videoRef : lesson.video_url);
    if (!ref) return json({ deleted: false, reason: "no_mux_video" });
    if (!muxConfigured()) return json({ deleted: false, reason: "mux_not_configured" });

    let assetId = "";
    if (ref.kind === "playback") {
      const p = await mux(`/video/v1/playback-ids/${ref.id}`);
      assetId = p.ok ? (p.data?.data?.object?.id || "") : "";
    } else {
      const up = await mux(`/video/v1/uploads/${ref.id}`);
      assetId = up.ok ? (up.data?.data?.asset_id || "") : "";
      if (!assetId && up.ok && up.data?.data?.status === "waiting") await mux(`/video/v1/uploads/${ref.id}/cancel`, { method: "PUT" });
    }
    if (assetId && /^[A-Za-z0-9]{8,120}$/.test(assetId)) {
      if (suppliedRef && profile?.role !== "admin") {
        const a = await mux(`/video/v1/assets/${assetId}`);
        if (!a.ok || a.data?.data?.passthrough !== user.id) return json({ error: "forbidden" }, 403);
      }
      const d = await mux(`/video/v1/assets/${assetId}`, { method: "DELETE" });
      return json({ deleted: d.ok || d.status === 404 });
    }
    return json({ deleted: false, reason: "asset_not_found" });
  } catch (_e) {
    return json({ error: "server_error" }, 500);
  }
});
