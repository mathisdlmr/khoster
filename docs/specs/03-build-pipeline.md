# Pipeline de build et cycle de vie d'une release

## Principe

L'utilisateur dépose un zip. La plateforme le pousse dans une PR du repo `khoster-builds`, GitHub Actions en fait une image, l'admin relit le diff et approuve dans Khoster. Rien n'est compilé dans le cluster et l'utilisateur ne fournit jamais de Dockerfile.

## Upload

`POST /api/apps/:id/releases`, en multipart.

| Limite | Valeur | Raison |
|---|---|---|
| Taille du zip | 50 Mo | Cloudflare limite les requêtes à 100 Mo sur l'offre gratuite |
| Taille décompressée | 200 Mo | Protection contre les zip bombs |
| Nombre de fichiers | 10 000 | Idem |
| Taille d'un fichier | 20 Mo | Limite pratique de l'API Git Data |

L'API envoie le flux vers Garage (`khoster-uploads/<releaseId>.zip`) sans le garder en mémoire, puis répond `202` avec la release au statut `UPLOADED`.

## Validation (worker, job `process-upload`)

La décompression se fait dans un répertoire temporaire, entrée par entrée, en comptant les octets réellement écrits.

Rejet immédiat (release `INVALID`, motif affiché à l'utilisateur) :
- un chemin absolu, contenant `..` ou un lien symbolique (zip-slip) ;
- un dépassement d'une des limites ci-dessus pendant la décompression ;
- un type incohérent avec le contenu :
  - `static` : un `index.html` à la racine (après retrait d'un éventuel dossier racine unique) ;
  - `react` : un `package.json` avec un script `build` et un lockfile (`package-lock.json`, `pnpm-lock.yaml` ou `yarn.lock`) ;
  - `nextjs` : comme `react`, avec `next` dans les dépendances et au moins un fichier dans `app/`, `pages/`, `src/app/` ou `src/pages/` (un zip fait sans récursion garde les dossiers mais pas leurs fichiers, et `next build` échoue).
  - si le fichier attendu (`index.html` ou `package.json`) n'est trouvé que plus bas, le message nomme le dossier le moins profond qui le contient : la personne a zippé le dossier parent.

Retirés automatiquement et signalés dans la timeline : `node_modules/`, `.git`, `.next/`, `.env*`, `.DS_Store`, `__MACOSX/` à n'importe quelle profondeur ; `dist/` et `build/` à la racine des projets `react` et `nextjs` seulement (dans un site `static`, ce sont du contenu) ; un `khoster.json` à la racine, que la plateforme écrit elle-même (une copie fournie choisirait le type et le tag de l'image).

Les fichiers `.env*` sont retirés et non rejetés, pour ne pas bloquer un utilisateur qui les a zippés par erreur. La timeline lui dit de déclarer ces valeurs dans les variables de l'app.

## Repo `khoster-builds`

```
khoster-builds/
├── .github/workflows/build.yaml
├── templates/
│   ├── static/Dockerfile        nginx-unprivileged, copie des fichiers
│   ├── react/Dockerfile         build node, puis nginx-unprivileged (fallback SPA vers index.html)
│   ├── nextjs/Dockerfile        build node, puis `next start` en uid 1000, port 8080
│   ├── node/build.mjs           étape de build react et nextjs : lit khoster.json, installe, build
│   └── nginx/                   default.conf (static) et spa.conf (react) : port 8080, pid et cache dans /tmp
└── tenants/
    └── alice/
        └── portfolio/
            ├── khoster.json     généré par la plateforme
            └── ...              code de l'utilisateur
```

`khoster.json` :

```json
{
  "tenant": "alice",
  "app": "portfolio",
  "type": "react",
  "release": 3,
  "outputDir": "dist",
  "buildEnv": { "VITE_API_URL": "https://example.com" }
}
```

`outputDir` vaut par défaut `dist`, ou `build` si le projet utilise `react-scripts`. L'utilisateur peut le modifier dans le formulaire de l'app.

## Branche, PR, tag, image

| Élément | Format |
|---|---|
| Branche | `release/alice/portfolio/3` |
| PR | « alice/portfolio : release 3 », corps : slug de l'auteur, type, fichiers retirés, lien vers l'app dans Khoster. Pas de nom affiché ni d'email : le code de `khoster-builds` passe par la CI et le repo pourrait devenir public |
| Tag Git (posé à l'approbation) | `alice/portfolio/v3` |
| Image | `ghcr.io/mathisdlmr/khoster-apps/alice-portfolio`, tags `v3` et `sha-<head>`, déployée par digest |

Le worker écrit le commit en remplaçant entièrement le dossier `tenants/alice/portfolio/` : le diff de la PR montre exactement ce qui change depuis la version en ligne. La PR ne touche que ce dossier.

## Workflow `build.yaml`

- Déclenchement : `pull_request` sur `main`, filtré sur `tenants/**`.
- Permissions : `contents: read`, `packages: write`. Aucun autre secret disponible dans ce workflow.
- Étapes :
  1. Vérifier que la PR modifie un seul dossier `tenants/<tenant>/<app>/`, sinon échec.
  2. Lire `khoster.json`.
  3. Build avec `docker/build-push-action`, le Dockerfile venant de `templates/<type>/` de la **branche `main`** (récupéré par un checkout séparé), jamais de la PR. Contexte de build : le dossier de l'app ; `templates/` de `main` est passé en contexte nommé `templates`.
  4. Variables de build : `node/build.mjs` lit `buildEnv` et `outputDir` dans `khoster.json`, dans le conteneur de build. Pas de build args, que le Dockerfile devrait déclarer un par un.
  5. Pousser l'image, écrire son digest dans `digest.txt` et le publier comme artefact `digest` du run.
- Le build s'exécute avant la relecture humaine. Le code non relu ne tourne que sur un runner GitHub éphémère, qui n'a accès qu'au droit d'écrire dans GHCR.

## Retour vers Khoster

La GitHub App est abonnée à `workflow_run` (`completed`) et `pull_request` (`closed`).

- Build réussi : l'API télécharge l'artefact `digest` du run via l'API Actions (les sorties de job ne sont pas exposées par l'API REST), enregistre le digest et passe la release à `AWAITING_APPROVAL`. L'admin est notifié.
- Build échoué : la release passe à `BUILD_FAILED`, avec le lien vers les logs du run. L'utilisateur est notifié.
- PR fermée hors de Khoster : la release passe à `CANCELLED`. L'événement est ignoré si `merged: true` ou si la release est déjà `APPROVED` ou au-delà, parce que le merge fait par Khoster à l'approbation déclenche lui aussi `pull_request: closed`.

Un job répétable `reconcile-releases` (toutes les 15 s, dans le worker) suit les déploiements et rattrape ce qui s'est perdu :

- `DEPLOYING` : lit la CR `App` et passe à `LIVE` ou `DEPLOY_FAILED` (10 min au plus) ;
- `APPROVED` depuis plus d'une minute : remet `approve-release` en file (un job en échec est relancé) ;
- `BUILDING` depuis plus de 15 min : interroge GitHub sur le run du commit de la release et applique le même traitement que le webhook `workflow_run`.

## Approbation et refus

L'écran d'approbation affiche le lien vers le diff de la PR, le lien vers le run CI, le digest et la taille de l'image, les fichiers retirés, les variables de build et le type.

- Approuver : la release passe à `APPROVED` dans la requête même (un nouvel upload ou une annulation simultanés reçoivent un conflit, jamais l'inverse), puis le job `approve-release` de la file `gitops` (concurrence 1) fait le merge squash de la PR au commit construit, le tag `<user>-<app>-r<n>`, l'écriture de la CR `App` et le refresh ArgoCD, et passe la release à `DEPLOYING`.
- Refuser (commentaire obligatoire) : la release passe à `REJECTED`, puis `close-release` ferme la PR avec le commentaire ; l'utilisateur est notifié avec le motif.

## Cycle de vie d'une release

```
UPLOADED ──→ VALIDATING ──→ BUILDING ──→ AWAITING_APPROVAL ──→ APPROVED ──→ DEPLOYING ──→ LIVE ──→ SUPERSEDED
                 │              │               │                              │
                 ▼              ▼               ▼                              ▼
              INVALID     BUILD_FAILED       REJECTED                    DEPLOY_FAILED

Avant APPROVED, à tout moment : → CANCELLED (annulation par l'utilisateur, nouvel upload, PR fermée)
```

Règles :
- Une seule release non terminée par app. Un nouvel upload passe la précédente à `CANCELLED` et ferme sa PR.
- Chaque transition écrit une ligne dans `release_events`. Les transitions sont validées par une table de transitions dans le code, testée unitairement.
- Les statuts terminaux sont `INVALID`, `BUILD_FAILED`, `REJECTED`, `CANCELLED`, `DEPLOY_FAILED`, `SUPERSEDED`.
- Rollback : possible vers toute release `SUPERSEDED` de l'app. Il crée une nouvelle release qui reprend le digest et le commit de l'ancienne, part directement de `APPROVED` et porte `rollback_of`.
- Idempotence : chaque job vérifie le statut courant avant d'agir. Un `approve-release` rejoué sur une PR déjà mergée passe directement au commit GitOps. Un commit GitOps dont le contenu est identique au fichier existant n'est pas recréé.
