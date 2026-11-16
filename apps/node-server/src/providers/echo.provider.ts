import { Injectable } from '@nestjs/common';
import type { CapabilityProvider, ProviderInvocation, ProviderResult } from './provider.js';

/**
 * Reference provider used by the happy path and most contract fixtures.
 * It deliberately echoes only metadata plus the input so tests can assert
 * that the request crossed the authorization boundary intact.
 */
@Injectable()
export class EchoProvider implements CapabilityProvider {
  readonly id = 'echo';

  async invoke(request: ProviderInvocation): Promise<ProviderResult> {
    return {
      output: {
        echo: request.input,
        subject: request.subject,
        capability: `${request.capabilityId}@${request.capabilityVersion}`,
        scopes: [...request.scopes],
      },
      summary: { provider: this.id, capability: request.capabilityId },
    };
  }
}
