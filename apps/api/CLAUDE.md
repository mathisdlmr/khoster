# apps/api : API et worker (NestJS)

Une seule image, deux points d'entrée : `src/main.ts` (API REST, préfixe `/api`, port `API_PORT`, 3001 par défaut) et `src/worker.ts` (jobs BullMQ, contexte d'application sans HTTP). Specs : `docs/specs/01-architecture.md`, `04-data-model.md`, `05-security.md`. Conventions : `.claude/rules/api-conventions.md`.

## Commandes

```sh
pnpm --filter api dev        # build watch + api + worker (crée ../../.env depuis .env.example s'il manque)
pnpm --filter api test       # Vitest
pnpm --filter api typecheck
pnpm --filter api build      # nest build → dist/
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
  <domaine>/         un dossier par module : controller, service, *.test.ts à côté
```

## Erreurs et validation

- Lever les exceptions Nest (`NotFoundException`, ...). Pour un code métier : `new ConflictException({ code: 'SLUG_TAKEN', message: '...' })`. Le filtre global (`common/http-exception.filter.ts`) produit `{ error: { code, message, details? } }` et masque tout 5xx.
- Valider chaque entrée avec `new ZodValidationPipe(schema)` et un schéma de `@khoster/contracts` (`400 VALIDATION_FAILED`, `details` = une entrée par champ).

## Pièges

- Vitest passe par `unplugin-swc` (`vitest.config.ts`) : esbuild n'émet pas les métadonnées de décorateurs, sans quoi l'injection de dépendances Nest reçoit `undefined`.
- `@khoster/contracts` est consommé compilé (`dist/`). Après un changement de schéma : `pnpm --filter @khoster/contracts build`, puis relancer `pnpm dev`.
- Les tests qui montent l'app doivent rappeler `app.setGlobalPrefix('api')` : il est posé dans `main.ts`, pas dans le module.
- `tsconfig.build.json` exclut les `*.test.ts` du build ; `tsconfig.json` les inclut pour le typecheck.
- `node --watch` plante si le fichier passé à `--env-file` n'existe pas : d'où le `cp -n` du script `dev`.
- Nouvelle variable d'env : l'ajouter au schéma de `src/config.ts`, à `.env.example` et, si elle est requise, à `test.env` dans `vitest.config.ts`. Lire la config par `@Inject(CONFIG)`, jamais `process.env` directement.
- Les points d'entrée appellent `assertConfig()` avant Nest : sans ça, une variable manquante se perd dans une pile d'appels de l'injecteur.
- Toute nouvelle donnée sensible dans les requêtes (en-tête, champ) doit être ajoutée au `redact` de `logging.ts`.
- Le worker partage le code de l'API mais ne doit jamais ouvrir de port HTTP (hors `/metrics` plus tard).
