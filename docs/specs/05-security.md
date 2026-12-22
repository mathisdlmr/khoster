# Sécurité

## Principes

- Moindre privilège pour chaque composant : l'API ne peut rien écrire dans le cluster, l'opérateur ne lit aucun Secret, la CI de build n'a qu'un droit d'écriture GHCR.
- Toute entrée utilisateur est non fiable, y compris celle d'un proche : les zips, les variables d'environnement et les noms d'app sont validés côté serveur.
- Pas de secret dans Git, ni dans les logs, ni dans `audit_logs`.
- Les conventions du homelab s'appliquent (PSS, securityContext, NetworkPolicies, ESO). Ce document ne liste que ce qui est propre à Khoster.

## Modèle de menace

| Acteur | Capacité | Risque principal | Réponse |
|---|---|---|---|
| Internet anonyme | Atteint `khoster.mdlmr.fr` et les sites | Brute force du login, abus du webhook, scan | Rate limiting, signature HMAC du webhook, aucune route non authentifiée hors santé (probes, sans détail), login, refresh, mot de passe oublié, inscription par invitation et webhook ; `/metrics` est sur un port à part, jamais routé par l'Ingress |
| Utilisateur légitime | Compte, upload de zips | Fichier malveillant (zip-slip, zip bomb), accès aux apps d'un autre | Validation du zip, contrôle de propriété sur chaque ressource, tests d'autorisation |
| Compte utilisateur compromis | Comme ci-dessus | Pousser du code malveillant | Relecture humaine obligatoire avant toute mise en ligne |
| Site d'un tenant compromis | Exécute du code dans `tenant-<user>` | Mouvement latéral | PSS `restricted`, aucun token de ServiceAccount, NetworkPolicy qui n'autorise que l'entrée depuis Traefik et la sortie vers Internet, LAN bloqué par le homelab |
| Code non relu dans la CI | Runner GitHub | Vol de secrets | Workflow sans secret, `GITHUB_TOKEN` limité à `packages: write`, Dockerfiles lus depuis `main` |
| Fuite de la clé de la GitHub App | Écriture dans `khoster-builds` et `khoster-gitops` | Déployer une image arbitraire | Clé dans Infisical ; l'AppProject `khoster-tenants` limite ce qu'ArgoCD accepte depuis ce repo (CRs Khoster dans `tenant-*`) ; protection de branche sur `khoster-gitops` |

Accepté explicitement : les sites des tenants partagent le domaine `mdlmr.fr` avec les UIs d'admin du homelab et peuvent poser des cookies sur `.mdlmr.fr` (ADR 0002). Le risque est faible parce que tout le code est relu, et les cookies de Khoster sont en `__Host-`, ce qui empêche un sous-domaine de les écraser.

## Authentification

- Mot de passe : 12 caractères minimum, haché en argon2id.
- Access token : JWT signé (HS256, secret dans Infisical), durée de vie 15 min, contient `sub`, `role` et `slug`. Le front le garde en mémoire et l'envoie en `Authorization: Bearer`.
- Les routes `/api/auth/*` exigent `Sec-Fetch-Site: same-origin` quand l'en-tête est présent : les sites des tenants sont same-site avec la plateforme ([ADR 0014](../adr/0014-cookie-refresh-path.md)).
- Refresh token : 32 octets aléatoires, haché en base, cookie `__Host-khoster_rt` (`HttpOnly`, `Secure`, `SameSite=Strict`, `Path=/` : voir [ADR 0014](../adr/0014-cookie-refresh-path.md)), durée de vie 7 jours. Une rotation a lieu à chaque refresh ; si un token déjà tourné est présenté, toute la famille est révoquée.
- Logout : révocation de la famille courante. « Déconnecter toutes les sessions » révoque toutes les familles de l'utilisateur.
- Désactiver un compte révoque ses refresh tokens ; l'access token expire dans les 15 min.
- Rate limiting (Redis) : 5 tentatives de login par minute par IP et par email, 3 demandes de reset par heure par email. La réponse est identique, que l'email existe ou non.
- Uploads : 20 par heure et par utilisateur, et au plus 300 fichiers binaires par release et par heure et par utilisateur (budget Redis du worker, rendu si la release est refusée). Chaque fichier binaire coûte un appel `createBlob`, et le quota GitHub (environ 500 créations de contenu par heure) est partagé par tous les tenants : deux utilisateurs au maximum de leur budget l'épuisent encore. C'est accepté, les comptes sont invités. Si ça arrive, la piste est de réutiliser les blobs déjà présents dans le repo.
- Un compte désactivé ou supprimé garde son access token jusqu'à 15 min : il peut encore lire, mais toute requête qui écrit vérifie son statut en base et répond 401 `ACCOUNT_DISABLED`.
- Le dashboard et l'API refusent d'être affichés dans un cadre (`X-Frame-Options: DENY`, `frame-ancestors 'none'`) : les sites des tenants sont same-site, un cadre porterait la session de l'admin (clickjacking).
- IP client (clé du rate limiting, journal d'audit) : la requête passe par Cloudflare, cloudflared (pod) puis Traefik (pod). Traefik fait confiance au `X-Forwarded-For` venant du CIDR des pods (`forwardedHeaders.trustedIPs`, réglé côté homelab) et y ajoute l'IP de cloudflared ; l'API (`trust proxy` = `loopback, linklocal, uniquelocal`) retient le premier saut non privé en partant de la droite, donc l'IP ajoutée par Cloudflare. Une valeur forgée par le client reste à gauche et n'est pas lue. Seuls des pods peuvent écrire ces en-têtes, et ceux des tenants ne joignent pas Traefik directement (leur CiliumNetworkPolicy n'autorise que le monde et le DNS). Le cas est testé dans `health.controller.test.ts`.
- Premier admin : commande CLI `pnpm --filter api cli create-admin --email ...`, lancée une fois à la main. Pas d'auto-inscription.

## Autorisation

Interfaces d'admin de la plateforme : pgAdmin (`pgadmin-khoster.mdlmr.fr`, rôle `app` de `khoster-db`, lecture et écriture) et RedisInsight (`redis-khoster.mdlmr.fr`, sans login, toutes les commandes Redis). Leur seule barrière face à Internet est Cloudflare Access (application `Homelab admin` du homelab, hosts ajoutés à la main) ; pgAdmin garde en plus son propre login. Ces hosts ne peuvent pas être pris par un tenant : le slug `khoster` est réservé. Désactivées par défaut (`adminTools.enabled`), le homelab ne les active qu'une fois les hosts protégés.

- Guards NestJS : `JwtAuthGuard` global, `@Roles('ADMIN')` pour les routes admin, vérification de propriété (`app.owner_id == user.id`, sauf admin) dans chaque service. Pas de RBAC plus fin en v1.
- Chaque route a un test d'autorisation : anonyme refusé, autre utilisateur refusé, propriétaire accepté, admin accepté.
- Logs : l'API construit elle-même la requête LogQL avec `namespace="tenant-<slug>"`, `container="app"` et `pod=~"<app>-[a-z0-9]+-[a-z0-9]+"` (Alloy ne pose pas de label `app` ; les deux segments générés du nom de pod n'ont pas de tiret, donc `blog` ne lit pas les pods de `blog-v2`). Le client ne choisit qu'une fenêtre parmi 15 min, 1 h, 6 h, 24 h et un nombre de lignes ; aucun fragment de requête ne vient de lui.
- Activité : même principe pour Prometheus (`activityQueries`) : mêmes namespace et pods, et le Service Traefik `tenant-<slug>-<app>-http@kubernetes`. Le client ne choisit qu'une fenêtre (1 h, 6 h, 24 h, 7 jours). Aucune IP ni aucun visiteur unique : des agrégats seulement.
- Traces : les spans Redis ne gardent que la commande (les clés du rate limiting contiennent emails et IP), les requêtes Postgres sont paramétrées (aucune valeur dans les spans).

## Webhook GitHub

- Vérification de `X-Hub-Signature-256` en comparaison à temps constant, sur le corps brut, avant tout parsing.
- Dédoublonnage par `X-GitHub-Delivery` (`webhook_deliveries`).
- Seuls les événements attendus, venant des repos `khoster-builds` et `khoster-gitops`, sont traités ; les autres reçoivent un `204` et sont ignorés.

## Secrets

| Secret | Emplacement Infisical | Consommateur |
|---|---|---|
| Secret JWT | `/khoster/JWT_SECRET` | api |
| Clé privée de la GitHub App, app id, secret webhook | `/khoster/github/*` | api, worker |
| Identifiants SMTP Resend | `/khoster/smtp/*` | worker |
| Clés Garage | `/khoster/garage/*` | api, worker, CNPG |
| Token du rôle `khoster-worker` du projet ArgoCD `khoster-tenants` (`get` seul) | `/khoster/argocd/TOKEN` | worker |
| Identité machine de l'API sur le projet `khoster-tenants` (écriture, ADR 0016) et id du projet | `/khoster/infisical/*` | api |
| Identité machine d'ESO sur le projet `khoster-tenants` (lecture) | `/khoster/infisical-eso/*` | `ClusterSecretStore` `infisical-tenants` |
| Login de pgAdmin (`PGADMIN_DEFAULT_EMAIL`, `PGADMIN_DEFAULT_PASSWORD`) | `/khoster/pgadmin/*` | pgAdmin |
| PAT de pull GHCR | `/khoster/ghcr/PULL_TOKEN` | ClusterExternalSecret vers les namespaces tenants |
| Secrets runtime des apps | `/khoster/tenants/<user>/<app>/<KEY>` | ExternalSecret dans `tenant-<user>` |

Les valeurs secrètes saisies par un utilisateur sont écrites dans le projet Infisical `khoster-tenants` par l'API, pendant la requête (jamais par une file : elles ne passent pas par Redis), puis ne sont plus jamais renvoyées au front (seuls les noms sont affichés, remplacement et suppression possibles). Le champ `value` des requêtes est masqué dans les logs.

## Protection des données

- Données personnelles stockées : email, nom affiché, IP dans `audit_logs`. Rétention de `audit_logs` : 1 an.
- Supprimer un compte (admin seulement, jamais un compte admin ni le sien) : dans la requête, le compte est désactivé et déconnecté, ses releases en attente annulées, ses apps masquées et son dossier Infisical supprimé. Cinq minutes plus tard (le temps que `close-release` ferme les PR), le job `delete-account` retire `tenants/<user>/` de `khoster-gitops` (l'ApplicationSet supprime l'Application, dont le finalizer emporte les CRs puis le namespace), efface l'IP de ses lignes d'audit et son email des métadonnées, supprime ses invitations reçues, puis l'utilisateur ; le reste part en cascade. Images GHCR en v2.
- Sessions actives : chacun liste ses appareils connectés (familles de refresh tokens vivantes, user agent, première et dernière activité) et en déconnecte un, ou tous.
- Backups Postgres chiffrés côté Garage, rétention 14 jours, restauration testée à chaque milestone d'exploitation.

## Dépendances et chaîne d'approvisionnement

- Renovate sur le monorepo, sans auto-merge, comme dans le homelab.
- gitleaks en CI sur l'historique complet (même workflow que le homelab).
- Images de la plateforme : bases officielles minimales (`node:<lts>-slim` ou distroless, `gcr.io/distroless/static` pour l'opérateur), utilisateur non-root, sans npm à l'exécution. Trivy en CI : échec sur toute vulnérabilité `HIGH` ou `CRITICAL` corrigeable d'une image, et sur toute erreur de configuration `HIGH` ou `CRITICAL` des charts. Les exceptions acceptées sont dans `.trivyignore.yaml`, chacune avec sa raison.
- Actions GitHub épinglées par SHA, workflow en lecture seule par défaut (un job qui écrit le déclare).
- Les images des tenants utilisent des bases épinglées par digest dans `templates/`, mises à jour par Renovate dans `khoster-builds`.

## Signalement d'incident

Projet personnel : un incident (fuite de secret, site compromis) se traite ainsi.

1. Couper : supprimer la CR `App` concernée de `khoster-gitops`, ou désactiver le compte.
2. Révoquer le secret concerné dans Infisical et chez son émetteur (GitHub, Resend).
3. Consigner l'incident dans `docs/incidents/AAAA-MM-JJ-<sujet>.md` : chronologie, cause, correction.
