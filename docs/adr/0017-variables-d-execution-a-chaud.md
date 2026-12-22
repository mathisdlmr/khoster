# 0017 : variables d'exécution appliquées sans nouvelle release

Statut : accepté (2026-12-22). Modifie la dernière règle de l'[ADR 0016](0016-projet-infisical-des-tenants.md) pour les variables d'exécution.

## Contexte

Les variables d'exécution d'une app Next.js n'étaient prises en compte qu'à la release suivante, qui repasse par la relecture de l'admin. Changer une URL d'API demandait donc un nouveau zip et une approbation, alors que le code ne change pas.

## Décision

- Les variables d'exécution se règlent une par une sur la page de l'app (`PUT`/`DELETE /api/apps/:id/variables/:key`), plus à la création.
- Chaque modification met en file un job gitops `sync-app`, sans relecture : il réécrit la CR `App` de la release déployée ou en cours de déploiement, même image et même numéro, avec les variables du moment. L'opérateur relance le Deployment.
- Pas de ConfigMap : la CR reste la seule source de l'état désiré, et le job réutilise l'écriture de la CR d'`approve-release`.
- Le job n'a pas d'id fixe : une modification faite pendant qu'un job tourne a son propre job, qui relit la base. Un fichier identique n'est pas recommité.
- Ajouter le premier secret ou retirer le dernier passe aussi par `sync-app` (`secretsRef` change). Changer la valeur d'un secret existant attend toujours le redémarrage suivant (ESO relit Infisical toutes les 5 min).

## Conséquences

- Une variable d'exécution ne change pas le code servi : l'admin relit le code, pas la configuration. Un tenant peut toujours mettre une valeur qui casse son site, et la corriger de la même façon.
- Les variables de build restent liées à la release : elles changent le bundle, donc demandent un rebuild relu.
