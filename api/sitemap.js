// Sitemap dynamique servi sur https://jcacademy.online/sitemap.xml (voir vercel.json).
// Servi par Vercel (et non par Supabase) pour obtenir un vrai « application/xml ».
// Ne liste QUE des pages publiques, avec l'URL canonique exacte de chaque page. Lecture seule, clé publique :
// les règles de sécurité de la base ne renvoient que du contenu publié.
const SITE = 'https://jcacademy.online';
const SUPABASE_URL = 'https://tzgwhhxxozujxnjjpucg.supabase.co';
const SUPABASE_ANON = 'sb_publishable_V8gqxhUp1sNsLP0eT7oGsg_gKfkam_E';

const STATIC_PAGES = [
  '', 'courses.html', 'products.html', 'boutique.html', 'formateurs.html', 'blog.html', 'actualites.html',
  'devenir-formateur.html', 'certificats.html', 'a-propos.html', 'partenaires.html', 'carrieres.html',
  'centre-aide.html', 'application.html', 'contact.html', 'conditions-utilisation.html', 'confidentialite.html', 'remboursement.html',
];

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
function entry(loc, lastmod) {
  const d = lastmod ? String(lastmod).slice(0, 10) : '';
  return `  <url>\n    <loc>${esc(loc)}</loc>\n${/^\d{4}-\d{2}-\d{2}$/.test(d) ? `    <lastmod>${d}</lastmod>\n` : ''}  </url>`;
}
async function rows(table, select, filters) {
  const qs = new URLSearchParams({ select, limit: '5000' });
  for (const [k, v] of Object.entries(filters || {})) qs.append(k, v);
  try {
    const r = await fetch(`${SUPABASE_URL}/rest/v1/${table}?${qs}`, { headers: { apikey: SUPABASE_ANON, Authorization: 'Bearer ' + SUPABASE_ANON } });
    if (!r.ok) return [];
    const j = await r.json();
    return Array.isArray(j) ? j : [];
  } catch (e) { return []; }
}

module.exports = async function handler(req, res) {
  const enc = encodeURIComponent;
  const entries = STATIC_PAGES.map((p) => entry(`${SITE}/${p}`));
  const [courses, products, shops, teachers, articles] = await Promise.all([
    rows('courses', 'slug,updated_at', { status: 'eq.publie' }),
    rows('digital_products', 'slug,updated_at,shops(status)', { status: 'eq.publie' }),
    rows('shops', 'slug,updated_at', { status: 'eq.actif' }),
    rows('profiles', 'id,created_at', { role: 'eq.formateur' }),
    rows('site_content', 'slug,type,updated_at', { published: 'eq.true', type: 'in.(article,actualite)' }),
  ]);
  courses.forEach((c) => c.slug && entries.push(entry(`${SITE}/course-detail.html?slug=${enc(c.slug)}`, c.updated_at)));
  products.forEach((p) => {
    const shop = Array.isArray(p.shops) ? p.shops[0] : p.shops;
    if (p.slug && (!shop || shop.status === 'actif')) entries.push(entry(`${SITE}/product-detail.html?slug=${enc(p.slug)}`, p.updated_at));
  });
  shops.forEach((s) => s.slug && entries.push(entry(`${SITE}/boutique.html?slug=${enc(s.slug)}`, s.updated_at)));
  teachers.forEach((t) => t.id && entries.push(entry(`${SITE}/formateur-profil.html?id=${enc(t.id)}`, t.created_at)));
  articles.forEach((a) => a.slug && entries.push(entry(`${SITE}/${a.type === 'actualite' ? 'actualite' : 'article'}.html?slug=${enc(a.slug)}`, a.updated_at)));

  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries.join('\n')}\n</urlset>`;
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=1800, s-maxage=3600, stale-while-revalidate=86400');
  res.end(req.method === 'HEAD' ? '' : xml);
};
