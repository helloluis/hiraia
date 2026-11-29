import { offlineWorkerSource } from '@/features/offline/runtime-worker';

export const dynamic = 'force-dynamic';
export function GET(request:Request) {
  const build=new URL(request.url).searchParams.get('build')??'manual';
  if(build!=='manual'&&!/^[a-f0-9]{64}$/.test(build))return new Response(null,{status:400});
  return new Response(offlineWorkerSource(undefined,undefined,build), { headers: {
    'Content-Type': 'application/javascript; charset=utf-8',
    'Cache-Control': 'no-cache',
    'X-Content-Type-Options': 'nosniff',
  } });
}
