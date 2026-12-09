import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:qatra/core/voice/voice_service.dart';
import 'package:qatra/services/providers.dart';
import 'package:qatra/shared/widgets/hear.dart';

class _RecordingVoice implements VoiceService {
  final spoken = <String>[];
  @override
  Future<bool> speak(String voiceKey) async {
    spoken.add(voiceKey);
    return true;
  }

  @override
  Future<bool> speakAll(List<String> voiceKeys) async {
    spoken.add(voiceKeys.join(' '));
    return true;
  }
}

void main() {
  testWidgets('holding a button reads it aloud; a tap still presses it', (tester) async {
    final voice = _RecordingVoice();
    var pressed = 0;
    await tester.pumpWidget(ProviderScope(
      overrides: [voiceServiceProvider.overrideWithValue(voice)],
      child: MaterialApp(
        home: Scaffold(
          body: Center(
            child: Hear.text('next', child: FilledButton(onPressed: () => pressed++, child: const Text('Next'))),
          ),
        ),
      ),
    ));

    await tester.tap(find.text('Next'));
    await tester.pumpAndSettle();
    expect(pressed, 1);
    expect(voice.spoken, isEmpty);

    await tester.longPress(find.text('Next'));
    await tester.pumpAndSettle();
    expect(voice.spoken, ['say_next']);
    expect(pressed, 1, reason: 'a hold is "read it to me", not a press');
  });
}
