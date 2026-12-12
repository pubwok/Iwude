/** @type {import('next').NextConfig} */
const nextConfig = {
  async redirects() {
    return ['/member/login', '/staff/login', '/member-login', '/staff-login'].map((source) => ({
      source, destination: '/', permanent: false,
    }))
  },
  images: {
    unoptimized: true,
  },
}

export default nextConfig
