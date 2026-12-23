// Fonction « sitemap » — servie sur https://jcacademy.online/sitemap.xml (réécriture Vercel).
// Ne liste QUE des pages publiques à indexer, avec l'URL canonique exacte de chaque page
// (celle de la balise <link rel="canonical">). Jamais de page privée, de connexion, d'admin ou de brouillon.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const SITE = "https://jcacademy.online";

const STATIC_PAGES = [
  "", "courses.html", "products.html", "boutique.html", "formateurs.html", "blog.html", "actualites.html",
  "devenir-formateur.html", "certificats.html", "a-propos.html", "partenaires.html", "carrieres.html",
  "centre-aide.html", "application.html", "contact.html", "conditions-utilisation.html", "confidentialite.html", "remboursement.html",
];

function esc(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}
function url(loc: string, lastmod?: string | null) {
  const d = lastmod ? String(lastmod).slice(0, 10) : "";
  return `  <url>\n    <loc>${esc(loc)}</loc>\n${/^\d{4}-\d{2}-\d{2}$/.test(d) ? `    <lastmod>${d}</lastmod>\n` : ""}  </url>`;
}

Deno.serve(async () => {
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const entries: string[] = STATIC_PAGES.map((p) => url(`${SITE}/${p}`));
  const add = (loc: string, lastmod?: string | null) => entries.push(url(loc, lastmod));
  const enc = encodeURIComponent;

  const { data: courses } = await db.from("courses").select("slug, updated_at").eq("status", "publie");
  (courses || []).forEach((c) => c.slug && add(`${SITE}/course-detail.html?slug=${enc(c.slug)}`, c.updated_at));

  // Produits publiés, hors boutiques suspendues
  const { data: products } = await db.from("digital_products").select("slug, updated_at, shops(status)").eq("status", "publie");
  (products || []).forEach((p: any) => {
    const shop = Array.isArray(p.shops) ? p.shops[0] : p.shops;
    if (p.slug && (!shop || shop.status === "actif")) add(`${SITE}/product-detail.html?slug=${enc(p.slug)}`, p.updated_at);
  });

  const { data: shops } = await db.from("shops").select("slug, updated_at").eq("status", "actif");
  (shops || []).forEach((s) => s.slug && add(`${SITE}/boutique.html?slug=${enc(s.slug)}`, s.updated_at));

  const { data: teachers } = await db.from("profiles").select("id, updated_at").eq("role", "formateur");
  (teachers || []).forEach((t) => add(`${SITE}/formateur-profil.html?id=${enc(t.id)}`, t.updated_at));

  const { data: articles } = await db.from("site_content").select("slug, type, updated_at").eq("published", true).in("type", ["article", "actualite"]);
  (articles || []).forEach((a) => a.slug && add(`${SITE}/${a.type === "actualite" ? "actualite" : "article"}.html?slug=${enc(a.slug)}`, a.updated_at));

  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries.join("\n")}\n</urlset>`;
  return new Response(xml, {
    headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=1800, s-maxage=3600, stale-while-revalidate=86400" },
  });
});
