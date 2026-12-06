import type { NextConfig } from "next";

const securityHeaders=[
 {key:"X-Content-Type-Options",value:"nosniff"},
 {key:"X-Frame-Options",value:"DENY"},
 {key:"Referrer-Policy",value:"strict-origin-when-cross-origin"},
 {key:"Permissions-Policy",value:"camera=(), microphone=(self), geolocation=(), browsing-topics=()"},
];

const nextConfig:NextConfig={
 poweredByHeader:false,
 ...(process.env.BUILDPULSE_CONTAINER_BUILD==="1"?{output:"standalone" as const}:{}),
 async headers(){return [{source:"/:path*",headers:securityHeaders}]},
};

export default nextConfig;
