// Fonction « share » — aperçus de liens (WhatsApp, Facebook, Messenger, Telegram, LinkedIn, X, Discord, Slack...)
//
// Les robots de réseaux sociaux ne lisent jamais le JavaScript : ils ont besoin des balises dans le HTML initial.
// Cette fonction sert donc, à une URL propre (/c/slug, /p/slug, /a/slug, /n/slug, /f/id, /b/slug), une page minimale
// générée à partir du VRAI contenu de la base de données (jamais de contenu privé ou non publié).
//
//  - Robot de réseau social  -> HTML avec Open Graph, Twitter Card, JSON-LD, canonique = l'URL partagée.
//  - Moteur de recherche     -> 302 vers la vraie page (Google exécute le JavaScript et indexe la page réelle).
//  - Visiteur humain         -> 302 vers la vraie page.
//  - Contenu absent / non publié / suspendu -> 404 + noindex (pas d'aperçu).
//
// Déployée avec verify_jwt = false (appelée par des robots anonymes). Lecture seule, filtres stricts.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const SITE = "https://jcacademy.online";
const NAME = "JC Academy";
const DEFAULT_DESC = "Plateforme de formation en ligne certifiante en Haïti : cours, certificats, badges et produits numériques.";

const FALLBACK_IMAGE: Record<string, string> = {
  course: "og-cours.jpg", product: "og-produits.jpg", article: "og-blog.jpg",
  actualite: "og-blog.jpg", formateur: "og-formateurs.jpg", boutique: "og-boutiques.jpg",
};
const SHORT: Record<string, string> = { course: "c", product: "p", article: "a", actualite: "n", formateur: "f", boutique: "b" };

// Robots de moteurs de recherche : ils reçoivent la vraie page (rendue avec JavaScript).
const SEARCH_BOT = /googlebot|google-inspectiontool|bingbot|duckduckbot|yandex|baiduspider|applebot/i;
// Robots d'aperçu : réseaux sociaux, messageries, validateurs.
const SOCIAL_BOT = /whatsapp|facebookexternalhit|facebot|meta-externalagent|twitterbot|linkedinbot|slackbot|slack-imgproxy|telegrambot|discordbot|pinterest|redditbot|skypeuripreview|embedly|vkshare|w3c_validator|viber|mastodon|iframely|tumblr|flipboard|snapchat/i;

const SLUG_RE = /^[A-Za-z0-9._~-]{1,160}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function esc(s: unknown): string {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));
}
function clean(s: unknown, max: number): string {
  let t = String(s ?? "").replace(/<\/?(p|div|br|li|ul|ol|h[1-6]|tr|td|th|blockquote|pre|hr|table)\b[^>]*>/gi, " ").replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
  if (t.length > max) t = t.slice(0, max - 1).replace(/\s+\S*$/, "") + "…";
  return t;
}
/** URL d'image acceptée : https uniquement, sans identifiants, sans port, hôte public (pas d'IP ni localhost). */
function safeImage(u: unknown): string | null {
  try {
    const url = new URL(String(u ?? ""));
    if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
    const h = url.hostname.toLowerCase();
    if (h === "localhost" || h.endsWith(".local") || h.endsWith(".internal") || /^[\d.]+$/.test(h) || h.includes(":") || !h.includes(".")) return null;
    return url.href;
  } catch (_e) { return null; }
}
/** JSON sûr pour une balise <script> : empêche toute fermeture prématurée du bloc. */
function ldJson(obj: unknown): string {
  return JSON.stringify(obj).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026");
}

interface Page {
  realPath: string;       // page réelle (ex. course-detail.html?slug=x)
  title: string;
  description: string;
  image: string | null;   // image du contenu (peut être nulle -> image de la marque)
  ogType: string;
  card: "summary_large_image" | "summary";
  jsonld: unknown[];
  crumbs: [string, string][];
  extra?: string;
  shortKey?: string;       // clé du lien court /b/<slug> quand elle diffère de la clé demandée (ex. sous-domaine -> slug)
}

function breadcrumb(crumbs: [string, string][]) {
  return {
    "@context": "https://schema.org", "@type": "BreadcrumbList",
    itemListElement: crumbs.map((c, i) => ({ "@type": "ListItem", position: i + 1, name: c[0], item: c[1].startsWith("http") ? c[1] : `${SITE}/${c[1].replace(/^\//, "")}` })),
  };
}

async function load(type: string, key: string, db: ReturnType<typeof createClient>, bySub = false): Promise<Page | null> {
  if (type === "course") {
    const { data: c } = await db.from("courses").select("title, slug, short_description, description, thumbnail_url, price, language, created_at, updated_at, profiles(full_name)")
      .eq("slug", key).eq("status", "publie").maybeSingle();
    if (!c) return null;
    const path = `course-detail.html?slug=${encodeURIComponent(c.slug)}`;
    const desc = clean(c.short_description || c.description, 160) || DEFAULT_DESC;
    return {
      realPath: path, title: clean(c.title, 70), description: desc, image: safeImage(c.thumbnail_url), ogType: "website", card: "summary_large_image",
      crumbs: [["Accueil", "/"], ["Cours", "courses.html"], [clean(c.title, 70), path]],
      jsonld: [{
        "@context": "https://schema.org", "@type": "Course", name: clean(c.title, 110), description: clean(c.short_description || c.description, 300) || undefined,
        url: `${SITE}/${path}`, image: safeImage(c.thumbnail_url) || undefined, inLanguage: c.language || "fr",
        provider: { "@type": "Organization", name: NAME, sameAs: SITE },
        offers: { "@type": "Offer", price: Number(c.price) || 0, priceCurrency: "HTG", url: `${SITE}/${path}`, availability: "https://schema.org/InStock" },
      }],
    };
  }
  if (type === "product") {
    const { data: p } = await db.from("digital_products").select("title, slug, description, cover_url, price, category, updated_at, shops(name, status)")
      .eq("slug", key).eq("status", "publie").maybeSingle();
    const shop: any = p ? (Array.isArray((p as any).shops) ? (p as any).shops[0] : (p as any).shops) : null;
    if (!p || (shop && shop.status !== "actif")) return null;
    const path = `product-detail.html?slug=${encodeURIComponent(p.slug)}`;
    return {
      realPath: path, title: clean(p.title, 70), description: clean(p.description, 160) || DEFAULT_DESC, image: safeImage(p.cover_url), ogType: "website", card: "summary_large_image",
      crumbs: [["Accueil", "/"], ["Produits", "products.html"], [clean(p.title, 70), path]],
      jsonld: [{
        "@context": "https://schema.org", "@type": "Product", name: clean(p.title, 110), description: clean(p.description, 300) || undefined,
        image: safeImage(p.cover_url) || undefined, url: `${SITE}/${path}`, category: p.category || undefined,
        brand: { "@type": "Brand", name: shop?.name || NAME },
        offers: { "@type": "Offer", price: Number(p.price) || 0, priceCurrency: "HTG", url: `${SITE}/${path}`, availability: "https://schema.org/InStock" },
      }],
    };
  }
  if (type === "article" || type === "actualite") {
    const { data: a } = await db.from("site_content").select("title, slug, excerpt, body, cover_url, author_name, created_at, updated_at")
      .eq("slug", key).eq("type", type).eq("published", true).maybeSingle();
    if (!a) return null;
    const page = type === "article" ? "article.html" : "actualite.html";
    const path = `${page}?slug=${encodeURIComponent(a.slug)}`;
    const list: [string, string] = type === "article" ? ["Blog", "blog.html"] : ["Actualités", "actualites.html"];
    return {
      realPath: path, title: clean(a.title, 70), description: clean(a.excerpt || a.body, 160) || DEFAULT_DESC, image: safeImage(a.cover_url), ogType: "article", card: "summary_large_image",
      crumbs: [["Accueil", "/"], list, [clean(a.title, 70), path]],
      extra: `<meta property="article:published_time" content="${esc(a.created_at)}">\n<meta property="article:modified_time" content="${esc(a.updated_at || a.created_at)}">`,
      jsonld: [{
        "@context": "https://schema.org", "@type": type === "article" ? "BlogPosting" : "NewsArticle", headline: clean(a.title, 110),
        description: clean(a.excerpt || a.body, 300) || undefined, url: `${SITE}/${path}`, mainEntityOfPage: `${SITE}/${path}`,
        datePublished: a.created_at, dateModified: a.updated_at || a.created_at, image: safeImage(a.cover_url) || undefined,
        author: a.author_name ? { "@type": "Person", name: a.author_name } : { "@type": "Organization", name: NAME },
        publisher: { "@type": "Organization", name: NAME, logo: { "@type": "ImageObject", url: `${SITE}/icon-512.png` } },
      }],
    };
  }
  if (type === "formateur") {
    const { data: t } = await db.from("profiles").select("id, full_name, bio, avatar_url").eq("id", key).eq("role", "formateur").maybeSingle();
    if (!t) return null;
    const path = `formateur-profil.html?id=${encodeURIComponent(t.id)}`;
    const desc = clean(t.bio, 160) || "Découvrez le profil, les cours et la boutique de ce formateur sur JC Academy.";
    return {
      realPath: path, title: clean(t.full_name, 60) + " — Formateur", description: desc, image: safeImage(t.avatar_url), ogType: "profile",
      card: t.avatar_url ? "summary" : "summary_large_image",
      crumbs: [["Accueil", "/"], ["Formateurs", "formateurs.html"], [clean(t.full_name, 60), path]],
      jsonld: [{
        "@context": "https://schema.org", "@type": "Person", name: clean(t.full_name, 80), description: clean(t.bio, 300) || undefined,
        image: safeImage(t.avatar_url) || undefined, url: `${SITE}/${path}`, jobTitle: "Formateur",
        worksFor: { "@type": "Organization", name: NAME, url: SITE },
      }],
    };
  }
  if (type === "boutique") {
    const { data: s } = await db.from("shops").select("name, slug, description, logo_url, cover_url, profiles(full_name)")
      .eq(bySub ? "subdomain" : "slug", key).eq("status", "actif").maybeSingle();
    if (!s) return null;
    const owner: any = Array.isArray((s as any).profiles) ? (s as any).profiles[0] : (s as any).profiles;
    const path = `boutique.html?slug=${encodeURIComponent(s.slug)}`;
    const desc = clean(s.description, 160) || `Boutique de ressources numériques de ${owner?.full_name || NAME} sur ${NAME}.`;
    const img = safeImage(s.cover_url) || safeImage(s.logo_url);
    return {
      realPath: path, shortKey: s.slug, title: clean(s.name, 70), description: desc, image: img, ogType: "website", card: "summary_large_image",
      crumbs: [["Accueil", "/"], ["Boutiques", "boutique.html"], [clean(s.name, 70), path]],
      jsonld: [{
        "@context": "https://schema.org", "@type": "Store", name: clean(s.name, 110), description: clean(s.description, 300) || undefined,
        image: img || undefined, logo: safeImage(s.logo_url) || undefined, url: `${SITE}/${path}`,
        parentOrganization: { "@type": "Organization", name: NAME, url: SITE },
      }],
    };
  }
  return null;
}

function html(strings: { status: number; body: string; cache: string }) {
  return new Response(strings.body, {
    status: strings.status,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": strings.cache, "Vary": "User-Agent", "X-Content-Type-Options": "nosniff" },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method !== "GET" && req.method !== "HEAD") return new Response("Method not allowed", { status: 405 });
  const url = new URL(req.url);
  const type = url.searchParams.get("type") || "";
  const bySub = type === "boutique" && !!url.searchParams.get("sub");
  const key = url.searchParams.get("sub") || url.searchParams.get("slug") || url.searchParams.get("id") || "";
  const ua = req.headers.get("user-agent") || "";

  const valid = FALLBACK_IMAGE[type] && (type === "formateur" ? UUID_RE.test(key) : bySub ? /^[a-z0-9-]{2,40}$/.test(key) : SLUG_RE.test(key));
  if (!valid) return html({ status: 404, cache: "public, max-age=300", body: notFoundPage() });

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const social = SOCIAL_BOT.test(ua) && !SEARCH_BOT.test(ua);
  let page: Page | null = null;
  try { page = await load(type, key, db, bySub); } catch (_e) { page = null; }

  const realUrl = page ? `${SITE}/${page.realPath}` : bySub ? `${SITE}/boutique.html` : `${SITE}/${type === "formateur" ? "formateur-profil.html?id=" : { course: "course-detail.html?slug=", product: "product-detail.html?slug=", article: "article.html?slug=", actualite: "actualite.html?slug=", boutique: "boutique.html?slug=" }[type]}${encodeURIComponent(key)}`;

  // Humains et moteurs de recherche : la vraie page (le 404 éventuel est affiché par la page elle-même, en noindex).
  if (!social) return Response.redirect(realUrl, 302);

  if (!page) return html({ status: 404, cache: "public, max-age=120", body: notFoundPage() });

  const shareUrl = `${SITE}/${SHORT[type]}/${encodeURIComponent(page.shortKey || key)}`;
  const fallback = `${SITE}/${FALLBACK_IMAGE[type]}`;
  const image = page.image || fallback;
  const isBrandImage = !page.image;
  const title = `${page.title} — ${NAME}`;
  const alt = clean(page.title, 120);
  const ld = [...page.jsonld, breadcrumb(page.crumbs)];

  const body = `<!doctype html>
<html lang="fr">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(page.description)}">
<meta name="robots" content="index,follow,max-image-preview:large">
<link rel="canonical" href="${esc(shareUrl)}">
<meta name="theme-color" content="#0C2C74">
<meta property="og:site_name" content="${NAME}">
<meta property="og:locale" content="fr_FR">
<meta property="og:type" content="${esc(page.ogType)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(page.description)}">
<meta property="og:url" content="${esc(shareUrl)}">
<meta property="og:image" content="${esc(image)}">
${isBrandImage ? '<meta property="og:image:width" content="1200">\n<meta property="og:image:height" content="630">\n<meta property="og:image:type" content="image/jpeg">\n' : ""}<meta property="og:image:alt" content="${esc(alt)}">
${page.extra ? page.extra + "\n" : ""}<meta name="twitter:card" content="${isBrandImage ? "summary_large_image" : page.card}">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(page.description)}">
<meta name="twitter:image" content="${esc(image)}">
<meta name="twitter:image:alt" content="${esc(alt)}">
<link rel="icon" href="${SITE}/favicon-32x32.png" type="image/png">
${ld.map((o) => `<script type="application/ld+json">${ldJson(o)}</script>`).join("\n")}
</head>
<body>
<h1>${esc(page.title)}</h1>
<p>${esc(page.description)}</p>
<p><img src="${esc(image)}" alt="${esc(alt)}" width="${isBrandImage ? 1200 : 600}"></p>
<p><a href="${esc(realUrl)}">Ouvrir sur ${NAME}</a></p>
<script>location.replace(${JSON.stringify(realUrl).replace(/</g, "\\u003c")})</script>
</body>
</html>`;
  return html({ status: 200, cache: "public, max-age=300, s-maxage=900, stale-while-revalidate=3600", body });
});

function notFoundPage(): string {
  return `<!doctype html><html lang="fr"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Page introuvable — ${NAME}</title><meta name="robots" content="noindex,follow"></head>
<body><h1>Page introuvable</h1><p>Ce contenu n'existe pas ou n'est plus disponible.</p><p><a href="${SITE}/">Retour à ${NAME}</a></p></body></html>`;
}
