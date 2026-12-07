import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

/** Renova a sessão do Supabase apenas quando próxima de expirar e protege /app. */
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

  const path = request.nextUrl.pathname;
  if (!hasUser && path.startsWith("/app")) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.searchParams.set("next", path);
    return NextResponse.redirect(url);
  }
  if (hasUser && path === "/login") {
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
