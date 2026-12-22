# Ingénierie : conventions, tests, CI, dev local

## Langues

- Code, commentaires, noms de commits et de branches : anglais.
- Docs de `docs/` : français (comme le homelab).
- Échanges avec l'utilisateur : français.

## Git

- Conventional commits : `type(scope): description`, scopes = `web`, `api`, `worker`, `operator`, `chart`, `contracts`, `docs`, `ci`.
- Un commit par sujet, une PR par tâche de la roadmap.
- Pas de trailer `Co-Authored-By: Claude` (règle reprise du homelab).
- `main` est protégée : PR obligatoire, CI verte obligatoire.

## TypeScript (web, api, contracts)

- pnpm workspaces. Pas de Turborepo tant que les temps de CI ne le justifient pas.
- `strict: true`, pas de `any` explicite, ESLint + Prettier, configuration commune à la racine.
- Les schémas Zod de `packages/contracts` sont la source unique des formes de requête et de réponse. L'API valide avec, le front les réutilise dans ses formulaires.
- API : un module NestJS par domaine (`auth`, `users`, `invitations`, `apps`, `releases`, `review`, `webhooks`, `logs`, `audit`, `notifications`). Les contrôleurs sont fins, la logique vit dans les services, et Prisma n'est appelé que depuis les services ou les repositories.
- Erreurs : exceptions NestJS typées, format de réponse unique `{ error: { code, message, details? } }`.
- Logs : nestjs-pino en JSON, avec `traceId`, `userId` et `releaseId` quand ils existent. Jamais de token, mot de passe ou valeur secrète.

## Go (operator)

- Structure kubebuilder standard, `gofmt`, `golangci-lint`.
- La construction des objets Kubernetes passe par des fonctions pures (`buildDeployment(app) *appsv1.Deployment`), testées sans cluster.
- Réconciliation idempotente via `controllerutil.CreateOrUpdate`, ownerReferences sur tout objet créé, conditions standard (`meta.SetStatusCondition`).

## Tests

| Niveau | Outil | Périmètre |
|---|---|---|
| Unitaires TS | Vitest | Services, table de transitions des releases, validation des zips (fixtures malveillantes : zip-slip, zip bomb, symlink) |
| Intégration API | Vitest + Testcontainers (Postgres, Redis) + Supertest | Routes, autorisation (matrice anonyme / autre utilisateur / propriétaire / admin), webhooks signés |
| GitHub | Faux Octokit en mémoire | Les tests n'appellent jamais GitHub |
| Front | Vitest + Testing Library pour les composants à logique, Playwright pour le parcours principal | |
| Opérateur | Tests unitaires Go, envtest + Ginkgo | Voir [02-operator.md](02-operator.md) |
| Bout en bout | k3d + script | CR appliquée → URL qui répond ; isolation réseau entre tenants |

Règle : toute logique non triviale (transition, validation, autorisation) arrive avec son test dans la même PR. Pas d'objectif de couverture chiffré.

## CI (monorepo)

- Sur PR : lint, typecheck, tests unitaires et d'intégration, `go test` + envtest, `helm lint` + `helm template` + kubeconform, gitleaks, build des images sans push.
- Sur `main` : build et push sur GHCR (`ghcr.io/mathisdlmr/khoster-{web,api,operator}:sha-<sha>`), scan Trivy.
- Le déploiement n'est pas automatique : une PR sur le repo homelab bumpe le tag dans `valueFiles/khoster.yaml` (règle du homelab : un merge = un déploiement, toujours relu).

## Dev local

- `docker-compose.yaml` : Postgres, Redis, Mailpit (UI sur `:8025`), Garage (voir [ADR 0013](../adr/0013-garage-en-dev-local.md)), initialisé une fois par `dev/garage-init.sh`.
- `pnpm dev` lance web, api et worker en mode watch.
- GitHub : une GitHub App de dev séparée, installée sur des repos `khoster-builds-dev` et `khoster-gitops-dev`. Les webhooks arrivent via smee.io ou `gh webhook forward`.
- Opérateur : `make test` (envtest) au quotidien, et un cluster k3d jetable (`make k3d-up`) avec ArgoCD et Traefik pour les tests de bout en bout.
- Un fichier `.env.example` liste toutes les variables ; le `.env` est gitignoré.

## Observabilité de la plateforme

| Signal | Mise en œuvre |
|---|---|
| Logs | JSON sur stdout, collectés par Alloy vers Loki |
| Métriques | `/metrics` (prom-client pour api et worker, controller-runtime pour l'opérateur), `ServiceMonitor` dans le chart |
| Traces | OpenTelemetry (`apps/api/src/tracing.ts`), OTLP sur HTTP vers `alloy.monitoring.svc:4318`, puis Tempo. Spans HTTP (nommés par motif de route), Postgres, Redis (commande seule, sans clé : elles contiennent des emails) et `fetch` sortants. `bullmq-otel` propage le contexte dans les jobs : une trace va de la requête au worker. `traceId` dans chaque ligne de log. Nest 12 étant en ESM, les instrumentations Express et Nest ne s'appliquent pas |
| Dashboards | JSON dans le repo homelab (`grafana-dashboards/dashboards/Khoster/`) |
| Alertes | `PrometheusRule` et dashboards dans le chart Khoster, alertes vers Slack par l'`AlertmanagerConfig` du homelab |

Métriques métier (préfixe `khoster_`, `apps/api/src/metrics.ts`) :
- jobs BullMQ, par file, nom de job et template d'email : `jobs_completed_total`, `job_failures_total{final}` (`final="true"` : plus aucune tentative), `job_duration_seconds` ;
- `queue_jobs{queue,state}` et `releases{status}`, `release_oldest_seconds{status}` (temps depuis le dernier changement), lus à chaque scrape par le worker seul ;
- `release_phase_duration_seconds{phase}` : temps passé dans un statut, observé quand la release le quitte ;
- `http_request_duration_seconds{method,route,status}` : le motif de route (`/api/apps/:id`), jamais l'URL brute ;
- `github_api_errors_total{status}`, `github_rate_limit_remaining` ;
- côté opérateur, `controller_runtime_reconcile_errors_total` (fournie).

Alertes (`deploy/chart/rules/khoster.rules.yaml`, testées par `promtool test rules` en CI) :
- composant absent ou qui ne répond plus (API, worker, opérateur), Postgres indisponible ;
- plus de 5 % de 5xx sur l'API pendant 10 min ;
- tout job en échec définitif (file, job et template d'email dans l'alerte), file qui ne se vide plus, quota GitHub bas ;
- release bloquée : `DEPLOYING` depuis 15 min, `APPROVED` depuis 10 min, `UPLOADED`/`VALIDATING` depuis 30 min, `BUILDING` depuis 1 h ;
- erreurs de réconciliation de l'opérateur pendant 10 min ;
- dernier backup Postgres réussi il y a plus de 26 h, archivage des WAL en échec.

Dashboards Grafana (dossier « Khoster ») : Plateforme, Postgres, Opérateur, Sites. Générés par `deploy/chart/dashboards/generate.py` (ne jamais éditer le JSON), livrés en ConfigMaps lues par le sidecar Grafana.

## Claude Code

- Le `CLAUDE.md` racine reste court : vision en 5 lignes, carte de `docs/`, règles transverses (langues, commits, sous-agents pour les tâches unitaires, ne jamais pousser sans accord).
- Chaque app (`apps/web`, `apps/api`, `apps/operator`, `deploy/chart`) a son `CLAUDE.md` : commandes, structure, pièges.
- Règles ciblées dans `.claude/rules/` avec un filtre de chemins (`api-conventions.md` sur `apps/api/**`, etc.).
- Une décision d'architecture nouvelle ou modifiée donne un nouvel ADR dans `docs/adr/`.
