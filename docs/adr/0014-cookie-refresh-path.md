# 0014 : cookie de refresh en `Path=/`

Statut : accepté (2026-12-16). Précise [ADR 0007](0007-auth-jwt.md) et `05-security.md`.

## Contexte

`05-security.md` demandait un cookie `__Host-khoster_rt` avec `Path=/api/auth`. Les navigateurs refusent tout cookie préfixé `__Host-` dont l'attribut `Path` n'est pas `/` : le cookie ne serait jamais enregistré.

## Options

- `__Secure-khoster_rt` avec `Path=/api/auth` : le cookie n'est envoyé qu'aux routes d'auth, mais un site d'un tenant (`*.mdlmr.fr`) peut poser un cookie du même nom avec `Domain=mdlmr.fr` et écraser ou masquer la session (cookie tossing).
- `__Host-khoster_rt` avec `Path=/` : le cookie est lié à l'hôte `khoster.mdlmr.fr`, aucun sous-domaine ne peut l'écraser, mais il accompagne toutes les requêtes vers cet hôte.

## Décision

`__Host-khoster_rt`, `Path=/`, `HttpOnly`, `Secure`, `SameSite=Strict`, 7 jours. Le risque que le préfixe `__Host-` écarte (des sites de tenants sur le même domaine parent qui écrasent le cookie) est réel ici ; celui d'un cookie envoyé à plus de routes est faible : il est illisible en JavaScript et masqué dans les logs (`req.headers.cookie`).

## Limite : les sites des tenants sont « same-site »

`SameSite=Strict` ne protège que du cross-site. Or un site `portfolio-alice.mdlmr.fr` est same-site avec `khoster.mdlmr.fr` (même domaine enregistrable) : une requête qu'il déclenche vers `/api/auth/*` emporte le cookie.

- Ce qui protège l'access token : l'API n'envoie aucun en-tête CORS, donc un site de tenant ne peut pas lire la réponse d'un refresh ou d'un login. **Ne jamais activer CORS sur l'API.**
- Ce qui reste possible depuis un site de tenant : forcer une rotation, une déconnexion ou une connexion (formulaire auto-soumis), sans en lire le résultat. Une rotation forcée en parallèle d'un refresh légitime peut déclencher la révocation de famille et déconnecter l'utilisateur.
- Parade envisagée, non retenue pour l'instant : refuser sur ces routes toute requête dont `Sec-Fetch-Site` n'est pas `same-origin`. Le risque est jugé faible tant que le code des tenants est relu (`00-prd.md`).

## Conséquences

- Seules les routes `/api/auth/refresh` et `/api/auth/logout` lisent ce cookie.
- Le serveur Next.js le reçoit aussi sur ses pages : il ne doit ni le lire ni le journaliser.
