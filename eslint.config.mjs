import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      '**/generated/**',
      '**/dist/**',
      '**/.next/**',
      '**/next-env.d.ts',
      'apps/operator/**',
      'deploy/**',
      'apps/api/test/fixtures/**',
    ],
  },
  ...tseslint.configs.recommended,
  { rules: { '@typescript-eslint/no-explicit-any': 'error' } },
);
