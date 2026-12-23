/* seo.js — Module SEO central de JC Academy
 *
 * Une seule source de vérité pour les balises dynamiques (titre, description,
 * canonique, Open Graph, Twitter, robots, JSON-LD) des pages alimentées par la
 * base de données : cours, produit, article, actualité, formateur, boutique.
 *
 * Google exécute le JavaScript : ce module lui donne les bonnes balises.
 * WhatsApp, Facebook, Telegram... NE l'exécutent PAS : pour eux, les liens
 * partagés (/c/…, /p/…, /a/…, /n/…, /f/…, /b/…) et les liens directs ouverts
 * par un robot passent par la fonction serveur « share » (voir vercel.json),
 * qui produit les mêmes balises dans le HTML initial.
 *
 * Utilisation :
 *   JCSeo.apply({ type:'course', title, description, path:'course-detail.html?slug=x',
 *                 image: course.thumbnail_url, jsonld:[...] });
 *   JCSeo.notFound('course');           // contenu manquant / non publié -> noindex
 */
(function () {
  var SITE = 'https://jcacademy.online';
  var NAME = 'JC Academy';
  var FALLBACK = {
    default: 'og-default.jpg', course: 'og-cours.jpg', product: 'og-produits.jpg',
    article: 'og-blog.jpg', actualite: 'og-blog.jpg', formateur: 'og-formateurs.jpg', shop: 'og-boutiques.jpg'
  };
  var OG_TYPE = { course: 'website', product: 'website', article: 'article', actualite: 'article', formateur: 'profile', shop: 'website' };

  function clean(text, max) {
    var t = String(text == null ? '' : text).replace(/<\/?(p|div|br|li|ul|ol|h[1-6]|tr|td|th|blockquote|pre|hr|table)\b[^>]*>/gi, ' ').replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
    if (max && t.length > max) t = t.slice(0, max - 1).replace(/\s+\S*$/, '') + '…';
    return t;
  }
  /* Une image de prévisualisation doit être une URL https publique ; sinon image de secours de la marque. */
  function safeImage(url) {
    try { var u = new URL(url, SITE); return u.protocol === 'https:' ? u.href : null; } catch (e) { return null; }
  }
  function absolute(path) { return /^https?:\/\//.test(path) ? path : SITE + '/' + String(path || '').replace(/^\//, ''); }

  function meta(attr, key, value) {
    var el = document.head.querySelector('meta[' + attr + '="' + key + '"]');
    if (!el) { el = document.createElement('meta'); el.setAttribute(attr, key); document.head.appendChild(el); }
    el.setAttribute('content', value);
  }
  function removeMeta(attr, key) { var el = document.head.querySelector('meta[' + attr + '="' + key + '"]'); if (el) el.remove(); }
  function link(rel, href) {
    var el = document.head.querySelector('link[rel="' + rel + '"]');
    if (!el) { el = document.createElement('link'); el.setAttribute('rel', rel); document.head.appendChild(el); }
    el.setAttribute('href', href);
  }
  function setJsonLd(items) {
    document.head.querySelectorAll('script[data-jc-ld]').forEach(function (s) { s.remove(); });
    (items || []).filter(Boolean).forEach(function (obj) {
      var s = document.createElement('script');
      s.type = 'application/ld+json'; s.setAttribute('data-jc-ld', '1');
      s.textContent = JSON.stringify(obj).replace(/</g, '\\u003c');
      document.head.appendChild(s);
    });
  }

  function breadcrumb(crumbs) {
    return {
      '@context': 'https://schema.org', '@type': 'BreadcrumbList',
      itemListElement: crumbs.map(function (c, i) { return { '@type': 'ListItem', position: i + 1, name: c[0], item: absolute(c[1]) }; })
    };
  }

  var JCSeo = {
    clean: clean, absolute: absolute, breadcrumb: breadcrumb,

    apply: function (o) {
      var type = o.type || 'default';
      var title = clean(o.title, 100);
      var fullTitle = title ? title + ' — ' + NAME : NAME;
      var desc = clean(o.description, 160);
      var url = absolute(o.path || location.pathname.replace(/^\//, ''));
      var custom = o.image ? safeImage(o.image) : null;
      var image = custom || absolute(FALLBACK[type] || FALLBACK.default);
      var robots = o.noindex ? 'noindex,follow' : 'index,follow,max-image-preview:large';

      document.title = fullTitle;
      if (desc) meta('name', 'description', desc);
      meta('name', 'robots', robots);
      link('canonical', url);

      meta('property', 'og:site_name', NAME);
      meta('property', 'og:locale', 'fr_FR');
      meta('property', 'og:type', o.ogType || OG_TYPE[type] || 'website');
      meta('property', 'og:title', fullTitle);
      if (desc) meta('property', 'og:description', desc);
      meta('property', 'og:url', url);
      meta('property', 'og:image', image);
      meta('property', 'og:image:alt', clean(o.imageAlt || title, 120));
      if (custom) { removeMeta('property', 'og:image:width'); removeMeta('property', 'og:image:height'); removeMeta('property', 'og:image:type'); }
      else { meta('property', 'og:image:width', '1200'); meta('property', 'og:image:height', '630'); meta('property', 'og:image:type', 'image/jpeg'); }

      meta('name', 'twitter:card', 'summary_large_image');
      meta('name', 'twitter:title', fullTitle);
      if (desc) meta('name', 'twitter:description', desc);
      meta('name', 'twitter:image', image);
      meta('name', 'twitter:image:alt', clean(o.imageAlt || title, 120));

      var ld = (o.jsonld || []).slice();
      if (o.crumbs) ld.push(breadcrumb(o.crumbs));
      setJsonLd(ld);
    },

    /* Contenu introuvable, supprimé ou non publié : jamais indexé. */
    notFound: function (type) {
      var label = { course: 'Cours', product: 'Produit', article: 'Article', actualite: 'Actualité', formateur: 'Formateur', shop: 'Boutique' }[type] || 'Page';
      document.title = label + ' introuvable — ' + NAME;
      meta('name', 'robots', 'noindex,follow');
      link('canonical', SITE + '/');
      setJsonLd([]);
    }
  };

  window.JCSeo = JCSeo;
})();
