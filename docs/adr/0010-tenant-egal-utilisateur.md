# 0010 : un tenant = un utilisateur

Statut : accepté (2026-12-16)

## Décision

Pas d'organisations ni de membres en v1. Chaque utilisateur est un tenant avec son namespace `tenant-<slug>`. Deux rôles seulement : `ADMIN` et `USER`.

## Conséquences

- Modèle de données et autorisation simples (`app.owner_id`).
- Partager une app entre plusieurs personnes demandera d'ajouter des organisations. Cette migration est connue (ajout d'`organization_id`, rattachement des tenants aux organisations) et sera faite si le besoin apparaît.
