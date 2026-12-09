import 'package:flutter/material.dart';

/// QATRA's own drawn pictograms: one style for products, the dashboard and the
/// main actions. Each is a soft fill under a round-capped outline, drawn on a
/// 48 × 48 grid, so it looks the same on every phone and works offline.
enum Pictogram {
  zhar,
  ward,
  atarchia,
  unknownProduct,
  drop,
  still,
  scale,
  bottle,
  house,
  basket,
  parcel,
  coins,
  stall,
  bag,
  compass,
  ledger,
}

class PictogramView extends StatelessWidget {
  const PictogramView(this.pictogram, {super.key, this.size = 48, this.color});
  final Pictogram pictogram;
  final double size;

  /// Outline colour; defaults to the ambient icon colour.
  final Color? color;

  @override
  Widget build(BuildContext context) {
    final c = color ?? IconTheme.of(context).color ?? Colors.black;
    return ExcludeSemantics(
      child: SizedBox.square(dimension: size, child: CustomPaint(painter: _PictogramPainter(pictogram, c))),
    );
  }
}

class _PictogramPainter extends CustomPainter {
  _PictogramPainter(this.p, this.color);
  final Pictogram p;
  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    canvas.scale(size.width / 48, size.height / 48);
    final line = Paint()
      ..color = color
      ..style = PaintingStyle.stroke
      ..strokeWidth = 2.4
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round;
    final fill = Paint()..color = color.withOpacity(0.16);
    final solid = Paint()..color = color;

    void shape(Path path) {
      canvas.drawPath(path, fill);
      canvas.drawPath(path, line);
    }

    void seg(double x1, double y1, double x2, double y2) => canvas.drawLine(Offset(x1, y1), Offset(x2, y2), line);

    switch (p) {
      case Pictogram.zhar: // orange blossom: five petals round a heart
        for (var i = 0; i < 5; i++) {
          canvas.save();
          canvas.translate(24, 25);
          canvas.rotate(i * 2 * 3.14159265 / 5);
          final petal = Path()
            ..moveTo(0, -2)
            ..cubicTo(-7, -6, -7, -17, 0, -20)
            ..cubicTo(7, -17, 7, -6, 0, -2)
            ..close();
          shape(petal);
          canvas.restore();
        }
        canvas.drawCircle(const Offset(24, 25), 5, solid);
      case Pictogram.ward: // rose: a cupped bloom on a stem with a leaf
        seg(24, 34, 24, 45);
        shape(Path()
          ..moveTo(24, 41)
          ..quadraticBezierTo(31, 35, 37, 38)
          ..quadraticBezierTo(31, 44, 24, 41)
          ..close());
        shape(Path()
          ..moveTo(10, 16)
          ..cubicTo(10, 30, 16, 35, 24, 35)
          ..cubicTo(32, 35, 38, 30, 38, 16)
          ..cubicTo(33, 19, 29, 15, 24, 9)
          ..cubicTo(19, 15, 15, 19, 10, 16)
          ..close());
        canvas.drawPath(
            Path()
              ..moveTo(18, 22)
              ..cubicTo(18, 28, 30, 28, 30, 22)
              ..cubicTo(30, 17, 22, 16, 22, 22)
              ..cubicTo(22, 24, 26, 24, 26, 22),
            line);
      case Pictogram.atarchia: // rose geranium: a lobed leaf with its veins
        seg(24, 38, 24, 45);
        shape(Path()
          ..moveTo(24, 38)
          ..cubicTo(15, 38, 7, 33, 8, 25)
          ..cubicTo(4, 20, 6, 12, 14, 13)
          ..cubicTo(14, 6, 21, 4, 24, 8)
          ..cubicTo(27, 4, 34, 6, 34, 13)
          ..cubicTo(42, 12, 44, 20, 40, 25)
          ..cubicTo(41, 33, 33, 38, 24, 38)
          ..close());
        seg(24, 38, 24, 13);
        seg(24, 31, 13, 21);
        seg(24, 31, 35, 21);
      case Pictogram.unknownProduct:
      case Pictogram.drop: // قطرة
        shape(Path()
          ..moveTo(24, 5)
          ..cubicTo(19, 13, 10, 22, 10, 31)
          ..cubicTo(10, 39, 16, 44, 24, 44)
          ..cubicTo(32, 44, 38, 39, 38, 31)
          ..cubicTo(38, 22, 29, 13, 24, 5)
          ..close());
        canvas.drawPath(
            Path()
              ..moveTo(17, 32)
              ..quadraticBezierTo(17, 37, 22, 38),
            line);
      case Pictogram.still: // copper still: pot, dome, neck and the pipe that drips
        shape(Path()
          ..moveTo(6, 40)
          ..lineTo(6, 30)
          ..cubicTo(6, 22, 12, 18, 18, 18)
          ..lineTo(26, 18)
          ..cubicTo(32, 18, 34, 22, 34, 30)
          ..lineTo(34, 40)
          ..close());
        shape(Path()
          ..moveTo(17, 18)
          ..lineTo(17, 13)
          ..cubicTo(17, 9, 27, 9, 27, 13)
          ..lineTo(27, 18));
        canvas.drawPath(
            Path()
              ..moveTo(26, 12)
              ..lineTo(41, 12)
              ..lineTo(41, 24),
            line);
        seg(3, 43, 37, 43);
        shape(Path()
          ..moveTo(41, 29)
          ..cubicTo(39, 32, 38, 33, 38, 35)
          ..cubicTo(38, 38, 44, 38, 44, 35)
          ..cubicTo(44, 33, 43, 32, 41, 29)
          ..close());
      case Pictogram.scale: // balance with two pans
        seg(24, 8, 24, 40);
        seg(15, 41, 33, 41);
        seg(8, 14, 40, 14);
        for (final x in [10.0, 38.0]) {
          seg(x, 14, x - 5, 27);
          seg(x, 14, x + 5, 27);
          shape(Path()
            ..moveTo(x - 7, 27)
            ..quadraticBezierTo(x, 36, x + 7, 27)
            ..close());
        }
        canvas.drawCircle(const Offset(24, 8), 2.5, solid);
      case Pictogram.bottle:
        shape(Path()
          ..moveTo(20, 14)
          ..lineTo(20, 18)
          ..cubicTo(15, 20, 12, 24, 12, 29)
          ..lineTo(12, 40)
          ..quadraticBezierTo(12, 44, 16, 44)
          ..lineTo(32, 44)
          ..quadraticBezierTo(36, 44, 36, 40)
          ..lineTo(36, 29)
          ..cubicTo(36, 24, 33, 20, 28, 18)
          ..lineTo(28, 14)
          ..close());
        shape(Path()..addRRect(RRect.fromLTRBR(18.5, 6, 29.5, 14, const Radius.circular(2))));
        seg(17, 32, 31, 32);
      case Pictogram.house:
        shape(Path()
          ..moveTo(11, 21)
          ..lineTo(11, 41)
          ..lineTo(37, 41)
          ..lineTo(37, 21)
          ..close());
        canvas.drawPath(
            Path()
              ..moveTo(6, 23)
              ..lineTo(24, 8)
              ..lineTo(42, 23),
            line);
        shape(Path()
          ..moveTo(20, 41)
          ..lineTo(20, 32)
          ..cubicTo(20, 27, 28, 27, 28, 32)
          ..lineTo(28, 41));
      case Pictogram.basket:
        canvas.drawPath(
            Path()
              ..moveTo(13, 21)
              ..cubicTo(13, 7, 35, 7, 35, 21),
            line);
        shape(Path()
          ..moveTo(6, 21)
          ..lineTo(42, 21)
          ..lineTo(37, 40)
          ..quadraticBezierTo(36, 42, 34, 42)
          ..lineTo(14, 42)
          ..quadraticBezierTo(12, 42, 11, 40)
          ..close());
        for (final x in [18.0, 24.0, 30.0]) {
          seg(x, 26, x, 37);
        }
      case Pictogram.parcel:
        shape(Path()..addRRect(RRect.fromLTRBR(8, 17, 40, 41, const Radius.circular(3))));
        shape(Path()
          ..moveTo(8, 17)
          ..lineTo(13, 8)
          ..lineTo(35, 8)
          ..lineTo(40, 17)
          ..close());
        seg(24, 8, 24, 25);
      case Pictogram.coins:
        for (final y in [34.0, 27.0, 20.0]) {
          shape(Path()..addOval(Rect.fromLTRB(9, y - 5, 39, y + 5)));
        }
      case Pictogram.stall: // souk stall: awning, posts, counter
        shape(Path()
          ..moveTo(6, 19)
          ..lineTo(10, 8)
          ..lineTo(38, 8)
          ..lineTo(42, 19)
          ..close());
        seg(17, 8, 15.5, 19);
        seg(24, 8, 24, 19);
        seg(31, 8, 32.5, 19);
        seg(10, 19, 10, 42);
        seg(38, 19, 38, 42);
        shape(Path()..addRect(const Rect.fromLTRB(10, 30, 38, 42)));
      case Pictogram.bag: // the online shop: a carrier bag
        shape(Path()
          ..moveTo(10, 17)
          ..lineTo(38, 17)
          ..lineTo(40, 42)
          ..lineTo(8, 42)
          ..close());
        canvas.drawPath(
            Path()
              ..moveTo(18, 22)
              ..lineTo(18, 13)
              ..cubicTo(18, 6, 30, 6, 30, 13)
              ..lineTo(30, 22),
            line);
      case Pictogram.compass:
        shape(Path()..addOval(Rect.fromCircle(center: const Offset(24, 24), radius: 18)));
        canvas.drawPath(
            Path()
              ..moveTo(24, 11)
              ..lineTo(29, 24)
              ..lineTo(19, 24)
              ..close(),
            solid);
        canvas.drawPath(
            Path()
              ..moveTo(24, 37)
              ..lineTo(29, 24)
              ..lineTo(19, 24)
              ..close(),
            line);
      case Pictogram.ledger: // her notebook of batches
        shape(Path()..addRRect(RRect.fromLTRBR(11, 6, 37, 42, const Radius.circular(3))));
        seg(16, 6, 16, 42);
        for (final y in [15.0, 21.0, 27.0]) {
          seg(21, y, 32, y);
        }
    }
  }

  @override
  bool shouldRepaint(_PictogramPainter old) => old.p != p || old.color != color;
}

/// The "moment": a bottle filled to its measured level, in the product colour.
class BottleGauge extends StatelessWidget {
  const BottleGauge({super.key, required this.level, required this.color, this.height = 72});

  /// 0..1 (clamped).
  final double level;
  final Color color;
  final double height;

  @override
  Widget build(BuildContext context) => ExcludeSemantics(
        child: SizedBox(
          width: height * 0.6,
          height: height,
          child: TweenAnimationBuilder<double>(
            tween: Tween(begin: 0, end: level.clamp(0, 1).toDouble()),
            duration: MediaQuery.maybeDisableAnimationsOf(context) ?? false
                ? Duration.zero
                : const Duration(milliseconds: 600),
            curve: const Cubic(0.22, 1, 0.36, 1),
            builder: (_, v, __) => CustomPaint(painter: _BottlePainter(v, color)),
          ),
        ),
      );
}

class _BottlePainter extends CustomPainter {
  _BottlePainter(this.level, this.color);
  final double level;
  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    // Drawn on a 30 × 50 grid.
    canvas.scale(size.width / 30, size.height / 50);
    final body = Path()
      ..moveTo(11, 12)
      ..lineTo(11, 16)
      ..cubicTo(5, 18, 3, 22, 3, 27)
      ..lineTo(3, 44)
      ..quadraticBezierTo(3, 48, 7, 48)
      ..lineTo(23, 48)
      ..quadraticBezierTo(27, 48, 27, 44)
      ..lineTo(27, 27)
      ..cubicTo(27, 22, 25, 18, 19, 16)
      ..lineTo(19, 12)
      ..close();
    canvas.drawPath(body, Paint()..color = Colors.white);
    // Liquid: from the bottom of the body (y 48) up to its shoulder (y 20).
    final top = 48 - 28 * level;
    canvas.save();
    canvas.clipPath(body);
    canvas.drawRect(Rect.fromLTRB(0, top, 30, 50), Paint()..color = color.withOpacity(0.85));
    canvas.restore();
    final line = Paint()
      ..color = color
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.8
      ..strokeJoin = StrokeJoin.round;
    canvas.drawPath(body, line);
    canvas.drawRRect(RRect.fromLTRBR(10, 4, 20, 12, const Radius.circular(2)), Paint()..color = color);
  }

  @override
  bool shouldRepaint(_BottlePainter old) => old.level != level || old.color != color;
}

/// QATRA's signature: the small «قطرة» drop mark on weighings that came from
/// the still box itself, not from a hand entry.
class QatraMark extends StatelessWidget {
  const QatraMark({super.key});

  @override
  Widget build(BuildContext context) => Semantics(
        label: 'QATRA',
        child: Container(
          padding: const EdgeInsetsDirectional.fromSTEB(6, 2, 8, 2),
          decoration: BoxDecoration(color: const Color(0xFFE3ECE5), borderRadius: BorderRadius.circular(999)),
          child: const Row(mainAxisSize: MainAxisSize.min, children: [
            PictogramView(Pictogram.drop, size: 16, color: Color(0xFF1F5E3B)),
            SizedBox(width: 4),
            Text('قطرة',
                textDirection: TextDirection.rtl,
                style: TextStyle(fontSize: 14, height: 1.4, fontWeight: FontWeight.w600, color: Color(0xFF1F5E3B))),
          ]),
        ),
      );
}
