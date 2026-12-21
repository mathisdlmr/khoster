# 0009 : secrets runtime des apps dans Infisical

Statut : remplacée par [ADR 0016](0016-projet-infisical-des-tenants.md) (2026-12-21)

## Contexte

Une app Next.js peut avoir besoin de secrets au runtime. Ils ne doivent pas aller dans `khoster-gitops`. L'API n'a aucun droit d'écriture dans le cluster.

## Décision

L'API écrit les valeurs secrètes dans Infisical (`/khoster/tenants/<user>/<app>/`) avec une identité machine limitée à ce chemin. L'opérateur crée un `ExternalSecret` dans le namespace du tenant, ESO matérialise le Secret, et le Deployment le monte en `envFrom`.

## Conséquences

- Même mécanisme que le reste du homelab, et aucun secret ni en Git ni en Postgres.
- Dépendance à Infisical (SaaS) pour démarrer un site qui a des secrets.
- Deux alternatives ont été écartées : écrire des Secrets Kubernetes directement depuis l'API, qui demandait des droits d'écriture dans le cluster et sortait du GitOps, et SealedSecrets, dont le homelab est sorti.
