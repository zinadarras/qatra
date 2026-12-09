import 'package:flutter_test/flutter_test.dart';
import 'package:qatra/core/voice/voice_service.dart';

void main() {
  test('plays the file of the requested message', () async {
    final played = <String>[];
    final voice = AssetVoiceService(
      listAssets: () async => {'assets/voice/ar/screen_access.mp3'},
      play: (asset) async => played.add(asset),
    );
    expect(await voice.speak('screen_access'), isTrue);
    expect(played, ['assets/voice/ar/screen_access.mp3']);
  });

  test('plays the recording of the language on screen', () async {
    final played = <String>[];
    var language = 'ar';
    final voice = AssetVoiceService(
      listAssets: () async => {'assets/voice/ar/screen_stock.mp3', 'assets/voice/fr/screen_stock.mp3'},
      play: (asset) async => played.add(asset),
      language: () => language,
    );
    await voice.speak('screen_stock');
    language = 'fr';
    await voice.speak('screen_stock');
    language = 'en'; // no English file: reported as not played, never another language
    expect(await voice.speak('screen_stock'), isFalse);
    expect(played, ['assets/voice/ar/screen_stock.mp3', 'assets/voice/fr/screen_stock.mp3']);
  });

  test('a message without a file is reported as not played', () async {
    final played = <String>[];
    final voice = AssetVoiceService(listAssets: () async => {}, play: (a) async => played.add(a));
    expect(await voice.speak('screen_stock'), isFalse);
    expect(played, isEmpty);
  });

  test('a playback failure is reported as not played', () async {
    final voice = AssetVoiceService(
      listAssets: () async => {'assets/voice/ar/err_generic.mp3'},
      play: (_) async => throw StateError('no audio device'),
    );
    expect(await voice.speak('err_generic'), isFalse);
  });

  test('if the file list cannot be read, nothing plays and nothing crashes', () async {
    final voice = AssetVoiceService(listAssets: () async => throw StateError('no manifest'), play: (_) async {});
    expect(await voice.speak('screen_access'), isFalse);
  });
}
