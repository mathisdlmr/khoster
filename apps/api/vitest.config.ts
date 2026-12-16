import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

// esbuild drops decorator metadata, which Nest dependency injection needs: compile with SWC.
export default defineConfig({ plugins: [swc.vite()] });
