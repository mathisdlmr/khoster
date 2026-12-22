# Architecture

## Vue d'ensemble

```
                         Internet
                            │
                  Cloudflare (edge TLS, *.mdlmr.fr)
                            │  tunnel
                         Traefik
              ┌─────────────┴──────────────────────────┐
              │                                        │
   khoster.mdlmr.fr                         <app>-<user>.mdlmr.fr
   /      → web (Next.js)                   → Service du tenant
   /api   → api (NestJS)                       (namespace tenant-<user>)
              │
   namespace khoster ───────────────────────────────────────────────
   │  web ── api ──┬── PostgreSQL (CloudNativePG)                   │
   │               ├── Redis (BullMQ, rate limiting)                │
   │               └── worker (même image que l'api)                │
   │  operator (Go) : réconcilie les CRs Tenant et App              │
   ────────────────────────────────────────────────────────────────
              │                    │                     │
        Garage S3 (NAS)      GitHub (App)           Resend (SMTP)
        zips, backups PG     khoster-builds (PR, CI → GHCR)
                             khoster-gitops (CRs) ──→ ArgoCD ──→ CRs dans le cluster

   namespace monitoring : Prometheus (métriques, alertes → Slack, activité des sites),
   Loki (logs, lus par l'api pour les sites), Alloy → Tempo (traces api et worker), Grafana
   Infisical : secrets de la plateforme (ESO) et des apps (projet khoster-tenants, écrits par l'api)
```

Le [README](../../README.md) reprend ce schéma en Mermaid, avec le parcours d'une release et le rôle de chaque file de jobs.

L'API ne touche jamais directement aux ressources des tenants. Elle écrit l'état désiré dans `khoster-gitops`. ArgoCD l'applique au cluster sous forme de CRs, puis l'opérateur les transforme en ressources Kubernetes. L'API lit en retour le `.status` des CRs, en lecture seule.

## Composants

### Plateforme (namespace `khoster`)

| Composant | Techno | Rôle | Répliques |
|---|---|---|---|
| `web` | Next.js, TypeScript | Dashboard utilisateur et admin | 1 |
| `api` | NestJS, TypeScript | API REST : auth, invitations, apps, releases, approbations, webhooks GitHub, proxy de logs | 1 (2 si la RAM le permet) |
| `worker` | NestJS (même image que `api`, autre point d'entrée) | Jobs BullMQ : traitement des uploads, emails, approbations, commits GitOps, réconciliation des releases bloquées | 1 |
| `operator` | Go, kubebuilder / controller-runtime | Réconcilie `Tenant` et `App` en ressources Kubernetes, met à jour leur `.status` | 1 (leader election activée) |
| `khoster-db` | PostgreSQL via CloudNativePG | Données métier | 1 instance en v1, backups barman vers Garage |
| `redis` | Redis officiel | Files BullMQ, rate limiting du login | 1, AOF sur PVC Longhorn 1 Gi, `maxmemory-policy noeviction` (exigé par BullMQ) |
| `pgadmin`, `redisinsight` | pgAdmin, RedisInsight | Interfaces d'admin de Postgres et Redis, derrière Cloudflare Access ([ADR 0015](../adr/0015-interfaces-admin-pgadmin-redisinsight.md)), désactivées par défaut | 1 |

Le webhook GitHub est un module de l'API, pas un service séparé. Il n'y a pas de service de métriques dédié : l'API interroge Loki (logs) et Prometheus (activité : CPU, mémoire, trafic Traefik) en imposant le namespace du tenant et les pods de l'app.

### Ressources partagées du homelab (déjà en place)

| Ressource | Usage par Khoster |
|---|---|
| ArgoCD | Synchronise `khoster-gitops` via un ApplicationSet |
| Traefik + wildcard `*.mdlmr.fr` | Exposition de la plateforme et des sites, sans certificat supplémentaire |
| External Secrets + Infisical | Secrets de la plateforme (`/khoster` du projet du homelab) et secrets runtime des apps (projet `khoster-tenants`, `/<user>/<app>/`, ADR 0016) |
| Garage S3 | Bucket `khoster-uploads` (zips temporaires), bucket `khoster-pg` (backups CNPG) |
| Prometheus, Grafana, Loki, Tempo, Alloy | Métriques, logs et traces de la plateforme ; logs et activité des sites |
| Longhorn | PVC de Postgres et Redis |

Seul nouveau composant d'infra : l'opérateur CloudNativePG, à ajouter dans le groupe `infra` du homelab.

### Externes

| Service | Usage |
|---|---|
| GitHub App `khoster` | Crée branches, PRs et tags dans `khoster-builds`, commit dans `khoster-gitops`, envoie les webhooks `workflow_run` et `pull_request` |
| GitHub Actions | Build des images des sites |
| GHCR | Registry des images de la plateforme et des sites (paquets privés) |
| Resend | Envoi des emails (SMTP) |

## Stack technique

| Couche | Choix |
|---|---|
| Frontend | Next.js (App Router), TypeScript, Tailwind CSS, shadcn/ui, TanStack Query, React Hook Form + Zod, Phosphor Icons (Fill), polices Bricolage Grotesque + Geist Mono |
| API et worker | NestJS, Prisma, BullMQ, nestjs-pino, prom-client, OpenTelemetry SDK, `@kubernetes/client-node` (lecture des CRs), Octokit |
| Contrats | Schémas Zod partagés (`packages/contracts`), OpenAPI généré par l'API |
| Opérateur | Go, kubebuilder, controller-runtime, envtest + Ginkgo |
| Données | PostgreSQL (CloudNativePG), Redis |
| Infra | k3s, Helm (chart de la plateforme), ArgoCD (ApplicationSet), Traefik, Cilium (CiliumNetworkPolicy), ESO + Infisical |
| CI/CD | GitHub Actions (monorepo et `khoster-builds`), Renovate |
| Observabilité | Prometheus, Grafana, Loki, Tempo, Alloy (OTLP) |

Versions : dernière LTS de Node, dernière version stable de Go et des frameworks au démarrage du projet. Renovate les maintient ensuite.

## Repos

### `khoster` (monorepo de la plateforme)

```
khoster/
├── CLAUDE.md
├── apps/
│   ├── web/                 Next.js
│   ├── api/                 NestJS ; src/main.ts (API) et src/worker.ts (worker)
│   └── operator/            Go, projet kubebuilder (api/v1alpha1, internal/controller)
├── packages/
│   └── contracts/           Schémas Zod et types partagés web/api
├── deploy/
│   └── chart/               Chart Helm : web, api, worker, operator, redis, Cluster CNPG,
│                            CRDs, RBAC, ServiceMonitors, CiliumNetworkPolicies, ExternalSecrets
├── docs/
│   ├── specs/
│   └── adr/
├── docker-compose.yaml      Dev local : Postgres, Redis, Mailpit, Garage
├── pnpm-workspace.yaml
└── .github/workflows/       Lint, tests, build et push des images sur GHCR
```

Les CRDs sont dans `templates/` du chart plutôt que dans `crds/`, parce que Helm ne met jamais à jour le dossier `crds/`. ArgoCD les applique en `ServerSideApply`.

### `khoster-builds` (alimenté par la plateforme)

Code des sites des utilisateurs, une PR par release. Détails dans [03-build-pipeline.md](03-build-pipeline.md).

### `khoster-gitops` (alimenté par la plateforme)

```
khoster-gitops/
└── tenants/
    └── alice/
        ├── tenant.yaml        CR Tenant (cluster-scoped)
        └── apps/
            ├── portfolio.yaml CR App (namespace tenant-alice)
            └── blog.yaml
```

Seule la GitHub App y écrit. Un humain n'y touche qu'en cas d'incident.

### `k3s-project` (repo homelab existant)

Il reçoit un nouveau groupe `kubernetes/khoster/` : l'Application de la plateforme, l'ApplicationSet des tenants et les AppProjects. Voir [ADR 0012](../adr/0012-deploiement-de-la-plateforme.md).

## Flux de bout en bout

### Invitation

1. L'admin appelle `POST /api/invitations`. L'API crée l'invitation (token haché en base) et met un job `send-email` dans la file.
2. Le worker rend le template React Email et l'envoie via Resend.
3. Alice ouvre le lien. `POST /api/auth/register` vérifie le token (non expiré, non utilisé), crée l'utilisateur et le marque utilisé.
4. Un job `create-tenant` (file `gitops`) committe `tenants/alice/tenant.yaml` dans `khoster-gitops`. L'ApplicationSet détecte le nouveau dossier à son prochain passage (environ 3 min), crée l'Application `tenant-alice`, et l'opérateur crée le namespace. Tout cela se fait bien avant la première approbation : le délai de découverte de l'ApplicationSet ne pèse donc jamais sur le délai « approbation → en ligne ».

### Release, de l'upload au site en ligne

1. `POST /api/apps/:id/releases` (multipart, zip ≤ 50 Mo). L'API envoie le zip en flux vers Garage, crée la release `UPLOADED` et met un job `process-upload` dans la file.
2. Le worker télécharge le zip, le valide (voir [03-build-pipeline.md](03-build-pipeline.md)) et pousse les fichiers sur une branche via l'API Git Data de GitHub (blobs, tree, commit). Il ouvre une PR, supprime le zip de Garage et passe la release à `BUILDING`.
3. La CI de `khoster-builds` build l'image et la pousse sur GHCR. Le webhook `workflow_run` arrive sur `POST /api/webhooks/github` (signature HMAC vérifiée). L'API enregistre le digest et passe la release à `AWAITING_APPROVAL`, puis le worker notifie l'admin.
4. L'admin approuve (`POST /api/releases/:id/approve`). Un job `approve-release` sur une file de concurrence 1 merge la PR, pose le tag Git, écrit `apps/<app>.yaml` dans `khoster-gitops` avec l'image épinglée par digest, puis demande un refresh de l'Application ArgoCD du tenant. La release passe à `DEPLOYING`.
5. ArgoCD synchronise la CR `App` et l'opérateur la réconcilie.
6. Le job répétable `reconcile-releases` du worker lit toutes les 15 s la CR `App` de chaque release `DEPLOYING` (lecture seule, pas de watch : un seul mécanisme, sans connexion longue à maintenir). Quand `.status.observedImage` correspond au digest et que la condition `Ready` de la génération courante est vraie, la release passe à `LIVE`, la précédente à `SUPERSEDED`, et l'utilisateur reçoit un email. Une raison `RolloutFailed` (ou un refus définitif de l'opérateur), ou 10 min sans aboutir, donne `DEPLOY_FAILED`.

### Rollback

`POST /api/releases/:id/rollback` (propriétaire ou admin) sur une release `SUPERSEDED` crée une release `APPROVED` qui reprend son image et son tag Git. Le job `approve-release` réécrit la CR avec ce digest sans rien merger, puis `reconcile-releases` la suit comme toute autre. Pas de build ni de relecture : l'image a déjà été relue. Une release ouverte est annulée comme par un upload, ou le rollback attend la fin d'un déploiement (409).

### Suppression d'une app

L'API marque la ligne supprimée (soft delete) et annule une release en attente ; une release en cours de déploiement doit finir avant (409), sinon `approve-release` réécrirait la CR. Le job `delete-app` de la file `gitops` supprime ensuite `apps/<app>.yaml` de `khoster-gitops` et rafraîchit l'Application du tenant. ArgoCD prune la CR `App`, et les ressources possédées sont supprimées par le garbage collector grâce aux `ownerReferences`.

## Communications

| De → vers | Moyen |
|---|---|
| Navigateur → web, api | HTTPS, même origine (`khoster.mdlmr.fr`, `/api` routé par l'Ingress) : pas de CORS |
| api ↔ worker | BullMQ sur Redis |
| api, worker → PostgreSQL | Prisma |
| worker → GitHub | API REST (Octokit), token d'installation de la GitHub App |
| GitHub → api | Webhooks signés (`X-Hub-Signature-256`) |
| worker → ArgoCD | API ArgoCD interne (`http://argocd-server.argocd.svc`, le serveur tourne en `server.insecure`), token du rôle `khoster-worker` du projet `khoster-tenants`, limité à `get` : un refresh est un `GET ?refresh=normal` |
| api, worker → Kubernetes | Lecture seule (ServiceAccount `khoster-api`) : `list` des `ingresses` (vérification des hostnames), `get` des `apps.khoster.mdlmr.fr` (`reconcile-releases`) |
| api → Infisical | API REST (`eu.infisical.com`, timeout 10 s), identité de l'API sur le projet `khoster-tenants` : écriture des secrets des apps pendant la requête (ADR 0016) |
| ESO → Infisical | `ClusterSecretStore` `infisical-tenants`, limité aux namespaces des tenants ; `ExternalSecret` créé par l'opérateur |
| api → Loki | LogQL HTTP (`http://loki.monitoring.svc:3100`, timeout 10 s) avec le namespace et les pods de l'app imposés côté serveur ; règle `khoster-api-to-loki` du namespace `monitoring` côté homelab |
| api → Prometheus | PromQL HTTP (`http://kube-prometheus-stack-prometheus.monitoring.svc:9090`, timeout 10 s), requêtes construites par l'API seule (`activityQueries`) : cAdvisor pour les pods de l'app, Traefik pour son Service. Agrégats seulement, ni IP ni visiteurs uniques (v2) ; règle `khoster-api-to-prometheus` |
| api, worker → Alloy | Traces OTLP sur HTTP (`http://alloy.monitoring.svc:4318`) ; règle `khoster-to-alloy` |
| ArgoCD → cluster | Application des CRs depuis `khoster-gitops` |
| operator → Kubernetes | controller-runtime |

## Délais

ArgoCD interroge les repos toutes les 3 minutes par défaut. Le worker déclenche donc un refresh explicite après chaque commit GitOps. Il n'y a pas de webhook GitHub vers ArgoCD : son UI est derrière Cloudflare Access.

## Écritures concurrentes dans `khoster-gitops`

Tous les commits passent par la file `gitops` (concurrence 1). L'API Contents de GitHub exige en plus le `sha` du fichier modifié : en cas de conflit, le job relit le fichier puis réessaie.

## Évolutions envisagées

- Postgres à 2 instances (une par nœud) quand les ressources le permettent.
- `api` à 2 répliques : déjà sans état, il suffit d'ajouter un PodDisruptionBudget.
- Métriques par app (v2) : même modèle que les logs, avec un proxy PromQL dans l'API.
- Si un jour il faut accueillir du code non relu : runtime sandboxé (gVisor) et nœud dédié aux tenants.
