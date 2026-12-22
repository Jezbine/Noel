# Noël scellé — une boîte à messages de Noël, « version soignée »

> **Grand public, zéro compte, un seul lien.** Tes proches t'écrivent en secret ; tout s'ouvre à minuit le 24 — ou une surprise par jour du 1er au 24. Même esprit que [Minuit](https://minuit-midnight.vercel.app/?ref=app&lang=fr), mais mieux partagé, mieux verrouillé et plus agréable à utiliser.

## État implémenté

- **Application « ciel / étoiles »** en React 19 + Vite 8 + Supabase : créer un ciel (rituel `midnight` ou `advent`, style, fuseau), partager un code à 8 caractères ou un lien, accrocher des étoiles (texte 240 car., photo, vocal 20 s, lien chanson), révélation progressive calculée côté serveur, kit de partage (lien, WhatsApp, carte Story 9:16, QR, rappel `.ics`), espace organisateur avec suppression totale.
- **« Commencer tard »** : si la date/creneau est déjà passé, l'étoile s'ouvre immédiatement (`unlock_at = now()`), sans frustration pour les retardataires.
- **Migrations appliquées** sur le projet Supabase `Noel` (`sqwwmespnamxlvlxazrq`) : `0001_sky.sql`, `0002_hardening.sql`, `0003_persistent_ratelimit.sql`. L'ancien MVP `wishes` reste présent en base mais n'est plus utilisé par l'interface.
- **PWA installable** (manifeste + service worker qui ne met en cache que les fichiers statiques, jamais les appels Supabase ni les messages).
- **`.env` local configuré** (ignoré par Git) avec l’URL du projet et la clé **publishable**. Aucun secret serveur ni jeton d’administration dans le dépôt ni dans le bundle.

## Configuration Supabase

Le jeton d'administration (`sbp_…`) ne doit **jamais** être utilisé dans l'application ni commité. Révoque-le dans **Supabase → Account → Access Tokens** après usage ; il n'est pas nécessaire au fonctionnement du site.

1. Exécuter dans l'ordre [`0001_sky.sql`](supabase/migrations/0001_sky.sql), [`0002_hardening.sql`](supabase/migrations/0002_hardening.sql) et [`0003_persistent_ratelimit.sql`](supabase/migrations/0003_persistent_ratelimit.sql) dans **SQL Editor** (ou via la Management API, une instruction par requête si l'API tronque les gros blocs).
2. Récupérer **Project URL** + **Publishable key** dans **Settings → API Keys** (jamais `sb_secret_…`, jamais `service_role`).
3. Renseigner `.env` à la racine :

   ```dotenv
   VITE_SUPABASE_URL=https://<ref>.supabase.co
   VITE_SUPABASE_ANON_KEY=sb_publishable_...
   ```

4. `npm install`, `npm run dev`, `npm run lint`, `npm run build`.

## Modèle de sécurité (vérifié par tests d'intrusion)

| Risque | Protection effective |
|---|---|
| Spoiler via l'API avant minuit | Tables `stars` (métadonnées) et `star_contents` (contenu) séparées ; privilèges directs révoqués (`401` sur `/rest/v1/star_contents`) ; `get_stars` renvoie `body`/`media_data` = `null` tant que `now() < unlock_at` côté Postgres + RLS `content_after_unlock`. |
| Changer l'heure du téléphone | `unlock_at` calculé par Postgres via `make_timestamptz(..., timezone)` ; comparaison faite par `now()` côté serveur. Le client ne fournit jamais l'heure. |
| Injection SQL / élévation de privilèges | Uniquement des fonctions `SECURITY DEFINER` avec `set search_path = ''`, accès par paramètres ; Supabase accorde automatiquement `EXECUTE` aux nouveaux objets → les helpers internes et `purge_expired_skies()` sont explicitement révoqués de `anon`/`authenticated`. |
| Fichier malveillant déguisé en image/audio | Validation côté serveur du type MIME **et** des octets de signature (JPEG/PNG/WebP/GIF, WebM/Ogg/MP4/MP3), taille ≤ 2,7 Mo base64 décodée, liens chanson `https://` uniquement. |
| Vol de la clé organisateur | Token aléatoire 256 bits généré par `crypto.getRandomValues`, stocké uniquement en **SHA-256** côté base ; transmis dans le fragment `#k=` (jamais envoyé au serveur) et en `sessionStorage` de l'onglet, jamais dans `localStorage` ni dans les liens d'invitation. |
| Prises de case simultanées / abus | `insert ... on conflict (sky_id, slot) do nothing` atomique ; limitations de débit par `client_id` hashé **et par IP** (`x-forwarded-for` salé en SHA-256, aucune IP brute stockée), plafond global de tentatives par ciel, 100 étoiles/ciel et 12 étoiles/client/ciel. Les compteurs sont incrémentés **avant** la validation dans une transaction distincte : même les tentatives invalides ou refusées consomment le quota. |
| Fuite de vie privée | Auteur anonyme remplacé par « Anonyme » côté serveur (aucun prénom conservé), `noindex`/`no-referrer`, en-têtes CSP / Referrer-Policy / Permissions-Policy (`index.html`, `vercel.json`), zéro cookie ni traceur, suppression définitive par le propriétaire. |
| Révélation côté client | L'interface utilise le booléen `revealed` et `revealed_count` calculés par Postgres, pas l'horloge du téléphone ; « commencer tard » affiche « déjà ouverte » sans décalage. |
| Purge des vieux ciels | `purge_expired_skies()` réservée au rôle service, **plus** un nettoyage opportuniste borné (5 ciels expirés + compteurs > 1 jour) à la création d'un ciel : pas besoin de `pg_cron` pour éviter l'accumulation. |

### Écart volontaire au cahier des charges initial

Le design initial prévoyait un bucket Storage privé avec URL signée et des Edge Functions. Sans Edge Functions ni secret côté client, les médias sont stockés en base dans `star_contents` (table privée, ≤ 2,7 Mo par étoile) : **aucune URL publique ni URL signée réutilisable ne peut fuiter**, et le verrouillage est assuré uniquement par Postgres. Pour un volume important, l'évolution naturelle est un bucket Storage privé avec URL signée de courte durée émise après déverrouillage.

### Pistes pour une version ultérieure

Capsule du 31 décembre, export souvenir (PDF / vidéo 9:16) avant purge, rappels programmés, internationalisation.
