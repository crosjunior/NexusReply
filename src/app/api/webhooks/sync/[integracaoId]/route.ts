import { NextResponse, type NextRequest } from "next/server";
import { executeWebhookSync, extractBearerOrHeaderSecret } from "@/lib/cms/webhook-sync";

export const dynamic = "force-dynamic";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ integracaoId: string }> },
) {
  const { integracaoId } = await params;
  const rawBody = await request.text();
  const secret = extractBearerOrHeaderSecret(request.headers);
  const idempotencyKey = request.headers.get("x-idempotency-key") || request.headers.get("X-Idempotency-Key");

  const result = await executeWebhookSync({
    integracaoId,
    secret,
    idempotencyKey,
    rawBody,
  });

  return NextResponse.json(result.body, { status: result.status });
}
