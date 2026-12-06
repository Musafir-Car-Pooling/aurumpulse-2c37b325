import { createFileRoute } from "@tanstack/react-router";
// Retire the managed schedule so it cannot duplicate the independent Netlify job.
export const Route = createFileRoute('/api/public/jobs/scan-markets')({ server: { handlers: { POST: async () => new Response("Use the Netlify scheduled function", { status: 410 }) } } });
