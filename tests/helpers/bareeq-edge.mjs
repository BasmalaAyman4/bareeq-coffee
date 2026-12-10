import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as validation from '../../supabase/functions/bareeq-api/validation.mjs';

export function localBareeqEdge(serviceRpc, user) {
  let handler;
  const bearer =
    'test.' +
    Buffer.from(JSON.stringify({ session_id: user })).toString('base64url') +
    '.test';
  const server = {
    auth: { getUser: async () => ({ data: { user: { id: user } } }) },
    async rpc(name, args) {
      try {
        return {
          data: await serviceRpc(
            name,
            Object.values(args).map((arg) =>
              arg !== null && typeof arg === 'object'
                ? JSON.stringify(arg)
                : arg,
            ),
          ),
        };
      } catch (error) {
        return { error };
      }
    },
  };
  const source = fs
    .readFileSync('supabase/functions/bareeq-api/index.ts', 'utf8')
    .replace(/^import [\s\S]*?;\r?\n/gm, '');
  vm.runInNewContext(ts.transpile(source, { target: ts.ScriptTarget.ES2022 }), {
    ...validation,
    createClient: () => server,
    Deno: {
      env: { get: () => undefined },
      serve: (fn) => {
        handler = fn;
      },
    },
    EdgeRuntime: { waitUntil() {} },
    Response,
    AbortSignal,
    TextEncoder,
    TextDecoder,
    crypto,
    atob,
    URL,
    fetch: async () => new Response(),
    console,
  });
  return async (action, body, authenticated = true) => {
    const response = await handler(
      new Request('https://test.invalid', {
        method: 'POST',
        headers: authenticated ? { Authorization: 'Bearer ' + bearer } : {},
        body: JSON.stringify({ action, ...body }),
      }),
    );
    const result = await response.json();
    if (!response.ok) throw new Error(result.error);
    return result;
  };
}
