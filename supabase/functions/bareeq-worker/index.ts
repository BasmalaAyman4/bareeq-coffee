import { createClient } from 'npm:@supabase/supabase-js@2.117.2';
import webpush from 'npm:web-push@3.6.7';
const db = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  { auth: { persistSession: false } },
);
async function checked(r: any) {
  if (r.error) throw r.error;
  return r.data;
}

async function sendPickup(subscription: any, payload: string) {
  const options = { TTL: 300, urgency: 'high' as const, timeout: 10000 };
  try {
    await webpush.sendNotification(subscription, payload, options);
  } catch (error: any) {
    // A 429 is a definite rejection. Don't retry ambiguous network failures.
    const header = error.headers?.['retry-after'];
    const retryAfter =
      header === undefined
        ? 1000
        : /^\d+$/.test(header)
          ? Number(header) * 1000
          : Date.parse(header) - Date.now();
    if (
      error.statusCode !== 429 ||
      !Number.isFinite(retryAfter) ||
      retryAfter > 5000
    )
      throw error;
    await new Promise((resolve) =>
      setTimeout(resolve, Math.max(1000, retryAfter)),
    );
    await webpush.sendNotification(subscription, payload, options);
  }
}
Deno.serve(async (req) => {
  try {
    const runtime = await checked(await db.rpc('bareeq_runtime'));
    if (
      req.method !== 'POST' ||
      req.headers.get('Authorization') !== 'Bearer ' + runtime.worker_secret
    )
      return Response.json({ error: 'FORBIDDEN' }, { status: 403 });
    const body = await req.json();
    if (body.mode !== undefined && body.mode !== 'notifications')
      return Response.json({ error: 'INVALID_MODE' }, { status: 400 });
    let deleted = 0,
      delivered = 0;
    const expired =
      body.mode === 'notifications'
        ? []
        : await checked(await db.rpc('bareeq_cleanup_candidates'));
    for (const receipt of expired) {
      const r = await db.storage.from('receipts').remove([receipt.path]);
      if (r.error) continue;
      if (receipt.order_id)
        await checked(
          await db
            .from('receipts')
            .update({ deleted_at: new Date().toISOString() })
            .eq('order_id', receipt.order_id),
        );
      deleted++;
    }
    if (body.mode !== 'notifications') {
      const cleanup = await db.rpc('bareeq_buzzer_cleanup');
      if (cleanup.error && cleanup.error.code !== 'PGRST202')
        console.error('Order tracking cleanup failed.');
    }
    if (runtime.vapid_public && runtime.vapid_private) {
      webpush.setVapidDetails(
        runtime.vapid_subject,
        runtime.vapid_public,
        runtime.vapid_private,
      );
      const buzzer = await db.rpc('bareeq_buzzer_claim_branded');
      if (buzzer.error && buzzer.error.code !== 'PGRST202')
        console.error('Order pickup notification claim failed.');
      await Promise.all(
        (buzzer.data ?? []).map(async (event: any) => {
          try {
            const arabic = event.language === 'ar';
            const message = arabic
              ? `طلب رقم #${event.order_number} مستنيك عند الكاونتر.`
              : `Order #${event.order_number} is waiting for you at the counter.`;
            const staticHost =
              event.website_url &&
              new URL(event.website_url).hostname.endsWith('.github.io');
            await sendPickup(
              event.subscription,
              JSON.stringify({
                title: arabic ? 'طلبك جاهز! ☕' : 'Your order is ready! ☕',
                body: [message, event.cafe_name].filter(Boolean).join('\n'),
                icon: event.logo_url,
                url: '/track-order/' + (staticHost ? '#' : '') + event.token,
                tag: 'pickup-' + event.token.slice(0, 16),
                tracking: true,
              }),
            );
            delivered++;
          } catch (error: any) {
            if ([404, 410].includes(error.statusCode)) {
              const removal = await db.rpc('bareeq_buzzer_forget_expired', {
                p_token: event.token,
                p_endpoint: event.subscription.endpoint,
              });
              if (removal.error)
                console.error('Expired pickup subscription cleanup failed.');
            } else
              console.error(
                'Order pickup notification could not be delivered.',
              );
          }
        }),
      );
      const events = await checked(await db.rpc('bareeq_claim_notifications'));
      for (const event of events) {
        const roles = await checked(
          await db
            .from('staff_roles')
            .select('user_id')
            .eq('role', event.audience)
            .eq('active', true)
            .eq('must_change_password', false),
        );
        const ids = roles.map((r: any) => r.user_id);
        const subscriptions = ids.length
          ? await checked(
              await db
                .from('push_subscriptions')
                .select('*')
                .in('user_id', ids),
            )
          : [];
        let failed = false;
        for (const s of subscriptions) {
          try {
            await webpush.sendNotification(
              s.subscription,
              JSON.stringify({
                title: 'Bareeq',
                body:
                  event.audience === 'founder'
                    ? 'An InstaPay payment needs verification.'
                    : 'A new online order is ready for the cashier.',
                url: `/${event.audience}?order=${event.order_id}`,
                tag: `bareeq-${event.id}`,
              }),
              { TTL: 3600, timeout: 10000 },
            );
          } catch (e) {
            if ([404, 410].includes(e.statusCode))
              await db.from('push_subscriptions').delete().eq('id', s.id);
            else failed = true;
          }
        }
        if (!failed) {
          await checked(
            await db
              .from('notification_outbox')
              .update({ delivered_at: new Date().toISOString() })
              .eq('id', event.id),
          );
          delivered++;
        }
      }
    }
    return Response.json({ deleted, delivered });
  } catch {
    return Response.json({ error: 'WORKER_FAILED' }, { status: 500 });
  }
});
