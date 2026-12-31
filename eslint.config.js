import js from '@eslint/js';
import globals from 'globals';
import commentRules from './scripts/comment-rules.js';

export default [
  { ignores: ['coverage/'] },
  js.configs.recommended,
  {
    files: ['**/*.js'],
    languageOptions: { ecmaVersion: 2025, sourceType: 'module', globals: globals.node },
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    plugins: { project: commentRules },
    rules: {
      'project/short-comments': 'error',
      'max-len': ['error', { code: 120, comments: 120, ignoreUrls: true }],
      'max-lines': ['error', 300],
      complexity: ['error', 10],
      eqeqeq: 'error',
      'no-console': 'error',
      'no-param-reassign': 'error',
      'no-shadow': 'error',
      'no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      'no-var': 'error',
      'object-shorthand': 'error',
      'prefer-const': 'error',
    },
  },
  {
    // These talk to the person at the keyboard.
    files: ['src/demo.js', 'src/server.js', 'src/listen.js', 'scripts/**'],
    rules: { 'no-console': 'off' },
  },
];
