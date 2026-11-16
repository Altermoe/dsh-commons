import { Injectable } from '@nestjs/common';
import { EchoProvider } from './echo.provider.js';
import { SleepProvider } from './sleep.provider.js';
import type { CapabilityProvider } from './provider.js';

/**
 * Local provider lookup. A capability manifest references a provider id; the
 * gateway refuses to route when the id is not registered on this node.
 */
@Injectable()
export class ProviderRegistry {
  private readonly providers = new Map<string, CapabilityProvider>();

  constructor(echo: EchoProvider, sleep: SleepProvider) {
    for (const provider of [echo, sleep]) this.register(provider);
  }

  register(provider: CapabilityProvider): void {
    if (this.providers.has(provider.id)) {
      throw new Error(`provider ${provider.id} is already registered`);
    }
    this.providers.set(provider.id, provider);
  }

  get(id: string): CapabilityProvider | undefined {
    return this.providers.get(id);
  }

  has(id: string): boolean {
    return this.providers.has(id);
  }

  ids(): string[] {
    return [...this.providers.keys()].sort();
  }
}
