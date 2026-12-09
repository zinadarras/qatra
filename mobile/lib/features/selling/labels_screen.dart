import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:pdf/pdf.dart';
import 'package:pdf/widgets.dart' as pw;
import 'package:printing/printing.dart';
import 'package:qr_flutter/qr_flutter.dart';

import '../../core/util/format.dart';
import '../../core/voice/voice_keys.dart';
import '../../l10n/l10n.dart';
import '../../models/batch.dart';
import '../../models/selling.dart';
import '../../shared/widgets/error_view.dart';
import '../../shared/widgets/product_badge.dart';
import '../../shared/widgets/qatra_scaffold.dart';
import '../../theme/app_theme.dart';
import '../../theme/motion.dart';
import '../batches/batches_providers.dart';
import 'selling_providers.dart';
import '../../shared/widgets/hear.dart';

/// اطبعي الإتيكات: one QR label per bottle (QR → public page, printed bottle code).
class LabelsScreen extends ConsumerWidget {
  const LabelsScreen({super.key, required this.batchId});
  final String batchId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l = context.l10n;
    final bottles = ref.watch(batchBottlesProvider(batchId));
    final batch = ref.watch(batchDetailProvider(batchId)).valueOrNull;
    return QatraScaffold(
      voiceKey: VoiceKeys.labels,
      title: l.labels,
      body: bottles.when(
        loading: () => const QatraLoading(),
        error: (e, _) => ErrorView(error: e, onRetry: () => ref.invalidate(batchBottlesProvider(batchId))),
        data: (b) => GridView.builder(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 120),
          gridDelegate: const SliverGridDelegateWithMaxCrossAxisExtent(
            maxCrossAxisExtent: 220,
            mainAxisSpacing: 12,
            crossAxisSpacing: 12,
            childAspectRatio: 0.72,
          ),
          itemCount: b.bottles.length,
          itemBuilder: (_, i) => _LabelPreview(bottle: b.bottles[i], batch: batch),
        ),
      ),
      bottom: Padding(
        padding: const EdgeInsets.all(16),
        child: SizedBox(
          height: 72,
          child: Hear.text('printLabels', child: FilledButton.icon(
            onPressed: bottles.valueOrNull == null || batch == null
                ? null
                : () => _print(context, batch, bottles.value!.bottles),
            icon: const Icon(Icons.print_rounded, size: 34),
            label: Text(l.printLabels, style: const TextStyle(fontSize: 20)),
          )),
        ),
      ),
    );
  }

  Future<void> _print(BuildContext context, Batch batch, List<Bottle> bottles) async {
    final productAr = switch (batch.productType?.code) {
      'zhar' => 'ماء الزهر',
      'ward' => 'ماء الورد',
      'atarchia' => 'ماء العطرشية',
      _ => '',
    };
    pw.Font? arabic;
    try {
      // Bundled with the app: printing works offline.
      arabic = pw.Font.ttf(await rootBundle.load('assets/fonts/NotoNaskhArabic-Regular.ttf'));
    } catch (_) {
      arabic = null; // label still has the QR, code, date and size
    }
    await Printing.layoutPdf(
      name: 'qatra-${batch.batchCode}',
      onLayout: (format) async {
        final doc = pw.Document();
        doc.addPage(pw.MultiPage(
          pageFormat: PdfPageFormat.a4,
          margin: const pw.EdgeInsets.all(24),
          build: (_) => [
            pw.Wrap(spacing: 10, runSpacing: 10, children: [
              for (final b in bottles)
                pw.Container(
                  width: 170,
                  padding: const pw.EdgeInsets.all(8),
                  decoration: pw.BoxDecoration(border: pw.Border.all(width: 0.6)),
                  child: pw.Column(children: [
                    if (arabic != null && productAr.isNotEmpty)
                      pw.Text(productAr,
                          textDirection: pw.TextDirection.rtl, style: pw.TextStyle(font: arabic, fontSize: 14)),
                    pw.SizedBox(height: 4),
                    pw.BarcodeWidget(barcode: pw.Barcode.qrCode(), data: b.publicUrl, width: 110, height: 110),
                    pw.SizedBox(height: 4),
                    pw.Text(b.bottleCode, style: pw.TextStyle(fontSize: 14, fontWeight: pw.FontWeight.bold)),
                    pw.Text('${formatDate(batch.distilledOn)}  ·  ${b.volumeMl} ml',
                        style: const pw.TextStyle(fontSize: 14)),
                  ]),
                ),
            ]),
          ],
        ));
        return doc.save();
      },
    );
  }
}

class _LabelPreview extends StatelessWidget {
  const _LabelPreview({required this.bottle, required this.batch});
  final Bottle bottle;
  final Batch? batch;

  @override
  Widget build(BuildContext context) {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(10),
        child: Column(children: [
          if (batch != null) ProductBadge(batch!.productType, size: 36),
          Expanded(
            child: QrImageView(data: bottle.publicUrl, padding: const EdgeInsets.all(4), backgroundColor: Colors.white),
          ),
          Text(bottle.bottleCode,
              textDirection: TextDirection.ltr,
              style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600, color: QatraColors.green)),
          Text('${bottle.volumeMl} ${context.l10n.ml}',
              textDirection: TextDirection.ltr, style: const TextStyle(fontSize: 15)),
        ]),
      ),
    );
  }
}
