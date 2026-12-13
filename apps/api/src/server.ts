import { starteServer } from "./server-start";

// Einstieg „Kern“ der API (ohne Erweiterungen); der Einstieg „Voll“ liegt in `ee/api/src/server.ts`.
try {
  await starteServer();
} catch (fehler) {
  // Short message without stack trace; the container then ends with exit code 1.
  console.error(`Startup failed: ${fehler instanceof Error ? fehler.message : String(fehler)}`);
  process.exit(1);
}
