import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Pi Sandbox embeds the app in an iframe served from pinet.com / minepi.com.
// Never send X-Frame-Options, and keep frame-ancestors limited to Pi origins.
const sandboxHeaders = {
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' https://sdk.minepi.com",
    "connect-src 'self' https://socialchain.app https://api.minepi.com http://localhost:3001",
    "frame-ancestors 'self' https://*.pinet.com https://*.minepi.com",
    "img-src 'self' data: https: http://localhost:3001",
    "media-src 'self' data: https: http://localhost:3001",
    "style-src 'self' 'unsafe-inline'",
  ].join('; '),
}

function withSandboxHeaders(server) {
  server.middlewares.use((_req, res, next) => {
    res.removeHeader('X-Frame-Options')
    for (const [name, value] of Object.entries(sandboxHeaders)) {
      res.setHeader(name, value)
    }
    next()
  })
}

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'pi-sandbox-headers',
      configureServer: withSandboxHeaders,
      configurePreviewServer: withSandboxHeaders,
    },
  ],
  server: {
    host: true,
    port: 5173,
    proxy: {
      '/api': 'http://localhost:3001',
      '/uploads': 'http://localhost:3001',
    },
  },
})
