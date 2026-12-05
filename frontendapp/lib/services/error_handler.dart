import 'dart:async';
import 'package:flutter/foundation.dart';
import 'package:sentry_flutter/sentry_flutter.dart';

class ErrorHandler {
  /// Configured at build time:
  ///   --dart-define=SENTRY_DSN=https://... --dart-define=SENTRY_TRACES_SAMPLE_RATE=0.1
  ///
  /// An empty DSN disables reporting; Sentry still installs its error handlers.
  static const String _dsn = String.fromEnvironment(
    'SENTRY_DSN',
    defaultValue: '',
  );

  // 1.0 tracing exhausts the Sentry quota almost immediately; sample instead.
  static const String _tracesSampleRate = String.fromEnvironment(
    'SENTRY_TRACES_SAMPLE_RATE',
    defaultValue: '0.1',
  );

  /// Initializes Sentry and runs the app inside its zone.
  ///
  /// [appRunner] must start the application. Sentry only captures asynchronous
  /// errors raised inside this zone, so starting the app outside it (as the
  /// previous empty `appRunner` did) silently loses crash reports.
  static Future<void> initialize(FutureOr<void> Function() appRunner) async {
    await SentryFlutter.init(
      (options) {
        options.dsn = _dsn;
        options.tracesSampleRate =
            double.tryParse(_tracesSampleRate) ?? 0.1;
        options.environment = kReleaseMode ? 'production' : 'development';
        options.debug = kDebugMode;
      },
      appRunner: () async {
        await appRunner();
      },
    );

    FlutterError.onError = (details) {
      FlutterError.presentError(details);
      if (kReleaseMode) {
        Sentry.captureException(
          details.exception,
          stackTrace: details.stack,
        );
      }
    };

    PlatformDispatcher.instance.onError = (error, stack) {
      if (kReleaseMode) {
        Sentry.captureException(error, stackTrace: stack);
      }
      return true;
    };
  }
}
