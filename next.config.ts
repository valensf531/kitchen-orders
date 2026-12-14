import type { NextConfig } from "next";

/*
 * La CSP de documentos HTML se emite en src/proxy.ts con un nonce por
 * request. Acá quedan solo los headers estáticos de seguridad.
 */
const nextConfig: NextConfig = {
  reactCompiler: true,
  /* Build mínimo autocontenido para la imagen Docker (un cliente = un contenedor). */
  output: 'standalone',
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
          { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
        ],
      },
    ];
  },
};

export default nextConfig;
