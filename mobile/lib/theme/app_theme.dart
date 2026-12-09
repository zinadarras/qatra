import 'package:flutter/material.dart';

// Visual direction: the distilling room. Whitewashed walls (a warm, barely
// tinted neutral ramp), the deep green of the brand as the one accent, product
// colours only inside the product pictograms. Spacing on a 4 px grid.
// Token method adapted from unslop by Damir Sokolovsky (@heydamir), CC BY 4.0.

abstract final class QatraColors {
  // Warm whitewash ramp.
  static const page = Color(0xFFF4F1EB);
  static const card = Color(0xFFFFFFFF);
  static const raised = Color(0xFFEAE4D9);
  static const hairline = Color(0x241F1B16); // primary text at ~14%: visible on whitewash
  static const text = Color(0xFF1F1B16);
  static const textSecondary = Color(0xFF5E554A);
  static const textMuted = Color(0xFF6B6256); // meta and captions only

  // The one accent.
  static const green = Color(0xFF1F5E3B);
  static const greenLight = Color(0xFFE3ECE5);
  static const greenDeep = Color(0xFF143F28); // gradient end on hero surfaces

  // Semantic.
  static const warning = Color(0xFF9A5B13); // amber, dark enough for text on whitewash
  static const warningLight = Color(0xFFF6E9D6);
  static const error = Color(0xFFB42318);
  static const water = Color(0xFF1D5F86); // orchard watering: deep water blue, white text reads on it
  static const waterLight = Color(0xFFE2EEF4);
}

/// Spacing on a 4 px grid; touch targets stay large (§2.5).
abstract final class QatraSizes {
  static const double minTouch = 64; // well above the 48 dp guideline
  static const double radiusControl = 14;
  static const double radius = 20; // cards, tiles
  static const double gap = 16;
}

/// Few sizes, two weights: 500 for text, 600 for titles and numbers.
abstract final class QatraType {
  static const String family = 'ReadexPro';
  static const caption = 15.0;
  static const body = 17.0;
  static const title = 20.0;
  static const headline = 24.0;
  static const figure = 32.0;
  static const hero = 44.0;

  static const regular = FontWeight.w400;
  static const strong = FontWeight.w600;

  static const captionStyle = TextStyle(fontSize: caption, height: 1.6, color: QatraColors.textSecondary);
  static const bodyStyle = TextStyle(fontSize: body, height: 1.6);
  static const titleStyle = TextStyle(fontSize: title, height: 1.4, fontWeight: strong);
  static const headlineStyle = TextStyle(fontSize: headline, height: 1.35, fontWeight: strong);
}

TextTheme _textTheme() {
  TextStyle s(double size, double height, FontWeight w, [Color c = QatraColors.text]) => TextStyle(
      fontFamily: QatraType.family, fontSize: size, height: height, fontWeight: w, color: c, letterSpacing: 0);
  const r = QatraType.regular;
  const b = QatraType.strong;
  return TextTheme(
    displayLarge: s(QatraType.hero, 1.2, b),
    displayMedium: s(QatraType.figure, 1.25, b),
    displaySmall: s(28, 1.3, b),
    headlineLarge: s(28, 1.3, b),
    headlineMedium: s(QatraType.headline, 1.35, b),
    headlineSmall: s(22, 1.35, b),
    titleLarge: s(QatraType.title, 1.4, b),
    titleMedium: s(QatraType.body, 1.4, b),
    titleSmall: s(QatraType.caption, 1.4, b),
    bodyLarge: s(QatraType.body, 1.6, r),
    bodyMedium: s(QatraType.body, 1.6, r),
    bodySmall: s(QatraType.caption, 1.6, r, QatraColors.textSecondary),
    labelLarge: s(QatraType.body, 1.4, b),
    labelMedium: s(QatraType.caption, 1.4, r),
    labelSmall: s(14, 1.4, r, QatraColors.textSecondary),
  );
}

ThemeData buildQatraTheme() {
  final scheme = ColorScheme.fromSeed(seedColor: QatraColors.green).copyWith(
    primary: QatraColors.green,
    onPrimary: Colors.white,
    primaryContainer: QatraColors.greenLight,
    onPrimaryContainer: QatraColors.green,
    secondary: QatraColors.green,
    onSecondary: Colors.white,
    secondaryContainer: QatraColors.greenLight,
    onSecondaryContainer: QatraColors.green,
    surface: QatraColors.card,
    onSurface: QatraColors.text,
    onSurfaceVariant: QatraColors.textSecondary,
    surfaceContainerLowest: QatraColors.card,
    surfaceContainerLow: QatraColors.card,
    surfaceContainer: QatraColors.page,
    surfaceContainerHigh: QatraColors.raised,
    surfaceContainerHighest: QatraColors.raised,
    outline: const Color(0xFFCFC6B8),
    outlineVariant: QatraColors.hairline,
    error: QatraColors.error,
  );
  final text = _textTheme();
  final controlShape = RoundedRectangleBorder(borderRadius: BorderRadius.circular(QatraSizes.radiusControl));
  const buttonText = TextStyle(
      fontFamily: QatraType.family, fontSize: QatraType.title, fontWeight: QatraType.strong, letterSpacing: 0);
  final inputBorder = OutlineInputBorder(
    borderRadius: BorderRadius.circular(QatraSizes.radiusControl),
    borderSide: const BorderSide(color: Color(0xFFCFC6B8)),
  );

  return ThemeData(
    useMaterial3: true,
    colorScheme: scheme,
    fontFamily: QatraType.family,
    textTheme: text,
    primaryTextTheme: text,
    scaffoldBackgroundColor: QatraColors.page,
    // Native feel everywhere: iOS push (with edge swipe back), no Android ripples.
    pageTransitionsTheme: const PageTransitionsTheme(builders: {
      TargetPlatform.android: CupertinoPageTransitionsBuilder(),
      TargetPlatform.iOS: CupertinoPageTransitionsBuilder(),
      TargetPlatform.macOS: CupertinoPageTransitionsBuilder(),
      TargetPlatform.windows: CupertinoPageTransitionsBuilder(),
      TargetPlatform.linux: CupertinoPageTransitionsBuilder(),
      TargetPlatform.fuchsia: CupertinoPageTransitionsBuilder(),
    }),
    splashFactory: NoSplash.splashFactory,
    highlightColor: const Color(0x0F1F1B16),
    hoverColor: const Color(0x081F1B16),
    iconTheme: const IconThemeData(color: QatraColors.textSecondary, size: 24),
    dividerTheme: const DividerThemeData(color: QatraColors.hairline, thickness: 1, space: 24),
    appBarTheme: AppBarTheme(
      backgroundColor: QatraColors.page,
      surfaceTintColor: Colors.transparent,
      foregroundColor: QatraColors.text,
      elevation: 0,
      // A hairline shadow appears only once content scrolls under the bar.
      scrolledUnderElevation: 1,
      shadowColor: const Color(0x401F1B16),
      centerTitle: true,
      toolbarHeight: 64,
      titleTextStyle: text.titleLarge?.copyWith(fontSize: 18),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        minimumSize: const Size(QatraSizes.minTouch * 2, QatraSizes.minTouch),
        padding: const EdgeInsets.symmetric(horizontal: 20),
        textStyle: buttonText,
        shape: controlShape,
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        minimumSize: const Size(QatraSizes.minTouch, QatraSizes.minTouch),
        padding: const EdgeInsets.symmetric(horizontal: 20),
        foregroundColor: QatraColors.text,
        side: const BorderSide(color: Color(0xFFCFC6B8)),
        textStyle: buttonText,
        shape: controlShape,
      ),
    ),
    textButtonTheme: TextButtonThemeData(
      style: TextButton.styleFrom(
        minimumSize: const Size(48, 48),
        textStyle: buttonText.copyWith(fontSize: QatraType.body),
        shape: controlShape,
      ),
    ),
    cardTheme: CardTheme(
      elevation: 0,
      color: QatraColors.card,
      surfaceTintColor: Colors.transparent,
      margin: EdgeInsets.zero,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(QatraSizes.radius)),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: QatraColors.card,
      border: inputBorder,
      enabledBorder: inputBorder,
      focusedBorder: inputBorder.copyWith(borderSide: const BorderSide(color: QatraColors.green, width: 2)),
      labelStyle: const TextStyle(color: QatraColors.textSecondary),
      hintStyle: const TextStyle(color: QatraColors.textMuted),
      prefixIconColor: QatraColors.textSecondary,
    ),
    chipTheme: ChipThemeData(
      backgroundColor: QatraColors.raised,
      selectedColor: QatraColors.greenLight,
      side: BorderSide.none,
      labelStyle: const TextStyle(fontFamily: QatraType.family, fontSize: QatraType.caption, color: QatraColors.text),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
    ),
    bottomSheetTheme: const BottomSheetThemeData(
      backgroundColor: QatraColors.card,
      surfaceTintColor: Colors.transparent,
      dragHandleColor: Color(0xFFCFC6B8),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(28))),
      clipBehavior: Clip.antiAlias,
    ),
    dialogTheme: DialogTheme(
      backgroundColor: QatraColors.card,
      surfaceTintColor: Colors.transparent,
      titleTextStyle: text.titleLarge,
      contentTextStyle: text.bodyMedium,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(24)),
    ),
    snackBarTheme: SnackBarThemeData(
      backgroundColor: QatraColors.text,
      contentTextStyle: const TextStyle(fontFamily: QatraType.family, fontSize: QatraType.body, color: Colors.white),
      behavior: SnackBarBehavior.floating,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(QatraSizes.radiusControl)),
    ),
    progressIndicatorTheme: const ProgressIndicatorThemeData(color: QatraColors.green),
    listTileTheme: const ListTileThemeData(iconColor: QatraColors.textSecondary),
  );
}
