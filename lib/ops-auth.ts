import "server-only";

import { auth, clerkClient } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";

import { adminSignInProblem } from "./admin-sign-in-policy";
import { getPool } from "./db";

export type OpsActor = {
  userId: string;
  email: string | null;
};

const SIGN_IN_CHECK_TTL_MS = 60 * 1000;
const signInChecks = new Map<string, { problem: string | null; at: number }>();

/**
 * Why this admin's Clerk account doesn't meet the admin sign-in policy (company Google
 * account, 2-Step Verification enforced by Google Workspace), or null when it does
 * (ADA-CASA 3.3.1, same policy as the main app). Fails closed: if Clerk can't be asked,
 * the caller is refused. A result is reused for a minute.
 */
async function adminSessionProblem(clerkId: string): Promise<string | null> {
  const cached = signInChecks.get(clerkId);
  if (cached && Date.now() - cached.at < SIGN_IN_CHECK_TTL_MS) return cached.problem;
  try {
    const user = await (await clerkClient()).users.getUser(clerkId);
    const problem = adminSignInProblem(user);
    signInChecks.set(clerkId, { problem, at: Date.now() });
    if (problem) console.warn(`[ops-auth] refusing admin access for ${clerkId}: ${problem}`);
    return problem;
  } catch (error) {
    console.error("[ops-auth] admin sign-in policy could not be checked", {
      name: error instanceof Error ? error.name : typeof error,
    });
    return "sign-in policy could not be checked";
  }
}

/**
 * The one gate for every dashboard page and API route: a signed-in Clerk session, the
 * users.isAdmin flag, not an impersonated session, and the admin sign-in policy.
 */
export async function getOpsActor(): Promise<
  | { ok: true; actor: OpsActor }
  | { ok: false; status: 401 | 403; code: "UNAUTHENTICATED" | "FORBIDDEN" }
> {
  const session = await auth();
  if (!session.isAuthenticated || !session.userId) {
    return { ok: false, status: 401, code: "UNAUTHENTICATED" };
  }
  // Impersonated sessions (Clerk dashboard "sign in as user") never get admin.
  if (session.actor) return { ok: false, status: 403, code: "FORBIDDEN" };

  const result = await getPool().query<{ id: string; email: string | null }>(
    `select id,email from public.users where "clerkId" = $1 and coalesce("isAdmin", false) = true limit 1`,
    [session.userId],
  );
  const user = result.rows[0];
  if (!user) return { ok: false, status: 403, code: "FORBIDDEN" };
  if (await adminSessionProblem(session.userId)) {
    return { ok: false, status: 403, code: "FORBIDDEN" };
  }
  return { ok: true, actor: { userId: user.id, email: user.email } };
}

export async function requireOpsPage(): Promise<OpsActor> {
  const result = await getOpsActor();
  if (result.ok) return result.actor;
  if (result.status === 401) redirect("/sign-in");
  redirect("/forbidden");
}
