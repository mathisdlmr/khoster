# 0015 : pgAdmin et RedisInsight derrière Cloudflare Access

Statut : accepté (2026-12-20).

## Contexte

Le premier déploiement de M3 a buté sur un envoi d'email difficile à diagnostiquer : il fallait inspecter les jobs BullMQ dans Redis et les tables dans Postgres avec `kubectl exec` et `redis-cli` ou `psql`. L'admin veut une interface de gestion pour les deux.

## Options

- Port-forward seul (`kubectl port-forward`) : rien d'exposé, mais il faut l'accès à l'API kube, donc le tailnet, et une commande à chaque usage.
- Ingress public derrière Cloudflare Access : même modèle que les autres UIs d'admin du homelab (ArgoCD, Grafana, Longhorn), utilisable depuis un navigateur.

## Décision

- pgAdmin sur `pgadmin-khoster.mdlmr.fr` et RedisInsight sur `redis-khoster.mdlmr.fr`, derrière l'application Cloudflare Access `Homelab admin`. pgAdmin garde son propre login (`/khoster/pgadmin/*`), RedisInsight n'en a pas : Access est sa seule barrière.
- Les deux hosts suivent le format des sites (`<app>-<user>.mdlmr.fr`) avec l'utilisateur `khoster`, un slug réservé (`RESERVED_SLUGS`) : aucun tenant ne peut les prendre.
- pgAdmin se connecte avec le rôle `app` de `khoster-db` (propriétaire de la base, lecture et écriture), par le pgpass du Secret écrit par CloudNativePG : pas de rôle ni de secret de plus, et l'admin peut corriger une donnée.
- Désactivés par défaut dans le chart (`adminTools.enabled`). Le homelab les active une fois les hosts ajoutés à Access : un merge du chart ne peut pas exposer RedisInsight sans protection.

## Conséquences

- Un contournement ou une mauvaise configuration d'Access expose Redis (jobs en cours, dont des liens d'invitation et de reset à usage unique) et la base en écriture. Tout host d'admin ajouté au chart doit d'abord être ajouté à Access.
- L'état des deux outils est en `emptyDir` : préférences et historique de requêtes sont perdus à chaque redémarrage, les connexions sont recréées depuis le chart.
- À revoir si d'autres personnes que l'admin reçoivent l'accès : il faudrait alors un rôle Postgres en lecture seule.
