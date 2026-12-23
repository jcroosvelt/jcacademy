/* safe.js — Insertion sûre de données venant de la base dans le HTML.
 * Toute donnée saisie par un utilisateur (nom, biographie, adresses d'images...) doit passer par ces fonctions
 * avant d'être placée dans un gabarit HTML (innerHTML) : sinon un formateur malveillant peut injecter du code
 * (faille XSS) qui s'exécuterait chez tous les visiteurs, y compris l'administrateur.
 *   JCSafe.esc(texte)    -> texte échappé (contenu ET attributs HTML)
 *   JCSafe.url(adresse)  -> adresse https sûre pour src= / href=, ou '' si elle n'est pas valide
 *   JCSafe.bgUrl(adresse)-> valeur sûre à placer dans url(...) d'un attribut style="" (entre apostrophes), ou '' */
(function () {
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function url(u) {
    try {
      var x = new URL(String(u == null ? '' : u).trim());
      if (x.protocol !== 'https:' || x.username || x.password) return '';
      return x.href.replace(/['"()<>\\\s]/g, function (c) { return '%' + c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0'); });
    } catch (e) { return ''; }
  }
  function bgUrl(u) {
    var safe = url(u);
    return safe ? "'" + safe + "'" : "''";
  }
  window.JCSafe = { esc: esc, url: url, bgUrl: bgUrl };
})();
