import type { APIRoute } from 'astro';
import { renderIconPng } from '../lib/og';

export const GET: APIRoute = () => new Response(Buffer.from(renderIconPng(180)), { headers: { 'Content-Type': 'image/png' } });
