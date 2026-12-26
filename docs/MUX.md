# Vidéos de leçon : hébergement Mux

Les vidéos envoyées par les formateurs sont maintenant hébergées sur **Mux** (remplace Bunny). Les liens YouTube et Vimeo continuent de fonctionner.

## Comment ça marche

| Étape | Qui | Détail |
|---|---|---|
| Envoi | navigateur → Mux | fonction `mux-init-upload` (formateur ou admin) crée un envoi direct ; le fichier part par morceaux de 8 Mo avec reprise automatique ; la clé API ne quitte jamais le serveur |
| Enregistrement | leçon | `lessons.video_url` = `mux-upload:<id>` puis, quand la vidéo est prête, `mux:<playbackId>` |
| Lecture | étudiant | fonction `mux-get-playback` vérifie le droit d'accès (propriétaire du cours, admin, cours gratuit publié, ou inscrit après la date de début) et renvoie des jetons signés valables 4 h ; lecteur Mux Player |
| Suppression | formateur | `mux-delete-video` supprime la vidéo chez Mux quand elle est remplacée ou que la leçon est supprimée (pas de stockage payé pour rien) |

Les vidéos sont en lecture **signée** : l'identifiant de lecture seul (visible dans la base) ne suffit pas à regarder la vidéo.
Fin de la vidéo = leçon validée automatiquement (le bouton manuel reste disponible).

Fichiers : `video.js` (navigateur), `supabase/functions/mux-*` et `_shared/mux.ts` (serveur ; copies de ce qui est déployé sur Supabase).

## À faire une seule fois (dans cet ordre)

1. Créer un compte sur https://www.mux.com .
2. **Clé d'accès API** : Settings → API Access Tokens → Generate new token → environnement Production, permission **Mux Video** (lecture + écriture). Noter *Token ID* et *Token Secret*.
3. **Clé de signature** : Settings → Signing Keys → Generate new key (Production). Noter le *Signing Key ID* et la *Private Key* (base64, telle qu'affichée).
4. Supabase → Edge Functions → Secrets, ajouter :

| Nom | Valeur |
|---|---|
| `MUX_TOKEN_ID` | Token ID |
| `MUX_TOKEN_SECRET` | Token Secret |
| `MUX_SIGNING_KEY_ID` | Signing Key ID |
| `MUX_SIGNING_PRIVATE_KEY` | Private Key (base64 ou PEM) |
| `MUX_TEST_MODE` (facultatif) | `1` pour essayer gratuitement (vidéos de 10 s, filigrane, effacées après 24 h) |

   Ne jamais copier ces valeurs ailleurs (ni dans le code, ni dans un message).
5. Test : dans l'espace formateur, créer une leçon avec un petit fichier vidéo ; ouvrir la leçon avec un compte étudiant inscrit. « En cours de traitement » s'affiche quelques instants puis la vidéo démarre.

Tant que les secrets ne sont pas renseignés, l'envoi de fichier affiche « L'hébergement vidéo Mux n'est pas encore configuré » : utiliser un lien YouTube ou Vimeo en attendant.

## Anciennes vidéos Bunny
Aucune leçon actuelle n'utilise Bunny. Les fonctions `bunny-init-upload` et `bunny-get-playback` et les secrets `BUNNY_*` ne servent plus ; ils peuvent être supprimés (suppression à confirmer, irréversible).

## Limites connues
* Le lecteur Mux Player est chargé depuis un CDN (`@mux/mux-player@3`) ; s'il est inaccessible, la page bascule sur le lecteur intégré `player.mux.com`.
* Les envois sont limités par la connexion du formateur ; une coupure reprend au morceau en cours (5 essais).
* Pas de notification de fin de traitement : la leçon se met à jour à la première lecture (webhook Mux possible plus tard).
