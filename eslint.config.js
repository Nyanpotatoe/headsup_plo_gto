import reactHooks from 'eslint-plugin-react-hooks';
import { defineConfig, globalIgnores } from 'eslint/config';
import tseslint from 'typescript-eslint';

// ESLint requires a default export from its config file.
export default defineConfig(globalIgnores(['dist', 'coverage', 'src-tauri/target', 'engine/target']), {
  files: ['**/*.{ts,tsx}'],
  extends: [tseslint.configs.recommended, reactHooks.configs.flat.recommended],
  rules: {
    '@typescript-eslint/no-unused-vars': [
      'error',
      { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
    ],
  },
});
