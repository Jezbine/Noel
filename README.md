# Noël & Nouvel An — une boîte à messages scellés

> **Grand public, zéro compte, un seul lien.** Tes proches t'écrivent en secret ; les messages s'ouvrent à Noël, une étoile par jour en Avent, ou le 1er janvier pour le Nouvel An.

## État implémenté

- **Application « ciel / étoiles »** en React 19 + Vite 8 + Supabase : créer un ciel pour Noël (`midnight` ou `advent`) ou le Nouvel An (`newyear`), partager un code à 8 caractères ou un lien, accrocher des étoiles (texte 240 car., photo, vocal 20 s, lien chanson), révélation calculée côté serveur, kit de partage (lien, WhatsApp, carte Story 9:16, QR, rappel `.ics`), espace organisateur avec suppression totale.
- **Nouvel An** : ouverture le 1er janvier à 00:00 dans le fuseau choisi ; playlist dédiée avec *Auld Lang Syne*.
- **« Commencer tard »** : si la date/creneau est déjà passé, l'étoile s'ouvre immédiatement (`unlock_at = now()`), sans frustration pour les retardataires.
- **Migrations 0001–0004 appliquées** sur le projet Supabase `Noel` (`sqwwmespnamxlvlxazrq`), dont [`0004_newyear_retention.sql`](supabase/migrations/0004_newyear_retention.sql) (Nouvel An, conservation jusqu'au 31 janvier dans le fuseau du ciel, purge quotidienne `pg_cron` à 03:00 UTC).
- **PWA installable** (manifeste + service worker qui ne met en cache que les fichiers statiques, jamais les appels Supabase ni les messages).
- **Dépôt sans fichier `.json` superflu** : `.npmrc` (`package-lock=false`), règles Oxlint passées en ligne de commande, en-têtes de sécurité dans `index.html` et `public/_headers`. Seul `package.json` subsiste, indispensable à npm/Vite.
- **`.env` local configuré** (ignoré par Git) avec l’URL du projet et la clé **publishable**. Aucun secret serveur ni jeton d’administration dans le dépôt ni dans le bundle.

## Configuration Supabase

Le jeton d'administration (`sbp_…`) ne doit **jamais** être utilisé dans l'application ni commité. Révoque-le dans **Supabase → Account → Access Tokens** après usage ; il n'est pas nécessaire au fonctionnement du site.

1. Sur une nouvelle base, exécuter dans l'ordre [`0001_sky.sql`](supabase/migrations/0001_sky.sql), [`0002_hardening.sql`](supabase/migrations/0002_hardening.sql), [`0003_persistent_ratelimit.sql`](supabase/migrations/0003_persistent_ratelimit.sql) et [`0004_newyear_retention.sql`](supabase/migrations/0004_newyear_retention.sql). Toutes sont déjà appliquées sur le projet `Noel`.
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
| Fuite de vie privée | Auteur anonyme remplacé par « Anonyme » côté serveur (aucun prénom conservé), `noindex`/`no-referrer`, en-têtes CSP / Referrer-Policy / Permissions-Policy (`index.html`, `public/_headers`), zéro cookie ni traceur, suppression définitive par le propriétaire. |
| Révélation côté client | L'interface utilise le booléen `revealed` et `revealed_count` calculés par Postgres, pas l'horloge du téléphone ; « commencer tard » affiche « déjà ouverte » sans décalage. |
| Purge des vieux ciels | Conservation jusqu'au 31 janvier dans le fuseau du ciel ; `purge_expired_skies()` nettoie ensuite les ciels et compteurs expirés. `pg_cron` est activé sur le projet et exécute la purge chaque jour à 03:00 UTC (`cron.job` : `purge-expired-skies`), avec un nettoyage opportuniste borné en complément. |

### Écart volontaire au cahier des charges initial

Le design initial prévoyait un bucket Storage privé avec URL signée et des Edge Functions. Sans Edge Functions ni secret côté client, les médias sont stockés en base dans `star_contents` (table privée, ≤ 2,7 Mo par étoile) : **aucune URL publique ni URL signée réutilisable ne peut fuiter**, et le verrouillage est assuré uniquement par Postgres. Pour un volume important, l'évolution naturelle est un bucket Storage privé avec URL signée de courte durée émise après déverrouillage.

### Pistes pour une version ultérieure

Export souvenir (PDF / vidéo 9:16) avant purge, rappels programmés, internationalisation.
