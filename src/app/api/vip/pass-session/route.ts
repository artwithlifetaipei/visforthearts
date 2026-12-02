import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { verifyVipPassToken, deriveVipPassPassword } from '@/lib/vipPassLink';

export const dynamic = 'force-dynamic';

const ADMIN_EMAILS = [
  'artwithlifetaipei@gmail.com',
  'ameliecykuo@gmail.com',
  'amelie@theartpressasia.com',
  'visvipteam@gmail.com',
];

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
    const token = typeof body?.token === 'string' ? body.token.trim() : '';

    const verified = verifyVipPassToken(token);
    if (!verified.valid || !verified.email) {
      return NextResponse.json(
        { error: '通行證連結格式無效，請確認您點擊的是官方信件中的完整按鈕。' },
        { status: 401 }
      );
    }

    const email = verified.email;
    const isAdmin = ADMIN_EMAILS.includes(email);
    const adminDb = await getAdminDbClient();

    // 1. Live allowlist verification (ensures revoked/deleted VIPs immediately lose access)
    const { data: allowRow, error: allowErr } = await adminDb
      .from('vip_allowlist')
      .select('id, email, name, tier, role, status')
      .ilike('email', email)
      .maybeSingle();

    if (allowErr) {
      console.error('[vip/pass-session] allowlist error:', allowErr);
      return NextResponse.json({ error: '系統驗證暫時異常，請稍後重試。' }, { status: 500 });
    }

    const isApproved = allowRow && (!allowRow.status || allowRow.status === 'Approved');
    if (!isApproved && !isAdmin) {
      return NextResponse.json(
        { error: '此信箱的貴賓通行資格尚未啟用或已變更，如有疑問請洽 visvipteam@gmail.com。' },
        { status: 403 }
      );
    }

    const guestInfo = {
      allowlist_id: allowRow?.id || null,
      email,
      name: allowRow?.name || (isAdmin ? 'VIS Admin' : 'VIS 尊榮貴賓'),
      tier: (allowRow?.tier === 'SVIP' || isAdmin ? 'SVIP' : 'VIP') as 'SVIP' | 'VIP',
      role: allowRow?.role || 'VIP',
    };

    // 2. Attempt full reusable Supabase Auth session via deterministic server-only credential
    const publicAuthClient = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      { auth: { persistSession: false, autoRefreshToken: false } }
    );

    const derivedPassword = deriveVipPassPassword(email);

    // 2a. Try direct sign-in first (instant for returning VIPs on any device)
    const signInRes = await publicAuthClient.auth.signInWithPassword({
      email,
      password: derivedPassword,
    });

    if (signInRes.data?.session) {
      return NextResponse.json({
        success: true,
        mode: 'session',
        access_token: signInRes.data.session.access_token,
        refresh_token: signInRes.data.session.refresh_token,
        guest: guestInfo,
      });
    }

    // 2b. If not registered yet, signUp with auto-confirm
    const signUpRes = await publicAuthClient.auth.signUp({
      email,
      password: derivedPassword,
      options: {
        data: {
          role: 'vip',
          name: guestInfo.name,
        },
      },
    });

    if (signUpRes.data?.session) {
      return NextResponse.json({
        success: true,
        mode: 'session',
        access_token: signUpRes.data.session.access_token,
        refresh_token: signUpRes.data.session.refresh_token,
        guest: guestInfo,
      });
    }

    // 2c. If service role key exists and user already had an older password/OTP account, generate fresh one-click token_hash on the fly
    if (process.env.SUPABASE_SERVICE_ROLE_KEY) {
      const serviceAdmin = createClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.SUPABASE_SERVICE_ROLE_KEY,
        { auth: { persistSession: false, autoRefreshToken: false } }
      );
      const { data: linkData } = await serviceAdmin.auth.admin.generateLink({
        type: 'magiclink',
        email,
      });
      const tokenHash = linkData?.properties?.hashed_token;
      if (tokenHash) {
        return NextResponse.json({
          success: true,
          mode: 'otp_token_hash',
          token_hash: tokenHash,
          email,
          guest: guestInfo,
        });
      }
    }

    // 2d. Bulletproof Fallback: Instant Verified Digital Pass (works even for pre-existing custom-password accounts)
    let existingUserId: string | null = null;
    try {
      const { data: uRow } = await adminDb
        .from('users')
        .select('id')
        .ilike('email', email)
        .maybeSingle();
      if (uRow?.id) existingUserId = uRow.id;
    } catch {
      // non-blocking
    }

    const qrCode = existingUserId
      ? `${existingUserId}:${Date.now()}`
      : allowRow?.id
      ? `VIP_PASS:${allowRow.id}`
      : `VIP_EMAIL:${email}`;

    return NextResponse.json({
      success: true,
      mode: 'direct_pass',
      guest: {
        ...guestInfo,
        user_id: existingUserId,
        qr_code: qrCode,
      },
    });
  } catch (err: any) {
    console.error('[vip/pass-session] unexpected error:', err);
    return NextResponse.json(
      { error: err?.message || '伺服器暫時忙碌，請重新點擊信件連結再試一次。' },
      { status: 500 }
    );
  }
}
