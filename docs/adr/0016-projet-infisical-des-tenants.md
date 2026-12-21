# 0016 : projet Infisical dédié aux secrets des tenants

Statut : accepté (2026-12-21). Remplace [ADR 0009](0009-secrets-des-apps.md).

## Contexte

L'ADR 0009 prévoyait d'écrire les secrets des apps dans le projet Infisical du homelab, sous `/khoster/tenants/<user>/<app>/`, avec une identité machine limitée à ce chemin. Le plan gratuit d'Infisical ne restreint pas une identité machine à un chemin : elle aurait pu lire et écrire tous les secrets du homelab, dont ceux de la plateforme.

## Décision

- Un projet Infisical à part, `khoster-tenants`, environnement `prod`. Chemins `/<user>/<app>/<KEY>`.
- Deux identités machine sur ce projet seulement : l'une, en écriture, pour l'API ; l'autre, en lecture, pour ESO. Leurs identifiants sont rangés dans le projet du homelab et lus comme les autres secrets de la plateforme.
- Un `ClusterSecretStore` `infisical-tenants` sur ce projet, `recursive: false`, limité par `conditions` aux namespaces portant le label `khoster.mdlmr.fr/tenant`.
- L'API écrit la valeur dans Infisical pendant la requête, jamais par un job : elle ne passe ni par Redis, ni par Postgres, ni par les logs. Postgres ne garde que le nom (`env_vars.is_secret`, `value` à null).
- L'opérateur crée l'`ExternalSecret` (`dataFrom.find.path: /<user>/<app>`, chemin déduit du namespace et du nom de la CR, jamais d'un champ libre) quand la CR porte `secretsRef: true`, et monte le Secret en `envFrom`. L'API ne met `secretsRef` à vrai que si l'app a au moins un secret : ESO échoue sur un dossier absent.
- Une modification de secret prend effet au déploiement suivant (release ou rollback), comme les variables d'exécution. ESO relit Infisical toutes les 5 minutes.

## Conséquences

- Un secret de tenant ne peut pas fuiter vers la plateforme, ni l'inverse, même si l'identité de l'API est compromise.
- Les tenants n'ont aucun accès à l'API Kubernetes et l'AppProject `khoster-tenants` n'accepte que des CR `App` : seul l'opérateur crée des `ExternalSecret`, chacun sur le dossier de son app.
- Limite connue : un déploiement lancé moins de 5 minutes après la modification d'un secret peut démarrer avec l'ancienne valeur. Le pod la prendra à son prochain redémarrage.
- Une app Next.js qui a des secrets dépend d'Infisical (SaaS) pour démarrer, comme le reste du homelab.
