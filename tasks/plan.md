# Plan : M3 la plateforme sur le cluster

Source : `docs/specs/08-roadmap.md` (M3), `01-architecture.md`, `05-security.md`, `06-engineering.md`. Les plans précédents sont dans `tasks/archive/`.

Fini quand : le parcours de M1 (invitation, inscription, connexion qui survit à l'expiration de l'access token) fonctionne sur `https://khoster.mdlmr.fr` avec de vrais emails Resend, et une restauration de Postgres depuis Garage a été testée.

## Prérequis

- M2 déployé et vérifié : voir les tâches 5 à 8 de `tasks/archive/m2-plan.md`. Les tâches 1 à 3 ci-dessous n'en dépendent pas et peuvent commencer avant.
- Côté utilisateur, avant la tâche 6 : bloc 4 du TODO, étapes 1 à 3 (buckets et clé Garage, secret JWT dans Infisical). Bloc 2 (Resend) déjà fait.

## Décisions

- Une seule image `khoster-api` pour l'API, le worker, la CLI et les migrations (commande différente). Images `khoster-api` et `khoster-web` publiques sur GHCR, poussées par la CI sur `main` en `sha-<commit>`, comme l'opérateur.
- Web en `output: 'standalone'`. En prod, l'Ingress route `/api` vers l'API : le rewrite de `next.config.ts` ne sert qu'en dev (attention, les rewrites sont figés au build : ne pas définir `API_URL` au build de l'image).
- Migrations : initContainer du Deployment api qui lance `prisma migrate deploy` (Prisma prend un verrou consultatif, deux pods en parallèle ne se gênent pas). Pas de hook Helm : ArgoCD traduit `pre-install` en `PreSync`, qui passe avant le `Cluster` CNPG et ses Secrets, donc le premier déploiement resterait bloqué.
- Postgres : CloudNativePG, 1 instance, PVC Longhorn. Backups par le plugin Barman Cloud (l'option `barmanObjectStore` intégrée est dépréciée) vers le bucket Garage `khoster-pg`, `ScheduledBackup` quotidien, rétention 14 jours. L'API lit `DATABASE_URL` dans le Secret `khoster-db-app` généré par CNPG (clé `uri`).
- Redis : StatefulSet avec l'image officielle, AOF, `maxmemory-policy noeviction` (exigé par BullMQ), PVC Longhorn 1 Gi, sans mot de passe : la CiliumNetworkPolicy du namespace est la barrière (seuls les pods de `khoster` y accèdent).
- Secrets : un `ExternalSecret` `khoster-secrets` (Infisical `/khoster/JWT_SECRET`, `/khoster/smtp/*`, `/khoster/garage/*`).
- IP des visiteurs (décision du 2026-12-19) : Traefik fait confiance aux en-têtes `X-Forwarded-*` venant du CIDR des pods (`forwardedHeaders.trustedIPs` sur ses entrypoints, branche homelab). cloudflared est un pod (pas `hostNetwork`) qui pose `X-Forwarded-For` ; Traefik le conserve au lieu de l'écraser, et l'API le lit avec son `trust proxy` actuel (adresses privées), qui prend l'adresse la plus à droite non privée : un `X-Forwarded-For` forgé par le client reste à gauche de l'IP ajoutée par Cloudflare. Les pods des tenants ne joignent pas Traefik en direct (leur CiliumNetworkPolicy). Profite aussi aux logs des autres apps du homelab.
- `khoster.mdlmr.fr` n'est pas derrière Cloudflare Access : la plateforme a sa propre authentification.

## Tâches

- [x] 1. `build(api): container image` : Dockerfile multi-étapes (`pnpm deploy --prod`, client Prisma généré), utilisateur non-root, compatible `readOnlyRootFilesystem` ; job CI build + push sur `main`.
  Vérif : `docker run --read-only --cap-drop ALL --user 1000 --tmpfs /tmp` démarre l'API (avec Postgres et Redis du compose) ; `node dist/worker.js` et `node dist/cli.js --help` aussi.
- [x] 2. `build(web): container image` : `output: 'standalone'`, Dockerfile, non-root, `/tmp` et `.next/cache` en `emptyDir` ; job CI.
  Vérif : même `docker run` verrouillé, la page de login s'affiche.
- [x] 3. `feat(api): production readiness` : `/metrics` (prom-client) sur l'API et le worker, readiness qui vérifie Postgres et Redis, test de la résolution d'IP derrière deux proxys privés (Traefik, cloudflared) avec un `X-Forwarded-For` forgé.
  Vérif : tests d'intégration de l'IP résolue et de `/api/health/ready`.
- [x] 4. `feat(chart): platform workloads` : Deployments web, api (avec l'initContainer de migration), worker ; Redis ; Services ; Ingress `khoster.mdlmr.fr` (`/` → web, `/api` → api) ; `ExternalSecret` ; ServiceMonitors ; CiliumNetworkPolicy du namespace élargie (entrée depuis `traefik` pour web et api, trafic interne au namespace ; l'entrée depuis `cnpg-system` arrive avec la base, tâche 5).
  Vérif : `helm template` validé en dry-run serveur sur le homelab, sans avertissement PSS.
- [x] 5. `feat(chart): database` : `Cluster` CNPG, `ObjectStore` Barman vers Garage, `ScheduledBackup`. Runbook de restauration dans `docs/runbooks/postgres-restore.md`.
- [ ] 6. Homelab (branche, l'utilisateur merge) : opérateur CloudNativePG et plugin Barman Cloud dans le groupe `infra` ; exemption de `private-egress-deny` pour le namespace `khoster` vers Garage (NAS, port 3900 uniquement, sur le modèle de `longhorn-system`) ; `forwardedHeaders.trustedIPs` (CIDR des pods) sur les entrypoints de Traefik ; tags des images dans `valueFiles/khoster.yaml`.
- [ ] 7. Vérification : l'utilisateur crée l'admin (`kubectl -n khoster exec deploy/khoster-api -- node dist/cli.js create-admin --email ...`), invite une vraie adresse, l'email Resend arrive, l'inscription et la connexion fonctionnent ; restauration de Postgres dans un cluster CNPG jetable en suivant le runbook.
- [x] 8. Etude : étudier la pertinance d'ajouter un pgbouncer ainsi qu'un CNPG exporter devant la DB
  - **Exporter : déjà là.** Chaque instance CNPG embarque un exporter Prometheus (port `metrics`, 9187 : connexions, réplication, archivage des WAL, âge de la dernière sauvegarde). Il manquait seulement de quoi le scraper : `PodMonitor` `khoster-db` dans le chart (le `enablePodMonitor` du Cluster est déprécié) et, côté homelab, Prometheus qui lit les PodMonitors de tous les namespaces. Les métriques de l'opérateur arrivent par `monitoring.podMonitorEnabled` de son chart.
  - **pgbouncer : pas maintenant.** Deux clients seulement (api et worker), chacun avec le pool de `pg` (10 connexions au plus), face aux 100 `max_connections` par défaut. Un pooler en mode transaction casserait les requêtes préparées et les migrations, et ajouterait un composant à surveiller. À rouvrir avec le `Pooler` de CNPG si l'api passe à plusieurs réplicas ou si `cnpg_backends_total` dépasse la moitié de `max_connections`.

## Risques

| Risque | Mitigation |
|---|---|
| La politique `deny-private-egress` bloque Garage : backups CNPG en échec | Exemption ciblée en tâche 6 (IP du NAS, port 3900), à faire avant de déployer la base |
| Le plugin Barman Cloud demande cert-manager | Déjà présent sur le homelab |
| Prisma et Next écrivent sur le disque au démarrage | Vérifié par les `docker run --read-only` des tâches 1 et 2 ; ajouter un `emptyDir` par répertoire découvert |
| Longhorn (2 répliques) sous Postgres : double écriture | Accepté en v1 (une instance CNPG). Avec 2 instances CNPG, passer sur une StorageClass Longhorn à 1 réplique |
| Le cookie `__Host-` exige HTTPS de bout en bout côté navigateur | Le visiteur est en HTTPS via Cloudflare : OK. L'API doit voir le schéma d'origine si elle construit des URLs absolues (`WEB_URL` en config, pas de déduction depuis la requête) |
| RAM du cluster | Budget de la spec : Postgres 1 Go, api et worker 512 Mo, web 256 Mo, Redis 256 Mo, opérateur 128 Mo |
