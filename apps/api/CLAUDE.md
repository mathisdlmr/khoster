# apps/api : API et worker (NestJS)

Une seule image, deux points d'entrée : `src/main.ts` (API REST, préfixe `/api`, port `API_PORT`, 3001 par défaut) et `src/worker.ts` (jobs BullMQ, contexte d'application sans HTTP). Specs : `docs/specs/01-architecture.md`, `04-data-model.md`, `05-security.md`. Conventions : `.claude/rules/api-conventions.md`.

## Commandes

```sh
pnpm --filter api dev        # build watch + api + worker (crée ../../.env depuis .env.example s'il manque)
pnpm --filter api test       # Vitest, unitaires + intégration (*.int.test.ts, Docker requis)
pnpm --filter api typecheck
pnpm --filter api build      # prisma generate + nest build → dist/
pnpm --filter api prisma migrate dev --name <nom>   # nouvelle migration (Postgres du compose démarré)
```

## Structure

```
src/
  main.ts            point d'entrée API
  worker.ts          point d'entrée worker
  app.module.ts      modules HTTP
  worker.module.ts   processors BullMQ
  config.ts          variables d'env validées par Zod, injectées via le token CONFIG
  logging.ts         nestjs-pino (JSON, en-têtes d'auth masqués)
  common/            filtre d'erreurs global, ZodValidationPipe
  prisma/            PrismaService (module global)
  queue.ts           connexion BullMQ (REDIS_URL)
  notifications/     file `notifications` : NotificationsService (producteur, api) et processor send-email (worker)
  generated/prisma/  client Prisma généré (gitignoré)
prisma/
  schema.prisma      modèle (docs/specs/04-data-model.md)
  migrations/        migrations SQL versionnées
test/postgres.ts     Postgres 18 jetable (Testcontainers) avec les migrations appliquées
  <domaine>/         un dossier par module : controller, service, *.test.ts à côté
```

## Erreurs et validation

- Lever les exceptions Nest (`NotFoundException`, ...). Pour un code métier : `new ConflictException({ code: 'SLUG_TAKEN', message: '...' })`. Le filtre global (`common/http-exception.filter.ts`) produit `{ error: { code, message, details? } }` et masque tout 5xx.
- Valider chaque entrée avec `new ZodValidationPipe(schema)` et un schéma de `@khoster/contracts` (`400 VALIDATION_FAILED`, `details` = une entrée par champ).

## Base de données

- Prisma 7 : `prisma.config.ts` (charge `../../.env` si `DATABASE_URL` est absent), générateur `prisma-client` en `cjs`, adaptateur `@prisma/adapter-pg`. Importer depuis `../generated/prisma/client`, pas depuis `@prisma/client`.
- `snake_case` en base via `@map`/`@@map`, `camelCase` côté TypeScript. Clés primaires `uuidv7()` natif : **Postgres 18 minimum**, y compris pour le Cluster CloudNativePG.
- Une extension ou du SQL que Prisma ne sait pas exprimer : `migrate dev --create-only`, éditer le SQL, puis `migrate dev`. Ensuite, `migrate dev --create-only` doit produire une migration vide (pas de dérive) ; la supprimer.
- Test d'intégration : `startPostgres()` une fois par fichier dans un `beforeAll` (timeout 120 s), puis `new PrismaService({ DATABASE_URL: url } as Config)`.

## Files et emails

- Un email s'envoie toujours par la file : `notificationsService.sendEmail(to, 'invitation', props)` côté api, rendu et envoi SMTP par le worker. Jamais d'envoi direct depuis une requête HTTP.
- Nouveau template : un composant dans `packages/emails/src/`, ajouté à `EmailTemplates` et `templates` de son `index.ts`. Les props passent par JSON (dates en ISO 8601).
- Les données d'un job peuvent contenir un lien à usage unique : pas de destinataire ni de lien dans les logs, et les options de `notifications.queue.ts` purgent les jobs terminés.
- SMTP : Mailpit en dev (UI `:8025`), Resend en prod (port 465 = TLS implicite). `SMTP_USER`/`SMTP_PASSWORD` ne vont qu'au worker.

## Pièges

- Vitest passe par `unplugin-swc` (`vitest.config.ts`) : esbuild n'émet pas les métadonnées de décorateurs, sans quoi l'injection de dépendances Nest reçoit `undefined`.
- `@khoster/contracts` est consommé compilé (`dist/`). Après un changement de schéma : `pnpm --filter @khoster/contracts build`, puis relancer `pnpm dev`.
- Les tests qui montent l'app doivent rappeler `app.setGlobalPrefix('api')` : il est posé dans `main.ts`, pas dans le module.
- `tsconfig.build.json` ne compile que `src/` sans les `*.test.ts` ; `tsconfig.json` inclut aussi les tests et `test/` pour le typecheck.
- Le client Prisma n'est pas généré au `pnpm install` (le `postinstall` ne tourne pas quand l'install n'a rien à faire) : `build`, `typecheck` et `test` lancent `prisma generate`.
- `node --watch` plante si le fichier passé à `--env-file` n'existe pas : d'où le `cp -n` du script `dev`.
- Nouvelle variable d'env : l'ajouter au schéma de `src/config.ts`, à `.env.example` et, si elle est requise, à `test.env` dans `vitest.config.ts`. Lire la config par `@Inject(CONFIG)`, jamais `process.env` directement.
- Les points d'entrée appellent `assertConfig()` avant Nest : sans ça, une variable manquante se perd dans une pile d'appels de l'injecteur.
- Toute nouvelle donnée sensible dans les requêtes (en-tête, champ) doit être ajoutée au `redact` de `logging.ts`.
- BullMQ 6 rend `ioredis` optionnel : il est en dépendance directe. Sans lui, le worker reste bloqué au démarrage sans message clair.
- Le worker partage le code de l'API mais ne doit jamais ouvrir de port HTTP (hors `/metrics` plus tard).
