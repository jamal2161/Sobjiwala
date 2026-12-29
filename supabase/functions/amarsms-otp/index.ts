// ============================================================================
// সবজিওয়ালা (Sobjiwala) — Alpha SMS (sms.net.bd) Phone OTP Edge Function
// Handles:
//   1. action: "send_otp"       (purpose: "signup" | "reset")
//   2. action: "verify_signup"  (creates confirmed phone Auth account)
//   3. action: "verify_reset"   (resets password for customer/rider phone user)
//
// Required Supabase Edge Function Secrets (Dashboard → Edge Functions → Secrets):
//   - ALPHA_SMS_API_KEY      (or ALPHASMS_API_KEY / AMARSMS_API_KEY)
//   - ALPHA_SMS_SENDER_ID    (optional approved masking Sender ID; or ALPHASMS_SENDER_ID / AMARSMS_SENDER_ID)
//   - ALPHA_SMS_API_URL      (optional override; default: https://api.sms.net.bd/sendsms)
//   - OTP_PEPPER             (optional extra random string for OTP hashing)
//   - ALLOWED_ORIGINS        (optional comma-separated list of allowed origins)
// (SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are auto-injected by Supabase.)
//
// IMPORTANT: Turn OFF "Verify JWT" on this function in Supabase Dashboard
// because signup & forgot-password callers are not signed in yet.
// ============================================================================

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

const OTP_TTL_MS = 5 * 60 * 1000; // 5 minutes
const RESEND_COOLDOWN_MS = 60 * 1000; // 60 seconds
const MAX_OTP_PER_PHONE_HOUR = 5;
const MAX_OTP_PER_IP_HOUR = 10;
const MAX_VERIFY_ATTEMPTS = 5;
const DEFAULT_ALPHASMS_ENDPOINT = 'https://api.sms.net.bd/sendsms';
const SMS_REQUEST_TIMEOUT_MS = 15_000;

function readFirstEnv(names: string[]): string {
  for (const name of names) {
    const val = (Deno.env.get(name) || '').trim();
    if (val) return val;
  }
  return '';
}

function resolveAlphaSmsEndpoint(): string | null {
  const raw =
    readFirstEnv(['ALPHA_SMS_API_URL', 'ALPHASMS_API_URL', 'AMARSMS_API_URL']) ||
    DEFAULT_ALPHASMS_ENDPOINT;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host === '169.254.169.254' ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

function buildCorsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('origin') || '';
  const allowlistRaw = (Deno.env.get('ALLOWED_ORIGINS') || '').trim();
  let allowOrigin = origin || 'null';

  if (allowlistRaw) {
    const allowed = allowlistRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    allowOrigin = allowed.includes(origin) ? origin : allowed[0];
  } else if (!origin) {
    allowOrigin = '';
  }

  const headers: Record<string, string> = {
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, apikey, authorization, x-client-info',
    'Vary': 'Origin',
  };
  if (allowOrigin) {
    headers['Access-Control-Allow-Origin'] = allowOrigin;
  }
  return headers;
}

function jsonResponse(
  body: Record<string, unknown>,
  status: number,
  corsHeaders: Record<string, string>
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json; charset=utf-8',
    },
  });
}

function normalizeBdPhone(raw: unknown): {
  local: string;
  bdDigits: string;
  e164: string;
} | null {
  const digits = String(raw ?? '').replace(/\D/g, '');
  let local = '';
  if (digits.length === 11 && digits.startsWith('01')) {
    local = digits;
  } else if (digits.length === 13 && digits.startsWith('8801')) {
    local = digits.slice(2);
  } else if (digits.length === 10 && digits.startsWith('1')) {
    local = `0${digits}`;
  } else {
    return null;
  }

  if (!/^01[3-9]\d{8}$/.test(local)) {
    return null;
  }

  return {
    local,
    bdDigits: `88${local}`,
    e164: `+88${local}`,
  };
}

function generateSixDigitOtp(): string {
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  const code = (arr[0] % 900000) + 100000;
  return String(code);
}

async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function constantTimeEquals(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function getClientIp(req: Request): string {
  const forwarded = req.headers.get('x-forwarded-for') || '';
  const first = forwarded.split(',')[0]?.trim();
  return (first || req.headers.get('cf-connecting-ip') || 'unknown').slice(0, 64);
}

async function findUserByPhone(
  // deno-lint-ignore no-explicit-any
  supabaseAdmin: any,
  phone: { local: string; bdDigits: string; e164: string }
): Promise<{ id: string; role: string } | null> {
  // Fast lookup via public.profiles first
  const { data: profileRows } = await supabaseAdmin
    .from('profiles')
    .select('id, role, phone')
    .in('phone', [phone.local, phone.bdDigits, phone.e164])
    .limit(5);

  if (Array.isArray(profileRows) && profileRows.length > 0) {
    const match = profileRows[0] as { id: string; role?: string };
    if (match.id) {
      return { id: match.id, role: String(match.role || 'customer') };
    }
  }

  // Fallback paginated lookup in auth.users by normalized E.164 phone
  const cleanTarget = phone.e164.replace(/\D/g, '');
  let page = 1;
  while (page <= 10) {
    const { data, error } = await supabaseAdmin.auth.admin.listUsers({
      page,
      perPage: 200,
    });
    if (error || !data?.users?.length) break;
    const found = data.users.find(
      (u: { phone?: string }) => String(u.phone || '').replace(/\D/g, '') === cleanTarget
    );
    if (found) {
      const { data: prof } = await supabaseAdmin
        .from('profiles')
        .select('role')
        .eq('id', found.id)
        .maybeSingle();
      return { id: found.id, role: String(prof?.role || 'customer') };
    }
    if (data.users.length < 200) break;
    page += 1;
  }

  return null;
}

function mapAlphaSmsError(code: number): string {
  switch (code) {
    case 400:
      return 'SMS রিকোয়েস্টে প্রয়োজনীয় তথ্য সঠিক নয়।';
    case 403:
      return 'Alpha SMS API Key সঠিক নয় বা অনুমতি নেই।';
    case 405:
      return 'Alpha SMS API Key সঠিক নয় বা অনুমোদিত নয় (Authorization required)।';
    case 410:
      return 'Alpha SMS অ্যাকাউন্টের মেয়াদ শেষ হয়ে গেছে।';
    case 413:
      return 'Alpha SMS Sender ID সঠিক নয় বা অনুমোদিত নয়।';
    case 414:
      return 'SMS মেসেজ খালি ছিল।';
    case 415:
      return 'SMS মেসেজ অনেক বড় হয়ে গেছে।';
    case 416:
      return 'সঠিক বাংলাদেশি মোবাইল নম্বর পাওয়া যায়নি।';
    case 417:
      return 'Alpha SMS অ্যাকাউন্টে পর্যাপ্ত ব্যালেন্স নেই।';
    case 420:
      return 'SMS কন্টেন্ট ব্লক করা হয়েছে।';
    default:
      return '';
  }
}

async function sendAlphaSms(
  bdDigitsPhone: string,
  message: string
): Promise<{ ok: boolean; error?: string }> {
  const apiKey = readFirstEnv([
    'ALPHA_SMS_API_KEY',
    'ALPHASMS_API_KEY',
    'SMS_NET_BD_API_KEY',
    'AMARSMS_API_KEY',
  ]);
  const senderId = readFirstEnv([
    'ALPHA_SMS_SENDER_ID',
    'ALPHASMS_SENDER_ID',
    'SMS_NET_BD_SENDER_ID',
    'AMARSMS_SENDER_ID',
  ]);
  const endpoint = resolveAlphaSmsEndpoint();

  if (!apiKey) {
    return {
      ok: false,
      error:
        'Alpha SMS API Key এখনও Supabase Secrets-এ সেট করা হয়নি (ALPHA_SMS_API_KEY)।',
    };
  }

  if (!endpoint) {
    return {
      ok: false,
      error: 'ALPHA_SMS_API_URL সঠিক HTTPS ঠিকানা নয়।',
    };
  }

  const formBody = new URLSearchParams();
  formBody.set('api_key', apiKey);
  formBody.set('to', bdDigitsPhone);
  formBody.set('msg', message);
  if (senderId) {
    formBody.set('sender_id', senderId);
  }

  let smsRes: Response;
  try {
    smsRes = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: formBody.toString(),
      signal: AbortSignal.timeout(SMS_REQUEST_TIMEOUT_MS),
    });
  } catch {
    return {
      ok: false,
      error: 'Alpha SMS সার্ভারে সংযোগ করা যায়নি। কিছুক্ষণ পর আবার চেষ্টা করুন।',
    };
  }

  const rawText = await smsRes.text();
  let parsed: {
    error?: number | string;
    msg?: string;
    message?: string;
    data?: Record<string, unknown>;
  } = {};
  try {
    parsed = JSON.parse(rawText);
  } catch {
    parsed = {};
  }

  const errorCode =
    typeof parsed.error === 'number'
      ? parsed.error
      : typeof parsed.error === 'string' && /^\d+$/.test(parsed.error)
      ? Number(parsed.error)
      : NaN;

  // Alpha SMS (api.sms.net.bd/sendsms) returns { "error": 0, "msg": "Request successfully submitted", ... } on success
  const isSuccess = smsRes.ok && errorCode === 0;
  if (!isSuccess) {
    const mapped = Number.isFinite(errorCode) ? mapAlphaSmsError(errorCode) : '';
    const detail = (parsed.msg || parsed.message || '')
      .replace(apiKey, '[redacted]')
      .slice(0, 140);
    return {
      ok: false,
      error: mapped
        ? `${mapped}${detail ? ` (${detail})` : ''}`
        : detail
        ? `SMS পাঠানো যায়নি (Alpha SMS: ${detail})`
        : `SMS পাঠানো যায়নি (Alpha SMS স্ট্যাটাস: ${smsRes.status})`,
    };
  }

  return { ok: true };
}

Deno.serve(async (req: Request) => {
  const corsHeaders = buildCorsHeaders(req);

  if (req.method === 'OPTIONS') {
    return new Response('ok', { status: 200, headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405, corsHeaders);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse(
      { error: 'সার্ভার কনফিগারেশন অসম্পূর্ণ।' },
      500,
      corsHeaders
    );
  }

  const otpPepper = Deno.env.get('OTP_PEPPER') || serviceRoleKey.slice(-24);
  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: 'অবৈধ রিকোয়েস্ট ডাটা।' }, 400, corsHeaders);
  }

  const action = String(body.action || '');
  const ip = getClientIp(req);

  // ------------------------------------------------------------------
  // 1. SEND OTP (signup or reset)
  // ------------------------------------------------------------------
  if (action === 'send_otp') {
    const phone = normalizeBdPhone(body.phone);
    const purpose =
      body.purpose === 'reset' ? 'reset' : body.purpose === 'signup' ? 'signup' : '';

    if (!phone) {
      return jsonResponse(
        { error: 'সঠিক বাংলাদেশি মোবাইল নম্বর দিন (যেমন ০১৭xxxxxxxx)।' },
        400,
        corsHeaders
      );
    }
    if (!purpose) {
      return jsonResponse({ error: 'অবৈধ OTP অনুরোধ।' }, 400, corsHeaders);
    }

    const existingUser = await findUserByPhone(supabaseAdmin, phone);
    if (purpose === 'signup' && existingUser) {
      return jsonResponse(
        { error: 'এই মোবাইল নম্বর দিয়ে আগেই অ্যাকাউন্ট খোলা হয়েছে। লগইন করুন।' },
        409,
        corsHeaders
      );
    }
    if (purpose === 'reset') {
      if (!existingUser) {
        return jsonResponse(
          { error: 'এই মোবাইল নম্বরে কোনো অ্যাকাউন্ট পাওয়া যায়নি।' },
          404,
          corsHeaders
        );
      }
      if (existingUser.role === 'admin') {
        return jsonResponse(
          {
            error:
              'অ্যাডমিন পাসওয়ার্ড SMS OTP দিয়ে রিসেট করা যাবে না — ইমেইল রিসেট ব্যবহার করুন।',
          },
          403,
          corsHeaders
        );
      }
    }

    const oneHourAgoIso = new Date(Date.now() - 60 * 60 * 1000).toISOString();

    // Rate-limit checks (phone cooldown, hourly phone cap, hourly IP cap)
    const { data: recentPhoneRows } = await supabaseAdmin
      .from('phone_otps')
      .select('created_at')
      .eq('phone', phone.bdDigits)
      .gte('created_at', oneHourAgoIso)
      .order('created_at', { ascending: false })
      .limit(10);

    if (Array.isArray(recentPhoneRows) && recentPhoneRows.length > 0) {
      const latestMs = Date.parse(String(recentPhoneRows[0].created_at));
      const elapsed = Date.now() - latestMs;
      if (Number.isFinite(elapsed) && elapsed < RESEND_COOLDOWN_MS) {
        const waitSec = Math.ceil((RESEND_COOLDOWN_MS - elapsed) / 1000);
        return jsonResponse(
          {
            error: `দয়া করে ${waitSec} সেকেন্ড পর আবার OTP পাঠান।`,
            retryAfterSeconds: waitSec,
          },
          429,
          corsHeaders
        );
      }
      if (recentPhoneRows.length >= MAX_OTP_PER_PHONE_HOUR) {
        return jsonResponse(
          { error: 'এই নম্বরে অনেকবার OTP পাঠানো হয়েছে। ১ ঘণ্টা পর চেষ্টা করুন।' },
          429,
          corsHeaders
        );
      }
    }

    if (ip !== 'unknown') {
      const { count: ipCount } = await supabaseAdmin
        .from('phone_otps')
        .select('id', { count: 'exact', head: true })
        .eq('ip_address', ip)
        .gte('created_at', oneHourAgoIso);

      if ((ipCount ?? 0) >= MAX_OTP_PER_IP_HOUR) {
        return jsonResponse(
          { error: 'অতিরিক্ত অনুরোধ এসেছে। কিছুক্ষণ পর আবার চেষ্টা করুন।' },
          429,
          corsHeaders
        );
      }
    }

    const otp = generateSixDigitOtp();
    const codeHash = await sha256Hex(`${phone.bdDigits}:${purpose}:${otp}:${otpPepper}`);
    const expiresAt = new Date(Date.now() + OTP_TTL_MS).toISOString();

    // Send SMS via AmarSMS first so we only record valid dispatched codes
    // (Single GSM-7 English segment keeps per-SMS cost lowest.)
    const smsText =
      purpose === 'signup'
        ? `Sobjiwala: Apnar notun account OTP holo ${otp}. Meyad 5 minute. Kauke share korben na.`
        : `Sobjiwala: Apnar password reset OTP holo ${otp}. Meyad 5 minute. Kauke share korben na.`;

    const sendResult = await sendAlphaSms(phone.bdDigits, smsText);
    if (!sendResult.ok) {
      return jsonResponse(
        { error: sendResult.error || 'OTP SMS পাঠানো যায়নি।' },
        502,
        corsHeaders
      );
    }

    // Invalidate older unused OTPs for the same phone & purpose
    await supabaseAdmin
      .from('phone_otps')
      .update({ consumed_at: new Date().toISOString() })
      .eq('phone', phone.bdDigits)
      .eq('purpose', purpose)
      .is('consumed_at', null);

    const { error: insertErr } = await supabaseAdmin.from('phone_otps').insert({
      phone: phone.bdDigits,
      purpose,
      code_hash: codeHash,
      attempts: 0,
      expires_at: expiresAt,
      ip_address: ip,
    });

    if (insertErr) {
      return jsonResponse(
        { error: 'OTP সংরক্ষণ করা যায়নি (phone_otps টেবিল চেক করুন)।' },
        500,
        corsHeaders
      );
    }

    return jsonResponse(
      {
        ok: true,
        phone: phone.local,
        expiresInSeconds: OTP_TTL_MS / 1000,
        retryAfterSeconds: RESEND_COOLDOWN_MS / 1000,
      },
      200,
      corsHeaders
    );
  }

  // ------------------------------------------------------------------
  // Helper to verify & atomically consume latest OTP
  // ------------------------------------------------------------------
  const verifyOtp = async (
    phone: { bdDigits: string },
    purpose: 'signup' | 'reset',
    otpRaw: unknown
  ): Promise<{ ok: true } | { ok: false; status: number; error: string }> => {
    const otp = String(otpRaw ?? '').replace(/\D/g, '');
    if (otp.length !== 6) {
      return { ok: false, status: 400, error: '৬ ডিজিটের সঠিক OTP কোড লিখুন।' };
    }

    const { data: row, error } = await supabaseAdmin
      .from('phone_otps')
      .select('id, code_hash, attempts, expires_at, consumed_at')
      .eq('phone', phone.bdDigits)
      .eq('purpose', purpose)
      .is('consumed_at', null)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error || !row) {
      return {
        ok: false,
        status: 400,
        error: 'কোনো সক্রিয় OTP পাওয়া যায়নি। নতুন করে OTP পাঠান।',
      };
    }

    if (Date.parse(String(row.expires_at)) < Date.now()) {
      await supabaseAdmin
        .from('phone_otps')
        .update({ consumed_at: new Date().toISOString() })
        .eq('id', row.id);
      return {
        ok: false,
        status: 400,
        error: 'OTP কোডের মেয়াদ শেষ হয়ে গেছে। নতুন OTP পাঠান।',
      };
    }

    const attempts = Number(row.attempts || 0);
    if (attempts >= MAX_VERIFY_ATTEMPTS) {
      await supabaseAdmin
        .from('phone_otps')
        .update({ consumed_at: new Date().toISOString() })
        .eq('id', row.id);
      return {
        ok: false,
        status: 429,
        error: 'অনেকবার ভুল OTP দেওয়া হয়েছে। নতুন OTP পাঠান।',
      };
    }

    const expectedHash = await sha256Hex(
      `${phone.bdDigits}:${purpose}:${otp}:${otpPepper}`
    );

    if (!constantTimeEquals(String(row.code_hash), expectedHash)) {
      const nextAttempts = attempts + 1;
      await supabaseAdmin
        .from('phone_otps')
        .update({
          attempts: nextAttempts,
          ...(nextAttempts >= MAX_VERIFY_ATTEMPTS
            ? { consumed_at: new Date().toISOString() }
            : {}),
        })
        .eq('id', row.id);
      return {
        ok: false,
        status: 400,
        error: `ভুল OTP কোড! বাকি চেষ্টা: ${Math.max(0, MAX_VERIFY_ATTEMPTS - nextAttempts)} বার।`,
      };
    }

    // Consume atomically so the same OTP cannot be replayed
    const { data: consumed } = await supabaseAdmin
      .from('phone_otps')
      .update({ consumed_at: new Date().toISOString() })
      .eq('id', row.id)
      .is('consumed_at', null)
      .select('id')
      .maybeSingle();

    if (!consumed) {
      return {
        ok: false,
        status: 400,
        error: 'এই OTP কোডটি আগেই ব্যবহার করা হয়েছে।',
      };
    }

    return { ok: true };
  };

  // ------------------------------------------------------------------
  // 2. VERIFY SIGNUP OTP & CREATE CONFIRMED ACCOUNT
  // ------------------------------------------------------------------
  if (action === 'verify_signup') {
    const cleanName = String(body.name ?? '').trim().slice(0, 100);
    const phone = normalizeBdPhone(body.phone);
    const password = String(body.password ?? '');

    if (cleanName.length < 2) {
      return jsonResponse({ error: 'আপনার সঠিক নাম লিখুন।' }, 400, corsHeaders);
    }
    if (!phone) {
      return jsonResponse({ error: 'সঠিক মোবাইল নম্বর দিন।' }, 400, corsHeaders);
    }
    if (password.length < 6) {
      return jsonResponse(
        { error: 'পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।' },
        400,
        corsHeaders
      );
    }

    const check = await verifyOtp(phone, 'signup', body.otp);
    if (!check.ok) {
      return jsonResponse({ error: check.error }, check.status, corsHeaders);
    }

    const { data: created, error: createErr } = await supabaseAdmin.auth.admin.createUser({
      phone: phone.e164,
      password,
      phone_confirm: true,
      user_metadata: {
        name: cleanName,
        phone: phone.local,
      },
    });

    if (createErr) {
      const msg = String(createErr.message || '').toLowerCase();
      if (msg.includes('already') || msg.includes('registered') || msg.includes('exists')) {
        return jsonResponse(
          { error: 'এই মোবাইল নম্বর দিয়ে আগেই অ্যাকাউন্ট খোলা হয়েছে। লগইন করুন।' },
          409,
          corsHeaders
        );
      }
      return jsonResponse(
        { error: createErr.message || 'অ্যাকাউন্ট তৈরি করা যায়নি।' },
        400,
        corsHeaders
      );
    }

    if (created.user?.id) {
      await supabaseAdmin.from('profiles').upsert(
        {
          id: created.user.id,
          name: cleanName,
          phone: phone.local,
          role: 'customer',
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'id' }
      );
    }

    return jsonResponse({ ok: true, phone: phone.e164 }, 200, corsHeaders);
  }

  // ------------------------------------------------------------------
  // 3. VERIFY RESET OTP & SET NEW PASSWORD
  // ------------------------------------------------------------------
  if (action === 'verify_reset') {
    const phone = normalizeBdPhone(body.phone);
    const newPassword = String(body.newPassword ?? '');

    if (!phone) {
      return jsonResponse({ error: 'সঠিক মোবাইল নম্বর দিন।' }, 400, corsHeaders);
    }
    if (newPassword.length < 6) {
      return jsonResponse(
        { error: 'নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।' },
        400,
        corsHeaders
      );
    }

    const existingUser = await findUserByPhone(supabaseAdmin, phone);
    if (!existingUser) {
      return jsonResponse(
        { error: 'এই মোবাইল নম্বরে কোনো অ্যাকাউন্ট পাওয়া যায়নি।' },
        404,
        corsHeaders
      );
    }
    if (existingUser.role === 'admin') {
      return jsonResponse(
        { error: 'অ্যাডমিন পাসওয়ার্ড SMS OTP দিয়ে পরিবর্তন করা যাবে না।' },
        403,
        corsHeaders
      );
    }

    const check = await verifyOtp(phone, 'reset', body.otp);
    if (!check.ok) {
      return jsonResponse({ error: check.error }, check.status, corsHeaders);
    }

    const { error: updateErr } = await supabaseAdmin.auth.admin.updateUserById(
      existingUser.id,
      { password: newPassword }
    );

    if (updateErr) {
      return jsonResponse(
        { error: updateErr.message || 'পাসওয়ার্ড পরিবর্তন করা যায়নি।' },
        400,
        corsHeaders
      );
    }

    return jsonResponse({ ok: true, phone: phone.e164 }, 200, corsHeaders);
  }

  return jsonResponse({ error: 'অজানা অ্যাকশন।' }, 400, corsHeaders);
});
