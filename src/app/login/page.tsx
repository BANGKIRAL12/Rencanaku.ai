import { redirect } from "next/navigation";
import { LoginForm } from "@/components/auth/login-form";
import { Logo } from "@/components/sidebar/logo";
import { sanitizeNextPath } from "@/lib/auth-redirect";
import {
  getAuthState,
  getSessionFromCookieStore,
  isSessionValid,
} from "@/server/auth/session";

export const dynamic = "force-dynamic";

interface LoginPageProps {
  searchParams: Promise<{ next?: string | string[] }>;
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const params = await searchParams;
  const rawNext = Array.isArray(params.next) ? params.next[0] : params.next;
  const nextPath = sanitizeNextPath(rawNext);

  const authState = getAuthState();
  const session = await getSessionFromCookieStore();

  if (isSessionValid(session, authState)) {
    redirect(nextPath);
  }

  const initialMode = authState.configured ? "login" : "setup";

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-background px-4 py-12 text-text sm:px-6">
      <div className="flex w-full max-w-login flex-col gap-6">
        <Logo />
        <LoginForm initialMode={initialMode} nextPath={nextPath} />
      </div>
    </main>
  );
}
