import 'package:flutter/cupertino.dart';
import 'package:flutter/material.dart';

import '../../l10n/l10n.dart';
import '../../shared/widgets/panels.dart';
import '../../theme/app_theme.dart';
import '../../theme/motion.dart';
import '../../shared/widgets/hear.dart';
import '../../core/voice/spoken.dart';

/// Weekday and day of month in words: "السبت 6 ديسمبر".
String dayInWords(BuildContext context, DateTime d) {
  return '${_weekday(context, d)} ${d.day} ${_month(context, d)}';
}

String _weekday(BuildContext context, DateTime d) => context.l10n.weekdayNames.split('،')[d.weekday - 1];
String _month(BuildContext context, DateTime d) => context.l10n.monthNames.split('،')[d.month - 1];

/// "When did you distil?" Today and yesterday as two big cards, the two weeks
/// before as day tiles, and anything older in a date wheel. Never the future.
class DateChoice extends StatelessWidget {
  const DateChoice({super.key, required this.date, required this.onPick});
  final DateTime date;
  final ValueChanged<DateTime> onPick;

  static const _shownDays = 14; // today, yesterday and 12 tiles

  @override
  Widget build(BuildContext context) {
    final l = context.l10n;
    final now = DateTime.now();
    final today = DateTime(now.year, now.month, now.day);
    DateTime ago(int n) => DateTime(today.year, today.month, today.day - n);
    final older = today.difference(date).inDays >= _shownDays;

    return ListView(
      padding: const EdgeInsets.fromLTRB(20, 8, 20, 20),
      children: staggered([
        Row(children: [
          const SoftCircle(size: 56, child: Icon(Icons.calendar_month_rounded, size: 30, color: QatraColors.green)),
          const SizedBox(width: 14),
          Expanded(child: Text(l.whenDistilled, style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w600))),
        ]),
        const SizedBox(height: 18),
        IntrinsicHeight(
          child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            Expanded(
              child: Hear.all(['say_today', ...Spoken.date(today)], child: _DayCard(
                  title: l.today,
                  icon: Icons.wb_sunny_rounded,
                  day: today,
                  selected: date == today,
                  onTap: () => onPick(today))),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Hear.all(['say_yesterday', ...Spoken.date(ago(1))], child: _DayCard(
                  title: l.yesterday,
                  icon: Icons.history_rounded,
                  day: ago(1),
                  selected: date == ago(1),
                  onTap: () => onPick(ago(1)))),
            ),
          ]),
        ),
        SectionHeader(l.otherDay),
        LayoutBuilder(builder: (context, c) {
          const gap = 10.0;
          final cols = c.maxWidth >= 360 ? 4 : 3;
          final w = (c.maxWidth - gap * (cols - 1)) / cols;
          return Wrap(spacing: gap, runSpacing: gap, children: [
            for (var n = 2; n < _shownDays; n++)
              SizedBox(
                width: w,
                child: Hear.all(Spoken.date(ago(n)),
                    child: _DayTile(day: ago(n), selected: date == ago(n), onTap: () => onPick(ago(n)))),
              ),
            SizedBox(
              width: older ? (w * 2 + gap).clamp(0, c.maxWidth) : w,
              child: Hear.all(older ? Spoken.date(date) : const ['say_otherDay'],
                  child: _OlderTile(selected: older ? date : null, onTap: () => _pickOlder(context, today))),
            ),
          ]);
        }),
      ]),
    );
  }

  Future<void> _pickOlder(BuildContext context, DateTime today) async {
    var picked = date;
    final ok = await showModalBottomSheet<bool>(
      context: context,
      showDragHandle: true,
      builder: (ctx) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(20, 0, 20, 16),
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            SizedBox(
              height: 216,
              child: CupertinoTheme(
                data: const CupertinoThemeData(
                  textTheme: CupertinoTextThemeData(
                    dateTimePickerTextStyle:
                        TextStyle(fontFamily: QatraType.family, fontSize: 22, color: QatraColors.text),
                  ),
                ),
                child: CupertinoDatePicker(
                  mode: CupertinoDatePickerMode.date,
                  initialDateTime: date,
                  maximumDate: today,
                  minimumYear: today.year - 2,
                  onDateTimeChanged: (d) => picked = d,
                ),
              ),
            ),
            const SizedBox(height: 12),
            SizedBox(
              width: double.infinity,
              height: 64,
              child: Hear.text('save', child: FilledButton.icon(
                onPressed: () => Navigator.of(ctx).pop(true),
                icon: const Icon(Icons.check_rounded, size: 32),
                label: Text(ctx.l10n.save),
              )),
            ),
          ]),
        ),
      ),
    );
    if (ok == true) onPick(picked);
  }
}

class _DayCard extends StatelessWidget {
  const _DayCard({
    required this.title,
    required this.icon,
    required this.day,
    required this.selected,
    required this.onTap,
  });
  final String title;
  final IconData icon;
  final DateTime day;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      selected: selected,
      child: Pressable(
        onTap: onTap,
        child: AnimatedContainer(
          duration: QatraMotion.fast,
          curve: QatraMotion.ease,
          padding: const EdgeInsets.fromLTRB(14, 14, 14, 16),
          decoration: BoxDecoration(
            color: selected ? QatraColors.green : QatraColors.card,
            borderRadius: BorderRadius.circular(QatraSizes.radius),
            boxShadow: selected ? QatraShadows.lifted : QatraShadows.soft,
          ),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(children: [
              Icon(icon, size: 30, color: selected ? Colors.white : QatraColors.warning),
              const Spacer(),
              AnimatedScale(
                scale: selected ? 1 : 0,
                duration: QatraMotion.fast,
                curve: Curves.easeOutBack,
                child: const Icon(Icons.check_circle_rounded, size: 28, color: Colors.white),
              ),
            ]),
            const SizedBox(height: 10),
            Text(title,
                style: TextStyle(
                    fontSize: 24, fontWeight: FontWeight.w600, color: selected ? Colors.white : QatraColors.text)),
            Text(dayInWords(context, day),
                style: TextStyle(
                    fontSize: 15, color: selected ? Colors.white.withOpacity(0.85) : QatraColors.textSecondary)),
          ]),
        ),
      ),
    );
  }
}

class _DayTile extends StatelessWidget {
  const _DayTile({required this.day, required this.selected, required this.onTap});
  final DateTime day;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final sub = selected ? Colors.white.withOpacity(0.85) : QatraColors.textSecondary;
    return Semantics(
      selected: selected,
      label: dayInWords(context, day),
      excludeSemantics: true,
      child: Pressable(
        onTap: onTap,
        scale: 0.94,
        child: AnimatedContainer(
          duration: QatraMotion.fast,
          curve: QatraMotion.ease,
          padding: const EdgeInsets.symmetric(vertical: 10, horizontal: 4),
          decoration: BoxDecoration(
            color: selected ? QatraColors.green : QatraColors.card,
            borderRadius: BorderRadius.circular(16),
            boxShadow: selected ? QatraShadows.lifted : QatraShadows.soft,
          ),
          child: Column(children: [
            FittedBox(fit: BoxFit.scaleDown, child: Text(_weekday(context, day), style: TextStyle(fontSize: 14, color: sub))),
            Text('${day.day}',
                style: TextStyle(
                    fontSize: 28,
                    height: 1.25,
                    fontWeight: FontWeight.w600,
                    color: selected ? Colors.white : QatraColors.text)),
            FittedBox(fit: BoxFit.scaleDown, child: Text(_month(context, day), style: TextStyle(fontSize: 14, color: sub))),
          ]),
        ),
      ),
    );
  }
}

/// Anything older than two weeks: opens the date wheel.
class _OlderTile extends StatelessWidget {
  const _OlderTile({required this.selected, required this.onTap});
  final DateTime? selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final on = selected != null;
    final fg = on ? Colors.white : QatraColors.green;
    return Semantics(
      selected: on,
      label: on ? null : context.l10n.otherDay,
      child: Pressable(
        onTap: onTap,
        scale: 0.94,
        child: AnimatedContainer(
          duration: QatraMotion.fast,
          constraints: const BoxConstraints(minHeight: 96),
          padding: const EdgeInsets.symmetric(vertical: 10, horizontal: 6),
          alignment: Alignment.center,
          decoration: BoxDecoration(
            color: on ? QatraColors.green : QatraColors.greenLight,
            borderRadius: BorderRadius.circular(16),
            boxShadow: on ? QatraShadows.lifted : const [],
          ),
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            Icon(Icons.event_rounded, size: 30, color: fg),
            const SizedBox(height: 4),
            Text(on ? dayInWords(context, selected!) : '…',
                textAlign: TextAlign.center,
                style: TextStyle(fontSize: on ? 15 : 20, fontWeight: FontWeight.w600, color: fg)),
          ]),
        ),
      ),
    );
  }
}
