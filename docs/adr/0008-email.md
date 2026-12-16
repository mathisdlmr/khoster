# 0008 : emails via Resend en SMTP

Statut : accepté (2026-12-16)

## Décision

- Envoi par nodemailer en SMTP vers Resend, avec un sous-domaine d'envoi dédié sous `mdlmr.fr` (SPF et DKIM dans Cloudflare).
- Templates en React Email.
- Mailpit en dev local.

## Conséquences

- L'offre gratuite de Resend (3000 mails/mois, 100/jour) suffit largement.
- Passer en SMTP plutôt que par le SDK permet de changer de fournisseur (Brevo par exemple) en ne modifiant que la configuration.
