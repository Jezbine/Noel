# Noël & Nouvel An — Boîte à messages scellés

> **Un lien, zéro compte, des messages qui s'ouvrent au bon moment.**  
> Vos proches écrivent en secret ; les étoiles se révèlent à Noël, jour par jour en Avent, ou le 1er janvier à minuit.

![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=white) ![Vite](https://img.shields.io/badge/Vite-8-646CFF?logo=vite&logoColor=white) ![Supabase](https://img.shields.io/badge/Supabase-Postgres-3ECF8E?logo=supabase&logoColor=white) ![Netlify](https://img.shields.io/badge/Netlify-Deploy-00C7B7?logo=netlify&logoColor=white)

---

## Le concept

Un « ciel » est un espace privé que vous créez en quelques secondes. Vous partagez un code à 8 caractères ou un lien à vos proches : chacun accroche une étoile contenant un message, une photo, un vocal ou une chanson. Personne — pas même l'organisateur via l'API — ne peut lire le contenu avant l'heure prévue, calculée côté serveur.

**Trois occasions, un même rituel :**

| Mode | Ouverture | Ambiance |
| :--- | :--- | :--- |
| `midnight` | 24 décembre, minuit (fuseau choisi) | Ciel de Noël, playlist classique |
| `advent` | Une étoile par jour en Avent | Calendrier de l'Avent progressif |
| `newyear` | 1er janvier, minuit (fuseau choisi) | Playlist Nouvel An, *Auld Lang Syne* |

## Comment ça marche

**Le parcours direct (par défaut) :**

1. **Choisissez Noël ou Janvier** dès l'ouverture du site.
2. **Écrivez votre vœu** (jusqu'à 240 caractères, anonyme, sans compte).
3. **Cliquez « Sceller mon vœu »** : une étoile scellée est générée automatiquement, avec la date d'ouverture, le compte à rebours et un lien à **copier** ou à **envoyer sur WhatsApp**.
4. **Le destinataire ouvre le lien** : il voit le compte à rebours et le vœu scellé (qui se révèle à l'heure prévue), puis une question discrète s'il souhaite lui aussi sceller un vœu — sans fenêtre pop-up ni interruption pendant l'écriture.

**Le parcours partagé (optionnel) :**

Pour recevoir les vœux de plusieurs proches dans un même ciel, utilisez « Créer un ciel partagé » : un code à 8 caractères et un lien d'invitation permettent à chacun d'ajouter une étoile (texte, photo, vocal ou chanson), avec un kit de partage complet et un espace organisateur.

Dans les deux cas, les métadonnées sont visibles tout de suite mais le contenu reste scellé dans Postgres jusqu'à `unlock_at`, calculé côté serveur dans le fuseau du visiteur — jamais d'après l'horloge du téléphone. Les ciels sont conservés jusqu'au 31 janvier puis purgés automatiquement.

> **Commencer tard ?** Si le créneau est déjà passé, l'étoile s'ouvre immédiatement : personne n'est frustré.

## Fonctionnalités

- **Révélation anti-spoiler** : contenus stockés dans une table privée distincte, inaccessible en direct et masqués par Postgres + RLS avant déverrouillage.
- **Médias intégrés** : photo (JPEG/PNG/WebP/GIF), vocal 20 s (WebM/Ogg/MP4), lien chanson — validation du type MIME *et* de la signature des octets côté serveur, ≤ 2,7 Mo par étoile.
- **Kit de partage** : lien, WhatsApp, carte Story 9:16, QR code téléchargeable, rappel `.ics`.
- **Espace organisateur** : token privé à 256 bits (stocké uniquement en SHA-256 côté base, transmis dans le fragment `#k=` du lien), supervision et suppression définitive.
- **Musique d'ambiance** : playlist de Noël ou du Nouvel An lancée automatiquement dès l'ouverture (au premier geste si le navigateur bloque l'autoplay), désactivable à tout moment.
- **Site web direct** : aucune installation, aucun compte ; les messages ne sont jamais mis en cache localement.
- **Respect de la vie privée** : auteurs anonymisés (« Anonyme »), zéro cookie ni traceur, `noindex` / `no-referrer`, en-têtes CSP et Referrer-Policy.

## Stack

- **Frontend** : React 19, Vite 8, CSS, `lucide-react`, `qrcode`
- **Backend** : Supabase (Postgres, RLS, fonctions `SECURITY DEFINER`, `pg_cron`)
- **Qualité** : Oxlint, build Vite, `.npmrc` sans `package-lock.json`
- **Déploiement** : Netlify (`netlify.toml`, branche `noel`)

## Démarrage local

Prérequis : Node.js 22+, un projet Supabase avec les migrations `supabase/migrations/0001` à `0004` appliquées.

```bash
cp .env.example .env   # renseigner VITE_SUPABASE_URL et VITE_SUPABASE_ANON_KEY
npm install
npm run dev
```

Autres commandes :

```bash
npm run lint    # Oxlint
npm run build   # build de production dans dist/
npm run preview # aperçu du build
```

### Déploiement Netlify

Le dépôt inclut `netlify.toml` : commande `npm run build`, dossier `dist`, Node 22 et rewrite SPA.

1. Importer `Jezbine/Noel` dans Netlify avec la branche **`noel`** comme branche de production.
2. Définir les variables d'environnement du site :
   - `VITE_SUPABASE_URL` — URL du projet Supabase
   - `VITE_SUPABASE_ANON_KEY` — clé **publishable** (`sb_publishable_…`)
3. Déployer. Le sous-domaine `*.netlify.app` et HTTPS sont fournis gratuitement ; un domaine personnalisé peut être ajouté dans **Domain management**.

> ⚠️ N'utilisez **jamais** de clé `service_role` ni de jeton d'administration (`sb_secret_…` / `sbp_…`) dans l'application, le dépôt ou le bundle client. Révoquez tout jeton d'administration après usage dans *Supabase → Account → Access Tokens*.

## Sécurité en bref

| Protection | Principe |
| :--- | :--- |
| Anti-spoiler | `stars` (métadonnées) et `star_contents` (contenu) séparées ; `get_stars` renvoie `null` avant `unlock_at` côté Postgres. |
| Horloge fiable | `unlock_at` calculé par `make_timestamptz(..., timezone)` et comparé à `now()` côté serveur. |
| Abus & concurrence | Insertion atomique `(sky_id, slot)`, limitations de débit par client hashé et par IP, quotas par ciel et par client. |
| Fichiers malveillants | Validation MIME + signature d'octets, taille bornée, liens `https://` uniquement. |
| Token organisateur | Aléatoire 256 bits, stocké en SHA-256, jamais envoyé au serveur ni écrit dans `localStorage`. |

## Structure du projet

```text
src/
  components/    # SkyBoard, StarComposer, Countdown, ShareKit, Decorations
  lib/           # api, security, music, share, time, supabase
  App.jsx        # orchestration du ciel et des états
public/          # audio, icônes SVG, en-têtes de sécurité (_headers)
supabase/
  migrations/    # schéma, durcissement, limitation de débit, rétention
  schema.sql     # référence du schéma
netlify.toml     # configuration de build et de déploiement
```
