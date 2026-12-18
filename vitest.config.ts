import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      '@audio': path.resolve(__dirname, './src/audio'),
      '@modules': path.resolve(__dirname, './src/modules'),
      '@calibration': path.resolve(__dirname, './src/calibration'),
      '@progression': path.resolve(__dirname, './src/progression'),
      '@storage': path.resolve(__dirname, './src/storage'),
      '@ui': path.resolve(__dirname, './src/ui'),
      '@diagnostic': path.resolve(__dirname, './src/diagnostic'),
    },
  },
  test: {
    globals: true,
    environment: 'jsdom',
    environmentOptions: {
      jsdom: {
        url: 'http://localhost/',
      },
    },
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.{test,spec}.{ts,tsx}'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      exclude: ['node_modules/', 'src/test/', 'src/**/*.d.ts', '*.config.*'],
    },
  },
});
