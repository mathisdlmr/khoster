# Khoster

PaaS minimal et multi-tenant sur le homelab k3s. Des proches invités déposent le zip de leur site ; une CI GitHub en fait une image, l'admin relit la PR et approuve, puis la plateforme déploie le site sur `<app>-<user>.mdlmr.fr`.
Flux : API (NestJS) → commit dans `khoster-gitops` → ArgoCD → CRs `Tenant`/`App` → opérateur Go → ressources Kubernetes. L'API ne lit le cluster qu'en lecture seule (`.status`).
Deux objectifs de même poids : un produit utilisé pour de vrai, et une vitrine d'ingénierie proche d'une prod d'entreprise.

## Carte

| Chemin | Contenu |
|---|---|
| `apps/web/` | Next.js (dashboard). Voir son `CLAUDE.md` |
| `apps/api/` | NestJS : API (`src/main.ts`) et worker BullMQ (`src/worker.ts`). Voir son `CLAUDE.md` |
| `apps/operator/` | Opérateur Go (kubebuilder). Voir son `CLAUDE.md` |
| `packages/contracts/` | Schémas Zod partagés web/api, source unique des formes de requête et de réponse |
| `packages/emails/` | Templates d'email React Email, compilés vers `dist/`, rendus par le worker |
| `deploy/chart/` | Chart Helm de la plateforme (à partir de M2) |
| `docs/README.md` | Index du cahier des charges : specs, ADR, questions ouvertes |
| `docs/specs/` | `00-prd` produit, `01-architecture`, `02-operator`, `03-build-pipeline`, `04-data-model`, `05-security`, `06-engineering` (conventions), `07-design-system`, `08-roadmap` |
| `docs/adr/` | Décisions. Revenir sur une décision = écrire un nouvel ADR qui remplace l'ancien |
| `docs/design/propositions/index.html?s=6` | Maquette de référence du design system |
| `tasks/` | Plan et tâches du milestone en cours |

Avant une tâche, lire la spec qui la concerne (pas toutes). Les specs font foi ; en cas d'écart avec le code, le signaler.

## Règles transverses

- Langues : code, commentaires, commits et branches en anglais ; `docs/` en français ; échanges avec l'utilisateur en français.
- Commits : conventional commits `type(scope): description`, scopes `web`, `api`, `worker`, `operator`, `chart`, `contracts`, `docs`, `ci`. Un commit par sujet, une PR par tâche de la roadmap.
- **Pas de trailer `Co-Authored-By: Claude`** dans les commits.
- **Ne jamais pousser sans accord explicite.** `main` est protégée : PR et CI verte obligatoires. Le repo est public : aucune info interne du homelab (IP, tailnet, chemins Infisical réels hors ceux des specs) dans les fichiers commités ; elles vont dans `CLAUDE.local.md` (gitignoré).
- Sous-agents : déléguer à un sous-agent les tâches unitaires et bien bornées (exploration large, revue, écriture de tests isolés) pour garder le contexte principal léger.
- Une décision d'architecture nouvelle ou modifiée donne un nouvel ADR dans `docs/adr/`.
- Toute logique non triviale (transition, validation, autorisation) arrive avec son test dans la même PR.
- Un échec se journalise toujours, pas seulement le succès : `warn` s'il est attendu ou réessayé, `error` s'il est définitif, avec de quoi identifier l'opération (job, ressource, appel sortant). Tout appel réseau sortant a un timeout explicite. Détails par app dans leurs conventions.
- Jamais de secret dans Git ni dans les logs. Le `.env` est gitignoré, `.env.example` liste toutes les variables avec des valeurs factices.

## Commandes

```sh
docker compose up -d     # Postgres, Redis, Mailpit (:8025), Garage S3 (:3900)
./dev/garage-init.sh     # une fois, après le premier démarrage
pnpm install
pnpm --filter api prisma migrate deploy   # applique les migrations
pnpm dev                 # web :3000, api :3001, worker
pnpm lint && pnpm typecheck && pnpm test
make -C apps/operator test
pnpm test:e2e            # Playwright (compose démarré) : api :3101 (access token de 5 s), web :3100
```
