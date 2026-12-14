/**
 * Admin sign-in policy (ADA-CASA 3.3.1). Pure, no Clerk.
 *
 * Run: npx tsx --test lib/admin-sign-in-policy.test.ts
 */

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { adminSignInProblem, type AdminSignInFacts } from "./admin-sign-in-policy";

const googleOnly: AdminSignInFacts = {
  passwordEnabled: false,
  emailAddresses: [{ emailAddress: "ops@prfm.co" }],
  externalAccounts: [{ provider: "oauth_google", emailAddress: "ops@prfm.co" }],
  web3Wallets: [],
  enterpriseAccounts: [],
};

describe("adminSignInProblem", () => {
  it("accepts a company Google account with no password", () => {
    assert.equal(adminSignInProblem(googleOnly), null);
    assert.equal(
      adminSignInProblem({ ...googleOnly, externalAccounts: [{ provider: "google", emailAddress: "ops@prfm.co" }] }),
      null,
    );
  });

  it("accepts a company email with no linked Google account (email-code sign-in)", () => {
    assert.equal(adminSignInProblem({ ...googleOnly, externalAccounts: [] }), null);
  });

  it("is case-insensitive on the domain", () => {
    assert.equal(adminSignInProblem({ ...googleOnly, emailAddresses: [{ emailAddress: "Ops@PRFM.CO" }] }), null);
  });

  it("refuses an account with a password", () => {
    assert.ok(adminSignInProblem({ ...googleOnly, passwordEnabled: true }));
  });

  it("refuses a personal email next to the company one", () => {
    assert.ok(
      adminSignInProblem({
        ...googleOnly,
        emailAddresses: [{ emailAddress: "ops@prfm.co" }, { emailAddress: "ops@gmail.com" }],
      }),
    );
  });

  it("refuses a lookalike domain", () => {
    assert.ok(adminSignInProblem({ ...googleOnly, emailAddresses: [{ emailAddress: "ops@notprfm.co" }] }));
    assert.ok(adminSignInProblem({ ...googleOnly, emailAddresses: [{ emailAddress: "ops@prfm.co.evil.com" }] }));
  });

  it("refuses a personal Google account linked for sign-in", () => {
    assert.ok(
      adminSignInProblem({ ...googleOnly, externalAccounts: [{ provider: "oauth_google", emailAddress: "ops@gmail.com" }] }),
    );
  });

  it("refuses any other sign-in provider", () => {
    assert.ok(
      adminSignInProblem({ ...googleOnly, externalAccounts: [{ provider: "oauth_github", emailAddress: "ops@prfm.co" }] }),
    );
  });

  it("refuses wallets, SAML / enterprise accounts and accounts without email", () => {
    assert.ok(adminSignInProblem({ ...googleOnly, web3Wallets: [{}] }));
    assert.ok(adminSignInProblem({ ...googleOnly, enterpriseAccounts: [{}] }));
    assert.ok(adminSignInProblem({ ...googleOnly, samlAccounts: [{}] }));
    assert.ok(adminSignInProblem({ ...googleOnly, emailAddresses: [] }));
  });
});
