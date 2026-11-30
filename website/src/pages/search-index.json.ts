import type { APIRoute } from 'astro';
import { searchRows } from '../data/tools/explore';

/** Built once with the site. SiteSearch loads it when someone uses the search box. */
export const GET: APIRoute = () => new Response(JSON.stringify(searchRows()), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
