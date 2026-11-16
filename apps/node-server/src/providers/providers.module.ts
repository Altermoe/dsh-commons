import { Module } from '@nestjs/common';
import { EchoProvider } from './echo.provider.js';
import { ProviderRegistry } from './provider.registry.js';
import { SleepProvider } from './sleep.provider.js';

@Module({
  providers: [EchoProvider, SleepProvider, ProviderRegistry],
  exports: [ProviderRegistry],
})
export class ProvidersModule {}
