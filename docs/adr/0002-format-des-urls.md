# 0002 : URLs des sites en `<app>-<user>.mdlmr.fr`

Statut : accepté (2026-12-16)

## Contexte

Le homelab expose `*.mdlmr.fr` via Cloudflare Tunnel. Le certificat Cloudflare gratuit ne couvre qu'un niveau de sous-domaine, et cloudflared envoie toujours le SNI `mdlmr.fr`. Deux alternatives ont été écartées : `*.khoster.mdlmr.fr`, qui demande l'Advanced Certificate Manager (environ 10 $/mois), et un domaine dédié.

## Décision

- Les sites sont servis sur `<app>-<user>.mdlmr.fr`. Le slug utilisateur ne contient pas de tiret, ce qui rend le nom non ambigu.
- Aucun certificat ni enregistrement DNS supplémentaire : le wildcard et le tunnel existants suffisent.
- Le hostname est vérifié contre une liste de noms réservés et contre les Ingress existants.

## Conséquences

- Les sites des tenants partagent le domaine des UIs d'admin du homelab. Ils peuvent donc poser des cookies sur `.mdlmr.fr`. Ce risque est accepté parce que tout le code est relu avant déploiement. Les cookies de Khoster utilisent le préfixe `__Host-`.
- Les domaines personnalisés restent hors périmètre.
