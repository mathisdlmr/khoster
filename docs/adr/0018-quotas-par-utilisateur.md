# 0018 : quotas réglables par utilisateur

Statut : accepté (2026-12-22).

## Contexte

Chaque tenant avait le quota par défaut du CRD `Tenant` (4 apps, 250m de CPU, 640 Mio de mémoire demandée, 1280 Mio de limite, 5 pods) et la limite de 4 apps était une constante de l'API. L'admin veut ajuster un utilisateur sans toucher au dépôt GitOps à la main.

## Décision

- Le quota vit en base, sur la ligne de l'utilisateur : nombre d'apps, CPU demandé (mCPU), mémoire demandée et limite mémoire (Mio). Les valeurs par défaut sont celles du CRD.
- Les pods ne se règlent pas : apps + 1, un pod de marge pour les mises à jour progressives. Le schéma refuse un CPU ou une mémoire qui ne tiendrait pas toutes les apps plus cette marge (une app réserve 50 mCPU, 128 Mio, limite 256 Mio).
- `create-tenant` écrit le quota dans `spec.quota` du Tenant ; une modification par l'admin (`PUT /api/users/:id/quota`, auditée) le remet en file, sans id fixe. La limite d'apps de l'API lit le quota.
- La consommation vient de Prometheus, lue par l'API avec des requêtes qu'elle construit seule : `kube_resourcequota` pour ce qui est réservé, et la moyenne CPU et mémoire de chaque app sur 24 h (cAdvisor). L'API ne reçoit aucun nouveau droit Kubernetes. Sans Prometheus, le quota s'affiche sans la consommation.

## Conséquences

- Baisser le nombre d'apps sous le nombre d'apps existantes ne supprime rien : l'utilisateur ne peut plus en créer. Baisser le CPU ou la mémoire sous l'usage réel peut bloquer la prochaine mise à jour d'une app : le schéma l'évite pour le nombre d'apps permis, pas pour un quota déjà dépassé.
- Les Tenants existants reçoivent leur quota explicite à la prochaine écriture (même valeurs que les défauts du CRD, donc sans effet).
