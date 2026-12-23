# État des lieux de l'interface

Ce que l'interface de Khoster doit proposer, quel que soit le design retenu. Relevé fait dans le code de `apps/web` et les contrats de `packages/contracts` le 2026-12-23. Il sert de liste de contrôle pour la refonte : un design qui oublie une ligne de ce document est incomplet.

Les huit maquettes à comparer sont dans [propositions/index.html](propositions/index.html).

## Qui utilise quoi

| Rôle | Écrans | Question à laquelle l'interface répond |
|---|---|---|
| Visiteur | Connexion, mot de passe oublié, nouveau mot de passe, invitation | Comment j'entre ? |
| Utilisateur | Mes apps, nouvelle app, page d'une app, mon compte | Mon site est-il en ligne, et sinon pourquoi ? |
| Admin (en plus) | Relecture, utilisateurs, fiche d'un utilisateur, journal | Qu'est-ce qui attend ma décision ? |

## Navigation

| Élément | Visible par |
|---|---|
| Logo, retour à l'accueil | Tous |
| Mes apps (actif aussi sur la page d'une app) | Utilisateur, admin |
| Relecture, Utilisateurs, Journal | Admin |
| Bascule clair / sombre | Tous, y compris sur les écrans publics |
| Mon compte (initiale, nom et email au survol) | Connecté |
| Se déconnecter | Connecté |

Un utilisateur qui ouvre une page admin lit « Cette page est réservée à l'admin ». Un visiteur est renvoyé vers la connexion, puis ramené à la page demandée. L'onglet « Relecture » porte le nombre de releases en attente.

## Écrans publics

| Écran | Contenu et actions | États à prévoir |
|---|---|---|
| Connexion `/login` | Email, mot de passe, « Se connecter », lien « Mot de passe oublié ? » | Erreur par champ, identifiants refusés, envoi en cours |
| Mot de passe oublié | Email, « Recevoir un lien » | Message de confirmation identique que le compte existe ou non |
| Nouveau mot de passe | Mot de passe (12 caractères au moins) | Lien invalide ou expiré, succès avec retour à la connexion |
| Invitation `/invite/[token]` | Email invité (affiché), prénom, identifiant, mot de passe | Chargement, invitation invalide, identifiant déjà pris |

L'identifiant apparaît dans l'adresse de tous les sites (`<app>-<identifiant>.mdlmr.fr`) : son aide doit rester visible.

## Écrans utilisateur

### Mes apps `/`

- Salutation et résumé chiffré : en ligne, en cours, en attente de relecture, en échec. Sans app : « Aucune app pour l'instant ».
- Bouton « Nouvelle app ».
- Une entrée par app : type (icône), nom, adresse cliquable, statut de la dernière release, numéro de version, ancienneté. Sans release : « Pas encore de zip ».
- Quotas : apps, CPU réservé, mémoire réservée, mémoire maximale, en « utilisé / autorisé » avec une jauge.
- Utilisation moyenne sur 24 h par app : CPU et mémoire, en valeur et en pourcentage de la réservation.
- États : aucune app, consommation indisponible, erreur de chargement.

### Nouvelle app `/apps/new`

| Champ | Règle | Modifiable ensuite |
|---|---|---|
| Nom | 60 caractères au plus | Oui dans l'API, pas dans l'interface |
| Adresse | Proposée d'après le nom, 2 à 30 caractères, aperçu de l'URL complète | Non |
| Type | Site statique, React ou Next.js, chacun avec une phrase d'explication | Non |
| Dossier de sortie | React seulement, facultatif | Oui dans l'API, pas dans l'interface |
| Variables de build | 50 au plus, lignes nom / valeur à ajouter ou retirer. Publiques : jamais de secret | Oui dans l'API, pas dans l'interface |

Les deux choix définitifs (adresse et type) doivent être annoncés avant la validation.

### Page d'une app `/apps/[id]`

C'est l'écran le plus dense. Par ordre d'importance :

| Bloc | Contenu et actions | Visible quand |
|---|---|---|
| En-tête | Retour, nom, adresse cliquable, type, statut | Toujours |
| Release courante | Les 6 étapes avec leur heure, motif de l'échec ou du refus, fichiers retirés du zip, liens PR et run CI | Une release existe. Sinon, texte d'accueil |
| Annuler la release | Bouton | Avant l'approbation |
| Dépôt du zip | Glisser-déposer ou clic, 50 Mo au plus, puis bouton « Mettre en ligne » ou « Mettre à jour » | Toujours |
| Activité | Requêtes, erreurs 5xx, CPU, mémoire : valeur actuelle, courbe, maximum, valeur au survol. Périodes 1 h, 6 h, 24 h (défaut), 7 jours | Une version est en ligne |
| Logs | 200 lignes au plus, les plus récentes en premier. Périodes 15 min, 1 h (défaut), 6 h, 24 h. Masquer les sondes (coché), rafraîchir | Une version est en ligne |
| Historique | Version, statut, ancienneté, « retour à vN », « Revenir à cette version » avec confirmation | Au moins 2 releases |
| Variables | Liste nom / valeur, ajouter, modifier, supprimer. Le site redémarre aussitôt | Next.js |
| Secrets | Liste des noms seulement, ajouter ou remplacer, supprimer. Effet au prochain déploiement | Next.js |
| Supprimer l'app | Il faut retaper le nom | Toujours |

La zone de dépôt a cinq états : vide, survolée, zip chargé (nom et taille, possibilité d'en choisir un autre), envoi en cours, erreur (pas un `.zip`, trop lourd).

### Mon compte `/account`

Nom et email, liste des appareils connectés (navigateur, système, date de connexion, dernière activité), repère « Cet appareil », déconnecter un appareil ou tous.

## Écrans admin

| Écran | Contenu et actions | États |
|---|---|---|
| Relecture | Par release : app, version, adresse, type, auteur, ancienneté, liens diff et run CI, taille du zip, digest de l'image, fichiers retirés, variables de build et d'exécution. Approuver, ou refuser avec un motif obligatoire | Rien à relire, motif manquant |
| Utilisateurs | Inviter par email. Invitations en attente avec expiration, révoquer. Comptes : nom, identifiant, email, rôle, actif ou désactivé ; désactiver, réactiver, supprimer (deux clics) | Aucune invitation |
| Fiche utilisateur | Ses apps, sa consommation, formulaire de quota : apps, CPU, mémoire réservée, mémoire maximale | Aucune app, quota trop bas pour le nombre d'apps |
| Journal | Date, action, auteur, détails, IP. Filtre par domaine, 50 lignes à la fois, « Plus ancien » | Aucune action |

## Éléments communs

**Statuts d'une release.** Treize statuts et cinq tons. Un statut ne repose jamais sur la couleur seule : toujours un libellé, avec une icône ou un repère.

| Ton | Statuts affichés |
|---|---|
| Succès | En ligne |
| En cours (animé) | Zip reçu, Vérification, Build en cours, Approuvée, Déploiement |
| Attente | En attente de relecture |
| Échec | Zip refusé, Échec du build, Refusée, Échec du déploiement |
| Neutre | Remplacée, Annulée |

**Étapes d'une release.** Zip reçu, archive vérifiée, construction de l'image, relecture par l'admin, déploiement, en ligne. Chacune est terminée, en cours, interrompue ou à venir.

**Composants à dessiner.** Navigation, bouton (principal, secondaire, destructif, icône seule, désactivé), champ avec aide et erreur, liste déroulante, case à cocher, choix de type, statut, étapes, jauge, courbe, tableau, liste à actions, bloc de logs, zone de dépôt, fenêtre de confirmation, notification, état vide.

**Contraintes.** Thème clair et thème sombre, contraste AA, usage complet au clavier avec focus visible, animations coupées si le système le demande, statut et logs confortables sur mobile, tutoiement et phrases courtes, texte d'au moins 14 px (l'interface actuelle a dû être agrandie de 10 %).

## Écarts relevés

Relevés avant la refonte. Le style 6 a été retenu et porté dans `apps/web` (ADR 0019), ce qui règle la navigation mobile et les logs ; le reste est ouvert.

| Constat | Source attendue | Proposition |
|---|---|---|
| Sous 880 px, les liens de navigation disparaissent sans remplacement : l'admin n'atteint plus Relecture, Utilisateurs ni Journal depuis la barre | Usage mobile | **Réglé** : onglets sur une ligne défilante |
| Nom, variables de build et dossier de sortie ne sont plus modifiables après création. `PATCH /api/apps/:id` existe, aucun écran ne l'appelle | PRD, « renommer une app » | **Obligatoire** : un bloc « Réglages » sur la page de l'app |
| L'utilisateur ne revoit jamais ses variables de build | | Même bloc « Réglages » |
| « Nouvelle app » reste proposé quand le quota d'apps est atteint | | Désactiver le bouton et dire pourquoi |
| Pendant un chargement, la plupart des blocs n'affichent rien | | Un état de chargement commun |
| Supprimer une variable, un secret, ou déconnecter tous les appareils se fait en un clic | | Une confirmation, comme pour le retour en arrière |
| Recherche `⌘K` et raccourcis `a` / `r` absents | Spec 07 | Facultatif : les faire ou les retirer de la spec |
| Les logs suivent le thème au lieu de rester sombres | Spec 07 | **Réglé** : la charte « Fil » les fait suivre le thème |
| Pas de vue de toutes les apps, seulement par utilisateur | PRD, v1 | Facultatif au vu du nombre d'utilisateurs |

## Couverture des maquettes

Quatre écrans sont maquettés dans chaque style : Mes apps, page d'une app (Next.js, le cas le plus complet), relecture et connexion, avec la fenêtre de confirmation. Les autres écrans reprennent les mêmes composants et seront dessinés dans le style retenu, avec son second thème, clair ou sombre. Les données sont fictives.
