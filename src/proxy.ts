import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { shouldChallengeMfa } from "@/lib/crm/mfa";

/** Renova a sessão do Supabase apenas quando próxima de expirar, protege /app e aplica desafio AAL2 quando houver MFA ativo. */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (list) => {
          list.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          list.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
      },
    },
  );

  // Leitura local do cookie (<1ms); evita round-trip remoto a cada clique de navegação
  const {
    data: { session },
  } = await supabase.auth.getSession();

  let hasUser = !!session?.user;
  if (session) {
    const expiresAtMs = (session.expires_at ?? 0) * 1000;
    if (expiresAtMs - Date.now() < 60_000) {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      hasUser = !!user;
    }
  }

  let needsMfaChallenge = false;
  if (hasUser) {
    try {
      const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      needsMfaChallenge = shouldChallengeMfa(aal);
    } catch {
      needsMfaChallenge = false;
    }
  }

  const path = request.nextUrl.pathname;
  if (!hasUser && path.startsWith("/app")) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.searchParams.set("next", path);
    return NextResponse.redirect(url);
  }
  if (hasUser && needsMfaChallenge && path.startsWith("/app")) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.searchParams.set("mfa", "1");
    url.searchParams.set("next", path);
    return NextResponse.redirect(url);
  }
  if (hasUser && !needsMfaChallenge && path === "/login") {
    const url = request.nextUrl.clone();
    url.pathname = "/app";
    return NextResponse.redirect(url);
  }
  return response;
}

export const config = {
  // Webhooks e cron ficam de fora (não precisam de sessão e devem ser rápidos)
  matcher: ["/app/:path*", "/login"],
};
