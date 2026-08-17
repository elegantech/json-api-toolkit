import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Disable Vitest 4's default oxc transformation; SWC below handles decorator metadata.
  oxc: false,
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    environment: 'node',
    passWithNoTests: true,
    setupFiles: ['reflect-metadata'],
    include: ['src/**/*.spec.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['**/*.spec.ts'],
    },
  },
  plugins: [
    swc.vite({
      module: { type: 'nodenext' },
      jsc: {
        parser: { syntax: 'typescript', decorators: true },
        transform: {
          legacyDecorator: true,
          decoratorMetadata: true,
          useDefineForClassFields: false,
        },
        keepClassNames: true,
      },
    }),
  ],
});
