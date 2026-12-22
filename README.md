# Khoster

Khoster est un PaaS multi-tenant minimal qui tourne sur un homelab k3s. Un proche invité dépose le zip de son site. Une CI GitHub en fait une image, l'admin relit la pull request et approuve, puis la plateforme publie le site sur `<app>-<user>.mdlmr.fr`.

Le projet a deux objectifs de même poids : un produit utilisé pour de vrai, et une vitrine d'ingénierie proche d'une prod d'entreprise (GitOps, opérateur Kubernetes, observabilité, tests à tous les niveaux).

La documentation complète, en français, est dans [`docs/`](docs/README.md) : produit, architecture, opérateur, pipeline de build, modèle de données, sécurité, conventions et décisions (ADR).

## Architecture

```mermaid
flowchart LR
  user([Utilisateur])
  visitor([Visiteur])
  subgraph edge[Cloudflare et Traefik]
    platform["khoster.mdlmr.fr"]
    sites["{app}-{user}.mdlmr.fr"]
  end
  subgraph ns[namespace khoster]
    web[web<br/>Next.js]
    api[api<br/>NestJS]
    worker[worker<br/>NestJS, BullMQ]
    pg[(PostgreSQL<br/>CloudNativePG)]
    redis[(Redis<br/>files BullMQ)]
    operator[operator<br/>Go, kubebuilder]
  end
  subgraph gh[GitHub]
    builds[khoster-builds<br/>PR et CI de build]
    gitops[khoster-gitops<br/>CRs Tenant et App]
    ghcr[(GHCR)]
  end
  subgraph cluster[outils du homelab]
    argocd[ArgoCD]
    eso[External Secrets<br/>+ Infisical]
    obs[Prometheus, Loki,<br/>Tempo, Alloy, Grafana]
    garage[(Garage S3)]
  end
  tenant["namespace tenant-{user}<br/>Deployment, Service, Ingress,<br/>CiliumNetworkPolicy"]

  user --> platform --> web & api
  visitor --> sites --> tenant
  api --> pg & redis & garage
  worker --> redis & pg & garage
  worker -- "PR, merge, tag" --> builds
  builds -- "image" --> ghcr
  builds -- "webhook workflow_run" --> api
  worker -- "commits" --> gitops
  argocd -- "sync" --> gitops
  argocd -- "CRs" --> operator
  operator --> tenant
  eso -- "secrets des apps" --> tenant
  api -- "logs, activité" --> obs
  api -. ".status des CRs (lecture seule)" .-> operator
```

L'API n'écrit jamais dans le cluster. Elle committe l'état désiré dans `khoster-gitops`, ArgoCD l'applique sous forme de CRs `Tenant` et `App`, et l'opérateur les transforme en ressources Kubernetes. En retour, l'API ne lit que le `.status` des CRs.

### D'un zip à un site en ligne

```mermaid
sequenceDiagram
  actor U as Utilisateur
  participant A as api
  participant W as worker
  participant B as khoster-builds
  actor R as Admin
  participant G as khoster-gitops
  participant K as ArgoCD et opérateur
  U->>A: dépose le zip (≤ 50 Mo)
  A->>W: job process-upload
  W->>W: valide le zip (zip-slip, bombe, liens)
  W->>B: branche et pull request
  B-->>A: webhook : build terminé, digest
  A->>R: email : release à relire
  R->>A: approuve
  A->>W: job approve-release
  W->>B: merge et tag
  W->>G: apps/{app}.yaml, image épinglée par digest
  K->>K: sync, puis Deployment, Service, Ingress
  W->>K: reconcile-releases lit la CR toutes les 15 s
  W->>U: email : site en ligne
```

Un statut de release ne change que par une table de transitions. Chaque transition écrit son évènement de timeline dans la même transaction (spec [03](docs/specs/03-build-pipeline.md)).

## Les applications

### `apps/web` : le dashboard (Next.js)

- Pages utilisateur : apps, page d'une app (releases, variables de build et de runtime, secrets, activité, logs, rollback, suppression), mon compte (appareils connectés).
- Pages admin : releases à relire, utilisateurs (invitations, désactivation, suppression), journal d'audit.
- TanStack Query, react-hook-form, schémas Zod partagés avec l'API (`packages/contracts`). L'access token reste en mémoire, le refresh token dans un cookie `__Host-` HttpOnly.

### `apps/api` : l'API et le worker (NestJS)

Une seule image, deux points d'entrée. L'API sert le REST sous `/api`. Le worker traite les jobs BullMQ et n'ouvre que son port de métriques.

| File | Jobs | Rôle |
|---|---|---|
| `releases` | `process-upload` | Valide le zip, pousse les fichiers sur une branche, ouvre la PR |
| | `record-build` | Lit le digest de l'image quand la CI a fini (déclenché par le webhook) |
| | `close-release` | Ferme la PR d'une release annulée ou refusée |
| | `reconcile-releases` | Planifié toutes les 15 s : `DEPLOYING` → `LIVE` ou `DEPLOY_FAILED`, relance des releases bloquées |
| `gitops` (concurrence 1) | `create-tenant` | Écrit `tenants/<user>/tenant.yaml` |
| | `approve-release` | Merge, tag, écrit la CR `App` (ou la réécrit pour un rollback) |
| | `delete-app`, `delete-account` | Retirent les fichiers d'une app ou d'un tenant, anonymisent l'audit d'un compte supprimé |
| `notifications` | `send-email` | Rend un template React Email et l'envoie (Resend en prod, Mailpit en dev) |

Tous les commits dans `khoster-gitops` passent par la file `gitops` : un job relit l'état au lieu de faire confiance à ses données et n'écrit pas un fichier identique, il peut donc être rejoué sans effet.

### `apps/operator` : l'opérateur (Go, kubebuilder)

- `Tenant` (cluster) : namespace `tenant-<user>` en PSS restricted, ResourceQuota, LimitRange et `CiliumNetworkPolicy` d'isolation. Entrées depuis Traefik seulement, sorties vers le DNS et Internet seulement.
- `App` (namespacée) : Deployment non root en système de fichiers en lecture seule, Service, Ingress et, si l'app a des secrets, un `ExternalSecret` lu dans le projet Infisical des tenants.
- Il met à jour le `.status` (image observée, condition `Ready` par génération), ne touche qu'aux objets qui portent son label et ne lit jamais un `Secret`.

## Intégrations

**GitHub**
- Une GitHub App, seul client GitHub de la plateforme, avec un timeout de 30 s par appel.
- `khoster-builds` reçoit une PR par release ; sa CI construit l'image (templates static, React, Next.js) et la pousse sur GHCR.
- Le webhook `workflow_run` est authentifié par HMAC sur le corps brut.
- `khoster-gitops` porte les CRs, que l'ApplicationSet `khoster-tenants` d'ArgoCD synchronise.

**Outils du cluster**

| Outil | Usage |
|---|---|
| ArgoCD | Déploie la plateforme (chart `deploy/chart`) et un Application par tenant |
| CloudNativePG | Postgres 18, backups barman vers Garage S3 |
| External Secrets + Infisical | Secrets de la plateforme ; secrets des apps dans le projet `khoster-tenants`, écrits par l'API pendant la requête et jamais par une file ([ADR 0016](docs/adr/0016-projet-infisical-des-tenants.md)) |
| Garage S3 | Zips déposés (temporaires) et backups Postgres |
| Prometheus | Métriques `khoster_*` (jobs, files, releases, HTTP, GitHub), alertes vers Slack, activité des sites (cAdvisor, Traefik) |
| Loki | Logs JSON de la plateforme, logs des sites lus par l'API |
| Tempo, Alloy | Traces OpenTelemetry, de la requête HTTP au job du worker (contexte propagé dans BullMQ) |
| Grafana | Dashboards Plateforme, Postgres, Opérateur, Sites (générés par `deploy/chart/dashboards/generate.py`) |

Chaque nuit, un CronJob vérifie l'isolation réseau entre deux tenants réservés : il tente de joindre l'autre tenant, la plateforme, le monitoring, l'API Kubernetes et le réseau du homelab ([`deploy/netcheck`](deploy/netcheck)).

## Développer

```sh
docker compose up -d     # Postgres, Redis, Mailpit (:8025), Garage S3 (:3900)
./dev/garage-init.sh     # une fois, après le premier démarrage
pnpm install
pnpm --filter api prisma migrate deploy
pnpm dev                 # web :3000, api :3001, worker
pnpm lint && pnpm typecheck && pnpm test
make -C apps/operator test
pnpm test:e2e            # Playwright, compose démarré
```

| Chemin | Contenu |
|---|---|
| `apps/web`, `apps/api`, `apps/operator` | Les trois applications, chacune avec son `CLAUDE.md` (commandes, structure, pièges) |
| `packages/contracts` | Schémas Zod partagés web et API |
| `packages/emails` | Templates React Email |
| `deploy/chart` | Chart Helm de la plateforme, dashboards et règles d'alerte |
| `deploy/netcheck` | Test d'isolation réseau des tenants |
| `docs/` | Specs, ADR, design system |

La CI lance lint, typecheck, tests unitaires et d'intégration (Testcontainers), Playwright, les tests de l'opérateur (envtest), les tests des alertes (promtool), Trivy sur les images et gitleaks.
