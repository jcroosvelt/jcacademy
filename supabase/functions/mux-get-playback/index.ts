// Autorise la lecture d'une vidéo de leçon et renvoie un jeton signé de 4 h.
// Mêmes règles d'accès que l'ancienne fonction Bunny : propriétaire du cours, administrateur, cours gratuit publié, ou inscrit (après la date de début).
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { CORS_HEADERS, json, mux, muxConfigured, parseVideoRef, signPlaybackToken, signingConfigured } from "../_shared/mux.ts";

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return json({ error: "unauthorized" }, 401);
    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: authHeader } } });
    const { data: { user }, error: userErr } = await supabase.auth.getUser();
    if (userErr || !user) return json({ error: "unauthorized" }, 401);

    const { lessonId } = await req.json();
    if (!lessonId || !/^[0-9a-f-]{36}$/i.test(String(lessonId))) return json({ error: "missing_lesson_id" }, 400);

    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: lesson } = await admin.from("lessons")
      .select("id, video_url, course_modules(course_id, courses(id, price, status, teacher_id, start_date))").eq("id", lessonId).single();
    if (!lesson || !lesson.video_url) return json({ error: "video_not_found" }, 404);
    const ref = parseVideoRef(lesson.video_url);
    if (!ref) return json({ error: "video_not_found" }, 404);
    const mod: any = Array.isArray((lesson as any).course_modules) ? (lesson as any).course_modules[0] : (lesson as any).course_modules;
    const course: any = mod && (Array.isArray(mod.courses) ? mod.courses[0] : mod.courses);
    if (!course) return json({ error: "video_not_found" }, 404);

    const { data: profile } = await admin.from("profiles").select("role").eq("id", user.id).single();
    const isOwnerOrAdmin = course.teacher_id === user.id || profile?.role === "admin";
    if (!isOwnerOrAdmin) {
      if (course.start_date && new Date(course.start_date).getTime() > Date.now()) return json({ error: "course_not_started", start_date: course.start_date }, 403);
      let allowed = course.status === "publie" && Number(course.price) === 0;
      if (!allowed) {
        const { data: enrollment } = await admin.from("enrollments").select("id").eq("user_id", user.id).eq("course_id", course.id).maybeSingle();
        allowed = !!enrollment;
      }
      if (!allowed) return json({ error: "not_enrolled" }, 403);
    }

    if (!muxConfigured() || !signingConfigured()) return json({ error: "mux_not_configured" }, 503);

    let playbackId = ref.kind === "playback" ? ref.id : "";
    if (ref.kind === "upload") {
      // L'envoi vient de finir : on retrouve la ressource Mux, puis son identifiant de lecture
      const up = await mux(`/video/v1/uploads/${ref.id}`);
      if (!up.ok) return json({ error: "video_not_found" }, 404);
      const assetId = up.data?.data?.asset_id;
      if (!assetId) return json({ status: up.data?.data?.status === "errored" || up.data?.data?.status === "cancelled" ? "error" : "waiting" });
      const asset = await mux(`/video/v1/assets/${assetId}`);
      if (!asset.ok) return json({ status: "processing" });
      const st = asset.data?.data?.status;
      if (st === "errored") return json({ status: "error" });
      if (st !== "ready") return json({ status: "processing" });
      const signed = (asset.data?.data?.playback_ids || []).find((p: any) => p.policy === "signed");
      if (!signed?.id) return json({ status: "error" });
      playbackId = signed.id;
      // On mémorise l'identifiant de lecture : les prochaines lectures ne rappellent plus Mux pour le résoudre
      await admin.from("lessons").update({ video_url: `mux:${playbackId}` }).eq("id", lessonId).eq("video_url", lesson.video_url);
    }

    const token = await signPlaybackToken(playbackId);
    const thumbnailToken = await signPlaybackToken(playbackId, 4 * 3600, "t");
    const storyboardToken = await signPlaybackToken(playbackId, 4 * 3600, "s");
    return json({ status: "ready", playbackId, token, thumbnailToken, storyboardToken });
  } catch (_e) {
    return json({ error: "server_error" }, 500);
  }
});
