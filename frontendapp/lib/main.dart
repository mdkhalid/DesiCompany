import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'l10n/strings.dart';
import 'theme.dart';
import 'services/cache_service.dart';
import 'services/push_notification_service.dart';
import 'services/error_handler.dart';
import 'screens/splash_screen.dart';
import 'screens/login_screen.dart';
import 'screens/app_shell.dart';

// Admin surfaces intentionally live only in the web dashboard (adminweb).
// Shipping them in the customer mobile app exposed KYC approval, user
// management and payment-gateway credentials on any lost or stolen phone.
void main() async {
  WidgetsFlutterBinding.ensureInitialized();

  // Initialize error handler (includes Sentry). The app is started inside the
  // Sentry zone so asynchronous errors are reported too.
  await ErrorHandler.initialize(() async {
    // Initialize Hive cache
    await CacheService.init();

    // Initialize push notifications
    await PushNotificationService.initialize();

    final prefs = await SharedPreferences.getInstance();
    final savedLanguage = prefs.getString('app_language') ?? 'en';

    runApp(
      ProviderScope(
        child: DesiCompanyApp(initialLanguage: savedLanguage),
      ),
    );
  });
}

class DesiCompanyApp extends StatefulWidget {
  const DesiCompanyApp({super.key, this.initialLanguage = 'en'});

  final String initialLanguage;

  static LocalizationProvider? _localeProvider;

  static LocalizationProvider? get localeProvider => _localeProvider;

  @override
  State<DesiCompanyApp> createState() => _DesiCompanyAppState();
}

class _DesiCompanyAppState extends State<DesiCompanyApp> {
  late final _localeProvider = LocalizationProvider(initialLocale: widget.initialLanguage);

  @override
  void initState() {
    super.initState();
    DesiCompanyApp._localeProvider = _localeProvider;
    _localeProvider.addListener(_onLocaleChanged);
  }

  @override
  void dispose() {
    _localeProvider.removeListener(_onLocaleChanged);
    _localeProvider.dispose();
    super.dispose();
  }

  void _onLocaleChanged() {
    setState(() {});
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: _localeProvider,
      builder: (context, _) {
        final locale = _localeProvider.locale == 'hi'
            ? const Locale('hi', 'IN')
            : const Locale('en', 'US');
        return LocalizationProviderScope(
          provider: _localeProvider,
          child: MaterialApp(
          title: 'DesiCompany',
          debugShowCheckedModeBanner: false,
          theme: AppTheme.theme,
          locale: locale,
          supportedLocales: const [
            Locale('en', 'US'),
            Locale('hi', 'IN'),
          ],
          localizationsDelegates: const [
            GlobalMaterialLocalizations.delegate,
            GlobalWidgetsLocalizations.delegate,
            GlobalCupertinoLocalizations.delegate,
          ],
          initialRoute: '/splash',
          routes: {
            '/splash': (_) => const SplashScreen(),
            '/login': (_) => const LoginScreen(),
            '/customer-home': (_) => const AppShell(role: 'customer'),
            '/provider-home': (context) {
              final args =
                  ModalRoute.of(context)?.settings.arguments as Map<String, dynamic>?;
              final initialIndex = args?['initialIndex'] as int? ?? 0;
              return AppShell(role: 'provider', initialIndex: initialIndex);
            },
          },
        ),
        );
      },
    );
  }
}
