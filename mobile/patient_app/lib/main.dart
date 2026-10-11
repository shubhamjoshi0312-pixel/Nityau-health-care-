import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'app.dart';
import 'core/config/env_config.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  EnvConfig.initialize(Environment.dev);

  runApp(
    const ProviderScope(
      child: PatientApp(),
    ),
  );
}
