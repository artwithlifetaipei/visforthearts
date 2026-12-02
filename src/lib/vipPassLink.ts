import crypto from 'crypto';
import nodemailer from 'nodemailer';

const OFFICIAL_SENDER_EMAIL = 'artwithlifetaipei@gmail.com';
const TOKEN_NAMESPACE = 'vis-2027-vip-pass-v1';
const AUTH_PASSWORD_NAMESPACE = 'vis-2027-vip-auth-v1';

function getSigningSecret(): string {
  const rawSecret =
    process.env.VIP_PASS_SECRET ||
    process.env.GMAIL_APP_PASSWORD ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    'vis-contemporary-culture-2027-fallback';
  return crypto
    .createHash('sha256')
    .update(`${TOKEN_NAMESPACE}:${rawSecret.replace(/\s+/g, '')}`)
    .digest('hex');
}

/**
 * Creates a cryptographically signed, permanent, reusable VIP pass token for an email.
 * Format: <base64url(normalizedEmail)>.<32-char hmac-sha256 hex>
 */
export function createVipPassToken(email: string): string {
  const normalized = email.toLowerCase().trim();
  const payload = Buffer.from(normalized, 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(payload)
    .digest('hex')
    .slice(0, 32);
  return `${payload}.${sig}`;
}

/**
 * Verifies a VIP pass token using constant-time HMAC comparison.
 */
export function verifyVipPassToken(token: string): { valid: boolean; email?: string } {
  if (!token || typeof token !== 'string') return { valid: false };
  const parts = token.trim().split('.');
  if (parts.length !== 2) return { valid: false };

  const [payload, sig] = parts;
  if (!payload || !sig || sig.length !== 32) return { valid: false };

  try {
    const expectedSig = crypto
      .createHmac('sha256', getSigningSecret())
      .update(payload)
      .digest('hex')
      .slice(0, 32);

    const a = Buffer.from(sig, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return { valid: false };
    }

    const email = Buffer.from(payload, 'base64url').toString('utf8').toLowerCase().trim();
    if (!email || !email.includes('@')) {
      return { valid: false };
    }
    return { valid: true, email };
  } catch {
    return { valid: false };
  }
}

/**
 * Builds the permanent, reusable VIP pass URL.
 */
export function buildVipPassUrl(email: string, origin?: string): string {
  const baseUrl = (origin && origin.startsWith('http') ? origin : 'https://www.visforthearts.com').replace(/\/+$/, '');
  const token = createVipPassToken(email);
  return `${baseUrl}/vip/pass?token=${encodeURIComponent(token)}`;
}

/**
 * Derives a deterministic, server-only strong password for passwordless VIP auto-login.
 */
export function deriveVipPassPassword(email: string): string {
  const normalized = email.toLowerCase().trim();
  const hash = crypto
    .createHmac('sha256', getSigningSecret())
    .update(`${AUTH_PASSWORD_NAMESPACE}:${normalized}`)
    .digest('hex')
    .slice(0, 24);
  return `VisVip27!${hash}`;
}

export interface VipPassEmailOptions {
  email: string;
  name?: string | null;
  tier?: 'SVIP' | 'VIP' | string | null;
  origin?: string;
  subjectPrefix?: string;
  overrideTo?: string;
}

export function buildVipPassEmailContent(opts: VipPassEmailOptions): {
  subject: string;
  html: string;
  passUrl: string;
} {
  const normalizedEmail = opts.email.toLowerCase().trim();
  const isSvip = String(opts.tier || 'VIP').toUpperCase() === 'SVIP';
  const passUrl = buildVipPassUrl(normalizedEmail, opts.origin);
  const displayName = (opts.name || '').trim();
  const greetingZh = displayName ? `親愛的 ${displayName} 貴賓您好：` : '親愛的貴賓您好：';
  const greetingEn = displayName ? `Dear ${displayName},` : 'Dear Distinguished Guest,';

  const tierTitleZh = isSvip
    ? '✦ SVIP 尊榮預展暨開幕晚會專屬通行證'
    : '✦ VIP 展期專屬貴賓通行證';
  const tierTitleEn = isSvip
    ? 'SVIP Honorary Guest Pass · Opening Gala & Fair Access'
    : 'VIP Distinguished Guest Pass · Fair Access';
  const tierBenefitZh = isSvip
    ? '尊享 <strong>2027/1/6（三）18:00–21:00 尊榮預展暨開幕晚會</strong>專屬入場資格，以及 <strong>1/7–1/9 全展期免排隊快速通行禮遇</strong>。'
    : '尊享 <strong>2027/1/7（四）至 1/9（六）公眾展期全時段免排隊優先快速通行禮遇</strong>與現場作品典藏管家服務。';
  const tierBenefitEn = isSvip
    ? 'Includes exclusive admission to the <strong>Jan 6, 2027 (18:00–21:00) VIP Preview &amp; Opening Gala</strong> plus fast-track priority entry throughout Jan 7–9.'
    : 'Includes fast-track priority admission across all Public Fair Days (<strong>Jan 7–9, 2027</strong>) and personal curatorial concierge service.';

  const baseSubject = isSvip
    ? '【2027 VIS Contemporary Culture】您的專屬 SVIP 尊榮數位通行證｜Your Exclusive SVIP Digital Pass'
    : '【2027 VIS Contemporary Culture】您的專屬 VIP 貴賓數位通行證｜Your Exclusive VIP Digital Pass';

  const subject = opts.subjectPrefix ? `${opts.subjectPrefix} ${baseSubject}` : baseSubject;

  const html = `<!DOCTYPE html>
<html lang="zh-Hant">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${baseSubject}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #0A0908; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; color: #F3EFEA; -webkit-font-smoothing: antialiased;">
  <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #0A0908; padding: 36px 14px;">
    <tr>
      <td align="center">
        <table width="100%" border="0" cellspacing="0" cellpadding="0" style="max-width: 600px; background-color: #121110; border: 1px solid rgba(223, 186, 135, 0.30); border-radius: 8px; overflow: hidden; box-shadow: 0 20px 50px rgba(0, 0, 0, 0.65);">

          <!-- Header -->
          <tr>
            <td align="center" style="padding: 38px 28px 26px; border-bottom: 1px solid rgba(255, 255, 255, 0.07); background: radial-gradient(circle at center top, rgba(223, 186, 135, 0.14) 0%, transparent 72%);">
              <div style="font-size: 11px; letter-spacing: 0.34em; text-transform: uppercase; color: #DFBA87; font-weight: 600; margin-bottom: 10px;">
                VIS CONTEMPORARY CULTURE 2027
              </div>
              <h1 style="font-size: 22px; font-weight: 400; letter-spacing: 0.08em; color: #FFFFFF; margin: 0 0 6px 0;">
                ${isSvip ? 'SVIP 尊榮數位通行證' : 'VIP 貴賓數位通行證'}
              </h1>
              <div style="font-size: 11px; letter-spacing: 0.18em; text-transform: uppercase; color: rgba(223, 186, 135, 0.85);">
                ${tierTitleEn}
              </div>
            </td>
          </tr>

          <!-- Main Body -->
          <tr>
            <td style="padding: 32px 28px 20px; font-size: 14px; line-height: 1.85; color: #DCD7CF;">
              <p style="font-size: 15.5px; color: #FFFFFF; font-weight: 600; margin: 0 0 6px 0;">
                ${greetingZh}
              </p>
              <p style="font-size: 13px; color: #A8A095; margin: 0 0 20px 0;">
                ${greetingEn}
              </p>

              <p style="margin: 0 0 14px 0;">
                誠摯歡迎您蒞臨 <strong>2027 VIS Contemporary Culture</strong>！您的貴賓資格已正式核准，大會已為您開通專屬數位通行證。
              </p>
              <p style="font-size: 13px; color: #B8B1A6; margin: 0 0 22px 0;">
                We are delighted to welcome you to <strong>2027 VIS Contemporary Culture</strong>. Your digital guest pass is now active and ready whenever you need it.
              </p>

              <!-- Tier Badge Card -->
              <div style="background: linear-gradient(135deg, rgba(223, 186, 135, 0.14) 0%, rgba(223, 186, 135, 0.04) 100%); border: 1px solid rgba(223, 186, 135, 0.38); border-radius: 6px; padding: 20px 22px; margin: 20px 0 26px;">
                <div style="font-size: 14.5px; font-weight: 700; color: #DFBA87; letter-spacing: 0.08em; margin-bottom: 8px;">
                  ${tierTitleZh}
                </div>
                <div style="font-size: 13px; color: #EAE4DC; line-height: 1.75; margin-bottom: 8px;">
                  ${tierBenefitZh}
                </div>
                <div style="font-size: 12px; color: #B8B1A6; line-height: 1.65;">
                  ${tierBenefitEn}
                </div>
              </div>

              <!-- Permanent One-Click CTA -->
              <div style="text-align: center; margin: 28px 0 18px;">
                <a href="${passUrl}" target="_blank" style="display: inline-block; background: linear-gradient(135deg, #F0D4A8 0%, #DFBA87 55%, #C69B60 100%); color: #12100E !important; font-weight: 700; font-size: 14px; letter-spacing: 0.14em; text-decoration: none; padding: 16px 34px; border-radius: 4px; box-shadow: 0 6px 24px rgba(223, 186, 135, 0.28);">
                  開啟我的專屬數位通行證 →
                </a>
                <div style="font-size: 11px; color: #DFBA87; letter-spacing: 0.12em; text-transform: uppercase; margin-top: 10px;">
                  OPEN MY DIGITAL VIP PASS (PERMANENT ACCESS)
                </div>
              </div>

              <!-- Reusable Reassurance Box -->
              <div style="background-color: rgba(255, 255, 255, 0.04); border: 1px solid rgba(223, 186, 135, 0.28); border-left: 3px solid #DFBA87; border-radius: 4px; padding: 14px 16px; margin: 18px 0 26px; font-size: 12.5px; line-height: 1.8; color: #CFC9BF;">
                <strong style="color: #DFBA87;">✦ 重要提醒｜此為您的專屬永久連結，請妥善保管</strong><br/>
                上方按鈕為您個人專屬的<strong>永久有效登入連結（不限點擊次數、不會過期、免記密碼）</strong>。<strong>請務必妥善保管本信件，並請勿將此專屬連結轉寄或分享予他人</strong>，以免影響您的個人貴賓權益。展期前隨時可重複開啟查看，活動當天於現場入口直接從信箱點擊按鈕出示專屬 QR Code 即可快速感應入場。<br/>
                <span style="font-size: 11.5px; color: #9C958B; display: block; margin-top: 6px;">
                  Important: The button above is your personal permanent access link (never expires and can be opened anytime). Please keep this email safe and do not forward or share this personal link with others. Simply tap it at the venue entrance to display your QR code for fast-track admission.
                </span>
              </div>

              <!-- Exhibition Info -->
              <div style="background: rgba(223, 186, 135, 0.05); border: 1px solid rgba(223, 186, 135, 0.20); border-radius: 6px; padding: 18px 20px; margin-bottom: 14px;">
                <table width="100%" border="0" cellspacing="0" cellpadding="0" style="font-size: 13px; color: #DCD7CF; line-height: 1.75;">
                  <tr>
                    <td style="width: 58px; vertical-align: top; color: #DFBA87; font-weight: 600; padding: 3px 0;">展期</td>
                    <td style="vertical-align: top; color: #FFFFFF; padding: 3px 0;">
                      <div style="font-weight: 600;">2027 年 1 月 6 日（三）– 1 月 9 日（六）</div>
                      <div style="font-size: 11.5px; color: #B8B1A6;">
                        VIP 預展暨開幕晚會：1/6（三）18:00–21:00（SVIP 專屬）<br/>
                        公眾展期：1/7–1/8 12:00–18:00｜1/9 13:00–19:00
                      </div>
                    </td>
                  </tr>
                  <tr>
                    <td style="width: 58px; vertical-align: top; color: #DFBA87; font-weight: 600; padding: 12px 0 3px;">地點</td>
                    <td style="vertical-align: top; color: #FFFFFF; padding: 12px 0 3px;">
                      <div style="font-weight: 600;">台北中山堂 光復廳</div>
                      <div style="font-size: 11.5px; color: #B8B1A6;">台北市中正區延平南路 98 號（No. 98, Yanping S. Rd., Taipei）</div>
                    </td>
                  </tr>
                </table>
              </div>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td align="center" style="padding: 22px 28px 30px; border-top: 1px solid rgba(255, 255, 255, 0.06); background-color: #0D0C0B; font-size: 11.5px; color: #8A8379; line-height: 1.75;">
              <div style="color: #DFBA87; letter-spacing: 0.14em; margin-bottom: 6px;">VIS Contemporary Culture 貴賓禮賓處</div>
              <div>如需任何協助，歡迎聯繫大會貴賓團隊：<a href="mailto:visvipteam@gmail.com" style="color: #DFBA87; text-decoration: none;">visvipteam@gmail.com</a></div>
              <div style="font-size: 10px; color: #66615A; margin-top: 10px; letter-spacing: 0.08em;">&copy; 2027 VIS Contemporary Culture. All rights reserved.</div>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return { subject, html, passUrl };
}

/**
 * Dispatches the permanent VIP Pass invitation email using ONLY the official VIS sender (artwithlifetaipei@gmail.com).
 */
export async function sendVipPassEmail(opts: VipPassEmailOptions): Promise<{
  sent: boolean;
  passUrl: string;
  error?: string;
}> {
  const { subject, html, passUrl } = buildVipPassEmailContent(opts);
  const gmailPass = process.env.GMAIL_APP_PASSWORD?.replace(/\s+/g, '');

  if (!gmailPass) {
    return { sent: false, passUrl, error: 'GMAIL_APP_PASSWORD is not configured.' };
  }

  const transporter = nodemailer.createTransport({
    host: 'smtp.gmail.com',
    port: 465,
    secure: true,
    auth: {
      user: OFFICIAL_SENDER_EMAIL,
      pass: gmailPass,
    },
  });

  try {
    await Promise.race([
      transporter.sendMail({
        from: `"VIS Contemporary Culture" <${OFFICIAL_SENDER_EMAIL}>`,
        to: opts.overrideTo || opts.email.toLowerCase().trim(),
        subject,
        html,
      }),
      new Promise((_, reject) => setTimeout(() => reject(new Error('Email dispatch timeout')), 12000)),
    ]);
    return { sent: true, passUrl };
  } catch (err: any) {
    console.error('[sendVipPassEmail Error]:', err);
    return { sent: false, passUrl, error: err?.message || String(err) };
  }
}
