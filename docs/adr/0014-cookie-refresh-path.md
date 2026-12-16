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
- Sans autre parade, un site de tenant pourrait forcer une rotation, une déconnexion ou une connexion (formulaire auto-soumis), sans en lire le résultat. Une rotation forcée en parallèle d'un refresh légitime déclencherait la révocation de famille et déconnecterait l'utilisateur.
- Parade retenue (2026-12-16) : les routes `/api/auth/*` refusent (403 `CROSS_SITE_REQUEST`) toute requête dont l'en-tête `Sec-Fetch-Site` n'est pas `same-origin`. Les navigateurs posent cet en-tête et une page ne peut pas le falsifier. Une requête sans l'en-tête (curl, scripts) passe : elle ne porte le cookie d'aucune victime.

## Refresh concurrents

La détection de réutilisation reste stricte : pas de fenêtre de grâce côté serveur (décision du 2026-12-16), car elle laisserait un voleur qui tourne le token en premier garder la famille en vie. Les refresh concurrents d'un même navigateur (onglets, double effet de React StrictMode) sont sérialisés côté client : une promesse de refresh au niveau du module et `navigator.locks` entre onglets. À reconsidérer seulement si des déconnexions intempestives sont constatées.

## Conséquences

- Seules les routes `/api/auth/refresh` et `/api/auth/logout` lisent ce cookie.
- Le serveur Next.js le reçoit aussi sur ses pages : il ne doit ni le lire ni le journaliser.
