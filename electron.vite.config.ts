import { resolve } from 'node:path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'

const productionCsp =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'"

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()]
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    build: {
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'src/preload/index.ts'),
          webUi: resolve(__dirname, 'src/preload/webUi.ts')
        }
      }
    }
  },
  renderer: {
    resolve: {
      alias: {
        '@renderer': resolve(__dirname, 'src/renderer/src'),
        '@shared': resolve(__dirname, 'src/shared'),
        'react/jsx-runtime': resolve(__dirname, 'src/renderer/src/lib/jsx-runtime-i18n.tsx'),
        'react/jsx-dev-runtime': resolve(__dirname, 'src/renderer/src/lib/jsx-dev-runtime-i18n.tsx')
      }
    },
    plugins: [
      react(),
      {
        name: 'pa-console-inject-csp',
        transformIndexHtml(html: string, ctx: { server?: unknown }) {
          if (ctx.server) return html
          return html.replace(
            '<head>',
            `<head>\n    <meta http-equiv="Content-Security-Policy" content="${productionCsp}" />`
          )
        }
      }
    ]
  }
})
