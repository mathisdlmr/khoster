# apps/web : dashboard (Next.js)

Next.js App Router, TypeScript. Dashboard utilisateur et admin. Specs : `docs/specs/00-prd.md` (parcours), `07-design-system.md` (charte « Kiosque Quotidien »), maquette de référence `docs/design/reference.html` (elle fait foi en cas de doute sur un rendu).

## Commandes

```sh
pnpm --filter web dev         # :3000, /api/* réécrit vers l'API (:3001)
pnpm --filter web typecheck   # next typegen + tsc
pnpm --filter web test        # Vitest
pnpm --filter web build
```

## Structure

```
app/          routes App Router (layout.tsx, page.tsx, ...)
lib/api.ts    client de l'API : access token en mémoire, refresh silencieux sérialisé
next.config.ts  rewrite /api → API en dev
```

Stack prévue, à ajouter quand le premier écran en a besoin (M1) : Tailwind CSS, shadcn/ui (tokens dans `app/globals.css`, nommés comme le thème shadcn), TanStack Query, React Hook Form + Zod, Phosphor Icons (Fill), polices Bricolage Grotesque + Geist Mono.

## Pièges

- Next.js récent : lire le guide de `node_modules/next/dist/docs/` avant d'utiliser une API Next (voir `AGENTS.md`, régénéré par `next dev`, à commiter tel quel).
- Appeler l'API avec `apiFetch()` de `lib/api.ts` (token ajouté, refresh puis rejeu sur 401), jamais `fetch` directement. Après login ou inscription : `startSession(réponse)` ; au chargement d'une page protégée : `refreshSession()`.
- Ne jamais déplacer l'état de session (token, promesse de refresh) dans un composant, un `useRef` ou un state : le double effet de React StrictMode lancerait deux refresh et le serveur révoquerait la session. Entre onglets, `navigator.locks` sérialise les refresh (ADR 0014).
- Toujours appeler l'API en chemin relatif (`/api/...`) : même origine qu'en prod, où l'Ingress route `/api`. Pas de CORS, pas d'URL d'API côté client.
- Le rewrite de `next.config.ts` n'existe qu'en dev ; en prod c'est l'Ingress.
- Formes de requête et de réponse : uniquement les schémas de `@khoster/contracts`, consommé compilé (`dist/`). Après un changement de schéma : `pnpm --filter @khoster/contracts build`, puis relancer `pnpm dev`.
- Access token en mémoire seulement (jamais `localStorage`) ; le refresh token est un cookie `__Host-` `HttpOnly` que le front ne lit pas.
- Textes au tutoiement, phrases courtes. Un statut ne repose jamais sur la couleur seule (puce = fond + texte + icône + libellé).
