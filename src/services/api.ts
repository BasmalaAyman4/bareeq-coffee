import { config, supabase } from '@/lib/supabase';
const orderInventoryMessages: Record<string, string> = {
  RECIPE_MISSING:
    'An ordered product has no configured recipe. Ask the founder to configure its stock tracking.',
  MODIFIER_RECIPE_MISSING: 'An ordered modifier has no configured recipe.',
  INSUFFICIENT_STOCK:
    'Insufficient ingredient stock. No order or stock changes were saved.',
  INVALID_INGREDIENT: 'A recipe ingredient is inactive or unavailable.',
  RECIPE_INCOMPLETE: 'An ordered product has an incomplete recipe.',
  INVALID_REPLACEMENT: 'An ingredient replacement in the recipe is invalid.',
  ONLINE_CHECKOUT_PAUSED:
    'Online ordering is temporarily unavailable. Please visit our branch.',
};
export async function api<T = any>(
  action: string,
  body: Record<string, unknown> = {},
): Promise<T> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const response = await fetch(config.url + '/functions/v1/bareeq-api', {
    method: 'POST',
    signal: AbortSignal.timeout(20000),
    headers: {
      'Content-Type': 'application/json',
      apikey: config.key,
      ...(session ? { Authorization: 'Bearer ' + session.access_token } : {}),
    },
    body: JSON.stringify({ action, ...body }),
  });
  const result = await response.json().catch((error) => {
    if (response.ok) throw error;
    throw Object.assign(new Error('Unable to reach Bareeq. Please retry.'), {
      status: response.status,
    });
  });
  if (!response.ok)
    throw Object.assign(
      new Error(
        result.error === 'INVALID_PHONE'
          ? 'Enter a valid Egyptian mobile number, such as 01012345678.'
          : (orderInventoryMessages[result.error] ??
              result.error ??
              'Unable to reach Bareeq. Please retry.'),
      ),
      {
        status: response.status,
        code: result.error,
        shortages: result.shortages,
      },
    );
  return result;
}
