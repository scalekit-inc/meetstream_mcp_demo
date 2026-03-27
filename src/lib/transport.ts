import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import express from 'express';
import { logger } from './logger.js';

interface AuthenticatedRequest extends express.Request {
  user?: {
    id: string;
    email: string;
    scopes: string[];
    role: string;
    organizationId?: string;
  };
}

export const userContextStore = new Map<string, any>();

export const setupTransportRoutes = (
  app: express.Express,
  server: McpServer
) => {
  logger.info('Setting up MCP transport routes...');

  app.post('/', async (req: AuthenticatedRequest, res) => {
    try {
      logger.info('MCP Request:', {
        method: req.body?.method,
        id: req.body?.id,
        hasUser: !!req.user
      });

      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
      });

      res.on('close', () => {
        transport.close();
      });

      const sessionKey = `session_${Date.now()}_${Math.random()}`;
      if (req.user) {
        const authHeader = req.headers['authorization'];
        const accessToken = authHeader?.startsWith('Bearer ')
          ? authHeader.split('Bearer ')[1]?.trim()
          : undefined;

        userContextStore.set(sessionKey, {
          user: req.user,
          accessToken: accessToken
        });

        logger.info('User context stored:', {
          userId: req.user?.id,
          scopes: req.user?.scopes?.length
        });

        if (userContextStore.size > 10) {
          const keys = Array.from(userContextStore.keys());
          for (let i = 0; i < keys.length - 10; i++) {
            userContextStore.delete(keys[i]);
          }
        }
      }

      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);

    } catch (error) {
      logger.error('Transport error:', error);
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: '2.0',
          error: {
            code: -32603,
            message: 'Internal server error'
          },
          id: null
        });
      }
    }
  });

  logger.info('MCP transport configured');
};
