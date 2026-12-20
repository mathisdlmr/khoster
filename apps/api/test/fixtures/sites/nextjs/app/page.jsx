// Rendered on each request: proves the server runs (not only a static export).
export const dynamic = 'force-dynamic';

export default function Home() {
  return <h1>Next.js rendu à {new Date().toISOString()}</h1>;
}
