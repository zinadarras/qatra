import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../core/network/api_client.dart';
import '../core/storage/session_storage.dart';
import '../core/voice/voice_service.dart';
import '../repositories/alerts_repository.dart';
import '../repositories/access_repository.dart';
import '../repositories/batches_repository.dart';
import '../repositories/dashboard_repository.dart';
import '../repositories/devices_repository.dart';
import '../repositories/orchard_repository.dart';
import '../repositories/market_repository.dart';
import '../repositories/selling_repository.dart';
import '../repositories/shop_repository.dart';
import 'locale_controller.dart';
import 'session_controller.dart';
import '../repositories/workshop_repository.dart';

/// Infrastructure wiring. Override these in tests.
final sessionStorageProvider = Provider<SessionStorage>((_) => SessionStorage());

/// Speaks in the language currently on screen (read at each tap).
final voiceServiceProvider = Provider<VoiceService>((ref) => AssetVoiceService(
      language: () => ref.read(localeControllerProvider).locale.languageCode,
    )..warmUp());

final apiClientProvider = Provider<ApiClient>((ref) => ApiClient(
      tokenProvider: () => ref.read(sessionControllerProvider.notifier).token,
      onUnauthenticated: () => ref.read(sessionControllerProvider.notifier).expire(),
    ));

final accessRepositoryProvider = Provider((ref) => AccessRepository(ref.watch(apiClientProvider)));
final batchesRepositoryProvider = Provider((ref) => BatchesRepository(ref.watch(apiClientProvider)));
final dashboardRepositoryProvider = Provider((ref) => DashboardRepository(ref.watch(apiClientProvider)));
final sellingRepositoryProvider = Provider((ref) => SellingRepository(ref.watch(apiClientProvider)));
final marketRepositoryProvider = Provider((ref) => MarketRepository(ref.watch(apiClientProvider)));
final alertsRepositoryProvider = Provider((ref) => AlertsRepository(ref.watch(apiClientProvider)));
final devicesRepositoryProvider = Provider((ref) => DevicesRepository(ref.watch(apiClientProvider)));
final orchardRepositoryProvider = Provider((ref) => OrchardRepository(ref.watch(apiClientProvider)));
final workshopRepositoryProvider = Provider((ref) => WorkshopRepository(ref.watch(apiClientProvider)));
final shopRepositoryProvider = Provider((ref) => ShopRepository(ref.watch(apiClientProvider)));
