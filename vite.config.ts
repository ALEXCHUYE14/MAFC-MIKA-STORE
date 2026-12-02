import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['img/logo-mika.png', 'img/favicon-mika.png', 'img/mika-store-bg.png', 'audio/scanner.mp3'],
      workbox: {
        // Limpia cachés de versiones antiguas cuando un nuevo SW activa.
        // Evita que los chunks JS del build anterior queden sirviendo
        // después de que los hashes cambian en una nueva compilación.
        cleanupOutdatedCaches: true,
        // Siempre servir index.html para rutas SPA (react-router)
        navigateFallback: 'index.html',
        navigateFallbackDenylist: [/^\/api\//],
        // Fotos de productos / logo / portadas desde Supabase Storage:
        // se guardan en el dispositivo para no volver a descargarlas (ahorra Egress).
        // Los nombres de archivo son únicos por subida, así que nunca quedan desactualizadas.
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.hostname.endsWith('.supabase.co') && url.pathname.startsWith('/storage/v1/object/public/'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'supabase-imagenes',
              expiration: { maxEntries: 600, maxAgeSeconds: 60 * 60 * 24 * 60 },
              cacheableResponse: { statuses: [0, 200] }
            }
          }
        ]
      },
      manifest: {
        name: 'MIKA STORE · POS',
        short_name: 'Mika Store',
        description: 'CRM + Punto de Venta · MIKA STORE',
        theme_color: '#141312',
        background_color: '#141312',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/',
        icons: [
          { src: 'img/icon-mika-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'img/logo-mika.png', sizes: '512x512', type: 'image/png' }
        ]
      }
    })
  ],
  server: { host: true, port: 5173 },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          'vendor-react':    ['react', 'react-dom', 'react-router-dom'],
          'vendor-supabase': ['@supabase/supabase-js'],
          'vendor-pdf':      ['jspdf', 'jspdf-autotable'],
          'vendor-qr':       ['html5-qrcode']
        }
      }
    }
  }
})
