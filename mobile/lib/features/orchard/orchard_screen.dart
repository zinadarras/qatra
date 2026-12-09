import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../core/voice/spoken.dart';
import '../../core/voice/voice_keys.dart';
import '../../l10n/l10n.dart';
import '../../models/orchard.dart';
import '../../shared/widgets/empty_state.dart';
import '../../shared/widgets/error_view.dart';
import '../../shared/widgets/hear.dart';
import '../../shared/widgets/panels.dart';
import '../../shared/widgets/qatra_scaffold.dart';
import '../../theme/app_theme.dart';
import '../../theme/motion.dart';
import '../../theme/pictograms.dart';
import '../batches/date_choice.dart' show dayInWords;
import 'orchard_providers.dart';

/// Her orchard (§2.6): for each soil sensor, do the trees need water (decided
/// by the backend), the air around them, and how the soil dried these days.
class OrchardScreen extends ConsumerWidget {
  const OrchardScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = context.l10n;
    final async = ref.watch(orchardProvider);
    return QatraScaffold(
      voiceKey: VoiceKeys.orchard,
      title: l.orchard,
      body: async.when(
        loading: () => const QatraLoading(),
        error: (e, _) => ErrorView(error: e, onRetry: () => ref.invalidate(orchardProvider)),
        data: (sensors) => sensors.isEmpty
            ? EmptyState(
                pictogram: Pictogram.drop,
                title: l.noSensors,
                hint: l.noSensorsHint,
                voiceKey: VoiceKeys.orchard,
              )
            : RefreshIndicator(
                onRefresh: () {
                  ref.invalidate(sensorReadingsProvider);
                  return ref.refresh(orchardProvider.future);
                },
                child: ListView(
                  padding: const EdgeInsets.fromLTRB(20, 8, 20, 40),
                  children: staggered([
                    for (final s in sensors) ...[
                      if (sensors.length > 1 || s.label != null) SectionHeader(s.label ?? l.orchard),
                      SensorPanel(sensor: s),
                      const SizedBox(height: 20),
                    ],
                  ]),
                ),
              ),
      ),
    );
  }
}

/// One sensor: the answer first (water or not), then the air, then the curve.
class SensorPanel extends ConsumerWidget {
  const SensorPanel({super.key, required this.sensor});
  final OrchardSensor sensor;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final s = sensor;
    final readings = ref.watch(sensorReadingsProvider(s.id)).valueOrNull ?? const <SensorReading>[];
    final soil = readings.where((r) => r.soilRaw != null).toList();
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      _StatusCard(sensor: s),
      if (s.airTempC != null || s.airHumidityPct != null) ...[
        const SizedBox(height: 12),
        _AirRow(sensor: s),
      ],
      if (soil.length >= 2) ...[
        const SizedBox(height: 12),
        _MoistureCurve(readings: soil, threshold: s.threshold),
      ],
    ]);
  }
}

String _hhmm(DateTime t) => '${t.hour.toString().padLeft(2, '0')}:${t.minute.toString().padLeft(2, '0')}';

/// "today 14:05", "yesterday 08:30", or the day in words.
String whenInWords(BuildContext context, DateTime at, {DateTime? now}) {
  final l = context.l10n;
  final t = at.toLocal();
  final n = (now ?? DateTime.now()).toLocal();
  final day = DateTime(t.year, t.month, t.day);
  final today = DateTime(n.year, n.month, n.day);
  final d = today.difference(day).inDays;
  final dayText = d == 0 ? l.today : d == 1 ? l.yesterday : dayInWords(context, t);
  return '$dayText \u2066${_hhmm(t)}\u2069';
}

class _StatusCard extends StatelessWidget {
  const _StatusCard({required this.sensor});
  final OrchardSensor sensor;

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    final state = sensor.state;
    final (Color bg, Color fg, IconData icon, String title, String? hint, List<String> spoken) = switch (state) {
      OrchardState.dry => (
          QatraColors.water,
          Colors.white,
          Icons.water_drop_rounded,
          l.needsWater,
          l.waterTrees,
          const ['label_needs_water', 'label_water_trees'],
        ),
      OrchardState.ok => (
          QatraColors.greenLight,
          QatraColors.green,
          Icons.eco_rounded,
          l.soilOk,
          null,
          const ['label_soil_ok'],
        ),
      OrchardState.notSet => (
          QatraColors.raised,
          QatraColors.textSecondary,
          Icons.tune_rounded,
          l.sensorNotSet,
          l.sensorNotSetHint,
          const ['label_sensor_not_set', 'label_sensor_not_set_hint'],
        ),
      OrchardState.noReading => (
          QatraColors.raised,
          QatraColors.textSecondary,
          Icons.hourglass_empty_rounded,
          l.noReadingYet,
          null,
          const ['label_no_reading_yet'],
        ),
    };
    final last = sensor.lastReadingAt;
    final strong = state == OrchardState.dry;
    return Hear.value(
      spoken,
      child: Container(
        padding: const EdgeInsets.all(18),
        decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(QatraSizes.radius)),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Container(
            width: 64,
            height: 64,
            alignment: Alignment.center,
            decoration: BoxDecoration(
              shape: BoxShape.circle,
              color: strong ? Colors.white : fg.withOpacity(0.12),
            ),
            child: Icon(icon, size: 38, color: strong ? QatraColors.water : fg),
          ),
          const SizedBox(width: 14),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(title, style: TextStyle(fontSize: 22, height: 1.35, fontWeight: FontWeight.w700, color: fg)),
              if (hint != null) ...[
                const SizedBox(height: 2),
                Text(hint,
                    style: TextStyle(
                        fontSize: strong ? 19 : 15,
                        height: 1.45,
                        fontWeight: strong ? FontWeight.w600 : FontWeight.w400,
                        color: strong ? Colors.white : QatraColors.textSecondary)),
              ],
              if (last != null) ...[
                const SizedBox(height: 6),
                Text('${l.lastReading}: ${whenInWords(context, last)}',
                    style: TextStyle(fontSize: 14, color: strong ? Colors.white.withOpacity(0.85) : QatraColors.textMuted)),
              ],
            ]),
          ),
        ]),
      ),
    );
  }
}

class _AirRow extends StatelessWidget {
  const _AirRow({required this.sensor});
  final OrchardSensor sensor;

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    Widget figure(IconData icon, String label, String value, List<String> spoken) => Expanded(
          child: Hear.value(
            spoken,
            child: Surface(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Row(children: [
                  Icon(icon, size: 22, color: QatraColors.textSecondary),
                  const SizedBox(width: 6),
                  Expanded(
                    child: Text(label,
                        maxLines: 2, style: const TextStyle(fontSize: 15, height: 1.3, color: QatraColors.textSecondary)),
                  ),
                ]),
                const SizedBox(height: 6),
                FittedBox(
                  fit: BoxFit.scaleDown,
                  alignment: AlignmentDirectional.centerStart,
                  child: Text(value,
                      textDirection: TextDirection.ltr,
                      style: const TextStyle(
                          fontSize: 32, height: 1.15, fontWeight: FontWeight.w600, fontFeatures: [FontFeature.tabularFigures()])),
                ),
              ]),
            ),
          ),
        );
    final t = sensor.airTempC, h = sensor.airHumidityPct;
    return IntrinsicHeight(
      child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        if (t != null) figure(Icons.thermostat_rounded, l.airTemp, '${t.round()}°C', ['label_air_temp', ...Spoken.degrees(t)]),
        if (t != null && h != null) const SizedBox(width: 12),
        if (h != null)
          figure(Icons.water_rounded, l.airHumidity, '${h.round()}%', ['label_air_humidity', ...Spoken.percent(h)]),
      ]),
    );
  }
}

/// Soil moisture over the last days: wetter up, drier down (the raw value is
/// inverted and never shown). Below the dashed line, the soil is too dry.
class _MoistureCurve extends StatelessWidget {
  const _MoistureCurve({required this.readings, this.threshold});
  final List<SensorReading> readings;
  final int? threshold;

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    final reduced = QatraMotion.reduced(context);
    const caption = TextStyle(fontSize: 13, color: QatraColors.textMuted);
    final dir = Directionality.of(context); // words keep the page's direction inside the LTR chart
    // Day and month only: two of them must fit side by side on a small phone.
    String day(DateTime t) {
      final d = t.toLocal();
      return '${d.day} ${l.monthNames.split('،')[d.month - 1]}';
    }
    return Hear.value(
      const ['label_soil_moisture'],
      child: Surface(
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Row(children: [
            const SoftCircle(
              size: 44,
              color: QatraColors.waterLight,
              child: Icon(Icons.grass_rounded, size: 26, color: QatraColors.water),
            ),
            const SizedBox(width: 12),
            Expanded(child: Text(l.soilMoisture, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w600))),
          ]),
          const SizedBox(height: 12),
          // Time runs left to right, as on any chart, also in Arabic.
          Directionality(
            textDirection: TextDirection.ltr,
            child: Semantics(
              label: l.soilMoisture,
              excludeSemantics: true,
              child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                SizedBox(
                  height: 160,
                  child: Stack(children: [
                    Positioned.fill(
                      child: TweenAnimationBuilder<double>(
                        tween: Tween(begin: reduced ? 1 : 0, end: 1),
                        duration: const Duration(milliseconds: 900),
                        curve: QatraMotion.ease,
                        builder: (_, t, __) => CustomPaint(painter: _MoisturePainter(readings, t, threshold)),
                      ),
                    ),
                    Positioned(left: 0, top: 0, child: Text(l.soilWet, style: caption, textDirection: dir)),
                    Positioned(left: 0, bottom: 0, child: Text(l.soilDry, style: caption, textDirection: dir)),
                  ]),
                ),
                const SizedBox(height: 4),
                Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
                  Flexible(child: Text(day(readings.first.at), style: caption, maxLines: 1, overflow: TextOverflow.ellipsis, textDirection: dir)),
                  const SizedBox(width: 12),
                  Flexible(
                    child: Text(day(readings.last.at),
                        style: caption, maxLines: 1, overflow: TextOverflow.ellipsis, textAlign: TextAlign.right, textDirection: dir),
                  ),
                ]),
              ]),
            ),
          ),
        ]),
      ),
    );
  }
}

class _MoisturePainter extends CustomPainter {
  _MoisturePainter(this.readings, this.progress, this.threshold);
  final List<SensorReading> readings;
  final double progress;
  final int? threshold;

  static const _line = QatraColors.water;

  @override
  void paint(Canvas canvas, Size size) {
    final raws = readings.map((r) => r.soilRaw!.toDouble()).toList();
    final span = [...raws, if (threshold != null) threshold!.toDouble()];
    var lo = span.reduce(math.min), hi = span.reduce(math.max);
    final pad = math.max((hi - lo) * 0.12, 40.0);
    lo -= pad;
    hi += pad;

    final chart = Rect.fromLTRB(0, 22, size.width, size.height - 22);
    final first = readings.first.at, total = math.max(readings.last.at.difference(first).inMilliseconds, 1);
    double xOf(int i) => chart.left + chart.width * readings[i].at.difference(first).inMilliseconds / total;
    // Raw rises as the soil dries: drier is lower on the chart.
    double yOf(double raw) => chart.top + chart.height * (raw - lo) / (hi - lo);

    final grid = Paint()
      ..color = QatraColors.hairline
      ..strokeWidth = 1;
    canvas.drawLine(Offset(chart.left, chart.top), Offset(chart.right, chart.top), grid);
    canvas.drawLine(Offset(chart.left, chart.bottom), Offset(chart.right, chart.bottom), grid);

    // Too dry: a soft amber band under the sensor's threshold, and the dashed line.
    if (threshold != null) {
      final y = yOf(threshold!.toDouble());
      canvas.drawRect(Rect.fromLTRB(chart.left, y, chart.right, chart.bottom), Paint()..color = QatraColors.warningLight);
      final dash = Paint()
        ..color = QatraColors.warning
        ..strokeWidth = 2;
      for (var x = chart.left; x < chart.right; x += 10) {
        canvas.drawLine(Offset(x, y), Offset(math.min(x + 6, chart.right), y), dash);
      }
    }

    final offsets = [for (var i = 0; i < readings.length; i++) Offset(xOf(i), yOf(raws[i]))];
    canvas.save();
    canvas.clipRect(Rect.fromLTRB(0, 0, chart.left + (chart.width + 8) * progress, size.height));
    final path = Path()..moveTo(offsets.first.dx, offsets.first.dy);
    for (var i = 1; i < offsets.length; i++) {
      final prev = offsets[i - 1], cur = offsets[i];
      final mid = Offset((prev.dx + cur.dx) / 2, (prev.dy + cur.dy) / 2);
      path.quadraticBezierTo(prev.dx, prev.dy, mid.dx, mid.dy);
      if (i == offsets.length - 1) path.lineTo(cur.dx, cur.dy);
    }
    final fill = Path.from(path)
      ..lineTo(offsets.last.dx, chart.top)
      ..lineTo(offsets.first.dx, chart.top)
      ..close();
    canvas.drawPath(
      fill,
      Paint()
        ..shader = LinearGradient(
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
          colors: [_line.withOpacity(0.20), _line.withOpacity(0.02)],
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
    final last = offsets.last;
    final dry = threshold != null && raws.last > threshold!;
    canvas.drawCircle(last, 7, Paint()..color = QatraColors.card);
    canvas.drawCircle(last, 5, Paint()..color = dry ? QatraColors.warning : _line);
    canvas.restore();
  }

  @override
  bool shouldRepaint(_MoisturePainter old) =>
      old.progress != progress || old.readings != readings || old.threshold != threshold;
}
