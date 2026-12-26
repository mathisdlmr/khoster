# apps/api : API et worker (NestJS)

Une seule image, deux points d'entrée : `src/main.ts` (API REST, préfixe `/api`, port `API_PORT`, 3001 par défaut) et `src/worker.ts` (jobs BullMQ, contexte d'application sans HTTP). Specs : `docs/specs/01-architecture.md`, `04-data-model.md`, `05-security.md`. Conventions : `.claude/rules/api-conventions.md`.

## Commandes

```sh
pnpm --filter api dev        # build watch + api + worker (crée ../../.env depuis .env.example s'il manque)
pnpm --filter api test       # Vitest, unitaires + intégration (*.int.test.ts, Docker requis)
pnpm --filter api typecheck
pnpm --filter api build      # prisma generate + nest build → dist/
pnpm --filter api cli create-admin --email <email> [--slug <slug>] [--name <nom>]   # premier admin, mot de passe affiché une fois, tenant mis en file
pnpm --filter api cli backfill-tenants   # met en file le tenant de chaque compte (idempotent)
pnpm --filter api prisma migrate dev --name <nom>   # nouvelle migration (Postgres du compose démarré)
docker build -f apps/api/Dockerfile -t khoster-api:dev .   # image (depuis la racine) : api, worker, CLI et migrations
```

## Structure

```
src/
  main.ts            point d'entrée API
  tracing.ts         OpenTelemetry, importé en premier par main.ts et worker.ts (coupé si OTEL_EXPORTER_OTLP_ENDPOINT est vide)
  app.setup.ts       préfixe /api et trust proxy, partagés par main.ts et les tests
  cli.ts             commandes d'admin (create-admin)
  worker.ts          point d'entrée worker
  app.module.ts      modules HTTP
  worker.module.ts   processors BullMQ
  config.ts          variables d'env validées par Zod, injectées via le token CONFIG
  logging.ts         nestjs-pino (JSON, en-têtes d'auth masqués)
  common/            filtre d'erreurs global, ZodValidationPipe
  prisma/            PrismaService (module global)
  redis.ts           client Redis (rate limiting), token REDIS
  auth/              login, refresh, logout, guards globaux, rate limiter, cookie de refresh
  users/             UsersService (toSessionUser, createAdmin), admin : liste, désactivation
  invitations/       invitations (admin) et inscription par token (public)
  audit/             AuditService.log() (module global), GET /api/audit (admin, pagination par curseur sur l'id)
  apps/              apps : CRUD, propriétaire ou admin, limite de 4, hostname vérifié contre le cluster
  argocd/            ArgoCdService : refresh d'une Application de tenant (worker), coupé si ARGOCD_URL est vide
  activity/          ActivityService : activité d'un site (CPU, mémoire, requêtes, 5xx) lue dans Prometheus, requêtes construites par l'API seule (`activityQueries`), coupé si PROMETHEUS_URL est vide
  logs/              LogsService : logs d'un site lus dans Loki, requête construite par l'API seule (`logQuery`), coupé si LOKI_URL est vide
  infisical/         InfisicalService : secrets des apps dans le projet `khoster-tenants` (ADR 0016), api seulement, coupé si INFISICAL_URL est vide
  cluster/           ClusterService : lecture seule de l'API Kubernetes (ServiceAccount du pod : Ingresses, CR `App`), coupée par CLUSTER_CHECKS=false
  queue.ts           connexion BullMQ (REDIS_URL), LoggedWorkerHost (logs et métriques de chaque job)
  metrics.ts         registre prom-client unique et toutes les métriques `khoster_*` (spec 06) ; metrics.collector.ts les remplit au scrape, worker seul
  github/            GitHubService : seul client GitHub (App khoster, token d'installation), timeout de 30 s par appel
  gitops/            file `gitops` (concurrence 1) : tous les commits dans khoster-gitops ; jobs create-tenant, approve-release (merge, tag, CR `App`), sync-app (CR de la release déployée réécrite avec les variables du moment, sans id fixe : chaque modification a son job), delete-app et delete-account (fichiers du tenant, audit anonymisé, ligne de l'utilisateur ; lancé 5 min après la requête)
  storage/           StorageService : zips déposés dans Garage (S3), seul client S3
  releases/          upload (flux vers Garage), approbation et refus (admin), table de transitions, file `releases` : process-upload (validation, PR) et close-release (PR d'une release annulée ou refusée)
  webhooks/          POST /api/webhooks/github : signature HMAC sur le corps brut, dédoublonnage par X-GitHub-Delivery
  notifications/     file `notifications` : NotificationsService (producteur), ReleaseNotifier (emails de release) et processor send-email (worker)
  generated/prisma/  client Prisma généré (gitignoré)
prisma/
  schema.prisma      modèle (docs/specs/04-data-model.md)
  migrations/        migrations SQL versionnées
test/postgres.ts     Postgres 18 jetable (Testcontainers) avec les migrations appliquées
test/app.ts          l'app complète sur Postgres + Redis jetables (startTestApp)
test/fake-github.ts  faux GitHubService en mémoire (fichiers par repo, appels enregistrés)
test/fake-storage.ts faux StorageService en mémoire
test/zip.ts          écrit un zip arbitraire (chemins « ../ », liens symboliques, en-têtes mensongers) pour les fixtures malveillantes
test/fixtures/sites/ un site d'exemple par type (static, react, nextjs), construits par les templates de khoster-builds
  <domaine>/         un dossier par module : controller, service, *.test.ts à côté
```

## Erreurs et validation

- Lever les exceptions Nest (`NotFoundException`, ...). Pour un code métier : `new ConflictException({ code: 'SLUG_TAKEN', message: '...' })`. Le filtre global (`common/http-exception.filter.ts`) produit `{ error: { code, message, details? } }` et masque tout 5xx.
- Valider chaque entrée avec `new ZodValidationPipe(schema)` et un schéma de `@khoster/contracts` (`400 VALIDATION_FAILED`, `details` = une entrée par champ).

## Auth

- Toute route exige un access token (`JwtAuthGuard` global). Une route publique porte `@Public()` et doit figurer dans `05-security.md` ; aujourd'hui : health et health/ready (probes), login, refresh, logout, forgot-password, reset-password, invitation (détails), register, webhooks/github (authentifié par sa signature).
- `@Roles('ADMIN')` pour l'admin (`RolesGuard` global). La propriété d'une ressource (`ownerId === user.id`, sauf admin) se vérifie dans le service, avec `@CurrentUser()`. La ressource d'un autre utilisateur répond 404, pas 403 : son existence n'est pas révélée (`AppsService.findOwned`).
- **Jamais de CORS sur l'API** : les sites des tenants sont same-site, l'absence d'en-têtes CORS est ce qui les empêche de lire une réponse d'auth (ADR 0014).
- Les contrôleurs `@Controller('auth')` portent `@UseGuards(SameOriginGuard)` : `Sec-Fetch-Site` doit valoir `same-origin` (ou être absent). Toute nouvelle route qui lit le cookie de refresh ou ouvre une session doit l'avoir.
- Refresh token : `__Host-khoster_rt`, `Path=/` (ADR 0014). Rotation à chaque refresh ; un token déjà tourné révoque toute la famille (`auth.service.ts`).
- Rate limiting : `RateLimiter.consume(keys, limite, fenêtre)` lève un 429. Login : 5/min par IP et par email.
- Journaliser chaque action sensible avec `AuditService.log()` (`<domaine>.<verbe>`, jamais de secret dans `metadata`).
- Tests d'autorisation : `startTestApp({ controllers: [...] })` accepte des routes de test ; un utilisateur neuf par test (`newUser()` dans `auth.int.test.ts`) pour que la limite par email ne déborde pas d'un test à l'autre.

## Base de données

- Prisma 7 : `prisma.config.ts` (charge `../../.env` si `DATABASE_URL` est absent), générateur `prisma-client` en `cjs`, adaptateur `@prisma/adapter-pg`. Importer depuis `../generated/prisma/client`, pas depuis `@prisma/client`.
- `snake_case` en base via `@map`/`@@map`, `camelCase` côté TypeScript. Clés primaires `uuidv7()` natif : **Postgres 18 minimum**, y compris pour le Cluster CloudNativePG.
- Index partiels : `@@unique([...], where: raw("..."))` (preview `partialIndexes`). Écrire le prédicat comme Postgres le normalise (`pg_indexes.indexdef`), sinon Prisma voit une dérive à chaque migration. Vérifier : `prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script` doit donner une migration vide.
- Une extension ou du SQL que Prisma ne sait pas exprimer : `migrate dev --create-only`, éditer le SQL, puis `migrate dev`. Ensuite, `migrate dev --create-only` doit produire une migration vide (pas de dérive) ; la supprimer.
- Test d'intégration : `startPostgres()` une fois par fichier dans un `beforeAll` (timeout 120 s), puis `new PrismaService({ DATABASE_URL: url } as Config)`.

## Files et emails

- Un processor étend `LoggedWorkerHost` (`queue.ts`), pas `WorkerHost` : BullMQ ne signale un job en échec que par des événements du worker, sans eux une erreur ne laisse aucune trace. `describe(job)` ajoute des champs aux logs d'échec (jamais de donnée personnelle).
- Tout commit dans `khoster-gitops` passe par la file `gitops` (`GitopsService` côté api et CLI). Le job relit l'état (base, fichier) au lieu de faire confiance à ses données, et n'écrit pas un fichier identique (`putFile`) : il peut être rejoué sans effet.
- GitHub : `GitHubService.octokit`. Les paquets Octokit sont ESM seulement, chargés par `require()` (Node 22.12 minimum). Les tests remplacent le service par `FakeGitHub` ; y ajouter les appels Octokit qu'un nouveau code utilise.
- Un statut de release ne change que par `transition()` (`releases/transitions.ts`) : conditionnelle au statut lu, elle écrit l'événement de timeline dans la même transaction et lève `TransitionConflict` si un autre acteur est passé avant (annulation pendant un job). Nouvelle transition : l'ajouter à `TRANSITIONS` et au tableau du test.
- Une seule release ouverte par app (index partiel) : l'upload verrouille la ligne de l'app (`FOR UPDATE`), annule la release ouverte et crée la suivante dans la même transaction.
- Approbation : `AWAITING_APPROVAL → APPROVED` dans la requête, le job `approve-release` ne fait que `APPROVED → DEPLOYING`. Il merge avec `sha: headSha` (jamais un commit poussé après le build) et accepte une PR déjà mergée au même commit (rejeu, merge à la main).
- Rollback : une release `APPROVED` dès sa création, avec `rollbackOf`, l'image et le tag de sa source. `approve-release` ne merge ni ne tague rien pour elle, il réécrit seulement la CR.
- Un job à id fixe (`create-tenant-<user>`, `approve-release-<release>`) passe par `addOnce` de `GitopsService` : un job en échec est gardé une semaine et bloquerait silencieusement un nouvel `add()`, il est relancé à la place.
- `reconcile-releases` (file `releases`, planifié toutes les 15 s par `upsertJobScheduler` au démarrage du worker) : décision de déploiement dans `releases/deployment.ts` (fonction pure, testée cas par cas). Ne lire une condition de la CR que si son `observedGeneration` est la génération courante : celle de la release précédente dirait `Ready`. Un `workflow_run` terminé se traite par `recordBuildRun` (`releases/build-run.ts`), partagé avec le webhook.
- `process-upload` relit le statut avant d'agir et peut être rejoué : la branche est déplacée (`force`) et la PR ouverte réutilisée. Un zip refusé (`InvalidUpload`, message en français montré tel quel) donne `INVALID` sans erreur de job ; une erreur de plateforme est réessayée, puis `INVALID` à la dernière tentative.
- Garage : `forcePathStyle` et checksums `WHEN_REQUIRED`. Avec les valeurs par défaut du SDK, tout téléchargement d'un objet multipart échoue (CRC32 de l'objet entier contre checksum par parties).
- Pas de donnée personnelle dans khoster-builds (lu par la CI, peut devenir public) : ni nom affiché ni email dans un commit, une PR ou un commentaire, seulement les slugs.
- Webhook GitHub : `rawBody: true` à la création de l'app (`main.ts` et `test/app.ts`), la signature se vérifie sur `req.rawBody` avant de lire un seul champ. Content type `application/json` côté GitHub App, événements `workflow_run` et `pull_request`. Un événement arrive souvent pour une release qui a déjà avancé (PR fermée par close-release, run fini après une annulation) : relire le statut et ignorer, jamais d'erreur. Le digest se lit dans le worker (job `record-build`), pas dans la requête : GitHub coupe à 10 s.
- Un email s'envoie toujours par la file : `notificationsService.sendEmail(to, 'invitation', props)` côté api, rendu et envoi SMTP par le worker. Jamais d'envoi direct depuis une requête HTTP.
- Emails de release : `ReleaseNotifier.notify(releaseId, kind)` après une transition validée, jamais dans sa transaction ni après un `TransitionConflict` (l'autre acteur a déjà envoyé le sien). Il ne lève jamais : la release a déjà bougé.
- Secrets des apps : la valeur va à Infisical pendant la requête (jamais par une file : Redis garde les jobs), seul le nom reste en base (`env_vars.is_secret`, scope `RUNTIME`, `value` null). Toute lecture des variables `RUNTIME` doit filtrer `isSecret` : un secret dans `env` de la CR masquerait sa valeur `envFrom`.
- Nouveau template : un composant dans `packages/emails/src/`, ajouté à `EmailTemplates` et `templates` de son `index.ts`. Les props passent par JSON (dates en ISO 8601).
- Les données d'un job peuvent contenir un lien à usage unique : pas de destinataire ni de lien dans les logs, et les options de `notifications.queue.ts` purgent les jobs terminés.
- SMTP : Mailpit en dev (UI `:8025`), Resend en prod (port 465 = TLS implicite). Timeouts de 10 s (connexion) et 30 s (socket) : sans eux, nodemailer attend jusqu'à 10 min un serveur muet. `SMTP_USER`/`SMTP_PASSWORD` ne vont qu'au worker.

## Image

Une image pour tout, seule la commande change : `node dist/main.js` (api), `node dist/worker.js`, `node dist/cli.js`, `node_modules/.bin/prisma migrate deploy`. Elle tourne en uid 1000 avec un système de fichiers en lecture seule (seul `/tmp` est inscriptible).
- `pnpm deploy --prod` ne copie que les champs `files` des paquets : `dist/` est gitignoré, sans `files` il disparaîtrait de l'image (`api`, `contracts`, `emails`).
- `prisma` est en dépendance de prod : les migrations tournent depuis l'image. Son moteur de schéma est téléchargé au build et désigné par `PRISMA_SCHEMA_ENGINE_BINARY`.
- Tester une modification de l'image comme en prod : `docker run --network host --read-only --cap-drop ALL --user 1000:1000 --tmpfs /tmp --env-file .env.example khoster-api:dev`.

## Pièges

- Nest 12 et son Express sont des modules ES : les hooks `require` d'OpenTelemetry ne les voient pas, d'où l'absence des instrumentations Express et Nest (le span HTTP prend le motif de route dans `applyCustomAttributesOnSpan`). Une nouvelle instrumentation ne vaut que pour un paquet CommonJS (pg, ioredis, pino) ou un module de Node (http, fetch).
- Les spans Redis n'enregistrent que la commande : les clés du rate limiting contiennent emails et IP.
- Un job planifié (`upsertJobScheduler`) porte `telemetry: { omitContext: true }` : sinon BullMQ passe le contexte de trace d'une exécution à la suivante, et tout finit dans une seule trace sans fin que Tempo rejette.

- Vitest passe par `unplugin-swc` (`vitest.config.ts`) : esbuild n'émet pas les métadonnées de décorateurs, sans quoi l'injection de dépendances Nest reçoit `undefined`.
- `@khoster/contracts` est consommé compilé (`dist/`). Après un changement de schéma : `pnpm --filter @khoster/contracts build`, puis relancer `pnpm dev`.
- Les tests qui montent l'app passent par `configureApp(app)` (préfixe, trust proxy), ou mieux par `startTestApp()`.
- `tsconfig.build.json` ne compile que `src/` sans les `*.test.ts` ; `tsconfig.json` inclut aussi les tests et `test/` pour le typecheck.
- Le client Prisma n'est pas généré au `pnpm install` (le `postinstall` ne tourne pas quand l'install n'a rien à faire) : `build`, `typecheck` et `test` lancent `prisma generate`.
- Au lancement de `pnpm dev`, la première compilation du mode watch réécrit `dist/` et redémarre api et worker une fois, environ 8 s après le démarrage : attendre `Found 0 errors` avant de tester.
- Les tokens (invitation, reset) passent dans le corps des requêtes, jamais dans l'URL d'une route de l'API : pino-http journalise les URLs.
- `node --watch` plante si le fichier passé à `--env-file` n'existe pas : d'où le `cp -n` du script `dev`.
- Le worker décompresse dans `WORK_DIR` (le répertoire temporaire de l'OS par défaut ; un emptyDir dans le cluster, `/tmp` étant un tmpfs limité).
- Nouvelle variable d'env : l'ajouter au schéma de `src/config.ts`, à `.env.example` et, si elle est requise, à `test.env` dans `vitest.config.ts`. Lire la config par `@Inject(CONFIG)`, jamais `process.env` directement.
- Les points d'entrée appellent `assertConfig()` avant Nest : sans ça, une variable manquante se perd dans une pile d'appels de l'injecteur.
- Toute nouvelle donnée sensible dans les requêtes (en-tête, champ) doit être ajoutée au `redact` de `logging.ts`.
- BullMQ 6 rend `ioredis` optionnel : il est en dépendance directe. Sans lui, le worker reste bloqué au démarrage sans message clair.
- Le worker partage le code de l'API mais n'ouvre aucun port HTTP, sauf `/metrics` (`METRICS_PORT`, désactivé par défaut, 9464 dans le cluster ; même port à part pour l'API, jamais routé par l'Ingress).
- Probes : `/api/health` (liveness, sans dépendance) et `/api/health/ready` (Postgres et Redis, 503 sinon, le détail va dans les logs). Les deux sont exclues des logs HTTP.
