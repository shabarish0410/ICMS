/** @type {import('next').NextConfig} */
const isCapacitorBuild = process.env.CAPACITOR_BUILD === 'true';
const isProd = process.env.NODE_ENV === 'production';

function extractOrigin(rawUrl, fallback) {
  try {
    return new URL(rawUrl).origin;
  } catch {
    return fallback;
  }
}

function normalizeApiBase(rawUrl) {
  const base = rawUrl.trim().replace(/\/+$/, '');
  return base.endsWith('/api') ? base : `${base}/api`;
}

function isLoopbackUrl(rawUrl) {
  try {
    return ['localhost', '127.0.0.1', '0.0.0.0'].includes(new URL(rawUrl).hostname);
  } catch {
    return false;
  }
}

const configuredBackendApiUrl = process.env.NEXT_PUBLIC_API_URL || process.env.NEXT_PUBLIC_BACKEND_URL;
const defaultBackendApiUrl = isProd
  ? 'https://spark-innovation.onrender.com/api'
  : 'http://127.0.0.1:8000/api';
const backendApiUrl = normalizeApiBase(
  configuredBackendApiUrl && !(isProd && isLoopbackUrl(configuredBackendApiUrl))
    ? configuredBackendApiUrl
    : defaultBackendApiUrl
);

const apiOrigin = extractOrigin(
  backendApiUrl,
  'http://127.0.0.1:8000'
);
const supabaseOrigin = extractOrigin(
  process.env.NEXT_PUBLIC_SUPABASE_URL || '',
  ''
);

const connectSrc = [
  "'self'",
  apiOrigin,
  ...(supabaseOrigin ? [supabaseOrigin] : []),
  ...(isProd ? ['https:', 'wss:'] : ['http://127.0.0.1:8000', 'http://localhost:8000', 'https:', 'wss:', 'ws:']),
].join(' ');

const cspDirectives = [
  "default-src 'self'",
  isProd ? "script-src 'self' 'unsafe-inline'" : "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com data:",
  `img-src 'self' data: blob: https: ${isProd ? '' : 'http://127.0.0.1:8000 http://localhost:8000'}`.trim(),
  `connect-src ${connectSrc}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

const securityHeaders = [
  { key: 'Content-Security-Policy', value: cspDirectives },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
  {
    key: 'Permissions-Policy',
    value: 'camera=(self), geolocation=(self), microphone=(), payment=(), usb=()',
  },
  ...(isProd
    ? [{ key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' }]
    : []),
];

const nextConfig = {
  // Standalone output for Docker production builds (disabled for Capacitor export)
  output: isCapacitorBuild ? 'export' : 'standalone',

  compress: true,
  poweredByHeader: false,
  reactStrictMode: true,

  images: {
    unoptimized: true,
  },

  trailingSlash: true,

  ...(!isCapacitorBuild
    ? {
        async headers() {
          return [
            {
              source: '/:path*',
              headers: securityHeaders,
            },
          ];
        },
        async rewrites() {
          return {
            beforeFiles: [
              {
                source: '/',
                destination: '/spark-site/index.html',
              },
            ],
            afterFiles: [
              {
                source: '/api/:path*',
                destination: `${backendApiUrl}/:path*`,
              },
            ],
            fallback: [],
          };
        },
      }
    : {}),
};

module.exports = nextConfig;
