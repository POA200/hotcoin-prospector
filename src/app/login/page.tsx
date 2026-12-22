import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { LoginForm } from "./login-form";
import { Card } from "@/components/ui";

export const metadata = { title: "Sign in · Hotcoin Prospector" };

export default async function LoginPage() {
  const session = await auth();
  if (session?.user) redirect("/");

  return (
    <main className="grid-lines relative flex min-h-screen items-center justify-center overflow-hidden px-4 py-10">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_0%,rgba(59,130,246,0.16),transparent_55%)]" />
      <div className="relative w-full max-w-md">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-primary/40 bg-primary/15 text-sm font-bold text-primary">
            HP
          </div>
          <div>
            <div className="text-base font-semibold tracking-tight">Hotcoin Prospector</div>
            <div className="text-xs text-muted-foreground">Web3 listing prospecting & intelligence</div>
          </div>
        </div>
        <Card className="p-6 shadow-2xl shadow-black/40">
          <div className="mb-5 space-y-1">
            <h1 className="text-lg font-semibold tracking-tight">Sign in to your workspace</h1>
            <p className="text-xs text-muted-foreground">
              Discover, qualify and contact Web3 projects that could list on Hotcoin.
            </p>
          </div>
          <LoginForm />
        </Card>
        <p className="mt-4 text-center text-[11px] text-muted-foreground">
          Independent listing-partner research tool. Never invent contact data or assume open DMs without verification.
        </p>
      </div>
    </main>
  );
}
