import 'package:flutter/material.dart';

import '../../theme/app_theme.dart';
import '../../theme/motion.dart';
import '../../shared/widgets/hear.dart';

/// Rows grouped on one white panel with hairlines between them (iOS inset grouped).
class GroupedPanel extends StatelessWidget {
  const GroupedPanel({super.key, required this.children, this.indent = 60, this.padding});
  final List<Widget> children;

  /// Where the hairline starts, so it lines up with the row text, not the icon.
  final double indent;
  final EdgeInsetsGeometry? padding;

  @override
  Widget build(BuildContext context) => Surface(
        padding: padding ?? const EdgeInsets.symmetric(horizontal: 16, vertical: 2),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          for (var i = 0; i < children.length; i++) ...[
            if (i > 0) Divider(height: 1, indent: indent),
            children[i],
          ],
        ]),
      );
}

/// One row of a [GroupedPanel]: leading visual, title, optional subtitle and trailing.
class PanelRow extends StatelessWidget {
  const PanelRow({super.key, this.leading, required this.title, this.subtitle, this.trailing, this.onTap});
  final Widget? leading;
  final Widget title;
  final Widget? subtitle;
  final Widget? trailing;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final row = Padding(
      padding: const EdgeInsets.symmetric(vertical: 12),
      child: Row(children: [
        if (leading != null) ...[leading!, const SizedBox(width: 14)],
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            DefaultTextStyle.merge(style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600), child: title),
            if (subtitle != null)
              DefaultTextStyle.merge(
                  style: const TextStyle(fontSize: 15, color: QatraColors.textSecondary), child: subtitle!),
          ]),
        ),
        if (trailing != null) ...[const SizedBox(width: 12), trailing!],
        if (onTap != null) ...[
          const SizedBox(width: 6),
          const Icon(Icons.arrow_forward_ios_rounded, size: 16, color: QatraColors.textMuted),
        ],
      ]),
    );
    return onTap == null ? row : Pressable(onTap: onTap, scale: 0.985, child: row);
  }
}

/// A small heading above a panel.
class SectionHeader extends StatelessWidget {
  const SectionHeader(this.text, {super.key, this.trailing});
  final String text;
  final Widget? trailing;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.fromLTRB(4, 28, 4, 10),
        child: Row(children: [
          Expanded(child: Text(text, style: QatraType.titleStyle.copyWith(fontSize: 19))),
          if (trailing != null) trailing!,
        ]),
      );
}

/// Centred screen header: a visual in a soft circle, a large title, a quiet line.
class PageHeader extends StatelessWidget {
  const PageHeader({super.key, required this.visual, required this.title, this.subtitle});
  final Widget visual;
  final String title;
  final Widget? subtitle;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(bottom: 20),
        child: Column(children: [
          visual,
          const SizedBox(height: 12),
          Text(title,
              textAlign: TextAlign.center,
              style: const TextStyle(fontSize: 28, height: 1.25, fontWeight: FontWeight.w600)),
          if (subtitle != null) ...[
            const SizedBox(height: 4),
            DefaultTextStyle.merge(
                style: const TextStyle(fontSize: 16, color: QatraColors.textSecondary), child: subtitle!),
          ],
        ]),
      );
}

/// A pictogram (or any icon) on a soft tinted circle.
class SoftCircle extends StatelessWidget {
  const SoftCircle({super.key, required this.child, this.size = 92, this.color = QatraColors.greenLight});
  final Widget child;
  final double size;
  final Color color;

  @override
  Widget build(BuildContext context) => Container(
        width: size,
        height: size,
        alignment: Alignment.center,
        decoration: BoxDecoration(
          shape: BoxShape.circle,
          gradient: LinearGradient(
            begin: Alignment.topCenter,
            end: Alignment.bottomCenter,
            colors: [Color.alphaBlend(Colors.white.withOpacity(0.55), color), color],
          ),
        ),
        child: child,
      );
}

/// The headline figure of a screen on deep green: money this month, bottles in stock.
class HeroFigure extends StatelessWidget {
  const HeroFigure({
    super.key,
    required this.label,
    required this.value,
    required this.format,
    this.unit,
    this.leading,
    this.spoken,
  });

  /// How the figure is read aloud when tapped or held (see Spoken).
  final List<String>? spoken;
  final String label;
  final double value;
  final String Function(double) format;
  final String? unit;
  final Widget? leading;

  @override
  Widget build(BuildContext context) {
    final card = Container(
        padding: const EdgeInsets.fromLTRB(20, 20, 20, 22),
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(24),
          gradient: const LinearGradient(
            begin: AlignmentDirectional.topStart,
            end: AlignmentDirectional.bottomEnd,
            colors: [Color(0xFF2A7148), QatraColors.green, QatraColors.greenDeep],
            stops: [0, 0.45, 1],
          ),
          boxShadow: QatraShadows.lifted,
        ),
        child: Row(children: [
          if (leading != null) ...[
            Container(
              width: 64,
              height: 64,
              alignment: Alignment.center,
              decoration: BoxDecoration(color: Colors.white.withOpacity(0.14), shape: BoxShape.circle),
              child: leading,
            ),
            const SizedBox(width: 16),
          ],
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(label, style: TextStyle(fontSize: 16, color: Colors.white.withOpacity(0.85))),
              FittedBox(
                fit: BoxFit.scaleDown,
                alignment: AlignmentDirectional.centerStart,
                child: Row(mainAxisSize: MainAxisSize.min, textDirection: TextDirection.ltr, children: [
                  CountUp(
                    value: value,
                    format: format,
                    style: const TextStyle(
                        fontSize: 44,
                        height: 1.2,
                        fontWeight: FontWeight.w600,
                        color: Colors.white,
                        fontFeatures: [FontFeature.tabularFigures()]),
                  ),
                  if (unit != null) ...[
                    const SizedBox(width: 8),
                    Text(unit!, style: TextStyle(fontSize: 18, color: Colors.white.withOpacity(0.85))),
                  ],
                ]),
              ),
            ]),
          ),
        ]),
      );
    return spoken == null ? card : Hear.value(spoken!, child: card);
  }
}
