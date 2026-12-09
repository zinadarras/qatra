import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../../../core/voice/spoken.dart';
import '../../../l10n/l10n.dart';
import '../../../models/batch.dart';
import '../../../shared/widgets/hear.dart';
import '../../../shared/widgets/panels.dart';
import '../../../theme/app_theme.dart';
import '../../../theme/motion.dart';

/// The cooling-water temperature during a distillation, as the box measured
/// it: the last reading and the hottest one in large numbers, and the curve.
/// Shown only when the box sent temperatures.
class CoolingCurve extends StatelessWidget {
  const CoolingCurve({super.key, required this.readings, this.alertC, this.tooHot = false});

  /// cooling_water_temp measurements, any order.
  final List<Measurement> readings;

  /// The workshop's alert threshold, drawn as a dashed line; null = none set.
  final double? alertC;

  /// A reading reached the alert (decided by the backend).
  final bool tooHot;

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    final points = [...readings]..sort((a, b) => a.at.compareTo(b.at));
    final last = points.last.value;
    final hottest = points.map((m) => m.value).reduce(math.max);

    Widget figure(String label, double value, List<String> spoken) => Expanded(
          child: Hear.value(
            spoken,
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(label, style: const TextStyle(fontSize: 15, color: QatraColors.textSecondary)),
              FittedBox(
                fit: BoxFit.scaleDown,
                alignment: AlignmentDirectional.centerStart,
                child: Text('${value.round()}°C',
                    textDirection: TextDirection.ltr,
                    style: const TextStyle(
                        fontSize: 30,
                        height: 1.2,
                        fontWeight: FontWeight.w600,
                        fontFeatures: [FontFeature.tabularFigures()])),
              ),
            ]),
          ),
        );

    return Surface(
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Row(children: [
          const SoftCircle(
            size: 44,
            color: QatraColors.warningLight,
            child: Icon(Icons.thermostat_rounded, size: 26, color: QatraColors.warning),
          ),
          const SizedBox(width: 12),
          Expanded(child: Text(l.coolingWater, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w600))),
        ]),
        if (tooHot) ...[
          const SizedBox(height: 12),
          Hear.value(
            const ['label_too_hot'],
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
              decoration: BoxDecoration(
                color: QatraColors.error.withOpacity(0.08),
                borderRadius: BorderRadius.circular(QatraSizes.radiusControl),
              ),
              child: Row(children: [
                const Icon(Icons.warning_amber_rounded, size: 26, color: QatraColors.error),
                const SizedBox(width: 10),
                Expanded(
                  child: Text(l.tooHot,
                      style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600, color: QatraColors.error)),
                ),
              ]),
            ),
          ),
        ],
        const SizedBox(height: 14),
        Row(children: [
          figure(l.lastReading, last, ['label_last', ...Spoken.degrees(last)]),
          const SizedBox(width: 12),
          figure(l.hottest, hottest, ['label_hottest', ...Spoken.degrees(hottest)]),
        ]),
        const SizedBox(height: 12),
        // Time runs left to right, as on any chart, also in Arabic.
        Directionality(
          textDirection: TextDirection.ltr,
          child: Hear.value(
            ['label_cooling_water', 'label_hottest', ...Spoken.degrees(hottest), 'label_last', ...Spoken.degrees(last)],
            child: _Chart(points: points, alertC: alertC),
          ),
        ),
      ]),
    );
  }
}

class _Chart extends StatelessWidget {
  const _Chart({required this.points, this.alertC});
  final List<Measurement> points;
  final double? alertC;

  @override
  Widget build(BuildContext context) {
    final reduced = QatraMotion.reduced(context);
    String hhmm(DateTime t) {
      final l = t.toLocal();
      return '${l.hour.toString().padLeft(2, '0')}:${l.minute.toString().padLeft(2, '0')}';
    }

    final span = points.last.at.difference(points.first.at);
    const caption = TextStyle(fontSize: 13, color: QatraColors.textMuted);
    return Semantics(
      label: points.map((m) => '${m.value.round()}°C').join(', '),
      excludeSemantics: true,
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        SizedBox(
          height: 150,
          child: TweenAnimationBuilder<double>(
            tween: Tween(begin: reduced ? 1 : 0, end: 1),
            duration: const Duration(milliseconds: 900),
            curve: QatraMotion.ease,
            builder: (_, t, __) => CustomPaint(painter: _CurvePainter(points, t, alertC)),
          ),
        ),
        // Real times only when the readings are spread over time.
        if (span.inMinutes >= 2) ...[
          const SizedBox(height: 4),
          Row(children: [
            Text(hhmm(points.first.at), style: caption),
            const Spacer(),
            Text(hhmm(points.last.at), style: caption),
          ]),
        ],
      ]),
    );
  }
}

class _CurvePainter extends CustomPainter {
  _CurvePainter(this.points, this.progress, this.alertC);
  final List<Measurement> points;
  final double progress;
  final double? alertC;

  static const _line = QatraColors.warning;
  static const _labelWidth = 30.0;

  @override
  void paint(Canvas canvas, Size size) {
    final values = points.map((m) => m.value).toList();
    // A scale in round steps of 5 °C around the readings (and the alert line).
    final span = [...values, if (alertC != null) alertC!];
    var lo = (span.reduce(math.min) / 5).floor() * 5.0;
    var hi = (span.reduce(math.max) / 5).ceil() * 5.0;
    if (hi - lo < 10) {
      lo -= 5;
      hi += 5;
    }
    if (((hi - lo) / 5).round().isOdd) hi += 5; // the middle line falls on a whole step

    final chart = Rect.fromLTRB(_labelWidth, 8, size.width - 6, size.height - 8);
    final first = points.first.at, total = points.last.at.difference(first).inMilliseconds;
    // Spread over time when the readings span minutes; evenly otherwise.
    double xOf(int i) => total >= 120000
        ? chart.left + chart.width * points[i].at.difference(first).inMilliseconds / total
        : chart.left + (points.length == 1 ? chart.width / 2 : chart.width * i / (points.length - 1));
    double yOf(double v) => chart.bottom - chart.height * (v - lo) / (hi - lo);

    // Guide lines with their temperatures.
    final grid = Paint()
      ..color = QatraColors.hairline
      ..strokeWidth = 1;
    for (final v in [lo, (lo + hi) / 2, hi]) {
      final y = yOf(v);
      canvas.drawLine(Offset(chart.left, y), Offset(chart.right, y), grid);
      final tp = TextPainter(
        text: TextSpan(
            text: '${v.round()}°', style: const TextStyle(fontSize: 12, color: QatraColors.textMuted, fontFamily: QatraType.family)),
        textDirection: TextDirection.ltr,
      )..layout();
      tp.paint(canvas, Offset(0, y - tp.height / 2));
    }

    // The workshop's alert: a dashed red line with its temperature.
    if (alertC != null) {
      final y = yOf(alertC!);
      final dash = Paint()
        ..color = QatraColors.error
        ..strokeWidth = 2;
      for (var x = chart.left; x < chart.right; x += 10) {
        canvas.drawLine(Offset(x, y), Offset(math.min(x + 6, chart.right), y), dash);
      }
      final tp = TextPainter(
        text: TextSpan(
          text: '${alertC!.round()}°',
          style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: QatraColors.error, fontFamily: QatraType.family),
        ),
        textDirection: TextDirection.ltr,
      )..layout();
      tp.paint(canvas, Offset(chart.right - tp.width, y - tp.height - 2));
    }

    final offsets = [for (var i = 0; i < points.length; i++) Offset(xOf(i), yOf(values[i]))];
    canvas.save();
    // Draws in from the left as it appears.
    canvas.clipRect(Rect.fromLTRB(0, 0, chart.left + (chart.width + 8) * progress, size.height));

    if (offsets.length > 1) {
      final path = Path()..moveTo(offsets.first.dx, offsets.first.dy);
      for (var i = 1; i < offsets.length; i++) {
        // Smooth curve through the points (midpoint quadratic segments).
        final prev = offsets[i - 1], cur = offsets[i];
        final mid = Offset((prev.dx + cur.dx) / 2, (prev.dy + cur.dy) / 2);
        path.quadraticBezierTo(prev.dx, prev.dy, mid.dx, mid.dy);
        if (i == offsets.length - 1) path.lineTo(cur.dx, cur.dy);
      }
      final fill = Path.from(path)
        ..lineTo(offsets.last.dx, chart.bottom)
        ..lineTo(offsets.first.dx, chart.bottom)
        ..close();
      canvas.drawPath(
        fill,
        Paint()
          ..shader = LinearGradient(
            begin: Alignment.topCenter,
            end: Alignment.bottomCenter,
            colors: [_line.withOpacity(0.22), _line.withOpacity(0.02)],
          ).createShader(chart),
      );
      canvas.drawPath(
        path,
        Paint()
          ..color = _line
          ..style = PaintingStyle.stroke
          ..strokeWidth = 3
          ..strokeCap = StrokeCap.round
          ..strokeJoin = StrokeJoin.round,
      );
    }
    for (var i = 0; i < offsets.length; i++) {
      final hot = alertC != null && values[i] >= alertC!;
      canvas.drawCircle(offsets[i], hot ? 6 : 5, Paint()..color = QatraColors.card);
      canvas.drawCircle(offsets[i], hot ? 4.5 : 3.5, Paint()..color = hot ? QatraColors.error : _line);
    }
    canvas.restore();
  }

  @override
  bool shouldRepaint(_CurvePainter old) => old.progress != progress || old.points != points || old.alertC != alertC;
}
