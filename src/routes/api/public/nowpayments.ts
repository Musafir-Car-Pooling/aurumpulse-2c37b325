import { createFileRoute } from "@tanstack/react-router";
// Payments were removed from this app; do not accept activation callbacks.
export const Route = createFileRoute('/api/public/nowpayments')({ server: { handlers: { POST: async () => new Response("Payments are disabled", { status: 410 }) } } });
