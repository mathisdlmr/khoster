# 0007 : auth JWT maison

Statut : accepté (2026-12-16)

## Décision

Access token JWT de 15 min gardé en mémoire côté front. Refresh token opaque de 7 jours dans un cookie `__Host-`, `HttpOnly`, `SameSite=Strict`, avec rotation et révocation de la famille en cas de réutilisation. Mots de passe en argon2id. Inscription uniquement par invitation.

## Conséquences

- Pas d'IdP à opérer (Authentik et Zitadel ont été écartés pour la v1).
- Le front et l'API sont sur la même origine (`/api`), donc pas de CORS.
- Pas de SSO ni de connexion GitHub. Le 2FA TOTP est prévu en v2.
