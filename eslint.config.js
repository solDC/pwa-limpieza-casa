import js from '@eslint/js'
import reactHooks from 'eslint-plugin-react-hooks'
import globals from 'globals'
import tseslint from 'typescript-eslint'

// Reglas de ESLint (`npm run lint`): las recomendadas de TypeScript y de los hooks de React, y
// las de dependencias entre carpetas de CLAUDE.md («Reglas de dependencias»).
export default tseslint.config(
  { ignores: ['dist', 'dev-dist', 'coverage', 'playwright-report', 'test-results'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx,js,mjs}'],
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
    rules: {
      // Las variables que empiezan por _ se dejan sin usar a propósito.
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
    },
  },
  {
    // domain/ es TypeScript puro: no depende de React, Supabase, storage/ ni las pantallas.
    files: ['src/domain/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['react', 'react-dom', 'react/*'], message: 'domain/ no importa React.' },
            { group: ['@supabase/*'], message: 'domain/ no importa Supabase.' },
            { group: ['../storage/*', '../features/*', '../components/*', '../hooks/*', '../i18n/*'], message: 'domain/ solo importa domain/.' },
          ],
        },
      ],
      // Ni APIs del navegador: recibe los datos (también «hoy») como parámetros.
      'no-restricted-globals': [
        'error',
        ...['window', 'document', 'localStorage', 'sessionStorage', 'navigator', 'location', 'fetch'].map((name) => ({
          name,
          message: 'domain/ no usa APIs del navegador.',
        })),
      ],
    },
  },
  {
    // Solo storage/ habla con Supabase.
    files: ['src/{features,components,hooks,i18n}/**/*.{ts,tsx}', 'src/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: [{ group: ['@supabase/*'], message: 'Solo storage/ importa Supabase.' }] },
      ],
    },
  },
)
