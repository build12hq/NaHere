/** @type {import('next').NextConfig} */
const nextConfig = {
  async rewrites() {
    return [
      {
        source: '/api/v1/:path*',
        destination: 'https://nahere-api.vercel.app/api/v1/:path*',
      },
    ];
  },
  async headers() {
    const headers = [
      { key: 'Cache-Control', value: 'private, no-store' },
      { key: 'Referrer-Policy', value: 'no-referrer' },
      { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
    ];
    return ['/s/:token', '/a/:code'].map(source => ({ source, headers }));
  },
};

export default nextConfig;
