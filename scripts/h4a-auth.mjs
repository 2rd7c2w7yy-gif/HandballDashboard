/**
 * HTTP-Basic-Auth für spo.handball4all.de (realm "API Access").
 *
 * Lokal: Umgebungsvariable HANDBALL4ALL_API_KEY=<base64(user:pass)>.
 * In GitHub Actions: Secret HANDBALL4ALL_API_KEY. Leer = ohne Auth.
 *
 * Eigenes, abhängigkeitsfreies Modul, damit z. B. scripts/fetch-live.mjs
 * es ohne npm-Installation (pdf-parse) nutzen kann.
 */
export const API_KEY = process.env.HANDBALL4ALL_API_KEY ?? '';

export const authHeaders = () => (API_KEY ? { Authorization: `Basic ${API_KEY}` } : {});
