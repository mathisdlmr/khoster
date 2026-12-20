---
paths:
  - "apps/api/**"
  - "packages/contracts/**"
---

# Conventions API

- Un module NestJS par domaine : `auth`, `users`, `invitations`, `apps`, `releases`, `review`, `webhooks`, `logs`, `audit`, `notifications`.
- Contrôleurs fins, logique dans les services. Prisma n'est appelé que depuis les services ou les repositories.
- Entrées et sorties validées par les schémas Zod de `packages/contracts`. Jamais de type de requête défini à la main dans l'API.
- Erreurs : exceptions NestJS typées, une seule forme de réponse `{ error: { code, message, details? } }`.
- Autorisation : `JwtAuthGuard` global, `@Roles('ADMIN')` pour l'admin, contrôle de propriété (`owner_id == user.id`, sauf admin) dans chaque service. Chaque route a son test d'autorisation : anonyme, autre utilisateur, propriétaire, admin.
- Logs nestjs-pino en JSON avec `traceId`, `userId`, `releaseId` quand ils existent. Jamais de token, mot de passe ou valeur secrète.
- Un échec se journalise toujours, pas seulement le succès : `warn` pour un échec attendu ou réessayé, `error` pour un échec définitif. Pas de `catch` qui avale ou convertit une erreur sans distinguer sa cause. Le filtre global journalise déjà les réponses d'erreur avec leur code : 5xx en `error`, 401 et 404 en `info` (routine), les autres 4xx en `warn`.
- Tout processor BullMQ étend `LoggedWorkerHost` (`queue.ts`) : chaque tentative échouée donne un `warn`, la dernière un `error` avec la file, le nom et l'id du job. Tout appel réseau sortant (SMTP, GitHub, S3) a un timeout explicite.
- Le webhook GitHub vérifie `X-Hub-Signature-256` sur le corps brut, à temps constant, avant tout parsing.
- Jamais de CORS (`enableCors`, en-têtes `Access-Control-*`) : front et API partagent l'origine, et les sites des tenants sont same-site (ADR 0014).
- L'API n'écrit jamais dans le cluster : état désiré dans `khoster-gitops`, lecture du `.status` des CRs.
- Les tests n'appellent jamais GitHub : faux Octokit en mémoire.
