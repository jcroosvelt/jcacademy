// Outils communs aux fonctions Mux (appels à l'API Mux + jeton de lecture signé).
// Secrets requis (Supabase -> Edge Functions -> Secrets) :
//   MUX_TOKEN_ID, MUX_TOKEN_SECRET         : jeton d'accès API Mux (permissions « Mux Video » lecture + écriture)
//   MUX_SIGNING_KEY_ID, MUX_SIGNING_PRIVATE_KEY : clé de signature Mux (Settings -> Signing Keys), clé privée telle que fournie (base64 ou PEM)
//   MUX_TEST_MODE (facultatif) = "1" : vidéos de test gratuites (10 s, filigrane, supprimées après 24 h)

export const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

export function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });
}

export function muxConfigured(): boolean {
  return !!(Deno.env.get("MUX_TOKEN_ID") && Deno.env.get("MUX_TOKEN_SECRET"));
}
export function signingConfigured(): boolean {
  return !!(Deno.env.get("MUX_SIGNING_KEY_ID") && Deno.env.get("MUX_SIGNING_PRIVATE_KEY"));
}

/** Appel à l'API Mux (authentification Basic). */
export async function mux(path: string, init: { method?: string; body?: unknown } = {}) {
  const auth = btoa(`${Deno.env.get("MUX_TOKEN_ID")}:${Deno.env.get("MUX_TOKEN_SECRET")}`);
  const res = await fetch(`https://api.mux.com${path}`, {
    method: init.method || "GET",
    headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/json" },
    body: init.body ? JSON.stringify(init.body) : undefined,
  });
  let data: any = null;
  try { data = await res.json(); } catch (_e) { /* corps vide (ex. suppression) */ }
  return { ok: res.ok, status: res.status, data };
}

/** Un identifiant Mux (envoi, ressource, lecture) ne contient que des lettres et des chiffres. */
export const MUX_ID_RE = /^[A-Za-z0-9]{8,120}$/;

/** Références stockées dans lessons.video_url : "mux-upload:<id>" (envoi en cours) puis "mux:<playbackId>" (prête). */
export function parseVideoRef(v: unknown): { kind: "upload" | "playback"; id: string } | null {
  const s = String(v ?? "");
  let m = s.match(/^mux-upload:([A-Za-z0-9]{8,120})$/);
  if (m) return { kind: "upload", id: m[1] };
  m = s.match(/^mux:([A-Za-z0-9]{8,120})$/);
  if (m) return { kind: "playback", id: m[1] };
  return null;
}

// ---------- Jeton de lecture signé (JWT RS256) ----------
function b64url(bytes: Uint8Array | string): string {
  const arr = typeof bytes === "string" ? new TextEncoder().encode(bytes) : bytes;
  let s = ""; for (const b of arr) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function derLen(n: number): number[] {
  if (n < 128) return [n];
  const bytes: number[] = []; let x = n;
  while (x > 0) { bytes.unshift(x & 255); x >>= 8; }
  return [0x80 | bytes.length, ...bytes];
}
/** Mux fournit une clé PKCS#1 (« BEGIN RSA PRIVATE KEY ») ; WebCrypto n'importe que du PKCS#8 : on l'enveloppe. */
export function pkcs1ToPkcs8(pkcs1: Uint8Array): Uint8Array {
  const version = [0x02, 0x01, 0x00];
  const algId = [0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00];
  const octet = [0x04, ...derLen(pkcs1.length), ...pkcs1];
  const inner = [...version, ...algId, ...octet];
  return new Uint8Array([0x30, ...derLen(inner.length), ...inner]);
}
export function pemToDer(privateKey: string): Uint8Array {
  let pem = privateKey.trim();
  if (!pem.includes("BEGIN")) pem = atob(pem.replace(/\s+/g, "")); // base64 d'un PEM (format fourni par Mux)
  const isPkcs1 = pem.includes("BEGIN RSA PRIVATE KEY");
  const body = pem.replace(/-----BEGIN [A-Z ]+-----/, "").replace(/-----END [A-Z ]+-----/, "").replace(/\s+/g, "");
  const raw = Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
  return isPkcs1 ? pkcs1ToPkcs8(raw) : raw;
}
/** aud : "v" = vidéo, "t" = miniatures, "s" = aperçu de la barre de lecture (storyboard). */
export async function signPlaybackToken(playbackId: string, ttlSeconds = 4 * 3600, aud: "v" | "t" | "s" = "v"): Promise<string> {
  const kid = Deno.env.get("MUX_SIGNING_KEY_ID")!;
  const der = pemToDer(Deno.env.get("MUX_SIGNING_PRIVATE_KEY")!);
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT", kid }));
  const payload = b64url(JSON.stringify({ sub: playbackId, aud, exp: Math.floor(Date.now() / 1000) + ttlSeconds, kid }));
  const sig = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(`${header}.${payload}`)));
  return `${header}.${payload}.${b64url(sig)}`;
}
