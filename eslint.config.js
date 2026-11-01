import js from '@eslint/js';
import globals from 'globals';
import react from 'eslint-plugin-react';
import reactHooks from 'eslint-plugin-react-hooks';
import jsxA11y from 'eslint-plugin-jsx-a11y';

// Flat config (ESLint 9). jsx-a11y is the point of this setup as much as the
// correctness rules: an external review found unnamed icon-only buttons and a
// click-only <div> that a linter catches for free, so those rules are errors.
export default [
  { ignores: ['dist/**', 'node_modules/**', 'coverage/**', '.vite/**', 'playwright-report/**', 'test-results/**', 'public/sw.js'] },

  js.configs.recommended,

  {
    files: ['**/*.{js,jsx}'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: { ...globals.browser },
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    settings: { react: { version: 'detect' } },
    plugins: { react, 'react-hooks': reactHooks, 'jsx-a11y': jsxA11y },
    rules: {
      ...react.configs.flat.recommended.rules,
      ...reactHooks.configs.recommended.rules,
      ...jsxA11y.flatConfigs.recommended.rules,

      // This codebase uses the automatic JSX runtime and doesn't do prop-types.
      'react/react-in-jsx-scope': 'off',
      'react/prop-types': 'off',

      // Stale closures and missing deps have caused real bugs here (the Gantt
      // drag gate, the command palette), so keep this loud.
      'react-hooks/exhaustive-deps': 'warn',

      // Deliberate no-ops when destructuring a key out to drop it, e.g.
      // `const { assigneeId: _legacy, ...rest } = task`.
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],

      // Empty catch is used intentionally around storage/Notification calls
      // that must never take the app down.
      'no-empty': ['error', { allowEmptyCatch: true }],

      // Every autoFocus here is on an input that appeared *because* the user
      // asked to edit (inline rename, add-task, new label). Focusing it is the
      // point; not focusing it would strand keyboard users mid-flow.
      'jsx-a11y/no-autofocus': 'off',

      // React Compiler readiness rules, new in eslint-plugin-react-hooks v6.
      // This app does not use the compiler, and both rules fire only on
      // patterns that are correct without it:
      //
      //  - set-state-in-effect: every hit is the "reset local state when the
      //    input changes" pattern (a drawer switching tasks, a popover
      //    reopening). The compiler-friendly rewrites are `key` remounting or
      //    derive-during-render, both of which would churn working, tested
      //    components for no behavioural gain today.
      //  - preserve-manual-memoization: reports that the compiler *would have*
      //    skipped a useMemo it can't verify. Meaningless while the compiler
      //    is off, and the memo is deliberate (see BoardView's filter/sort).
      //
      // Revisit both if React Compiler is ever adopted. `refs` and `purity`
      // stay on: those flag genuine correctness issues and are clean.
      'react-hooks/set-state-in-effect': 'off',
      'react-hooks/preserve-manual-memoization': 'off',
    },
  },

  {
    files: ['**/*.test.{js,jsx}', 'src/test/**/*.{js,jsx}'],
    languageOptions: { globals: { ...globals.node } },
  },
];
