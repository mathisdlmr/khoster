# Design system : Kiosque Quotidien

Direction retenue le 2026-12-16 : « Kiosque », dans sa variante C « Quotidien ». La maquette de référence est `docs/design/reference.html`. En cas de doute sur un rendu, elle fait foi.

## Identité

- Amical et coloré, mais calme : on ouvre ce dashboard tous les jours, il doit rester lisible et dense.
- Chaque app a sa tuile de couleur pastel, qui sert de repère visuel.
- Le violet sert uniquement aux actions (boutons principaux, liens, focus) et n'apparaît pas en décoration.
- Barre de navigation flottante en forme de pilule, formes arrondies partout.
- Ton : tutoiement, phrases courtes (« Dépose ton zip », « 1 échec à corriger »).
- Le dashboard répond d'abord à une question : « est-ce que mon site est en ligne, et sinon pourquoi ? ».
- Le thème clair est le thème par défaut. Le thème sombre est complet et se choisit par une bascule, ou automatiquement selon `prefers-color-scheme`.

## Couleurs

Les tokens sont nommés comme les variables d'un thème shadcn/ui. Ils vont dans `apps/web/app/globals.css`.

| Token | Clair | Sombre | Usage |
|---|---|---|---|
| `--background` | `#f7f7f9` | `#17161d` | Fond de page |
| `--card` | `#ffffff` | `#1f1e27` | Cartes, nav, boîtes |
| `--muted` | `#f0eff4` | `#282632` | Puces, boutons secondaires, fonds d'icônes |
| `--border` | `#e4e2eb` | `#34313f` | Bordures de 1 px |
| `--foreground` | `#1d1b26` | `#ecebf2` | Texte principal |
| `--muted-foreground` | `#5c596a` | `#a7a3b6` | Texte secondaire |
| `--primary` | `#5446c2` | `#b3a8f2` | Actions, liens |
| `--primary-foreground` | `#ffffff` | `#17161d` | Texte sur `--primary` |
| `--ring` | `#5446c2` | `#b3a8f2` | Focus |

### Statuts

Chaque statut est une puce : un fond teinté, un texte de couleur, une icône et un libellé. Un statut ne repose jamais sur la couleur seule.

| Token | Clair (texte / fond) | Sombre (texte / fond) | Statuts de release | Icône Phosphor |
|---|---|---|---|---|
| `--ok` | `#0b6b3a` / `#d4f4e2` | `#7be0a8` / `#173527` | `LIVE` | `check-circle` |
| `--info` | `#1f55c7` / `#dce7ff` | `#94b6ff` / `#1c2a4d` | `UPLOADED`, `VALIDATING`, `BUILDING`, `APPROVED`, `DEPLOYING` (icône qui pulse) | `hammer`, `rocket-launch` |
| `--warn` | `#8a4b00` / `#ffe9c7` | `#ffc46b` / `#3d2a0e` | `AWAITING_APPROVAL` | `hourglass-medium` |
| `--err` | `#b3261e` / `#ffdcd8` | `#ff9a90` / `#43201d` | `INVALID`, `BUILD_FAILED`, `REJECTED`, `DEPLOY_FAILED` | `x-circle` |
| `--muted` | (neutre) | (neutre) | `CANCELLED`, `SUPERSEDED` | `minus-circle` |

### Tuiles d'apps

L'API attribue une couleur à chaque app à sa création (`hash(app.id) % 4`). L'utilisateur pourra la changer plus tard.

| Token | Clair | Sombre |
|---|---|---|
| `--c1` pêche | `#ffe0cc` | `#4a3528` |
| `--c2` menthe | `#cdeee3` | `#22433a` |
| `--c3` rose | `#ffd9e8` | `#4a2a3a` |
| `--c4` ciel | `#d3e7ff` | `#253a55` |
| `--tile-fg` | `#3a3550` | `#ecebf2` |

### Terminal (logs)

Le bloc de logs reste sombre dans les deux thèmes : fond `#1b1830` (`#0e0c16` en thème sombre, avec bordure), texte `#d9d5f0`, succès `#7be0a8`, valeurs `#c4b5ff`, horodatages `#9a94b8`.

## Typographie

| Usage | Police | Graisses |
|---|---|---|
| Interface et titres | Bricolage Grotesque (axe optique activé) | 400, 500, 600 |
| Logs, URLs, SHA, digests, variables, raccourcis clavier | Geist Mono | 400, 500 |

Les deux polices se chargent avec `next/font/google`.

| Élément | Taille | Graisse | Interlettrage |
|---|---|---|---|
| Corps | 14 px, interligne 1,5 | 400 | normal |
| `h1` (accueil) | 26 px, interligne 1,25 | 600 | -0,02em |
| `h2` (sections) | 19 px | 600 | -0,01em |
| Titre de carte | 16 px | 600 | -0,02em |
| Boutons | 13 px | 600 | normal |
| Puces, métadonnées | 12,5 px | 600 / 400 | normal |
| Logs | 12 px, interligne 1,65 | 400 | normal |

## Espacements et formes

- Base de 4 px, échelle Tailwind par défaut.
- Espaces courants : 12 px entre les cartes, 14 à 16 px de padding interne, 36 px entre les sections.
- Largeur de contenu maximale : 1100 px, centrée.

| Élément | Rayon |
|---|---|
| Cartes, boîtes, terminal, zone de dépôt (`--radius`) | 12 px |
| Tuiles d'app | 10 px |
| Icônes de la timeline | 9 px |
| Badges de code | 8 px |
| Boutons, puces, nav, champ de recherche | pilule (999 px) |
| Avatar, boutons ronds | cercle |

Pas d'ombres : la profondeur vient des bordures de 1 px et de la différence entre `--background` et `--card`.

## Icônes

- Phosphor Icons, style **Fill**, avec `@phosphor-icons/react` dans Next.js.
- Taille 18 px dans le texte, 15 px dans la timeline, 18 px dans les tuiles.
- Une icône par type d'app : `file-html` (statique), `atom` (React), `triangle` (Next.js).
- Navigation et actions : `magnifying-glass` (recherche), `upload-simple` (dépôt), `git-pull-request` (PR), `play-circle` (run CI), `check` / `x` (approuver / refuser), `moon` / `sun` (thème).

## Composants clés

| Composant | Description |
|---|---|
| Nav flottante | Pilule collante en haut (12 px du bord), logo, liens « Mes apps / Releases / À approuver » (le dernier pour l'admin seulement), recherche `⌘K`, bascule de thème, avatar. Lien actif : fond `--muted`, graisse 600 |
| Résumé d'accueil | `h1` « Salut Alice », puis une ligne de puces récapitulatives (« 2 en ligne », « 1 build en cours », « 1 échec à corriger ») |
| Carte d'app | Tuile colorée + icône du type, nom, URL en mono, puce de statut, puces « v3 » et « il y a 2 h » |
| Timeline de release | Verticale, une icône carrée arrondie par étape, filet de 2 px entre les étapes (vert une fois l'étape passée), étape courante en `--info` |
| Terminal | Bloc sombre, en-tête avec titre et lien « Tout voir », logs en Geist Mono |
| File d'approbation | Liste séparée par des filets. Chaque ligne : tuile, titre, auteur, liens PR et run CI, digest en badge mono, boutons « Approuver » (primaire) et « Refuser » (fond `--err-bg`) |
| Zone de dépôt | Bordure pointillée de 2 px teintée de `--primary`, icône dans un carré `--muted`, accessible au clavier (input caché, focus visible sur la zone) |
| Palette de commandes | `⌘K`, avec le composant `Command` de shadcn (cmdk) |
| Toasts | Composant Sonner de shadcn, pour le résultat des actions asynchrones |

Les composants shadcn/ui sont repris tels quels, en adaptant seulement leurs rayons et leurs couleurs à ces tokens.

## Mouvement

- Icône des statuts en cours : animation `pulse` de 1,6 s (opacité de 1 à 0,35).
- Transitions de survol : 150 ms.
- `prefers-reduced-motion: reduce` coupe toutes les animations.

## Points de rupture

Points de rupture Tailwind par défaut. En dessous de 880 px :
- les liens de la nav et le libellé de la recherche sont masqués ;
- le détail d'une app, le duo file d'approbation / dépôt et la charte passent sur une colonne.

La consultation (statut, logs) doit être confortable sur mobile. L'admin est pensée d'abord pour desktop.

## Accessibilité

- Contraste AA vérifié pour tous les couples texte/fond des deux thèmes.
- Focus visible partout : contour de 3 px en `--ring`, décalé de 3 px.
- Navigation complète au clavier, raccourcis `a` (approuver) et `r` (refuser) dans la file d'approbation.
- Les icônes décoratives portent `aria-hidden`, les boutons qui n'ont qu'une icône ont un `aria-label`.
