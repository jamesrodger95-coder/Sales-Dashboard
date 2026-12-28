/** @type {import('next').NextConfig} */
const nextConfig = {
  async redirects() {
    return [
      { source: '/board', destination: '/calls?view=board', permanent: false },
      { source: '/conversions', destination: '/calls?view=conversions', permanent: false },
      { source: '/analytics', destination: '/reports', permanent: false },
      { source: '/briefing', destination: '/', permanent: false },
    ];
  },
};

export default nextConfig;
