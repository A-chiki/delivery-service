const { NodeSDK } = require('@opentelemetry/sdk-node');
const { getNodeAutoInstrumentations } = require('@opentelemetry/auto-instrumentations-node');
const { OTLPTraceExporter } = require('@opentelemetry/exporter-trace-otlp-http');

// Note: matches the identical pattern copy-pasted across user-service,
// payment-service, notification-service, and api-gateway in the main repo.
// If this ever gets extracted into a shared package, this file is the
// one to deduplicate first.
const sdk = new NodeSDK({
  serviceName: 'delivery-service',
  traceExporter: new OTLPTraceExporter({
    url: process.env.OTEL_EXPORTER_OTLP_ENDPOINT
      ? `${process.env.OTEL_EXPORTER_OTLP_ENDPOINT}/v1/traces`
      : 'http://localhost:4318/v1/traces',
  }),
  instrumentations: [getNodeAutoInstrumentations()],
});

try {
  sdk.start();
} catch (err) {
  console.error('OpenTelemetry init failed (non-fatal):', err.message);
}

process.on('SIGTERM', () => sdk.shutdown().finally(() => process.exit(0)));

module.exports = sdk;
