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
