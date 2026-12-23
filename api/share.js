// Aperçus de liens (WhatsApp, Facebook, Messenger, Telegram, LinkedIn, X, Discord, Slack...)
//
// Pourquoi sur Vercel et pas sur Supabase : Supabase renvoie TOUJOURS les réponses HTML de ses fonctions en
// « text/plain » avec une politique de sécurité qui bloque l'affichage. Les robots d'aperçu ne lisaient donc jamais
// les balises. Ici, le type de contenu est « text/html ».
//
// Lecture seule, avec la clé publique (« anon ») : les règles de sécurité de la base ne renvoient que du contenu
// publié (cours publiés, produits publiés d'une boutique active, articles publiés, formateurs, boutiques actives).
//
// Appelée via les liens /c/<slug> /p/<slug> /a/<slug> /n/<slug> /f/<id> /b/<slug> (voir vercel.json).
//  - robot de réseau social -> HTML avec Open Graph, Twitter Card et JSON-LD générés depuis la base ;
//  - moteur de recherche ou visiteur -> 302 vers la vraie page ;
//  - contenu absent, non publié ou suspendu -> 404 + noindex.

const SITE = 'https://jcacademy.online';
const NAME = 'JC Academy';
const SUPABASE_URL = 'https://tzgwhhxxozujxnjjpucg.supabase.co';
const SUPABASE_ANON = 'sb_publishable_V8gqxhUp1sNsLP0eT7oGsg_gKfkam_E'; // clé publique, déjà présente dans toutes les pages
const DEFAULT_DESC = 'Plateforme de formation en ligne certifiante en Haïti : cours, certificats, badges et produits numériques.';

const FALLBACK_IMAGE = { course: 'og-cours.jpg', product: 'og-produits.jpg', article: 'og-blog.jpg', actualite: 'og-blog.jpg', formateur: 'og-formateurs.jpg', boutique: 'og-boutiques.jpg' };
const SHORT = { course: 'c', product: 'p', article: 'a', actualite: 'n', formateur: 'f', boutique: 'b' };
const REAL_PAGE = { course: 'course-detail.html?slug=', product: 'product-detail.html?slug=', article: 'article.html?slug=', actualite: 'actualite.html?slug=', formateur: 'formateur-profil.html?id=', boutique: 'boutique.html?slug=' };

const SEARCH_BOT = /googlebot|google-inspectiontool|bingbot|duckduckbot|yandex|baiduspider|applebot/i;
const SOCIAL_BOT = /whatsapp|facebookexternalhit|facebot|meta-externalagent|twitterbot|linkedinbot|slackbot|slack-imgproxy|telegrambot|discordbot|pinterest|redditbot|skypeuripreview|embedly|vkshare|w3c_validator|viber|mastodon|iframely|tumblr|flipboard|snapchat/i;

const SLUG_RE = /^[A-Za-z0-9._~-]{1,160}$/;
const SUB_RE = /^[a-z0-9-]{2,40}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function clean(s, max) {
  let t = String(s == null ? '' : s)
    .replace(/<\/?(p|div|br|li|ul|ol|h[1-6]|tr|td|th|blockquote|pre|hr|table)\b[^>]*>/gi, ' ')
    .replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
  if (t.length > max) t = t.slice(0, max - 1).replace(/\s+\S*$/, '') + '…';
  return t;
}
/** Image d'aperçu acceptée : https uniquement, sans identifiants, sans port, hôte public (ni IP ni localhost). */
function safeImage(u) {
  try {
    const url = new URL(String(u == null ? '' : u));
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
    const h = url.hostname.toLowerCase();
    if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal') || /^[\d.]+$/.test(h) || h.includes(':') || !h.includes('.')) return null;
    return url.href;
  } catch (e) { return null; }
}
function ldJson(obj) {
  return JSON.stringify(obj).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
}
function breadcrumb(crumbs) {
  return {
    '@context': 'https://schema.org', '@type': 'BreadcrumbList',
    itemListElement: crumbs.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c[0], item: /^https?:/.test(c[1]) ? c[1] : SITE + '/' + c[1].replace(/^\//, '') })),
  };
}

async function query(table, select, filters) {
  const qs = new URLSearchParams({ select, limit: '1' });
  for (const [k, v] of Object.entries(filters)) qs.append(k, v);
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${table}?${qs}`, {
    headers: { apikey: SUPABASE_ANON, Authorization: 'Bearer ' + SUPABASE_ANON, Accept: 'application/json' },
  });
  if (!r.ok) throw new Error('supabase ' + r.status);
  const rows = await r.json();
  return Array.isArray(rows) && rows.length ? rows[0] : null;
}
const one = (v) => (Array.isArray(v) ? v[0] : v) || null;

async function load(type, key, bySub) {
  if (type === 'course') {
    const c = await query('courses', 'title,slug,short_description,description,thumbnail_url,price,language,created_at,updated_at', { slug: 'eq.' + key, status: 'eq.publie' });
    if (!c) return null;
    const path = 'course-detail.html?slug=' + encodeURIComponent(c.slug);
    return {
      realPath: path, title: clean(c.title, 100), description: clean(c.short_description || c.description, 160) || DEFAULT_DESC,
      image: safeImage(c.thumbnail_url), ogType: 'website', card: 'summary_large_image',
      crumbs: [['Accueil', '/'], ['Cours', 'courses.html'], [clean(c.title, 100), path]],
      jsonld: [{
        '@context': 'https://schema.org', '@type': 'Course', name: clean(c.title, 110), description: clean(c.short_description || c.description, 300) || undefined,
        url: `${SITE}/${path}`, image: safeImage(c.thumbnail_url) || undefined, inLanguage: c.language || 'fr',
        provider: { '@type': 'Organization', name: NAME, sameAs: SITE },
        offers: { '@type': 'Offer', price: Number(c.price) || 0, priceCurrency: 'HTG', url: `${SITE}/${path}`, availability: 'https://schema.org/InStock' },
      }],
    };
  }
  if (type === 'product') {
    const p = await query('digital_products', 'title,slug,description,cover_url,price,category,updated_at,shops(name,status)', { slug: 'eq.' + key, status: 'eq.publie' });
    const shop = p ? one(p.shops) : null;
    if (!p || (shop && shop.status !== 'actif')) return null;
    const path = 'product-detail.html?slug=' + encodeURIComponent(p.slug);
    return {
      realPath: path, title: clean(p.title, 100), description: clean(p.description, 160) || DEFAULT_DESC,
      image: safeImage(p.cover_url), ogType: 'website', card: 'summary_large_image',
      crumbs: [['Accueil', '/'], ['Produits', 'products.html'], [clean(p.title, 100), path]],
      jsonld: [{
        '@context': 'https://schema.org', '@type': 'Product', name: clean(p.title, 110), description: clean(p.description, 300) || undefined,
        image: safeImage(p.cover_url) || undefined, url: `${SITE}/${path}`, category: p.category || undefined,
        brand: { '@type': 'Brand', name: (shop && shop.name) || NAME },
        offers: { '@type': 'Offer', price: Number(p.price) || 0, priceCurrency: 'HTG', url: `${SITE}/${path}`, availability: 'https://schema.org/InStock' },
      }],
    };
  }
  if (type === 'article' || type === 'actualite') {
    const a = await query('site_content', 'title,slug,excerpt,body,cover_url,author_name,created_at,updated_at', { slug: 'eq.' + key, type: 'eq.' + type, published: 'eq.true' });
    if (!a) return null;
    const path = (type === 'article' ? 'article.html' : 'actualite.html') + '?slug=' + encodeURIComponent(a.slug);
    const list = type === 'article' ? ['Blog', 'blog.html'] : ['Actualités', 'actualites.html'];
    return {
      realPath: path, title: clean(a.title, 100), description: clean(a.excerpt || a.body, 160) || DEFAULT_DESC,
      image: safeImage(a.cover_url), ogType: 'article', card: 'summary_large_image',
      crumbs: [['Accueil', '/'], list, [clean(a.title, 100), path]],
      extra: `<meta property="article:published_time" content="${esc(a.created_at)}">\n<meta property="article:modified_time" content="${esc(a.updated_at || a.created_at)}">`,
      jsonld: [{
        '@context': 'https://schema.org', '@type': type === 'article' ? 'BlogPosting' : 'NewsArticle', headline: clean(a.title, 110),
        description: clean(a.excerpt || a.body, 300) || undefined, url: `${SITE}/${path}`, mainEntityOfPage: `${SITE}/${path}`,
        datePublished: a.created_at, dateModified: a.updated_at || a.created_at, image: safeImage(a.cover_url) || undefined,
        author: a.author_name ? { '@type': 'Person', name: a.author_name } : { '@type': 'Organization', name: NAME },
        publisher: { '@type': 'Organization', name: NAME, logo: { '@type': 'ImageObject', url: `${SITE}/icon-512.png` } },
      }],
    };
  }
  if (type === 'formateur') {
    const t = await query('profiles', 'id,full_name,bio,avatar_url', { id: 'eq.' + key, role: 'eq.formateur' });
    if (!t) return null;
    const path = 'formateur-profil.html?id=' + encodeURIComponent(t.id);
    return {
      realPath: path, title: clean(t.full_name, 60) + ' — Formateur',
      description: clean(t.bio, 160) || 'Découvrez le profil, les cours et la boutique de ce formateur sur JC Academy.',
      image: safeImage(t.avatar_url), ogType: 'profile', card: t.avatar_url ? 'summary' : 'summary_large_image',
      crumbs: [['Accueil', '/'], ['Formateurs', 'formateurs.html'], [clean(t.full_name, 60), path]],
      jsonld: [{
        '@context': 'https://schema.org', '@type': 'Person', name: clean(t.full_name, 80), description: clean(t.bio, 300) || undefined,
        image: safeImage(t.avatar_url) || undefined, url: `${SITE}/${path}`, jobTitle: 'Formateur',
        worksFor: { '@type': 'Organization', name: NAME, url: SITE },
      }],
    };
  }
  if (type === 'boutique') {
    const s = await query('shops', 'name,slug,description,logo_url,cover_url,profiles(full_name)', { [bySub ? 'subdomain' : 'slug']: 'eq.' + key, status: 'eq.actif' });
    if (!s) return null;
    const owner = one(s.profiles);
    const path = 'boutique.html?slug=' + encodeURIComponent(s.slug);
    const img = safeImage(s.cover_url) || safeImage(s.logo_url);
    return {
      realPath: path, shortKey: s.slug, title: clean(s.name, 100),
      description: clean(s.description, 160) || `Boutique de ressources numériques de ${(owner && owner.full_name) || NAME} sur ${NAME}.`,
      image: img, ogType: 'website', card: 'summary_large_image',
      crumbs: [['Accueil', '/'], ['Boutiques', 'boutique.html'], [clean(s.name, 100), path]],
      jsonld: [{
        '@context': 'https://schema.org', '@type': 'Store', name: clean(s.name, 110), description: clean(s.description, 300) || undefined,
        image: img || undefined, logo: safeImage(s.logo_url) || undefined, url: `${SITE}/${path}`,
        parentOrganization: { '@type': 'Organization', name: NAME, url: SITE },
      }],
    };
  }
  return null;
}

function notFoundPage() {
  return `<!doctype html><html lang="fr"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Page introuvable — ${NAME}</title><meta name="robots" content="noindex,follow"></head>
<body><h1>Page introuvable</h1><p>Ce contenu n'existe pas ou n'est plus disponible.</p><p><a href="${SITE}/">Retour à ${NAME}</a></p></body></html>`;
}

function send(res, status, body, cache) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', cache);
  res.setHeader('Vary', 'User-Agent');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.end(body);
}
function redirect(res, location) {
  res.statusCode = 302;
  res.setHeader('Location', location);
  res.setHeader('Cache-Control', 'no-store'); // dépend du visiteur : jamais mis en cache
  res.setHeader('Vary', 'User-Agent');
  res.end();
}

module.exports = async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.statusCode = 405; res.setHeader('Allow', 'GET, HEAD'); return res.end('Method not allowed'); }
  const url = new URL(req.url, SITE);
  const type = url.searchParams.get('type') || '';
  const bySub = type === 'boutique' && !!url.searchParams.get('sub');
  const key = url.searchParams.get('sub') || url.searchParams.get('slug') || url.searchParams.get('id') || '';
  const ua = String(req.headers['user-agent'] || '');

  const valid = FALLBACK_IMAGE[type] && (type === 'formateur' ? UUID_RE.test(key) : bySub ? SUB_RE.test(key) : SLUG_RE.test(key));
  if (!valid) return send(res, 404, notFoundPage(), 'public, max-age=300');

  const social = SOCIAL_BOT.test(ua) && !SEARCH_BOT.test(ua);
  let page = null;
  try { page = await load(type, key, bySub); } catch (e) { page = null; }

  const realUrl = page ? `${SITE}/${page.realPath}` : bySub ? `${SITE}/boutique.html` : `${SITE}/${REAL_PAGE[type]}${encodeURIComponent(key)}`;
  // Humains et moteurs de recherche : la vraie page (si le contenu n'existe plus, elle l'affiche elle-même, en noindex).
  if (!social) return redirect(res, realUrl);
  if (!page) return send(res, 404, notFoundPage(), 'public, max-age=120');

  const shareUrl = `${SITE}/${SHORT[type]}/${encodeURIComponent(page.shortKey || key)}`;
  const image = page.image || `${SITE}/${FALLBACK_IMAGE[type]}`;
  const brand = !page.image;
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
${brand ? '<meta property="og:image:width" content="1200">\n<meta property="og:image:height" content="630">\n<meta property="og:image:type" content="image/jpeg">\n' : ''}<meta property="og:image:alt" content="${esc(alt)}">
${page.extra ? page.extra + '\n' : ''}<meta name="twitter:card" content="${brand ? 'summary_large_image' : page.card}">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(page.description)}">
<meta name="twitter:image" content="${esc(image)}">
<meta name="twitter:image:alt" content="${esc(alt)}">
<link rel="icon" href="${SITE}/favicon-32x32.png" type="image/png">
${ld.map((o) => `<script type="application/ld+json">${ldJson(o)}</script>`).join('\n')}
</head>
<body>
<h1>${esc(page.title)}</h1>
<p>${esc(page.description)}</p>
<p><img src="${esc(image)}" alt="${esc(alt)}" width="${brand ? 1200 : 600}"></p>
<p><a href="${esc(realUrl)}">Ouvrir sur ${NAME}</a></p>
<script>location.replace(${JSON.stringify(realUrl).replace(/</g, '\\u003c')})</script>
</body>
</html>`;
  return send(res, 200, req.method === 'HEAD' ? '' : body, 'public, max-age=300, s-maxage=600, stale-while-revalidate=3600');
};
module.exports._internals = { clean, safeImage, SOCIAL_BOT, SEARCH_BOT };
