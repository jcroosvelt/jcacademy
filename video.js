/* video.js — Vidéos de leçon hébergées sur Mux (JC Academy)
 *
 * Remplace l'ancien hébergement Bunny. Trois fonctions serveur (Supabase) :
 *   mux-init-upload   -> prépare un envoi direct navigateur -> Mux (la clé API reste côté serveur)
 *   mux-get-playback  -> vérifie le droit de regarder la leçon, renvoie des jetons de lecture signés (4 h)
 *   mux-delete-video  -> supprime la vidéo chez Mux quand elle est remplacée ou que la leçon est supprimée
 *
 * Valeurs stockées dans lessons.video_url :
 *   "mux-upload:<id>"  envoi terminé, vidéo en cours de traitement chez Mux
 *   "mux:<playbackId>" vidéo prête (lecture protégée par jeton signé)
 *   "https://…"        lien YouTube / Vimeo (lecture directe)
 *
 * Utilisation (après avoir créé le client Supabase) :
 *   JCVideo.use(supabase);
 *   const ref = await JCVideo.upload(file, (pct) => …);    // -> "mux-upload:<id>"
 *   await JCVideo.remove(lessonId, ancienneReference?);       // après un remplacement (ancienne ref) ou AVANT de supprimer la leçon
 *   JCVideo.mount(element, lessonId, lesson.video_url, { onEnded() {} });
 *   JCVideo.label(lesson.video_url);                         // libellé lisible
 */
(function () {
  var FN = 'https://tzgwhhxxozujxnjjpucg.supabase.co/functions/v1/';
  var PLAYER_SRC = 'https://cdn.jsdelivr.net/npm/@mux/mux-player@3';
  var CHUNK = 8 * 1024 * 1024; // multiple de 256 Ko, exigé par l'envoi par morceaux de Mux
  var client = null;

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function isMux(v) { return /^mux(-upload)?:[A-Za-z0-9]{8,120}$/.test(v || ''); }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  async function token() {
    var s = await client.auth.getSession();
    var t = s && s.data && s.data.session && s.data.session.access_token;
    if (!t) throw new Error('Session expirée : reconnectez-vous.');
    return t;
  }
  async function call(name, body) {
    var res = await fetch(FN + name, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (await token()) }, body: JSON.stringify(body || {}) });
    var data = {};
    try { data = await res.json(); } catch (e) { /* corps vide */ }
    return { ok: res.ok, status: res.status, data: data };
  }

  /* Envoi d'un morceau (XHR pour suivre la progression). Mux accepte 200/201 (fini) ou 308 (reçu, suite attendue). */
  function putChunk(url, blob, start, end, total, onBytes) {
    return new Promise(function (resolve, reject) {
      var xhr = new XMLHttpRequest();
      xhr.open('PUT', url, true);
      xhr.setRequestHeader('Content-Range', 'bytes ' + start + '-' + (end - 1) + '/' + total);
      xhr.upload.onprogress = function (e) { if (e.lengthComputable) onBytes(e.loaded); };
      xhr.onload = function () { (xhr.status === 308 || (xhr.status >= 200 && xhr.status < 300)) ? resolve() : reject(new Error('code ' + xhr.status)); };
      xhr.onerror = function () { reject(new Error('réseau')); };
      xhr.send(blob);
    });
  }

  var JCVideo = {
    isMux: isMux,
    use: function (c) { client = c; },

    label: function (v) {
      if (!v) return 'Aucune vidéo';
      if (/^https:/.test(v)) return /vimeo/.test(v) ? 'Vidéo Vimeo' : 'Vidéo YouTube';
      if (isMux(v)) return 'Vidéo hébergée sur Mux';
      return 'Vidéo (format ancien : à remplacer)';
    },
    shortLabel: function (v) {
      if (/^https:/.test(v || '')) return /vimeo/.test(v) ? 'vidéo Vimeo' : 'vidéo YouTube';
      return 'vidéo';
    },

    /* Envoie un fichier vidéo à Mux par morceaux de 8 Mo (reprise automatique en cas de coupure réseau). */
    upload: async function (file, onProgress) {
      var init = await call('mux-init-upload', { title: file.name });
      if (!init.ok) throw new Error(init.data.message || ('Impossible de préparer l\'envoi (' + (init.data.error || init.status) + ').'));
      var url = init.data.uploadUrl, total = file.size, sent = 0;
      while (sent < total) {
        var end = Math.min(sent + CHUNK, total), tries = 0, base = sent;
        for (;;) {
          try {
            await putChunk(url, file.slice(sent, end), sent, end, total, function (loaded) {
              if (onProgress) onProgress(Math.min(99, Math.floor(((base + loaded) / total) * 100)));
            });
            break;
          } catch (e) {
            if (++tries >= 5) throw new Error('Envoi interrompu (' + e.message + '). Vérifiez votre connexion et réessayez.');
            await sleep(1500 * tries);
          }
        }
        sent = end;
      }
      if (onProgress) onProgress(100);
      return 'mux-upload:' + init.data.uploadId;
    },

    /* À appeler AVANT de remplacer la vidéo ou de supprimer la leçon : libère le stockage chez Mux. Ne bloque jamais. */
    remove: async function (lessonId, oldRef) {
      try { await call('mux-delete-video', oldRef ? { lessonId: lessonId, videoRef: oldRef } : { lessonId: lessonId }); } catch (e) { /* sans importance : la leçon est modifiée de toute façon */ }
    },

    /* Affiche la vidéo d'une leçon dans `wrap`. */
    mount: async function (wrap, lessonId, videoUrl, opts) {
      opts = opts || {};
      if (!wrap) return;
      var msg = function (html, color) { wrap.innerHTML = '<p style="margin:0;padding:14px 0;color:' + (color || 'inherit') + ';">' + html + '</p>'; };

      if (/^https:\/\//.test(videoUrl || '')) { /* YouTube / Vimeo : lecture directe via le filtre de sécurité des textes riches */
        var safe = window.JCRich ? window.JCRich.sanitize('<iframe src="' + esc(videoUrl) + '"></iframe>') : '';
        wrap.innerHTML = safe ? '<div class="rich-content">' + safe + '</div>' : '';
        if (!safe) msg('Impossible de charger la vidéo pour le moment.', '#C0392B');
        return;
      }
      if (!isMux(videoUrl)) { msg('Format de vidéo non pris en charge. Le formateur doit remplacer cette vidéo.', '#C0392B'); return; }

      msg('Chargement de la vidéo…', '#5B6B85');
      for (var attempt = 0; attempt < 40; attempt++) {
        if (!document.body.contains(wrap)) return; // l'utilisateur a changé de leçon
        var r;
        try { r = await call('mux-get-playback', { lessonId: lessonId }); } catch (e) { msg('Impossible de charger la vidéo : ' + esc(e.message), '#C0392B'); return; }
        var d = r.data || {};
        if (!r.ok) {
          if (d.error === 'mux_not_configured') msg('La vidéo n\'est pas disponible : le service vidéo est en cours de configuration. Réessayez plus tard.', '#C0392B');
          else if (d.error === 'course_not_started') msg('Ce cours n\'a pas encore commencé.', '#C0392B');
          else if (d.error === 'not_enrolled') msg('Inscrivez-vous au cours pour regarder cette vidéo.', '#C0392B');
          else msg('Impossible de charger la vidéo pour le moment.', '#C0392B');
          return;
        }
        if (d.status === 'ready') { JCVideo._render(wrap, d, opts); return; }
        if (d.status === 'error') { msg('Le traitement de cette vidéo a échoué. Le formateur doit la remplacer.', '#C0392B'); return; }
        msg('La vidéo est en cours de traitement (quelques minutes)… elle apparaîtra automatiquement.', '#5B6B85');
        await sleep(8000);
      }
      msg('La vidéo est toujours en cours de traitement. Revenez dans quelques minutes.', '#5B6B85');
    },

    _render: async function (wrap, d, opts) {
      if (!/^[A-Za-z0-9]{8,120}$/.test(d.playbackId || '') || !/^[A-Za-z0-9._-]+$/.test(d.token || '')) { wrap.textContent = 'Vidéo indisponible.'; return; }
      wrap.innerHTML = '';
      var ready = false;
      try {
        if (!window.customElements.get('mux-player')) {
          await new Promise(function (resolve, reject) {
            var s = document.createElement('script'); s.src = PLAYER_SRC; s.async = true;
            s.onload = resolve; s.onerror = function () { reject(new Error('lecteur')); };
            document.head.appendChild(s);
          });
        }
        await Promise.race([window.customElements.whenDefined('mux-player'), sleep(8000).then(function () { throw new Error('délai'); })]);
        ready = true;
      } catch (e) { ready = false; }

      if (ready) {
        var p = document.createElement('mux-player');
        p.setAttribute('playback-id', d.playbackId);
        p.setAttribute('accent-color', '#F5A800');
        p.setAttribute('stream-type', 'on-demand');
        p.setAttribute('metadata-video-title', 'Leçon JC Academy');
        p.style.cssText = 'display:block;width:100%;aspect-ratio:16/9;border-radius:12px;overflow:hidden;background:#000;';
        p.tokens = { playback: d.token, thumbnail: d.thumbnailToken, storyboard: d.storyboardToken };
        if (opts.onEnded) p.addEventListener('ended', opts.onEnded);
        wrap.appendChild(p);
      } else { /* repli : lecteur intégré Mux (iframe) si le script du lecteur n'a pas pu être chargé */
        var f = document.createElement('iframe');
        f.src = 'https://player.mux.com/' + d.playbackId + '?playback-token=' + encodeURIComponent(d.token);
        f.setAttribute('allow', 'autoplay; fullscreen; picture-in-picture; encrypted-media');
        f.setAttribute('allowfullscreen', '');
        f.style.cssText = 'border:0;width:100%;aspect-ratio:16/9;border-radius:12px;background:#000;';
        wrap.appendChild(f);
      }
    },
  };
  window.JCVideo = JCVideo;
})();
