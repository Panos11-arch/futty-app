import { t } from '@/lib/i18n';

export const USERNAME_PATTERN = /^[a-zA-Z0-9_]{3,24}$/;

/** The rules, in the phone's language when shown (N4b-1a). */
export const usernameRulesMessage = () => t('auth.fields.usernameRules');
