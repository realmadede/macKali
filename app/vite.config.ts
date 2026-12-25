import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ command }) => ({
  plugins: [react()],
  base: './',
  publicDir: command === 'serve' ? '../website' : false,
  build: {
    outDir: '../website',
    emptyOutDir: false,
  },
}));
