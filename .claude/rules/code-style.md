---
paths:
  - "apps/web/**"
  - "apps/api/**"
  - "packages/**"
---

# Style TypeScript

- `strict: true`, pas de `any` explicite. ESLint + Prettier avec la configuration commune à la racine (`eslint.config.mjs`, `.prettierrc`).
- Noms, commentaires et messages de log en anglais. Textes d'interface en français, au tutoiement (`docs/specs/07-design-system.md`).
- Pas d'abstraction sans second usage réel : pas d'interface à une seule implémentation, pas de config pour une valeur qui ne change pas.
- Imports du workspace par nom de paquet (`@khoster/contracts`), jamais par chemin relatif entre paquets.
