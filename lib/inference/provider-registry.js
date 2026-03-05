/**
 * ProviderRegistry — register, retrieve, and list inference provider adapters.
 * Reusable: no application-specific coupling.
 */

const providers = new Map();

export const ProviderRegistry = {
  register(provider) {
    if (!provider?.id) throw new Error('Provider must have an id');
    providers.set(provider.id, provider);
  },

  get(id) {
    return providers.get(id) ?? null;
  },

  all() {
    return [...providers.values()];
  },

  ids() {
    return [...providers.keys()];
  },

  /** Returns only providers where isCloud === false */
  local() {
    return this.all().filter(p => !p.isCloud);
  },

  /** Returns only providers where isCloud === true */
  cloud() {
    return this.all().filter(p => p.isCloud);
  }
};
