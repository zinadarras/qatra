import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import 'app_theme.dart';

/// Motion: short, eased, and physical. Everything here stands still when the
/// phone asks for reduced motion (HIG › Motion).
abstract final class QatraMotion {
  static const fast = Duration(milliseconds: 160);
  static const normal = Duration(milliseconds: 320);
  static const slow = Duration(milliseconds: 700);

  /// Decelerates like a sheet settling into place.
  static const ease = Cubic(0.2, 0.8, 0.2, 1);

  static bool reduced(BuildContext context) => MediaQuery.maybeDisableAnimationsOf(context) ?? false;
}

/// Soft, layered shadows for raised surfaces.
abstract final class QatraShadows {
  static const soft = [
    BoxShadow(color: Color(0x0D1F1B16), blurRadius: 2, offset: Offset(0, 1)),
    BoxShadow(color: Color(0x101F1B16), blurRadius: 24, offset: Offset(0, 8)),
  ];
  static const lifted = [
    BoxShadow(color: Color(0x141F1B16), blurRadius: 3, offset: Offset(0, 1)),
    BoxShadow(color: Color(0x261F5E3B), blurRadius: 32, offset: Offset(0, 14)),
  ];
}

/// Anything tappable that is not a standard button: it sinks a little under
/// the finger and gives a light tick, like a native control.
class Pressable extends StatefulWidget {
  const Pressable({super.key, required this.child, this.onTap, this.label, this.scale = 0.965});
  final Widget child;
  final VoidCallback? onTap;

  /// Spoken name, when the child has no text of its own.
  final String? label;
  final double scale;

  @override
  State<Pressable> createState() => _PressableState();
}

class _PressableState extends State<Pressable> with SingleTickerProviderStateMixin {
  late final _c = AnimationController(vsync: this, duration: const Duration(milliseconds: 110),
      reverseDuration: const Duration(milliseconds: 260));

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  void _down(_) {
    if (widget.onTap != null && !QatraMotion.reduced(context)) _c.forward();
  }

  void _up([_]) => _c.reverse();

  @override
  Widget build(BuildContext context) {
    final enabled = widget.onTap != null;
    return Semantics(
      button: true,
      enabled: enabled,
      label: widget.label,
      child: MouseRegion(
        cursor: enabled ? SystemMouseCursors.click : MouseCursor.defer,
        child: GestureDetector(
          behavior: HitTestBehavior.opaque,
          onTapDown: _down,
          onTapUp: _up,
          onTapCancel: _up,
          onTap: enabled
              ? () {
                  HapticFeedback.selectionClick();
                  widget.onTap!();
                }
              : null,
          child: AnimatedBuilder(
            animation: _c,
            builder: (_, child) => Transform.scale(
              scale: 1 - (1 - widget.scale) * Curves.easeOut.transform(_c.value),
              child: Opacity(opacity: 1 - 0.12 * _c.value, child: child),
            ),
            child: widget.child,
          ),
        ),
      ),
    );
  }
}

/// Fades and rises into place once, after [index] × a short stagger.
class Entrance extends StatefulWidget {
  const Entrance({super.key, required this.child, this.index = 0, this.offset = 18});
  final Widget child;
  final int index;
  final double offset;

  @override
  State<Entrance> createState() => _EntranceState();
}

class _EntranceState extends State<Entrance> with SingleTickerProviderStateMixin {
  static const _run = 520;
  // The stagger lives inside the controller (an interval), so no timers.
  late final int _delay = 55 * widget.index.clamp(0, 9);
  late final _c = AnimationController(vsync: this, duration: Duration(milliseconds: _run + _delay));
  late final _t = CurvedAnimation(
      parent: _c, curve: Interval(_delay / (_run + _delay), 1, curve: QatraMotion.ease));

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_c.isAnimating || _c.isCompleted) return;
    if (QatraMotion.reduced(context)) {
      _c.value = 1;
    } else {
      _c.forward();
    }
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AnimatedBuilder(
        animation: _t,
        builder: (_, child) => Opacity(
          opacity: _t.value,
          child: Transform.translate(offset: Offset(0, widget.offset * (1 - _t.value)), child: child),
        ),
        child: widget.child,
      );
}

/// Wraps each child in an [Entrance] with a growing delay.
List<Widget> staggered(List<Widget> children) => [
      for (var i = 0; i < children.length; i++) Entrance(index: i, child: children[i]),
    ];

/// A number that counts up to its value when it first appears.
class CountUp extends StatelessWidget {
  const CountUp({super.key, required this.value, required this.format, required this.style});
  final double value;
  final String Function(double) format;
  final TextStyle style;

  @override
  Widget build(BuildContext context) {
    final text = Text(format(value), style: style, textDirection: TextDirection.ltr);
    if (QatraMotion.reduced(context)) return text;
    return TweenAnimationBuilder<double>(
      tween: Tween(begin: 0, end: value),
      duration: const Duration(milliseconds: 1100),
      curve: Curves.easeOutQuart,
      // The final text keeps the layout steady and is what a screen reader hears.
      builder: (_, v, __) => Stack(alignment: AlignmentDirectional.centerEnd, children: [
        Opacity(opacity: 0, child: text),
        ExcludeSemantics(child: Text(format(v), style: style, textDirection: TextDirection.ltr)),
      ]),
    );
  }
}

/// A white surface with a soft shadow; [onTap] makes it pressable.
class Surface extends StatelessWidget {
  const Surface({super.key, required this.child, this.onTap, this.padding = const EdgeInsets.all(16), this.color});
  final Widget child;
  final VoidCallback? onTap;
  final EdgeInsetsGeometry padding;
  final Color? color;

  @override
  Widget build(BuildContext context) {
    final box = DecoratedBox(
      decoration: BoxDecoration(
        color: color ?? QatraColors.card,
        borderRadius: BorderRadius.circular(QatraSizes.radius),
        boxShadow: QatraShadows.soft,
      ),
      child: Padding(padding: padding, child: child),
    );
    return onTap == null ? box : Pressable(onTap: onTap, child: box);
  }
}

/// Loading placeholder: the shape of a screen, gently shimmering.
class QatraLoading extends StatefulWidget {
  const QatraLoading({super.key});

  @override
  State<QatraLoading> createState() => _QatraLoadingState();
}

class _QatraLoadingState extends State<QatraLoading> with SingleTickerProviderStateMixin {
  late final _c = AnimationController(vsync: this, duration: const Duration(milliseconds: 1400));

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (!QatraMotion.reduced(context) && !_c.isAnimating) _c.repeat();
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    Widget block(double h, {double? w}) => Container(
          height: h,
          width: w,
          margin: const EdgeInsets.only(bottom: 12),
          decoration: BoxDecoration(color: QatraColors.raised, borderRadius: BorderRadius.circular(QatraSizes.radius)),
        );
    return Semantics(
      label: MaterialLocalizations.of(context).refreshIndicatorSemanticLabel,
      child: AnimatedBuilder(
        animation: _c,
        builder: (_, child) => ShaderMask(
          blendMode: BlendMode.srcATop,
          shaderCallback: (r) => LinearGradient(
            begin: Alignment.centerLeft,
            end: Alignment.centerRight,
            colors: const [Color(0x00FFFFFF), Color(0x99FFFFFF), Color(0x00FFFFFF)],
            stops: const [0.35, 0.5, 0.65],
            transform: _SlideGradient(_c.value),
          ).createShader(r),
          child: child,
        ),
        child: ListView(
          physics: const NeverScrollableScrollPhysics(),
          padding: const EdgeInsets.fromLTRB(20, 12, 20, 0),
          children: [
            Align(alignment: AlignmentDirectional.centerStart, child: block(28, w: 180)),
            block(120),
            Row(children: [
              Expanded(child: block(96)),
              const SizedBox(width: 12),
              Expanded(child: block(96)),
            ]),
            block(72),
            block(72),
            block(72),
          ],
        ),
      ),
    );
  }
}

class _SlideGradient extends GradientTransform {
  const _SlideGradient(this.t);
  final double t;

  @override
  Matrix4? transform(Rect bounds, {TextDirection? textDirection}) =>
      Matrix4.translationValues(bounds.width * (t * 2 - 1), 0, 0);
}
