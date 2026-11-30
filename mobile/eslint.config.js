import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['dist/**', 'node_modules/**', 'android/**'] },
  js.configs.recommended,
  { files: ['**/*.{js,jsx,mjs}'], languageOptions: { ecmaVersion: 'latest', sourceType: 'module',
    globals: { ...globals.browser, ...globals.node, __RUN_DEBUG__: 'readonly', __PUSH_CONFIGURED__: 'readonly', __APP_VERSION__: 'readonly', __APP_VERSION_CODE__: 'readonly' }, parserOptions: { ecmaFeatures: { jsx: true } } },
  rules: { 'no-unused-vars': ['error', { varsIgnorePattern: '^[A-Z]', argsIgnorePattern: '^_' }] } },
];
