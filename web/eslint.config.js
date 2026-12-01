import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['dist/**', 'node_modules/**'] },
  js.configs.recommended,
  { files: ['**/*.{js,jsx}'], languageOptions: { ecmaVersion: 'latest', sourceType: 'module', globals: { ...globals.browser, ...globals.node }, parserOptions: { ecmaFeatures: { jsx: true } } },
    rules: { 'no-unused-vars': ['error', { varsIgnorePattern: '^[A-Z]', argsIgnorePattern: '^_' }] } },
  // Services and hooks log through src/services/logger.js, which is silent in production builds.
  { files: ['src/services/**/*.js', 'src/hooks/**/*.js'], ignores: ['src/services/logger.js'], rules: { 'no-console': 'error' } },
];
