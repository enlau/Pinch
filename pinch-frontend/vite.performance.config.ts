import { mergeConfig } from 'vite'
import { fileURLToPath } from 'node:url'
import base from './vite.config.ts'
export default mergeConfig(base, {
  build: {
    outDir: 'dist-performance',
    rolldownOptions: { input: fileURLToPath(new URL('./performance.html', import.meta.url)) },
  },
})
