import { logger } from './logger.js';
import { scalekit } from './scalekit.js';

// ConnectorStatus enum: ACTIVE = 1, PENDING_AUTH = 3
const CONNECTOR_STATUS_ACTIVE = 1;
const GMAIL_CONNECTION_NAME = 'gmail';

/**
 * Check if a user has an active Gmail connected account.
 * If not, returns an authorization link for them to connect.
 */
export async function ensureGmailConnected(userId: string): Promise<{ connected: boolean; authLink?: string }> {
  try {
    logger.info('Checking Gmail connected account for user:', { userId });

    // Get or create the connected account
    const response = await scalekit.actions.getOrCreateConnectedAccount({
      connectionName: GMAIL_CONNECTION_NAME,
      identifier: userId,
    });

    const account = response.connectedAccount;
    logger.info('Connected account status:', {
      id: account?.id,
      status: account?.status,
    });

    // Check if account is active (enum value 1 = ACTIVE)
    if (account?.status === CONNECTOR_STATUS_ACTIVE) {
      return { connected: true };
    }

    // Account exists but not active — get authorization link
    logger.info('Gmail not connected, generating authorization link...');
    const linkResponse = await scalekit.actions.getAuthorizationLink({
      connectionName: GMAIL_CONNECTION_NAME,
      identifier: userId,
    });

    return {
      connected: false,
      authLink: linkResponse.link,
    };

  } catch (error) {
    logger.error('Error checking Gmail connected account:', error);

    // If account doesn't exist yet, try to get an auth link
    try {
      const linkResponse = await scalekit.actions.getAuthorizationLink({
        connectionName: GMAIL_CONNECTION_NAME,
        identifier: userId,
      });

      return {
        connected: false,
        authLink: linkResponse.link,
      };
    } catch (linkError) {
      logger.error('Error getting authorization link:', linkError);
      throw error;
    }
  }
}

/**
 * Execute a Gmail tool via Scalekit Agent Actions SDK
 */
export async function executeScalekitTool(
  userId: string,
  toolName: string,
  input: Record<string, any>
): Promise<any> {
  try {
    logger.info('Executing Scalekit tool:', {
      userId,
      toolName,
    });

    const result = await scalekit.actions.executeTool({
      toolName,
      toolInput: input,
      identifier: userId,
    });

    logger.info('Scalekit tool executed successfully');
    return result;

  } catch (error) {
    logger.error('Error executing Scalekit tool:', error);
    throw error;
  }
}
