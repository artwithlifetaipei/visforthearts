import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { sendVipPassEmail } from '@/lib/vipPassLink';

export const dynamic = 'force-dynamic';

const ADMIN_EMAILS = [
  'artwithlifetaipei@gmail.com',
  'ameliecykuo@gmail.com',
  'amelie@theartpressasia.com',
  'visvipteam@gmail.com',
];

const rateLimitMap = new Map<string, number>();

let cachedAdminClient: any = null;
let cachedAdminExpiresAt = 0;

async function getAdminDbClient() {
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (serviceKey) {
    return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }

  const now = Date.now();
  if (cachedAdminClient && cachedAdminExpiresAt > now) {
    return cachedAdminClient;
  }

  const client = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } }
  );
  const { error } = await client.auth.signInWithPassword({
    email: process.env.ADMIN_TEST_EMAIL || 'artwithlifetaipei@gmail.com',
    password: process.env.ADMIN_TEST_PASSWORD || 'Kuo76443173',
  });
  if (!error) {
    cachedAdminClient = client;
    cachedAdminExpiresAt = now + 25 * 60 * 1000;
  }
  return client;
}

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const rawEmail = typeof body?.email === 'string' ? body.email.toLowerCase().trim() : '';

    if (!rawEmail || !rawEmail.includes('@')) {
      return NextResponse.json({ error: '請輸入正確的電子信箱。' }, { status: 400 });
    }

    const now = Date.now();
    const lastSent = rateLimitMap.get(rawEmail) || 0;
    if (now - lastSent < 20000) {
      return NextResponse.json(
        { error: '寄送過於頻繁，請於 20 秒後再試（您也可以直接點開剛剛收到的信件按鈕）。' },
        { status: 429 }
      );
    }

    const isAdmin = ADMIN_EMAILS.includes(rawEmail);
    const adminDb = await getAdminDbClient();

    const { data: allowRow, error: allowErr } = await adminDb
      .from('vip_allowlist')
      .select('id, email, name, tier, status')
      .ilike('email', rawEmail)
      .maybeSingle();

    if (allowErr) {
      console.error('[vip/send-pass-link] allowlist query error:', allowErr);
      return NextResponse.json({ error: '系統查詢暫時異常，請稍後再試。' }, { status: 500 });
    }

    if (!allowRow && !isAdmin) {
      return NextResponse.json(
        { error: '此信箱尚未在 VIS 貴賓名單中。\n如您有任何疑問，歡迎與 visvipteam@gmail.com 聯繫。' },
        { status: 404 }
      );
    }

    if (allowRow?.status === 'Pending' && !isAdmin) {
      return NextResponse.json(
        { error: '此信箱仍在貴賓審核中，大會核准後將會自動寄送專屬永久數位通行證至您的信箱，請耐心等候。' },
        { status: 403 }
      );
    }

    if (allowRow?.status === 'Rejected' && !isAdmin) {
      return NextResponse.json(
        { error: '此信箱未通過貴賓審核，如有疑問請洽 visvipteam@gmail.com。' },
        { status: 403 }
      );
    }

    const origin = new URL(req.url).origin.includes('localhost')
      ? new URL(req.url).origin
      : 'https://www.visforthearts.com';

    const result = await sendVipPassEmail({
      email: rawEmail,
      name: allowRow?.name || (isAdmin ? 'VIS Admin' : ''),
      tier: allowRow?.tier || (isAdmin ? 'SVIP' : 'VIP'),
      origin,
    });

    if (!result.sent) {
      return NextResponse.json(
        { error: `信件寄送暫時異常：${result.error || '請稍後再試'}` },
        { status: 500 }
      );
    }

    rateLimitMap.set(rawEmail, now);

    return NextResponse.json({
      success: true,
      message: '您的專屬永久數位通行證已寄送至信箱！之後隨時從信箱點擊按鈕即可重複開啟，不會過期。',
    });
  } catch (err: any) {
    console.error('[vip/send-pass-link] unexpected error:', err);
    return NextResponse.json({ error: err?.message || '發送失敗，請稍後再試。' }, { status: 500 });
  }
}
