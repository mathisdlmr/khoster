# Modèle de données (PostgreSQL)

ORM : Prisma. Migrations versionnées dans `apps/api/prisma/migrations/`, appliquées par un Job Helm `pre-upgrade` (`prisma migrate deploy`).

Conventions : clés primaires `uuid` (v7, triables), `created_at` / `updated_at` en `timestamptz`, noms de tables et colonnes en `snake_case`, enums Postgres pour les statuts.

## Tables

### `users`

| Colonne | Type | Note |
|---|---|---|
| `id` | uuid | |
| `email` | citext, unique | |
| `password_hash` | text | argon2id |
| `display_name` | text | |
| `slug` | text, unique | `^[a-z][a-z0-9]{1,19}$` ; sert dans les URLs et le nom du namespace. Pas de tiret, pour que `<app>-<user>` reste non ambigu |
| `role` | enum `ADMIN`, `USER` | |
| `status` | enum `ACTIVE`, `DISABLED` | |
| `quota_max_apps`, `quota_requests_cpu_millis`, `quota_requests_memory_mi`, `quota_limits_memory_mi` | int | Quota du tenant (4, 250, 640, 1280 par défaut), écrit dans le Tenant par `create-tenant` ([ADR 0018](../adr/0018-quotas-par-utilisateur.md)) |
| `created_at`, `updated_at` | timestamptz | |

Le slug ne peut pas être modifié après création : il est présent dans les noms de namespace, les URLs, les chemins Git et les noms d'images.

### `invitations`

| Colonne | Type | Note |
|---|---|---|
| `id` | uuid | |
| `email` | citext | |
| `token_hash` | text, unique | SHA-256 d'un token aléatoire de 32 octets ; seul le lien envoyé par email contient le token en clair |
| `invited_by` | uuid → users | |
| `expires_at` | timestamptz | création + 7 jours |
| `accepted_at`, `revoked_at` | timestamptz, null | |

### `refresh_tokens`

| Colonne | Type | Note |
|---|---|---|
| `id` | uuid | |
| `user_id` | uuid → users | |
| `token_hash` | text, unique | |
| `family_id` | uuid | Toutes les rotations d'une même session ; réutilisation d'un token déjà tourné = révocation de la famille |
| `expires_at` | timestamptz | 7 jours |
| `revoked_at` | timestamptz, null | |
| `user_agent` | text | Affiché dans « sessions actives » |

### `password_resets`

`id`, `user_id`, `token_hash` (unique), `expires_at` (1 h), `used_at`.

### `apps`

| Colonne | Type | Note |
|---|---|---|
| `id` | uuid | |
| `owner_id` | uuid → users | |
| `slug` | text | `^[a-z][a-z0-9-]{0,28}[a-z0-9]$`, unique par propriétaire |
| `name` | text | Nom affiché |
| `type` | enum `STATIC`, `REACT`, `NEXTJS` | Non modifiable après création |
| `hostname` | text, unique | `<slug>-<user.slug>.mdlmr.fr` |
| `output_dir` | text, null | React uniquement |
| `current_release_id` | uuid → releases, null | Release actuellement `LIVE` |
| `created_at`, `updated_at`, `deleted_at` | timestamptz | Soft delete |

Le hostname est vérifié contre une liste de noms réservés et contre les hosts des Ingress existants du cluster (lecture seule), pour éviter de capter le trafic d'un service du homelab.

### `env_vars`

| Colonne | Type | Note |
|---|---|---|
| `id` | uuid | |
| `app_id` | uuid → apps | |
| `key` | text | `^[A-Z_][A-Z0-9_]*$`, unique par app et scope |
| `scope` | enum `BUILD`, `RUNTIME` | `BUILD` : en clair, finit dans le bundle public. `RUNTIME` : Next.js uniquement, réglées sur la page de l'app (`PUT`/`DELETE /api/apps/:id/variables/:key`) et appliquées au site en ligne sans relecture : le job gitops `sync-app` réécrit la CR de la release déployée |
| `value` | text, null | Valeur des variables non secrètes |
| `is_secret` | boolean | Si vrai, la valeur est stockée dans Infisical et `value` reste null |

### `releases`

| Colonne | Type | Note |
|---|---|---|
| `id` | uuid | |
| `app_id` | uuid → apps | |
| `number` | int | Unique par app, incrémental |
| `status` | enum (voir [03-build-pipeline.md](03-build-pipeline.md)) | |
| `created_by` | uuid → users | |
| `archive_key` | text, null | Clé Garage, remise à null après le push |
| `archive_size` | bigint | |
| `removed_files` | jsonb | Fichiers retirés à la validation |
| `branch`, `pr_number`, `head_sha`, `git_tag` | text / int | |
| `build_run_url` | text | |
| `image_ref`, `image_digest` | text | |
| `rollback_of` | uuid → releases, null | |
| `reviewed_by` | uuid → users, null | |
| `reviewed_at` | timestamptz, null | |
| `review_comment` | text, null | Obligatoire en cas de refus |
| `failure_reason` | text, null | |
| `created_at`, `updated_at` | timestamptz | |

Index partiel unique : une seule release non terminale par app.

### `release_events`

`id`, `release_id`, `from_status`, `to_status`, `message`, `metadata` (jsonb), `created_at`. Alimente la timeline affichée à l'utilisateur.

### `audit_logs`

| Colonne | Type | Note |
|---|---|---|
| `id` | uuid | |
| `actor_id` | uuid → users, null | null pour les actions système (webhook, job) |
| `action` | text | `user.invited`, `release.approved`, `app.deleted`... |
| `target_type`, `target_id` | text, uuid | |
| `metadata` | jsonb | Jamais de secret |
| `ip` | inet, null | |
| `created_at` | timestamptz | |

### `webhook_deliveries`

`id`, `delivery_id` (unique, en-tête `X-GitHub-Delivery`), `event`, `received_at`, `processed_at`, `error`. Permet d'ignorer un webhook rejoué.

## Ce qui ne va pas en base

| Donnée | Emplacement |
|---|---|
| Valeurs des variables secrètes | Infisical `/khoster/tenants/<user>/<app>/` |
| Zips | Garage, supprimés après le push |
| Code source | `khoster-builds` |
| État désiré des sites | `khoster-gitops` |
| État réel des sites | `.status` des CRs, recopié en base sous forme de transitions de release |
| Jobs en cours | Redis (BullMQ). La vérité métier reste en base : si Redis est perdu, `reconcile-releases` relance ce qui doit l'être |
