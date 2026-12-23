import type { ReactNode } from 'react';
import { Body, Container, Head, Html, Preview, Text } from 'react-email';

// Colours from docs/specs/07-design-system.md (light theme). Email clients need inline styles.
export const colors = {
  background: '#f0f2f5',
  card: '#ffffff',
  foreground: '#1c2b33',
  muted: '#596771',
  primary: '#0a5fe0',
};

export function Layout({ preview, children }: { preview: string; children: ReactNode }) {
  return (
    <Html lang="fr">
      <Head />
      <Preview>{preview}</Preview>
      <Body
        style={{
          backgroundColor: colors.background,
          color: colors.foreground,
          fontFamily: 'Helvetica, Arial, sans-serif',
        }}
      >
        <Container
          style={{
            backgroundColor: colors.card,
            borderRadius: 12,
            margin: '32px auto',
            maxWidth: 520,
            padding: 32,
          }}
        >
          {children}
          <Text style={{ color: colors.muted, fontSize: 12, marginTop: 32 }}>
            Khoster · khoster.mdlmr.fr
          </Text>
        </Container>
      </Body>
    </Html>
  );
}
