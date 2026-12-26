# Cours en direct (LiveKit)

Module **facultatif**, désactivé par défaut : rien n'est visible tant que l'administrateur ne l'active pas.
Périmètre retenu (voir le guide « Architecture LiveKit modulaire ») : **un formateur diffuse (caméra, micro, écran), les étudiants inscrits au cours regardent et écrivent dans la discussion**. Pas d'enregistrement, pas d'appels privés, pas d'OBS/RTMP, pas de base de données média.

## Comment ça marche
| Élément | Détail |
|---|---|
| Table `live_sessions` | séance rattachée à un cours (titre, date, statut `planifie` / `en_cours` / `termine` / `annule`). Visible seulement par le formateur du cours, l'admin et les étudiants inscrits. Le statut ne change que par le serveur (démarrer / terminer) ; le navigateur peut seulement planifier, modifier ou annuler une séance planifiée. |
| Fonction `live-token` | vérifie la connexion, l'inscription au cours (et la date de début du cours), puis délivre un **jeton LiveKit valable 3 h**. Étudiant : écoute + discussion, **ne peut pas publier**. Formateur / admin : peut publier. Seul le formateur peut démarrer, terminer ou exclure. Salle limitée à 100 participants (`LIVE_MAX_PARTICIPANTS`). |
| Page `live.html` | salle côté navigateur : image du formateur, partage d'écran, discussion (1 message/s, 300 caractères), liste des participants, exclusion, mode « audio seulement » pour connexion lente, reconnexion automatique. |
| Interrupteur | `site_settings.live = {"enabled": true}` (case « Activer les cours en direct » dans Admin → Paramètres). |

La clé secrète LiveKit n'existe que dans les secrets Supabase : jamais dans le navigateur, le dépôt ou une APK.

## À faire pour l'activer
1. Créer un projet sur https://cloud.livekit.io (recommandé pour démarrer ; un VPN/serveur propre pourra suivre plus tard sans changer le code, seule l'URL change).
2. Dans le projet LiveKit : Settings → Keys → créer une clé. Noter l'URL (`wss://….livekit.cloud`), la clé API et son secret.
3. Supabase → Edge Functions → Secrets : `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` (facultatif : `LIVE_MAX_PARTICIPANTS`).
4. Admin → Paramètres → cocher « Activer les cours en direct » → Enregistrer.
5. Test à deux comptes : un formateur planifie une séance (onglet « Cours en direct »), clique « Démarrer » ; un étudiant inscrit ouvre « Mes cours en direct » et rejoint.

## Confidentialité
Aucun enregistrement, aucun contenu audio/vidéo stocké. La discussion n'est pas conservée. En base : seulement titre, date, statut et heures de début/fin de la séance.

## Limites / suite possible
Non testé contre un vrai serveur LiveKit (pas d'accès réseau ni de clés ici) ; fonction et page testées avec simulation. À tester sur Wi-Fi, 4G et téléphone modeste avant d'ouvrir à tous. Ensuite, si besoin : enregistrement (Egress), questions-réponses modérées, notifications de rappel.
