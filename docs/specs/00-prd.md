# PRD : Khoster

## Vue d'ensemble

Khoster est un PaaS minimal et multi-tenant qui tourne sur le homelab k3s (2 NUC, ArgoCD, Traefik, Cloudflare Tunnel). Il permet à quelques proches invités d'héberger un site web sans rien connaître à Docker, Kubernetes ou GitOps.

Le projet a deux objectifs de même poids :

1. Un produit qui marche et que des proches utilisent vraiment.
2. Un terrain d'apprentissage proche d'une production d'entreprise : microservices, opérateur Kubernetes, GitOps, files de jobs, observabilité, sécurité multi-tenant. Il doit pouvoir être présenté en entretien, schéma d'architecture à l'appui.

Coolify sert de référence fonctionnelle. Khoster s'en distingue par trois choix : Kubernetes plutôt que Docker sur une VM, GitOps (ArgoCD) plutôt qu'un déploiement impératif, et une validation humaine obligatoire avant chaque mise en ligne.

## Problème

Un proche qui a un portfolio, une app React ou un projet Next.js doit aujourd'hui choisir entre un hébergeur grand public (Vercel, Netlify), qui demande de comprendre Git et un minimum de CI, et un VPS, qui demande de tout administrer. L'administrateur du homelab, lui, a l'infrastructure mais aucun moyen simple et sûr d'y accueillir le code des autres.

## Utilisateurs

| Rôle | Qui | Besoin principal |
|---|---|---|
| Administrateur | Le propriétaire du homelab (un seul compte) | Inviter des gens, relire leur code avant toute mise en ligne, garder le cluster sain |
| Utilisateur | Quelques proches de confiance | « Je veux mettre mon site en ligne facilement, avec une URL à moi » |

Les utilisateurs sont de confiance et l'administrateur relit tout le code avant de le déployer. Le niveau d'isolation est dimensionné en conséquence (namespace par tenant, quotas, NetworkPolicies, PSS `restricted`). Héberger du code d'inconnus est hors périmètre.

## Parcours principal

1. L'administrateur saisit l'adresse email d'Alice. Alice reçoit une invitation et crée son compte (mot de passe).
2. Alice crée une app : nom `portfolio`, type « site statique », « app React » ou « app Next.js ». Son URL sera `portfolio-alice.mdlmr.fr`.
3. Alice dépose un zip de son projet. La plateforme le valide, le pousse dans une PR du repo `khoster-builds` et une CI GitHub construit l'image.
4. L'administrateur reçoit une notification. Il relit le diff de la PR sur GitHub et consulte le résultat du build dans Khoster, puis il approuve ou refuse en laissant un commentaire.
5. Si l'administrateur approuve, le site est en ligne en moins de 2 minutes et Alice reçoit un email. S'il refuse, Alice reçoit le motif.
6. Plus tard, Alice dépose une nouvelle version. L'administrateur ne relit que le diff. Si la nouvelle version pose problème, Alice revient à une version précédente en un clic, sans nouvelle relecture puisque ce code a déjà été validé.

## Fonctionnalités

### v1

| Domaine | Fonctionnalité |
|---|---|
| Comptes | Invitation par email (lien à usage unique, 7 jours), création de compte, connexion, déconnexion, mot de passe oublié |
| Comptes | Rôles `ADMIN` et `USER` ; l'admin peut désactiver un compte |
| Apps | Créer, renommer, supprimer une app ; trois types : statique, React (SPA), Next.js |
| Apps | URL automatique `<app>-<user>.mdlmr.fr` en HTTPS (wildcard existant) |
| Apps | Variables d'environnement : de build (publiques, intégrées au bundle) et runtime (secrets possibles, Next.js uniquement) |
| Apps | Ressources fixes : 256 Mo de mémoire par app, 4 apps maximum par utilisateur par défaut, quota réglable par l'admin (ADR 0018) |
| Releases | Upload d'un zip, validation, build GitHub Actions, suivi du statut en temps réel |
| Releases | File d'approbation pour l'admin : lien vers la PR, logs CI, digest de l'image, approuver ou refuser avec commentaire |
| Releases | Historique des versions et rollback vers une version déjà approuvée |
| Releases | Une seule release en cours par app : un nouvel upload annule la précédente si elle n'est pas encore approuvée |
| Observabilité | Logs du site dans le dashboard (lus dans Loki, filtrés par tenant) |
| Notifications | Emails : invitation, release à valider (admin), release en ligne, refusée, en échec |
| Admin | Vue de tous les utilisateurs et de toutes les apps, journal d'audit |

### v2

| Fonctionnalité | Note |
|---|---|
| Métriques par app (CPU, RAM, requêtes, latence, redémarrages) | Proxy PromQL avec label `namespace` imposé |
| Notifications Slack ou Discord pour l'admin | Le homelab a déjà des webhooks Slack |
| Quotas réglables par utilisateur depuis l'UI admin, tailles d'app au choix | |
| 2FA TOTP | |
| Tokens API personnels | |
| Bases de données à la demande (CloudNativePG par tenant) | Gros chantier : stockage, backups, quotas |
| Scale-to-zero des apps inactives | KEDA HTTP add-on |
| Next.js en `output: 'standalone'` | Images plus légères |
| Suppression des anciennes images GHCR | |
| Upload par connexion d'un repo GitHub de l'utilisateur | En plus du zip |

### Hors périmètre

| Fonctionnalité Coolify | Raison |
|---|---|
| Domaines personnalisés | Demande Cloudflare for SaaS ou une autre exposition que le tunnel |
| docker-compose | Ne correspond pas au modèle Kubernetes |
| Terminal web dans le conteneur | Surface d'attaque disproportionnée |
| Dockerfile fourni par l'utilisateur | Les Dockerfiles de la plateforme garantissent des images non-root compatibles PSS `restricted` |
| Build dans le cluster | Trop coûteux pour 2 NUC ; GitHub Actions s'en charge |
| Sous-sous-domaines (`a.b.mdlmr.fr`) | Pas couverts par le certificat Cloudflare gratuit |

## Critères de succès

| Critère | Cible |
|---|---|
| Upload jusqu'à « en attente de validation » | < 5 min pour un site React typique |
| Approbation jusqu'à « en ligne » | < 2 min |
| Rollback | < 2 min, sans rebuild |
| Opérations manuelles | Aucun `kubectl` nécessaire pour créer, mettre à jour ou supprimer un site |
| Reconstruction | La plateforme se redéploie depuis Git et les backups (Postgres sur Garage) sans étape non documentée |
| Isolation | Un pod d'un tenant ne peut joindre ni un autre tenant, ni le namespace `khoster`, ni le LAN (test automatisé) |
| Observabilité | Chaque requête de déploiement se suit dans Tempo, de l'API jusqu'au commit GitOps |
| Présentation | Un schéma d'architecture et une démo de 5 minutes du parcours principal |
