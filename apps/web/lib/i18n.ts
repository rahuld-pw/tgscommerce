import { format, getMessages } from '@gk/i18n';

/** English for now; locale negotiation arrives with the first translated catalogue. */
export const t = getMessages('en');
export { format };
