/** @type {import('next').NextConfig} */
const nextConfig = {
    output: 'export',
    images: {
        unoptimized: true, // Required for static export
    },
    experimental: {
        cpus: 1, // Prevent parallel SSG workers from overwhelming WordPress/cPanel PHP
    },
};
export default nextConfig;
