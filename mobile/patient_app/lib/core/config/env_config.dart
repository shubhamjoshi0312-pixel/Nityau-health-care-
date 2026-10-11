enum Environment { dev, staging, prod }

class EnvConfig {
  final Environment environment;
  final String apiBaseUrl;
  final int connectTimeoutMs;
  final int receiveTimeoutMs;

  const EnvConfig({
    required this.environment,
    required this.apiBaseUrl,
    this.connectTimeoutMs = 15000,
    this.receiveTimeoutMs = 15000,
  });

  static EnvConfig dev = const EnvConfig(
    environment: Environment.dev,
    // Android Emulator host loopback: 10.0.2.2, Web/iOS: localhost:4000
    apiBaseUrl: String.fromEnvironment(
      'API_BASE_URL',
      defaultValue: 'http://10.0.2.2:4000/api/v1',
    ),
  );

  static EnvConfig staging = const EnvConfig(
    environment: Environment.staging,
    apiBaseUrl: 'https://staging-api.nityaayu.health/api/v1',
  );

  static EnvConfig prod = const EnvConfig(
    environment: Environment.prod,
    apiBaseUrl: 'https://api.nityaayu.health/api/v1',
  );

  static EnvConfig current = dev;

  static void initialize(Environment env) {
    switch (env) {
      case Environment.dev:
        current = dev;
        break;
      case Environment.staging:
        current = staging;
        break;
      case Environment.prod:
        current = prod;
        break;
    }
  }
}
