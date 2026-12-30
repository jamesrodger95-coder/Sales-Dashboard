export const dynamic = 'force-dynamic';
import { NextRequest, NextResponse } from 'next/server';
import { originOf } from '@/lib/connector-auth';

export function GET(request: NextRequest) {
  const issuer = originOf(request.headers.get('host') || '');
  return NextResponse.json({
    issuer,
    authorization_endpoint: `${issuer}/api/oauth/authorize`,
    token_endpoint: `${issuer}/api/oauth/token`,
    registration_endpoint: `${issuer}/api/oauth/register`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    token_endpoint_auth_methods_supported: ['none'],
    code_challenge_methods_supported: ['S256'],
    authorization_response_iss_parameter_supported: true,
  });
}
