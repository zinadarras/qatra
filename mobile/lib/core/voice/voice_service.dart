import 'package:audioplayers/audioplayers.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';

import 'voice_speed.dart';
import 'web_audio.dart';

/// Speaks a message identified by a [VoiceKeys] key.
abstract class VoiceService {
  /// Returns true if audio was played.
  Future<bool> speak(String voiceKey);

  /// Plays several messages one after another, as one sentence
  /// (e.g. a weight from [Spoken]). Returns true if audio was played.
  Future<bool> speakAll(List<String> voiceKeys);
}

/// No audio at all (tests, or a build without voice files).
class PendingVoiceService implements VoiceService {
  const PendingVoiceService();

  @override
  Future<bool> speak(String voiceKey) async => false;

  @override
  Future<bool> speakAll(List<String> voiceKeys) async => false;
}

/// Plays the recordings bundled with the app, in the language on screen:
/// `assets/voice/<ar|fr|en>/<key>.mp3`, generated from the texts by
/// `npm run voice:generate` (female voices; Tunisian for Arabic).
/// Messages without a file return false, and the speaker button shows that
/// no sound is available.
class AssetVoiceService implements VoiceService {
  AssetVoiceService({
    Future<void> Function(String asset)? play,
    Future<Set<String>> Function()? listAssets,
    String Function()? language,
  })  : _play = play,
        _listAssets = listAssets ?? _bundledVoiceFiles,
        _language = language ?? (() => 'ar');

  static const folder = 'assets/voice/';
  final Future<void> Function(String asset)? _play;
  final String Function() _language;
  AudioPlayer? _player;
  final Future<Set<String>> Function() _listAssets;
  Set<String>? _available;

  static Future<Set<String>> _bundledVoiceFiles() async {
    final manifest = await AssetManifest.loadFromAssetBundle(rootBundle);
    return manifest.listAssets().where((a) => a.startsWith(folder) && a.endsWith('.mp3')).toSet();
  }

  /// Loads the list of voice files early, so the first tap plays without delay
  /// (iPhones only allow sound that starts promptly after a tap).
  Future<void> warmUp() async {
    try {
      _available ??= await _listAssets();
    } catch (e) {
      debugPrint('Voice files could not be listed: $e');
      _available = const {};
    }
  }

  @override
  Future<bool> speak(String voiceKey) => speakAll([voiceKey]);

  @override
  Future<bool> speakAll(List<String> voiceKeys) async {
    if (voiceKeys.isEmpty) return false;
    final lang = _language();
    final assets = [for (final k in voiceKeys) '$folder$lang/$k.mp3'];
    // Web: start the sound now, still inside the tap (no await before this),
    // or iPhones block it. The file list was loaded at startup by warmUp().
    if (kIsWeb && _play == null && (_available == null || assets.every(_available!.contains))) {
      return playAllInBrowser(assets);
    }
    await warmUp();
    if (!assets.every(_available!.contains)) return false;
    final run = ++_run;
    try {
      for (final a in assets) {
        if (run != _run) break; // a newer tap took over
        await (_play ?? _playWithAudioPlayer)(a);
      }
      return true;
    } catch (e) {
      debugPrint('Voice "${voiceKeys.join(' ')}" could not be played: $e');
      return false;
    }
  }

  int _run = 0;

  Future<void> _playWithAudioPlayer(String asset) async {
    final player = _player ??= AudioPlayer();
    await player.stop(); // a new tap replaces the message being read
    // AssetSource paths are relative to the assets/ folder.
    final done = player.onPlayerComplete.first;
    await player.setPlaybackRate(playbackRateFor(asset));
    await player.play(AssetSource(asset.substring('assets/'.length)));
    await done; // the next piece starts when this one ends
  }
}
