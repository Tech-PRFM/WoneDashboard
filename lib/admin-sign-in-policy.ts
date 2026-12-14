/**
 * Second factor for administrators (ADA-CASA 3.3.1), delegated to Google.
 *
 * Same policy as the main app (WONE-Dec-Sprint lib/admin/sign-in-policy.ts); keep the two
 * in step. Both apps share one production Clerk instance, which offers three ways into an
 * account: a password, a one-time code sent to one of the account's email addresses, or
 * "Sign in with Google". An admin account is accepted only when every one of those routes
 * ends at a company Google Workspace login, where 2-Step Verification is enforced for the
 * whole domain:
 *   - no password is set (the only route that skips Google),
 *   - every email address on the account is a company address, so a sign-in code
 *     can only be read inside the company mailbox,
 *   - every linked sign-in provider is Google with a company address, and nothing
 *     else (wallets, SAML / enterprise SSO) is linked.
 * Anything else is refused. Pure, so it is testable.
 */

export const ADMIN_EMAIL_DOMAIN = "prfm.co";

/** The parts of a Clerk user the policy looks at. */
export type AdminSignInFacts = {
  passwordEnabled: boolean;
  emailAddresses: ReadonlyArray<{ emailAddress: string }>;
  externalAccounts: ReadonlyArray<{ provider: string; emailAddress: string }>;
  web3Wallets: ReadonlyArray<unknown>;
  /** Called samlAccounts in older Clerk SDKs and enterpriseAccounts in newer ones. */
  samlAccounts?: ReadonlyArray<unknown>;
  enterpriseAccounts?: ReadonlyArray<unknown>;
};

const GOOGLE_PROVIDERS = new Set(["oauth_google", "google"]);

function isCompanyEmail(email: string): boolean {
  return email.trim().toLowerCase().endsWith(`@${ADMIN_EMAIL_DOMAIN}`);
}

/** Why this account can't hold admin access, or null when it can. */
export function adminSignInProblem(user: AdminSignInFacts): string | null {
  if (user.passwordEnabled) return "a password is set";
  if (user.emailAddresses.length === 0) return "no email address";
  if (!user.emailAddresses.every((e) => isCompanyEmail(e.emailAddress))) {
    return `an email address outside @${ADMIN_EMAIL_DOMAIN}`;
  }
  for (const account of user.externalAccounts) {
    if (!GOOGLE_PROVIDERS.has(account.provider)) {
      return `a ${account.provider} sign-in is linked`;
    }
    if (!isCompanyEmail(account.emailAddress)) {
      return `a Google account outside @${ADMIN_EMAIL_DOMAIN} is linked`;
    }
  }
  if (user.web3Wallets.length > 0) return "a wallet is linked";
  if ((user.samlAccounts?.length ?? 0) > 0 || (user.enterpriseAccounts?.length ?? 0) > 0) {
    return "an enterprise (SAML) account is linked";
  }
  return null;
}
