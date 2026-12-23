# Design system : Fil

Direction retenue le 2026-12-23 (ADR 0019), en remplacement de « Kiosque Quotidien ». La maquette de référence est la proposition 6 de `docs/design/propositions/index.html` (`?s=6`), sauf pour la barre haute. Les tokens de `apps/web/app/globals.css` font foi pour les valeurs.

## Identité

- Une interface familière, dans l'esprit des réseaux sociaux de Meta : fil de panneaux blancs sur fond gris, un seul bleu. Aucun logo ni police de Meta n'est repris, et la barre haute s'en écarte volontairement.
- Le bleu sert aux actions, aux liens et au compteur de relecture, jamais à la décoration.
- Chaque app a son disque de couleur, qui sert de repère visuel.
- Ton : tutoiement, phrases courtes (« Dépose ton zip », « 1 échec à corriger »).
- Le dashboard répond d'abord à une question : « est-ce que mon site est en ligne, et sinon pourquoi ? ».
- Thème clair et thème sombre complets. Le choix suit `prefers-color-scheme`, une bascule permet d'en changer.

## Couleurs

Les tokens sont nommés comme les variables d'un thème shadcn/ui.

| Token | Clair | Sombre | Usage |
|---|---|---|---|
| `--background` | `#f0f2f5` | `#14191f` | Fond de page, bloc de logs |
| `--card` | `#ffffff` | `#212830` | Panneaux, champs |
| `--muted` | `#e7eaee` | `#323b45` | Boutons secondaires et destructifs, puces neutres, fond des jauges |
| `--border` | `#dfe3e8` | `#38424d` | Filets de 1 px |
| `--foreground` | `#1c2b33` | `#e6eaee` | Texte principal |
| `--muted-foreground` | `#596771` | `#aab4be` | Texte secondaire |
| `--primary` | `#0a5fe0` | `#7db0ff` | Actions, liens |
| `--primary-foreground` | `#ffffff` | `#0b1a30` | Texte sur `--primary` |
| `--ring` | `#0a5fe0` | `#7db0ff` | Focus |

### Statuts

Chaque statut est une puce : un fond teinté, un texte de couleur, une icône et un libellé. Un statut ne repose jamais sur la couleur seule.

| Token | Clair (texte / fond) | Sombre (texte / fond) | Statuts de release | Icône Phosphor |
|---|---|---|---|---|
| `--ok` | `#1b6b35` / `#dbf3e0` | `#86d99b` / `#1d3a27` | `LIVE` | `check-circle` |
| `--info` | `#0a55c8` / `#e1edff` | `#93bdff` / `#1c3357` | `UPLOADED`, `VALIDATING`, `BUILDING`, `APPROVED`, `DEPLOYING` (icône qui pulse) | `hammer`, `rocket-launch` |
| `--warn` | `#7d4e00` / `#fdeecb` | `#f3c56a` / `#40300f` | `AWAITING_APPROVAL` | `hourglass-medium` |
| `--err` | `#b8202c` / `#fde3e5` | `#ff9d9d` / `#4a2226` | `INVALID`, `BUILD_FAILED`, `REJECTED`, `DEPLOY_FAILED` | `x-circle` |
| `--muted` | (neutre) | (neutre) | `CANCELLED`, `SUPERSEDED` | `minus-circle` |

### Disques d'apps

La couleur vient de l'identifiant de l'app (`hash(app.id) % 4`).

| Token | Clair (icône / fond) | Sombre (icône / fond) |
|---|---|---|
| `--c1` ambre | `#7a4400` / `#ffe2b8` | `#ffcf8f` / `#4d3714` |
| `--c2` menthe | `#0a5d52` / `#cdf0ea` | `#93e0d2` / `#17423c` |
| `--c3` rose | `#8c1d62` / `#f9d9ec` | `#f7b3dc` / `#4b2340` |
| `--c4` ciel | `#0a4db8` / `#d5e5ff` | `#a9caff` / `#1f3a63` |

## Typographie

| Usage | Police | Graisses |
|---|---|---|
| Interface et titres | Figtree | 400 à 700 |
| Logs, SHA, digests, variables | Geist Mono | 400, 500 |

Les deux polices se chargent avec `next/font/google`.

| Élément | Taille | Graisse |
|---|---|---|
| Corps, champs | 16 px, interligne 1,5 | 400 |
| `h1` | 30 px | 700 |
| `h2` (panneaux, sections) | 20 px | 700 |
| Titre de carte | 18 px | 700 |
| Boutons | 15 px (14 px en petit) | 600 |
| Puces, métadonnées, aides, étiquettes | 14 px | 400 à 600 |
| Liens de la barre | 15 px | 500 |
| Logs | 13 px | 400 |

Les tailles sont les tailles réelles : l'ancien agrandissement `zoom: 1.1` sur ordinateur est supprimé.

## Espacements et formes

- Base de 4 px, échelle Tailwind par défaut. 16 px entre les panneaux, 24 px entre les colonnes de l'accueil, 18 px de padding interne.
- Largeur de contenu maximale : 1280 px. Relecture : 680 px. Journal : 896 px.
- Un panneau (classe `panel`) : fond `--card`, rayon de 12 px, ombre d'un pixel (`--shadow`), pas de bordure.

| Élément | Rayon |
|---|---|
| Panneaux, zone de dépôt (`--radius`) | 12 px |
| Champs, bloc de logs, choix du type, logo, avatar, lien actif de la barre | 10 px |
| Boutons, puces, listes déroulantes | pilule |
| Disques d'app, étapes de la timeline | cercle |

## Icônes

- Phosphor Icons, style **Bold**, avec `@phosphor-icons/react`.
- Une icône par type d'app : `file-html` (statique), `atom` (React), `triangle` (Next.js).

## Composants clés

| Composant | Description |
|---|---|
| Barre haute | Pleine largeur, collante, fond `--background` et filet en bas, alignée sur la largeur du contenu. Logo puis liens en texte seul à gauche, lien actif sur un fond `--card` ; compte, bascule de thème et déconnexion à droite. L'admin voit sur « Relecture » le nombre de releases en attente |
| Accueil | Trois colonnes : salutation et résumé, fil des apps, quotas |
| Carte d'app | Disque, nom, adresse, puce de statut, puis un pied avec le type, la version et l'ancienneté. Toute la carte ouvre l'app |
| Page d'une app | En-tête en panneau, puis trois colonnes : release en cours ; dépôt, activité et logs ; historique, variables, secrets et suppression |
| Timeline de release | Verticale, un disque par étape, filet de 2 px (vert une fois l'étape passée), étape courante en `--info` |
| Logs | Bloc `--background` en Geist Mono, qui suit le thème |
| File de relecture | Une colonne centrée, un panneau par release, « Approuver » (primaire) et « Refuser… » qui ouvre le motif |
| Zone de dépôt | Bordure pointillée de 2 px teintée de `--primary`, icône dans un disque, accessible au clavier (input caché, focus visible sur la zone) |
| Toasts | Composant Sonner de shadcn, pour le résultat des actions asynchrones |

La palette de commandes `⌘K` et les raccourcis `a` / `r` de la relecture, prévus par la charte précédente, n'ont pas été réalisés.

## Mouvement

- Icône des statuts en cours : animation `pulse` de 1,6 s (opacité de 1 à 0,35).
- Transitions de survol : 150 ms.
- `prefers-reduced-motion: reduce` coupe toutes les animations.

## Points de rupture

| Largeur | Effet |
|---|---|
| Moins de 1280 px (`xl`) | Accueil et page d'une app passent à deux colonnes, la troisième se place en dessous ou au-dessus |
| Moins de 1024 px (`lg`) | Une colonne |
| Moins de 900 px | Les liens de la barre passent sur une seconde ligne qui défile. Aucun lien n'est masqué |

La consultation (statut, logs) doit être confortable sur mobile. L'admin est pensée d'abord pour desktop.

## Accessibilité

- Contraste AA vérifié pour tous les couples texte/fond des deux thèmes.
- Focus visible partout : contour de 3 px en `--ring`, décalé de 2 px.
- Navigation complète au clavier.
- Les icônes décoratives portent `aria-hidden`, les boutons qui n'ont qu'une icône ont un `aria-label`.
