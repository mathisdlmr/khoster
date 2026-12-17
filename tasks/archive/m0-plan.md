# Plan : M0 fondations

Source : `docs/specs/08-roadmap.md`. Une tâche = une PR.

Fini quand : `pnpm dev` lance une page web qui affiche la réponse de `GET /api/health`, et la CI est verte.

## Décisions

- `packages/contracts` est compilé (`tsc` vers `dist/`) : Nest ne sait pas compiler les sources TS d'un paquet du workspace. Next le consomme aussi via `dist/`.
- API sur le port 3001 avec le préfixe global `api` ; en dev, Next réécrit `/api/*` vers l'API : même origine, pas de CORS (comme l'Ingress en prod).
- Vitest côté API avec `unplugin-swc` (esbuild n'émet pas les métadonnées de décorateurs dont dépend l'injection Nest).
- `src/worker.ts` est un contexte d'application Nest vide ; BullMQ arrive en M1.
- Opérateur : `kubebuilder init --domain mdlmr.fr`, son workflow `.github/` généré est supprimé au profit de la CI racine.

## Tâches

- [x] 1. `chore: claude files` : CLAUDE.md racine, `.claude/rules/`, `.claude/settings.json`, `.gitignore`, `docs/design/reference.html`. Premier commit sur `main`.
- [x] 2. `chore: workspace` : pnpm workspace, TS/ESLint/Prettier communs, `.nvmrc`, `docker-compose.yaml`, `.env.example`.
  Vérif : `docker compose up -d` démarre les 4 services, `pnpm lint` passe.
- [x] 3. `feat(api,contracts): health endpoint` : schéma Zod `healthResponse`, `GET /api/health`, worker vide, test Vitest, `apps/api/CLAUDE.md`.
  Vérif : `pnpm --filter api test`, `curl :3001/api/health`.
- [x] 4. `feat(web): health page` : Next.js App Router, page qui affiche `/api/health`, `apps/web/CLAUDE.md`.
  Vérif : `pnpm dev` puis `curl :3000/api/health` et la page.
- [x] 5. `feat(operator): kubebuilder init` : projet vide, `make test` vert, `apps/operator/CLAUDE.md`.
- [x] 6. `ci: lint, typecheck, tests, gitleaks` : `.github/workflows/ci.yaml`.
  Vérif : CI verte sur la PR (demande un push, avec accord).

### Checkpoint : après 4
- [x] `pnpm dev` + page qui affiche le health : critère M0 local atteint.

## Risques

| Risque | Mitigation |
|---|---|
| Node local v22, dernière LTS v26 | `.nvmrc` à 26 pour la CI ; mettre à jour Node en local |
| `deploy/chart` n'existe qu'en M2/M3 | Son `CLAUDE.md` sera écrit avec le chart |
| CI verte demande un push sur un repo public | Push uniquement après accord |
