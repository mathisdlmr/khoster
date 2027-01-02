# Khoster

[![CI](https://github.com/mathisdlmr/khoster/actions/workflows/ci.yaml/badge.svg?branch=main)](https://github.com/mathisdlmr/khoster/actions/workflows/ci.yaml)

**Une plateforme d'hébergement auto-hébergée : mes proches déposent le zip de leur site, Khoster le met en ligne.**

Pas besoin de connaître Git, Docker ou Kubernetes. Khoster construit l'image, je relis le code, et le site est publié sur `<app>-<user>.mdlmr.fr`. Le tout tourne chez moi, sur un cluster k3s.

Le projet a deux objectifs : un produit utilisé pour de vrai, et un terrain d'ingénierie proche d'une production d'entreprise (GitOps, opérateur Kubernetes, isolation multi-tenant, observabilité).

## Ce que ça fait

- **Déployer un site** statique, React ou Next.js à partir d'un simple zip.
- **Relire avant de publier** : chaque version ouvre une pull request, et rien n'est mis en ligne sans approbation.
- **Revenir en arrière** vers une version précédente, sans nouveau build.
- **Configurer son app** : variables et secrets, modifiables depuis le dashboard.
- **Suivre son site** : logs, trafic, CPU, mémoire et historique des versions.
- **Administrer** : invitations par email, quotas par utilisateur, journal d'audit.

## Comment ça marche

![Les rôles de Khoster, GitHub, ArgoCD et de l'opérateur, du dépôt du zip au site en ligne](docs/design/schemas/01-qui-fait-quoi.png)

1. L'utilisateur dépose un zip. Khoster le valide et ouvre une pull request dans un dépôt privé.
2. GitHub Actions construit l'image et la pousse sur GHCR.
3. L'admin relit le code et approuve.
4. Khoster écrit l'état voulu dans un dépôt GitOps, qu'ArgoCD applique au cluster.
5. L'opérateur Kubernetes crée tout ce qu'il faut pour servir le site.

**L'API n'écrit jamais dans le cluster.** Elle décrit ce qu'elle veut dans Git et ne lit en retour que le statut du déploiement.

## Le backend

![Architecture du backend : API, files Redis, worker, PostgreSQL et services externes](docs/design/schemas/02-backend.png)

L'API et le worker partagent la même image NestJS. L'API répond aux requêtes et met le travail lent en file. Le worker traite les zips, parle à GitHub et envoie les emails.

Autres schémas, à ouvrir dans [Excalidraw](https://excalidraw.com) : [parcours d'une release](docs/design/schemas/03-parcours-release.excalidraw), [statuts d'une release](docs/design/schemas/04-statuts-release.excalidraw), [GitOps et opérateur](docs/design/schemas/05-gitops-operateur.excalidraw).

## Stack technique

| Domaine | Technologies |
|---|---|
| Frontend | Next.js 16, React 19, TypeScript, Tailwind CSS 4, shadcn/ui, TanStack Query |
| Backend | NestJS 12, Prisma 7, BullMQ, Zod (schémas partagés avec le front), React Email |
| Opérateur | Go, Kubebuilder, controller-runtime |
| Données | PostgreSQL 18 (CloudNativePG), Redis, Garage (stockage S3) |
| Infrastructure | k3s, Helm, ArgoCD, Traefik, Cilium, Cloudflare Tunnel |
| Secrets | Infisical, External Secrets Operator |
| Observabilité | Prometheus, Grafana, Loki, Tempo, Alloy, OpenTelemetry |
| Tests | Vitest, Testcontainers, Playwright, Ginkgo et envtest |
| CI | GitHub Actions, Trivy, gitleaks |

## Quelques choix techniques

- **Un opérateur Kubernetes maison.** Deux ressources, `Tenant` et `App`, suffisent à décrire un utilisateur et ses sites. L'opérateur en déduit le reste et corrige les écarts.
- **Une isolation par utilisateur.** Chacun a son namespace, avec Pod Security `restricted`, des quotas et une politique réseau qui le coupe des autres. Les sites tournent sans root, en système de fichiers en lecture seule.
- **Des images fixées par digest.** Ce qui est en ligne est exactement ce qui a été relu.
- **Des jobs rejouables.** Un job interrompu reprend sans créer de doublon, et les déploiements bloqués sont relancés automatiquement.
- **Des sessions protégées.** Mots de passe en argon2id, refresh tokens à usage unique, et toute la session révoquée si un ancien token réapparaît.
- **Des traces de bout en bout.** Une même trace OpenTelemetry suit la requête HTTP jusqu'au job du worker.

## Lancer le projet en local

Il faut Docker, Node.js 22 ou plus et pnpm.

```sh
cp .env.example .env
docker compose up -d     # Postgres, Redis, Mailpit (:8025), Garage S3 (:3900)
./dev/garage-init.sh     # une fois, après le premier démarrage
pnpm install
pnpm --filter api prisma migrate deploy
pnpm dev                 # web :3000, api :3001, worker
```

Le dashboard et les comptes fonctionnent ainsi. Construire et déployer un site demande en plus une GitHub App et un cluster.

```sh
pnpm lint && pnpm typecheck && pnpm test
pnpm test:e2e                # Playwright, avec docker compose démarré
make -C apps/operator test   # Go
```

## Organisation du dépôt

| Chemin | Contenu |
|---|---|
| [`apps/web`](apps/web) | Dashboard Next.js |
| [`apps/api`](apps/api) | API et worker NestJS |
| [`apps/operator`](apps/operator) | Opérateur Kubernetes en Go |
| [`packages/contracts`](packages/contracts) | Schémas Zod partagés entre le front et l'API |
| [`packages/emails`](packages/emails) | Modèles d'emails |
| [`deploy/chart`](deploy/chart) | Chart Helm, dashboards Grafana et alertes |
| [`docs`](docs/README.md) | Spécifications détaillées : produit, architecture, sécurité, pipeline de build |
