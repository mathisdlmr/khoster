---
paths:
  - "**/*.test.ts"
  - "**/*.test.tsx"
  - "**/*_test.go"
  - "apps/*/test/**"
---

# Tests

| Niveau | Outil |
|---|---|
| Unitaires TS | Vitest (`*.test.ts` à côté du code) |
| Intégration API | Vitest + Testcontainers (Postgres, Redis) + Supertest |
| Front | Vitest + Testing Library pour les composants à logique, Playwright pour le parcours principal |
| Opérateur | Tests Go table-driven sur les fonctions pures, envtest + Ginkgo pour les contrôleurs |

- Toute logique non triviale (transition, validation, autorisation) arrive avec son test dans la même PR. Pas d'objectif de couverture.
- Validation des zips : fixtures malveillantes obligatoires (zip-slip, zip bomb, symlink).
- Aucun test n'appelle GitHub, Resend ou le vrai cluster.
- Un bug corrigé arrive avec le test qui le reproduit.
