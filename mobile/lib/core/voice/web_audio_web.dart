import 'dart:js_interop';
import 'dart:ui_web' as ui_web;

import 'package:flutter/foundation.dart';
import 'package:web/web.dart' as web;

import 'voice_speed.dart';

/// One browser audio element, reused for every message.
///
/// iPhones (Safari) only allow sound that is started directly inside a tap.
/// So this must be called synchronously from the tap handler, with no `await`
/// before it, and it plays through a plain `<audio>` element (no Web Audio
/// context, which iOS keeps silent unless it was created by a tap).
///
/// Several files (a number read in pieces) play one after another on the same
/// element: once a tap has started it, Safari lets it go on to the next file.
web.HTMLAudioElement? _audio;
List<String> _queue = const [];

/// Fetches the coming pieces now, so there is no pause between them.
final _warm = <String, web.HTMLAudioElement>{};

String _url(String asset) => ui_web.assetManager.getAssetUrl(asset);

void _start(web.HTMLAudioElement audio, String asset) {
  audio.src = _url(asset);
  audio.currentTime = 0;
  // Setting src resets the speed, so it is set again for every piece.
  audio.defaultPlaybackRate = playbackRateFor(asset);
  audio.playbackRate = playbackRateFor(asset);
  audio.play().toDart.catchError((Object e) {
    debugPrint('Voice could not be played in the browser: $e');
    return null;
  });
}

bool playAllInBrowser(List<String> assets) {
  if (assets.isEmpty) return false;
  final audio = _audio ??= (web.HTMLAudioElement()
    ..preload = 'auto'
    ..addEventListener(
        'ended',
        ((web.Event _) {
          if (_queue.isEmpty) return;
          final next = _queue.first;
          _queue = _queue.sublist(1);
          _start(_audio!, next);
        }).toJS));
  audio.pause();
  _queue = assets.sublist(1);
  for (final a in _queue) {
    _warm.putIfAbsent(a, () => web.HTMLAudioElement()
      ..preload = 'auto'
      ..src = _url(a));
  }
  _start(audio, assets.first);
  return true;
}
