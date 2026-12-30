export const dynamic = 'force-dynamic';
import { NextRequest, NextResponse } from 'next/server';
import { originOf, resourceOf } from '@/lib/connector-auth';

export function GET(request: NextRequest) {
  const host = request.headers.get('host') || '';
  return NextResponse.json({
    resource: resourceOf(host),
    resource_name: 'Bryant Dental Dashboard',
    authorization_servers: [originOf(host)],
    bearer_methods_supported: ['header'],
  });
}
