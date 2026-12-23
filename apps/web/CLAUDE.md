# apps/web : dashboard (Next.js)

Next.js App Router, TypeScript. Dashboard utilisateur et admin. Specs : `docs/specs/00-prd.md` (parcours), `07-design-system.md` (charte « Fil »), maquette de référence `docs/design/propositions/index.html?s=6` (elle fait foi en cas de doute sur un rendu).

## Commandes

```sh
pnpm --filter web dev         # :3000, /api/* réécrit vers l'API (:3001)
pnpm --filter web typecheck   # next typegen + tsc
pnpm --filter web test        # Vitest
pnpm --filter web build
pnpm test:e2e                 # depuis la racine : build de l'api, puis Playwright (e2e/*.e2e.ts)
docker build -f apps/web/Dockerfile -t khoster-web:dev .   # image (depuis la racine), serveur standalone
```

## Structure

```
app/                 routes App Router ; globals.css = tokens du design system (thème shadcn)
components/          composants de l'app (nav, chip, logo, providers, theme-toggle, app-tile, release-chip, timeline, drop-zone)
components/ui/       composants shadcn/ui, restylés aux tokens (ne pas les régénérer sans réappliquer le style)
lib/api.ts           client de l'API : access token en mémoire, refresh silencieux sérialisé
lib/releases.ts      libellés et tons des statuts de release, étapes de la timeline (logique testée)
next.config.ts       loader Tailwind (Turbopack), rewrite /api → API en dev
```

Stack : Tailwind CSS v4 (loader `@tailwindcss/turbopack`, pas de PostCSS), shadcn/ui (`components.json`, `pnpm dlx shadcn@latest add <composant>`), next-themes (classe `.dark`), TanStack Query, React Hook Form + Zod, Phosphor Icons (`weight="bold"`, `@phosphor-icons/react/ssr` dans les composants serveur), Figtree + Geist Mono via `next/font/google`.

## Pièges

- Next.js récent : lire le guide de `node_modules/next/dist/docs/` avant d'utiliser une API Next (voir `AGENTS.md`, régénéré par `next dev`, à commiter tel quel).
- Appeler l'API avec `apiFetch()` de `lib/api.ts` (token ajouté, refresh puis rejeu sur 401), jamais `fetch` directement. Après login ou inscription : `startSession(réponse)` puis `setSessionUser()`. Les pages sous `app/(app)/` sont protégées par leur layout (`useSession()` de `lib/session.ts`, qui restaure la session par le cookie).
- Ne jamais déplacer l'état de session (token, promesse de refresh) dans un composant, un `useRef` ou un state : le double effet de React StrictMode lancerait deux refresh et le serveur révoquerait la session. Entre onglets, `navigator.locks` sérialise les refresh (ADR 0014).
- Toujours appeler l'API en chemin relatif (`/api/...`) : même origine qu'en prod, où l'Ingress route `/api`. Pas de CORS, pas d'URL d'API côté client.
- Le rewrite de `next.config.ts` n'existe qu'en dev, ou quand `API_URL` est défini au build (e2e). L'image de prod se build sans `API_URL` : c'est l'Ingress qui route `/api`.
- `output: 'standalone'` : l'image et le test e2e lancent `node .next/standalone/apps/web/server.js` (après copie de `.next/static`), pas `next start`. Ce serveur écoute sur `HOSTNAME` : sous un shell, la variable vaut le nom de la machine, la fixer.
- L'image tourne en uid 1000, système de fichiers en lecture seule : seuls `/tmp` et `apps/web/.next/cache` sont inscriptibles (`emptyDir` dans le chart).
- Tests de composants : Testing Library, `// @vitest-environment jsdom` en tête du fichier, `apiJson` remplacé par `vi.mock('@/lib/api')` (`components/review-queue.test.tsx`). L'alias `@/` vient de `vitest.config.ts`.
- Le test e2e partage la base et Mailpit du compose : ses comptes ont un suffixe unique, jamais de reset de base.
- Formes de requête et de réponse : uniquement les schémas de `@khoster/contracts`, consommé compilé (`dist/`). Après un changement de schéma : `pnpm --filter @khoster/contracts build`, puis relancer `pnpm dev`.
- Access token en mémoire seulement (jamais `localStorage`) ; le refresh token est un cookie `__Host-` `HttpOnly` que le front ne lit pas.
- Couleurs : uniquement les classes issues des tokens (`bg-card`, `text-muted-foreground`, `bg-ok-bg text-ok`, `bg-c1 text-c1-fg`...). Jamais de couleur en dur.
- Statuts : composant `Chip` (fond teinté + texte + icône + libellé). Une release : `ReleaseChip`, dont les libellés viennent de `statusMeta` (`lib/releases.ts`).
- Suivi d'une release : `refetchInterval` de 5 s tant qu'un statut affiché est en cours (`isMoving`), arrêt dès qu'il ne l'est plus. Toute requête qui affiche un statut doit le faire, sinon elle reste figée (l'historique l'a été).
- Upload : `apiJson` avec un `FormData` en `body` (sans `json`), le navigateur pose lui-même le `Content-Type` multipart.
- Toute surface blanche utilise la classe `panel` (fond, rayon, ombre légère, dans `globals.css`), sans bordure. Un composant placé dans une colonne étroite s'adapte avec `@container`, pas avec la largeur de l'écran.
- Textes au tutoiement, phrases courtes. Un statut ne repose jamais sur la couleur seule (puce = fond + texte + icône + libellé).
