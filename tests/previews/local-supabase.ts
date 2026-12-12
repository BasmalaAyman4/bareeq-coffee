// Preview-only adapter. Never imported by the production application.
export const supabase = {
  rpc: async (name: string, args: Record<string, unknown> = {}) => {
    try {
      const response = await fetch('/rpc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, args }),
      });
      return await response.json();
    } catch (error) {
      return {
        data: null,
        error: {
          message:
            error instanceof Error ? error.message : 'Network unavailable',
        },
      };
    }
  },
};
