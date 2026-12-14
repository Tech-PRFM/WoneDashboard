import { UserButton } from "@clerk/nextjs";

export default function ForbiddenPage() {
  return (
    <main className="ops-sign-in">
      <section>
        <p>WONE OPERATIONS</p>
        <h1>Administrator access required</h1>
        <span>
          This account can&apos;t use the operations dashboard. Admin access needs isAdmin on the production user
          and a company Google account (@prfm.co) with no password or personal sign-in linked.
        </span>
        <UserButton />
      </section>
    </main>
  );
}
