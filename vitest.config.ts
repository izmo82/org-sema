import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: [
      'packages/**/src/**/*.test.ts',
      'server/**/*.test.ts',
      'tests/**/*.test.ts',
      'web/src/**/*.test.ts',
    ],
    globalSetup: ['tests/helpers/globalSetup.ts'],
    // Paylaşılan test DB'si: dosyalar sıralı çalışır.
    fileParallelism: false,
  },
});
