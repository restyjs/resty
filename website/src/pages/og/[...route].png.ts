import type { APIRoute } from 'astro';
import { ogRoutes, renderOgPng } from '../../lib/og';

export function getStaticPaths() {
  return ogRoutes().map((r) => ({ params: { route: r.route }, props: { input: r } }));
}

export const GET: APIRoute = async ({ props }) =>
  new Response(Buffer.from(await renderOgPng(props.input)), { headers: { 'Content-Type': 'image/png' } });
