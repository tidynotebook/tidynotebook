import { basename } from 'node:path';
import { mutationPackages } from './mutation.mjs';

const { skippedTests = [] } = mutationPackages[basename(process.cwd())] ?? {};

export default {
  testRunner: 'tap',
  plugins: ['@stryker-mutator/tap-runner'],
  tap: {
    testFiles: ['src/**/*.test.ts'],
    nodeArgs: [
      '--test-reporter=tap',
      ...skippedTests.map((title) => `--test-skip-pattern=${title}`),
    ],
    forceBail: true,
  },
  ignorePatterns: ['dist'],
  coverageAnalysis: 'perTest',
  // A mutant of module setup makes every test file run again.
  ignoreStatic: true,
  concurrency: 4,
  reporters: ['json', 'progress-append-only'],
  jsonReporter: { fileName: process.env.MUTATION_REPORT },
  disableTypeChecks: false,
  cleanTempDir: 'always',
  // Stryker reads a tsconfig with an API that TypeScript 7 does not have. Node
  // runs the tests without one, so a name that does not exist skips that step.
  tsconfigFile: 'not-used.json',
};
