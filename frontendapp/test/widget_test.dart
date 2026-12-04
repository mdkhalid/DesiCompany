import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:desicompany/l10n/strings.dart';
import 'package:desicompany/screens/login_screen.dart';

void main() {
  testWidgets('App renders login screen', (WidgetTester tester) async {
    await tester.pumpWidget(
      LocalizationProviderScope(
        provider: LocalizationProvider(),
        child: const MaterialApp(home: LoginScreen()),
      ),
    );
    expect(find.text('DesiCompany'), findsOneWidget);
    expect(find.text('Send OTP'), findsOneWidget);
  });
}
