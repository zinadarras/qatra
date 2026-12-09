/// How fast a voice file is played.
///
/// The pieces that make up a spoken number (numbers, units, months, weekdays)
/// play a bit faster, so a weight or a price sounds like one phrase rather
/// than a list of words. Sentences and labels keep their normal speed.
const numberPieceRate = 1.2;

final _numberPiece = RegExp(r'/(num|unit|month|weekday)_[^/]*\.mp3$');

double playbackRateFor(String asset) => _numberPiece.hasMatch(asset) ? numberPieceRate : 1.0;
