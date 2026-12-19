# Plan : M1 comptes et invitations

Source : `docs/specs/08-roadmap.md` (M1), `04-data-model.md`, `05-security.md`, `07-design-system.md`. Une tâche = une PR. Le plan de M0 est archivé dans `tasks/archive/m0-plan.md`.

Fini quand : l'admin invite une adresse, le mail arrive dans Mailpit, le compte se crée et la session tient après l'expiration de l'access token.

## Décisions

- Prisma, avec les clés primaires en `uuidv7()` natif de Postgres 18 (`@default(dbgenerated("uuidv7()"))`) et l'extension `citext` activée dans la première migration.
- Pas de Passport : un `JwtAuthGuard` global écrit à la main avec `@nestjs/jwt`, plus les décorateurs `@Public()` et `@Roles('ADMIN')`. Passport n'apporte rien pour une seule stratégie.
- Hachage avec `@node-rs/argon2` (binaires précompilés, pas de node-gyp).
- Rate limiting : un guard d'environ 30 lignes (`INCR` + `EXPIRE` dans Redis), sans `@nestjs/throttler`.
- Templates d'email dans un nouveau paquet `packages/emails` (React Email, compilé vers `dist/` comme `contracts`). Le worker appelle `render()` puis nodemailer.
- CLI : `src/cli.ts`, contexte d'application Nest + `node:util parseArgs`, sans nest-commander. Commande `node dist/cli.js create-admin --email ...` (déjà citée dans le TODO utilisateur).
- Slug utilisateur : proposé à l'inscription à partir de l'email, modifiable dans ce formulaire, puis figé. Il est validé contre `^[a-z][a-z0-9]{1,19}$` et une liste de noms réservés dans `packages/contracts`.
- Front : l'access token vit en mémoire (contexte React). Un wrapper `fetch` rejoue la requête une fois après `POST /api/auth/refresh` s'il reçoit un 401. Le refresh au chargement de la page restaure la session.

## Tâches

- [x] 1. `feat(api): config, errors, logging` : variables d'env validées par Zod au démarrage (échec explicite si une manque), filtre global `{ error: { code, message, details? } }`, pipe de validation basé sur les schémas de `contracts`, nestjs-pino.
  Vérif : tests unitaires du filtre et du pipe ; `pnpm dev` sans `DATABASE_URL` s'arrête avec un message clair.
- [x] 2. `feat(api): prisma` : schéma `users`, `invitations`, `refresh_tokens`, `password_resets`, `audit_logs`, première migration, `PrismaService`, helper Testcontainers pour les tests d'intégration.
  Vérif : `pnpm --filter api prisma migrate dev` ; un test d'intégration écrit puis relit un utilisateur dans un Postgres jetable.
- [x] 3. `feat(worker): queue and email` : module BullMQ (file `notifications`), processor `send-email`, transport nodemailer SMTP, paquet `packages/emails` avec un premier template (invitation).
  Vérif : test unitaire avec un faux transport ; un job mis en file à la main arrive dans Mailpit (`:8025`).
- [x] 4. `feat(api): auth` : login, refresh avec rotation et révocation de famille, logout, logout-all, guards, cookie `__Host-khoster_rt`, rate limiting, CLI `create-admin`, audit de ces actions.
  Vérif : tests d'intégration. Un refresh token déjà tourné révoque la famille ; 6 logins ratés d'affilée donnent un 429 ; matrice anonyme / utilisateur / admin sur une route protégée.
- [x] 5. `feat(api): invitations and registration` : l'admin crée, liste et révoque des invitations, inscription avec token, mot de passe oublié et réinitialisation, liste des utilisateurs, désactivation (qui révoque les refresh tokens), emails en file, audit.
  Vérif : tests d'intégration. Un token expiré, déjà utilisé ou révoqué est refusé, un slug réservé ou déjà pris aussi, et la réponse du mot de passe oublié est identique que l'email existe ou non.

### Checkpoint : après 5
- [x] Le parcours complet marche en `curl` : `create-admin`, login admin, invitation, lien lu dans Mailpit, inscription, login du nouvel utilisateur.

- [x] 6. `feat(web): design system shell` : Tailwind + shadcn/ui, tokens de `07-design-system.md` dans `globals.css`, Bricolage Grotesque et Geist Mono via `next/font`, Phosphor, bascule de thème, layout avec la nav en pilule.
  Vérif : comparaison à l'œil avec `docs/design/reference.html`, dans les deux thèmes.
- [x] 7. `feat(web): auth pages` : client API (fait en avance : `apps/web/lib/api.ts`, avec ses tests), TanStack Query, pages login, `/invite/[token]`, mot de passe oublié et réinitialisation, layout protégé qui redirige vers le login, logout.
  Vérif : tests Testing Library sur le wrapper `fetch` (rejeu après 401, un seul refresh à la fois quand plusieurs requêtes échouent ensemble).
  La promesse de refresh en cours vit au niveau du module (pas dans un `useRef` ni un state) : sinon le double effet de React StrictMode lance deux refresh, le second présente un token déjà tourné et la famille est révoquée. Entre onglets, sérialiser avec `navigator.locks.request('khoster-refresh', ...)`.
- [ ] 8. `feat(web): admin users` : page admin avec le formulaire d'invitation, les invitations en attente (révocation) et les utilisateurs (désactivation).
- [ ] 9. `test(e2e): invitation flow` : Playwright. Il invite un utilisateur, lit le lien via l'API de Mailpit, inscrit le compte, se connecte, attend l'expiration de l'access token (TTL réduit en test) et vérifie que la page reste connectée.
  Vérif : le critère « fini quand » de M1, automatisé et lancé en CI avec `docker compose`.

## Risques

| Risque | Mitigation |
|---|---|
| Le préfixe `__Host-` exige `Secure` : Safari refuse ce cookie sur `http://localhost` | Chrome et Firefox l'acceptent sur localhost. Sinon, `COOKIE_SECURE=false` en dev uniquement, avec un nom sans préfixe |
| React Email en JSX dans une API compilée par `nest build` | Paquet séparé `packages/emails`, compilé à part ; l'API ne voit que du JS |
| Testcontainers en CI : il faut Docker sur le runner | Les runners `ubuntu-latest` l'ont ; prévoir un job d'intégration séparé si c'est lent |
| En prod, si Traefik ne fait pas confiance aux en-têtes transmis par cloudflared, il écrase `X-Forwarded-For` : tous les visiteurs ont l'IP de cloudflared (une seule limite de login pour tous, IP inutiles dans l'audit) | M3 : vérifier `forwardedHeaders` sur l'entrypoint Traefik, ou lire `CF-Connecting-IP` |
| Refresh concurrents (deux onglets) : la détection de réutilisation stricte déconnecte l'utilisateur | Sérialisation côté client (`apps/web/lib/api.ts`, `navigator.locks`). Pas de fenêtre de grâce côté serveur (décision du 2026-12-16, ADR 0014) |
| Le TTL de 15 min de l'access token rend le test e2e lent | `JWT_ACCESS_TTL` configurable, 5 s en e2e |
