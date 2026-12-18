import { createClient } from 'npm:@supabase/supabase-js@2.117.2';
import { Image } from 'https://deno.land/x/imagescript@1.3.0/mod.ts';
import {
  checkout,
  object,
  text,
  uuid,
  token,
  receiptType,
} from './validation.mjs';

const db = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  { auth: { persistSession: false } },
);
const hash = async (s: string) =>
  [
    ...new Uint8Array(
      await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)),
    ),
  ]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
async function rpc(name: string, args: Record<string, unknown>) {
  const { data, error } = await db.rpc(name, args);
  if (error) {
    const failure = new Error(error.message);
    if (
      error.message === 'INSUFFICIENT_STOCK' &&
      (name === 'bareeq_create' || name === 'bareeq_transition')
    ) {
      try {
        const shortages = JSON.parse(error.details ?? '[]');
        if (Array.isArray(shortages)) Object.assign(failure, { shortages });
      } catch {
        /* Keep the stock error if no structured details are available. */
      }
    }
    throw failure;
  }
  return data;
}
function dispatchNotifications() {
  // The committed outbox remains the source of truth if this wake-up fails.
  EdgeRuntime.waitUntil(
    (async () => {
      try {
        const runtime = await rpc('bareeq_runtime', {});
        const response = await fetch(
          Deno.env.get('SUPABASE_URL') + '/functions/v1/bareeq-worker',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: 'Bearer ' + runtime.worker_secret,
            },
            body: JSON.stringify({ mode: 'notifications' }),
            signal: AbortSignal.timeout(20000),
          },
        );
        if (!response.ok) throw new Error('DISPATCH_FAILED');
        await response.body?.cancel();
      } catch {
        console.error('Notification wake-up failed; scheduled retry retained.');
      }
    })(),
  );
}
async function staff(req: Request, founder = false, allowReset = false) {
  const bearer =
    req.headers.get('Authorization')?.replace(/^Bearer /, '') ?? '';
  const { data, error } = await db.auth.getUser(bearer);
  if (error || !data.user) throw new Error('UNAUTHENTICATED');
  let session;
  try {
    session = JSON.parse(
      atob(bearer.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')),
    ).session_id;
  } catch {
    throw new Error('UNAUTHENTICATED');
  }
  const identity = await rpc('bareeq_identity', {
    p_user: data.user.id,
    p_session: uuid(session),
  });
  const role = identity?.role;
  if (!['founder', 'cashier'].includes(role) || (founder && role !== 'founder'))
    throw new Error('FORBIDDEN');
  if (identity.changeRequired && !allowReset)
    throw new Error('PASSWORD_CHANGE_REQUIRED');
  return {
    user: data.user.id,
    session,
    role,
    changeRequired: identity.changeRequired,
  };
}
function validatePush(s: any) {
  object(s, ['endpoint', 'expirationTime', 'keys'], ['endpoint', 'keys']);
  const url = new URL(text(s.endpoint, 2048, 12));
  if (
    url.protocol !== 'https:' ||
    url.port ||
    url.username ||
    url.password ||
    ![
      'fcm.googleapis.com',
      'updates.push.services.mozilla.com',
      'web.push.apple.com',
    ].some((host) => url.hostname === host || url.hostname.endsWith('.' + host))
  )
    throw new Error('INVALID_PUSH_ENDPOINT');
  object(s.keys, ['auth', 'p256dh'], ['auth', 'p256dh']);
  text(s.keys.auth, 100, 16);
  text(s.keys.p256dh, 200, 50);
  return s;
}
async function readOrder(id: string, secret: string) {
  const order = await rpc('bareeq_order', {
    p_id: uuid(id),
    p_token_hash: await hash(token(secret)),
  });
  if (!order) throw new Error('NOT_FOUND');
  return order;
}
async function safeImage(req: Request) {
  if (Number(req.headers.get('content-length')) > 2097152)
    throw new Error('INVALID_FILE_SIZE');
  const reader = req.body!.getReader();
  let size = 0;
  const chunks: Uint8Array[] = [];
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > 2097152) {
      await reader.cancel();
      throw new Error('INVALID_FILE_SIZE');
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  receiptType(bytes, req.headers.get('content-type'));
  const image = await Image.decode(bytes);
  if (image.width * image.height > 16000000) throw new Error('IMAGE_TOO_LARGE');
  if (image.width > 1600 || image.height > 1600)
    image.resize(
      Math.round(
        image.width * Math.min(1600 / image.width, 1600 / image.height),
      ),
      Math.round(
        image.height * Math.min(1600 / image.width, 1600 / image.height),
      ),
    );
  return image;
}
Deno.serve(async (req) => {
  const origin = req.headers.get('Origin') ?? '';
  const origins = (
    Deno.env.get('ALLOWED_ORIGINS') ??
    'https://basmalaayman4.github.io,http://127.0.0.1:5173,http://localhost:5173,http://127.0.0.1:5174,http://127.0.0.1:5175,http://127.0.0.1:5176'
  )
    .split(',')
    .filter(Boolean);
  const headers = {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': origins.length
      ? origins.includes(origin)
        ? origin
        : 'null'
      : '*',
    'Access-Control-Allow-Headers':
      'authorization, apikey, content-type, x-client-info, x-order-id, x-order-token, x-bareeq-upload',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
  if (req.method === 'OPTIONS') return new Response(null, { headers });
  try {
    if (req.method !== 'POST')
      return new Response('{}', { status: 405, headers });
    if (origins.length && origin && !origins.includes(origin))
      throw new Error('FORBIDDEN');
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0] ?? 'unknown';
    const limit = async (key: string, count: number) => {
      if (
        !(await rpc('bareeq_rate', { p_key: await hash(key), p_limit: count }))
      )
        throw new Error('RATE_LIMITED');
    };
    if (req.headers.get('content-type')?.startsWith('image/')) {
      await limit(ip, 120);
      if (req.headers.get('x-bareeq-upload') === 'menu-image') {
        const actor = await staff(req, true);
        const image = await safeImage(req);
        const path = `${actor.user}/${crypto.randomUUID()}.jpg`;
        const { error } = await db.storage
          .from('menu-images')
          .upload(path, await image.encodeJPEG(84), {
            contentType: 'image/jpeg',
            upsert: false,
          });
        if (error) throw new Error('UPLOAD_FAILED');
        const { data } = db.storage.from('menu-images').getPublicUrl(path);
        return Response.json({ url: data.publicUrl }, { headers });
      }
      throw new Error('PREPAYMENT_RETIRED');
    }
    const bodyReader = req.body!.getReader();
    let bodySize = 0;
    const bodyChunks: Uint8Array[] = [];
    while (true) {
      const { done, value } = await bodyReader.read();
      if (done) break;
      bodySize += value.length;
      if (bodySize > 32768) {
        await bodyReader.cancel();
        throw new Error('INVALID_BODY');
      }
      bodyChunks.push(value);
    }
    const bodyBytes = new Uint8Array(bodySize);
    let bodyOffset = 0;
    for (const chunk of bodyChunks) {
      bodyBytes.set(chunk, bodyOffset);
      bodyOffset += chunk.length;
    }
    const raw = new TextDecoder().decode(bodyBytes);
    const body = JSON.parse(raw);
    if (body.action === 'buzzer_track') await limit('buzzer:ip:' + ip, 1200);
    else await limit(ip, 120);
    let result;
    switch (body.action) {
      case 'buzzer_track':
      case 'buzzer_subscribe': {
        const subscribe = body.action === 'buzzer_subscribe';
        object(
          body,
          ['action', 'token', 'subscription', 'language'],
          subscribe ? ['token', 'subscription', 'language'] : ['token'],
        );
        if (
          typeof body.token !== 'string' ||
          !/^[a-f0-9]{64}$/.test(body.token)
        )
          throw new Error('NOT_FOUND');
        await limit(
          'buzzer:' + body.action + ':' + body.token,
          subscribe ? 12 : 45,
        );
        if (subscribe && !['ar', 'en'].includes(body.language))
          throw new Error('INVALID_LANGUAGE');
        result = await rpc('bareeq_buzzer_public', {
          p_token: body.token,
          p_subscription: subscribe ? validatePush(body.subscription) : null,
          p_language: subscribe ? body.language : 'en',
        });
        if (!result) throw new Error('NOT_FOUND');
        if (!subscribe && result.push && result.status === 'preparing') {
          const runtime = await rpc('bareeq_runtime', {}).catch(() => null);
          result.publicKey = runtime?.vapid_private ? runtime.vapid_public : '';
        }
        break;
      }
      case 'buzzer_track_number': {
        object(body, ['action', 'number'], ['number']);
        const rawNumber = String(body.number).trim();
        if (!/^[0-9]{1,12}$/.test(rawNumber)) throw new Error('NOT_FOUND');
        const orderNumber = Number(rawNumber);
        if (!Number.isSafeInteger(orderNumber) || orderNumber <= 0)
          throw new Error('NOT_FOUND');
        await limit('buzzer:number:' + ip, 30);
        result = await rpc('bareeq_buzzer_public_by_number', {
          p_number: orderNumber,
        });
        if (!result) throw new Error('NOT_FOUND');
        break;
      }
      case 'buzzer_receipt':
      case 'buzzer_details':
      case 'buzzer_transition': {
        const transition = body.action === 'buzzer_transition';
        object(
          body,
          ['action', 'order_id', 'next'],
          transition ? ['order_id', 'next'] : ['order_id'],
        );
        const actor = await staff(req);
        if (transition && !['ready', 'collected'].includes(body.next))
          throw new Error('INVALID_TRANSITION');
        result = await rpc('bareeq_buzzer_staff', {
          p_order: uuid(body.order_id),
          p_user: actor.user,
          p_session: actor.session,
          p_next: transition
            ? body.next
            : body.action === 'buzzer_details'
              ? 'details'
              : null,
        });
        if (transition && result.changed && body.next === 'ready')
          dispatchNotifications();
        break;
      }
      case 'buzzer_queue': {
        object(body, ['action']);
        const actor = await staff(req);
        result = await rpc('bareeq_buzzer_queue', {
          p_user: actor.user,
          p_session: actor.session,
        });
        break;
      }
      case 'buzzer_settings': {
        object(
          body,
          ['action', 'organization_id', 'settings'],
          ['organization_id'],
        );
        const actor = await staff(req, true);
        result = await rpc('bareeq_buzzer_settings', {
          p_user: actor.user,
          p_session: actor.session,
          p_org: uuid(body.organization_id),
          p_settings: body.settings ?? null,
        });
        break;
      }
      case 'push_config': {
        object(body, ['action']);
        await staff(req);
        const runtime = await rpc('bareeq_runtime', {});
        result = { publicKey: runtime.vapid_public ?? '' };
        break;
      }
      case 'offline_bind':
      case 'offline_initialize':
      case 'offline_workspace':
      case 'offline_sync': {
        const automatic =
          Deno.env.get('BAREEQ_OFFLINE_AUTOMATIC') === 'enabled';
        if (
          !automatic &&
          Deno.env.get('BAREEQ_OFFLINE_TEST_GATEWAY') !== 'enabled'
        )
          throw new Error('FORBIDDEN');
        const binding = body.action === 'offline_bind';
        const synchronizing = body.action === 'offline_sync';
        const initializing = body.action === 'offline_initialize';
        if (initializing && !automatic) throw new Error('FORBIDDEN');
        const fields = [
          'installation_id',
          'device_secret',
          ...(initializing ? ['organization_id', 'branch_id'] : ['lease_id']),
        ];
        if (synchronizing)
          fields.push(
            'transaction_id',
            'selections',
            'collected_minor',
            'occurred_at',
          );
        object(body, ['action', ...fields], fields);
        const actor = await staff(req, binding);
        if (!binding && actor.role !== 'cashier') throw new Error('FORBIDDEN');
        const secret = text(body.device_secret, 64, 64);
        if (!/^[0-9a-f]{64}$/.test(secret))
          throw new Error('INVALID_DEVICE_CREDENTIAL');
        const restrictedLease = Deno.env.get('BAREEQ_OFFLINE_TEST_LEASE_ID');
        const restrictedInstallation = Deno.env.get(
          'BAREEQ_OFFLINE_TEST_INSTALLATION_ID',
        );
        const restrictedCashier = Deno.env.get(
          'BAREEQ_OFFLINE_TEST_CASHIER_ID',
        );
        if (
          !automatic &&
          (!restrictedLease ||
            !restrictedInstallation ||
            !restrictedCashier ||
            body.lease_id !== restrictedLease ||
            body.installation_id !== restrictedInstallation ||
            (!binding && actor.user !== restrictedCashier))
        )
          throw new Error('FORBIDDEN');
        const args = {
          ...(initializing ? {} : { p_lease: uuid(body.lease_id) }),
          p_installation: uuid(body.installation_id),
          p_hash: await hash(secret),
          p_user: actor.user,
          p_session: actor.session,
        };
        if (binding) {
          await rpc('bareeq_offline_bind', args);
          result = { bound: true };
        } else if (!synchronizing) {
          const signingKey = Deno.env.get('BAREEQ_OFFLINE_SIGNING_JWK');
          if (!signingKey) throw new Error('OFFLINE_SIGNING_UNAVAILABLE');
          const key = await crypto.subtle.importKey(
            'jwk',
            JSON.parse(signingKey),
            { name: 'ECDSA', namedCurve: 'P-256' },
            false,
            ['sign'],
          );
          const workspace = initializing
            ? await rpc('bareeq_offline_initialize', {
                ...args,
                p_org: uuid(body.organization_id),
                p_branch: uuid(body.branch_id),
              })
            : await rpc('bareeq_offline_workspace', args);
          const payload = JSON.stringify(workspace);
          const signature = new Uint8Array(
            await crypto.subtle.sign(
              { name: 'ECDSA', hash: 'SHA-256' },
              key,
              new TextEncoder().encode(payload),
            ),
          );
          result = {
            payload,
            signature: btoa(String.fromCharCode(...signature)),
          };
        } else {
          if (
            !Array.isArray(body.selections) ||
            body.selections.length < 1 ||
            body.selections.length > 50 ||
            typeof body.collected_minor !== 'number' ||
            !Number.isSafeInteger(body.collected_minor) ||
            body.collected_minor < 0
          )
            throw new Error('INVALID_OFFLINE_CART');
          const selections = body.selections.map((option: any) => {
            object(
              option,
              ['option_id', 'quantity'],
              ['option_id', 'quantity'],
            );
            if (
              !Number.isInteger(option.quantity) ||
              option.quantity < 1 ||
              option.quantity > 99
            )
              throw new Error('INVALID_OFFLINE_CART');
            return {
              option_id: uuid(option.option_id),
              quantity: option.quantity,
            };
          });
          const occurred = text(body.occurred_at, 24, 24);
          if (
            !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(occurred) ||
            !Number.isFinite(Date.parse(occurred))
          )
            throw new Error('INVALID_OFFLINE_TIMESTAMP');
          result = await rpc('bareeq_offline_sync', {
            ...args,
            p_transaction: uuid(body.transaction_id),
            p_selections: selections,
            p_collected: body.collected_minor,
            p_occurred: occurred,
          });
        }
        break;
      }
      case 'checkout_methods': {
        object(
          body,
          ['action', 'branch_id', 'fulfillment'],
          ['branch_id', 'fulfillment'],
        );
        const fulfillment = text(body.fulfillment, 20, 1);
        if (!['takeaway', 'dine_in', 'delivery'].includes(fulfillment))
          throw new Error('INVALID_FULFILLMENT');
        result = await rpc('bareeq_checkout_methods', {
          p_branch: uuid(body.branch_id),
          p_fulfillment: fulfillment,
        });
        break;
      }
      case 'quote': {
        object(body, ['action', 'order'], ['order']);
        const p = checkout(body.order);
        if (p.source === 'cashier') await staff(req);
        result = await rpc('bareeq_quote', { p });
        break;
      }
      case 'create': {
        object(
          body,
          ['action', 'order', 'key', 'token'],
          ['order', 'key', 'token'],
        );
        const p = checkout(body.order);
        const actor = p.source === 'cashier' ? await staff(req) : null;
        result = await rpc('bareeq_create', {
          p,
          p_key: uuid(body.key),
          p_token_hash: await hash(token(body.token)),
          p_user: actor?.user ?? null,
          p_session: actor?.session ?? null,
        });
        if (actor && result.id) {
          // The order has committed. Receipt failure must never look like a
          // failed payment or encourage another checkout.
          result.tracking = await rpc('bareeq_buzzer_staff', {
            p_order: result.id,
            p_user: actor.user,
            p_session: actor.session,
            p_next: 'checkout_receipt',
          }).catch(() => ({ state: 'unavailable' }));
        }
        if (p.source === 'web' && result.status === 'new')
          dispatchNotifications();
        break;
      }
      case 'order':
        object(body, ['action', 'id', 'token'], ['id', 'token']);
        result = await readOrder(body.id, body.token);
        break;
      case 'login': {
        object(body, ['action', 'code', 'password'], ['code', 'password']);
        if (
          !(await rpc('bareeq_rate', {
            p_key: await hash(ip + 'login'),
            p_limit: 8,
          }))
        )
          throw new Error('RATE_LIMITED');
        const code = text(body.code, 12, 2);
        if (!/^[0-9]{2,12}$/.test(code)) throw new Error('INVALID_CREDENTIALS');
        const email = await rpc('bareeq_staff_login_email', { p_code: code });
        if (!email) throw new Error('INVALID_CREDENTIALS');
        const authClient = createClient(
          Deno.env.get('SUPABASE_URL')!,
          Deno.env.get('SUPABASE_ANON_KEY')!,
          { auth: { persistSession: false, autoRefreshToken: false } },
        );
        const signed = await authClient.auth.signInWithPassword({
          email,
          password: text(body.password, 128, 1),
        });
        if (signed.error || !signed.data.session)
          throw new Error('INVALID_CREDENTIALS');
        result = {
          access_token: signed.data.session.access_token,
          refresh_token: signed.data.session.refresh_token,
        };
        break;
      }
      case 'me': {
        object(body, ['action']);
        result = await staff(req, false, true);
        break;
      }
      case 'password': {
        object(body, ['action', 'password', 'target'], ['password']);
        const a = await staff(req, false, true);
        if (a.role === 'cashier') throw new Error('FORBIDDEN');
        const password = text(body.password, 128, 8);
        if (password === '12345678')
          throw new Error('CHOOSE_STRONGER_PASSWORD');
        let user = a.user;
        if (body.target === 'cashier') {
          if (a.role !== 'founder' || a.changeRequired)
            throw new Error('FORBIDDEN');
          const found = await db
            .from('staff_roles')
            .select('user_id')
            .eq('user_code', '00')
            .single();
          if (found.error) throw found.error;
          user = found.data.user_id;
        } else if (body.target && body.target !== 'self')
          throw new Error('INVALID_TARGET');
        const updated = await db.auth.admin.updateUserById(user, { password });
        if (updated.error) throw updated.error;
        await rpc('bareeq_password_done', { p_user: user, p_reset: false });
        result = { ok: true };
        break;
      }
      case 'employee_create': {
        object(
          body,
          [
            'action',
            'organization_id',
            'code',
            'full_name',
            'phone',
            'contact_email',
            'password',
            'all_branches',
            'branch_ids',
          ],
          [
            'organization_id',
            'code',
            'full_name',
            'password',
            'all_branches',
            'branch_ids',
          ],
        );
        const a = await staff(req, true);
        if (
          typeof body.all_branches !== 'boolean' ||
          !Array.isArray(body.branch_ids) ||
          body.branch_ids.length > 100
        )
          throw new Error('INVALID_BRANCH_ASSIGNMENT');
        const password = text(body.password, 128, 12);
        const args = {
          p_org: uuid(body.organization_id),
          p_actor: a.user,
          p_session: a.session,
          p_code: text(body.code, 12, 2),
          p_name: text(body.full_name, 120, 1),
          p_phone: text(body.phone ?? '', 50, 0),
          p_email: text(body.contact_email ?? '', 254, 0),
          p_all: body.all_branches,
          p_branches: body.all_branches ? [] : body.branch_ids.map(uuid),
        };
        await rpc('bareeq_employee_validate', args);
        const created = await db.auth.admin.createUser({
          email: `${crypto.randomUUID()}@staff.bareeq.invalid`,
          password,
          email_confirm: true,
        });
        if (created.error || !created.data.user)
          throw new Error('EMPLOYEE_CREATE_FAILED');
        const user = created.data.user.id;
        try {
          await rpc('bareeq_employee_provision', { ...args, p_user: user });
        } catch (error) {
          // A failed/ambiguous response must not delete a committed employee.
          const linked = await db
            .from('staff_roles')
            .select('user_id')
            .eq('user_id', user)
            .maybeSingle();
          if (linked.error) throw new Error('EMPLOYEE_CREATION_UNCERTAIN');
          if (!linked.data) {
            await db.auth.admin.deleteUser(user);
            throw error;
          }
        }
        result = { user_id: user };
        break;
      }
      case 'employee_reset': {
        object(
          body,
          ['action', 'organization_id', 'user_id', 'password'],
          ['organization_id', 'user_id', 'password'],
        );
        const a = await staff(req, true),
          user = uuid(body.user_id),
          password = text(body.password, 128, 12);
        await rpc('bareeq_employee_reset_authorize', {
          p_org: uuid(body.organization_id),
          p_actor: a.user,
          p_session: a.session,
          p_user: user,
        });
        const updated = await db.auth.admin.updateUserById(user, { password });
        if (updated.error) throw new Error('EMPLOYEE_RESET_FAILED');
        await rpc('bareeq_password_done', { p_user: user, p_reset: false });
        result = { ok: true };
        break;
      }
      case 'transition': {
        object(body, ['action', 'id', 'next', 'reason'], ['id', 'next']);
        const a = await staff(req);
        result = await rpc('bareeq_transition', {
          p_id: uuid(body.id),
          p_next: text(body.next, 40, 1),
          p_reason: text(body.reason ?? '', 500),
          p_user: a.user,
          p_session: a.session,
        });
        if (body.next === 'new') dispatchNotifications();
        break;
      }
      case 'collect_payment': {
        object(body, ['action', 'id', 'reference'], ['id']);
        const a = await staff(req);
        result = await rpc('bareeq_collect_payment', {
          p_id: uuid(body.id),
          p_reference: text(body.reference ?? '', 120, 0),
          p_user: a.user,
          p_session: a.session,
        });
        break;
      }
      case 'receipt': {
        object(body, ['action', 'id'], ['id']);
        await staff(req, true);
        const { data, error } = await db
          .from('receipts')
          .select('*')
          .eq('order_id', uuid(body.id))
          .maybeSingle();
        if (error) throw error;
        if (!data || data.deleted_at) {
          result = { deleted: true };
          break;
        }
        const signed = await db.storage
          .from('receipts')
          .createSignedUrl(data.path, 60);
        if (signed.error) throw signed.error;
        result = { url: signed.data.signedUrl };
        break;
      }
      case 'report': {
        object(body, ['action', 'day', 'branch_id'], ['day', 'branch_id']);
        const a = await staff(req, true);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(body.day))
          throw new Error('INVALID_DATE');
        result = await rpc('bareeq_report', {
          p_day: body.day,
          p_branch: uuid(body.branch_id),
          p_user: a.user,
          p_session: a.session,
        });
        break;
      }
      case 'menu_delete': {
        object(body, ['action', 'id'], ['id']);
        const actor = await staff(req, true);
        await rpc('bareeq_delete_product', {
          p_id: text(body.id, 100, 1),
          p_user: actor.user,
          p_session: actor.session,
        });
        result = { ok: true };
        break;
      }
      case 'menu_save': {
        object(body, ['action', 'entity', 'record'], ['entity', 'record']);
        const a = await staff(req, true);
        result = await rpc('bareeq_menu_save', {
          p_entity: body.entity,
          p_record: body.record,
          p_user: a.user,
          p_session: a.session,
        });
        break;
      }
      case 'subscribe': {
        object(body, ['action', 'subscription'], ['subscription']);
        const a = await staff(req);
        const s = validatePush(body.subscription);
        const { error } = await db
          .from('push_subscriptions')
          .upsert(
            { user_id: a.user, endpoint: s.endpoint, subscription: s },
            { onConflict: 'endpoint' },
          );
        if (error) throw error;
        result = { ok: true };
        break;
      }
      default:
        throw new Error('UNKNOWN_ACTION');
    }
    return Response.json(result, { headers });
  } catch (e) {
    const message = e instanceof Error ? e.message : 'REQUEST_FAILED';
    const safe = /^[A-Z_]+$/.test(message) ? message : 'REQUEST_FAILED';
    return Response.json(
      {
        error: safe,
        ...(safe === 'INSUFFICIENT_STOCK' &&
        e instanceof Error &&
        'shortages' in e
          ? { shortages: e.shortages }
          : {}),
      },
      {
        status:
          safe === 'UNAUTHENTICATED'
            ? 401
            : safe === 'FORBIDDEN'
              ? 403
              : safe === 'NOT_FOUND'
                ? 404
                : safe === 'RATE_LIMITED'
                  ? 429
                  : 400,
        headers,
      },
    );
  }
});
