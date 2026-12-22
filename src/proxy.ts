import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { shouldChallengeMfa } from "@/lib/crm/mfa";
import {
  ACTIVE_SLUG_COOKIE,
  extractTenantSlugFromPath,
  isValidCompanySlug,
} from "@/lib/company/slug";
import { resolveTenantBySlug } from "@/lib/company/tenant";

function isBypassedPrefix(path: string): boolean {
  return (
    path.startsWith("/api/") ||
    path.startsWith("/auth/") ||
    path.startsWith("/agendar/") ||
    path.startsWith("/f/") ||
    path.startsWith("/lp/") ||
    path.startsWith("/cms-sites/") ||
    path.startsWith("/mapa/") ||
    path.startsWith("/diretorio/") ||
    path.startsWith("/wayfinding/") ||
    path.startsWith("/site/") ||
    path.startsWith("/portal/") ||
    path === "/lojista" ||
    path.startsWith("/lojista/") ||
    path === "/kickoff" ||
    path.startsWith("/kickoff") ||
    path === "/convite" ||
    path.startsWith("/convite/") ||
    path.startsWith("/r/") ||
    path === "/widget.js" ||
    path === "/widget/chat" ||
    path === "/admin" ||
    path.startsWith("/admin/")
  );
}

/** Decodifica o claim `aal` do JWT localmente (<0.1ms) sem round-trip ao Supabase Auth. */
function resolveLocalAal(
  accessToken: string | undefined,
  factors: Array<{ status?: string | null }> | undefined,
): { currentLevel: string | null; nextLevel: string | null } | null {
  if (!accessToken) return null;
  try {
    const parts = accessToken.split(".");
    if (parts.length < 2) return null;
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
    const json = JSON.parse(atob(padded)) as { aal?: string | null };
    const currentLevel = typeof json.aal === "string" ? json.aal : null;
    const hasVerified = Array.isArray(factors) && factors.some((f) => f.status === "verified");
    const nextLevel = hasVerified ? "aal2" : currentLevel;
    return { currentLevel, nextLevel };
  } catch {
    return null;
  }
}

/** Renova a sessão do Supabase, protege /app e rotas /<slug>, e direciona / para login ou app. */
export async function proxy(request: NextRequest) {
  const path = request.nextUrl.pathname;
  if (isBypassedPrefix(path)) {
    return NextResponse.next({ request });
  }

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
  let activeFactors = session?.user?.factors as Array<{ status?: string | null }> | undefined;
  if (session) {
    const expiresAtMs = (session.expires_at ?? 0) * 1000;
    if (expiresAtMs - Date.now() < 60_000) {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      hasUser = !!user;
      activeFactors = user?.factors as Array<{ status?: string | null }> | undefined;
    }
  }

  let needsMfaChallenge = false;
  if (hasUser) {
    const localAal = resolveLocalAal(session?.access_token, activeFactors);
    if (localAal) {
      needsMfaChallenge = shouldChallengeMfa(localAal);
    } else {
      try {
        const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
        needsMfaChallenge = shouldChallengeMfa(aal);
      } catch {
        needsMfaChallenge = false;
      }
    }
  }

  const search = request.nextUrl.search;
  const cookieSlug = request.cookies.get(ACTIVE_SLUG_COOKIE)?.value?.trim() || "";
  const validCookieSlug = isValidCompanySlug(cookieSlug) ? cookieSlug : "";

  // 1. Raiz "/": sempre redireciona para login (ou direto para a aplicação se já logado)
  if (path === "/") {
    const url = request.nextUrl.clone();
    if (hasUser && !needsMfaChallenge) {
      url.pathname = validCookieSlug ? `/${validCookieSlug}` : "/app";
      return NextResponse.redirect(url);
    }
    url.pathname = "/login";
    if (hasUser && needsMfaChallenge) url.searchParams.set("mfa", "1");
    return NextResponse.redirect(url);
  }

  // 2. Tela de login padrão "/login"
  if (path === "/login") {
    if (hasUser && !needsMfaChallenge) {
      const url = request.nextUrl.clone();
      url.pathname = validCookieSlug ? `/${validCookieSlug}` : "/app";
      return NextResponse.redirect(url);
    }
    return response;
  }

  // 3. Rotas internas "/app", "/dashboard" e subrotas
  if (
    path === "/app" ||
    path.startsWith("/app/") ||
    path === "/dashboard" ||
    path.startsWith("/dashboard/")
  ) {
    if (!hasUser) {
      const url = request.nextUrl.clone();
      url.pathname = "/login";
      url.searchParams.set("next", `${path}${search}`);
      return NextResponse.redirect(url);
    }
    if (needsMfaChallenge) {
      const url = request.nextUrl.clone();
      url.pathname = "/login";
      url.searchParams.set("mfa", "1");
      url.searchParams.set("next", `${path}${search}`);
      return NextResponse.redirect(url);
    }
    return response;
  }

  // 4. Rotas personalizadas por slug de empresa/grupo: "/<slug>" e "/<slug>/..."
  const slug = extractTenantSlugFromPath(path);
  if (slug) {
    const tenant = await resolveTenantBySlug(slug);
    if (!tenant) {
      return response;
    }

    const prefix = `/${slug}`;
    const rest = path.slice(prefix.length); // "" ou "/inbox", "/company", etc.

    if (!hasUser) {
      if (rest && rest !== "/") {
        const url = request.nextUrl.clone();
        url.pathname = prefix;
        url.searchParams.set("next", `${path}${search}`);
        return NextResponse.redirect(url);
      }
      return response;
    }

    if (needsMfaChallenge) {
      const url = request.nextUrl.clone();
      url.pathname = prefix;
      url.searchParams.set("mfa", "1");
      url.searchParams.set("next", `${path}${search}`);
      return NextResponse.redirect(url);
    }

    // Usuário autenticado acessando /<slug> ou /<slug>/<subrota> -> reescreve para /app ou /app/<subrota>
    const rewriteUrl = request.nextUrl.clone();
    rewriteUrl.pathname = rest && rest !== "/" ? `/app${rest}` : "/app";

    const requestHeaders = new Headers(request.headers);
    requestHeaders.set("x-tenant-slug", slug);

    const rewritten = NextResponse.rewrite(rewriteUrl, {
      request: { headers: requestHeaders },
    });
    for (const c of response.cookies.getAll()) {
      rewritten.cookies.set(c);
    }
    return rewritten;
  }

  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|css|js|map)$).*)"],
};
