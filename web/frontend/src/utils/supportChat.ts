export interface SupportMessage {
  role: 'user' | 'assistant';
  content: string;
  failed?: boolean;
}

// Fourteen prior exchanges plus the current question fit the API's 30-message limit.
export function buildSupportContext(messages: SupportMessage[]): Pick<SupportMessage, 'role' | 'content'>[] {
  return messages.filter(message => !message.failed).slice(-29)
    .map(({role, content}) => ({role, content: Array.from(content).slice(-8000).join('')}));
}
