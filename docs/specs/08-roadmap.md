# Roadmap

Chaque milestone livre quelque chose qui fonctionne de bout en bout. Les milestones seront découpés en tâches (une tâche = une PR) au moment de les démarrer, avec le skill de planification.

## M0 : fondations

- Monorepo : pnpm workspaces, `apps/web`, `apps/api`, `apps/operator` (kubebuilder init), `packages/contracts`.
- `docker-compose.yaml` (Postgres, Redis, Mailpit, MinIO), `.env.example`.
- CI : lint, typecheck, tests, gitleaks.
- `CLAUDE.md` racine et par app, `docs/` copié depuis le cadrage.

Fini quand : `pnpm dev` lance une page web qui affiche la réponse de `GET /api/health`, et la CI est verte.

## M1 : comptes et invitations

- Prisma : `users`, `invitations`, `refresh_tokens`, `password_resets`, `audit_logs`.
- Auth JWT + refresh rotatif, rate limiting, CLI `create-admin`.
- Worker BullMQ + templates React Email + envoi SMTP (Mailpit en local).
- Pages : login, acceptation d'invitation, mot de passe oublié, admin > utilisateurs.

Fini quand : l'admin invite une adresse, le mail arrive dans Mailpit, le compte se crée et la connexion tient après expiration de l'access token.

## M2 : opérateur

- CRDs `Tenant` et `App`, contrôleurs, conditions, Events.
- Tests unitaires et envtest.
- Repo `khoster-gitops` créé à la main. Dans le homelab : AppProject `khoster-tenants`, ApplicationSet, health checks Lua.
- Déploiement de l'opérateur seul sur le homelab (chart minimal).

Fini quand : un `tenant.yaml` et un `apps/hello.yaml` (image nginx-unprivileged) committés à la main donnent `hello-test.mdlmr.fr` en ligne, et un pod d'un autre tenant ne peut pas le joindre en direct.

## M3 : la plateforme sur le cluster

- Opérateur CloudNativePG dans le groupe `infra` du homelab, Cluster `khoster-db` avec backups Garage.
- Chart complet : web, api, worker, redis, ExternalSecrets, NetworkPolicies, ServiceMonitors.
- Application `khoster` dans le homelab, Ingress `khoster.mdlmr.fr`.
- Traefik doit trust les `forwarding headers` de Cloudflared pour que mon backend dans kube puisse bien voir les IPs client... et pas juste l'IP de Cloudflare
- Build et push des images sur GHCR en CI.

Fini quand : M1 fonctionne sur `khoster.mdlmr.fr` avec de vrais emails Resend, et une restauration de Postgres depuis Garage a été testée.

## M4 : de l'upload au build

- Tables `apps`, `releases`, `release_events`, `env_vars` (sans secrets), `webhook_deliveries`.
- Création d'app, upload, validation du zip, push PR via la GitHub App.
- Repo `khoster-builds` : templates des trois types, workflow `build.yaml`.
- Webhook `workflow_run`, statuts jusqu'à `AWAITING_APPROVAL`, timeline dans l'UI.
- Job `create-tenant` : commit de `tenant.yaml` à la création du compte (rattrapage pour les comptes créés en M1).

Fini quand : la création d'un compte fait apparaître son namespace `tenant-<slug>`, un zip React passe de l'upload à `AWAITING_APPROVAL` avec une image dans GHCR, et un zip piégé (zip-slip) est rejeté.

## M5 : de l'approbation au site en ligne

- File d'approbation admin, approuver / refuser.
- Job `approve-release` : merge, tag, commit GitOps, refresh ArgoCD.
- Watch des CRs côté API, passage à `LIVE` ou `DEPLOY_FAILED`.
- Emails de notification, job `reconcile-releases`.

Fini quand : le parcours principal du PRD fonctionne de bout en bout sans `kubectl`. C'est la version de démonstration.

## M6 : exploitation

- Rollback.
- Variables secrètes via Infisical + ExternalSecret.
- Logs dans le dashboard (proxy Loki).
- Suppression d'app et de compte, sessions actives, journal d'audit dans l'UI.

## M7 : observabilité et durcissement

- Traces bout en bout (API → worker → GitHub), dashboards Grafana, alertes, à la fois pour la supervision en tant qu'admin (comment va l'API ? La postgres ? Les jobs) que pour les apps des Clients (dans l'idée de à terme, pouvoir fournir des métriques à chaque client sur chacun de ses services dans l'UI : combien de visite sur un site web ? Avec leurs IPs afin de pouvoir voir le nombre de visisteurs, consommation ram et cpu, etc.).
- Jobs BullMQ : un job qui a épuisé toutes ses tentatives doit être repérable et alerter, avec sa file et son nom (et le template pour un email). Métriques par file et par nom de job (terminés, échecs par tentative, échecs définitifs, durée, profondeur de file), alerte sur tout échec définitif. Les logs d'échec existent déjà (`LoggedWorkerHost`, champs `queue`, `job`, `attempt`, `attempts`) : alerte Loki possible en attendant les métriques.
- Test automatisé d'isolation réseau.
- Revue de sécurité complète (agent `security-auditor`), scan Trivy bloquant.
- Schéma d'architecture final et README du projet.
  - Avec notamment un focus sur chaque app (web, api (notamment les différents workers déployés et leurs tâches), operator), mais aussi sur l'intégration avec d'autres outils (GitHub d'une part, les outils déployés dans Kubernetes d'autre part)

## Backlog v2

Voir la section v2 du [PRD](00-prd.md) : métriques par app, Slack, quotas dans l'UI, 2FA, tokens API, bases de données à la demande, scale-to-zero, Next.js standalone, nettoyage GHCR, connexion d'un repo GitHub.
