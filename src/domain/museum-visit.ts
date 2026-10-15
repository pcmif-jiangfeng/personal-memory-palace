export const museumVisitTokenPattern = /^[A-Za-z0-9_-]{43}$/;

export function museumVisitPath(token: string, section?: "memories" | "stages", id?: string) {
  if (!museumVisitTokenPattern.test(token)) throw new Error("Invalid Museum visit token");
  const base = `/visit/${token}`;
  return section && id ? `${base}/${section}/${encodeURIComponent(id)}` : base;
}

export function museumVisitTokenFromPath(pathname: string) {
  const token = /^\/visit\/([^/]+)(?:\/|$)/.exec(pathname)?.[1];
  return token && museumVisitTokenPattern.test(token) ? token : null;
}

export function museumVisitImageUrl(url: string, token?: string) {
  return token
    ? `${url}${url.includes("?") ? "&" : "?"}museumShare=${encodeURIComponent(token)}`
    : url;
}
