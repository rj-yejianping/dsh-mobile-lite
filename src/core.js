/** Default client plugin roots kept for a mobile-lite boot: the DSH core shell + chat. */
export const DEFAULT_CORE = [
  '@deepseek-ai/dsh-api-gateway',
  '@deepseek-ai/dsh-client-ui-context-menu',
  '@deepseek-ai/dsh-client-modules',
  '@deepseek-ai/dsh-client-ui-theme',
  '@deepseek-ai/dsh-client-locale',
  '@deepseek-ai/dsh-client-shortcuts',
  '@deepseek-ai/dsh-client-ui-layout',
  '@deepseek-ai/dsh-client-ui-responsive',
  '@deepseek-ai/dsh-client-ui-react',
  '@deepseek-ai/dsh-client-ui-slots',
  '@deepseek-ai/dsh-client-ui-primitives',
  '@deepseek-ai/dsh-client-ui-dockkit',
  '@deepseek-ai/dsh-client-ui-renderer',
  '@deepseek-ai/dsh-client-ui-session',
  '@deepseek-ai/dsh-client-ui-session-status',
  '@deepseek-ai/dsh-client-resources',
  '@deepseek-ai/dsh-client-ui-sidebar',
  '@deepseek-ai/dsh-client-ui-sidebar-right',
  '@deepseek-ai/dsh-client-ui-settings',
  '@deepseek-ai/dsh-client-ui-conversation',
  '@deepseek-ai/dsh-client-ui-approval',
  '@deepseek-ai/dsh-client-ui-chat',
  '@deepseek-ai/dsh-client-ui-attachment',
  '@deepseek-ai/dsh-client-ui-file-drag',
  '@deepseek-ai/dsh-client-ui-tool',
  '@deepseek-ai/dsh-client-ui-workspace',
  '@deepseek-ai/dsh-client-input-trigger',
  '@deepseek-ai/dsh-client-ui-input-trigger',
  '@deepseek-ai/dsh-client-commands',
  '@deepseek-ai/dsh-client-ui-commands',
  '@deepseek-ai/dsh-client-ui-user-questions',
  '@deepseek-ai/dsh-client-ui-trajectory',
  '@deepseek-ai/dsh-api-remote-access',
  '@deepseek-ai/dsh-client-file-upload',
  '@deepseek-ai/dsh-api-remotes',
  '@deepseek-ai/dsh-typert-registry',
  '@deepseek-ai/dsh-client-connection',
  '@deepseek-ai/dsh-api-session-controller',
  '@deepseek-ai/dsh-api-workspace-files',
  '@deepseek-ai/dsh-api-workspace-controller',
]

/** Default mobile user-agent pattern (phones and small tablets). */
export const DEFAULT_UA_PATTERN = 'Android|iPhone|iPod|Mobile|HarmonyOS|Windows Phone|webOS|BlackBerry|Opera Mini|IEMobile'

/**
 * Packages always excluded from the mobile-lite graph, even when they appear
 * in `core`/`keep` or are pulled in by another entry's `inject` closure.
 * codex-ui is a heavy third-party sidebar/skin bundle that the mobile core
 * shell does not depend on.
 */
export const DEFAULT_DROP = ['@michengai/dsh-codex-ui']
