import type { Submission } from './survey.parse.js';

/**
 * Reads every submission of one KoboToolbox form (API v2, paginated).
 * The API token is sent only to the configured Kobo server: a "next" page link
 * pointing anywhere else is refused, so the token cannot leak to another host.
 */
export class KoboError extends Error {}

export async function fetchSubmissions(
  server: string,
  token: string,
  asset: string,
  fetchImpl: typeof fetch = fetch,
): Promise<Submission[]> {
  const origin = new URL(server).origin;
  let url: string | null = `${origin}/api/v2/assets/${encodeURIComponent(asset)}/data/?format=json&limit=1000`;
  const out: Submission[] = [];
  while (url) {
    if (new URL(url).origin !== origin) throw new KoboError(`Kobo page link leaves ${origin}: refused`);
    const res = await fetchImpl(url, { headers: { Authorization: `Token ${token}`, Accept: 'application/json' } });
    if (res.status === 401 || res.status === 403) {
      throw new KoboError('Kobo refused the API token (KOBO_TOKEN): check it in Kobo → Account settings → Security.');
    }
    if (res.status === 404) throw new KoboError(`Form not found (${asset}): check the form id in the Kobo project address.`);
    if (!res.ok) throw new KoboError(`Kobo answered HTTP ${res.status}`);
    const page = (await res.json()) as { results?: Submission[]; next?: string | null };
    if (!Array.isArray(page.results)) throw new KoboError('Kobo answer has no "results" list');
    out.push(...page.results);
    url = page.next ?? null;
  }
  return out;
}
