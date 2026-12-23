# SEO, aperçus de liens et application Android — JC Academy

Document interne (dossier `docs/`, non publié sur le site). Dernière mise à jour : décembre 2026.

## Architecture (une seule source de vérité)

| Rôle | Où |
|---|---|
| Balises des pages statiques (titre, description, canonique, Open Graph, Twitter, robots, theme-color) | `<head>` de chaque page, bloc uniforme |
| Balises des pages dynamiques (cours, produit, article, actualité, formateur, boutique) | `seo.js` (`JCSeo.apply`, `JCSeo.notFound`) |
| Aperçus WhatsApp / Facebook / Messenger / Telegram / LinkedIn / X / Discord / Slack | fonction Vercel `api/share.js` |
| Sitemap dynamique | fonction Vercel `api/sitemap.js`, servie sur `/sitemap.xml` |
| Images d'aperçu 1200 × 630 (JPEG, ≈ 55 Ko) | `og-default.jpg`, `og-cours.jpg`, `og-produits.jpg`, `og-blog.jpg`, `og-formateurs.jpg`, `og-boutiques.jpg`, `og-devenir-formateur.jpg` |
| Redirections / réécritures | `vercel.json` |

### Comment un lien est traité

* `jcacademy.online/c/<slug>` (cours), `/p/` (produit), `/a/` (article), `/n/` (actualité), `/f/<id>` (formateur), `/b/<slug>` (boutique) → fonction `api/share.js`.
  * robot de réseau social → HTML avec Open Graph, Twitter Card et JSON-LD générés depuis la base (jamais de contenu non publié) ;
  * visiteur ou moteur de recherche → redirection 302 vers la vraie page ;
  * contenu absent, non publié ou boutique suspendue → 404 + `noindex`.
* Un lien direct vers une vraie page (`course-detail.html?slug=…`) ouvert par un robot d'aperçu est redirigé vers le lien court correspondant (`vercel.json`, règles `redirects` avec condition sur le User-Agent).
* Google et Bing indexent les vraies pages : `seo.js` y pose canonique, description, Open Graph et JSON-LD.
* Les images d'aperçu viennent du contenu (couverture du cours, du produit...) si c'est une URL https publique ; sinon image de marque 1200 × 630.

### Pourquoi les fonctions sont sur Vercel et non sur Supabase
Supabase renvoie **toujours** les réponses HTML de ses fonctions en `text/plain` avec la politique `default-src 'none'; sandbox` : les robots d'aperçu ne pouvaient pas lire les balises. Les fonctions `api/share.js` et `api/sitemap.js` renvoient un vrai `text/html` / `application/xml`. Elles lisent la base avec la clé publique (règles de sécurité de la base : seul le contenu publié est visible). Les anciennes fonctions Supabase `share` et `sitemap` ne sont plus utilisées et peuvent être supprimées.

### Pourquoi des redirections et pas des réécritures
Sur Vercel, un fichier statique passe avant les réécritures (`rewrites`) : `/` ou `/course-detail.html` ne pouvaient donc pas être réécrits. Les `redirects` sont évaluées en premier.

### Sous-domaines de boutique
`nom.jcacademy.online/` → redirection vers `/boutique.html?sub=nom` (la barre d'adresse est remise à `/` par la page). Un robot d'aperçu reçoit directement les balises de la boutique.

## Indexation

* Pages publiques : `index,follow,max-image-preview:large`, canonique absolue, unique.
* Pages privées (connexion, inscription, profil, paiement, aperçu de cours...) : `noindex`. Elles ne sont **pas** bloquées dans `robots.txt` pour que la consigne `noindex` reste lisible. Seuls les tableaux de bord et `checkout`/`auth-callback` sont fermés au crawl.
* Le sitemap ne contient que des pages publiques à l'URL canonique exacte.
* Pas de `hreflang` : les langues FR / EN / ES sont changées côté navigateur sur la même URL (aucune URL par langue n'existe).

## Rafraîchir un aperçu déjà mis en cache

* Facebook / Messenger : https://developers.facebook.com/tools/debug/ → « Scrape Again ».
* LinkedIn : https://www.linkedin.com/post-inspector/ .
* X : l'aperçu se met à jour à la publication suivante du lien.
* WhatsApp : pas d'outil officiel ; le cache est par appareil. Ajouter `?v=2` à la fin du lien force un nouvel aperçu.
* Telegram : envoyer le lien à `@WebpageBot`.

## Android : App Links et liens profonds

État : le dépôt ne contient **aucun** projet Android (pas de manifeste, de nom de package ni de certificat). Rien n'a été inventé.
Déjà en place côté web :

* `/.well-known/assetlinks.json` est publié (type `application/json`) avec une liste **vide** `[]` ;
* la page publique `application.html` (installation PWA + téléchargement de l'APK) ;
* une correspondance d'URL unique entre site, partage et application (tableau ci-dessous).

### À fournir pour terminer (actions externes)

1. **Nom de package** de l'application (ex. `online.jcacademy.app` : à confirmer, non inventé).
2. **Empreinte SHA-256 du certificat de signature** :
   * clé locale : `keytool -list -v -keystore <fichier.jks> -alias <alias>` ;
   * Google Play : Console → Intégrité de l'application → Signature d'application → « Empreinte du certificat SHA-256 ».
3. Remplacer le contenu de `.well-known/assetlinks.json` par :
```json
[{
  "relation": ["delegate_permission/common.handle_all_urls"],
  "target": {
    "namespace": "android_app",
    "package_name": "<NOM_DU_PACKAGE>",
    "sha256_cert_fingerprints": ["<EMPREINTE_SHA256>"]
  }
}]
```
4. Dans `AndroidManifest.xml`, ajouter à l'activité qui ouvre les liens :
```xml
<intent-filter android:autoVerify="true">
  <action android:name="android.intent.action.VIEW" />
  <category android:name="android.intent.category.DEFAULT" />
  <category android:name="android.intent.category.BROWSABLE" />
  <data android:scheme="https" android:host="jcacademy.online" android:pathPrefix="/c/" />
  <data android:scheme="https" android:host="jcacademy.online" android:pathPrefix="/p/" />
  <data android:scheme="https" android:host="jcacademy.online" android:pathPrefix="/a/" />
  <data android:scheme="https" android:host="jcacademy.online" android:pathPrefix="/n/" />
  <data android:scheme="https" android:host="jcacademy.online" android:pathPrefix="/f/" />
  <data android:scheme="https" android:host="jcacademy.online" android:pathPrefix="/b/" />
  <data android:scheme="https" android:host="jcacademy.online" android:pathPrefix="/course-detail.html" />
  <data android:scheme="https" android:host="jcacademy.online" android:pathPrefix="/product-detail.html" />
</intent-filter>
```
5. Vérifier : `https://digitalassetlinks.googleapis.com/v1/statements:list?source.web.site=https://jcacademy.online&relation=delegate_permission/common.handle_all_urls` ; sur l'appareil : `adb shell pm get-app-links <package>`.
6. Publier l'APK ou le lien Google Play : insérer le réglage lu par `application.html` :
```sql
insert into site_settings (key, value) values
  ('android_app', '{"apk_url":"https://…/jc-academy.apk","play_url":"","version":"1.0.0","package":"<NOM_DU_PACKAGE>"}');
```
   (la page affiche alors les boutons de téléchargement et ajoute les données structurées `SoftwareApplication`). Ne jamais publier le fichier APK comme page indexable : seule `application.html` est dans le sitemap.

### Correspondance d'URL (site ↔ application)

| Contenu | Lien de partage | Vraie page web | Écran de l'application |
|---|---|---|---|
| Cours | `/c/<slug>` | `/course-detail.html?slug=<slug>` | détail du cours `<slug>` |
| Produit | `/p/<slug>` | `/product-detail.html?slug=<slug>` | détail du produit `<slug>` |
| Article | `/a/<slug>` | `/article.html?slug=<slug>` | article `<slug>` |
| Actualité | `/n/<slug>` | `/actualite.html?slug=<slug>` | actualité `<slug>` |
| Formateur | `/f/<id>` | `/formateur-profil.html?id=<id>` | profil `<id>` |
| Boutique | `/b/<slug>` | `/boutique.html?slug=<slug>` | boutique `<slug>` |

Repli : application non installée → la page web correspondante s'ouvre (jamais la page d'accueil).

## Actions externes restantes

* Domaine : ajouter `www.jcacademy.online` dans Vercel si on veut que la redirection `www` → domaine principal soit utilisée ; wildcard `*.jcacademy.online` pour les sous-domaines de boutique.
* Google Search Console et Bing Webmaster : valider `jcacademy.online` et soumettre `https://jcacademy.online/sitemap.xml`.
* Fournir nom de package + empreinte SHA-256 (voir ci-dessus).
* Les règles `redirects` de `vercel.json` ont été vérifiées par simulation, pas encore sur le déploiement réel : tester un lien `/c/<slug>` dans le débogueur Facebook après la mise en ligne.
