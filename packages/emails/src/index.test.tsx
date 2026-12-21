import { expect, it } from 'vitest';
import { renderEmail } from './index';

it('renders the invitation as html and plain text', async () => {
  const email = await renderEmail('invitation', {
    inviterName: 'Mathis',
    inviteUrl: 'https://khoster.mdlmr.fr/invite/abc123',
    expiresAt: '2026-12-23T10:00:00Z',
  });

  expect(email.subject).toBe("Mathis t'invite sur Khoster");
  expect(email.html).toContain('href="https://khoster.mdlmr.fr/invite/abc123"');
  expect(email.text).toContain('https://khoster.mdlmr.fr/invite/abc123');
  expect(email.text).toContain('23 décembre 2026');
});

it('renders the password reset email', async () => {
  const email = await renderEmail('passwordReset', {
    resetUrl: 'https://khoster.mdlmr.fr/reset-password/xyz',
  });
  expect(email.subject).toBe('Réinitialise ton mot de passe Khoster');
  expect(email.text).toContain('https://khoster.mdlmr.fr/reset-password/xyz');
});

it.each([
  [
    { kind: 'awaitingApproval', authorName: 'Paule', actionUrl: 'https://k/admin/releases' },
    'Recettes v3 attend ta validation',
    ['Paule a déposé la version 3 de Recettes', 'https://k/admin/releases'],
  ],
  [
    { kind: 'live', siteUrl: 'https://recettes-paule.mdlmr.fr', actionUrl: 'https://k/apps/1' },
    'Recettes est en ligne',
    ['La version 3 de Recettes est en ligne', 'recettes-paule.mdlmr.fr'],
  ],
  [
    { kind: 'rejected', reason: 'La page est vide.', actionUrl: 'https://k/apps/1' },
    "Recettes v3 n'a pas été validée",
    ['La page est vide.', 'Ton site actuel'],
  ],
  [
    { kind: 'buildFailed', runUrl: 'https://github.com/run/9', actionUrl: 'https://k/apps/1' },
    'Le build de Recettes a échoué',
    ['https://github.com/run/9', 'dépose un nouveau zip'],
  ],
  [
    {
      kind: 'deployFailed',
      reason: 'La nouvelle version n’a pas démarré.',
      actionUrl: 'https://k/apps/1',
    },
    'Le déploiement de Recettes a échoué',
    ['La nouvelle version n’a pas démarré.'],
  ],
] as const)('renders the %j release email', async (props, subject, texts) => {
  const email = await renderEmail('release', { appName: 'Recettes', releaseNumber: 3, ...props });
  expect(email.subject).toBe(subject);
  for (const text of texts) expect(email.text).toContain(text);
  expect(email.html).toContain(`href="${props.actionUrl}"`);
});
