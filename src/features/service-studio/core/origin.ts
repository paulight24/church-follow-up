/** Where the API server lives — it serves /uploads/… and the WebSockets. */
export function apiOrigin(): string {
  const api = new URL(import.meta.env.VITE_API_URL as string, window.location.origin);
  return api.origin;
}

export function wsOrigin(): string {
  const api = new URL(import.meta.env.VITE_API_URL as string, window.location.origin);
  return `${api.protocol === 'https:' ? 'wss:' : 'ws:'}//${api.host}`;
}
