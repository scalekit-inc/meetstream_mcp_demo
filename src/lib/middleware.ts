import { TokenValidationOptions } from '@scalekit-sdk/node';
import { NextFunction, Request, Response } from 'express';
import { config } from '../config/config.js';
import { logger } from './logger.js';
import { scalekit } from './scalekit.js';

interface AuthenticatedRequest extends Request {
  user?: {
    id: string;
    email: string;
    scopes: string[];
    role: string;
    organizationId?: string;
  };
  accessToken?: string;
}

// Audience can be the public URL or the MCP server resource ID
const EXPECTED_AUDIENCES = [
  config.publicUrl,
  config.publicUrl + '/',
  config.mcpServerId,
  `${config.skEnvUrl}/resources/${config.mcpServerId}`,
].filter(Boolean);

export const WWWHeader = {
  HeaderKey: 'WWW-Authenticate',
  HeaderValue: `Bearer realm="OAuth", resource_metadata="${config.publicUrl}/.well-known/oauth-protected-resource"`
};

function extractScopes(tokenPayload: any): string[] {
  if (tokenPayload.scopes) {
    return Array.isArray(tokenPayload.scopes)
      ? tokenPayload.scopes
      : tokenPayload.scopes.split(' ');
  }

  if (tokenPayload.scope) {
    return tokenPayload.scope.split(' ');
  }

  if (tokenPayload.permissions) {
    return Array.isArray(tokenPayload.permissions)
      ? tokenPayload.permissions
      : tokenPayload.permissions.split(' ');
  }

  logger.info('[AUTH] No scopes found in token, using empty array');
  return [];
}

function extractRole(tokenPayload: any): string {
  if (tokenPayload.roles && Array.isArray(tokenPayload.roles) && tokenPayload.roles.length > 0) {
    return tokenPayload.roles[0];
  }

  logger.info('[AUTH] No role found in token, defaulting to "user"');
  return 'user';
}

export async function authMiddleware(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  try {
    logger.info('[AUTH] Auth check for:', {
      method: req.method,
      path: req.path,
      hasAuthHeader: !!req.headers.authorization
    });

    const publicPaths = [
      '/.well-known',
      '/register',
      '/oauth',
      '/health'
    ];

    const isPublicPath = publicPaths.some(path => req.path.startsWith(path));
    if (isPublicPath) {
      logger.info('[OK] Public endpoint - no auth required', { path: req.path });
      return next();
    }

    const unauthenticatedMcpMethods = ['initialize', 'ping'];
    if (req.method === 'POST' && req.body?.method && unauthenticatedMcpMethods.includes(req.body.method)) {
      logger.info('[OK] MCP protocol method - no auth required', {
        method: req.body.method
      });
      return next();
    }

    const authHeader = req.headers['authorization'];
    const token = authHeader?.startsWith('Bearer') ? authHeader.split('Bearer ')[1]?.trim() : null;

    if (!token) {
      logger.warn('[ERROR] Missing Bearer token', { path: req.path });
      throw new Error('Missing or invalid Bearer token');
    }

    logger.info('[AUTH] Validating JWT Token with Scalekit...', {
      expectedAudiences: EXPECTED_AUDIENCES
    });

    // Try each possible audience value
    let tokenPayload: any = null;
    let lastError: any = null;

    for (const aud of EXPECTED_AUDIENCES) {
      try {
        const validateTokenOptions: TokenValidationOptions = {
          audience: [aud]
        };
        tokenPayload = await scalekit.validateToken(token, validateTokenOptions);
        logger.info('[AUTH] Token validated with audience:', { audience: aud });
        break;
      } catch (err) {
        lastError = err;
        logger.info('[AUTH] Audience mismatch, trying next:', { tried: aud });
      }
    }

    if (!tokenPayload) {
      // Log the actual token claims for debugging
      try {
        const parts = token.split('.');
        const claims = JSON.parse(Buffer.from(parts[1], 'base64').toString());
        logger.error('[AUTH] Token audience from JWT:', { aud: claims.aud, iss: claims.iss });
      } catch {}
      throw lastError || new Error('Token validation failed for all audience values');
    }

    const userId = (tokenPayload as any)?.sub;
    const userEmail = (tokenPayload as any)?.email;
    const organizationId = (tokenPayload as any)?.org_id || (tokenPayload as any)?.organization_id;
    const userRole = extractRole(tokenPayload);

    logger.info('[OK] Token validated successfully:', {
      userId,
      email: userEmail,
      orgId: organizationId,
      role: userRole
    });

    if (!userId) {
      throw new Error('No user ID found in token payload');
    }

    let enforcedScopes: string[];

    enforcedScopes = ['gmail:read'];
    logger.info('[AUTH] Granting gmail:read scope', { role: userRole });

    const tokenScopes = extractScopes(tokenPayload);
    logger.info('[AUTH] Scope enforcement:', {
      role: userRole,
      tokenScopes,
      enforcedScopes
    });

    req.user = {
      id: userId,
      email: userEmail,
      scopes: enforcedScopes,
      role: userRole,
      organizationId: organizationId
    };

    logger.info('[SUCCESS] Authentication successful!', {
      userId: req.user.id,
      role: req.user.role,
      scopes: req.user.scopes,
      orgId: req.user.organizationId
    });

    next();

  } catch (err) {
    logger.error('[ERROR] Authentication failed:', {
      error: err instanceof Error ? err.message : String(err),
      path: req.path,
      method: req.method
    });

    const origin = req.headers.origin || '*';
    return res
      .status(401)
      .set('Access-Control-Allow-Origin', origin)
      .set('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS')
      .set('Access-Control-Allow-Headers', 'Content-Type, Authorization, Accept, Origin, X-Requested-With')
      .set('Access-Control-Expose-Headers', 'WWW-Authenticate')
      .set('Access-Control-Allow-Credentials', 'false')
      .set(WWWHeader.HeaderKey, WWWHeader.HeaderValue)
      .json({
        error: 'unauthorized',
        error_description: err instanceof Error ? err.message : 'Invalid or missing Bearer token'
      });
  }
}

export function validateToolScopes(userScopes: string[], requiredScopes: string[]): boolean {
  if (!requiredScopes || requiredScopes.length === 0) {
    return true;
  }

  return requiredScopes.some(scope => userScopes.includes(scope));
}
