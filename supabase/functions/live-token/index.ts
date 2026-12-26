// Cours en direct (LiveKit) : le serveur décide qui peut entrer, avec quels droits, et délivre un jeton court.
// Le navigateur ne voit jamais la clé secrète LiveKit. Actions : join (entrer), start / end (formateur), kick (formateur).
//
// Secrets Supabase requis : LIVEKIT_URL (wss://...), LIVEKIT_API_KEY, LIVEKIT_API_SECRET
// Facultatif : LIVE_MAX_PARTICIPANTS (défaut 100)
// Interrupteur : site_settings.live = {"enabled": true}
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function b64url(input: Uint8Array | string): string {
  const arr = typeof input === "string" ? new TextEncoder().encode(input) : input;
  let s = ""; for (const b of arr) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
/** Jeton d'accès LiveKit = JWT HS256 signé avec le secret de l'API. */
async function accessToken(claims: Record<string, unknown>, ttlSeconds: number): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const payload = { iss: Deno.env.get("LIVEKIT_API_KEY"), nbf: now - 10, exp: now + ttlSeconds, ...claims };
  const head = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = b64url(JSON.stringify(payload));
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(Deno.env.get("LIVEKIT_API_SECRET")!), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${head}.${body}`)));
  return `${head}.${body}.${b64url(sig)}`;
}
const httpBase = () => (Deno.env.get("LIVEKIT_URL") || "").replace(/^wss:\/\//, "https://").replace(/^ws:\/\//, "http://").replace(/\/+$/, "");

/** Appel d'administration LiveKit (API Twirp) : création / fermeture de salle, exclusion d'un participant. */
async function roomService(method: string, room: string, body: Record<string, unknown>): Promise<boolean> {
  try {
    const token = await accessToken({ sub: "server", video: { room, roomCreate: true, roomAdmin: true } }, 60);
    const r = await fetch(`${httpBase()}/twirp/livekit.RoomService/${method}`, {
      method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    return r.ok;
  } catch (_e) { return false; }
}
const one = (v: any) => (Array.isArray(v) ? v[0] : v) || null;

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return json({ error: "unauthorized" }, 401);
    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: authHeader } } });
    const { data: { user }, error: userErr } = await supabase.auth.getUser();
    if (userErr || !user) return json({ error: "unauthorized" }, 401);

    const { sessionId, action, identity } = await req.json();
    if (!sessionId || !UUID_RE.test(String(sessionId))) return json({ error: "invalid_session" }, 400);
    if (!["join", "start", "end", "kick"].includes(action)) return json({ error: "invalid_action" }, 400);

    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: flag } = await admin.from("site_settings").select("value").eq("key", "live").maybeSingle();
    if (!flag?.value?.enabled) return json({ error: "live_disabled" }, 503);
    if (!Deno.env.get("LIVEKIT_URL") || !Deno.env.get("LIVEKIT_API_KEY") || !Deno.env.get("LIVEKIT_API_SECRET")) return json({ error: "livekit_not_configured" }, 503);

    const { data: session } = await admin.from("live_sessions").select("id, course_id, title, status, started_at, courses(teacher_id, status, start_date)").eq("id", sessionId).maybeSingle();
    if (!session) return json({ error: "not_found" }, 404);
    const course: any = one((session as any).courses);
    if (!course) return json({ error: "not_found" }, 404);
    const { data: profile } = await admin.from("profiles").select("role, full_name").eq("id", user.id).single();
    const isHost = course.teacher_id === user.id || profile?.role === "admin";

    let isStudent = false;
    if (!isHost) {
      const { data: enr } = await admin.from("enrollments").select("id").eq("user_id", user.id).eq("course_id", session.course_id).maybeSingle();
      isStudent = !!enr;
      if (!isStudent) return json({ error: "not_enrolled" }, 403);
      if (course.start_date && new Date(course.start_date).getTime() > Date.now()) return json({ error: "course_not_started" }, 403);
    }
    const room = `live-${session.id}`;

    if (action === "join") {
      if (session.status === "termine" || session.status === "annule") return json({ status: session.status });
      if (!isHost && session.status !== "en_cours") return json({ status: session.status }); // l'étudiant attend le début
      const grants = {
        room, roomJoin: true, canSubscribe: true, canPublishData: true,
        canPublish: isHost, // seul le formateur publie son, vidéo et écran
      };
      const token = await accessToken({
        sub: user.id, name: String(profile?.full_name || "Participant").slice(0, 60),
        metadata: JSON.stringify({ role: isHost ? "host" : "student" }), video: grants,
      }, 3 * 3600);
      return json({ status: session.status, role: isHost ? "host" : "student", url: Deno.env.get("LIVEKIT_URL"), token });
    }

    // Les actions suivantes sont réservées au formateur du cours (ou à l'administrateur)
    if (!isHost) return json({ error: "forbidden" }, 403);

    if (action === "start") {
      if (session.status !== "planifie" && session.status !== "en_cours") return json({ error: "session_closed", status: session.status }, 409);
      await roomService("CreateRoom", room, { name: room, empty_timeout: 600, max_participants: Number(Deno.env.get("LIVE_MAX_PARTICIPANTS")) || 100 });
      const patch: Record<string, unknown> = { status: "en_cours" };
      if (!session.started_at) patch.started_at = new Date().toISOString();
      await admin.from("live_sessions").update(patch).eq("id", session.id);
      return json({ status: "en_cours" });
    }
    if (action === "end") {
      if (session.status === "termine" || session.status === "annule") return json({ status: session.status });
      await roomService("DeleteRoom", room, { room });
      await admin.from("live_sessions").update({ status: "termine", ended_at: new Date().toISOString() }).eq("id", session.id);
      return json({ status: "termine" });
    }
    if (action === "kick") {
      if (!identity || !UUID_RE.test(String(identity)) || identity === user.id) return json({ error: "invalid_identity" }, 400);
      const ok = await roomService("RemoveParticipant", room, { room, identity });
      return json({ removed: ok });
    }
    return json({ error: "invalid_action" }, 400);
  } catch (_e) {
    return json({ error: "server_error" }, 500);
  }
});
