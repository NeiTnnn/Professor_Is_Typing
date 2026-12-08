import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { isAbsolute, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'

const path = (name: string) => fileURLToPath(new URL(name, import.meta.url))
const dependencies = path('./node_modules')
const inDependencies = (file: string) => {
  const fromDependencies = relative(dependencies, file)
  return fromDependencies && !fromDependencies.startsWith('..') && !isAbsolute(fromDependencies)
}

export default defineConfig({
  root: path('./frontend'),
  plugins: [react(), tailwind()],
  server: { fs: { allow: [path('./frontend'), path('./shared'), dependencies] } },
  optimizeDeps: {
    esbuildOptions: {
      // Resolve relative JS imports within installed packages without enumerating parent directories.
      plugins: [{
        name: 'resolve-workspace-dependencies',
        setup(build) {
          build.onResolve({ filter: /^\.\.?\// }, ({ importer, path: specifier }) => {
            if (!isAbsolute(importer) || !inDependencies(importer)) return
            const file = createRequire(importer).resolve(specifier)
            if (inDependencies(file) && /\.[cm]?js$/.test(file)) return { path: file, namespace: 'workspace-dependency' }
          })
          build.onLoad({ filter: /./, namespace: 'workspace-dependency' }, ({ path: file }) =>
            ({ contents: readFileSync(file, 'utf8'), loader: 'js' }))
        },
      }],
    },
  },
  build: { outDir: '../dist/client', emptyOutDir: true },
})
